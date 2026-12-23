# Nerdvark

**Digs deeper. Shows its work.**

Nerdvark is one standalone static website. It answers in a sensible order: a free answer library first, free zero-key web lookups second, then the visitor's own AI provider with their own API key, then their backup providers. Every reply shows which step answered, where it looked or which model wrote it, and a rough cost estimate for AI answers.

There is no Nerdvark server, no database, no account and no site-owned AI key. The site is plain HTML, CSS and JavaScript files built into `site/dist`. Nothing needs to run on a home computer.

## How a question is answered

1. **Free library.** The chat checks the site's own answers, guides and FAQs (`site/library.json`, generated from the content files). No key, no network call, no AI. The reply links to the full `/answers/` page and its checked date.
2. **Zero-key web lookups.** A small router in `site/src/lookup.js` reads the question and calls public sources straight from the browser:

   | Question type | Source |
   | --- | --- |
   | General questions | Wikipedia search (`origin=*`) and REST summary, then the action API extract, then DuckDuckGo Instant Answer |
   | Facts (population, capital, born, died, founded by, founded/created/released, height, author, director, country) | Wikidata |
   | Weather | Open-Meteo geocoding + forecast |
   | Currency | Frankfurter |
   | Books | Open Library |
   | npm packages | npm registry |
   | GitHub repositories | GitHub REST |

   Repeats are cached in browser storage (weather 30 minutes, currency 6 hours, other lookups 24 hours). Each lookup reply shows a source line with a link and the fetched date. If nothing fits, the chat says so.
3. **The visitor's AI provider.** The browser calls the chosen provider directly with the key saved in `localStorage`. No Nerdvark server is in the middle. Supported providers: Gemini, Groq, OpenRouter, Anthropic, OpenAI, Mistral, DeepSeek, xAI, Together, Cerebras, Cohere, Perplexity, and a generic OpenAI-compatible endpoint (base URL, key, model name). Replies show the model and a cost estimate from `site/model-prices.json` when the model is listed.
4. **Backup providers.** If a provider fails or has no key, the next provider in the visitor's order is tried. When every key fails, the reply explains what happened in plain words — including a browser CORS block and a next step.

## Quick start

```bash
npm install
npm run build     # writes the static site into site/dist
npm start         # serves site/dist at http://localhost:4173
```

`npm start` runs a tiny local static preview server (`site/scripts/preview.mjs`) with clean URLs and `404.html`, like a static host. Upload the contents of `site/dist` to any static host; nothing else is needed.

## Project layout

```text
site/
  index.html, safety.html, 404.html   static pages (HTML only)
  app.js                              browser client: floating chat, settings, history, exports
  styles.css                          lime/paper/ink look, dark mode, contrast accent, text size, reduced motion
  src/
    lookup.js                         zero-key source router, source adapters, browser cache
    providers.js                      provider catalog, fallback chain, direct browser calls, CORS messages
    pricing.js                        cost estimates from the price table
    storage.js                        localStorage settings, keys, profile, chats, Markdown/JSON export
    chat-core.js                      answer order, library matcher, Nerdvark voice system prompt
  quick-answers.js, faq.js, key-guides.js, guided-flows.js   content inputs for /answers/ and library.json
  model-prices.json                   dated public price table (estimates only)
  scripts/
    build-site.mjs                    allowlisted static build into site/dist
    generate-answers.mjs              renders /answers/ pages, library.json and sitemap.xml
    preview.mjs                       local static preview server
  test/                               Node tests (faked network) + optional Playwright smoke
  fonts and assets                    self-hosted fonts and share image
wrangler.jsonc                        Cloudflare Pages config (static, points at ./site/dist)
release/nerdvark-reborn.zip           clean zip of the built site
archive/                              retired projects kept for history only (not built or served)
```

## What the site includes

- **Free library:** `/answers/` index and 27 pages (10 quick answers, 5 FAQs, 12 provider key guides), guided flows, model price table, robots.txt and sitemap.xml built from the content files.
- **Floating chat on every page:** round lime button, panel that remembers the open chat, one input, a model badge, and a chain line such as "Tries: Gemini then Groq". It closes with its button, `Esc`, or by clicking the launcher again. `?ask=` links from answer pages open the chat with the question ready to send.
- **Settings slide-over:** Appearance (light / dark / system, lime or contrast accent, text size, reduce motion), Chat (default model, fallback order, send key, show model, show cost, auto-scroll, voice level, custom instructions up to 500 characters), Privacy and data (keep chats on device, temporary chat, clear chats, export Markdown or JSON, clear lookup cache), Keys (paste, test, save, remove, drag to set fallback order), Account (on-device display name and avatar color, no login), FAQ and Shortcuts (`Alt+S`, `Alt+N`, `Esc`, send key).
- **Nerdvark voice:** the AI system prompt keeps the short, nerdy, witty personality at a chosen level — quiet, normal or full nerd — and never overdoes it.
- **Accessibility and mobile:** skip link, focus styles, labelled controls, live status messages, keyboard-operable ordering, full-screen chat and settings on phones, reduced motion support.

## Privacy and keys

- Keys live in `localStorage` under their own key and are sent only to the AI provider the visitor picks. Exports never include keys or settings.
- There are no site-owned keys, no missed-question logging, no analytics and no ads.
- Chats, settings and the on-device profile stay in this browser. Temporary chat saves nothing. See `/safety/` for the full plain-language page.

## Tests

```bash
npm test            # all Node tests: site build/pages + core modules
npm run test:core   # lookup router, provider fallback order, key storage, settings, chat export, chat core
npm run test:site   # build allowlist, answer pages, metadata, sitemap, repo state
npm run test:ui     # optional Playwright smoke test against the built site (needs a browser)
```

The tests use faked network calls, so they run offline. They cover the lookup router and each source adapter, cache TTLs, provider chain order and direct-call formats, CORS/error messages, cost estimates, key storage, settings persistence, chat storage, Markdown/JSON exports, library matching, voice prompts and the answer order.

## Deployment and release

- `DEPLOYMENT.md` covers Cloudflare Pages (build command `npm run build`, output `site/dist`, no Worker, no secrets, no bindings).
- `release/nerdvark-reborn.zip` is a clean ZIP of the built `site/dist` contents for review, from branch `nerdvark-reborn`.
- Retired projects are kept in `archive/` for history only; see `archive/README.md`.
