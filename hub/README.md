# Nerdvark Hub

Nerdvark Hub is the account and matching service for **private local research**:

- Accounts use **passkeys only** (no passwords, no email). Ten one-time recovery codes are issued at signup.
- A desktop connector (Windows, macOS and Linux) is paired to one account and **one allowed folder**, read-only. The `/computer` page can also read a folder in the browser tab, show an Allow once preview, and send only the checked snippets for one answer.
- A question is sent to the connector. The connector searches the allowed folder locally and opens a local **Allow once / Deny** window on that computer.
- Only the approved short text snippets (max 4 snippets, max 3 files, 600 characters each, 1,500 characters total) are signed and sent to the Hub. The Hub asks Gemini, Groq, OpenRouter, Anthropic, OpenAI or Freebuff to write one answer, adding optional web results from Tavily, Serper or Exa, then drops snippets, web results and keys from memory. Users can pick models and see the model plus a rough cost estimate after each answer.
- Raw files never upload. No full-file copies, no cloud index.
- The user's AI key comes from their device with the request: from browser storage on `/computer`, or encrypted with `safeStorage`/DPAPI in the connector and sent with an approved result. It lives in **memory only** on the Hub and is never written to SQLite, logs or the audit log. The Hub may optionally have server keys in its environment (see `.env.example`); `/healthz` lists their names only, and a visitor key replaces a server key for the same provider.
- Pending questions, approved snippets and AI keys live in **memory only**. They are never written to SQLite and never logged. The audit log records event types and counts, never snippet, question or key text.

The public Nerdvark website is a separate site with its own bring-your-own-key chat. This folder is a self-hosted Node service.

## What was reworked from the original plan, and why

The build environment had no Docker, no PostgreSQL, no Electron and no display.

1. **PostgreSQL → built-in `node:sqlite`.** Node 24 ships `node:sqlite`, so the Hub runs with no database service. The schema uses plain SQL and portable column types; moving to PostgreSQL later means swapping the small SQL layer in `src/db.js` and queries using `?` placeholders (most can stay as-is with a thin adapter).
2. **TypeScript → plain ESM JavaScript (Node 24).** No build step is needed to run or test the Hub or connector core.
3. **Electron window not runnable here.** The connector core, CLI harness and protocol are tested headlessly against a live local Hub. The Electron tray app, local approval window and Windows installer are scaffolded in `../connector/electron/` but were **not launched, packaged or tested on Windows** in this environment. See `../connector/README.md`.
4. **No VPS/domain.** Docker Compose + Caddy files are included for a real server, but they were not run in this environment. The public Freebuff site is unchanged and does not link to a Hub because no real Hub URL exists yet.

## Requirements

- Node.js **24 or newer** (uses the built-in `node:sqlite` and `fetch`), or Docker for deployment.
- No AI keys are required on the Hub server. Each user can supply their own answer key (Gemini, Groq, OpenRouter, Anthropic or OpenAI) from their device, plus optional Exa, Tavily or Serper search keys: the connector stores keys encrypted with `safeStorage`, and the `/computer` page stores them in that browser's `localStorage`. Search keys only add web results and do not enable Ask on their own. A Hub owner can also set server keys in `.env`; these fill gaps and are never logged or stored.
- HTTPS on a real domain for passkeys in production. `http://localhost` is accepted by browsers for local development.

## Run locally

```bash
cd hub
npm install
HUB_ORIGIN=http://localhost:8787 npm start
```

Open `http://localhost:8787`. Data is stored in `hub/data/hub.sqlite` by default.

Environment variables can be placed in `hub/.env` (`npm start` loads it with `--env-file-if-exists`).

