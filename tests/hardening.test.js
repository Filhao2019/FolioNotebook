import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readdir } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import {
  createProvider,
  normalizeLocalBaseUrl,
  sseEvents,
} from "../server/providers.js";
import { verifyPassword } from "../server/security.js";
import { createIngestor } from "../server/ingestion.js";
import { cleanupOldUpdates } from "../Auto-Updater/update.js";
import { fixtureProvider, sourceText } from "./fixtures.js";

async function startHarness(port, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "folio-hardening-"));
  const origin = `http://127.0.0.1:${port}`;
  const app = await createApp({
    directory: join(dir, "data"),
    secretDirectory: join(dir, "secrets"),
    origin,
    production: false,
    providerFactory: fixtureProvider,
    ...options,
  });
  await new Promise((r) => app.server.listen(port, "127.0.0.1", r));
  const person = async (name) => {
    let cookie = "",
      csrf = "";
    const call = async (path, method = "GET", data, headers = {}) => {
      const res = await fetch(`${origin}/api/${path}`, {
        method,
        headers: {
          ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...(method !== "GET" ? { Origin: origin, "X-CSRF-Token": csrf } : {}),
          ...headers,
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const text = await res.text();
      return {
        status: res.status,
        setCookie: set,
        text,
        data: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text,
      };
    };
    const reg = await call("auth/register", "POST", {
      email: `${name}@example.test`,
      password: "hardening-test-password",
      name,
    });
    assert.equal(reg.status, 201);
    csrf = reg.data.csrf;
    return { call, cookie: () => cookie, csrf: () => csrf };
  };
  return {
    app,
    origin,
    person,
    async close() {
      await app.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test("viewer notebook export strips quiz answer keys while owner export keeps them", async () => {
  const h = await startHarness(4481);
  try {
    const ana = await h.person("ana"),
      ben = await h.person("ben");
    const conn = (
      await ana.call("connections", "POST", {
        provider: "openai",
        label: "Mock",
        key: "fixture-key-123456",
      })
    ).data.id;
    const nb = (await ana.call("notebooks", "POST", { title: "Bio" })).data.id;
    const src = (
      await ana.call(`notebooks/${nb}/sources`, "POST", {
        name: "notes.md",
        base64: Buffer.from(sourceText).toString("base64"),
      })
    ).data.id;
    for (let i = 0; i < 30; i++) {
      await h.app.ingestor.tick();
      if ((await ana.call(`sources/${src}`)).data.source.status === "ready") break;
      await new Promise((r) => setTimeout(r, 40));
    }
    const quiz = await ana.call(`notebooks/${nb}/generate`, "POST", {
      connectionId: conn,
      model: "fixture-text",
      sourceIds: [src],
      kind: "quiz",
      count: 2,
    });
    assert.equal(quiz.status, 201);
    await ana.call(`notebooks/${nb}/shares`, "POST", {
      email: "ben@example.test",
    });

    const ownerExport = (await ana.call(`notebooks/${nb}/export`)).data;
    const ownerQuiz = ownerExport.artifacts.find((a) => a.kind === "quiz");
    assert.equal(typeof ownerQuiz.content.questions[0].answer, "number");
    assert.ok(ownerQuiz.content.questions[0].explanation);

    const viewerExport = (await ben.call(`notebooks/${nb}/export`)).data;
    const viewerQuiz = viewerExport.artifacts.find((a) => a.kind === "quiz");
    assert.equal(viewerQuiz.content.questions[0].answer, undefined);
    assert.equal(viewerQuiz.content.questions[0].explanation, undefined);
    assert.equal(viewerQuiz.content.questions[0].explainWrong, undefined);
  } finally {
    await h.close();
  }
});

test("broad chat works without selected sources and markdown-only artifact PATCH succeeds", async () => {
  const h = await startHarness(4482);
  try {
    const ana = await h.person("ana");
    const conn = (
      await ana.call("connections", "POST", {
        provider: "openai",
        label: "Mock",
        key: "fixture-key-123456",
      })
    ).data.id;
    const nb = (await ana.call("notebooks", "POST", { title: "General" })).data.id;

    // Strict mode without sources still returns 400.
    const strictRes = await ana.call(`notebooks/${nb}/chat`, "POST", {
      connectionId: conn,
      model: "fixture-text",
      sourceIds: [],
      mode: "strict",
      message: "What is ATP?",
    });
    assert.equal(strictRes.status, 400);

    // Broad mode without sources succeeds and records messages.
    const broadRes = await ana.call(`notebooks/${nb}/chat`, "POST", {
      connectionId: conn,
      model: "fixture-text",
      sourceIds: [],
      mode: "broad",
      message: "What is ATP?",
    });
    assert.equal(broadRes.status, 200);
    assert.match(broadRes.text, /"retrieval":"no sources"/);
    assert.match(broadRes.text, /"done":true/);

    // Markdown-only artifact PATCH without title preserves existing title.
    const note = (
      await ana.call(`notebooks/${nb}/notes`, "POST", {
        title: "Keep Title",
        markdown: "Initial",
      })
    ).data.id;
    const patched = await ana.call(`artifacts/${note}`, "PATCH", {
      markdown: "Updated body",
    });
    assert.equal(patched.status, 200);
    const reloaded = (await ana.call(`artifacts/${note}`)).data;
    assert.equal(reloaded.title, "Keep Title");
    assert.equal(reloaded.content.markdown, "Updated body");
  } finally {
    await h.close();
  }
});

test("dev loopback alias localhost is accepted, non-loopback hosts rejected, and sliding sessions renew", async () => {
  const h = await startHarness(4483);
  try {
    // localhost alias works in dev on the same port.
    const localRes = await fetch("http://localhost:4483/api/health");
    assert.equal(localRes.status, 200);

    // Wrong host is still rejected with 403 (use node:http since fetch forbids overriding Host).
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port: 4483,
          path: "/api/health",
          headers: { Host: "evil.example:4483" },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on("error", reject);
      req.end();
    });
    assert.equal(badHostStatus, 403);

    // Sliding session renewal extends expiry when within 24 hours of expiring.
    const ana = await h.person("ana");
    const nearExpiry = Date.now() + 60 * 60 * 1000;
    h.app.db.run("UPDATE sessions SET expires=?", nearExpiry);
    const me = await ana.call("me");
    assert.equal(me.status, 200);
    assert.ok(me.setCookie?.includes("folio_session="));
    const row = h.app.db.get("SELECT expires FROM sessions LIMIT 1");
    assert.ok(row.expires > nearExpiry + 5 * 86400000);
  } finally {
    await h.close();
  }
});

test("provider retries 429/502 with Retry-After and enforces stream idle timeout", async () => {
  let calls = 0;
  const retries = [];
  const adapter = createProvider("openai", "key", {
    maxRetries: 2,
    retryBaseDelayMs: 10,
    fetcher: async () => {
      calls++;
      if (calls === 1)
        return new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "0" },
        });
      if (calls === 2) return new Response("bad gateway", { status: 502 });
      return new Response(
        'data: {"type":"response.output_text.delta","delta":"Recovered"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":5,"output_tokens":2}}}\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
  const res = await adapter.chat({
    model: "gpt-4o",
    system: "s",
    messages: [{ role: "user", content: "hi" }],
    onRetry: (info) => retries.push(info),
  });
  assert.equal(res.text, "Recovered");
  assert.equal(calls, 3);
  assert.deepEqual(
    retries.map((r) => r.status),
    [429, 502],
  );

  // Idle stream timeout fires when no bytes arrive for idleTimeoutMs.
  const stalled = new ReadableStream({
    start() {
      // Never enqueues or closes.
    },
  });
  await assert.rejects(async () => {
    for await (const _e of sseEvents(stalled, { idleTimeoutMs: 40 })) {
      // no-op
    }
  }, /stopped sending data/);
});

test("localopenai enforces loopback-only URLs and connects when ALLOW_LOCAL_MODELS=true", async () => {
  assert.equal(
    normalizeLocalBaseUrl("http://127.0.0.1:18434/v1/"),
    "http://127.0.0.1:18434/v1",
  );
  assert.equal(
    normalizeLocalBaseUrl("http://localhost:1234"),
    "http://localhost:1234/v1",
  );
  for (const bad of [
    "https://example.com/v1",
    "http://192.168.1.5:8080/v1",
    "http://user:pass@127.0.0.1:8080/v1",
    "http://127.0.0.1:8080/v1?x=1",
    "ftp://127.0.0.1:8080/v1",
  ])
    assert.throws(() => normalizeLocalBaseUrl(bad), /Local/);

  const prev = process.env.ALLOW_LOCAL_MODELS;
  process.env.ALLOW_LOCAL_MODELS = "true";
  const seen = [];
  const h = await startHarness(4484, {
    providerFactory: (id, key, opts) => {
      if (id === "localopenai") {
        return createProvider(id, key, {
          ...opts,
          fetcher: async (url, init) => {
            seen.push({ url, auth: init.headers.Authorization || "" });
            if (!init.body)
              return Response.json({
                data: [{ id: "qwen3.6-35b" }],
              });
            return new Response(
              'data: {"choices":[{"delta":{"content":"Local reply"},"finish_reason":null}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
              { headers: { "Content-Type": "text/event-stream" } },
            );
          },
        });
      }
      return fixtureProvider(id);
    },
  });
  try {
    const ana = await h.person("ana");
    const providers = (await ana.call("providers")).data;
    const local = providers.find((p) => p.id === "localopenai");
    assert.equal(local.available, true);
    assert.equal(local.customUrl, true);

    const created = await ana.call("connections", "POST", {
      provider: "localopenai",
      label: "Local llama-server",
      baseUrl: "http://127.0.0.1:18434/v1",
      key: "",
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.models[0].id, "qwen3.6-35b");
    assert.equal(seen[0].url, "http://127.0.0.1:18434/v1/models");
    assert.equal(seen[0].auth, "");

    const nb = (await ana.call("notebooks", "POST", { title: "Local" })).data.id;
    const chat = await ana.call(`notebooks/${nb}/chat`, "POST", {
      connectionId: created.data.id,
      model: "qwen3.6-35b",
      sourceIds: [],
      mode: "broad",
      message: "Hello local",
    });
    assert.equal(chat.status, 200);
    assert.match(chat.text, /Local reply/);
    assert.equal(seen[1].url, "http://127.0.0.1:18434/v1/chat/completions");
  } finally {
    if (prev === undefined) delete process.env.ALLOW_LOCAL_MODELS;
    else process.env.ALLOW_LOCAL_MODELS = prev;
    await h.close();
  }
});

test("verifyPassword handles malformed hashes safely, ingestor survives DB errors, and old update files are cleaned", async () => {
  for (const malformed of ["", "not-a-hash", "salt:short", "salt:zzzz", "a:b:c"])
    assert.equal(await verifyPassword("any-password", malformed), false);

  // Ingestor catches DB poll errors without unhandled rejection.
  const brokenDb = {
    run() {},
    transaction() {
      throw new Error("SQLITE_BUSY");
    },
  };
  const ingestor = createIngestor(brokenDb, null, { concurrency: 2 });
  await ingestor.tick();
  await ingestor.stop();

  // cleanupOldUpdates removes stale Folio installers while keeping the active one and unrelated files.
  const dir = await mkdtemp(join(tmpdir(), "folio-clean-"));
  try {
    await writeFile(join(dir, "Folio-0.9.0-mac-arm64.zip"), "old");
    await writeFile(join(dir, "Folio-1.0.1-mac-arm64.zip"), "current");
    await writeFile(join(dir, "Folio-Setup-0.8.5.exe"), "old-win");
    await writeFile(join(dir, "unrelated.zip"), "keep");
    await cleanupOldUpdates(dir, "Folio-1.0.1-mac-arm64.zip");
    const remaining = (await readdir(dir)).sort();
    assert.deepEqual(remaining, ["Folio-1.0.1-mac-arm64.zip", "unrelated.zip"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
