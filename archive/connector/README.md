# Nerdvark Connector

Local, read-only helper that connects **one folder** on a Windows 10/11 computer to a Nerdvark Hub account.

- Files are searched on the computer. Nothing uploads; there are no full-file copies and no cloud index.
- For every question, a local **Allow once / Deny** window shows the question and the exact short snippets that would be sent. There is no always-allow option and no remote approval.
- Deny, closing the window, or pressing Escape sends `deny` with no snippets.
- If the local search finds nothing, the connector sends a signed `no_matches` with no snippets and no window is shown.
- At most **4 snippets**, **600 characters each**, **1,500 characters total**, from at most **3 files**. Each snippet is one matching line, whitespace-normalised and clipped with ellipses when long.
- Common secrets are redacted before preview: private key blocks are removed as a whole, and passwords, API keys, bearer/basic tokens, common key formats and 13–19 digit numbers become `[redacted]`. This is pattern-based best effort; the preview shows exactly what would be sent.
- Snippets exist only in memory while the window is open and are cleared after the signed decision is sent.
- The user's own Gemini, Groq, OpenRouter, Anthropic or OpenAI API key (plus optional Exa, Tavily or Serper search keys) is stored encrypted with Electron `safeStorage` in `secrets.json`. Keys never go into `config.json`, the CLI state file, logs, status events or the audit log. They are sent only with an `allow_once` result, and the Hub keeps them in memory for that one answer. Optional model choices travel the same way, and answers show a rough cost estimate.
- **Optional local model (Ollama):** Settings / Keys has **Check Ollama** (fixed address `http://127.0.0.1:11434`), a model picker, **Use Ollama on this computer** and **Save local model choice**. Nothing is checked or called until you press Check Ollama or have saved the opt-in and then press **Allow once**. After approval, the connector sends only that question and its approved snippets to Ollama here, signs the reply with the device key, and submits it; no AI key is sent on that path. The Hub returns provider `ollama` at cost `$0.00` without calling a cloud AI. If Ollama fails, the connector falls back to the keyed path. The local model has no web search. LM Studio is supported on the website, not by the Connector.
- **Local receipt log:** `activity-log.json` stays on this computer only (Electron `userData`; CLI next to the state file, override with `--activity-log FILE`). It records pairing start, every signed result (`allow_once`, `deny`, `no_matches`, including local reply text) and one rolling row for background polls/heartbeats. Each row shows the UTF-8 bytes of the JSON body sent, relative file names, the exact snippet text sent and a safe allowlist of fields. AI keys, device tokens, private keys and signatures are never written; an AI key shows as `AI key sent — hidden`. Up to 200 rows or 256 KB, oldest rows dropped first, mode 0600 where supported. The Status window has Refresh log and Clear receipt log. It is never sent to the Hub.

## What was reworked, and why

The build environment is Linux with no display, no Wine and no Windows runner. Therefore:

- **Connector core and CLI are complete and tested** headlessly against a live local Hub HTTP server.
- **The Electron app has a built-in smoke mode** (`npm run test:electron`). It launches the real app with a temporary profile and checks the status window, encrypted state store, and approval window (`Escape`, `Deny`, `Allow once`, concurrent request denial). It passes on Linux with a virtual display; on Windows it also requires DPAPI-backed `safeStorage` to be available.
- **Windows verification is automated by GitHub Actions** (`.github/workflows/connector-windows.yml`). It runs the connector tests on `windows-latest`, launches the Electron smoke test, builds the NSIS installer with `electron-builder`, silently installs it, launches the installed-app smoke test, and uploads the installer. The workflow is verified on a `windows-latest` runner (latest run 51052259443 with OpenRouter, Anthropic and Tavily keys): all steps passed, including the installed-app smoke test and installer upload. The installer is a per-user NSIS wizard with Desktop and Start Menu shortcuts.

## Files

