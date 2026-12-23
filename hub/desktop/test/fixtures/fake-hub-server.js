// Minimal Hub stand-in for desktop restart tests. It listens on PORT like the
// real Hub and reports the environment that the desktop app gave it.
import http from 'node:http';

const port = Number(process.env.PORT || 8787);
const origin = process.env.HUB_ORIGIN || '';
const rpId = process.env.RP_ID || '';

const server = http.createServer((request, response) => {
  if (request.url === '/healthz') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, pid: process.pid, origin, rpId }));
    return;
  }
  response.writeHead(404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ error: 'Not found.' }));
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Nerdvark Hub listening on ${origin} (bind 127.0.0.1:${port}, WebAuthn RP ID ${rpId})`);
});
