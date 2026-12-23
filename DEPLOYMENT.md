# Nerdvark deployment

Last updated: December 22, 2026

## Repo layout (December 22, 2026)

- `site/` — public site files, Worker, local server, `assets/`, `site/scripts/build-site.mjs`, and site tests.
- `hub/server/` — Hub server source, public pages, tests, Docker/Compose files, deploy script, and README.
- `hub/desktop/` — Hub desktop app source, Electron files, tests, and README.
- `connector/` — Connector app source, Electron files, tests, and README.
- Root keeps the shared tooling and docs: `.github/workflows/`, `DEPLOYMENT.md`, `package.json`, `package-lock.json`, `wrangler.jsonc`, `freebuff-site.json`, `.assetsignore`, `.gitignore`, and `site-id.txt`.

Older records below may name files by their old paths; current commands and paths use this layout.

## Public URL

- Public site (real domain): https://nerdvark.com/
- Cloudflare Pages project: `nerdvark-site` (the `nerdvark-site.pages.dev` address is only a fallback until the custom domain is active).

All site files now use `https://nerdvark.com` in canonical links, share tags, `robots.txt` and `sitemap.xml`. The earlier Freebuff Sites URLs are retired from the site code and docs.

> **Cloudflare Pages migration status (December 22, 2026):** the Cloudflare Pages build, workflow,
> domain tags and Site Updates feature are ready, but they have not been deployed from this VM and no
> Cloudflare or GitHub account was used. **Until Zach completes the one-time steps in the last
> section, the live site still depends on the old Freebuff hosting.** `freebuff-site.json` and
> `.assetsignore` stay in place during the cutover.

## Live AI chat

The site has a real live chat in a custom pop-up panel. The home page has no inline chat section. Any
“Ask Nerdvark” button opens the panel: header, hero, hero card, closing call-to-action, footer, and the
fixed bottom-right launcher (a lime speech-bubble button with the Nerdvark face). The 404 page has its
own trigger buttons in the header, main area, and footer. Both pages load the same chat code.

- The launcher and dialog markup exist once, in `app.js`. Each page only holds `data-chat-open` trigger
  buttons. `app.js` inserts the launcher and dialog and adds `aria-haspopup="dialog"` and
  `aria-controls="chat-dialog"` to every trigger. With JavaScript off, those triggers stay hidden and
  the home page shows its noscript note.
- The panel uses a native `<dialog>` opened with `showModal()`. When chat is ready, focus moves to the
  message box. Tab stays inside the panel. Escape, the close button, or a click on the dark backdrop
  closes it. Focus then returns to the button that opened it, or to the launcher if that button is now
  hidden.
- On desktop the panel is docked at the bottom right (up to 548 × 708 px). At 640 px wide and below it
  fills the screen. Page scrolling locks while it is open.
- Starter question buttons show on a new chat and hide after the first message. “New chat” resets to the
  intro. The chips are “What is Nerdvark?”, “What can you do?”, “What’s new in AI this week?” (asks
  for three updates with sources), and “How do you research?”. If the health check fails, the panel
  shows “Unavailable”, disables the input, send button, and starter buttons, and shows a short note.
- **Bring your own key (December 22, 2026; expanded with OpenRouter, Anthropic and Tavily later the
  same day):** the chat uses the visitor’s own keys. A key icon button in the chat header opens
  **Settings / Keys**. Answer keys: Gemini (`AIza` or `AQ.`), Groq (`gsk_`), OpenRouter
  (`sk-or-v1-` + 64 lowercase hex), Anthropic (`sk-ant-api...`). Optional search keys: Exa and
  Tavily (`tvly-`). At least one answer key is required. Keys are saved only in the browser’s
  `localStorage` under `nerdvark.chat.keys`, with a “Saved on this device only” note and a Remove
  key button for each provider. Without an answer key the panel shows “Add a key”, opens Keys when
  the chat opens, disables the input, send button, and starter buttons, and shows a plain prompt
  with a link to get a free Gemini key (`https://aistudio.google.com/app/apikey`). Keys go in the
  POST body (`keys`) with each question and are never sent anywhere else.
- Browser calls `POST /api/chat` on the same origin with `{ messages, keys }` and gets `{ reply,
  sources, researched, researchUnavailable, searchSuggestions }`. Each source is `{ title, url }`
  with an http/https URL only, max 10. `searchSuggestions` holds Google’s rendered Search Suggestions
  HTML (empty unless Gemini grounding ran).
- `worker.js` checks the request origin, content type, body size, message count, message length and
  key format. Missing or badly formed keys return HTTP 400 with a plain message and no provider call.
- `worker.js` uses the keys from that request body for that one call only. It never reads
  `env.GEMINI_API_KEY`, `env.GROQ_API_KEY` or `env.EXA_API_KEY`, never falls back to server keys, and
  never stores or logs a key. Upstream error logs contain only the provider label and short error
  message.
- Research order (first success wins):
  1. Exa `/answer` (visitor’s optional Exa key): sends the current question plus recent chat context and
     a Nerdvark system prompt, and returns an answer with citations. Exa is skipped for small talk and
     Nerdvark/self questions, which use the chain below. Any Exa error, empty answer, or timeout
     (30 s) falls through to the next step.
  2. Gemini `gemini-3.5-flash-lite` (visitor’s Gemini key) with the `google_search` and `url_context`
     tools. Returns a grounded answer, web sources, and Google’s Search Suggestions HTML.
  3. Groq `openai/gpt-oss-120b` with Groq’s `browser_search` tool (visitor’s Groq key), then
     `openai/gpt-oss-20b` with the same tool. `max_completion_tokens` is 4096 and reasoning effort is
     medium. The model decides whether a question needs the web.
  4. Plain Gemini `gemini-3.5-flash-lite` (no `google_search`; `url_context` is added only when the
     message contains a URL).
  5. Plain Groq `openai/gpt-oss-20b` (or `GROQ_MODEL` if set).
- A Groq search request retries once on HTTP 429 when the wait is 8 seconds or less; otherwise the
  chain moves to the next model or provider. Timeouts: Exa 30 s, Gemini 30 s, Groq search 35 s, Groq
  plain 20 s. Exa has no retry: a failure moves straight to step 2.
- Exa is skipped (so no Exa credit is spent) when the latest message contains “Nerdvark”, is small
  talk such as “hello” or “thanks”, or exactly matches a site/self question such as “What can you
  do?”, “How do you research?”, “Who are you?” or “What is your name?”. Those messages go to step 2;
  questions such as “How do you research a company’s finances?” still use Exa.
- The search system prompt (`getSystemPrompt`) is built per request. It includes the current UTC date
  and rules to check recency for time-sensitive questions, open and compare fresh pages, prefer
  primary sources, name a source in prose when useful (for example “According to Reuters”), never
  invent facts or sources, and never print raw citation markers or a list of URLs in the reply. The
  interface lists the pages used.
- Exa has its own concise system prompt (`getExaSystemPrompt`) with the Nerdvark identity, the UTC
  date, recency rules, source preference, style rules and the same ban on raw URLs and citation
  markers. `buildExaQuery` sends the latest question and adds up to the previous 4 messages (500
  characters each) so follow-up questions keep their context. The request body is
  `{ query, stream: false, text: false, systemPrompt }` to `POST https://api.exa.ai/answer` with the
  `x-api-key` header.
- Plain fallbacks use `getFallbackSystemPrompt` (`PLAIN_SYSTEM_PROMPT`): it says live web search is not
  available, tells the model not to claim it is searching, and asks it to state that it could not
  check the web and that details may be out of date. The response is also marked
  `researchUnavailable: true`.
- Reply cleanup: Groq citation markers (`【…】`) are removed. Exa replies also lose bracketed citation
  markers such as `[1]` or `[1][2]` (but not code-style `items[1]`), and Markdown links become their
  label text. Unicode spaces (U+00A0, U+2000–U+200A, U+202F, U+205F, U+3000) become a plain space in
  both `worker.js` and `app.js`. This is needed because the display font renders U+202F (often
  inserted by Groq between numbers and words) as almost zero width, which made “Formula 1” look like
  “Formula1”.
- Sources: Exa citations go through the same source collector (`citations[].url` and `.title`). Groq
  pages opened with `browser.open` are preferred; if none were opened, the top 3 search hits are
  listed. Open-page titles shaped like “host - viewing lines […] of N” become host + path. Gemini
  sources come from `groundingMetadata.groundingChunks[].web` plus successful
  `urlContextMetadata.urlMetadata[].retrievedUrl` entries. URLs are deduped, only http/https is kept,
  and the list is capped at 10.
- Chat UI per reply:
  - Tag “Web research” when the reply is grounded in web tools or has sources; otherwise “Live
    answer”.
  - “Sources checked (N)” list of links with `target="_blank"` and `rel="noopener noreferrer"`; max 10.
  - Google’s Search Suggestions HTML goes unchanged into a shadow DOM host under the reply, so its
    styles cannot affect the page and the page styles cannot change it.
  - If every search path fails and a plain model answers, `researchUnavailable` is `true` and the panel
    shows: “Web research was unavailable, so this answer uses Nerdvark’s own knowledge and may be out
    of date.” with the “Live answer” tag. The reply itself also says it could not check the web.
- `GET /api/health` returns `{"ok":true,"chat":true}` when the Worker is up. It no longer depends on
  server keys; the browser decides readiness from the visitor’s saved Gemini or Groq key (an Exa-only
  setup is not ready because plain fallbacks and site questions still need Gemini or Groq).
- Limits: 32 KB request body, 1–12 messages, 1,500 characters per message, 16,000 characters total.
  The browser keeps at most the last 10 messages and 15,000 characters of history.
- Rate limit: 30 chat requests per IP per 10 minutes. This uses in-memory counters per Worker isolate;
  it is a basic abuse guard, not a shared quota across isolates.
- Chats are not saved by the site. The browser keeps the conversation in memory only.
- Error replies are JSON with plain messages. Upstream error details and keys are not returned.
- Provider quotas seen on December 21, 2026 (free tier, current keys):
  - Gemini `google_search` grounding returned HTTP 429 `RESOURCE_EXHAUSTED` (“You exceeded your
    current quota…”) for every tested Gemini 3 model. Plain Gemini and `url_context` returned HTTP
    200. Gemini 2.5 models returned HTTP 404. Gemini grounding stays first in the chain and will run
    again automatically when its quota is available.
  - Groq free tier allows 8,000 tokens per minute and 200,000 tokens per day per model. The
    `gpt-oss-20b` daily bucket was exhausted once during tests (reset about 21:26 UTC);
    `gpt-oss-120b` has a separate bucket. Live research in the checks below ran through
    `gpt-oss-120b` browser search.
  - Heavy or repeated use can use up the daily Groq allowance. On December 21 at about 21:44 UTC,
    during the live check of build `k2`/`l2`, Groq search was unavailable again and the request used
    the plain Gemini fallback and its visible note. That is the gap the optional Exa path fills.
  - Exa pricing (December 21, 2026): `/answer` costs $5 per 1,000 requests ($0.005 each). The free
    Starter plan gives $10 in credits each month, plus a one-time $10 onboarding bonus, and allows
    10 queries per second. $10 covers about 2,000 answers; $20 about 4,000. Credits reset monthly and
    do not roll over. A 402 (out of credits), 429, 5xx, timeout or empty answer moves to the next
    research path without a second Exa call.

Worker secrets: since the BYOK change on December 22, 2026, the Worker ignores `GEMINI_API_KEY`,
`GROQ_API_KEY` and `EXA_API_KEY`. The old `GEMINI_API_KEY` and `GROQ_API_KEY` secrets may still exist
in preview and production from earlier builds; they are harmless but can be deleted in Sites →
Secrets so no shared key exists on the server. Visitors’ keys come from their browser and are never
written to the repo.

## Share tags and SEO

Both `og:image` and `twitter:image` use the production share image:

`https://nerdvark.com/assets/share/nerdvark-share.png`

The image is 1200 × 630 pixels (166,763 bytes).

- `<link rel="canonical">` points to `https://nerdvark.com/`.
- `og:url` points to `https://nerdvark.com/`.
- `robots.txt` allows the site, disallows `/api/`, and names `https://nerdvark.com/sitemap.xml`.
- `sitemap.xml` lists `https://nerdvark.com/` and every generated answer page.
- Missing paths return the custom branded `404.html` with HTTP 404 and `Cache-Control: no-store`.

## Hosting details

- Site name: Nerdvark
- Site ID: `c5bb4bfa-f6bd-44c7-a9b0-38cd065a3d84`
- Host: Freebuff Sites (Cloudflare Workers) — current live host until the Pages cutover
- Preview environment ID: `fc14a37d-96c2-4c72-944a-e58c7eedb7ab`
- Production environment ID: `af73e7af-597d-42a4-bf67-8635f8b8d17e`
- Preview Worker (confirmed by Sites inspect): `site-fc14a37d96c24c72944ae58c7eedb7ab`
- Production Worker (confirmed by Sites inspect): `site-af73e7af597d42a4bf678635f8b8d17e`

## Deployment files

- `site/worker.js` is the server entrypoint. It handles `/api/chat` and `/api/health`, passes other
  requests to `env.ASSETS.fetch(request)`, and serves `site/404.html` with status 404 for missing
  assets.
- `freebuff-site.json` is the manifest used by the current Freebuff Sites deploy. It sets
  `entrypoint` to `worker.js` (module name), the module path to `site/worker.js`, `assetsDirectory`
  to `site/dist`, and `spa` to `false`. Sites uploads only public files from `site/dist/` and does not
  upload the source files under `site/`. It stays in place during the Cloudflare Pages cutover; the
  live Freebuff site is untouched until the Pages custom-domain/DNS cutover. Do not edit it for Pages.
- `site/scripts/build-site.mjs` and `npm run build` generate `site/dist/` from the allowlisted site
  files under `site/` (`site/index.html`, `site/app.js`, `site/quick-answers.js`,
  `site/guided-flows.js`, `site/key-guides.js`, `site/styles.css`, `site/favicon.svg`,
  `site/404.html`, `site/robots.txt`, `site/sitemap.xml`), everything under `site/assets/`, and
  `site/worker.js` copied unchanged to `site/dist/_worker.js`. `site/dist/` is gitignored and no
  longer tracked. It must not contain hidden files; the build rejects symlinks and replaces any stale
  output.
- `site/dist/.assetsignore` was removed in commit `c03a04f` because Freebuff Sites rejects hidden
  files in the public upload folder. The root `.assetsignore` stays as a safety net.
- `wrangler.jsonc` at the repo root targets Cloudflare Pages: `name` `nerdvark-site`,
  `compatibility_date` `2026-12-21`, and `pages_build_output_dir` `./site/dist`. The earlier Worker
  configuration used `site-af73e7af597d42a4bf678635f8b8d17e`; that name and Worker details remain in the
  historical deploy records below. `.github/workflows/site-pages.yml` Direct Uploads `site/dist/` to
  the `nerdvark-site` Pages project with
  `wrangler pages deploy site/dist --project-name=nerdvark-site --branch=main` after Worker and
  site-build tests pass. Wrangler was not signed in here, so no Pages deploy or custom domain was run
  from this VM.
- Files under `site/` are the sources for the build. `site/server.js` serves those files locally and
  uses `site/404.html` for misses. It does not run the chat API; the live chat needs the Worker and the
  visitor’s browser keys. Root `package.json`, `package-lock.json`, `wrangler.jsonc`,
  `freebuff-site.json`, and `.assetsignore` stay at the root for the site tooling and services.
- `site-id.txt` stores the Freebuff site ID used for the historical deploy operations.

## Sites deployment (December 22, 2026)

Current deployment uses the Freebuff Sites tool with `freebuff-site.json`:

- Entrypoint: `worker.js` (module path `site/worker.js`)
- Assets: `site/dist/` only (`spa: false`)
- Current site URL: `https://nerdvark.com/`

Confirmed Worker names (from Sites inspect):

- Production environment `af73e7af-597d-42a4-bf67-8635f8b8d17e` uses Worker
  `site-af73e7af597d42a4bf678635f8b8d17e`.
- Preview environment `fc14a37d-96c2-4c72-944a-e58c7eedb7ab` uses Worker
  `site-fc14a37d96c24c72944ae58c7eedb7ab`.
- `wrangler.jsonc` used the confirmed production Worker name for the historical Worker configuration.
  It is now the Pages config described above. Wrangler CLI was not signed in, so the Freebuff deploy
  ran through Sites, not `wrangler deploy`.
- `site/dist/.assetsignore` was removed in commit `c03a04f` because Sites rejects hidden files in
  `site/dist/`. The root `.assetsignore` remains.

### Deploy records

Times are UTC.

- Preview: request ID `nv-wrangler-preview-20261222-a2`, operation
  `92b74873-ebcb-4ae5-ac21-91cee0567a6e`, state `succeeded`, 17:05:57–17:06:01.
- Production: request ID `nv-wrangler-prod-20261222-a1`, operation
  `65388856-b4dd-4a1c-8a5e-3cb9dd8d7abf`, state `succeeded`, 17:06:10–17:06:13. Sites inspect shows
  `published: true` and `deployed_at: 2026-12-22T17:06:13.772Z`.

### Checks after deploy

- Tested source paths (`/site/server.js`, `/site/worker.js`, `/wrangler.jsonc`, `/freebuff-site.json`,
  `/site/dist/index.html`, `/.assetsignore`, and others) return HTTP 404 with the custom 404 page.
- Public paths (`/`, `/app.js`, `/styles.css`, `/quick-answers.js`, `/guided-flows.js`,
  `/key-guides.js`, `/favicon.svg`, `/robots.txt`, `/sitemap.xml`, share image and font) return HTTP
  200.
- `GET /api/health` returns 200; `GET /api/chat` returns 405; empty `POST /api/chat` returns 400; a live
  same-origin chat request returned 200 with a Groq reply.

## Publish records (December 21, 2026)

Times are UTC.

### Preview

- Live-chat preview deploys:
  - 19:16:20–19:16:23 — request ID `nv-chat-preview-20261221-a1`, operation `de7fef66-1222-4117-bf02-0cbc8acc0390`
  - 19:20:28–19:20:31 — request ID `nv-chat-preview-20261221-b1`, operation `0948c5a4-39f4-42f9-a42c-0110e9f7c0e4`
  - 19:22:12–19:22:15 — request ID `nv-chat-preview-20261221-c1`, operation `dd3e4f2f-5d65-4315-89be-56fa7ddadfbe`
  - 19:26:17–19:26:19 — request ID `nv-chat-preview-20261221-d1`, operation `3d4befcb-92e3-4cab-ac1d-68e42742a85b`
  - 19:28:53–19:28:56 — live-chat preview deploy, request ID `nv-chat-preview-20261221-e1`, operation `94844a50-bf01-4d5e-8bed-821b1f621c2c`; hash `0a29d6d208da2538843376f5a688fcad533b02e63a9fe3f3a5c0897b4042864b`
  - 19:44:58–19:45:01 — CSS-cleanup preview deploy, request ID `nv-css-preview-20261221-f1`, operation `4df2c950-205a-4f28-a662-ce7f144b06aa`; hash `070fd9c3ab4e149d5f6fb720d54fb9b522369a1edbf0bdf6c9c1994588e9b990`
  - 20:24:04–20:24:07 — chat pop-up preview deploy, request ID `nv-chatui-preview-20261221-g1`, operation `0105b6a2-74d3-401d-ad3a-6be3bc30fcdb`; hash `6e540d02d84221298ef1e1589e27e5297387d497e1e2296aff5233fabde59759`
  - 20:43:24–20:43:26 — shared chat UI review preview deploy, request ID `nv-review-preview-20261221-h1`, operation `6385deba-5faa-45e5-a1d8-bc9265629e34`; hash `ced92fad816e0aaf50fa40066639ceb4f2698bbda92add6cea02d0e5d19c5e39`
  - 21:24:33–21:24:35 — web research preview deploy (first build), request ID `nv-research-preview-20261221-i1`, operation `e8a0fb0e-367c-4343-bceb-a899369b9c6c`; hash `38b37199fd83eef07eae288ecbf0badf984eff87aea65422565167ad46295a29`
  - 21:28:12–21:28:15 — web research preview deploy (final build), request ID `nv-research-preview-20261221-j1`, operation `6248fe37-c6c1-4e14-a4bd-c03b868b2bc7`; hash `8a5cf2b97aa91ccd8860e2cf0adbc92521ae760f7b0d3a5ed36f575455a96027`
  - 21:44:17–21:44:19 — optional Exa search preview deploy (first build), request ID `nv-exa-preview-20261221-k1`, operation `25e7f8e0-d8cd-4e70-8557-50ac4d303ec5`; hash `0f0feeea87af237e382dc88bebac0cac5caee427673f7f57110c4340b5434aac`
  - 21:47:16–21:47:17 — optional Exa search preview deploy (final build with fallback prompt fix), request ID `nv-exa-preview-20261221-l1`, operation `f64efa02-f360-4e9f-9075-2bd2abe88c63`; hash `0ce833d2dc0e54a0ff1b56b8685b1e7a5762280f05d4441df9d462f2ba75cc4c`
- Preview secrets:
  - `GROQ_API_KEY` — operation `7d34e6af-75bc-480f-9b82-55e072402b6c` (19:16:39–19:16:48), request ID `nv-sec-pre-groq-20261221-a3`
  - `GEMINI_API_KEY` — operation `bdebd782-1caa-46b8-8ab9-3001ef2b424f` (19:16:50–19:16:52), request ID `nv-sec-pre-gem-20261221-a4`