| Path | Purpose |
| --- | --- |
| `src/search.js` | Folder guard, read-only walk, blocked names, limits, keyword scoring, redaction, snippet caps. |
| `src/signer.js` | Ed25519 device keys and canonical approval signing (including the optional signed local reply). |
| `src/local-model.js` | Fixed-address Ollama check and local answer call with approved snippets only; model setting validation. |
| `src/activity-log.js` | Local-only receipt log: allowlisted rows, redaction, 0600 file, 200-row/256 KB cap, rolling background row, clear. |
| `src/api.js` | Hub HTTP client (no redirects, JSON only, bearer device token, abort/timeout support). |
| `src/connector.js` | Pairing, long-poll loop, heartbeat, request handling, error/retry logic. |
| `src/ai-keys.js` | Key and model format checks for Gemini (`AIza` or `AQ.`), Groq, OpenRouter, Anthropic, OpenAI, Exa, Tavily and Serper, status booleans and merge helpers; shared by the core, IPC handlers and CLI. |
| `src/key-test.js` | One-request live key check for each provider; never returns the key. |
| `src/updates.js` | GitHub release check and safe platform asset picker. |
| `src/sample-folder.js` | Creates three small plain-text notes for a quick first question. |
| `src/state-file.js` | CLI state file with mode 0600; never writes AI keys and strips any found on load. |
| `cli.js` | Headless harness with an interactive `Allow once` / `Deny` text prompt. Used for local testing on any OS. |
| `electron/main.js` | Electron main process: tray, status window, pairing, approval windows, run loop. |
| `electron/preload.cjs` | Sandboxed preload exposing narrow IPC methods only. |
| `electron/smoke.js` | Built-in Electron smoke test used by `npm run test:electron` and the Windows workflow. |
| `electron/secure-store.js` | Splits non-secret config from secrets (private key, device token, pending pairing, AI keys) encrypted with `safeStorage`. |
| `electron/status.html`, `status.js`, `ui.css` | Local status, pairing and Settings / Keys window. |
| `electron/approval.html`, `approval.js`, `ui.css` | Local Allow once / Deny window. |
| `electron/assets/` | Generated tray and app icons (PNG). |
| `electron-builder.yml` | Build configuration for Windows NSIS, macOS DMG/ZIP and Linux AppImage/DEB. |
| `electron/assets/icon-1024.png` | 1024×1024 app icon for macOS and Linux builds. |
| `package-lock.json` | Locked Electron and electron-builder versions for repeatable installs. |
| `test/` | Node tests for search, signing, state encryption, and live-Hub integration. |

## Try the tested CLI harness

Requires Node.js 24+ (only built-ins are used by the core and CLI; no `npm install` is needed for the CLI).

```bash
# 1. Start a Hub locally (from the repo root):
cd hub/server && npm install && HUB_ORIGIN=http://localhost:8787 npm start

# 2. Pair this computer (from the repo root, second terminal):
cd connector
node cli.js pair --hub http://localhost:8787 --name "Test PC" --folder /path/to/one/folder

# 3. The CLI prints a code and a Hub URL. Open the URL, sign in (or create an account), approve the computer.
#    When pairing finishes, start the connector with your own AI key (kept in memory only):
node cli.js run --folder /path/to/one/folder --gemini-key YOUR_GEMINI_KEY
```

- `run` accepts `--gemini-key KEY`, `--groq-key KEY`, `--openrouter-key KEY`, `--anthropic-key KEY`, `--openai-key KEY` and optional `--exa-key KEY`, `--tavily-key KEY`, `--serper-key KEY`. It also accepts `--gemini-model NAME`, `--groq-model NAME`, `--openrouter-model NAME`, `--anthropic-model NAME` and `--openai-model NAME`. Add `--ollama-model NAME` to opt in to Ollama on this computer for that run (tried after Allow once, before AI keys). At least one answer key is required for the keyed path; a search key alone is rejected. Keys and models are used for that run only, stay in memory, and are never written to the state file. Without a key the connector still pairs and approves, and a local Ollama answer can still succeed; otherwise the Hub reports that no AI key was available for the answer.
- The receipt log defaults to `activity-log.json` next to the CLI state file; pass `--activity-log FILE` to choose another path. It is never sent to the Hub.
- `node cli.js status` shows hub URL, computer name, folder, paired yes/no, device ID, a key fingerprint, Ollama setting and the receipt log path. It never prints the private key, device token or AI keys.
- State defaults to `%APPDATA%\nerdvark-connector\state.json` on Windows, or `~/.config/nerdvark-connector/state.json` elsewhere; override with `--state FILE` or `NERDVARK_CONNECTOR_STATE`.
- `run` prints each question and its snippets locally and asks: type `allow` and press Enter to Allow once, or press Enter to Deny. There is no always-allow shortcut.
- The Hub's `/connect` page needs an account. If you use a different Hub address, pass `--hub` to `run` or pair again.

## Electron app on Windows

```powershell
cd connector
npm ci                  # installs Electron 45.x and electron-builder
npm start               # runs electron .
npm run test:electron   # smoke test: windows, store round-trip and approval window
```

The Electron binary downloads on the first `electron` command.

Expected flow on Windows 10/11:

