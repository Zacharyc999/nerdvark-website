# Nerdvark deployment

Last updated: December 21, 2026

## Public URLs

- Preview site (public): https://nerdvark-zh4cle-preview.freebuff.site/
- Production site (unpublished, hidden from non-owners): https://nerdvark-zh4cle.freebuff.site/

Only the preview environment is published. It opens without a sign-in. Production is deployed but unpublished, so its URL returns HTTP 404 to the public.

## Share tags

Both `og:image` and `twitter:image` use the public preview share image:

`https://nerdvark-zh4cle-preview.freebuff.site/assets/share/nerdvark-share.png`

The image is 1200 × 630 pixels.

## Hosting details

- Site name: Nerdvark
- Site ID: `c5bb4bfa-f6bd-44c7-a9b0-38cd065a3d84`
- Host: Freebuff Sites (Cloudflare Workers)
- Preview environment ID: `fc14a37d-96c2-4c72-944a-e58c7eedb7ab`
- Production environment ID: `af73e7af-597d-42a4-bf67-8635f8b8d17e`

## Deployment files

- `worker.js` is the server entrypoint. It passes each request to `env.ASSETS.fetch(request)`, which serves the static site files.
- `freebuff-site.json` is the site manifest. It tells the host to use `worker.js` and the files in `dist/`.
- `dist/` is the upload folder. It contains `index.html`, `app.js`, `styles.css`, `favicon.svg`, `assets/fonts/`, and `assets/share/`.
- `site-id.txt` stores the site ID used for deploy operations.

The source files are in the project root. If a source file changes, copy it to `dist/` before deploying.

## Publishing and hiding

Deploy with the Sites tool using the manifest `freebuff-site.json` and the matching `environment` value (`preview` or `production`). Use a new request ID for each deploy.

A deploy that succeeds is not proof that the site is public. After each deploy, inspect the environment and check that `published` is `true`. If it is `false`, publish that environment with `set_published`.

To hide an environment from non-owners, call `set_published` with `published: false`. This keeps the code, data, and URL. The public URL returns HTTP 404 until the environment is published again.

## Preview publish record

- Latest deploy: December 21, 2026 at 17:15 UTC
- Preview deploy operation ID: `7ff59631-9176-4e63-b493-97501a52dd6e`
- Preview deploy request ID: `6ab9d0e4-4eab-415a-b08b-0674f43d8ffd`
- Preview environment state after deploy: `published: true`
- This deploy serves share tags that point to the preview share image URL.

## Production publish record

- First published: December 21, 2026 at 17:01 UTC
  - Deploy operation ID: `fb41101d-bbc8-4261-b5cc-4023e8f06ee3`
  - Deploy request ID: `f7619ef7-2f9e-4c12-ba65-feb0751d9d92`
- Redeployed with the first share-tag update: December 21, 2026 at 17:09 UTC
  - Deploy operation ID: `0ea4894e-ba4d-4e7e-936e-361ba13da2c1`
  - Deploy request ID: `ce909b2e-ef4f-41c7-8f58-b44251bdea57`
- Unpublished and hidden from non-owners: December 21, 2026 at 17:12 UTC
  - Unpublish operation ID: `dc00efdb-074b-4b1f-af40-5ddb93cf0e2d`
  - Unpublish request ID: `fc5132d3-cf5e-4f81-9149-53743878d397`
  - Production environment state after unpublish: `published: false`
  - `unpublished_at`: `2026-12-21T17:12:00.169Z`

## Checks on December 21, 2026

### After production was hidden and preview was redeployed

- Production environment: `published: false`; `unpublished_at` is `2026-12-21T17:12:00.169Z`.
- Public request to `https://nerdvark-zh4cle.freebuff.site/` returned HTTP 404 (`text/plain;charset=UTF-8`).
- Public request to `https://nerdvark-zh4cle.freebuff.site/assets/share/nerdvark-share.png` returned HTTP 404.
- Preview environment: `published: true`.
- `https://nerdvark-zh4cle-preview.freebuff.site/` returned HTTP 200 (`text/html`).
- The live preview page has these share tags:
  - `og:image`: `https://nerdvark-zh4cle-preview.freebuff.site/assets/share/nerdvark-share.png`
  - `twitter:image`: `https://nerdvark-zh4cle-preview.freebuff.site/assets/share/nerdvark-share.png`
- The preview share image returned HTTP 200 (`image/png`, 166,763 bytes, 1200 × 630 pixels).

### Checks from the first production publish (historical)

These results were recorded while production was published. They no longer describe production, which now returns HTTP 404.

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