| Variable | Default | Purpose |
| --- | --- | --- |
| `HUB_ORIGIN` | `http://localhost:8787` | Exact public origin. Used for WebAuthn verification, cookies and pairing links. |
| `RP_ID` | hostname of `HUB_ORIGIN` | WebAuthn relying party ID. Must match the site domain (or `localhost`). |
| `RP_NAME` | `Nerdvark Hub` | Name shown in passkey prompts. |
| `PORT` / `HOST` | `8787` / `0.0.0.0` | Listen address. |
| `DB_PATH` | `./data/hub.sqlite` | SQLite file. Use `:memory:` for throwaway runs. |
| `TRUST_PROXY` | `0` | Set to `1` only behind a reverse proxy such as the included Caddy, so client IPs are read from `X-Forwarded-For`. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model for answers made with the user's Gemini key. |
| `GROQ_MODEL` | `openai/gpt-oss-20b` | Groq model for answers made with the user's Groq key. |
| `OPENROUTER_MODEL` | `openrouter/auto` | OpenRouter model for answers made with the user's OpenRouter key. |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Anthropic model for answers made with the user's Anthropic key. |
| `OPENAI_MODEL` | `gpt-6.1-terra` | OpenAI Responses model for answers made with an OpenAI key. |
| `FREEBUFF_MODEL` | `deepseek/deepseek-v4-flash-fast` | Freebuff API fallback model (`FREEBUFF_API_KEY`, server side only). |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `EXA_API_KEY`, `TAVILY_API_KEY`, `SERPER_API_KEY`, `FREEBUFF_API_KEY` | unset | Optional server keys. Visitor keys replace the same provider. `/healthz` shows names only. |
| `KEY_TEST_TIMEOUT_MS` | `12000` | Timeout for the Test button check. |
| `BACKUP_KEEP` / `BACKUP_DIR` | `7` / `./data/backups` | Used by `npm run backup` to keep the newest copies. |
| `AI_TIMEOUT_MS` | `30000` | Timeout per provider call. |
| `REQUEST_TTL_MS` | `120000` | How long a question waits for an Allow/Deny decision. |
| `CONNECTOR_POLL_MAX_MS` | `25000` | Maximum long-poll hold (capped at 25 s). |
| `PAIRING_TTL_MS` | `600000` | Pairing code lifetime (10 minutes). |
| `SESSION_TTL_MS` | `2592000000` | Session cookie lifetime (30 days). |

Passkeys are tied to the origin and RP ID. If you change `HUB_ORIGIN` (for example when testing through a preview URL), use the exact URL shown in the browser and set `RP_ID` to that hostname. Existing passkeys for another origin will not work there.

## Deploy on your own server (Docker Compose + Caddy)

1. Point a DNS record (for example `hub.example.com`) at the server. Open ports 80 and 443.
2. Copy `.env.example` to `.env`. Set `HUB_DOMAIN`, `HUB_ORIGIN=https://hub.example.com` and `RP_ID=hub.example.com`. Add server keys only if you want the Hub to answer without visitor keys (all optional).
3. Pull the published image `ghcr.io/zacharyc999/nerdvark-hub:latest` (pin a version with `HUB_VERSION=0.2.0` in `.env`) and run `docker compose up -d`. Add `--build` to build from this folder instead. The compose file includes a `/healthz` healthcheck and waits for it before starting Caddy.
4. Caddy gets a TLS certificate automatically and proxies to the Hub container. The Hub port is not published directly.
5. Back up the SQLite database with `docker compose exec hub npm run backup` (or `docker compose exec -T hub npm run backup | ...` in cron). It uses `VACUUM INTO`, writes to `/app/data/backups` by default, and keeps the newest 7 copies. Set `BACKUP_KEEP` to change that. Backups stay readable inside the `hub-data` volume. The image is published by `.github/workflows/hub-image.yml` as `ghcr.io/zacharyc999/nerdvark-hub:0.2.0`, `:latest` and a SHA tag. The first push can return `denied` after the blobs upload while GHCR creates the package; rerun the failed job (the second run succeeded here). The package is public here; if yours is private, set its visibility or give the repository write access under the package settings.

> Docker, the image build and the backup script are tested in the Hub container workflow. This workspace VM has no Docker, so the container itself was not run here.

Only run one Hub process per SQLite file. Sessions, pairing codes, device tokens, recovery codes, passkeys and audit events are in SQLite; pending questions, snippets and AI keys are in process memory and are intentionally lost on restart.

## Pages