1. Status window opens. Enter the Hub address (the real Hub HTTPS origin, for example `https://hub.example.com`) and a computer name, then **Choose folder…** and pick exactly one folder. The address is saved in the Connector config on this computer; the Hub's `HUB_ORIGIN` must match it. For the CLI, pass `--hub https://hub.example.com` or pair again. That folder is stored locally; only its base name (the folder label) is sent to the Hub.
2. In **Settings / Keys**, paste your own answer key (Gemini, Groq, OpenRouter, Anthropic or OpenAI) and optional Exa, Tavily or Serper search keys. Press **Test** to check a key (the page test button only sends the typed or saved key to the provider; it does not save it), optionally set model names under **Model choices**, then press **Save keys and models**. Keys are checked for basic format, stored encrypted with `safeStorage`, and shown as "Saved on this device only". **Remove key** deletes a saved key. Without a saved answer key, questions can still be approved, but the Hub may have no key to write the answer. Use **Create and use a sample folder** to try three ready-made notes.
3. Press **Pair this computer**. The app generates an Ed25519 key pair, asks the Hub for a pairing code, displays the code, and opens the Hub approval page in the default browser. Approve it while signed in to your account.
4. The status window shows **Paired** and **Running**. The app stays in the system tray when the window is closed. The tray menu has status, Open Nerdvark Connector, Open Hub, Start when I sign in, Check for updates and Quit. Starting when you sign in is on by default and starts the app hidden in the tray. The connector pauses while the computer sleeps and reconnects when it wakes. The Status panel has **Check for updates** and **Download update**; downloads open the matching GitHub release asset in your browser (the app is not code-signed).
5. When a question arrives, a new always-on-top window opens with **Deny** focused. It shows the computer name, folder label, question, request expiry countdown and every snippet. **Allow once** sends only those snippets; if you opted in to Ollama, the connector first asks the local model with those approved snippets and submits the signed local answer (no AI key is sent). If Ollama is off or fails, it sends your AI key so the Hub can write one answer. **Deny**, Escape, or closing the window sends `deny` with no snippets and no key. The Allow button is disabled if the request expires. Pressing Enter never approves unless the Allow once button itself has focus.
6. If the computer is disconnected from the Hub account, the next poll/heartbeat returns 401 and the app stops, clears the device token, shows the status window and asks you to pair again. Saved AI keys stay encrypted on the computer.
7. The **Receipt log (this computer only)** panel shows what the connector sent: pairing start, signed results, and one rolling row for background polls/heartbeats. It shows sent snippet text and local answer text, byte counts and `AI key sent — hidden` when a key was sent. **Refresh log** reads the file again; **Clear receipt log** empties it. The log lives in `activity-log.json` under Electron `userData` (mode 0600 where supported) and is never sent to the Hub.

Electron hardening in the app:

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for both windows.
- Both windows load only local `file://` HTML with a strict CSP meta tag (`default-src 'none'; script-src 'self'; style-src 'self'`).
- Navigation (`will-navigate`) and new windows (`setWindowOpenHandler`) are denied. External URLs are opened only when their origin matches the configured Hub URL.
- The renderer gets no filesystem, key or token access and never receives saved key values back. The private key, device token and AI keys are encrypted with `safeStorage` (DPAPI on Windows) in `secrets.json` under Electron's `userData` folder; non-secret config is in `config.json`. The status window only receives booleans that show whether each key is saved. If `safeStorage` is unavailable, pairing and key saving refuse to write secrets. Keys are never written to the audit log, status events or state files in plain text.
- Only one approval window can exist at a time; an unexpected second concurrent request is denied, never auto-approved. Pending requests are denied on quit.

### Installer and Windows CI

`electron-builder` is a devDependency, and `electron-builder.yml` builds an unsigned x64 per-user NSIS installer (no admin rights needed) with Desktop and Start Menu shortcuts enabled:

```powershell
cd connector
npm run dist:win
# output: dist\Nerdvark-Connector-Setup-<version>.exe
```

The workflow in `.github/workflows/connector-windows.yml` runs on `windows-latest` when connector or Hub files change, on pull requests, and on manual dispatch. It:

1. Runs `npm ci` in `hub/server/` and `connector/`, then `npm test` in `connector/`.
2. Runs `npm run test:electron` against the unpackaged app.
3. Runs `npm run dist:win` to build the NSIS installer.
4. Installs the installer silently (`/S`) and runs `--smoke-test` on the installed executable.
5. Checks Desktop and Start Menu shortcuts, reinstalls the installer (upgrade/reinstall check), then runs the installed-app smoke test again, uninstalls silently and checks the app and shortcuts are removed.
6. Uploads the installer as the `nerdvark-connector-windows-setup` artifact.

