import { AppError, assert } from "./security.js";
import { createCodexProvider } from "./codex-provider.js";
import { createClaudeProvider } from "./claude-provider.js";
import {
  adaptiveClaude,
  claudeEffort,
  normalizeEffort,
  openaiEffort,
  thinkingBudget,
  threeStepEffort,
  twoStepEffort,
} from "./effort.js";

export const catalog = {
  codex: {
    name: "Codex (ChatGPT sign-in, local)",
    base: "",
    protocol: "codex",
    docs: "https://learn.chatgpt.com/docs/auth",
  },
  claude: {
    name: "Claude (Claude sign-in, local)",
    base: "",
    protocol: "claude",
    docs: "https://code.claude.com/docs/en/setup",
  },
  openai: {
    name: "OpenAI",
    base: "https://api.openai.com/v1",
    protocol: "responses",
    docs: "https://platform.openai.com/api-keys",
  },
  anthropic: {
    name: "Anthropic",
    base: "https://api.anthropic.com/v1",
    protocol: "anthropic",
    docs: "https://platform.claude.com/settings/keys",
  },
  gemini: {
    name: "Google Gemini",
    base: "https://generativelanguage.googleapis.com/v1beta",
    protocol: "gemini",
    docs: "https://aistudio.google.com/apikey",
  },
  openrouter: {
    name: "OpenRouter",
    base: "https://openrouter.ai/api/v1",
    protocol: "compatible",
    docs: "https://openrouter.ai/settings/keys",
    oauth: true,
  },
  deepseek: {
    name: "DeepSeek",
    base: "https://api.deepseek.com",
    protocol: "compatible",
    docs: "https://platform.deepseek.com/api_keys",
  },
  xai: {
    name: "xAI",
    base: "https://api.x.ai/v1",
    protocol: "compatible",
    docs: "https://console.x.ai/",
  },
  ollama: {
    name: "Ollama (local)",
    base: "http://127.0.0.1:11434",
    protocol: "ollama",
    docs: "https://ollama.com/download",
  },
  // Local OpenAI-compatible server (llama-server, LM Studio, vLLM, LiteLLM …).
  // Loopback-only, opt-in via ALLOW_LOCAL_MODELS=true.
  localopenai: {
    name: "Local OpenAI-compatible (llama.cpp / LM Studio)",
    base: "http://127.0.0.1:8080/v1",
    protocol: "compatible",
    docs: "https://github.com/ggml-org/llama.cpp/tree/master/tools/server",
    localCustomUrl: true,
  },
  // Ollama's hosted models (gpt-oss, DeepSeek, Qwen, Kimi, GLM …) through an
  // ollama.com API key; same API as the local app.
  ollamacloud: {
    name: "Ollama Cloud",
    base: "https://ollama.com",
    protocol: "ollama",
    docs: "https://ollama.com/settings/keys",
  },
};
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
/**
 * Validate and normalize a loopback base URL for `localopenai`.
 * Only http(s) on loopback hosts, no embedded credentials, no query/hash.
 */
export function normalizeLocalBaseUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    throw new AppError(
      400,
      "Enter a valid local server URL (for example http://127.0.0.1:8080/v1).",
    );
  }
  assert(
    ["http:", "https:"].includes(url.protocol),
    400,
    "Local server URL must use http:// or https://.",
  );
  assert(
    LOOPBACK_HOSTS.has(url.hostname),
    400,
    "Local OpenAI-compatible endpoints must point to this computer (127.0.0.1, localhost or ::1).",
  );
  assert(
    !url.username && !url.password && !url.search && !url.hash,
    400,
    "Local server URL must not include credentials, query parameters or fragments.",
  );
  const path = url.pathname.replace(/\/+$/, "");
  return url.origin + (path || "/v1");
}
/**
 * Encode/decode secret payloads that also carry a custom base URL (for `localopenai`).
 * Plain string secrets remain backward-compatible.
 */