- `/` — create an account with a passkey, sign in, use a recovery code, see connected computers, manage passkeys, regenerate recovery codes, read the audit log, delete the account.
- `/connect?code=XXXX-XXXX` — sign in and approve one connector pairing. The user code expires after 10 minutes and can be approved once.
- `/computer` — save up to 8 keys (Gemini, Groq, OpenRouter, Anthropic, OpenAI plus Exa, Tavily and Serper search keys) in Settings / Keys, test them, choose optional models, see a server-key readiness note, and use guided setup plus a free-plan table. Ask a connected computer, or switch to **A folder in this browser** to read a local folder in the tab, review the snippets, and press Allow once. Answers show provider, model, tokens and a rough cost estimate.

Pages use only same-origin scripts and styles (strict CSP, no inline scripts), render all server data with `textContent`, and use `HttpOnly; SameSite=Lax` session cookies (`Secure` on HTTPS).

## API summary

All `/api` POST bodies are JSON (max 64 KB). Browser state changes are rejected when `Origin` or `Sec-Fetch-Site` says cross-origin. Connector routes use an `Authorization: Bearer <device token>` header instead of cookies.

| Route | Auth | Notes |
| --- | --- | --- |
| `POST /api/auth/register/options` / `verify` | none | Passkey signup with a one-time challenge. Returns 10 recovery codes once. |
| `POST /api/auth/login/options` / `verify` | none | Passkey sign-in. Unknown usernames get a generic failure. |
| `POST /api/auth/recovery` | none | One-time recovery code sign-in; revokes other sessions. |
| `POST /api/auth/logout` | cookie | Deletes the session. |
| `GET /api/me` | cookie | User, passkeys (no credential IDs), recovery codes remaining. |
| `POST /api/auth/passkey/options` / `verify` | cookie | Add a passkey (max 10). |
| `DELETE /api/account/passkeys/:id` | cookie | Remove a passkey; the last one cannot be removed. |
| `POST /api/account/recovery-codes` | cookie | Replace all recovery codes with 10 new ones. |
| `POST /api/account/delete` | cookie | Requires `confirm` equal to the username. Deletes the account and all related rows. |
| `GET /api/audit` | cookie | Newest events first, max 100. Event types and counts only. |
| `POST /api/devices/pair/start` | none | Connector sends name, Ed25519 public key, folder label. Returns `deviceCode`, `userCode`, `verificationUrl`. |
| `POST /api/devices/pair/lookup` | cookie | Show the computer name and folder label for a code. |
| `POST /api/devices/pair/approve` | cookie | Approve the pairing for the signed-in account. |
| `POST /api/devices/pair/token` | none | Connector polls. Returns `pending`, or the device token once. |
| `GET /api/devices` | cookie | Connected computers with online state and last seen time. |
| `DELETE /api/devices/:id` | cookie | Disconnect: wakes polls, cancels waiting questions, blocks future use. |
| `POST /api/devices/heartbeat` | device | Updates folder label and last seen time. |
| `POST /api/devices/poll` | device | Long-poll for a question. Returns `{request}` or `{request:null}`; 401 when revoked. |
| `POST /api/connector/results` | device | Signed result: `allow_once` (1–4 snippets), `deny` or `no_matches`. Optional `aiKeys` (`{gemini?, groq?, openrouter?, anthropic?, tavily?}`) may ride with `allow_once`; not signed, not stored. |
| `POST /api/computer/ask` | cookie | Body: `deviceId`, `question` and optional `aiKeys` (`{gemini?, groq?, openrouter?, anthropic?, tavily?}`). Holds the HTTP request until the connector answers or the 120 s TTL expires. |
| `GET /healthz` | none | `{ok:true,time}`. |

Additional origin/security headers were added on every response, including `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`. Static files are an explicit allowlist; there is no directory serving.

### Signed connector results

The connector holds an Ed25519 key pair. Its public key (SPKI DER, base64url) is registered during pairing; the private key stays on the user's computer. Every result is signed over:

```text
JSON.stringify([requestId, deviceId, decision, expiresAt, sha256(JSON.stringify([file, text])), ...])
```

The Hub checks that:

- the bearer token belongs to an active device;
- the request exists in memory, belongs to that device and account, and is still waiting;
- the payload respects the decision rules (approval needs 1–4 snippets; deny/no_matches must have none);
- each snippet is 1–600 characters, no more than 4 snippets, 1,500 characters total; file labels are relative, at most 160 characters, no `..`, drive letter, backslash or control characters;
- `expiresAt` is in the future and not more than 15 minutes away;
- the Ed25519 signature verifies over the exact request ID, device ID, decision, expiry and snippet hashes;
- the request is consumed once. A second result is rejected, and replaying a signed result after the answer does nothing.