The installer is not code signed, so Windows may show a SmartScreen warning. It uses the 256×256 PNG icon; a multi-size `.ico` is not included yet. The workflow is verified on a `windows-latest` runner for the 0.1.0 build; the 0.2.0 run adds the shortcut, reinstall and uninstall checks recorded in `DEPLOYMENT.md`.

### macOS and Linux builds

```bash
cd connector
npm run dist:mac     # on macOS: DMG + ZIP for x64 and arm64
npm run dist:linux   # on Linux: AppImage + DEB for x64
```

`electron-builder.yml` uses `electron/assets/icon-1024.png` for macOS and Linux. Builds are unsigned (`CSC_IDENTITY_AUTO_DISCOVERY=false`). `.github/workflows/connector-desktop.yml` runs connector tests, the unpackaged Electron smoke test, builds, a packaged-app smoke test (mounted `.app` on macOS, extracted AppImage under `xvfb-run` on Linux), checks the files and uploads artifacts. The desktop workflow was added in 0.2.0; check `DEPLOYMENT.md` for its run result.

## Local search rules

- **One folder.** The chosen path is resolved with `realpath`; a missing path or a file is rejected. The connector stores the absolute path locally and sends the Hub only `path.basename(folder)` (max 60 characters) as a label.
- **Read-only.** Only `readdir`, `lstat`, `realpath`, `stat` and `readFile` are used. No write, rename or delete call exists in the search path.
- **Allowed extensions:** `.txt`, `.md`, `.markdown`, `.rst`, `.csv`, `.log` (case-insensitive).
- **Skipped:** symlinks and junctions (entries whose real path leaves the allowed root), hidden files and folders (names starting with `.`), `node_modules`, `venv`, `__pycache__`, `secrets`, `credentials`, common credential files (`id_rsa`, `id_ed25519`, `authorized_keys`, …), and file stems such as `passwords`, `secrets`, `credentials`, `tokens`, `api-keys`, `private-key`.
- **Scan limits:** at most 2,000 candidate files, 20 MB read in total, 1 MB per file, 20,000 directory entries, depth 12. Files larger than 1 MB are skipped; scanning stops when a limit is reached and reports `truncated: true` in local stats.
- **Binary files** (NUL in the first 8 KB, or too many invalid UTF-8 replacements) are skipped.
- **Matching:** the question is tokenised to lower-case words/numbers (Unicode-aware), with common English function words and phrases like "notes", "file", "document" removed; up to 12 unique terms. Simple endings are tried (`-s`, `-es`, `-ed`, `-ing`, trailing `e`) to match "decide" with "decided". Short terms need a word boundary. Every file's matching lines are scored by how many query terms they contain, with exact-term hits worth more than stem hits.
- **Snippets:** the best line from up to 3 files first, then remaining slots filled by score, capped at 4 snippets / 600 characters each / 1,500 characters total. A line is whitespace-normalised, redacted, then clipped around the first query match with leading/trailing `…` to fit 600 characters. A snippet that would push the total over 1,500 is skipped. File labels are relative to the allowed folder with `/` separators, never absolute paths.
- The question text is used only locally for matching. It is never written to disk or included in status messages.

Redaction examples covered by tests: `password = "…"`, `db_password=…`, `api_key: sk-…`, `Authorization: Bearer …`, `access_key = AKIA…`, `token: "…"`, 16-digit card-like numbers, and multi-line `-----BEGIN PRIVATE KEY-----` blocks (removed before the file is split into lines, so key body lines can never become snippets). Dates such as `2026-12-21` are left readable.

## Hub protocol used by the connector

1. `POST /api/devices/pair/start` with `{deviceName, publicKey, folderLabel}` → `{deviceCode, userCode, verificationUrl, expiresAt, intervalMs}`. The connector stores its key pair locally and shows the code/URL.
2. The connector polls `POST /api/devices/pair/token` every 1.5 s (configurable in code/tests) until `{status:"approved", token, deviceId, deviceName}` or an expiry/consumed error. The token is returned once and stored locally.
3. `POST /api/devices/heartbeat` every 20 s with `{folderLabel}`; `POST /api/devices/poll` is a long-poll (server holds it up to 25 s) that returns `{request:{requestId, question, expiresAt}}` or `{request:null}`.
4. On a request: search locally. No matches → sign and submit `no_matches` with `[]`. Otherwise show the local approval window. `allow_once` sends exactly the snippets shown; any other answer, window close or error sends `deny` with `[]`.
5. `POST /api/connector/results` with `{requestId, decision, expiresAt, snippets, signature}` and, on `allow_once` only, either a signed `localReply: { reply, model, usage? }` from the opt-in Ollama model (no AI key is sent) or the normal `aiKeys: { gemini?, groq?, openrouter?, anthropic?, openai?, exa?, tavily?, serper? }` from the encrypted store plus optional unsigned `models: { gemini?, groq?, openrouter?, anthropic?, openai? }`. `expiresAt` is 120 s from signing; the Hub also enforces the original request TTL and accepts result expiry up to 15 minutes ahead. Keys are not part of the signature and are never stored, logged or audited; the Hub holds them in memory for that one answer and drops them when the answer finishes.