export function encodeConnectionSecret(providerId, key, baseUrl = "") {
  if (providerId !== "localopenai") return key;
  return JSON.stringify({
    baseUrl: normalizeLocalBaseUrl(baseUrl || catalog.localopenai.base),
    key: String(key || ""),
  });
}
export function decodeConnectionSecret(providerId, secret) {
  if (providerId !== "localopenai") return { key: secret, baseUrl: "" };
  try {
    const parsed = JSON.parse(secret);
    if (parsed && typeof parsed === "object" && typeof parsed.baseUrl === "string")
      return {
        key: String(parsed.key || ""),
        baseUrl: normalizeLocalBaseUrl(parsed.baseUrl),
      };
  } catch {
    // Fallback for plain string if any test injects a bare key.
  }
  return { key: String(secret || ""), baseUrl: catalog.localopenai.base };
}
// Popular models from the Ollama library that Folio can download into the
// local Ollama app. Installed models are discovered from Ollama itself.
export const ollamaLibrary = [
  ["gpt-oss:20b", "OpenAI gpt-oss 20B"],
  ["gpt-oss:120b", "OpenAI gpt-oss 120B"],
  ["llama3.2:3b", "Meta Llama 3.2 3B"],
  ["llama3.1:8b", "Meta Llama 3.1 8B"],
  ["llama3.3:70b", "Meta Llama 3.3 70B"],
  ["qwen3:4b", "Qwen 3 4B"],
  ["qwen3:8b", "Qwen 3 8B"],
  ["qwen3:30b", "Qwen 3 30B"],
  ["qwen2.5:7b", "Qwen 2.5 7B"],
  ["qwen2.5-coder:7b", "Qwen 2.5 Coder 7B"],
  ["deepseek-r1:8b", "DeepSeek R1 8B"],
  ["deepseek-r1:14b", "DeepSeek R1 14B"],
  ["gemma3:4b", "Google Gemma 3 4B"],
  ["gemma3:12b", "Google Gemma 3 12B"],
  ["gemma3:27b", "Google Gemma 3 27B"],
  ["phi4:14b", "Microsoft Phi-4 14B"],
  ["phi4-mini:3.8b", "Microsoft Phi-4 mini"],
  ["mistral:7b", "Mistral 7B"],
  ["mistral-nemo:12b", "Mistral Nemo 12B"],
  ["llava:7b", "LLaVA 7B (vision)"],
  ["nomic-embed-text", "Nomic Embed Text (embeddings)"],
  ["mxbai-embed-large", "mxbai Embed Large (embeddings)"],
].map(([id, name]) => ({ id, name }));
// Reasoning effort is sent only to models known to accept it; "auto" keeps
// each provider's own default and never adds a parameter (Folio resolves Auto
// to a level before calling a provider).
export function effortFor(protocol, providerId, model, effort) {
  const level = normalizeEffort(effort);
  if (level === "auto") return null;
  const id = String(model).toLowerCase();
  const budget = thinkingBudget[level];
  if (protocol === "responses")
    return /^(o\d|gpt-([5-9]))/.test(id)
      ? { budget, effort: openaiEffort(id, level) }
      : null;
  if (protocol === "anthropic") {
    if (/claude-(instant|2|3-(haiku|sonnet|opus|5))/.test(id)) return null;
    // Claude 4.6 and later reject a thinking budget: adaptive thinking + effort.
    if (adaptiveClaude(id))
      return { budget, effort: claudeEffort(id, level), adaptive: true };
    // Older thinking models; Opus 4 and 4.1 allow only 32K output in total.
    return {
      budget: /claude-opus-4(-1)?(-\d{8})?$/.test(id)
        ? Math.min(budget, 24000)
        : budget,
    };
  }
  if (protocol === "gemini")
    return /gemini-(2\.5|[3-9])/.test(id)
      ? { budget: Math.min(budget, /flash/.test(id) ? 24576 : 32768) }
      : null;
  if (providerId === "openrouter")
    return { budget, effort: threeStepEffort(level) };
  if (providerId === "xai" && /grok-3-mini/.test(id))
    return { budget, effort: twoStepEffort(level) };
  return null;
}
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || new Error("Aborted"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason || new Error("Aborted"));
      },
      { once: true },
    );
  });
