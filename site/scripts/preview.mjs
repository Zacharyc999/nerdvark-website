// Tiny static preview server for the built site (site/dist).
// It mirrors how a static host serves clean URLs and 404.html; it is not
// shipped in the built site and holds no secrets.

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(SITE_ROOT, 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

const toFsPath = (pathname) => {
  const decoded = decodeURIComponent(pathname);
  const cleaned = path.posix.normalize(decoded).replace(/^(\.\.(\/|$))+/, '');
  const full = path.resolve(DIST, `.${cleaned}`);
  if (full !== DIST && !full.startsWith(`${DIST}${path.sep}`)) return null;
  return full;
};

const statFile = async (filePath) => {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
};

async function findFile(pathname) {
  const direct = toFsPath(pathname);
  if (!direct) return null;
  if (pathname.endsWith('/')) {
    const candidate = path.join(direct, 'index.html');
    return (await statFile(candidate)) ? candidate : null;
  }
  if (await statFile(direct)) return direct;
  if (!path.extname(pathname)) {
    const withoutSlash = direct.replace(/\/+$/, '');
    const asDir = path.join(withoutSlash, 'index.html');
    if (await statFile(asDir)) return asDir;
    const asHtml = `${withoutSlash}.html`;
    if (await statFile(asHtml)) return asHtml;
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
      res.end('Method not allowed');
      return;
    }
    const url = new URL(req.url || '/', 'http://localhost');
    let pathname = url.pathname;
    if (pathname === '/index.html') {
      res.writeHead(308, { Location: '/' });
      res.end();
      return;
    }
    const file = await findFile(pathname);
    if (!file) {
      const notFound = await fs.readFile(path.join(DIST, '404.html')).catch(() => null);
      if (notFound) {
        res.writeHead(404, { 'Content-Type': MIME['.html'] });
        res.end(req.method === 'HEAD' ? undefined : notFound);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Build the site first: npm run build');
      }
      return;
    }
    const body = await fs.readFile(file);
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Preview error: ${error && error.message ? error.message : 'unknown'}`);
  }
});

const portArgIndex = process.argv.indexOf('--port');
const port = Number(portArgIndex >= 0 ? process.argv[portArgIndex + 1] : process.env.PORT || 4173);
const host = process.env.HOST || '0.0.0.0';

server.listen(port, host, () => {
  console.log(`Nerdvark preview: http://localhost:${port}/ (serving ${path.relative(process.cwd(), DIST) || 'site/dist'})`);
  console.log('Run "npm run build" first if the site has not been built.');
});
