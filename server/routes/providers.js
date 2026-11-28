import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { assert, token } from "../security.js";
import {
  catalog,
  encodeConnectionSecret,
  normalizeLocalBaseUrl,
  ollamaLibrary,
} from "../providers.js";
import { startCliLogin } from "../codex-provider.js";
import { resolveActiveAi } from "../ai-choice.js";

/**
 * Provider discovery, AI connection CRUD, Ollama model pulls, and OpenRouter PKCE OAuth.
 */
export function providerRoutes({
  db,
  json,
  body,
  audit,
  limiter,
  secrets,
  origin,
  short,
  cliLogins,
  providerFactory,
  adapterFor,
  spawnProcess,
}) {
  const localEnabled = () => process.env.ALLOW_LOCAL_MODELS === "true";
  return async function handle(req, res, path, url, sess, user) {
    if (path[0] === "providers" && req.method === "GET")
      return json(
        res,
        Object.entries(catalog).map(([id, c]) => ({
          id,
          name: c.name,
          docs: c.docs,
          oauth: Boolean(c.oauth),
          keyless: id === "ollama" || id === "localopenai" || id in cliLogins,
          customUrl: Boolean(c.localCustomUrl),
          defaultBaseUrl: c.localCustomUrl ? c.base : undefined,
          signin: id in cliLogins ? "cli" : c.oauth ? "oauth" : "key",
          ...(id === "ollama" ? { library: ollamaLibrary } : {}),
          available:
            id in cliLogins
              ? cliLogins[id].enabled()
              : id !== "ollama" && id !== "localopenai"
                ? true
                : localEnabled(),
        })),
      );
    if (
      path[0] === "providers" &&
      path[2] === "signin" &&
      req.method === "POST"
    ) {
      limiter.take(`connect:${user}`, 6);
      const login = Object.hasOwn(cliLogins, path[1])
        ? cliLogins[path[1]]
        : null;
      assert(login, 404, "This provider has no sign-in here.");
      assert(
        login.enabled(),
        403,
        "The administrator must enable this local sign-in first.",
      );
      const [bin, args] = login.command();
      await startCliLogin(bin, args, login.name, spawnProcess);
      return json(res, { started: true });
    }
    if (path[0] === "connections") {
      if (req.method === "GET" && path.length === 1) {
        const list = db
          .all(
            "SELECT id,provider,label,models,created FROM connections WHERE user_id=? ORDER BY created",
            user,
          )
          .map(
            (c) => /** @type {any} */ ({ ...c, models: JSON.parse(c.models) }),
          );
        const active = resolveActiveAi(JSON.parse(sess.settings), list);
        return json(
          res,
          list.map((c) => ({
            ...c,
            active: c.id === active?.connectionId,
            activeModel: c.id === active?.connectionId ? active.model : null,
          })),
        );
      }
      if (req.method === "POST" && path.length === 1) {
        limiter.take(`connect:${user}`, 6);
        const input = z
          .object({
            provider: z.enum(
              /** @type {[string, ...string[]]} */ (Object.keys(catalog)),
            ),
            label: short,
            key: z.string().trim().max(2000).default(""),
            baseUrl: z.string().trim().max(500).optional(),
          })
          .parse(await body(req));
        assert(
          (input.provider !== "ollama" && input.provider !== "localopenai") ||
            localEnabled(),
          403,
          "The administrator must enable local models first.",
        );
        assert(
          !(input.provider in cliLogins) || cliLogins[input.provider].enabled(),
          403,
          "The administrator must enable this local sign-in first.",
        );
        assert(
          input.provider === "ollama" ||
            input.provider === "localopenai" ||
            input.provider in cliLogins ||
            input.key.length > 8,
          400,
          "Enter an official API key, never an account password.",
        );
        const baseUrl =
          input.provider === "localopenai"
            ? normalizeLocalBaseUrl(input.baseUrl || catalog.localopenai.base)
            : "";
        const storedSecret = encodeConnectionSecret(
          input.provider,
          input.key,
          baseUrl,
        );
        const adapter = providerFactory(
            input.provider,
            input.provider === "localopenai" ? storedSecret : input.key,
            baseUrl ? { baseUrl } : undefined,
          ),
          models = await adapter.validateConnection(),
          id = randomUUID();
        db.run(
          "INSERT INTO connections(id,user_id,provider,label,secret,models) VALUES(?,?,?,?,?,?)",
          id,
          user,
          input.provider,
          input.label,
          secrets.encrypt(storedSecret, user),
          JSON.stringify(models),
        );
        audit(user, "provider_connected", id);
        return json(res, { id, models }, 201);
      }
      const { connection, adapter } = adapterFor(path[1], user);
      if (path[2] === "models" && req.method === "POST") {
        limiter.take(`connect:${user}`, 6);
        const models = await adapter.listModels();
        db.run(
          "UPDATE connections SET models=? WHERE id=?",
          JSON.stringify(models),
          connection.id,
        );
        return json(res, { models });
      }
      if (path[2] === "pull" && req.method === "POST") {
        limiter.take(`connect:${user}`, 6);
        const { model } = z
          .object({
            model: z
              .string()
              .trim()
              .regex(/^[a-z0-9][a-z0-9._\-/]*(:[a-z0-9._-]+)?$/i)
              .max(120),
          })
          .parse(await body(req));
        await adapter.pullModel(model);
        const models = await adapter.listModels();
        db.run(
          "UPDATE connections SET models=? WHERE id=?",
          JSON.stringify(models),
          connection.id,
        );
        return json(res, { models });
      }
      if (req.method === "DELETE") {
        db.run("DELETE FROM connections WHERE id=?", connection.id);
        audit(user, "provider_disconnected", connection.id);
        return json(res, {
          ok: true,
          note: "Local credential deleted. Revoke it at the provider to invalidate the remote key.",
        });
      }
    }
    if (path[0] === "oauth" && path[1] === "openrouter") {
      if (path[2] === "start" && req.method === "POST") {
        limiter.take(`connect:${user}`, 6);
        const state = token(),
          verifier = token();
        db.run("DELETE FROM oauth_states WHERE expires<?", Date.now());
        db.run(
          "INSERT INTO oauth_states(state,session_hash,verifier,expires) VALUES(?,?,?,?)",
          state,
          sess.hash,
          verifier,
          Date.now() + 600000,
        );
        const callback = `${origin}/api/oauth/openrouter/callback?state=${encodeURIComponent(state)}`;
        const auth = new URL("https://openrouter.ai/auth");
        auth.search = new URLSearchParams({
          callback_url: callback,
          code_challenge: createHash("sha256")
            .update(verifier)
            .digest("base64url"),
          code_challenge_method: "S256",
        }).toString();
        return json(res, { url: auth.toString() });
      }
      if (path[2] === "callback" && req.method === "GET") {
        const state = url.searchParams.get("state"),
          code = url.searchParams.get("code");
        const stored = db.get(
          "SELECT * FROM oauth_states WHERE state=? AND session_hash=? AND expires>?",
          state || "",
          sess.hash,
          Date.now(),
        );
        assert(
          stored && code && code.length < 2000,
          400,
          "The connection request expired or failed verification. Start again.",
        );
        db.run("DELETE FROM oauth_states WHERE state=?", state);
        const response = await fetch("https://openrouter.ai/api/v1/auth/keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code,
            code_verifier: stored.verifier,
            code_challenge_method: "S256",
          }),
          signal: AbortSignal.timeout(30000),
          redirect: "error",
        });
        assert(
          response.ok,
          502,
          "OpenRouter authorization failed. Start the connection again.",
        );
        const data = await response.json();
        assert(
          typeof data.key === "string",
          502,
          "OpenRouter did not return an API key.",
        );
        const models = await providerFactory(
          "openrouter",
          data.key,
        ).validateConnection();
        const id = randomUUID();
        db.run(
          "INSERT INTO connections(id,user_id,provider,label,secret,models) VALUES(?,?,?,?,?,?)",
          id,
          user,
          "openrouter",
          "OpenRouter (official authorization)",
          secrets.encrypt(data.key, user),
          JSON.stringify(models),
        );
        audit(user, "provider_connected", id);
        res.writeHead(303, { Location: "/#connections" });
        res.end();
        return true;
      }
    }
    return false;
  };
}