Signature (Ed25519, base64url, SPKI DER public key registered at pairing):

```text
JSON.stringify([requestId, deviceId, decision, expiresAt, snippets.map(s => sha256(JSON.stringify([s.file, s.text])))])
```

When `localReply` is present, one more element is appended before the final `]`: `sha256(JSON.stringify([localReply.reply, localReply.model, localReply.usage.inputTokens || 0, localReply.usage.outputTokens || 0]))`. Results without `localReply` keep the original form, so existing signatures still verify. Changing any field, the snippet text/file, the local reply, its model or its usage, the order or the count invalidates the signature. The optional `aiKeys` field is outside the signature and is never sent when a local reply is used; it is format-checked by the Hub and used only with a valid signature for a waiting request. The Hub verifies against the device public key for the bearer token, consumes the pending request once, and only then returns the signed local answer at `$0.00` or calls the AI with the user's key. A revoked device token gets 401 immediately; long-polls are woken with 401 so the app can stop promptly.

## Tests

```bash
cd connector
npm test
```

Tests need no install in `connector/` (Node built-ins only) but they import the Hub app from `../hub/server`, so run `npm install` in `hub/server/` first. Coverage:

- `test/search.test.js` — allowed extensions, blocked names/dirs, symlinks, read-only behavior, caps, clipping, 1,500-total drop rule, redaction (including private key blocks), stopwords/stemming/boundaries, binary/large files, scan-limit truncation, folder guard, whitespace normalisation.
- `test/signer.test.js` — Ed25519 key generation, canonical signing, cross-verification with the Hub verifier, tamper checks, malformed signatures.
- `test/state.test.js` — CLI state round-trip and permissions, SecureStore config/secrets split with fake encryption (including AI keys), corrupt secrets and unavailable encryption, AI key format checks and merge rules, CLI state never writing or loading AI keys, Hub API URL and error handling.
- `test/connector.test.js` — live local Hub over HTTP: pairing, state persistence, allow / deny / no_matches / non-exact answer / approver error / redaction, online heartbeat, snippet-free and key-free status/state/audit, AI keys and model choices sent only with `allow_once` and dropped when absent, device revocation stopping the loop, signed-result tampering over HTTP, pairing cancellation and error cases.
- `test/local.test.js` — local Ollama check and ask use only the fixed loopback address and only the question plus approved snippets; no call before Allow once or without opt-in; signed local replies verify and reject tampering; no AI key is sent on the local path; keyed fallback works; live Hub test for provider `ollama` at `$0.00` without calling the keyed AI.
- `test/activity-log.test.js` — pairing and signed-result receipts, exact sent snippets and local reply, exact UTF-8 body bytes, `AI key sent — hidden`, secrets (AI keys, device token, private key, signature) never written, direct-caller redaction, one rolling background row, 200-row/256 KB caps with oldest dropped, reload, clear, damaged file recovery and 0600 permissions.
- `test/extras.test.js` — live key-test requests with mocked providers (no real keys), GitHub release update checks and safe asset picking, and sample folder file creation.

## Not verified here

- The Windows GitHub Actions workflow passes on `windows-latest` (connector tests, unpackaged Electron smoke, NSIS build, silent install, installed-app smoke and installer upload); the run is recorded in `DEPLOYMENT.md`. The 0.2.0 run also checks shortcuts, reinstall and uninstall.
- The macOS and Linux workflows and real installers are built and smoke-tested on GitHub runners; a manual install on a real Mac or Linux desktop, a real tray icon, launch-at-login, and sleep/resume were not manually exercised here.
- Real Windows DPAPI / macOS Keychain / Linux keyring `safeStorage` behavior depends on the OS; the local Linux smoke uses whatever `safeStorage` backend the host offers and skips secret storage checks when none is available.
- Code signing is not set up (installers are unsigned), and updates are downloaded manually through the browser rather than installed in place.
- Live provider calls with real keys are mocked in tests; no real keys are stored in this repo or sent by CI.
- Real Ollama installs, model downloads and local network permission prompts were not run here; local-model calls use mocked loopback responses and real local HTTP mocks. The new local-model and receipt-log controls are syntax-checked and covered by smoke assertions, but the full Electron window flow still needs a real display/CI run.