- Preview unpublished at 19:31:41 UTC:
  - request ID `nv-unpublish-preview-20261221-a8`
  - operation `aa46b6e5-ebed-47e2-a001-749db015858d`
  - `published: false`, `unpublished_at: 2026-12-21T19:31:41.419Z`

### Production

- 17:01 UTC: first production publish (earlier static build), operation `fb41101d-bbc8-4261-b5cc-4023e8f06ee3`.
- 17:09 UTC: redeployed with first share-tag update, operation `0ea4894e-ba4d-4e7e-936e-361ba13da2c1`.
- 17:12 UTC: unpublished and hidden, operation `dc00efdb-074b-4b1f-af40-5ddb93cf0e2d`.
- 19:29:43–19:29:46: deployed the live-chat build:
  - request ID `nv-chat-prod-20261221-a2`
  - operation `ef6d2d4c-9039-48c2-88d4-7439f77298d2`
  - deploy hash `0a29d6d208da2538843376f5a688fcad533b02e63a9fe3f3a5c0897b4042864b` (same as final preview build)
- Production secrets:
  - `GROQ_API_KEY` — operation `c3f2c61e-e7ce-423c-9a21-73af6ab9f264` (19:30:18–19:30:19), request ID `nv-sec-prod-groq-20261221-a5`
  - `GEMINI_API_KEY` — operation `5fa76df9-6f2c-405c-a422-8063434d3939` (19:30:21–19:30:26), request ID `nv-sec-prod-gem-20261221-a6`
- 19:30:36: published:
  - request ID `nv-publish-prod-20261221-a7`
  - operation `264b3880-5be3-4766-8af2-426908219fca`
  - `published: true`, `unpublished_at: null`
  - `deployed_at: 2026-12-21T19:29:46.188Z`
- 19:45:13–19:45:16: redeployed after removing unused task-lab demo CSS:
  - request ID `nv-css-prod-20261221-f2`
  - operation `edb048ad-3626-410c-8a43-f761cf421f61`
  - deploy hash `070fd9c3ab4e149d5f6fb720d54fb9b522369a1edbf0bdf6c9c1994588e9b990` (same as final preview build)
  - environment remained `published: true`; `deployed_at: 2026-12-21T19:45:16.516Z`
- 20:24:17–20:24:19: redeployed the chat pop-up and copy refresh:
  - request ID `nv-chatui-prod-20261221-g2`
  - operation `f0d6959c-18ff-4ffc-a0e3-d033b67dc9a9`
  - deploy hash `6e540d02d84221298ef1e1589e27e5297387d497e1e2296aff5233fabde59759` (same as final preview build)
  - environment remained `published: true`; `deployed_at: 2026-12-21T20:24:19.648Z`
- 20:43:38–20:43:40: redeployed the simplified, shared chat UI:
  - request ID `nv-review-prod-20261221-h2`
  - operation `ef64bac8-30f8-42b3-8d64-54e6e482ffff`
  - deploy hash `ced92fad816e0aaf50fa40066639ceb4f2698bbda92add6cea02d0e5d19c5e39` (same as final preview build)
  - environment remained `published: true`; `deployed_at: 2026-12-21T20:43:40.455Z`
- 21:24:43–21:24:46: redeployed with live web research, sources, and the research fallback note:
  - request ID `nv-research-prod-20261221-i2`
  - operation `ff6a2343-0702-4162-9a8a-1f8dfafa5d8e`
  - deploy hash `38b37199fd83eef07eae288ecbf0badf984eff87aea65422565167ad46295a29` (same as preview `i1`)
  - environment remained `published: true`; `deployed_at: 2026-12-21T21:24:46.491Z`
- 21:28:19–21:28:21: redeployed the final web research build with Unicode space normalization:
  - request ID `nv-research-prod-20261221-j2`
  - operation `e2a31640-f3a5-4fd6-9b0f-ef76add5c7f9`
  - deploy hash `8a5cf2b97aa91ccd8860e2cf0adbc92521ae760f7b0d3a5ed36f575455a96027` (same as preview `j1`)
  - environment remained `published: true`; `deployed_at: 2026-12-21T21:28:21.605Z`
- 21:44:22–21:44:23: redeployed with optional Exa primary search (first build):
  - request ID `nv-exa-prod-20261221-k2`
  - operation `3716d8eb-278b-4d29-ac22-2ba80f82ed84`
  - deploy hash `0f0feeea87af237e382dc88bebac0cac5caee427673f7f57110c4340b5434aac` (same as preview `k1`)
  - environment remained `published: true`; `deployed_at: 2026-12-21T21:44:23.650Z`
- 21:47:20–21:47:21: redeployed the final build with the honest plain-fallback system prompt:
  - request ID `nv-exa-prod-20261221-l2`
  - operation `62511a0d-aa3c-4a5b-be6a-3257da04d31c`
  - deploy hash `0ce833d2dc0e54a0ff1b56b8685b1e7a5762280f05d4441df9d462f2ba75cc4c` (same as preview `l1`)
  - environment remained `published: true`; `deployed_at: 2026-12-21T21:47:21.438Z`

## Checks after the final production publish (December 21, 2026)

### Environment state

- `sites list`: production `published: true`; preview `published: false` with `unpublished_at: 2026-12-21T19:31:41.419Z`.
- Production bindings: `GEMINI_API_KEY` (secret) and `GROQ_API_KEY` (secret). Variable quota used: 4 of 25
  across both environments.
- Preview public requests after unpublish: `/`, `/api/health`, and `/assets/share/nerdvark-share.png`
  all return HTTP 404 (`text/plain;charset=UTF-8`).
- Production public requests after unpublish: `/` 200, `/api/health` 200, share image 200, missing path 404.

### Production HTTP checks

- `/` → HTTP 200, `text/html`, 30,003 bytes (includes injected Cloudflare script)
- `/styles.css` → HTTP 200, `text/css`, 69,636 bytes
- `/app.js` → HTTP 200, `text/javascript`, 12,934 bytes
- `/favicon.svg` → HTTP 200, `image/svg+xml`, 343 bytes
- `/assets/share/nerdvark-share.png` → HTTP 200, `image/png`, 166,763 bytes
- `/assets/fonts/bricolage-grotesque-latin.woff2` → HTTP 200, `font/woff2`, 77,836 bytes
- `/robots.txt` → HTTP 200, `text/plain`, 99 bytes
- `/sitemap.xml` → HTTP 200, `application/xml`, 280 bytes
- `/this-page-is-not-here` → HTTP 404, `text/html`, 4,825 bytes, body contains “This page went digging.”
- `/api/health` → `{"ok":true,"chat":true}`

### Production SEO and content checks

- `canonical`: `https://nerdvark.com/`
- `og:url`: `https://nerdvark.com/`
- `og:image` and `twitter:image`: `https://nerdvark.com/assets/share/nerdvark-share.png`
- Title: `Nerdvark — Digs deeper. Shows its work.`
- No old task-lab demo strings (`Task lab`, `Replay run`, `Interactive sample`, `Sample runs`) in the HTML.
- Live chat section `#ask` and `#chat-form` are present.
- `robots.txt` names `https://nerdvark.com/sitemap.xml`; the sitemap lists `https://nerdvark.com/`.

### Production chat API checks

- Valid same-origin request with “What is Nerdvark? Answer in two short sentences.” → HTTP 200, reply in
  about 2.9 seconds, accurate description of Nerdvark (Gemini primary).
- Request with `Origin: https://evil.example` → HTTP 403, “This chat only accepts requests from the Nerdvark site.”
- Request with `{"messages":[]}` → HTTP 400, “Send between 1 and 12 messages.”
- Local `wrangler dev` (workerd) tests with the `ASSETS` binding and both provider keys covered static
  files, custom 404, `/api/health`, live chat, origin rejection, invalid body, GET rejection, missing
  keys (503), and a Gemini-only reply. Groq was also tested as the reply provider before the final order
  switch, and its fallback function is unchanged.

### Production browser check (Playwright, Chromium)

- HTTP 200, title loaded, `#ask-state-text` reached “Live now”.
- Fonts loaded: Bricolage Grotesque, Instrument Serif, JetBrains Mono.
- At 1440 px: no horizontal overflow (`scrollWidth` 1425, `innerWidth` 1440). Floating “Ask Nerdvark” link
  is visible at the hero; clicking it scrolls to the chat (`#ask` top 94 px), hides the floating link, and
  focuses `#chat-input`.
- Typed “What can you help me with? Answer in two sentences.” into `#chat-input` and pressed the send
  button. A live reply appeared, no error state, input focus returned, and the floating link stayed hidden.
- At 390 px: no horizontal overflow (`scrollWidth` 375, `innerWidth` 390); send button is full-width.
- No browser console errors, warnings, page errors, or failed network requests on the production check.
- Screenshots reviewed during the pass: desktop hero with floating link, desktop live chat with greeting
  and answers, desktop 404, mobile hero, mobile live chat section, mobile 404.

### Accessibility pass

- Automated audit with axe-core 4.10.2, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `best-practice`:
  - Home page on the final preview build (same deploy hash as production), after a live answer:
    0 violations, 44 passes.
  - Custom 404 page: 0 violations, 28 passes.
- Fixes made during the pass:
  - Footer fine print contrast raised from 3.81:1 to a passing level (`rgba(251, 247, 236, 0.64)` on ink).
  - Removed nested complementary landmark warnings by making the chat sidebar and method note labeled
    groups instead of `<aside>` landmarks inside sections.
  - Added `role="note"` to the sticky note so its label is valid.
  - Chat log is a labeled, focusable `role="log"` with `aria-live="polite"` and `aria-busy`; errors use
    `role="alert"`; the textarea has a `<label>`, hint, and error/status text.
  - Focus order checked on the preview build with keyboard only: skip link is first and becomes visible;
    every focused control had a visible 2 px outline; the mobile menu opens with the toggle and closes
    with Escape, returning focus to the toggle.
- Screen-reader check: the page accessibility tree was inspected (roles, names, headings, form labels,
  live log, status text, menu state). A full human screen-reader session (NVDA, JAWS, or VoiceOver) was
  not available in this VM and must be done by a person before claiming screen-reader sign-off.

## CSS cleanup check (December 21, 2026, 19:45 UTC)

Removed the unused task-lab demo CSS from `site/styles.css` and `site/dist/styles.css`. The live chat and the rest
of the page still use a shared shell of legacy-named classes (`lab`, `picker-label`, `lab-footnote`,
`workbench-wrap`, `case-folder-tab`, `workbench`, `wb-topline`, `wb-id`, `wb-actions`, `chip-btn`,
`status-dot`, `pending-spinner`, `wb-foot`, `noscript-note`), so those rules were kept.

Removed rules:

- Case picker and tabs: `.lab-grid`, `.case-picker`, `.case-tabs`, `.case-tab`, `.case-num`, `.case-body`,
  `.case-kind`, `.case-name`, `.case-desc`, `.case-go` and their state/selected rules.
- Demo run controls: `.chip-btn-dark`, `.copy-btn.is-copied`, `.workbench.is-running ...`, `.wb-prompt`,
  `.wb-label`, `.wb-runbar`, `.run-status`, `.skip-btn`, `.progress`, `.progress-seg`.
- Step walkthrough: `.steps`, `.step`, `.step-head`, `.step-marker`, `.step-title`, `.step-copy`,
  `.active-dot`, `.step-label` and state rules.
- Scripted answer and receipts: `.answer-card`, `.answer-head`, `.answer-label`, `.answer-stamp`,
  `.answer-verdict`, `.answer-body`, `.caveat`, `.caveat-label`, `.answer-pending`,
  `.receipts-head`, `.receipts-note`, `.receipts`, `.receipt-col` (and `.r-checked`, `.r-open`),
  `.receipts-pending`, plus `@keyframes segmentPulse`.
- Their responsive rules at 1100 px, 1000 px, 760 px, 620 px, and 520 px breakpoints (including an
  overridden `.wb-actions { width: 100%; }` rule at 520 px).

Size and reference check:

- `styles.css`: 69,636 → 55,854 bytes (812 fewer lines; 3,890 → 3,078 lines).
- A class check across `index.html`, `app.js`, and `404.html` found 0 CSS classes without a markup or
  script reference (ignoring URL fragments in comments and font format names).
- Braces balance: 451 opening and 451 closing.
- `site/styles.css` matches `site/dist/styles.css`. Production `/styles.css` serves the exact 55,854-byte
  file (`cmp` passed), with 0 hits for removed demo selectors.

Local check before deploy:

- `wrangler dev` with the local `ASSETS` binding and both provider keys: `/api/health` returned
  `{"ok":true,"chat":true}`; `/styles.css` 200 (55,854 bytes); `/no-such-page` 404 with the custom page;
  a live chat test returned “Chat works.”

Visual before-and-after check (production before cleanup vs production after redeploy, fresh browser
context, reduced motion, forced no animations/transitions):

| Screen | Before/after SHA-256 |
| --- | --- |
| Home, 1440 px full page | Identical `7f3e448ca17ea25caedad8b7c7640002f7265fcd135f776d78bb6112c0e85821` |
| Home, 390 px full page | Identical `75e1456b5a9b3cc7040c0b3b5d3bb37a49593f9e0d19bc61a79195f2e4ddb36c` |
| Home, 390 px chat panel scrolled into view | Identical `b0db208ca218c65a73cdaf72b3f8591f9e2e3fa5dcb28099bd6673712c61bfe1` |
| Home, 390 px top viewport | Identical `a3f395c9364a5e4e9b4693f23b384ed36f96b635ecc2d4d709021eb7251cb9fd` |
| 404, 1440 px full page | Identical `a9abf91ea7b1482818d75e9de829aa0b4fd8e5ac0b19d29854d946eeafb1e495` |
| 404, 390 px full page | Identical `4a8e47f63e4e2563289ce51cba96696864efe6e510f778a7cd41831e02d8a101` |

- Computed styles and bounding boxes: 0 differences across 37 home elements and 9 404-page elements at
  1440 px and 390 px (70+ CSS properties each).

Production behavior check after redeploy:

- Environment: `published: true`, `deployed_at: 2026-12-21T19:45:16.516Z`; preview stayed hidden
  (public preview `/` returned 404). `/api/health` returned `{"ok":true,"chat":true}`; `/nope` returned
  404 with the custom page.
- Browser: fonts loaded (Bricolage Grotesque, Instrument Serif, JetBrains Mono); floating chat link
  scrolled to the chat and focused `#chat-input`; typing “Reply with exactly: CSS cleanup works.”
  returned “CSS cleanup works.” with no error; “New chat” reset to the greeting and kept input focus.
- Mobile 390 px: no horizontal overflow (`scrollWidth` 375); send button 307 px wide; menu opens and
  Escape closes it and returns focus to the toggle; floating link hidden while the chat is on screen.
- No console errors, warnings, page errors, or failed network requests.

## Chat pop-up and UI refresh check (December 21, 2026, 20:24 UTC)

### What changed

- Removed the inline “Ask Nerdvark” chat section from the home page. The home flow is now: hero, ticker,
  method, rules, FAQ, closing call-to-action, footer.
- Added a custom chat launcher fixed at the bottom right: a lime speech-bubble button with the Nerdvark
  face badge, the line “Got a question? / Ask Nerdvark”, a small spark badge, and an offset ink shadow.
  The 404 page uses the line “Lost? Curious? / Ask Nerdvark” instead.
- Added a custom chat panel (`<dialog id="chat-dialog">`) shared by the home page and the 404 page. The
  home page has 6 openers (header button, hero button, hero card, closing call-to-action, footer link,
  and the fixed launcher). The 404 page has 4 openers (header, main button, footer, launcher).
  - Desktop: docked bottom-right card, 548 × 708 px, ink header with the face, “Ask me anything.” title,
    live status, new-chat and close buttons, paper chat log, starter chips, auto-growing input, and a
    “Dig in” send button.
  - Phones (640 px and below): full-screen panel with a safe-area bottom inset.
  - The greeting is tagged “Intro” and replies are tagged “Live answer”. Starter chips hide after the
    first message and return on “New chat”. Error replies are tagged “Not sent”.
  - The 404 page now loads `/app.js` so its chat works too.
- Refreshed copy and catch phrases:
  - Hero: “Curiosity in. / nerdvark. / Clarity out.” (tagline “Digs deeper. Shows its work.” kept).
  - New lede: “Nerdvark is your live AI agent for research, code and messy questions. It digs past the
    first answer, shows its work — and tells you what it could not prove.”
  - Hero card: “One question is all it takes. I’ll dig past the obvious and show you what I found.”,
    Ask / Dig / Check / Show rows, and the button line “Bring me your question.”
  - Ticker: added “Reads the fine print” and “Answers with receipts” (9 phrases).
  - Chat: “Ask me anything.” / “Ask anything…” / “Dig in” / “Nerdvark is digging…”, intro “Hi, I’m
    Nerdvark. Ask me anything — a quick fact, a stubborn bug, a messy plan. I’ll dig in, show my work
    and tell you what I can’t check.”
  - FAQ answer now explains the pop-up buttons; CTA note now reads “Live AI answers · Always on ·
    No sign-up”.
  - Page meta description and social descriptions updated.
- UI cleanup:
  - Removed the remaining legacy task-lab shell CSS (`.lab`, `.picker-label`, `.lab-footnote`,
    `.workbench-wrap`, `.case-folder-tab`, `.workbench`, `.wb-*`, `.chip-btn`, `.status-dot`,
    `.pending-spinner`, `.wb-foot`) and the old inline chat CSS (`.ask-*`, `.chat-panel`, `.chat-fab`,
    `.chat-hint`, `.chat-fab` responsive rules). No old tokens remain in `styles.css`.
  - Removed the unused SVG symbols `i-arrow-down`, `i-info`, and `i-file`.
  - CSS: 453 opening and 453 closing braces; 0 CSS classes without a markup/script reference.
  - File sizes: `styles.css` 55,888 bytes (3,087 lines); `app.js` 14,209 bytes; `index.html` 29,221
    bytes; `404.html` 9,502 bytes. `site/` and `site/dist/` copies match.

### Local browser checks before production (preview server, mocked health/chat for front-end only)

- Desktop 1440 px: no content overflow; launcher 182 × 62 px; dialog 548 × 708 px at x=862, y=262;
  scroll locked (`html.chat-open`); input focused on open; starter chips visible; input height 48 px
  with no internal scrollbar.
- Mobile 390 px: no content overflow (`scrollWidth` equals client width); launcher 161 × 54 px;
  dialog 390 × 844 px; header title and buttons do not overlap (title right 230, actions left 290);
  input 48 px with no internal scrollbar; send button 93 px.
- Open/close: launcher, header button, hero button, hero card, closing CTA, footer link, and both
  404 buttons open the dialog. Close button, Escape, and backdrop click close it. Close restores focus to
  the opener; when opened from the mobile menu button, focus falls back to the visible launcher.
- Keyboard: 14 Tab presses stayed inside the open dialog; Escape closed it and returned focus to the
  launcher.
- Chat front-end (mock API): markdown reply rendered strong text, a 2-item list, and inline code;
  Enter submitted; “New chat” reset to the intro and showed starters again; a mocked 429 showed the
  error note, “Not sent” tag, and re-enabled input. A mocked 503 health check showed “Unavailable”,
  the note, focus on the close button, and disabled input, send button, and starter chips.
- 404 page (`/404.html` locally): page and chat dialog load and work on desktop and mobile.
- axe-core 4.10.2 (WCAG 2.0/2.1 A/AA): 0 violations on home closed (24 passes), home dialog open
  (19 passes), 404 closed (17 passes), and 404 dialog open (19 passes). On the closed home state axe
  listed 3 manual-review items (`aria-valid-attr-value`, `color-contrast`, `link-in-text-block`).
- A human screen-reader session was not run.

### Production live checks after deploy (real AI API)

- Environment: `published: true`, `deployed_at: 2026-12-21T20:24:19.648Z`; preview stayed hidden
  (public preview `/` returned 404). `/api/health` returned `{"ok":true,"chat":true}`.
- Files: production `/` (29,221 bytes), `/styles.css` (55,888 bytes), and `/app.js` (14,209 bytes)
  matched the local files byte-for-byte. Production home has no `#ask` section and has 1 dialog,
  1 launcher, and 6 chat openers.
- HTTP: `/robots.txt`, `/sitemap.xml`, and `/assets/share/nerdvark-share.png` returned 200. A missing
  path returned 404 with the custom page (9,502 bytes, dialog, launcher, `/app.js`).
- Chat API guards: wrong origin returned 403 with “This chat only accepts requests from the Nerdvark
  site.”; empty messages returned 400 with “Send between 1 and 12 messages.”
- Desktop browser (1440 px): fonts loaded; header “Ask Nerdvark” and 5 other openers present; launcher
  text “GOT A QUESTION? / Ask Nerdvark”. Opened the dialog, sent “Reply with exactly: Pop-up chat
  works.” and received “Pop-up chat works.” tagged “Live answer” with no error. “New chat” reset to
  1 message, the “Intro” tag, and visible starters. Close returned focus to the launcher.
- Mobile browser (390 px): menu opened; its “Ask Nerdvark” button opened the full-screen dialog and
  closed the menu. Dialog measured 390 × 844 px; input 48 px, no internal scrollbar; send button 93 px;
  no content overflow. Close returned focus to the launcher (the menu opener was hidden).
- Production 404 path (`/this-page-is-not-here`): status 404, h1 “This page went digging.”, chat state
  “Live now”. Sent “Reply with exactly: 404 chat works.” and received “404 chat works.” with no error.
  Page had no content overflow at 390 px.