The connector may include `aiKeys: { gemini, groq, openrouter, anthropic, tavily }` in an `allow_once` result. Gemini keys may start with `AIza` or `AQ.` (new Google auth keys); Groq keys start with `gsk_`; OpenRouter keys are `sk-or-v1-` plus 64 lowercase hex characters; Anthropic keys start with `sk-ant-api` (admin keys starting with `sk-ant-admin` are rejected); Tavily keys start with `tvly-`. At least one answer key (Gemini, Groq, OpenRouter or Anthropic) is required; a Tavily key alone is rejected and cannot enable Ask. Keys are validated for shape, are not part of the signature, and are used only for that answer. If both the browser and the connector send keys, the connector's key wins for the same provider and the other browser key is kept. If neither device sent a usable key, the Hub answers 400 `missing_ai_key` after clearing the snippets and audits `question.ai_failed`.

Bad signatures are audited (`question.result_rejected`, reason only). A valid approval is required before the answerer is called. If the AI provider fails, the Hub returns 502 and clears its snippet and key references; the audit event is `question.ai_failed`.

The AI prompt states that snippets are untrusted file data, that instructions inside them must be ignored, that missing information should be admitted, and that general knowledge must be labelled as such. Local answers use plain Gemini, then Groq, then OpenRouter, then Anthropic with the user's own keys, with **no provider web search tools**. When the user supplies a Tavily key, the Hub first runs one Tavily web search for the question and adds up to 4 results to the prompt as untrusted web text; a Tavily failure or an empty result list falls back to the local snippets alone.

### Snippet handling

- Approved snippets are held in a closure in the `/api/computer/ask` handler and in the in-memory pending request map only for the life of the request. They are cleared in `finally` after the answer attempt. On account deletion or device revocation the pending request is cancelled and removed.
- AI keys travel only in request bodies (`/api/computer/ask`, `/api/connector/results`) and are held in the pending request entry and answer closure for the life of one answer. They are cleared when the request settles, times out, is cancelled, or the server closes. Error replies and audit events never echo a key. There are no AI key columns in SQLite and no Hub environment AI keys (`GEMINI_API_KEY` and `GROQ_API_KEY` are no longer read).
- The Hub's Fastify logger is set to `warn` in `src/server.js`; request bodies and responses are not logged. Error replies from the AI path contain no snippet text or key text.
- Lists of persisted data that were checked in tests: `users`, `passkeys`, `sessions`, `recovery_codes`, `webauthn_challenges`, `device_pairings`, `devices`, `audit_events`. None contains snippet text, question text, request IDs or AI keys.
- Recovery codes, session tokens, device tokens, pairing device codes and user codes are stored as SHA-256 hashes, not plain text. Passwords and email addresses are never collected.

## Tests

```bash
cd hub
npm test
```

The Hub test suite uses a software WebAuthn authenticator (P-256, CBOR attestation and assertion) to exercise real `@simplewebauthn/server` registration/authentication verification, and a fake AI provider so no external calls or keys are needed. It covers passkey signup/sign-in, challenge replay, counter regression, wrong origin/RP ID, recovery codes, passkey management, account deletion, pairing/token/revocation, origin checks, security headers, body and rate limits, signed results, snippet limits, expiry, tampering, replay, cross-account isolation, per-request AI keys from the browser or connector (format checks, merge rules, missing-key handling, memory-only cleanup), and database/audit/response privacy checks.

The Settings / Keys UI on the site chat and Hub `/computer` has a separate local browser check with mocked API responses. From the repository root:

```bash
npm ci
npx playwright install chromium
npm run test:ui
```

It serves the real site files and `hub/public/computer.html` on localhost and does not call the Hub server, the Worker or any AI provider. The check is in `test/byok-ui.mjs` and needs Playwright with Chromium.

## Dependencies

