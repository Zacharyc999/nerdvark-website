# Nerdvark deployment

Last updated: December 21, 2026

## Public URLs

- Production site: https://nerdvark-zh4cle.freebuff.site/
- Preview site: https://nerdvark-zh4cle-preview.freebuff.site/

Both environments are published and open without a sign-in.

## Hosting details

- Site name: Nerdvark
- Site ID: `c5bb4bfa-f6bd-44c7-a9b0-38cd065a3d84`
- Host: Freebuff Sites (Cloudflare Workers)
- Preview environment ID: `fc14a37d-96c2-4c72-944a-e58c7eedb7ab`
- Production environment ID: `af73e7af-597d-42a4-bf67-8635f8b8d17e`
- Deployed git commit: `aafede6` ("Add deployment files for the public site")

## Deployment files

- `worker.js` is the server entrypoint. It passes each request to `env.ASSETS.fetch(request)`, which serves the static site files.
- `freebuff-site.json` is the site manifest. It tells the host to use `worker.js` and the files in `dist/`.
- `dist/` is the upload folder. It contains `index.html`, `app.js`, `styles.css`, `favicon.svg`, `assets/fonts/`, and `assets/share/`.
- `site-id.txt` stores the site ID used for deploy operations.

The source files are in the project root. If a source file changes, copy it to `dist/` before deploying.

## Publishing

Deploy with the Sites tool using the manifest `freebuff-site.json` and the matching `environment` value (`preview` or `production`). Use a new request ID for each deploy.

A deploy that succeeds is not proof that the site is public. After each deploy, inspect the environment and check that `published` is `true`. If it is `false`, publish that environment with `set_published`.

## Production publish record

- Published: December 21, 2026 at 17:01 UTC
- Production deploy operation ID: `fb41101d-bbc8-4261-b5cc-4023e8f06ee3`
- Production deploy request ID: `f7619ef7-2f9e-4c12-ba65-feb0751d9d92`
- Production environment state after deploy: `published: true`

## Checks on December 21, 2026

- HTTP checks on `https://nerdvark-zh4cle.freebuff.site/`:
  - `/` returned 200 (`text/html`, 31,068 bytes)
  - `/styles.css` returned 200 (`text/css`, 58,521 bytes)
  - `/app.js` returned 200 (`text/javascript`, 17,348 bytes)
  - `/favicon.svg` returned 200 (`image/svg+xml`, 343 bytes)
  - `/assets/share/nerdvark-share.png` returned 200 (`image/png`, 166,763 bytes)
  - `/assets/fonts/bricolage-grotesque-latin.woff2` returned 200 (`font/woff2`, 77,836 bytes)
- Public browser check on the production URL:
  - Page loaded with HTTP 200 and title "Nerdvark — Digs deeper. Shows its work."
  - All three fonts loaded: Bricolage Grotesque, Instrument Serif, and JetBrains Mono.
  - The task lab switched to the launch case and completed all 4 steps ("Run complete · 4 of 4 steps").
  - No horizontal scroll at 1440 px desktop width or 390 px mobile width.
  - No browser console errors and no failed network requests.