- No failed network requests. The only console error was the expected 404 document response for the
  missing-path navigation.
- Screenshots captured and reviewed: desktop home, desktop dialog after a live reply, mobile home,
  mobile dialog, 404 desktop, and 404 mobile (local preview and production).

## Fresh-eyes review and simplification (December 21, 2026, 20:43 UTC)

### What changed

- One copy of the chat UI. The launcher and dialog markup moved out of `index.html` and `404.html`
  into a single `CHAT_UI` template in `app.js`, inserted once on load. Each page now holds only its
  `data-chat-open` trigger buttons (5 on the home page, 3 on the 404 page).
- Removed the duplicate accessibility attributes from every trigger in the HTML. `app.js` now adds
  `aria-haspopup="dialog"` and `aria-controls="chat-dialog"` to each trigger after it inserts the
  dialog. `aria-expanded` was removed from triggers: a modal dialog already tells assistive technology
  it is open, so the extra state sync was not needed.
- Unified the launcher wording to “Got a question? / Ask Nerdvark” on both pages. The 404-only
  “Lost? Curious?” variant was removed.
- Renamed the state hooks from `#ask-state` / `#ask-state-text` to `#chat-state` / `#chat-state-text`.
- Dialog code now uses only the native `<dialog>` methods `showModal()` and `close()`. Removed the
  fallback paths for browsers without those methods, the manual ARIA expanded sync, the 60 ms focus
  timer, and its reduced-motion branch. Focus now moves to the input right after opening when chat is
  ready. The close handler keeps the fallback that returns focus to the launcher when the opener is
  hidden (for example, the mobile menu button).
- Input and error cleanup: removed the client-side 1,500-character check (the textarea `maxlength`
  attribute and the server limit already handle it), the unused `error.status` property, the redundant
  busy guard in “New chat” (the button is disabled while busy), and the unstyled `chat-who` class.
  Message markup now uses one escaped template instead of building each node by hand. A network failure
  (`TypeError`) shows the plain fallback message instead of the browser text “Failed to fetch”. The
  health check clears its timer in `finally`.
- CSS cleanup: removed the redundant `.no-js` rules for the launcher and dialog (one `[data-chat-open]`
  selector covers all), the duplicate `.chat-dialog:not([open])` rule, `display: block` on
  `.chat-dialog[open]`, the unused dialog border radius, the `.chat-input:focus-visible` override (the
  global focus ring applies), `.chat-note[hidden]` (no display override blocks it), and the user-bubble
  `strong` / `code` color rules (user text never contains markup). The `.status-dot` span and its CSS
  became a `::before` dot on `.chat-state`. Removed three small 520 px overrides for message width,
  bubble padding, and send padding. Removed redundant `font` and `text-decoration` declarations from
  `.case-verdict`.
- Size changes:
  - `index.html`: 29,221 → 25,133 bytes.
  - `404.html`: 9,502 → 5,561 bytes.
  - `styles.css`: 55,888 → 55,217 bytes (3,087 → 3,045 lines).
  - `app.js`: 14,209 → 16,032 bytes (now holds the shared chat UI once).
  - CSS braces: 445 opening and 445 closing. No unused CSS classes, no old chat or task-lab tokens.

### Local checks after the review (preview server, mocked health/chat for front-end only)

- Page load: 1 dialog and 1 launcher injected on both pages; 6 triggers on home and 4 on 404; every
  trigger got `aria-haspopup="dialog"` and `aria-controls="chat-dialog"`, with no `aria-expanded`.
  The status dot renders as a 6 × 6 px lime `::before` element.
- Desktop 1440 px: dialog 548 × 708 px at x=862, y=262; input focused; page scroll locked; input 48 px
  with no internal scrollbar; starter chips 73 px high. Reply markup rendered strong text, a 2-item
  list, and inline code. Typed Enter sent the next question. “New chat” reset to 1 message tagged
  “Intro” with starters visible and input focused.
- Error paths: mocked 429 showed the note, “Not sent” tag, and re-enabled input. A forced network
  failure showed “Nerdvark could not answer just now. Please try again in a moment.” with the “Not
  sent” tag. Mocked 503 health showed “Unavailable”, the note, disabled input / send / starter buttons,
  enabled “New chat”, and focus inside the dialog.
- Close paths: X, backdrop click, and Escape all closed the dialog. Focus returned to the launcher,
  hero button, or card button that opened it. On mobile, opening from the menu button and closing
  returned focus to the visible launcher.
- Keyboard: 14 Tab presses stayed inside the open dialog; Escape closed it and returned focus to the
  launcher.
- Mobile 390 px: dialog fills 390 × 844 px; no content overflow; menu button closes the menu when it
  opens the chat; input 48 px with no internal scrollbar; send button 99 px. 404 page works at desktop
  and mobile sizes.
- axe-core 4.10.2 (WCAG 2.0/2.1 A/AA): 0 violations on home closed (24 passes), home dialog open
  (19 passes), 404 closed (17 passes), and 404 dialog open (19 passes). On the closed home state axe
  listed 3 manual-review items (`aria-valid-attr-value`, `color-contrast`, `link-in-text-block`).
- Normal-flow browser logs and network checks were empty before the deliberate 429 and 503 mock tests.
- Local screenshots reviewed after the refactor: open dialog at 1440 px, open dialog at 390 px, and
  404 page at 1440 px. A human screen-reader session was not run.

### Production live checks after deploy (real AI API)

- Environment: `published: true`, `deployed_at: 2026-12-21T20:43:40.455Z`; preview stayed hidden
  (public preview `/` returned 404). `/api/health` returned `{"ok":true,"chat":true}`.
- Files: production `/` (25,133 bytes), `/styles.css` (55,217 bytes), and `/app.js` (16,032 bytes)
  matched the local files byte-for-byte. Production home HTML has 5 static triggers and no dialog
  markup; the launcher and dialog come from `app.js`. The custom 404 page is 5,561 bytes with 3 static
  triggers and `/app.js`.
- HTTP: `/robots.txt`, `/sitemap.xml`, and `/assets/share/nerdvark-share.png` returned 200. A missing
  path returned 404 with the custom page. Wrong origin returned 403; empty messages returned 400.
- Desktop browser (1440 px): 1 dialog, 1 launcher, 6 triggers, and all triggers had the dialog
  attributes. Sent “Reply with exactly: Shared chat UI works.” and received “Shared chat UI works.”
  tagged “Live answer” with no error, input focus, and hidden starters. “New chat” reset to the intro
  with starters visible. Close returned focus to the launcher.
- Mobile browser (390 px): menu “Ask Nerdvark” opened the full-screen dialog (390 × 844 px) and closed
  the menu. No content overflow; input 48 px, no internal scrollbar; send button 99 px. Close returned
  focus to the launcher.
- Production 404 path (`/this-page-is-not-here`): status 404, h1 “This page went digging.”,
  4 triggers, launcher text “GOT A QUESTION? / Ask Nerdvark”, chat state “Live now”. Sent “Reply with
  exactly: 404 shared UI works.” and received “404 shared UI works.” with no error. No content
  overflow at 390 px.
- No failed network requests. The only console error was the expected 404 document response for the
  missing-path navigation.

## Web research upgrade (December 21, 2026, 21:28 UTC)

### What changed

- Added live web research with cited sources to the chat, using the providers already configured; no
  new service or key was added.
- Worker: Gemini grounding (`google_search` + `url_context`) first; Groq `browser_search` with
  `gpt-oss-120b` then `gpt-oss-20b`; plain Gemini (URL context only for URLs) then plain Groq.
  Per-model cascade, one short 429 retry, source extraction/dedupe/cap, title cleanup,
  citation-marker removal, Unicode space normalization, the `researchUnavailable` flag, and larger
  limits (32 KB body, 16,000 characters). Details are in “Live AI chat” above.
- Chat UI: greeting now says it searches the web and shows sources; starter chips ask about Nerdvark,
  what it can do, this week’s AI news (with sources), and how it researches; “Web research” / “Live
  answer” tags; “Sources checked (N)” link list; isolated Google Search Suggestions host (shadow DOM);
  fallback note when search was unavailable; long-answer scrolling; history trim to 10 messages and
  15,000 characters; footnote says chats are not saved.
- Copy/FAQ: `index.html` FAQ now says the web chat can search the web and list its sources.
- Sizes after the upgrade: `index.html` 25,157 bytes; `404.html` 5,561 bytes; `styles.css` 56,508
  bytes (3,114 lines, 453/453 braces); `app.js` 19,956 bytes; `worker.js` 19,578 bytes. `site/` and
  `site/dist/` copies match.

### Local checks

- `node --check` on `site/worker.js` and `site/app.js`: pass. `site/`/`site/dist` sync: pass.
- Worker mock tests (10 groups): 120b → 20b search cascade; 120b success first; Gemini grounding URL
  dedupe/filter, host dedupe, top-10 cap, suggestions pass-through; search-hits fallback and 3-hit
  cap; `viewing lines` title cleanup; 429 short retry and long-wait skip; dynamic UTC date in the
  system prompt; unsupported `GROQ_MODEL` plain path; plain fallback sets `researchUnavailable: true`;
  auto no-search reply has no fallback note; all-provider failure returns 502; request validation,
  origin, body size and total-length limits. Unicode space normalization tests for Groq search, Groq
  plain, and Gemini replies: pass.
- Real-key Worker harness tests (before deploy):
  - “What is the latest stable Node.js LTS version, and when was it released?” → researched `true`,
    4 nodejs.org sources, answer “Node.js 26.15.1 LTS – released December 17 2026”.
  - “What are two big AI news items this week?” → first attempt returned stale 2024 news; after
    adding the dynamic UTC date and recency rules, the retest returned December 20–21, 2026 items with
    CNBC, Decrypt, and Techmeme sources in 4.4 s.
  - “What is Nerdvark?” → researched `false`, no sources, accurate plain answer.
  - Direct `gpt-oss-120b` `browser_search` call: Python 3.15.3, released December 8, 2026, python.org
    sources, about 3 s, 21.8k prompt tokens.
  - Gemini `google_search`: HTTP 429 quota error; plain Gemini and `url_context`: HTTP 200.
  - Groq `gpt-oss-20b`: HTTP 429 daily limit (200,000 TPD) at about 21:15 UTC; the 120b bucket still
    worked.
- Mocked browser tests on the preview server (`app.js`/`styles.css`/`index.html`):
  - Researched reply at 1440 px: tag “Web research”; strong text and 3-item list rendered; 6 mock
    sources (including a duplicate, a `javascript:` URL, and an `ftp:` URL) reduced to 3 valid links
    with `target="_blank"` and `rel="noopener noreferrer"`; Google suggestions host rendered in a
    shadow root with 2 working links (452 × 83 px); axe-core 4.10.2 WCAG 2.0/2.1 A/AA: 0 violations,
    23 passes (2 manual-review items: `color-contrast`, `link-in-text-block`).
  - Plain reply: “Live answer”, no research block, no note. `researched: true` with no sources:
    “Web research”, no research block. Fallback reply (`researchUnavailable: true`): “Live answer”
    plus the unavailable-research note; axe: 0 violations, 19 passes.
  - Long-answer scroll test: last message top offset 8 px from the log top. History trim test: 5
    messages, 14,120 characters, first message role user. “New chat” clears research UI and restores
    starters and input focus.
  - Mobile 390 × 844: dialog fills the viewport (390 × 844), no page or log overflow, message and
    sources width 315 px, suggestions host 315 × 83 px, input focused.
  - No console warnings/errors and no failed requests.
  - Screenshot review: mobile and desktop layouts looked right. Live screenshot review then showed
    Groq’s U+202F spaces making “Formula 1” look like “Formula1” in the display font; fixed with
    server and browser space normalization, covered by tests, and redeployed.

### Production checks after final deploy (`j2`)

- Environment: `published: true`, `deployed_at: 2026-12-21T21:28:21.605Z`, preview still hidden
  (public preview `/` → 404). Secrets: `GEMINI_API_KEY`, `GROQ_API_KEY` (unchanged).
- HTTP: `/` → 200 and matches local `index.html` (25,157 bytes); `/styles.css` → 200 and matches
  (56,508 bytes); `/app.js` → 200 and matches (19,956 bytes); `/this-page-is-not-here` → 404 and
  matches local `404.html` (5,561 bytes); `/index.html` → 307 to `/`; `/api/health` →
  `{"ok":true,"chat":true}`; wrong origin → 403. On build `i2` the guards also returned 400 for
  empty messages, 415 for a non-JSON content type, and 405 for GET `/api/chat`.
- Live research through the deployed Worker (real keys, Groq `gpt-oss-120b` browser search):
  - Build `i2`, home page: “What is the latest stable Node.js LTS version, and when was it released?”
    → “Node.js 26.15.1 (LTS) – released December 17 2026.”, “Web research”, 3 nodejs.org sources,
    7.8 s.
  - Build `i2`, 404 page, opened from the page’s own chat button: “Who won the most recent Formula 1
    World Drivers’ Championship, and in which season?” → “Lando Norris won the most recent Formula 1
    World Drivers’ Championship, clinching the title in the 2025 season.”, “Web research”, FIA and BBC
    sources, 4.5 s.
  - Build `j2`, home page, opened from the hero “Ask Nerdvark” button: “Which Python version is the
    latest stable release, and when was it released?” → “Python 3.15.3 – released on 8 December 2026
    (Python.org release notes).”, “Web research”, 2 python.org sources, no U+202F or other special
    spaces left in the reply.
  - Site question on build `i2`: “What is Nerdvark?” → “Live answer”, no sources, reply opens with
    “Nerdvark is an AI agent for research, code and messy work.” No fallback note (the search model
    chose to answer directly).
- Layout: on build `j2`, 1440 px and 390 × 844 px mobile showed no page or log overflow; mobile
  dialog 390 × 844, sources right edge 340 px; input focused after replies. On `i2`, 390 px home and
  404 views also had no overflow (sources right edge 340 px).
- Logs: the `j2` desktop/mobile run had no console errors, warnings, page errors, or failed requests.
  The `i2` 404 navigation had only the expected 404 document console error and no failed requests.
- Screenshots reviewed: home Node.js desktop/mobile, 404 F1 desktop/mobile, final Python desktop/mobile,
  plus a 2× crop of the F1 bubble used to confirm the spacing defect and fix.
- Not verified: Gemini grounded answers and Google Search Suggestions were not exercised live because
  `google_search` returned 429 on the current key; that path is covered by mocked Worker and UI tests
  only. A human screen-reader session was not run. Free-tier Groq limits mean live research may be
  unavailable after heavy use; the plain fallback and its note are the designed behavior then.

### Package

- `nerdvark-website.zip` rebuilt (pre-move archive layout): 27 files and 7 folders (34 entries;
  651,277 bytes), with the site files at the archive root, `worker.js`, `server.js`, `package.json`,
  `freebuff-site.json`, `README.txt`, `assets/`, and the old build-output folder. `unzip -t` passes;
  every archived file matched the local site files or their old build-output copies; `README.txt`
  inside the ZIP describes the web research behavior. SHA-256:
  `a83903514cd49d2b2040c55363370d7834006b52db2421644428e1e73be4f9fe`.

## Optional primary search with Exa (December 21, 2026, 21:47 UTC)

### What changed

- Added Exa `/answer` as an optional primary research path in `worker.js`. Set `EXA_API_KEY` to
  enable it; without the key, behavior is unchanged.
- `callExa` posts `{ query, stream: false, text: false, systemPrompt }` to
  `https://api.exa.ai/answer` with the `x-api-key` header, a 30 s timeout, and the Exa-specific
  Nerdvark prompt from `getExaSystemPrompt`. `buildExaQuery` includes the previous 4 messages
  (500 characters each) for follow-up questions.
- `cleanExaReply` removes Exa citation markers (`[1]`, `[1][2]`), converts Markdown links to their
  labels, normalizes Unicode spaces, and keeps code-style text like `items[1]`. Citations are
  cleaned, filtered and capped through `createSourceCollector`; a successful Exa reply sets
  `researched: true`, so the UI shows “Web research” and “Sources checked (N)”.
- Any Exa failure (HTTP error, network error, timeout, non-string or empty answer) logs
  `Exa answer request failed: …` without keys or bodies, then runs the existing chain: Gemini
  grounding, Groq browser search, plain Gemini, plain Groq.
- `skipExa` sends small talk and Nerdvark/self questions to the existing chain without calling Exa.
- Added `PLAIN_SYSTEM_PROMPT` and `getFallbackSystemPrompt` so plain fallback replies no longer claim
  to be searching. They now say plainly that web search is not available and that details may be out
  of date; `researchUnavailable: true` and the dashed UI note remain.
- No client files changed. `worker.js` grew from 19,578 to 27,027 bytes; static files and `site/dist/`
  copies are unchanged and in sync.
- Secret to add: `EXA_API_KEY` (only this one). Keep `GEMINI_API_KEY` and `GROQ_API_KEY`.

### Local checks

- `node --check` on `site/worker.js` and `site/app.js`: pass. `site/`/`site/dist` sync: pass.
- Worker mock tests (10 groups):
  - Exa first call shape (URL, POST, `x-api-key`, no bearer, query, `stream: false`, `text: false`,
    system prompt content, UTC date), reply cleanup (`[1]`, `[1][2]`, Markdown link, U+202F,
    `items[1]` kept), citation dedupe and invalid-URL filtering.
  - Multi-turn query context for follow-ups.
  - Exa 402 → Gemini grounding; empty Exa answer with Groq-only env → Groq browser search; Exa
    network error → plain fallback with `researchUnavailable: true` and no key in logs.
  - Plain Gemini and plain Groq fallback calls use `PLAIN_SYSTEM_PROMPT` (“Live web search is not
    available for this answer”), not the search-tools prompt.
  - Exa skip cases: “What is Nerdvark?”, “How do you research?”, “hello”, “What can you do?”,
    “Who are you?”, “Thanks!” stay on the old chain; “How do you research a company’s finances?” and
    “Thanks! What is the latest Go version?” use Exa.
  - Without `EXA_API_KEY`, Gemini is still first. Regression checks passed for the Gemini → Groq
    120b → Groq 20b cascade, 502 after all providers fail, health, `EXA_API_KEY`-only env
    (`chat: false`, 503), and API guards (403/400/415/405).

### Production checks after final deploy (`l2`)

- Environment: `published: true`, `deployed_at: 2026-12-21T21:47:21.438Z`. Bindings are still
  `GEMINI_API_KEY` and `GROQ_API_KEY`; `EXA_API_KEY` has not been added yet. Preview is hidden (public
  preview `/` → 404).
- HTTP: `/` → 200 and matches local `index.html`; `/styles.css` → 200 and matches; `/app.js` → 200
  and matches; `/this-page-is-not-here` → 404 and matches local `404.html`; `/api/health` →
  `{"ok":true,"chat":true}`; wrong origin → 403; empty messages → 400.
- Build `k2` live check (before the fallback prompt fix): asked “What is the latest stable Go
  release, and when was it published? Give a short answer.” at 1440 px. Gemini grounding and Groq
  search were unavailable; the plain Gemini fallback replied “I am searching for the latest stable Go
  release and its release date.” with `researchUnavailable: true`, the “Live answer” tag, and the
  dashed note. This exposed the contradiction with the search-tools system prompt and led to the
  `PLAIN_SYSTEM_PROMPT` fix.
- Build `l2` live check: asked the same Go question. Reply: “I cannot check the web right now, so
  details on the latest stable Go release may be out of date. I suggest checking the official Go
  website or GitHub repository for the most current version and publication date.” Response:
  `researched: false`, `researchUnavailable: true`, no sources; DOM: “Live answer” tag, dashed note,
  input focused, no “I am searching” claim; 8.7 s. This is the designed fallback while web search is
  unavailable.
- Layout and logs on `l2`: 390 × 844 mobile dialog, 0 page overflow, 0 log overflow; no console
  errors, warnings, page errors, or failed requests. Screenshots reviewed: production 1440 px and
  390 px fallback states.
- Exa live path was not exercised because `EXA_API_KEY` is not set yet; it is covered by mocked tests
  only. After the key is added, ask a current question to verify records, citations, and the “Web
  research” tag. Production research through Groq was not re-verified in this pass because the free
  quota was exhausted during the check. A human screen-reader session was not run.

### Package

- `nerdvark-website.zip` rebuilt (pre-move archive layout) with the updated `worker.js` and
  `README.txt` (27 files and 7 folders, 34 entries; 652,603 bytes). `unzip -t` passes; every archived
  file matched the local site files, the old build-output copies, or `assets/` copies. `README.txt`
  inside the ZIP names `EXA_API_KEY` as the optional secret. SHA-256:
  `4b21f90d4a934ee250c76dc8b0483e67cdb1ee5f444f8ca9e6db0e59540e7de1`.

## Local research MVP (Hub + Connector)

Added `hub/server/` (optional passkey accounts, computer pairing, in-memory question broker, plain AI answer),
`connector/` (read-only local search, signed approvals, CLI and Electron tray/approval scaffold), and
`.gitignore`. The public site files, worker and `nerdvark-website.zip` were not touched in this phase;
the live site stays account-free and has no Hub link because no public Hub URL exists yet.

### Reworks and problems found

- **PostgreSQL → `node:sqlite`.** This environment has no Docker, PostgreSQL, Electron, Windows, Wine or
  display. Node 24.22.1 includes `node:sqlite`, so the Hub uses one SQLite file with portable SQL and
  WAL/FKs. Docker Compose + Caddy files are included for a real server but were not run here.