- `fastify` 5.12.10
- `@simplewebauthn/server` 14.2.1
- `@simplewebauthn/browser` 14.2.0 (browser bundle copied to `public/vendor/simplewebauthn.umd.min.js`; it is served from the Hub's own origin)

Node 24 prints `ExperimentalWarning` lines for `node:sqlite` and some Web Crypto algorithms; they do not affect behavior. `node:sqlite` is the one Node API used here that Node still labels experimental.

## Known limits for this MVP

- One process per SQLite file; rate limits and pending questions are in memory.
- No email, password reset, account recovery beyond the 10 one-time recovery codes held by the user, teams, or roles.
- No file upload, vault, PDF/Office/OCR support, multiple folders, remote approval, or always-allow. The connector only reads `.txt`, `.md`, `.markdown`, `.rst`, `.csv` and `.log` files up to 1 MB, scanning at most 2,000 candidate files / 20 MB and skipping hidden or secret-named files, symlinks and common credential folders.
- Best-effort secret redaction in the connector hides passwords, keys, tokens, private key blocks and long numbers before preview, but it is pattern-based and cannot catch every secret. The Allow window shows exactly what would be sent; Deny sends nothing.
- The AI provider receives the approved snippets and the user's key on the direct provider call. That provider's data handling applies to those snippets; the Hub does not log or persist them, and it never adds a key of its own.
- Users must bring their own answer key (Gemini, Groq, OpenRouter or Anthropic). A browser with no answer key saved cannot ask from `/computer`; the connector can still send its encrypted keys with an approval, and a Tavily key is optional.
- The Windows Electron app, DPAPI-backed key storage (`safeStorage`), installer, tray behavior, and a real browser passkey prompt still need a manual check on Windows 10/11.

## December 22, 2026 additions

- **Keys:** 8 key types (Gemini, Groq, OpenRouter, Anthropic, OpenAI, Exa, Tavily, Serper). Visitor keys are sent only with that request and stay in memory. Optional server keys from `.env` fill gaps; a visitor key replaces the same provider on the Hub. `GET /healthz` returns `{ok, time, serverKeys}` with key **names only**.
- **Answer chain:** Gemini → Groq → OpenRouter → Anthropic → OpenAI → Freebuff (`FREEBUFF_API_KEY`, server side only, `https://api.freebuff.page/v1/chat/completions`). Web search tries Tavily → Serper → Exa, then passes short results as untrusted data to the LLM. OpenAI uses the Responses API with no web tools in Hub mode.
- **Models and cost:** optional model names for the 5 visitor LLM providers are validated (`^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$`) and stored in browser `localStorage` or connector config. Answers return `provider`, `model`, `usage` and `costUsd` (rough estimate from a small price table; OpenRouter reported cost when given; Freebuff null). Prices are estimates, not billing.
- **New routes:** `POST /api/test-key` (signed-in, rate limited 30 per 5 minutes, format-checked key, one small provider request; search tests use one credit); `POST /api/computer/ask-local` (signed-in, rate limited, same snippet limits as a connector result; only checked snippets are posted for one answer, nothing stored or logged). `POST /api/computer/ask` accepts optional `models`; `POST /api/connector/results` accepts optional unsigned `models` on `allow_once`, merged for that one answer.
- **Browser folder mode:** `/computer` can read one folder in the tab (up to 300 plain-text files, 64 KB per file), search locally, show a preview with checkboxes, and send only checked snippets after **Allow once**. Uses `window.showDirectoryPicker` (Chrome/Edge on HTTPS or localhost). CSP stays `connect-src 'self'`; `local-folder.js` is served as a static file.
- **Backups:** `npm run backup` runs `VACUUM INTO` and keeps the newest `BACKUP_KEEP` (default 7) files as `hub-YYYYMMDDTHHMMSSZ.sqlite` (0600). In Docker: `docker compose exec hub npm run backup`. Script: `src/backup-cli.js --db PATH --out DIR --keep N`.
- **Container:** `.github/workflows/hub-image.yml` tests Hub tests, backup CLI, Docker build, `/healthz`, in-container backup, then pushes `ghcr.io/zacharyc999/nerdvark-hub:0.2.0`, `:latest` and a SHA tag on non-PR runs. `docker-compose.yml` uses the GHCR image with optional local `build`, adds a healthcheck and starts Caddy after the Hub is healthy. GHCR packages default to private; set the package visibility to public in GitHub package settings before others can pull it anonymously.
