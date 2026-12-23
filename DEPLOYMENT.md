# Deploying Nerdvark

Nerdvark is a plain static site. **Digs deeper. Shows its work.** The build writes HTML, CSS, JavaScript, JSON and assets into `site/dist`. There is no server code, no database, no Worker, no secrets and no environment variables.

## Cloudflare Pages

The repository already has `wrangler.jsonc` for Cloudflare Pages:

```jsonc
{
  "name": "nerdvark-site",
  "compatibility_date": "2026-12-21",
  "pages_build_output_dir": "./site/dist"
}
```

- **Project name:** `nerdvark-site`
- **Build command:** `npm run build`
- **Build output directory:** `site/dist`
- **Environment variables / bindings:** none. Do not add AI keys, D1 databases or Worker routes.

Cloudflare Pages serves clean URLs (`/answers/what-is-nerdvark/`), serves `answers/<slug>/index.html` for directory paths, and uses `404.html` for unknown paths. No Worker is needed for routing or 404s.

### GitHub Actions

`.github/workflows/site-pages.yml` runs on pushes to `main` that touch the site or its build files, and on manual dispatch:

1. `npm ci`
2. `npm run test:core`
3. `npm run test:site`
4. `npm run build`
5. Upload `site/dist` as an artifact
6. `wrangler pages deploy site/dist --project-name=nerdvark-site --branch=main`

The deploy step needs two repository Actions secrets: `CLOUDFLARE_API_TOKEN` (Pages: Edit permission) and `CLOUDFLARE_ACCOUNT_ID`. They are read only by the workflow's deploy step; the site itself uses no secrets.

### Manual deploy

```bash
npm ci
npm test
npm run build
npx wrangler pages deploy site/dist --project-name=nerdvark-site --branch=main
```

### Preview locally

```bash
npm run build
npm start          # http://localhost:4173
```

`site/scripts/preview.mjs` is only a local preview helper. It is not copied into `site/dist`.

## Domain

The site uses `https://nerdvark.com` for canonical links, Open Graph tags, `robots.txt` and `sitemap.xml`. In the Cloudflare Pages project, add `nerdvark.com` as a custom domain (and redirect `www` if wanted). Nothing else is required.

## Caching

Pages serve static files. HTML, `library.json` and `model-prices.json` should revalidate or use a short cache so updates show up quickly; hashed build filenames are not used, so keep the default Pages caching. No special headers or redirects are required.

## Rollback

Use the Cloudflare Pages dashboard to roll back to a previous deployment, or redeploy an earlier commit. The archive folder is not part of the build and is never deployed.

## Release ZIP

`release/nerdvark-reborn.zip` is a clean ZIP of the contents of `site/dist` (root-level files such as `index.html`, `answers/`, `src/`, `assets/`, `library.json`, `sitemap.xml`). Unzip it and serve the folder with any static host.