- **TypeScript → plain ESM JavaScript.** No build step is needed for Hub or connector core/CLI.
- **Electron not runnable here.** Connector core and CLI are tested headlessly; the Electron tray app,
  local Allow once / Deny windows, `safeStorage`/DPAPI store and NSIS installer are scaffolded and
  syntax-checked only. They need a manual Windows 10/11 check.
- **Preview port 3000.** `cloud_show_dev_server` accepts only this chat’s reserved port 3000, which was
  held by an old local static preview `node server.js` from this chat. That process was stopped, and
  the Hub was started on 3000 with `HUB_ORIGIN` and `RP_ID` set to the exact temporary HTTPS preview
  hostname from that run. That preview hostname is retired; a real Hub needs its own stable HTTPS
  domain and matching origin/RP ID.
- **Cloud preview browser and virtual WebAuthn.** The preview loaded the Hub auth page, but in that
  remote browser the CDP virtual authenticator environment was disabled after navigation or Playwright
  input, so passkey prompts there timed out. Passkey UI was therefore verified in a local headless
  Chromium (QA-only browser, libraries and fonts kept under `.qa-browser/`, since removed) with a CDP
  virtual authenticator and `HUB_ORIGIN=http://localhost:8788`. No application code was changed for
  this workaround.

### Automated checks

- Hub `npm test`: **28 passed, 0 failed** (passkey auth, recovery, devices/pairing, signed requests, snippet limits, security, privacy).
- Connector `npm test`: **20 passed, 0 failed** (search, signing, state/secure store, live-Hub integration).
- `node --check` on every Hub, connector, test and Electron JS/CJS file: **0 failures**.

### Browser end-to-end check (local Chromium + live Hub + real connector + real Gemini)

- Passkey signup through the UI reached the dashboard with **10 recovery codes**; codes were dismissed
  after saving. Pairing code appeared, `/connect?code=…` showed the computer name, folder label and
  matching code, and **Approve connection** paired the connector. Dashboard showed `QA Windows PC`
  **ONLINE** and the audit events `Computer pairing approved` and `Computer connected`.
- `/computer` asked “When is the launch date for Project Orion?”. The local approval harness saw 4
  snippets, redacted `launch password = "[redacted]"`, and excluded blocked file/folder secrets. With
  Allow once, real Gemini answered: “The launch date for Project Orion is **14 March 2027**, according
  to notes/launch.md.” Meta: “Answered from 4 approved snippets … Approved snippets were cleared after
  this answer.” Audit: `You approved 4 snippets to share` and `Answer made from 4 approved snippets via
  Gemini`.
- A harness-denied question showed “You denied this request … Nothing was shared.” with no AI call,
  and an unrelated question showed “No matching text found … Nothing was shared.” The no-match path
  did not open the local approval step, as required.
- Audit log listed question, approval/denial, no-match and answer events without question or snippet
  text. Connector state file, status events and Hub log contained no snippet text; the QA SQLite file
  was checked for privacy before deletion.
- Account checks: sign out, passkey sign-in, recovery-code sign-in (`9 recovery codes left`, reuse
  blocked by one-time consume), regenerate recovery codes (10 new), wrong delete confirmation rejected,
  then account deletion signed out the UI, stopped the connector with `device_unauthenticated`, and
  left 0 rows in `users`, `passkeys`, `sessions`, `recovery_codes`, `devices`, `device_pairings`,
  `audit_events` and `webauthn_challenges`.
- Layout: desktop 1440 px screenshots reviewed for auth, recovery codes, connect confirm, dashboard,
  computer chat, answer, denial and audit states. At 390 × 844, `/`, `/computer` and the signed-out
  auth page had page `scrollWidth` equal to `innerWidth` (no horizontal overflow); screenshots
  reviewed. Console showed only the expected signed-out `401` from `/api/me` and the expected `400`
  from the deliberate wrong delete confirmation; no page errors or failed requests.
- Not exercised: the Electron windows/approval dialog, Windows 10/11 install, DPAPI/`safeStorage`,
  tray, real hardware/Windows Hello passkey prompt, Linux/macOS connector, and Docker Compose/Caddy
  on a real VPS. Live answer used real `GEMINI_API_KEY`; Groq fallback is covered by tests only.

## Windows CI workflow and Electron smoke pass

Added `.github/workflows/connector-windows.yml`, `connector/electron/smoke.js`, a `--smoke-test` mode in
`connector/electron/main.js`, `electron-builder` with a connector `package-lock.json`, and updated
`connector/electron-builder.yml`. This supersedes the earlier MVP notes that the Electron app was only
scaffolded and packaging was untouched; the Windows workflow is now verified on GitHub (see the last section).

### Bugs found and fixed while making the smoke test run

- **Fresh-profile startup crash.** `buildConnector()` called `new Connector({ hubUrl: '' })`, and
  `HubApi` rejects an empty address. `buildConnector()` now leaves `connector = null` until a Hub
  address exists; startup, folder choice and pairing handle that state. An invalid Hub address now
  returns an error to the status window instead of rejecting the pairing IPC call.
- **Electron 45 `safeStorage` deprecation.** Electron 45 deprecates the synchronous
  `isEncryptionAvailable`/`encryptString`/`decryptString` methods. The backend now uses
  `isAsyncEncryptionAvailable`, `encryptStringAsync` and `decryptStringAsync`. `SecureStore` already
  awaited its backend, so its tests still pass.
- **Smoke harness errors.** The first smoke version called `executeJavaScript` on the `BrowserWindow`
  instead of its `webContents`, and clicked a button while the approval window was closing. Fixed by
  calling `webContents.executeJavaScript` and scheduling the button click with `setTimeout`.
- **Windows symlink permissions.** Windows can deny file symbolic links. The search test now creates a
  directory junction on Windows and tolerates a file-symlink permission error, so connector tests do
  not fail for that reason.

### What the smoke test checks

- Launches the real Electron app with `--smoke-test` and a temporary `userData` directory (never the
  real connector profile).
- Checks the status window is visible, shows “Not paired”, uses the preload bridge, and exposes no Node
  globals.
- Saves and reloads state through `SecureStore`, requires encrypted `secrets.json`, and fails on
  Windows if `safeStorage`/DPAPI is unavailable.
- Opens the approval window three times and checks the question, computer/folder label, exact
  snippets, button labels, initial focus on Deny, no always-allow button and renderer isolation. It
  checks Escape → deny, a concurrent second request → deny without opening another window, Deny
  button → deny, Allow once button → `allow_once`, then exits with code 0.

### Local verification (Linux)

- Unpackaged Electron 45.8.2 smoke under Xvfb: **PASS**. All smoke stages passed, including the
  `safeStorage` round-trip on Linux; no deprecation warning appeared.
- `electron-builder --linux dir --x64` produced an asar package; the packaged
  `nerdvark-connector --smoke-test` under Xvfb: **PASS**. The asar contains only `electron/`, `src/`
  and `package.json`.
- `npm run dist:win` on Linux created the NSIS staging files, then stopped because Wine is not
  installed (`spawn wine ENOENT`). The NSIS installer itself could not be built on this Linux host.
  QA libraries and Xvfb were temporary under `/tmp` and were removed.
- Connector tests: **20 passed, 0 failed**. `node --check`: pass.

### Windows workflow run (verified on GitHub)

First GitHub run (December 22, 2026, branch `freebuff/c6ab9b0f6114514ccfe149e6`, run 51038638535):
connector tests passed (20/20) on the Windows runner, and the unpackaged Electron smoke test rendered
the status window and passed the real Windows DPAPI `safeStorage` round-trip. The smoke test then
failed with `Render frame was disposed before the request completed`: on Windows the approval window
closed before the `executeJavaScript` reply for Escape or a button click arrived. `smoke.js` now
catches that rejection for the Escape key and button clicks; the decision promise and the
closed-window check still verify each result.

Second run (run 51039120529, commit `bc6eee8`, `windows-latest` / Windows Server 2025) passed every
step:

- Connector tests: 20 passed, 0 failed.
- Unpackaged Electron smoke test (`npm run test:electron`): passed, including the DPAPI `safeStorage`
  encryption check, sandboxed renderer checks, and the Escape / concurrent / Deny / Allow once flows.
- `npm run dist:win`: built the NSIS installer.
- Silent install (`/S`), installed executable under `%LOCALAPPDATA%\Programs`, and installed-app
  `--smoke-test`: passed.
- Artifact `nerdvark-connector-windows-setup` uploaded (121,514,454 bytes, about 116 MB; SHA-256
  `a14484c3b6effc7a935413edd1e8cc28f01f147cae1ac445dc976141b2e1ba49`).
- Run URL: https://github.com/Zacharyc999/nerdvark-website/actions/runs/51039120529

`.github/workflows/connector-windows.yml` runs on `windows-latest` for connector/Hub changes, pull
requests and manual dispatch. It sets up Node 24, runs `npm ci` in `hub/server/` and `connector/`, runs
connector tests, launches the unpackaged Electron smoke test, builds the NSIS installer, silently
installs it (`/S`), launches the installed executable with `--smoke-test`, and uploads
`Nerdvark-Connector-Setup-*.exe` as an artifact.

Still not covered: a manual interactive install, and the tray menu, keyboard and DPI behavior on a
real Windows 10/11 desktop. The installer is unsigned; code signing is not set up.

## Bring-your-own-key (BYOK) changes (December 22, 2026)

Not committed, pushed or deployed. The live site still serves build `l2` with the earlier Worker-key
chat, and the published Windows installer is still the one from run 51039120529.

### What changed

- **Site chat:** `worker.js` takes `{ gemini, groq, exa }` only from the request body (`keys`), checks
  their format, and uses them for that one call. All `env.*_API_KEY` reads are removed;
  `/api/health` returns `{ok:true, chat:true}` without checking server keys. Provider order is
  unchanged: Exa → Gemini search → Groq search (120b, 20b) → plain Gemini → plain Groq.
- `app.js` adds the header **Settings / Keys** button and panel (Gemini, Groq fallback, optional Exa),
  format checks, `localStorage` persistence (`nerdvark.chat.keys`), “Saved on this device only” note,
  Remove key buttons, an “Add a key” state, and a setup prompt with the free Gemini key link
  (`https://aistudio.google.com/app/apikey`). No key is sent anywhere except `/api/chat`.
- `index.html`/`404.html` gained the key icon symbol; the `index.html` FAQ explains the visitor key.
  `styles.css` adds compact key-panel and setup styles. `site/` and `site/dist/` copies match.
- **Hub:** `GEMINI_API_KEY`/`GROQ_API_KEY` are removed from `config.js`, `ai.js`, `server.js`,
  `.env.example` and the README. `/api/computer/ask` accepts optional `aiKeys`; `/api/connector/results`
  accepts optional `aiKeys` on `allow_once` only. Keys are format-checked, merged (the connector wins
  for the same provider and keeps the other browser key), held only in the pending entry and answer
  closure for one answer, and cleared on settle, timeout, cancel, deny, AI failure or server close. If
  no key arrives, the Hub clears snippets, audits `question.ai_failed`, and returns 400
  `missing_ai_key`. `/computer` adds a Settings / Keys card backed by `localStorage`
  (`nerdvark.hub.keys`) with format checks, the “Saved on this device only” note and Remove key
  buttons, and sends `aiKeys` with every ask.
- **Connector:** The status window adds Settings / Keys with password fields, format checks, the
  “Saved on this device only” note and Remove key buttons. `SecureStore` encrypts `aiKeys` in
  `secrets.json` with `safeStorage` (DPAPI on Windows); `config.json` never holds them, and the
  renderer only receives booleans showing which keys are saved. `Connector.submitSigned` sends
  `aiKeys` only with `allow_once`; deny and no_matches never carry a key. The CLI accepts
  `--gemini-key`/`--groq-key` for one run in memory only; `state-file.js` strips `aiKeys` on save and
  load, so the plain CLI state file never contains a key. Audit events, status events and logs never
  contain keys. The status window's `[hidden]` rule is needed: Chromium lets an author `display:flex`
  override the plain `hidden` attribute (checked in Chromium), so it also keeps the hidden pairing box
  hidden.
- **Fresh-eyes review:** removed the unused `hasAnyAiKey` helper and `has-keys` class toggle, dead
  no-key guards in site `sendMessage` and Hub `handleAsk`, and unused `aiKey` state cleanup. The Hub
  now reads connector `aiKeys` only when the decision is `allow_once`. Key placeholders share one
  constant per UI, and the site keys panel clears an old message when it opens. Added
  `site/test/byok-ui.mjs` and the root `npm run test:ui` script.
- **New Gemini auth keys:** Google AI Studio now issues `AQ.` authorization keys by default (`AQ.`
  plus URL-safe characters, 53 characters in current reports) instead of `AIza...` keys. Every key
  check (site chat, Worker, Hub `/computer`, Hub server, connector status window and CLI) now accepts
  both formats and still rejects malformed keys. The connector's snippet redaction also hides `AQ.`
  keys. Existing `AIza` keys keep working.
- Docs updated: `DEPLOYMENT.md`, `hub/server/README.md`, `connector/README.md`, `hub/server/.env.example`.
- Pushed to `origin/freebuff/c6ab9b0f6114514ccfe149e6` (commit `6a424c6` for the first BYOK push,
  commit `3839cb2` for the `AQ.` follow-up, and a docs-only commit). `main` was not changed.

### Checks run (December 22, 2026)

- Hub `npm test`: **29 passed, 0 failed** (new tests cover valid, invalid and missing AI keys from the
  browser and the connector, both Gemini `AIza` and `AQ.` formats, merge rules, missing-key cleanup,
  and keys never in responses, audit, SQLite or pending memory).
- Connector `npm test`: **23 passed, 0 failed** (new tests cover SecureStore encryption of AI keys,
  CLI state stripping and load cleanup, Gemini `AIza` and `AQ.` format checks, `AQ.` redaction, key
  sent only with `allow_once` over a live local Hub, key absent from state file, status events and
  audit).
- Worker BYOK mock check (inline Node script with mocked provider fetch and decoy env keys): **50
  checks passed** for `AIza` keys, plus an `AQ.` check passed: a malformed `AQ.` key gets 400 with no
  provider call, a valid `AQ.` key reaches Gemini via `x-goog-api-key` with search tools, and the env
  decoy is not used. The 50 checks cover `/api/health`, missing/invalid keys (400, no provider call),
  Exa alone rejected, wrong origin (403), Exa first, small talk skipping Exa, Gemini search next, Groq
  120b → 20b fallback, plain Gemini fallback with `researchUnavailable`, request keys only, and no
  keys in responses or failure logs.
- Browser Settings / Keys check (`npm run test:ui`, Playwright 1.66.1 Chromium headless, no visible
  window): **passed** for both pages. It serves the real site files and `hub/server/public/computer.html`
  from small localhost static servers, blocks external requests, and mocks `/api/health`, `/api/chat`,
  `/api/devices` and `/api/computer/ask`. Site checks: no-key prompt, keys panel auto-open, free
  Gemini link, device-only note, disabled input/send, invalid key error, saving Gemini + Groq + Exa,
  placeholders and Remove key state, `localStorage` (`nerdvark.chat.keys`), request body carries
  `keys`, mocked reply, persistence after reload, panel stays closed on reopen with a key, stale
  message cleared, replacing the Gemini key with an `AQ.` auth key, Remove Exa/Gemini/Groq with
  Groq-only still live and no-key state after the last removal. Hub checks: mocked device loads, Ask
  disabled without a key, invalid key error, saving an `AQ.` Gemini key + Groq, `localStorage`
  (`nerdvark.hub.keys`), Ask request carries `aiKeys`, mocked answer and snippet meta, persistence
  after reload, Remove Gemini keeps Ask enabled, Remove Groq disables Ask and clears storage. Both
  pages had no console or page errors and no unexpected requests. Chromium was installed once with
  `npx playwright install chromium`; missing Linux system libraries were supplied temporarily under
  `/tmp`, not in the repo.
- `node --check` on all site, Hub, connector, Electron, test and CLI JS/CJS files, including
  `site/test/byok-ui.mjs`: passed.
- Site build: `site/` static files copied to `site/dist/` (`cmp` matched all six); `nerdvark-website.zip`
  rebuilt with the same `README.txt` and updated `app.js`/`worker.js` (657,094 bytes; SHA-256
  `ba5104c91b332adc7df83a5c3cc9c010d12813f10ac212d9cf6bec9574dfceb6`). Sizes: `worker.js` 28,389 bytes;
  `app.js` 29,267; `styles.css` 60,115; `index.html` 25,638; `404.html` 5,856; `package.json` 334.
