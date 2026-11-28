# Folio v1.1.0

Hardening, a local OpenAI-compatible provider and a split of the largest files (PR #15). No database change.

## New

- **Local OpenAI-compatible server.** Connect llama.cpp's `llama-server`, LM Studio, vLLM or LiteLLM running on this computer. The address must be `127.0.0.1`, `localhost` or `::1`; an API key is optional. Chat and embeddings both work. Needs `ALLOW_LOCAL_MODELS=true` (on by default in the desktop app).
- **Chat without sources in broader-knowledge mode.** Strict mode still needs at least one source.
- **Answers render as Markdown while they stream**, through the same safe renderer as finished answers.

## Reliability

- Provider calls retry up to two times on HTTP 429 and 5xx before the answer starts, honouring `Retry-After`. Remote providers time out after 20 s without a response, local servers after 180 s (model loading), and any provider after 60 s of silence mid-answer.
- Your chat message is saved when the first word of the answer arrives, so a failed call leaves no orphan message.
- Two sources are processed at once, and a busy database no longer stops the ingestion queue.
- Retrieval loads only the passages it picked instead of every passage of the selected sources.
- Sessions renew for 7 days when you use Folio within a day of expiry.
- The desktop app deletes old downloaded installers from the temp folder.

## Fixes

- A shared notebook's export no longer contains the quiz answer keys for read-only viewers.
- Renaming a resource no longer requires sending its title.
- A malformed stored password hash fails sign-in instead of throwing.

## Code

`server/app.js` is split into `server/routes/{providers,collections,notebooks,resources}.js`; `public/app.js` is split into `public/ui/{i18n,icons,markdown}.js`.

## Checks

142 backend tests, browser scenarios, type checking, ESLint and `pnpm audit --prod` passed in CI. The tests use a mocked AI provider.

**Not verified:** a live llama.cpp or LM Studio server, and retry behaviour against a real rate-limited provider.