function retryDelayMs(response, attempt, baseDelay) {
  const header = response?.headers?.get?.("retry-after");
  if (header) {
    if (/^\d+$/.test(header.trim()))
      return Math.min(30_000, Math.max(250, Number(header.trim()) * 1000));
    const at = Date.parse(header);
    if (Number.isFinite(at))
      return Math.min(30_000, Math.max(250, at - Date.now()));
  }
  return Math.min(15_000, baseDelay * 2 ** attempt);
}
export async function* sseEvents(
  body,
  /** @type {{ idleTimeoutMs?: number, signal?: AbortSignal }} */ {
    idleTimeoutMs = 0,
    signal,
  } = {},
) {
  assert(body, 502, "Provider returned an empty stream.");
  const decoder = new TextDecoder();
  let pending = "",
    total = 0;
  const reader = body.getReader();
  try {
    for (;;) {
      let readPromise = reader.read();
      let timer;
      if (idleTimeoutMs > 0) {
        readPromise = Promise.race([
          readPromise,
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              reject(
                new AppError(
                  504,
                  "The provider stopped sending data. Retry or choose a faster model.",
                ),
              );
              void reader.cancel().catch(() => {});
            }, idleTimeoutMs);
          }),
        ]);
      }
      let chunk;
      try {
        chunk = await readPromise;
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (signal?.aborted) throw signal.reason || new Error("Aborted");
      if (chunk.done) break;
      const bytes = chunk.value;
      total += bytes.length;
      assert(
        total < 4_000_000,
        502,
        "Provider output exceeded the safety limit.",
      );
      // Normalize after joining: a network packet may end between CR and LF.
      pending = (pending + decoder.decode(bytes, { stream: true })).replace(
        /\r\n/g,
        "\n",
      );
      let boundary;
      while ((boundary = pending.indexOf("\n\n")) !== -1) {
        const frame = pending.slice(0, boundary);
        pending = pending.slice(boundary + 2);
        const data = frame
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (data && data !== "[DONE]") yield JSON.parse(data);
      }
    }
  } finally {
    reader.releaseLock();
  }
  if (pending.startsWith("data:") && pending.slice(5).trim() !== "[DONE]")
    yield JSON.parse(pending.slice(5).trim());
}
export function createProvider(providerId, key, options = {}) {
  if (providerId === "codex") return createCodexProvider(options);
  if (providerId === "claude") return createClaudeProvider(options);
  const config = catalog[providerId];
  assert(config, 400, "Unknown provider.");
  const decoded =
    providerId === "localopenai"
      ? (() => {
          const parsed = decodeConnectionSecret(providerId, key);
          return options.baseUrl
            ? { key: parsed.key, baseUrl: normalizeLocalBaseUrl(options.baseUrl) }
            : parsed;
        })()
      : { key, baseUrl: config.base };
  const activeKey = decoded.key;
  const baseUrl = decoded.baseUrl || config.base;
  const fetcher = options.fetcher || fetch;
  const maxRetries = options.maxRetries ?? 2;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 1000;
  // Local servers send headers only after loading the model, which can take minutes on CPU.
  const defaultConnectTimeoutMs =
    options.connectTimeoutMs ??
    (config.protocol === "ollama" || providerId === "localopenai"
      ? 180_000
      : 20_000);
  const defaultIdleTimeoutMs = options.idleTimeoutMs ?? 60_000;
  const headers = {
    "Content-Type": "application/json",
    ...(config.protocol === "anthropic"
      ? { "x-api-key": activeKey, "anthropic-version": "2023-06-01" }
      : config.protocol === "gemini"
        ? { "x-goog-api-key": activeKey }
        : (config.protocol === "ollama" || providerId === "localopenai") &&
            !activeKey
          ? {}
          : { Authorization: `Bearer ${activeKey}` }),
  };
  async function request(
    path,
    body = undefined,
    signal = undefined,
    timeout = defaultConnectTimeoutMs,
    /** @type {{ retries?: number, onRetry?: (info: { attempt: number, waitMs: number, status: number }) => void }} */ {
      retries = maxRetries,
      onRetry,
    } = {},
  ) {
    let lastStatus = 0;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const onOuterAbort = () => controller.abort(signal?.reason);
      if (signal) {
        if (signal.aborted)
          throw new AppError(499, "Request cancelled.");
        signal.addEventListener("abort", onOuterAbort, { once: true });
      }
      const connectTimer = setTimeout(
        () => controller.abort(new Error("connect-timeout")),
        timeout,
      );
      let response;
      try {
        response = await fetcher(baseUrl + path, {
          method: body ? "POST" : "GET",
          headers,
          body: body ? JSON.stringify(body) : undefined,
          signal: controller.signal,
          redirect: "error",
        });
      } catch {
        clearTimeout(connectTimer);
        signal?.removeEventListener("abort", onOuterAbort);
        if (signal?.aborted)
          throw new AppError(499, "Request cancelled.");
        if (attempt < retries) {
          const wait = retryDelayMs(null, attempt, retryBaseDelayMs);
          onRetry?.({ attempt: attempt + 1, waitMs: wait, status: 0 });
          await sleep(wait, signal).catch(() => {
            throw new AppError(499, "Request cancelled.");
          });
          continue;
        }
        throw new AppError(
          502,
          "Cannot reach the selected provider. Check your connection and retry.",
        );
      }
      // Clear connect timeout once headers arrive; body streaming has its own idle/total timers.
      clearTimeout(connectTimer);
      signal?.removeEventListener("abort", onOuterAbort);
      if (response.ok) return response;
      lastStatus = response.status;
      await response.body?.cancel();
      if (RETRYABLE_STATUS.has(response.status) && attempt < retries) {
        const wait = retryDelayMs(response, attempt, retryBaseDelayMs);
        onRetry?.({
          attempt: attempt + 1,
          waitMs: wait,
          status: response.status,
        });
        await sleep(wait, signal).catch(() => {
          throw new AppError(499, "Request cancelled.");
        });
        continue;
      }
      throw new AppError(
        response.status === 401 || response.status === 403 ? 400 : 502,
        `Provider rejected the request (HTTP ${response.status}). Check the API key, model access, billing and quota.`,
      );
    }
    throw new AppError(
      502,
      `Provider rejected the request (HTTP ${lastStatus || 502}). Check the API key, model access, billing and quota.`,
    );
  }
  const adapter = {
    id: providerId,
    async listModels() {
      const result = [];
      let cursor = "";
      for (let page = 0; page < 20; page++) {
        const path =
          config.protocol === "ollama"
            ? "/api/tags"
            : config.protocol === "gemini"
              ? `/models?pageSize=100${cursor ? "&pageToken=" + encodeURIComponent(cursor) : ""}`
              : `/models${config.protocol === "anthropic" ? "?limit=100" + (cursor ? "&after_id=" + encodeURIComponent(cursor) : "") : ""}`;
        const data = await (await request(path)).json();
        const models = data.data || data.models || [];
        for (const m of models) {
          const id = String(m.id || m.name).replace(/^models\//, "");
          const methods = m.supportedGenerationMethods || [];
          const text =
            config.protocol === "gemini"
              ? methods.includes("generateContent")
              : config.protocol === "responses"
                ? /^(gpt-|o\d|chatgpt-)/.test(id) &&
                  !/audio|realtime|transcribe|tts|image/.test(id)
                : !/embed|moderation|whisper|tts|image|voxtral|pixtral.*embed/.test(
                    id,
                  );
          result.push({
            id,
            name: m.display_name || m.displayName || m.name || id,
            context: m.context_length || m.inputTokenLimit || null,
            capabilities: {
              text,
              embeddings: /embed/.test(id),
              imageInput:
                m.architecture?.input_modalities?.includes("image") ?? null,
              audio: null,
            },
            pricing: m.pricing || null,
          });
        }
        cursor =
          config.protocol === "gemini"
            ? data.nextPageToken
            : config.protocol === "anthropic" && data.has_more
              ? data.last_id
              : "";
        if (!cursor) break;
      }
      return result;
    },
    // Downloads a model from the Ollama library into the local Ollama app.
    async pullModel(model) {
      assert(
        providerId === "ollama",
        400,
        "Only local Ollama can download models.",
      );
      const result = await (
        await request(
          "/api/pull",
          { model, stream: false },
          undefined,
          3_600_000,
          { retries: 0 },
        )
      ).json();
      assert(
        result.status === "success",
        502,
        "Ollama could not download the model.",
      );
    },
    async validateConnection() {
      if (providerId === "openrouter") await request("/key");
      const models = await adapter.listModels();
      // A fresh local Ollama has no models yet; Folio can download them.
      assert(
        models.length || providerId === "ollama",
        400,
        "The provider returned no accessible models.",
      );
      return models;
    },
    async *streamChat({
      model,
      system,
      messages,
      signal,
      maxTokens = 4000,
      effort = "auto",
      // Cache the system prompt (Claude only; other providers cache repeated
      // prefixes on their own). Worth it when the same sources are sent again.
      // A number caches only that many leading characters: the part that
      // does not change with the question.
      cache = false,
      totalTimeoutMs = 300_000,
      idleTimeoutMs = defaultIdleTimeoutMs,
      onRetry,
    }) {
      const reasoning = effortFor(config.protocol, providerId, model, effort);
      const cached = cache === true ? system.length : cache;
      let path, body;
      if (config.protocol === "responses") {
        path = "/responses";
        body = {
          model,
          instructions: system,
          input: messages,
          max_output_tokens: maxTokens + (reasoning?.budget || 0),
          stream: true,
          store: false,
          ...(reasoning ? { reasoning: { effort: reasoning.effort } } : {}),
        };
      } else if (config.protocol === "anthropic") {
        path = "/messages";
        body = {
          model,
          system: cached
            ? [
                {
                  type: "text",
                  text: system.slice(0, cached),
                  cache_control: { type: "ephemeral" },
                },
                ...(cached < system.length
                  ? [{ type: "text", text: system.slice(cached) }]
                  : []),
              ]
            : system,
          messages,
          max_tokens: maxTokens + (reasoning?.budget || 0),
          stream: true,
          ...(reasoning?.adaptive
            ? {
                thinking: { type: "adaptive" },
                output_config: { effort: reasoning.effort },
              }
            : reasoning
              ? {
                  thinking: {
                    type: "enabled",
                    budget_tokens: reasoning.budget,
                  },
                }
              : {}),
        };
      } else if (config.protocol === "gemini") {
        path = `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
        body = {
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          })),
          generationConfig: {
            maxOutputTokens: maxTokens + (reasoning?.budget || 0),
            ...(reasoning
              ? { thinkingConfig: { thinkingBudget: reasoning.budget } }
              : {}),
          },
        };
      } else {
        path =
          config.protocol === "ollama"
            ? "/v1/chat/completions"
            : "/chat/completions";
        body = {
          model,
          messages: [{ role: "system", content: system }, ...messages],
          max_tokens: maxTokens + (reasoning?.budget || 0),
          stream: true,
          ...(reasoning
            ? providerId === "openrouter"
              ? { reasoning: { effort: reasoning.effort } }
              : { reasoning_effort: reasoning.effort }
            : {}),
          ...(config.protocol === "ollama" || providerId === "localopenai"
            ? {}
            : { stream_options: { include_usage: true } }),
        };
      }
      const totalSignal =
        totalTimeoutMs > 0
          ? signal
            ? AbortSignal.any([signal, AbortSignal.timeout(totalTimeoutMs)])
            : AbortSignal.timeout(totalTimeoutMs)
          : signal;
      const response = await request(
        path,
        body,
        totalSignal,
        defaultConnectTimeoutMs,
        { onRetry },
      );
      let completed = false;
      for await (const event of sseEvents(response.body, {
        idleTimeoutMs,
        signal: totalSignal,
      })) {
        if (
          event.error ||
          event.type === "error" ||
          event.type === "response.failed"
        )
          throw new AppError(
            502,
            "The provider interrupted generation. Retry with the same or another selected model.",
          );
        if (event.type === "response.incomplete")
          throw new AppError(
            502,
            "The response reached the model output limit. Request a shorter result.",
          );
        const text =
          event.type === "response.output_text.delta"
            ? event.delta
            : event.type === "content_block_delta"
              ? event.delta?.text
              : event.choices?.[0]?.delta?.content ||
                event.candidates?.[0]?.content?.parts
                  ?.map((p) => p.text || "")
                  .join("");
        if (text) yield { text };
        const usage =
          event.response?.usage ||
          event.usage ||
          event.usageMetadata ||
          event.message?.usage;
        if (usage)
          yield {
            usage: {
              // Claude reports cached prompt tokens apart from the rest.
              input:
                (usage.input_tokens ||
                  usage.prompt_tokens ||
                  usage.promptTokenCount ||
                  0) +
                (usage.cache_read_input_tokens || 0) +
                (usage.cache_creation_input_tokens || 0),
              // Gemini reports thinking tokens apart from the answer; both are billed.
              output:
                (usage.output_tokens ||
                  usage.completion_tokens ||
                  usage.candidatesTokenCount ||
                  0) + (usage.thoughtsTokenCount || 0),
            },
          };
        if (
          ["response.completed", "message_stop"].includes(event.type) ||
          event.choices?.[0]?.finish_reason ||
          event.candidates?.[0]?.finishReason
        )
          completed = true;
        const reason =
          event.choices?.[0]?.finish_reason ||
          event.candidates?.[0]?.finishReason ||
          event.delta?.stop_reason;
        if (["length", "MAX_TOKENS", "max_tokens"].includes(reason))
          throw new AppError(
            502,
            "Generation reached the output limit. Request fewer items.",
          );
      }
      assert(
        completed,
        502,
        "The provider stream ended before completion. Retry generation.",
      );
    },
    async chat(request) {
      let text = "",
        usage = { input: 0, output: 0 };
      for await (const part of adapter.streamChat(request)) {
        text += part.text || "";
        if (part.usage)
          usage = {
            input: Math.max(usage.input, part.usage.input),
            output: Math.max(usage.output, part.usage.output),
          };
      }
      return { text, usage };
    },
    async embed(model, texts) {
      assert(
        ["openai", "openrouter", "ollama", "localopenai"].includes(providerId),
        400,
        "This provider does not have an embedding adapter.",
      );
      const result = await (
        await request(
          config.protocol === "ollama" ? "/v1/embeddings" : "/embeddings",
          { model, input: texts },
        )
      ).json();
      const vectors = result.data
        ?.sort((a, b) => a.index - b.index)
        .map((x) => x.embedding);
      assert(
        vectors?.length === texts.length &&
          vectors.every(
            (v) => Array.isArray(v) && v.length > 0 && v.every(Number.isFinite),
          ),
        502,
        "Provider returned invalid embeddings.",
      );
      return vectors;
    },
  };
  return adapter;
}