- **Windows workflow run 51046784464** (first BYOK push, `workflow_dispatch`, commit `6a424c6`;
  https://github.com/Zacharyc999/nerdvark-website/actions/runs/51046784464): **all steps passed**.
  Connector `npm test` (23/23), unpackaged Electron smoke test (includes the Settings / Keys panel,
  preload bridge methods and encrypted key save/remove round-trip), NSIS installer build, silent
  install, installed-app `--smoke-test`, and installer artifact upload. Artifact
  `nerdvark-connector-windows-setup`: 121,516,898 bytes, digest
  `sha256:cf3ec4bed06e4209b4870cbff09bff7a7ecbe04abce1c448e29c34f4ea770917`.
- **Windows workflow run 51048005409** (final `AQ.` follow-up, `workflow_dispatch`, commit `3839cb2`;
  https://github.com/Zacharyc999/nerdvark-website/actions/runs/51048005409): **all steps passed**
  again — connector `npm test` (23/23), unpackaged Electron smoke test, NSIS installer build, silent
  install, installed-app `--smoke-test`, and artifact upload. Artifact
  `nerdvark-connector-windows-setup`: 121,516,966 bytes, digest
  `sha256:89794cbb685ac7ea59737cc75f0b93b98ae8f34f2ae89e35b943d114f0be79a5`.
- Push note: pushes made inside GitHub Actions with `GITHUB_TOKEN` do not trigger other workflows, so
  the Windows workflow was started with `workflow_dispatch` on the pushed branch.
- `hub/server/` and `connector/` dependencies: only `hub/server/` needed `npm ci` (74 packages) to run tests;
  connector tests use Node built-ins and the Hub app. Root `node_modules` was installed from the
  existing lockfile (`npm ci`) for Playwright; it is gitignored.

### Not verified yet

- The browser check uses mocked API responses on localhost. It does not test the real deployed
  site, the real Hub HTTP server, passkey sign-in, a real connector, Firefox/Safari/mobile, or a real
  key with a live provider.
- Electron was not launched in this Linux VM (not installed, no display). The Windows workflow
  verified the unpackaged and installed Electron smoke tests, including the Settings / Keys bridge
  and encrypted key round-trip. A manual interactive install and tray/keyboard/DPI behavior on a real
  desktop remain untested (see the earlier Windows section).
- No live provider call was made with the new BYOK Worker (mocked fetch only), and no live test has
  used an `AQ.` Gemini key against Google yet.

### What Zach must do next

1. Deploy the new site build (`site/dist/` + `site/worker.js`) to Cloudflare Pages when ready; the public URL is
   `https://nerdvark.com/`.
2. Delete the old `GEMINI_API_KEY` and `GROQ_API_KEY` Worker secrets in Sites → Secrets (optional;
   the new Worker ignores them).
3. Rebuild and redeploy the Hub (Docker image) with the new code, and remove `GEMINI_API_KEY` /
   `GROQ_API_KEY` from the Hub `.env` if present.
4. Use the connector installer from the latest passing Windows workflow run (run 51048005409 passed
   all steps; the installer from run 51039120529 does not include Settings / Keys or encrypted key
   sending).
5. Do a short real check with a personal Gemini key (new AI Studio keys start with `AQ.`; both
   `AQ.` and `AIza` keys are accepted): site chat (web search, plain fallback, Remove key, no-key
   prompt), Hub `/computer` ask, and the Windows connector Allow once flow. After deploy, open both
   pages in a normal browser and confirm the keys panel fits the layout.
6. Optional local UI check: from the repository root run `npm ci`, `npx playwright install chromium`,
   then `npm run test:ui`.

### Other AI keys researched (not implemented)

Research only; the code still supports Gemini, Groq and Exa. Best candidates to add next, in order:

1. **OpenRouter** (`sk-or-v1-` + 64 lowercase hex, 73 characters; `Authorization: Bearer`;
   `https://openrouter.ai/api/v1`; OpenAI-compatible chat plus a `web` plugin or `:online` models):
   one key reaches hundreds of models from OpenAI, Anthropic, Google, xAI, DeepSeek, Qwen and others,
   and it has `:free` models. Highest coverage for the least new code.
2. **Anthropic** (`sk-ant-api03-...`; reject `sk-ant-admin01-...` admin keys; `x-api-key` plus
   `anthropic-version`; `https://api.anthropic.com/v1/messages`; native Messages API with a
   server-side web search tool): the most requested direct provider and the one new adapter worth
   writing. Its format is shared by Anthropic-compatible endpoints from other vendors.
3. **OpenAI** (`sk-proj-`, `sk-svcacct-`, or legacy `sk-`; `Authorization: Bearer`;
   `https://api.openai.com/v1`; Responses API with the `web_search` tool): useful for ChatGPT
   Pro/Business API credits that cannot be spent through OpenRouter.
4. **Tavily** (`tvly-...`; `Authorization: Bearer`; `https://api.tavily.com/search`; free tier 1,000
   credits/month): a simple search key like Exa.
5. **Serper** (opaque key; `X-API-KEY` header, not Bearer; `https://google.serper.dev/search`;
   2,500 free queries at signup, no card) or **Brave Search** (opaque key; `X-Subscription-Token`;
   free monthly credit needs a card).

Notes:
- Prefix checks are hints, not proof. Bare `sk-...` is shared by OpenAI legacy, DeepSeek, Moonshot
  and Qwen, and Mistral, Cohere, Serper and Brave keys have no fixed prefix. For those, use a loose
  length check (or let the provider reject the key on first use) instead of a strict prefix regex.
- Skip GitHub Models (retired July 30, 2026). Mistral Free mode has no API access; Cerebras' free
  tier now needs a card; Perplexity documents Responses/Orchestrator formats rather than the old Sonar
  Chat Completions API. Cloudflare Workers AI needs an Account ID as well as a token; Azure OpenAI
  needs an endpoint and deployment name; Vertex AI uses OAuth/service accounts; AWS Bedrock API keys
  are region-locked; Ollama only works on localhost and cannot be reached from the Hub or Worker.
- Sources: OpenRouter auth docs (https://openrouter.ai/docs/api_reference/authentication), OpenAI
  API keys (https://developers.openai.com/api/docs/guides/api-keys), Anthropic keys
  (https://platform.claude.com/docs/en/manage-claude/api-keys), Google Gemini keys
  (https://ai.google.dev/gemini-api/docs/api-key), xAI (https://docs.x.ai/), Perplexity
  (https://docs.perplexity.ai/), Tavily (https://docs.tavily.com/), Brave
  (https://api-dashboard.search.brave.com/documentation/pricing), Serper (https://serper.dev/),
  Jina (https://docs.jina.ai/).

## OpenRouter, Anthropic and Tavily keys, and Windows desktop install (December 22, 2026)

### What changed

- **Key formats (same checks on the site, Worker, Hub page, Hub server, connector and CLI):**
  - OpenRouter: `sk-or-v1-` plus exactly 64 lowercase hex characters (73 characters total).
  - Anthropic: starts with `sk-ant-api` plus two digits and the key body (`sk-ant-api03-...`);
    admin keys (`sk-ant-admin01-...`) are rejected.
  - Tavily: `tvly-` plus 16–200 URL-safe characters.
  - At least one answer key (Gemini, Groq, OpenRouter or Anthropic) is required in every UI and
    server. Exa and Tavily are optional search keys: a browser with only Exa/Tavily stays in the
    “Add a key” state, and servers reject search-only key sets.
- **Site chat (`app.js`, `worker.js`):** Settings / Keys now has six fields (Gemini, Groq,
  OpenRouter, Anthropic, Exa, Tavily) with the same placeholders, Save keys, Remove key and
  “Saved on this device only” note, plus get-key links for OpenRouter, Anthropic and Tavily. The
  panel keeps its own scroll area. The Worker accepts `{gemini, groq, openrouter, anthropic, exa,
  tavily}` only in the request body and still never reads `env.*_API_KEY`.
- **Worker provider order:** Exa (if set) → Tavily search then an answer from the first available
  LLM (if set) → Gemini search → Groq browser search → OpenRouter search → Anthropic web search →
  plain Gemini → plain Groq → plain OpenRouter → plain Anthropic. Small talk and Nerdvark questions
  skip Exa and Tavily.
  - OpenRouter calls `https://openrouter.ai/api/v1/chat/completions` with `Authorization: Bearer`,
    default model `openrouter/auto` (override with `OPENROUTER_MODEL`), and the current
    `openrouter:web_search` server tool (max 5 results) for search; URLs come from
    `message.annotations[].url_citation`. Plain fallback sends no tools.
  - Anthropic calls `https://api.anthropic.com/v1/messages` with `x-api-key` and
    `anthropic-version: 2026-10-21`, default model `claude-sonnet-5-5` (override with
    `ANTHROPIC_MODEL`), `max_tokens: 4096`, and the `web_search_20250305` server tool (max 4 uses)
    for search. Text comes from `text` blocks only (thinking blocks are ignored); sources come from
    `web_search_tool_result` blocks and `citations`. Consecutive same-role messages are merged.
  - Tavily calls `https://api.tavily.com/search` with `Authorization: Bearer`, `max_results: 5`,
    `search_depth: "basic"`, no raw content or answer. Results are added to a grounded system prompt
    as untrusted web text and passed to the first working LLM without provider search tools. A
    Tavily error or empty result list falls through to the normal chain.
- **Hub (`hub/server/src/app.js`, `hub/server/src/ai.js`, `hub/server/public/computer.html`, `computer.js`,
  `config.js`):** `/computer` Settings / Keys now has Gemini, Groq, OpenRouter, Anthropic and
  optional Tavily fields with the same checks, storage (`nerdvark.hub.keys`) and Remove key buttons;
  the server accepts the same key set in `/api/computer/ask` and `/api/connector/results`, requires
  at least one answer key, and keeps the connector-wins merge rule. The answerer tries plain
  Gemini → Groq → OpenRouter → Anthropic, with **no provider web tools**, and (when a Tavily key
  is present) runs one Tavily search first and adds up to 4 results to the local prompt as
  untrusted web text; Tavily failures are ignored. New optional env vars: `OPENROUTER_MODEL`
  (`openrouter/auto`) and `ANTHROPIC_MODEL` (`claude-sonnet-5-5`).
- **Connector (`connector/src/ai-keys.js`, `electron/status.html`, `status.js`, `main.js`,
  `smoke.js`, `cli.js`):** Settings / Keys has five password fields (Gemini, Groq, OpenRouter,
  Anthropic, Tavily) with validation, Remove key buttons, per-provider placeholders and the “Saved
  on this device only” note. Keys are encrypted by `SecureStore` (`safeStorage`/DPAPI on Windows);
  `config.json` and the CLI state file never hold them. Snapshot/IPC only return booleans; keys are
  sent only with `allow_once`. CLI adds `--openrouter-key`, `--anthropic-key` and `--tavily-key`.
- **Windows desktop install:** `connector/electron-builder.yml` now explicitly enables Desktop and
  Start Menu shortcuts in the per-user NSIS installer (no admin rights needed, install folder can
  be changed). The built installer is unsigned, so SmartScreen can warn.
- Site build synced (`site/dist/app.js`, `site/dist/index.html` match `site/`) and `nerdvark-website.zip`
  rebuilt with updated `README.txt`: 659,833 bytes, SHA-256
  `fdeac815200f6589502699678230a20e60bec3dfeca30cbf403a3571e4419168`. Sizes: `worker.js` 38,540
  bytes; `app.js` 32,048; `index.html` 25,733; `styles.css` 60,115 (unchanged); `404.html` 5,856;
  `package.json` 334.
- Docs updated: `DEPLOYMENT.md`, `hub/server/README.md`, `connector/README.md`, `hub/server/.env.example`, zip
  `README.txt`.

### Checks run (December 22, 2026)

- Hub `npm test`: **33 passed, 0 failed** (added `hub/server/test/ai.test.js`: prompt content, provider
  order/fallback, OpenRouter/Anthropic request shapes, thinking block handling, Tavily-first web
  results, Tavily failure fallback, missing-key rejection and no key in errors; request tests now
  cover invalid OpenRouter/Anthropic/Tavily keys and accepted connector keys, privacy checks for
  all keys).
- Connector `npm test`: **23 passed, 0 failed** (key validation/merge/status rules for all five
  providers; SecureStore encryption/restore and plaintext absence for all keys; only `allow_once`
  sends all five keys; state file, status events and audit contain no keys).
- Worker BYOK mock check (inline Node script with mocked fetch and decoy env keys): **102 checks
  passed** — health, missing/invalid/search-only key rejection, OpenRouter search + citations +
  plain fallback + model override, Anthropic search + citations + plain fallback + thinking ignored
  + message merge + model override, Tavily-first grounded answers + empty/failed Tavily fallback,
  Exa priority, small-talk skip, provider order, 502 path, and no keys in responses or failure logs.
- Browser check (`npm run test:ui`, Playwright Chromium headless): **passed** for both pages. Site:
  six fields, get-key links, placeholders, disabled Remove buttons, invalid new-provider errors,
  saving all six keys, request body carries all six, persistence after reload, removing keys down
  to Tavily-only (chat returns to “Add a key” and disabled input/send) and to empty. Hub: five
  fields, links, placeholders, invalid new-provider errors, saving five keys, Ask request carries
  them, persistence, removing down to Tavily-only disables Ask, and removing all clears storage.
- `node --check` on changed site, Worker, Hub, connector, Electron, CLI and test JS files:
  passed. `git diff --check`: passed.
- `site/`/`site/dist` sync: `app.js`, `index.html`, `404.html`, `styles.css`, `favicon.svg`, `robots.txt`
  match. Zip rebuilt and checked.
- **Windows workflow run 51052259443** (multi-provider BYOK, `workflow_dispatch`, commit
  `7bab541`; https://github.com/Zacharyc999/nerdvark-website/actions/runs/51052259443): **all steps
  passed** — connector `npm test` (23/23), unpackaged Electron smoke test (Settings / Keys checks
  all five password fields; saves and removes Gemini, OpenRouter, Anthropic and Tavily keys through
  the preload bridge; encrypted store round-trip for all five keys), NSIS installer build, silent
  install, installed-app `--smoke-test`, and artifact upload. Artifact
  `nerdvark-connector-windows-setup` (zip): 121,517,659 bytes, digest
  `sha256:a7ed5ea04991be56eb08b7af3738c6093cb5908a7beaf59f73f41efdd2ba62ae`. Inside is
  `Nerdvark-Connector-Setup-0.1.0.exe`: 121,514,019 bytes, SHA-256
  `411951fc593f197a81bf304ca7b861c5dce873ef4fe7d1780a2c14093bbbca4b`. A copy of the installer is
  in the ignored workspace folder `connector/dist/windows-installer/` and the artifact zip in
  `connector/dist/nerdvark-connector-windows-setup.zip`.
- Push note: the first import attempt was blocked by GitHub push protection because the fake
  OpenRouter test key literal matched its secret scanner. The test value is now built at runtime
  (`sk-or-v1-` plus a repeated hex string), so no real-looking key literal is in the tree, and the
  retry import passed.
- Not verified: real live provider calls with real OpenRouter, Anthropic or Tavily keys (the
  OpenRouter `openrouter:web_search` tool with `openrouter/auto` on Chat Completions, Anthropic
  model/thinking defaults and Tavily responses were tested only with mocks); deployed site/Hub;
  a manual install on a real Windows desktop.

### What Zach must do next

1. Deploy the new site build (`site/dist/` + `site/worker.js`) and redeploy the Hub.
2. Install the Windows connector on your desktop with the tested installer:
   `connector/dist/windows-installer/Nerdvark-Connector-Setup-0.1.0.exe` (from Windows run
   51052259443; download it from this chat or from that run's artifact). Double-click it and follow
   the wizard; it installs per-user (no admin needed), lets you pick the install folder, and adds
   Desktop and Start Menu shortcuts. The installer is not code-signed, so if SmartScreen warns,
   choose More info → Run anyway. Then open Nerdvark Connector from the Desktop or Start Menu.
3. Open Settings / Keys on the site, Hub `/computer` and the connector. Paste real keys and check:
   OpenRouter (answer with sources, then plain fallback), Anthropic (web search answer, then plain
   answer), and Tavily with another AI key (web results used in the answer). Then use Remove key on
   each provider and confirm keys never appear in the UI, logs or local state files.
4. Confirm the longer keys panel fits and scrolls well on the deployed site and Hub layouts.

---

## December 22, 2026 — brainstorm items 3, 6, 8, 9, 10, 13, 15, 17 and Freebuff Sites research

### What changed

- **Item 3 (Test key button):** Site chat, Hub `/computer`, and connector Settings / Keys now have a **Test** button per key. Site and Hub call `POST /api/test-key`; the connector uses IPC `connector:test-ai-key`. Each check makes one small live provider request (search checks use one search credit), validates key format first, is rate limited on the Hub, and never returns or logs the key. The connector test can use a typed key or the saved key (the renderer never sees saved values). Tests: `hub/server/test/byok.test.js`, `connector/test/extras.test.js`, `site/test/byok-ui.mjs`, connector Electron smoke (local invalid-key rejection, no network).
- **Item 6 (Browser folder mode for Hub):** `/computer` has a mode switch: **My connected computer** or **A folder in this browser**. Browser mode reads one folder in the tab (`hub/server/public/local-folder.js`, max 300 plain-text files, 64 KB per file, no uploads), searches locally, shows an **Allow once: review what will be sent** preview with checkboxes, and posts only ticked snippets to `POST /api/computer/ask-local`. Nothing is stored, logged, or indexed; closing the tab clears it. It needs `window.showDirectoryPicker` (Chrome/Edge on HTTPS or localhost). Hub CSP remains `connect-src 'self'`.
- **Item 8 (OpenAI + more search keys):** added OpenAI (Responses API, `gpt-6.1-terra`), Serper (40-hex key, `X-API-KEY`), and Exa alongside the existing keys on the site Worker, Hub, and connector. Search chain: Tavily → Serper → Exa (first available with results); LLM chain: Gemini → Groq → OpenRouter → Anthropic → OpenAI → Freebuff (`FREEBUFF_API_KEY`, server only, no web tools).
- **Item 9 (Docker Hub package):** `hub` version 0.2.0; `.github/workflows/hub-image.yml` builds and tests the image and publishes `ghcr.io/zacharyc999/nerdvark-hub:0.2.0`, `:latest`, and a SHA tag. `hub/server/docker-compose.yml` uses that image with `HUB_VERSION:-latest`, optional local `build`, a `/healthz` healthcheck, and `depends_on: service_healthy` for Caddy. `hub/server/src/backup.js`, `hub/server/src/backup-cli.js` and `npm run backup` add consistent `VACUUM INTO` backups keeping the newest N (default 7); tests in `hub/server/test/backup.test.js`. This VM has no Docker, so the container test/push happens in the workflow.
- **Item 10 (Connector daily-use polish):** tray menu now shows status (waiting / paused / not paired) and has Open Nerdvark Connector, Open Hub, Start when I sign in (default on, starts hidden to tray, skipped in smoke mode), Check for updates / Download update, and Quit. `powerMonitor` pauses the run loop on sleep and restarts it on wake. Update checks call the GitHub latest-release API for `Zacharyc999/nerdvark-website`, compare versions, pick the matching platform asset, and open only allow-listed GitHub release URLs in the browser. Status window adds a Status/updates area, Test buttons, model choices, guide, and sample folder button; connector version is 0.2.0.
- **Item 13 (Model choice + rough cost):** optional model fields for Gemini, Groq, OpenRouter, Anthropic and OpenAI on the site, Hub and connector (validated model names only; blank means provider default). Stored in browser `localStorage` on the site/Hub and in non-secret connector config; sent with the request (connector sends models with the signed `allow_once` result; Hub merges them for that one answer). Answers include `provider`, `model`, `usage`, and `costUsd` (rough estimate from a small per-1M-token table; OpenRouter reported cost when present; Freebuff null). Site shows “Answered by … · rough cost ~$…”; Hub shows provider/model, input/output tokens and rough cost; connector has the same cost note. These are estimates, not billing.
- **Item 15 (Guided setup, free-plan table, sample folder):** site Keys panel has a 3-step guide, provider picker buttons, per-provider tip/link, and a free-plan comparison table; Hub has a “Start here: pick a key in 2 minutes” card with provider select, steps, and free-plan table; connector has a guide `<details>` table and a **Create and use a sample folder** button that writes `README.md`, `launch-plan.md`, `travel-notes.txt` to `Documents/Nerdvark-Sample-Notes` (or Electron `userData` in smoke mode) and selects it. Plan limits are rough December 2026 values; check provider pricing.
- **Item 17 (macOS/Linux builds):** `connector/electron-builder.yml` adds macOS DMG/ZIP (x64 + arm64) and Linux AppImage/DEB (x64), per-platform artifact names, and uses `connector/electron/assets/icon-1024.png` (upscaled from the 256×256 icon) for macOS/Linux. npm scripts: `dist:mac`, `dist:linux`. `.github/workflows/connector-desktop.yml` runs tests, unpackaged smoke, builds, packaged-app smoke (`.app` on macOS, extracted AppImage under `xvfb-run` on Linux), file checks and artifact uploads. `.github/workflows/connector-windows.yml` now also checks Desktop/Start Menu shortcuts, reinstalls the installer, runs the installed smoke, uninstalls silently and checks the app and shortcuts are removed.

### Freebuff Sites research and how it is applied

- **Secrets:** Freebuff Sites → Secrets are server-side environment variables attached to the deployment, with uppercase names and a limit of 25. They are available to the Worker through `env`. The production site (`c5bb4bfa-f6bd-44c7-a9b0-38cd065a3d84`,   the earlier Freebuff Sites host) already had `GEMINI_API_KEY` and `GROQ_API_KEY` (4/25 variables used), but the old Worker ignored them in BYOK-only mode.
- **Applied in `worker.js`:** server secrets `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `EXA_API_KEY`, `TAVILY_API_KEY`, `SERPER_API_KEY`, `FREEBUFF_API_KEY` are read from `env`; a visitor key overrides the same provider; `/api/health` returns `serverKeys` names only, never values. Existing production `GEMINI_API_KEY` and `GROQ_API_KEY` now work without changing settings. To add more providers, add the matching secret in Freebuff Sites → Secrets and deploy again. Model env names: `GEMINI_MODEL`, `GROQ_MODEL`, `OPENROUTER_MODEL`, `ANTHROPIC_MODEL`, `OPENAI_MODEL`, `FREEBUFF_MODEL`.
- **Model Providers settings:** Freebuff Sites → Settings → Model Providers can store an Anthropic key, an OpenAI key, an OpenRouter/OpenAI-compatible key with custom base URL and model, and a **Check connection** check. That panel is separate from the site Worker code: it does not automatically feed this custom `/api/chat` Worker. To use those providers here, put the same keys in Sites → Secrets (and optional model variables), or let visitors paste their own keys. Do not paste keys into chat, source files, logs, or this repo.
- **GitHub connection:** Freebuff project header/Settings → Connections → GitHub connects the Freebuff project to a GitHub repository through the Freebuff hub app (read/write). Agents can then commit and push. This repo's remote work still uses the existing Freebuff branch/import flow; no production deploy was run in this task. Publishing the updated site/Hub requires an explicit production deploy approval from Zach (Freebuff Sites rule). Preview deploy only if preview work is requested.
- **Site sync:** `site/app.js`, `site/index.html`, `site/styles.css` were copied to `site/dist/`; `nerdvark-website.zip` was rebuilt from `site/dist/` (404.html, app.js, assets, favicon.svg, index.html, robots.txt, sitemap.xml, styles.css).

### Local checks (December 22, 2026, before CI)

- `node --check` passed on all changed JS modules (site, Hub, connector, Electron).
- Hub `npm test`: **44 passed, 0 failed** (includes 9 new `byok.test.js` checks and 2 backup checks).
- Connector `npm test`: **27 passed, 0 failed** (includes 4 new `extras.test.js` checks for key test, updates, sample folder).
- Site UI Playwright test `npm run test:ui`: all 4 checks passed (site keys, site server keys, Hub keys, Hub server keys).
- Workflow YAML parsed with `js-yaml` for `connector-desktop.yml`, `connector-windows.yml`, `hub-image.yml`.
- Site build synced: `site/dist/app.js` = `site/app.js` (48,215 bytes), `site/dist/index.html` = `site/index.html` (25,861 bytes), `site/dist/styles.css` = `site/styles.css` (63,292 bytes). `site/worker.js` 57,181 bytes.
- `nerdvark-website.zip` rebuilt (historical staging copy with the site files, the old build-output folder, `assets/`, and `README.txt`): 27 files, 7 folders, 670,396 bytes, SHA-256 `2a309dad3b7f59ff515b35daace378ae90b00d80954ce29767d5ea78f1d343f9`.
- Electron smoke and OS packaging were not run in this VM; they run in GitHub Actions (`connector-windows.yml`, `connector-desktop.yml`, `hub-image.yml`). Results are recorded below after the push.

### CI and publish results (December 22, 2026)

- **Connector (Windows)** run `51067352472` on commit `642d70f`: **success**. Connector tests 27/27, unpackaged Electron smoke, NSIS build, silent install, Desktop and Start Menu shortcut checks, reinstall/upgrade check, installed-app smoke, silent uninstall plus app/shortcut removal checks, and artifact upload all passed. Artifact `nerdvark-connector-windows-setup` (zip, 121,530,614 bytes, digest `sha256:8b0754b06b1b42c9cb6780192943b448a4f0d8cb27737bbdbf417f3519f8a8f4`) contains `Nerdvark-Connector-Setup-0.2.0.exe`.
- **Hub container image** run `51065493190` on commit `a2eab57`: the first attempt failed at the manifest push with `error from registry: denied` after all blobs uploaded (GHCR package creation race), and **attempt 2 succeeded**. Hub tests 44/44, backup CLI on a temporary database, Docker build, container `/healthz` (`serverKeys` array), in-container backup, and GHCR push all passed. Live tags: `ghcr.io/zacharyc999/nerdvark-hub:0.2.0`, `:latest`, and `sha-a2eab571a6e5`. Anonymous pull of `latest` works, so the package is public.
- **Connector (macOS and Linux)** run `51067673817` on commit `37965bb`: **Linux job succeeded** — connector tests 27/27, unpackaged Electron smoke under `xvfb-run`, AppImage and DEB build, packaged AppImage smoke through `AppRun`, `dpkg-deb --info`, and artifact upload. Artifact `nerdvark-connector-linux` (zip, 227,251,499 bytes, digest `sha256:87d54fbd3dc134e5294a649474cf1fe28f6851855469efc3c9d85d9b237841c8`) contains `Nerdvark-Connector-0.2.0-x86_64.AppImage` and `Nerdvark-Connector-0.2.0-amd64.deb`. The **macOS job was still queued** when this note was written, so the DMG/ZIP build and macOS smoke test are **not verified yet**; rerun or dispatch `connector-desktop.yml` when a `macos-latest` runner is free.
- Fixes found by CI: (1) the DEB target needed `homepage` (and `author`) in `connector/package.json` (commit `642d70f`); local `npm run dist:linux` then built the AppImage (about 121 MB) and DEB (about 97 MB), and `dpkg-deb --info` passed. (2) The first Linux workflow picked `chrome-sandbox` instead of the app binary after AppImage extraction; the workflow now launches `squashfs-root/AppRun` (commit `37965bb`).
- **Running macOS workflow:** `.github/workflows/connector-desktop.yml`, job "macOS checks, smoke test and DMG/ZIP". Expect `nerdvark-connector-macos` artifact with two DMGs and two ZIPs (x64 and arm64).

---

## Key icon, provider picker and static setup guides (December 22, 2026)

### What changed

- **Composer key icon:** the site chat now has a lime key icon button (`#chat-key-picker-toggle`) beside the message box, inside the composer form. It is always visible in the chat, including when Settings / Keys is open or chat has no key. A badge shows how many keys are saved on this device. The header key icon still opens Settings / Keys.
- **Provider picker (`#chat-key-picker`):** opens in the chat above the log. It lists every provider the site accepts in two groups with a one-line purpose each:
  - **For answers:** Gemini, Groq, OpenRouter, Anthropic, OpenAI, Freebuff. Note: “One answer key turns chat on. More keys add fallbacks.”
  - **For web search:** Tavily, Serper, Exa. Note: “Search keys add web results to answers. They do not turn chat on by themselves.”
  - A summary line lists the names of keys saved on this device (for example “Saved on this device: Gemini, Groq.”), or says none are saved yet. Each provider row also shows “Saved on this device” or “Not saved on this device”; Freebuff shows “Site key ready” or “Site key not set”. Key values are never shown.
- **In-depth guides:** picking a provider replaces the list with a guide with five numbered sections: 1. Sign up, 2. Create the key, 3. What the key looks like (with a short example, never a real key), 4. Is it free, and what is the limit?, and 5. Where to paste it. Each guide has official https links for signup and key creation, a status chip, a “Saved on this device: yes/no” line, and a Back button (“← All providers”).
- **End-of-guide button:** each guide ends with a primary button (“Open Settings and paste it”). It opens Settings / Keys, closes the picker, scrolls to that provider’s field, places the cursor in it (`#key-gemini`, `#key-groq`, `#key-openrouter`, `#key-anthropic`, `#key-openai`, `#key-tavily`, `#key-serper`, `#key-exa`), and shows a short paste hint above Save keys.
- **Freebuff is server-only:** it stays in the answers group, but it has no visitor key field and is never saved in `localStorage`. Its guide explains that the site owner adds `FREEBUFF_API_KEY` in Freebuff Sites → Secrets. Its end button (“Open Settings and check Freebuff”) opens Settings / Keys and focuses the new Freebuff site-key row (`#chat-key-freebuff-row`) instead of an input. `worker.js` and the keys storage are unchanged.
- **Editable content file:** all guide text, purposes, links, plan notes and limits are in the new plain file `key-guides.js` (`window.NERDVARK_KEY_GUIDES`). `index.html` and `404.html` load it before `app.js`. Edit that file to change any guide; no app logic needs to change.
- **Static-only:** opening the icon, the picker, any guide, Back, the picker’s Done button or the end button makes no fetch/XHR, no `/api/health` call, no `/api/chat` call, no AI call and no API request. The only live call in this flow is still the existing **Test** button (`POST /api/test-key`), and only on a click. `app.js` reads saved status from `localStorage` (`nerdvark.chat.keys`) and server key names already loaded once from `/api/health`.
- **Settings / Keys additions:** a saved-keys summary (`#chat-keys-saved`), the Freebuff site-key status row (`#chat-key-freebuff-row`), and pointer to the new icon in the home-page FAQ.
- **Behaviour details:** the picker and guides close on Done, the key icon, or Escape (Escape closes the picker first instead of the whole chat); opening Settings / Keys closes the picker and opening the picker closes Settings / Keys. While the picker or a guide is open, the chat starters and setup prompt hide to give the panel room. `styles.css` keeps the existing paper/ink/lime design and adds responsive rules for 640 px and below.
- **Layout fix found by visual review:** the chat header, keys panel, picker and composer now use a flex layout that does not shrink the header or scroll `.chat-shell` when a panel opens (`overflow: clip` on `.chat-shell`; `.chat-head` and `.chat-body` min-height fixes; `.chat-keys` and `.chat-key-picker` can shrink inside the dialog). Before this, opening the picker could scroll the header out of view.

### Files changed

- `key-guides.js` (new): all guide content for 9 providers, groups, order and purposes. Plans checked December 2026.
- `app.js`: composer key icon, picker/guide markup and rendering, saved status, focus action, Escape/close handling, Freebuff status row, saved-keys summary.
- `styles.css`: key button, badge, picker, groups, status chips, guide blocks, actions, responsive rules and flex layout fix.
- `index.html`, `404.html`: load `key-guides.js` before `app.js`; home FAQ mentions the chat-header key icon and the new composer icon with guides.
- `site/test/byok-ui.mjs`: covers the icon, two groups, 9 providers and order, one-line purposes, empty and saved status, all 9 guides (5 sections, links, example, free/limit, paste text, status), Back, end button focus for all 8 fields plus Freebuff’s site-key row, saved-key summary and badge after save and after removal, server-key ready status, and zero API requests for all static picker/guide steps.
- `site/dist/`: synced `404.html`, `app.js`, `index.html`, `key-guides.js`, `styles.css` (byte-identical to `site/`).
- `nerdvark-website.zip`: rebuilt with `site/` and `site/dist/` copies of `key-guides.js` and updated `README.txt`.
- `DEPLOYMENT.md`: this section.

### Checks run (December 22, 2026)

- `node --check site/app.js`, `node --check site/key-guides.js`, `node --check site/test/byok-ui.mjs`: passed.
- `npm run test:ui` (Playwright Chromium headless, local static server with mocked API): **passed** — 4/4 checks: Site chat Settings / Keys, Site chat server keys, Hub `/computer` Settings / Keys, Hub `/computer` server keys. The site check asserts no extra `/api` requests while opening the picker, all 9 guides, Back, each end button and the closed picker.
- `cd hub/server && npm test`: **44/44 passed** (no Hub files changed; regression check).
- `cd connector && npm test`: **27/27 passed** (no connector files changed; regression check).
- Visual review with Playwright screenshots at 1280×900 and 390×844: picker, Gemini guide top and bottom, Settings / Keys focus after the end button, and mobile picker/guide checked. Header stays visible, panel scrolls, Done stays at the top, the 9 providers are grouped, and the end button and saved line are reachable at the bottom. Temporary screenshot files were removed.
- Dist sync checked with `cmp` for `404.html`, `app.js`, `index.html`, `key-guides.js`, `styles.css`: all identical across `site/` and `site/dist/`. The historical zip entries for `key-guides.js` and its old build-output copy match the `site/` file.
- `nerdvark-website.zip` rebuilt: 29 files and 7 folders (36 zip entries), 687,713 bytes, SHA-256 `f31a564e78b89b2e3f6990c75435df6de1e510b00837c58ba495288c543b0e1b`.
- No commit, push or deploy was made.

### Not verified yet

- No production or preview deploy; the live site does not have this change until someone deploys it.
- Real provider sign-up and key-creation pages were not opened in a signed-in browser during this check. URLs and instructions come from the provider docs and pricing pages checked on December 22, 2026 (Google AI Studio, GroqCloud, OpenRouter, Anthropic Console, OpenAI Platform, Freebuff API/docs, Tavily, Serper, Exa). Freebuff’s key page address (`freebuff.com/?settings=api`) and waitlist flow should be checked after sign-in.
- No real keys were entered and no live Test or chat request was made; the UI check uses mocks and fake test keys.
- A physical phone or tablet was not used; mobile was checked only in a 390×844 Chromium viewport.

### What Zach must do next

1. Read `site/key-guides.js` and change any wording, links or plan limits you want different. It is plain content and the only file needed for guide text changes. After an edit, also run `npm run test:ui` and rebuild the site; `npm run build` copies it to `site/dist/key-guides.js`.
2. When you approve a deploy, publish the built files from `site/dist/` (built from `site/worker.js`, `site/index.html`, `site/404.html`, `site/app.js`, `site/key-guides.js`, and `site/styles.css`). `site/worker.js` did not change.
3. On the deployed site, open the chat and press the lime key icon beside the message box. Check the picker groups, open a few guides, press “Open Settings and paste it” for a provider with and without a saved key, and check Freebuff’s guide and site-key row.
4. Paste one real key in Settings / Keys, press Test once (the only live call), save, and confirm the picker and guide show “Saved on this device” without showing the key. Then remove it and confirm the status returns to “Not saved on this device”.
5. For Freebuff, make sure `FREEBUFF_API_KEY` is set in Freebuff Sites → Secrets; visitors cannot add it in the browser.
6. Commit and push these changes only when you want them in git (currently uncommitted in the workspace).

## Hub owner account and `/admin` (December 22, 2026)

### What changed

- **Owner role:** `users.role` is `user` by default or `owner`. The first signup is never owner by default.
  `/api/me` and auth responses return `role`.
- **Private env grants:** `NERDVARK_OWNER_SETUP_CODE` (alias `NERDVARK_OWNER_SETUP_CODES`) holds
  comma-separated one-time setup codes (trimmed, 8+ characters). A matching code grants `owner` and is
  consumed once inside the signup transaction (`owner_setup_consumed` stores
  `sha256("nv-owner-setup-v1:" + code)`, never the plain code). A wrong or already used code silently
  creates a normal account. `NERDVARK_OWNER_IDS` (alias `NERDVARK_OWNER_ACCOUNT_IDS`) and
  `NERDVARK_OWNER_PASSKEYS` (alias `NERDVARK_OWNER_CREDENTIALS`) promote matching accounts/passkeys to
  `owner`. No real codes are in `.env.example` or docs.
- **Passkey-only owner login stays:** owners sign in with a passkey; recovery codes still work as the
  account recovery path.
- **Admin page:** `GET /admin` is served by the Hub only. Logged-out visitors get `302` to
  `/?next=%2Fadmin`; normal accounts get `403` HTML with no admin data; owners get `admin.html`
  (`admin.js`). Responses send `X-Robots-Tag: noindex, nofollow, noarchive` and
  `Cache-Control: no-store`; the page has a robots noindex meta tag. No public page links to `/admin`;
  `index.js` adds the **Owner admin** button only when `/api/me` says `role: "owner"`.
- **Owner API:** `GET /api/admin/overview`, `POST /api/admin/recheck/options` and `/verify`,
  `PATCH /api/admin/settings`, `DELETE /api/admin/users/:id`, `DELETE /api/admin/devices/:id`,
  `POST /api/admin/data/delete` (`login_events` or `revoked_devices`). All require the owner role.
- **Re-check:** removing a user/device, changing settings, or deleting data returns
  `403 recheck_required` unless the owner session has a fresh passkey check. The check is tied to the
  session hash and expires after `ADMIN_RECHECK_TTL_MS` (default 300000 ms = 5 minutes). Sign-out or
  session end clears it.
- **Settings:** `registrationOpen` (signup options/verify), `pairingOpen` (pair start/approve/token)
  and `maxDevicesPerUser` (1–20, default 10; enforced on approve/token). Stored in `hub_settings`.
- **Logs:** `admin_actions` stores time, admin username, action, target, device label and IP for every
  admin action. `login_events` stores sign-ins; first sign-in for an account on a browser/device key is
  marked `newDevice` (the browser keeps a random key in `localStorage` and sends a readable label; API
  clients fall back to the User-Agent). The admin page shows users, devices, settings, recent sign-ins
  with **New device** badges, data deletion, and the admin action log.
- **Rate limits:** login keeps its IP + per-username limits. Admin requests are limited per IP and per
  owner (`admin` 120/5 min), re-check prompts per owner (`admin_reauth` 10/5 min), and mutating owner
  actions per owner (`admin_action` 30/5 min).
- **Owner limits / cleanup:** owners cannot remove themselves or another owner account. Self account
  deletion also removes that account's `login_events`; used setup-code hashes and admin actions stay.
- **Docs:** `hub/server/README.md`, `hub/server/.env.example`, and this file.
- **Tests:** added `hub/server/test/admin.test.js`. Updated `hub/server/test/helpers.js` and
  `hub/server/public/index.html` / `index.js` / `common.js` / `hub/server/public/admin.html` / `admin.js` / `hub.css`.

### Checks run (December 22, 2026)

- Hub tests: `cd hub/server && npm test` — **53 passed, 0 failed** (9 new owner/admin tests).
- Site + Hub UI check: `npm run test:ui` — **4/4 passed** (`Settings / Keys: OK`, server keys checks).
- Connector tests: `cd connector && npm test` — **27 passed, 0 failed**.
- Live local browser check (Chromium + Playwright, seeded local Hub on `127.0.0.1:8791`):
  anonymous `/admin` -> `/?next=%2Fadmin`; normal account `/admin` 403 "Owner access only" with no
  Admin link on `/`; owner account sees **Owner admin** link, admin page lists (users, devices,
  sign-ins with 3 New device badges, admin action log), settings prefill, refresh logs another
  `Viewed admin page` with device label and IP; `PATCH /api/admin/settings` without re-check returns
  `403 recheck_required`. Screenshot reviewed at desktop width.
- Production-like build check without Docker: copied `hub/server/package.json`,
  `hub/server/package-lock.json`, `hub/server/src` and `hub/server/public` to a temp folder, ran
  `npm ci --omit=dev` (74 packages), started with `NODE_ENV=production`
  on port 8792: `/healthz` returned `{ok:true}`, `/admin` returned `302` with `noindex` and `no-store`,
  `/admin.js` returned `200 text/javascript`; backup CLI created a SQLite backup. Temp files removed.
- **Docker image build was not run:** `docker` is not installed in this VM. The `hub-image.yml`
  workflow runs `docker build ./hub/server` and the container `/healthz`/backup checks on push/PR.

### Not verified yet

- Docker image build and container run (no Docker here).
- Real physical passkey/security-key prompt and WebAuthn re-check in a real browser on Windows; the
  automated tests and local browser check used a software/virtual authenticator and seeded sessions.
- Real client IP through Caddy with `TRUST_PROXY=1` (tests used loopback/`request.ip`).
- No commit, push, deploy or Hub image publish was done.

### What Zach must do next

1. Set an owner secret in the Hub's private env (not in git): a long random
   `NERDVARK_OWNER_SETUP_CODE` (8+ characters), or `NERDVARK_OWNER_IDS` / `NERDVARK_OWNER_PASSKEYS`
   for an existing account/passkey. Keep `NERDVARK_OWNER_PASSKEYS` / `NERDVARK_OWNER_IDS` private.
2. Sign up once with the setup code in the **Owner setup code** field (or sign in with the listed
   account/passkey). Remove the used setup code from env after use if you do not need more owners.
3. Optional: set `ADMIN_RECHECK_TTL_MS` (default 300000 = 5 minutes) and rebuild/restart the Hub.
4. After deploy, open `/admin` as the owner and confirm the user/device/settings lists and the action
   log. Check that a normal account gets 403 and has no Owner admin button.

## Hub deploy kit and fresh-server steps (December 22, 2026)

### Status

The Hub is ready to deploy but is **not deployed yet**. No server address or Hub domain has been chosen,
no owner account exists yet, and no Hub deploy was run in this task. This section is the runbook for
when Zach provides the server and domain.

What is needed from Zach:

- The server address (IP address) and SSH access, or Zach runs the commands on the server.
- The real Hub domain (for example `hub.example.com`). Do not guess it; passkeys and cookies are tied
  to this exact origin.

### What the deploy kit does

- `hub/server/docker-compose.yml` pulls the pinned published image
  `ghcr.io/zacharyc999/nerdvark-hub:0.2.0` by default (`HUB_VERSION` can override it). It no longer
  builds locally by default. `hub/server/docker-compose.build.yml` keeps a local build option:
  `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.
- `hub/server/Caddyfile` gets a TLS certificate for `HUB_DOMAIN` automatically (Caddy serves HTTPS on 443 and
  redirects HTTP on 80), sends HSTS, and forwards the real client IP with
  `X-Forwarded-For: {remote_host}` plus `X-Forwarded-Proto` and `X-Forwarded-Host`. `TRUST_PROXY=1` makes
  `request.ip`, rate limits, and the admin action log use that address. The Hub port 8787 is only
  exposed on the Compose network; only ports 80 and 443 are published.
- `hub/server/.env.example` has every production variable with a comment and placeholders only. The main
  production settings are `HUB_DOMAIN`, `HUB_ORIGIN` (`https://` plus the domain, no trailing slash),
  `RP_ID` (the hostname only), `RP_NAME`, `HUB_VERSION`, `HOST`, `PORT`, `DB_PATH`, `TRUST_PROXY`,
  `ADMIN_RECHECK_TTL_MS`, and the owner variables `NERDVARK_OWNER_SETUP_CODE` (alias
  `NERDVARK_OWNER_SETUP_CODES`), `NERDVARK_OWNER_IDS` (alias `NERDVARK_OWNER_ACCOUNT_IDS`), and
  `NERDVARK_OWNER_PASSKEYS` (alias `NERDVARK_OWNER_CREDENTIALS`). Optional server AI keys (`GEMINI_API_KEY`,
  `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `EXA_API_KEY`,
  `TAVILY_API_KEY`, `SERPER_API_KEY`, `FREEBUFF_API_KEY`), model overrides (`GEMINI_MODEL`, `GROQ_MODEL`,
  `OPENROUTER_MODEL`, `ANTHROPIC_MODEL`, `OPENAI_MODEL`, `FREEBUFF_MODEL`), timeouts, and backup
  settings (`BACKUP_KEEP`, `BACKUP_DIR`) are documented there and can stay empty.
- `hub/server/deploy.sh` is a POSIX `sh` script for a fresh Ubuntu server with Docker installed. It checks
  Docker, Docker Compose, curl, and `.env`; copies `.env.example` to `.env` on the first run; sets the
  domain, origin, and relying party ID; generates a random 48-character hex
  `NERDVARK_OWNER_SETUP_CODE` into `.env` when it is empty; sets `.env` to mode `600`; pulls the pinned
  image; starts the stack; and waits for `https://<domain>/healthz`. It never prints secret values.
- Backups use `docker compose exec hub npm run backup` (`VACUUM INTO`) and keep the newest `BACKUP_KEEP`
  (default 7) files in `/app/data/backups` inside the `hub-data` volume.

### Fresh Ubuntu server steps

Replace `hub.example.com` with the real Hub domain in every command.

1. **DNS and firewall:** add a DNS A record (and AAAA if the server has IPv6) for `hub.example.com`
   pointing at the server IP. Wait until `getent hosts hub.example.com` returns that IP. Open inbound
   TCP ports **80** and **443** in the cloud firewall. If `ufw` is enabled on the server, run:
   `sudo ufw allow 80/tcp` and `sudo ufw allow 443/tcp`. Do not open the Hub port 8787.
2. **Start the stack:** from the repository on the server:

   ```sh
   cd /path/to/nerdvark-website/hub/server
   chmod +x deploy.sh
   sudo ./deploy.sh hub.example.com
   ```

   On the first run this creates `.env`, sets `HUB_DOMAIN`, `HUB_ORIGIN`, and `RP_ID`, and writes a
   random owner setup code. On later runs with an existing `.env`, `sudo ./deploy.sh` uses the saved
   values. If the placeholder domain is still in `.env`, the script stops with an error.
3. **Check health:**

   ```sh
   curl -fsS https://hub.example.com/healthz
   ```

   Expect HTTP 200 with JSON containing `"ok":true`; `serverKeys` lists names only. If this fails,
   check DNS, ports 80/443, and `sudo docker compose ps` / `sudo docker compose logs --tail=50 caddy hub`.
   Caddy needs DNS to resolve before it can get the certificate; after fixing DNS, run
   `sudo docker compose restart caddy`.
4. **Create the owner account:** read the generated setup code on the server (never paste it into chat
   or logs):

   ```sh
   sudo grep '^NERDVARK_OWNER_SETUP_CODE=' .env
   ```

   Open `https://hub.example.com`, choose **Create account**, enter a username, paste the code in the
   **Owner setup code** field, and press **Create account with a passkey**. Complete the browser passkey
   prompt and save the 10 recovery codes shown once.
5. **Confirm the owner sees `/admin`:** the account page shows the **Owner admin** button. Open
   `https://hub.example.com/admin` and check the user list, device list, settings, sign-ins, and admin
   action log. The action log should show the client IP from your connection (from Caddy's
   `X-Forwarded-For`), not the Hub container address.
6. **Confirm a normal account gets 403:** use a separate browser or private window, create a second
   account with a passkey and **without** an owner setup code, and sign in. Confirm there is no
   **Owner admin** button, and opening `https://hub.example.com/admin` returns HTTP 403 with
   **Owner access only** and no admin data.
7. **Remove the setup code and restart:** after the owner account exists, clear the code from `.env`
   and recreate the Hub container so it no longer has a setup code:

   ```sh
   sudo sed -i 's/^NERDVARK_OWNER_SETUP_CODE=.*/NERDVARK_OWNER_SETUP_CODE=/' .env
   sudo docker compose up -d --force-recreate hub
   curl -fsS https://hub.example.com/healthz
   ```

   The owner role stays in SQLite; clearing the env value only stops new signups from using a setup
   code. Do not rerun `deploy.sh` after clearing unless you want it to generate a new setup code; if you
   do rerun it, clear the new code again after use.
8. **Test a backup with the backup command:**

   ```sh
   sudo docker compose exec hub npm run backup
   sudo docker compose exec hub ls -lh /app/data/backups
   ```

   Expect `Backup saved: /app/data/backups/hub-<UTC timestamp>.sqlite (<bytes> bytes)` and a readable
   `.sqlite` file in the list. Optional integrity check of the newest backup:

   ```sh
   sudo docker compose exec hub node -e "const fs=require('node:fs'),{DatabaseSync}=require('node:sqlite');const d='/app/data/backups',f=fs.readdirSync(d).filter(n=>n.endsWith('.sqlite')).sort().pop(),db=new DatabaseSync(d+'/'+f);console.log(f,db.prepare('PRAGMA integrity_check').get());db.close();"
   ```

   The result should include `integrity_check: 'ok'`. Backups stay inside the `hub-data` Docker volume;
   copy them off the server if you need an off-site backup.

### Hub address for the site and Connector

- **Public site:** there is no site config for a Hub URL, and the public site does not link to the Hub.
  Visitors open the Hub at `https://<real-hub-domain>` directly. If Zach later wants a public link on
  the site, that is a separate site content change and deploy after the domain is known.
- **Connector:** the Hub address is entered in the Connector status window **Hub address** field and
  saved in its local config on that computer. For the CLI, pass `--hub https://<real-hub-domain>` (or
  pair again). The Hub's `HUB_ORIGIN` must match this HTTPS origin, because passkey checks and pairing
  links (`https://<real-hub-domain>/connect?code=...`) come from it. Connector docs now include this
  line in `connector/README.md`. No other Connector or site setting is missing for a real HTTPS domain;
  use the exact `https://` origin with no trailing slash.

### Checks run without Docker (December 22, 2026)

- `sh -n hub/server/deploy.sh` and `dash -n hub/server/deploy.sh`: passed.
- Fake Docker/curl test of `hub/server/deploy.sh`: first run created `.env` (mode 600), replaced the domain,
  origin, and RP ID placeholders, generated a 48-character hex owner setup code, kept the value out of
  stdout/stderr, called `docker compose pull`, `docker compose up -d --remove-orphans`, and requested
  `https://<domain>/healthz`; a second run without arguments kept the same owner code; a fresh run
  without a domain and a run with the placeholder domain both failed safely without starting containers.
- `.env.example` loaded through `loadConfig`: `host`, `port`, `origin`, `rpId`, `rpName`, `dbPath`,
  `trustProxy`, and `adminRecheckTtlMs` parsed as expected. Env names were cross-checked against
  `hub/server/src/config.js`, `hub/server/src/ai-keys.js`, `hub/server/src/backup-cli.js`, and `hub/server/src/server.js`; all
  primary production names and owner variables are present (optional aliases are in comments).
- `cd hub/server && npm test`: **53 passed, 0 failed**.
- Backup CLI on a temporary database + `PRAGMA integrity_check`: backup saved and returned
  `integrity_check: 'ok'`.
- **Not tested:** real Docker image pull/start, `docker compose config` (Docker and Docker Compose are
  not installed in this VM, and no YAML parser tool was available), Caddy certificate issuance, real
  client IP through Caddy, and a real browser passkey prompt/signup. These must be checked on the real
  server after the domain is known.

## Nerdvark Hub desktop app for Windows (December 22, 2026)

### What was added

`hub/desktop/` is an Electron tray app for Windows that runs the existing Hub unchanged on this PC
and connects it to the internet through a named Cloudflare Tunnel. It needs no Docker, no separate
Node install, no admin password, and no router port forward.

- **Hub listener:** `HOST=127.0.0.1`, `PORT=8787`; LAN addresses must refuse connections. `TRUST_PROXY=1`,
  `BACKUP_KEEP=7`, `PUBLIC_DIR=<resources>\hub\public`, and the Hub SQLite database, backups, logs,
  settings, and encrypted secrets live under `%APPDATA%\Nerdvark Hub\`.
- **Bundled runtime:** Node.js `v24.24.0` win-x64 (`node.exe`, SHA-256
  `97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc`) and cloudflared `2026.12.2`
  windows-amd64 (`cloudflared.exe`, SHA-256
  `6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264`). The workflow downloads and
  SHA-256 checks both before packaging.
- **Address is a setting:** the documented example is `hub.nerdvark.com` / `https://hub.nerdvark.com`
  in the runbook and settings hints. It is not hardcoded; any valid HTTPS domain works.
- **Tunnel token:** named tunnel token stored encrypted with Electron `safeStorage` (Windows DPAPI)
  in `%APPDATA%\Nerdvark Hub\secrets.json`; passed to `cloudflared` only as the `TUNNEL_TOKEN`
  environment variable, with `cloudflared tunnel run`.
- **One-time owner setup code:** a random 48-character hex code is stored encrypted, shown in the
  status window while no owner exists, and given to the Hub as `NERDVARK_OWNER_SETUP_CODE` only while
  pending. The bundled Node checks the Hub SQLite database read-only every 5 seconds; when a
  `role='owner'` user or an `owner_setup_consumed` row appears, the app clears the code, rewrites
  `secrets.json`, and restarts the Hub without the code.
- **Status and tray:** status window with Hub/Tunnel badges, address, Open/Copy, owner setup code
  Copy button, address/token form, **Backup now**, Start with Windows, folder paths, and limits. Tray
  menu: status line, **Open Nerdvark Hub**, **Open Hub**, **Copy address**, **Backup now**, **Start
  with Windows** checkbox, **Quit**. Closing the window hides to tray; **Quit** stops children.
- **Backups:** **Backup now** runs the existing `hub/server/src/backup-cli.js` with the bundled Node and
  keeps the newest 7 files in `%APPDATA%\Nerdvark Hub\backups`.
- **Version display:** the status window top bar shows `Version 0.1.3`; the tray tooltip and first
  tray menu line show `Nerdvark Hub 0.1.3: Online` (or the current status).
- **Installer:** per-user NSIS at `%LOCALAPPDATA%\Programs\Nerdvark Hub\`, desktop and Start Menu
  shortcuts, unsigned (`CSC_IDENTITY_AUTO_DISCOVERY=false`), uninstall keeps `%APPDATA%\Nerdvark Hub`.
  Installing a newer version stops the running app (clean `--quit-existing` quit for 0.1.2 and
  newer, forced stop when needed), uninstalls the old version, removes the old files and installs
  the new version in the same folder. `%APPDATA%\Nerdvark Hub` is kept. There is no in-app update
  check because the release repository is private and the app carries no GitHub token.
- **Full runbook:** `hub/desktop/README.md` has the complete steps, troubleshooting, architecture,
  and test details.

### Private release download

The installer is an owner-only download. The public repository does **not** upload it as an
artifact. Until the private repository and secret exist, the Windows workflow builds and tests the
installer and then fails with a clear message naming the missing secret.

1. Create a **private** GitHub repository `Zacharyc999/nerdvark-hub-desktop-releases`. Empty is fine:
   the publish step adds an initial `README.md` commit automatically when the repository is empty,
   because GitHub cannot create a release in an empty repository.
2. Create a GitHub **fine-grained personal access token** for `Zacharyc999` with repository access
   **Only select repositories** → `Zacharyc999/nerdvark-hub-desktop-releases`, permission
   **Contents: Read and write** (`Metadata: Read-only` is automatic). Set an expiration you will renew.
3. In `Zacharyc999/nerdvark-website` → **Settings** → **Secrets and variables** → **Actions** → **New
   repository secret**, add `HUB_DESKTOP_RELEASE_TOKEN` with that token. Do not save it in a file or
   paste it into chat.
4. Run `.github/workflows/hub-desktop-windows.yml` (push under `hub/desktop/`, or **Actions** → **Hub
   Desktop (Windows)** → **Run workflow**). After all checks, the last step publishes
   `Nerdvark-Hub-Setup-0.1.3.exe` to release tag `hub-desktop-v0.1.3` in the private repository using
   `gh` with that token.
5. Download the installer from the private repository's **Releases** page while signed in as Zach.
   For anyone else, add them as a collaborator on the private release repository or send the file
   directly.

Workflow failure messages: missing secret → `Missing HUB_DESKTOP_RELEASE_TOKEN secret`; missing or
inaccessible private repository or insufficient token → `Private release repository not reachable`
(naming the repository); empty repository whose README commit cannot be created → `Could not
initialize empty release repository`; release creation or upload error → `Could not publish release`
or `Could not upload installer`. If the repository is empty, the publish step first adds an initial
`README.md` commit through the GitHub Contents API. The publish step does not run on pull requests.

### Cloudflare and Porkbun: move DNS and create the named tunnel

1. **Note existing records at Porkbun:** porkbun.com → **Domain Management** → `nerdvark.com` →
   **DNS Records**. Record the website `A`/`AAAA`/`CNAME` values (`@`, `www`) and any email or
   verification `MX`/`TXT` records. Keep the domain registered at Porkbun; only DNS moves.
2. **Add the zone to Cloudflare:** dash.cloudflare.com → **Add a domain** → `nerdvark.com` → **Free**
   plan. Check the scanned DNS records against step 1 and add anything important that is missing.
3. **Set nameservers at Porkbun:** Cloudflare shows two nameservers for the zone (use the exact pair
   shown, for example `elsa.ns.cloudflare.com` and `rob.ns.cloudflare.com`). In Porkbun → **Domain
   Management** → `nerdvark.com` → **Authoritative Nameservers**, replace the Porkbun nameservers
   with the two Cloudflare nameservers and save. Do not use URL forwarding.
4. **Wait for Active:** Cloudflare zone status must become **Active** (minutes, sometimes up to 24
   hours). Check with `Resolve-DnsName nerdvark.com -Type NS` in PowerShell; expect the Cloudflare
   pair. Confirm `https://nerdvark.com` still loads and fix any missing DNS records in Cloudflare.
5. **Create the tunnel:** Cloudflare → **Zero Trust** (or **Cloudflare One**) → **Networks** →
   **Tunnels** → **Create a tunnel** → **Cloudflare** connector → name `nerdvark-hub` → save. Free
   plan is enough. Choose Windows only to see the command format; **copy only the token value** (the
   long base64-like string after `cloudflared.exe service install` or in the token field). Do not run
   the install command and do not install a `cloudflared` Windows service; the desktop app starts the
   bundled `cloudflared.exe tunnel run` itself.
6. **Add the public hostname:** **Public Hostnames** → **Add a public hostname**: subdomain `hub`,
   domain `nerdvark.com`, path empty, service type `HTTP`, URL `127.0.0.1:8787`, save. Cloudflare
   creates a proxied `CNAME` `hub` → `<tunnel-id>.cfargotunnel.com`. Confirm it in the zone's **DNS**
   → **Records** is **Proxied** (orange cloud). If missing, add that `CNAME` manually using the tunnel
   ID from the tunnel overview page. Do not add `A`/`AAAA` for `hub`. Leave Access, Under Attack
   Mode, bot/WAF challenges, and rate-limiting rules off for `hub.nerdvark.com`; the Hub has its own
   passkeys and rate limits.

### Install, connect, and create the owner account

1. Run `Nerdvark-Hub-Setup-0.1.3.exe` from the private release. It is unsigned: SmartScreen may show
   **Windows protected your PC** → **More info** → **Run anyway** (only for the private-release file).
   The per-user install needs no admin password and creates desktop and Start Menu shortcuts. Launch
   **Nerdvark Hub**.
2. In the status window, paste the tunnel token and enter the Hub address `https://hub.nerdvark.com`
   (or `hub.nerdvark.com`). Click **Save settings**. Wait up to about 20 seconds for Hub **Healthy**
   and Tunnel **Online** and the tray line `Nerdvark Hub 0.1.3: Online`. The status window top bar
   shows `Version 0.1.3`. If the signup page says **Cross-origin requests are not allowed.**, the
   saved Hub address does not match the address in the browser: set **Hub address** to
   `https://hub.nerdvark.com` (not `www.nerdvark.com` or `nerdvark.com`), click **Save settings**,
   then **Change address and restart**, reload the page and try again. Owner-only access is not the
   cause; the signup page is public.
3. While no owner exists, the **Owner setup code** panel shows a 48-character hex code. Click **Copy
   setup code**. Open `https://hub.nerdvark.com`, choose **Create account**, enter a username, paste
   the code in the **Owner setup code** field, and press **Create account with a passkey**. Complete
   the passkey prompt and save the 10 recovery codes shown once.
4. Within about 5 seconds the app detects the owner in Hub SQLite, clears the code from memory and
   `secrets.json`, restarts the Hub without the setup-code variable, and hides the Owner setup code
   panel. Hub goes briefly through Checking/Restarting back to Healthy. No new code is generated while
   an owner exists.
5. Confirm the owner account shows **Owner admin** and `https://hub.nerdvark.com/admin` loads users,
   devices, settings, sign-ins, and the action log. In a private window create a normal account
   without an owner setup code, and confirm `/admin` returns HTTP 403 **Owner access only** with no
   admin data. Existing `/admin`, rate limits, and admin passkey recheck are unchanged.
6. Leave **Start with Windows** checked (default) if the Hub should start hidden in the tray at
   sign-in. Closing the window keeps the app in the tray; tray **Quit** stops the Hub and tunnel.

### Updating the desktop app

1. In the private repository `Zacharyc999/nerdvark-hub-desktop-releases`, open **Releases** and
   download `Nerdvark-Hub-Setup-<version>.exe` (current: `Nerdvark-Hub-Setup-0.1.3.exe`, tag
   `hub-desktop-v0.1.3`). The app has no in-app update check because the repository is private.
2. Run the installer. It does not matter whether Nerdvark Hub is open, in the tray, or closed. For
   SmartScreen choose **More info** → **Run anyway** (private-release file only).
3. Setup stops the running app: 0.1.2 and newer close cleanly via `Nerdvark Hub.exe --quit-existing`
   (up to 8 seconds); older versions and leftover bundled processes are force-stopped. If a process
   still cannot be stopped, setup stops with a message before changing any file.
4. Setup uninstalls the old version silently, clears the old install folder, and installs the new
   version in the same folder. Leave **Run Nerdvark Hub** checked on the last page and click
   **Finish**.
5. Check `Version 0.1.3` in the status window top bar and `Nerdvark Hub 0.1.3: Online` in the tray,
   with Hub **Healthy**, Tunnel **Online**, and the same owner account and data.

### Checks after setup

- App shows Hub **Healthy** and Tunnel **Online**; tray shows `Nerdvark Hub 0.1.3: Online`; the
  status window top bar shows `Version 0.1.3`.
- `https://hub.nerdvark.com/healthz` returns JSON with `"ok":true`; `serverKeys` lists names only.
- On the PC, `http://127.0.0.1:8787/healthz` returns `"ok":true`. From another device on the same
  LAN, `http://<PC-LAN-IP>:8787/healthz` must fail (loopback only, no LAN exposure).
- Click **Backup now**; expect a `Backup saved: ...` message, a new `hub-*.sqlite` in
  `%APPDATA%\Nerdvark Hub\backups`, and no more than the newest 7 backups. Backups are manual.
- In `%APPDATA%\Nerdvark Hub\`: `settings.json` has no token or owner code; `secrets.json` has only
  ciphertext; `data\hub.sqlite` exists; `logs\hub.log` and `logs\tunnel.log` exist and are capped at
  1 MB (rotated to `.old`). Logs redact the token and owner code.
- Close the window: Hub stays reachable in the tray. Tray **Quit**: public URL stops. Start again:
  returns Online. Sleep/shutdown: Hub is offline until the PC wakes.
- Connector: enter `https://hub.nerdvark.com` as the Hub address in the Connector status window. No
  site, Hub server, or Connector changes were made.

### If the tunnel is offline

1. Check the PC is on, awake, signed in, and the app is running in the tray. Wait 20 seconds after
   starting or waking.
2. Check the status window: Hub **Healthy** + Tunnel **Not set** → paste the token and save. Hub
   **Healthy** + Tunnel **Offline** → if the Tunnel error says the address did not return a Hub
   health reply, the saved Hub address is not the Hub (for example the main website): set **Hub
   address** to `https://hub.nerdvark.com` and save. Otherwise work through the steps below. Hub not
   healthy → on the PC open `http://127.0.0.1:8787/healthz` and read
   `%APPDATA%\Nerdvark Hub\logs\hub.log` (look for `Hub failed to start`, port 8787 already in use,
   or missing `resources\hub` files). Close whatever holds port 8787 or reinstall the app. If a
   page says **Cross-origin requests are not allowed.**, the saved Hub address does not match the
   address in the browser bar; set **Hub address** to the address you open the Hub at and save.
3. Re-paste the full tunnel token and save (leaving the box blank keeps the saved token). Read
   `%APPDATA%\Nerdvark Hub\logs\tunnel.log` for `Unauthorized`, `Tunnel not found`, `invalid token`,
   or `failed to unmarshal`. Do not share the raw log or token publicly without reviewing it.
4. In Cloudflare → **Zero Trust/Cloudflare One** → **Networks** → **Tunnels** → `nerdvark-hub`,
   confirm a connector from the PC is healthy while the app runs, and **Public Hostnames** has
   `hub.nerdvark.com` → `HTTP` → `127.0.0.1:8787`. If the tunnel was deleted/recreated, paste the new
   token into the app.
5. Confirm zone status **Active**, and in **DNS** → **Records** that `hub` is a **Proxied** `CNAME` to
   `<tunnel-id>.cfargotunnel.com`. `Resolve-DnsName hub.nerdvark.com` should return Cloudflare
   addresses. No home IP and no `A`/`AAAA` record for `hub`.
6. Error meanings at `https://hub.nerdvark.com/healthz`: Cloudflare **1033**/tunnel not found → no
   connector online or wrong tunnel/hostname; **502** → tunnel reaches Cloudflare but local Hub is not
   answering on `127.0.0.1:8787`; **404/hostname not configured** → missing Public Hostname;
   **Access login/challenge/1030/403** → remove Cloudflare Access, Under Attack Mode, WAF/bot
   challenges for `hub`.
7. Check the PC has internet and outbound access for `cloudflared.exe` (UDP/TCP 7844 and HTTPS to
   Cloudflare); try another network or disable VPN/proxy temporarily; check the PC clock and Cloudflare
   status. Do not run a second cloudflared Windows service with the same tunnel; if an old service
   exists, elevated PowerShell `cloudflared service uninstall`, reboot, and let the app start its own.
8. Tray **Quit**, then start **Nerdvark Hub** again. Data and settings stay. After a Windows profile
   reset, DPAPI secrets cannot be decrypted: re-enter the tunnel token (and if no owner exists, a new
   setup code is generated). Never post the token, owner setup code, database, or raw backups.

### Workflow and checks

`.github/workflows/hub-desktop-windows.yml` runs on `windows-latest` for pushes/PRs touching
`hub/desktop/**`, `hub/server/**`, or the workflow, and on manual dispatch. It runs: desktop Node tests and
syntax checks; Site Updates Hub tests (`node --test hub/server/test/site-updates.test.js`) and syntax checks
for the new Hub site modules; staging `hub/server/{src,public,package.json,node_modules}` into
`hub/desktop/runtime/hub`; downloading and SHA-256/version checking Node
24.24.0 and cloudflared 2026.12.2; starting the staged Hub with bundled `node.exe` on 127.0.0.1:8787
and checking `/healthz`; LAN-unreachable checks on every non-loopback IPv4 address; unpackaged
Electron smoke; NSIS build; silent install plus resource, shortcut and uninstall-entry version
checks; an update-while-running check (tray app plus a locked bundled `node.exe` and a stale file are
cleared, the app stays in the same folder, data is kept); installed-app `--smoke-test --smoke-report`
(including the version in the status window, tray tooltip and snapshot, the address-change flow, and
GitHub token save/clear through the preload bridge); silent uninstall while the app is running, with
shortcut and uninstall-entry removal and kept `%APPDATA%\Nerdvark Hub`; then the non-PR
private-release publish step. It never uses `actions/upload-artifact`. The full existing Hub suite
(60 tests including the new Site Updates tests) was run in the Linux VM, not in this Windows job.

Local VM results (December 22, 2026): desktop tests pass (33 tests: settings including GitHub token
validation, secure store including GitHub token encryption, owner code, environment including token
isolation, health, supervisor, real Hub backup CLI with 7 kept, real Hub child on loopback with LAN
refusal); Hub tests pass (60 including 7 Site Updates tests); site build tests pass (3); Worker tests
pass (5); `npm run build` produces the 15 expected files with `site/worker.js` copied to
`site/dist/_worker.js`;
YAML parsing passes for both workflows; `node --check` syntax checks pass; pinned Node and
cloudflared SHA-256 values match the official Node `SHASUMS256.txt` and GitHub API asset digest.

Windows GitHub Actions run `51137145063` (December 22, 2026, commit `3a5ce35`) passed the earlier
desktop checks: desktop Node tests and syntax checks; bundled Node and cloudflared staging, SHA-256
and version checks; loopback `/healthz` on `127.0.0.1:8787` and LAN-unreachable on both non-loopback
IPv4 addresses; unpackaged Electron smoke; NSIS installer build (156.1 MB); silent install with
resource and shortcut checks; installed-app smoke; upgrade over the installed app; silent uninstall
with `%APPDATA%\Nerdvark Hub` kept. The publish step then failed as designed because
`HUB_DESKTOP_RELEASE_TOKEN` is not set, naming the missing secret; no installer artifact or release
was published to the public repository. The existing full Hub suite is not run on Windows because
two pre-existing `admin.test.js` checks fail there; they pass in the Linux VM.

Windows GitHub Actions run `51149775753` (December 22, 2026, branch commit `369a40b`, manual
dispatch) passed the new checks: desktop Node tests (33), syntax checks, Site Updates Hub tests and
syntax checks (7/7), bundled Node and cloudflared checks, loopback and LAN checks, unpackaged
Electron smoke (including GitHub token save/clear, snapshot and window isolation and Hub restart),
NSIS installer build, silent install with resource and shortcut checks, installed-app smoke,
upgrade, and silent uninstall. The publish step then failed as designed because
`HUB_DESKTOP_RELEASE_TOKEN` is not set, naming the missing secret; no installer was published. No
Cloudflare Pages deploy ran in this run.

**Still untested:** real `cloudflared.exe` connection with a live tunnel token, Cloudflare DNS and
Public Hostname, public HTTPS `/healthz`, real browser passkey signup and `/admin` views, Start with
Windows login-item registration, the actual private-release publish once the private repository and
secret exist, and the Site Updates feature against real GitHub and Cloudflare Pages. Those need
Zach's PC and the real Cloudflare/GitHub setup.

## Nerdvark Site Updates and Cloudflare Pages (December 22, 2026)

### What was built

- **Site build:** `site/scripts/build-site.mjs` and `npm run build`. The build cleans `site/dist/`,
  copies the allowlisted site files under `site/` and safe `site/assets/**` files, copies
  `site/worker.js` unchanged to `site/dist/_worker.js`, rejects symlinks, and never copies hidden
  files or repo files. `site/dist/` is now in `.gitignore` and removed from git tracking. Site pages
  and `site/worker.js` logic were not changed.
- **Pages workflow:** `.github/workflows/site-pages.yml` runs on pushes to `main` and manual
  `workflow_dispatch`. It installs the root package (including the `wrangler` devDependency), runs
  `npm run test:worker`, `npm run test:site`, and `npm run build`, checks the Cloudflare secrets, then
  Direct Uploads `site/dist/` with `wrangler pages deploy site/dist --project-name=nerdvark-site --branch=main`.
  Missing `CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` fails with a plain error naming the secret.
- **Pages config:** `wrangler.jsonc` is now `{ "name": "nerdvark-site", "compatibility_date":
  "2026-12-21", "pages_build_output_dir": "./site/dist" }`. `freebuff-site.json` (module path
  `site/worker.js`, assets directory `site/dist`) and `.assetsignore` remain at the root; the live
  Freebuff site is untouched.
- **Hub Site Updates:** owner-only section at `/admin#site-updates` with a file/zip picker, preview
  table, commit message, **Update site**, build status, update log, and **Roll back last update**.
  Hub API routes are under `/api/admin/site-updates/*`; all use the existing owner gate
  (`requireOwner`), and upload/commit/rollback also use the fresh passkey re-check
  (`requireRecheck`). Normal accounts get `owner_only`; a missing re-check gets `recheck_required`.
- **Token handling:** the desktop app stores the GitHub fine-grained token in `secrets.json` with
  Electron `safeStorage` (DPAPI), shows only a saved flag, passes it only to the Hub child process as
  `SITE_GITHUB_TOKEN`, strips inherited values from other children (including cloudflared), redacts it
  from logs, and never sends it to a renderer. The Hub takes it only from its environment and never
  returns or logs it.
- **GitHub safety:** preview reads the current branch head, commit, and recursive tree; compares Git
  blob SHAs; shows New/Changed/Unchanged. Commit re-checks that the branch head matches the preview
  (branch moved → no commit), creates blobs and a tree with only changed files, creates one commit
  whose parent is the preview head, and updates the ref with `force: false`. Rollback only works when
  the last unrolled update is still the branch head, creates a new commit whose tree is the update's
  parent tree with the current head as parent, and updates the ref with `force: false`. It never
  force-pushes. Preview paths stay site-relative in the UI (for example `index.html` and
  `assets/...`), while every GitHub tree path is written under `site/` in the repository. Every
  commit and rollback is recorded in the new `site_updates` SQLite table and in `admin_actions`;
  failures are logged with codes only.
- **Build status and errors:** build status reads the `site-pages.yml` workflow runs for the commit
  SHA through GitHub Actions and maps queued/in-progress/success/failure/cancelled to plain messages
  and a workflow link. Missing token (`site_token_missing`), GitHub unreachable
  (`github_unavailable`), bad or insufficient token (`github_auth_failed` / `github_forbidden`), rate
  limiting, branch moves, and Pages/Cloudflare workflow failures all show plain messages and preserve
  any committed work.
- **Limits and file rules:** upload 25 MB, unpacked total 25 MB, 200 files, 10 MB per file. The UI
  uses paths relative to the `site/` folder. Allowed site files under `site/`: `404.html`, `app.js`,
  `favicon.svg`, `guided-flows.js`, `index.html`, `key-guides.js`, `quick-answers.js`, `robots.txt`,
  `sitemap.xml`, `styles.css`, `worker.js`, plus safe files under `site/assets/`. Blocked: `..`, `.`
  segments, absolute paths, backslashes, drive letters, hidden files/folders, symlinks, `.github/**`,
  `hub/**`, `connector/**`, `package*.json`, `wrangler*`, `freebuff-site.json`, `.assetsignore`,
  `DEPLOYMENT.md`, and anything else outside the allowlist. Zips: stored/deflated entries, one common
  wrapping folder stripped, UTF-8 names, CRC check, encrypted / password-protected zips rejected,
  malformed/truncated/ZIP64/multi-part zips rejected, unsupported compression rejected, duplicate
  paths rejected.
- **Desktop UI:** status window has **Site Updates** and **Open in browser** buttons plus a **GitHub
  token for site updates** panel with **Save token** and **Remove token**. Tray has **Site Updates**
  and **Open Site Updates in browser**. The app window opens
  `https://hub.nerdvark.com/admin#site-updates`; external links open in the default browser. Saving or
  removing the token restarts only the Hub. The Windows workflow runs the Site Updates Hub tests and
  the Electron smoke test saves and clears a fake GitHub token to check DPAPI storage, redaction,
  snapshot isolation, and Hub restart.

### One-time steps for Zach (in order)

These match `hub/desktop/README.md` Parts A–I:

1. **GitHub private release:** create private repository `Zacharyc999/nerdvark-hub-desktop-releases`;
   create a fine-grained token for that repository with **Contents: Read and write** (Metadata
   read-only automatic); add it as the `HUB_DESKTOP_RELEASE_TOKEN` Actions secret in
   `Zacharyc999/nerdvark-website`; run **Actions** → **Hub Desktop (Windows)** → **Run workflow**;
   download `Nerdvark-Hub-Setup-0.1.3.exe` from the private repo's **Releases**.
2. **Cloudflare zone:** add `nerdvark.com` to Cloudflare (Free plan); compare and add any missing
   website/email/verification DNS records at Porkbun; at Porkbun replace nameservers with the exact
   Cloudflare pair; wait for **Active**; confirm `https://nerdvark.com` still loads.
3. **Cloudflare Tunnel:** Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflare connector →
   name `nerdvark-hub`; copy only the token; add Public Hostname `hub.nerdvark.com` → HTTP →
   `127.0.0.1:8787`; leave Access/bot challenges off for `hub`.
4. **Install desktop and create owner:** run the installer, enter `https://hub.nerdvark.com` and the
   tunnel token, Save settings; copy the pending Owner setup code; create the owner account at
   `https://hub.nerdvark.com` with that code and a passkey; save the 10 recovery codes. Confirm
   `/admin` shows users, devices, settings, sign-ins, action log, and Site updates.
5. **Cloudflare Pages project:** Workers & Pages → Create → Pages → Upload assets (Direct Upload) →
   project name `nerdvark-site`, production branch `main`; create it (upload any placeholder if asked,
   or run `npx wrangler pages project create nerdvark-site --production-branch=main` from the repo).
6. **Cloudflare API token and ID:** My Profile → API Tokens → Create Token → Create Custom Token;
   permission **Account → Cloudflare Pages → Edit**; copy the token and the account ID.
7. **GitHub Actions secrets:** in `Zacharyc999/nerdvark-website` → Settings → Secrets and variables →
   Actions, add `CLOUDFLARE_API_TOKEN` (token from step 6) and `CLOUDFLARE_ACCOUNT_ID` (account ID
   from step 6). Do not add AI keys to the `nerdvark-site` Pages project. The Worker ignores server
   keys and uses only the key each visitor saves in the site's Settings / Keys panel.
8. **First Pages deploy:** Actions → **Site (Cloudflare Pages)** → Run workflow → `main`. Wait for
   green, then check `https://nerdvark-site.pages.dev/` and `/api/health`. The workflow runs Worker
   tests and site build tests before deploying.
9. **Site cutover:** `nerdvark-site` → Custom domains → Set up a custom domain → `nerdvark.com` (and
   `www.nerdvark.com` if used). Replace the old website records for `@`/`www` with the Pages records
   Cloudflare shows; keep email/verification and the `hub` tunnel record. Wait for **Active** and
   check `https://nerdvark.com/` and `/api/health`. **Until this step, `nerdvark.com` keeps running
   on the old Freebuff hosting until step 9 is done.** Keep `freebuff-site.json` and `.assetsignore` in place.
10. **GitHub fine-grained token for Hub:** GitHub → Settings → Developer settings → Personal access
    tokens → Fine-grained tokens → Generate new token. Resource owner `Zacharyc999`; only select
    `Zacharyc999/nerdvark-website`; permissions **Contents: Read and write**, **Actions: Read-only**,
    **Metadata: Read-only**; no Workflows or Pages permission. Copy it once.
11. **Save GitHub token in desktop:** status window → **GitHub token for site updates** → paste the
    token → **Save token**. The Hub restarts and the window shows only the saved placeholder.
12. **First Site Update and rollback test:** status window or tray → **Site Updates** → sign in as
    owner → **Confirm with passkey** if locked → choose an allowed file or plain zip → review preview
    → **Update site** → confirm → wait for **Deployed** → check `https://nerdvark.com/`. Then, while
    the update is still latest on `main`, click **Roll back last update** → confirm → wait for
    **Deployed** → confirm the previous files are back. Rollback creates a new commit and never
    force-pushes.

### Tests run in this VM (December 22, 2026)

- `cd hub/server && npm test`: **60 passed, 0 failed** (53 earlier tests + 7 Site Updates tests: owner gate,
  fresh passkey re-check, allowlist/blocked paths, single-file limits, zip handling including
  stored/deflated/wrapped/encrypted/symlink/CRC/limit cases, GitHub mock preview/commit/build status/
  branch-move/missing-token/auth errors, rollback latest-only and no force push, log and token
  redaction).
- `cd hub/desktop && npm test`: **33 passed, 0 failed** (existing tests plus GitHub token validation,
  DPAPI storage encryption, inherited environment stripping, site token forwarding only to Hub, and
  cloudflared isolation).
- `npm run test:site`: **3 passed, 0 failed** (build contents/allowlist, stale dist cleanup, Pages
  config/workflow assertions).
- `npm run test:worker`: **5 passed, 0 failed**.
- `npm run build`: **15 files** in `site/dist/` (`site/worker.js` copied to `_worker.js`, no hidden or
  blocked files); `site/dist/` untracked and ignored.
- YAML parse: `.github/workflows/site-pages.yml` and `.github/workflows/hub-desktop-windows.yml` parse
  with `js-yaml` and have jobs.
- Syntax checks: `node --check` passed for new Hub modules and all desktop JS/CJS files.

### Not tested here

- Real Cloudflare Pages project creation, Direct Upload, custom domain/DNS cutover, Cloudflare API
  token permissions, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and live Pages project secrets.
- Real GitHub fine-grained token, real commit/ref update, real Actions run status, branch-move race
  against live GitHub, and rollback against live GitHub.
- Real GitHub fine-grained token save/DPAPI decryption on Windows and real commit/rollback in the
  repository. Windows run `51149775753` used a fake GitHub token and mocked GitHub in the Electron
  smoke; the existing full Hub suite is still not run on Windows because two pre-existing
  `admin.test.js` checks fail there.
- Real browser UI click-through of `/admin#site-updates`, the desktop Site Updates window, and real
  file-picker/zip upload in Windows. The Hub admin page markup and JS are covered by route/markup
  tests, but no real browser or Electron display was available in this VM.

## Roadmap features (Builds 1–6, December 22, 2026)

All six approved roadmap features are built on branch `freebuff/c6ab9b0f6114514ccfe149e6` with the same architecture: static site on Cloudflare Pages, free answers first, visitor keys in the browser, Hub on Zach's PC, Connector on each visitor's PC. No real keys, accounts, Cloudflare resources or deploys were used.

- **Build 1 — `/answers` and real domain:** 23 generated answer pages (10 free answers, 5 FAQs, 8 provider guides) plus the `/answers/` index; homepage FAQ shortened with links to avoid duplicate content; `/?ask=` handoff; every canonical, share tag, sitemap entry and `robots.txt` URL is `https://nerdvark.com`. All old preview-domain URLs are removed from site code and docs.
- **Build 2 — web-reading armor and `/safety`:** guarded page reader for up to 2 visitor links (ports 80/443 only, no credentials, 3 redirects rechecked, 10 s timeout, 512 KB, 8,000 chars, scripts stripped); DNS A/AAAA checks block private, loopback, link-local, reserved and metadata addresses; random-nonce `NERDVARK_UNTRUSTED_DATA` markers wrap page text and Tavily/Serper snippets with marker-like text defused. `/safety` plainly lists what the armor covers and does not cover, including provider built-in search, Exa answers, local models, model mistakes and DNS rebinding.
- **Build 3 — Show its work and dated prices:** one price file (`site/model-prices.json`, checked 2026-12-22) loaded per request; provider-reported cost wins; missing model or a price list older than 90 calendar days gives `costUsd: null` and “Cost unknown”. Chat shows a running work total and a “Show its work” panel for free answers, guided flows, local answers and AI answers; stored in browser `localStorage` only, reset by New chat.
- **Build 4 — missed questions:** anonymous `POST /api/misses` stores a lowercased, redacted, 120-character-capped question per UTC day with a count (no IP, account, name or email stored; rate-limited per IP in memory). D1 migration in `site/migrations/0001_missed_questions.sql`; if `MISSES_DB` is missing the site still works and returns `{ok:true, logged:false}`. Owner-only Hub card “Missed questions — last 7 days” proxies `GET/DELETE /api/admin/misses` to the site with `MISSES_ADMIN_TOKEN`; clearing needs a fresh passkey re-check and is written to the admin action log.
- **Build 5a — site local models:** Settings / Keys has “Find local models” and “Use local model first”. Nothing is checked until Find is pressed; only fixed `http://127.0.0.1:11434/api/tags` (Ollama) and `http://127.0.0.1:1234/v1/models` (LM Studio) are probed. An enabled model is tried first for questions that do not need live web facts, shown as `$0.00` in the work total. If the browser blocks the request or the server does not answer, the UI says so plainly and falls back to `/api/chat`. Live-fact questions always skip the local model.
- **Build 5b — Connector and Hub Ollama:** Connector Settings / Keys has “Check Ollama” (fixed `http://127.0.0.1:11434`), a model picker, “Use Ollama on this computer” and a save button. No call happens until Check is pressed or the saved opt-in is used after Allow once. After approval the connector sends only the question and approved snippets to Ollama, signs the reply with the device key, and submits it; it sends no AI key on that path. Hub accepts a valid signed local reply for the waiting request and returns provider `ollama`, model, usage and `costUsd: 0.00` without calling a keyed AI. If Ollama fails, the connector falls back to the normal keyed path. CLI supports `--ollama-model NAME`.
- **Build 6 — Connector receipt log:** local-only `activity-log.json` (Electron `userData`; CLI next to the state file, override with `--activity-log FILE`), mode 0600, up to 200 rows or 256 KB with oldest rows dropped first. Rows cover pairing start, every signed result (`allow_once`, `deny`, `no_matches`, including local reply text) and one rolling row for background polls/heartbeats. Each row records the UTF-8 bytes of the JSON body sent, relative file names, exact snippet text sent and a safe allowlist of fields. AI keys, device tokens, private keys and signatures are never written; an AI key is shown as “AI key sent — hidden”. The status window has Refresh log and Clear receipt log; the log is never sent to the Hub.

### Hand steps for Zach

1. **D1 database and binding:** in the Cloudflare dashboard go to Storage & D1 → Create database (for example `nerdvark-misses`). Open its Console and run the SQL in `site/migrations/0001_missed_questions.sql`. Then open the `nerdvark-site` Pages project → Settings → Bindings → Add → D1 database, variable name `MISSES_DB`, choose that database, and add it to Production (and Preview if you use it). Redeploy the site. Until this binding exists the site still works; missed questions are just not stored.
2. **`MISSES_ADMIN_TOKEN`:** make a long random value (for example `openssl rand -hex 32`). Save it as a secret named `MISSES_ADMIN_TOKEN` on the Cloudflare Pages project (`nerdvark-site` → Settings → Variables and Secrets, type Secret), and save the same value in the Hub's private `.env` (or Docker secret) as `MISSES_ADMIN_TOKEN`. Never paste it into chat, source files or docs. Changing the token means updating both places and restarting the Hub.
3. **`SITE_MISSES_URL`:** in the Hub's `.env`, set `SITE_MISSES_URL=https://nerdvark.com` (it already defaults to that). Restart the Hub. If either `SITE_MISSES_URL` or `MISSES_ADMIN_TOKEN` is missing, the owner card shows “Not connected” and the rest of the Hub keeps working.
4. **Cloudflare domain:** attach `nerdvark.com` (and `www.nerdvark.com` if used) to the `nerdvark-site` Pages project under Custom domains; replace the old DNS records with the records Cloudflare shows and keep email/verification and `hub` records. Wait for Active, then check `https://nerdvark.com/`, `/api/health`, `/answers/`, `/safety/`, `/robots.txt` and `/sitemap.xml`. Canonical, share tags, sitemap and robots must all show `https://nerdvark.com`. Check that a same-origin `POST /api/misses` with `{"question":"how do i pair my phone"}` succeeds, then open Hub `/admin` → Confirm with passkey → “Missed questions — last 7 days” shows it; try Clear.
5. **Site local model checks:** start Ollama on the test PC (for example `ollama pull llama3.2`, then restart Ollama with `OLLAMA_ORIGINS=https://nerdvark.com` set). In a browser on `https://nerdvark.com`, open the chat → Settings / Keys → **Find local models** → allow local network access if the browser asks → choose the model → tick **Use local model first**. Ask a question that is not a free answer and not about live facts: the reply should say `Local model` and the work total should show `$0.00`. Reload the page and confirm no localhost request is made until you send a question. For LM Studio, start its local server on port 1234 with CORS enabled and press **Find local models** again. Stop Ollama and confirm the UI says the browser blocked the local request or the server did not answer, then falls back.
6. **Connector local model checks:** with Ollama running on the Connector PC, open Connector → Settings / Keys → **Check Ollama** → choose a model → tick **Use Ollama on this computer** → **Save local model choice**. Ask a folder question from Hub `/computer` (the Hub still needs an AI key or server key to submit the question; if Ollama fails, the connector uses that key). The answer should show provider `Ollama (local)` and cost `$0.00`. Stop Ollama and ask again to see the keyed fallback. CLI users can pass `--ollama-model NAME` to `node cli.js run`.
7. **Receipt log check:** in Connector, ask one question and press Allow once and another and press Deny; check the **Receipt log (this computer only)** panel shows pairing, both signed results and one rolling polls/heartbeats row, with `AI key sent — hidden` when a key was sent. Press **Clear receipt log** and confirm it empties. On Windows/macOS/Linux check `activity-log.json` under Electron `userData` (or next to the CLI state file) has mode 0600 where supported, contains no AI key, device token, private key or signature value, and is never sent to the Hub.

### Tests run for Builds 1–6 in this VM

- `npm run test:site`: 7 passed.
- `npm run test:worker`: 22 passed (token savings, armor, pricing, missed questions with Node's in-memory sqlite as a D1 stand-in).
- `npm run test:work`, `npm run test:local`, `npm run test:ui`: browser checks with Playwright/Chromium passed.
- `cd hub/server && npm test`: 67 passed.
- `cd hub/desktop && npm test`: 33 passed.
- `cd connector && npm test`: 36 passed.
- `npm run build`: site dist built.

### Not tested in this VM for Builds 1–6

- Real Cloudflare D1 creation, `MISSES_DB` binding, Pages secrets, custom-domain DNS cutover and a real `https://nerdvark.com` request.
- Real Ollama or LM Studio servers and the real browser local-network permission prompt; local model calls were tested with mocked loopback responses and real local HTTP mocks. No real AI keys were used.
- Real Hub admin browser click-through for the missed-questions card; covered by Hub route/markup tests and mocked site fetch.
- Full Electron window run for the new local-model and receipt-log controls in this VM; JS syntax, smoke assertions and core tests pass, but real Electron display/DPAPI behavior and the Windows installer still need a manual or CI check.
- Real email/DNS/Cloudflare account work or any deployment/push to `main`.
