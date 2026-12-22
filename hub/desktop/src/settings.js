const HOSTNAME_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const TUNNEL_TOKEN_PATTERN = /^[A-Za-z0-9+/=_-]+$/;
const SITE_GITHUB_TOKEN_PATTERN = /^(?:github_pat_[A-Za-z0-9_]{20,500}|ghp_[A-Za-z0-9]{20,500})$/;

// Accepts a hostname or a full HTTPS address and returns the exact origin.
// The Hub address stays a setting; no domain is built in.
export function normalizeHubAddress(input) {
  const raw = String(input ?? '').trim();
  if (!raw) {
    return { ok: false, error: 'Enter the Hub address first, for example https://hub.nerdvark.com.' };
  }
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  const authority = candidate.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/, 1)[0];
  if (authority && !authority.includes('@') && authority.includes(':')) {
    return { ok: false, error: 'Use the HTTPS address without a port number.' };
  }
  let url;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, error: 'Enter a valid Hub address, for example https://hub.nerdvark.com.' };
  }
  if (url.protocol !== 'https:') {
    return { ok: false, error: 'The Hub address must start with https://.' };
  }
  if (url.username || url.password) {
    return { ok: false, error: 'Do not put a username or password in the Hub address.' };
  }
  if (url.port) {
    return { ok: false, error: 'Use the HTTPS address without a port number.' };
  }
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    return { ok: false, error: 'Use only the Hub website address, with no path, query or fragment.' };
  }
  const hostname = url.hostname.toLowerCase();
  if (IPV4.test(hostname)) {
    return { ok: false, error: 'Use a domain name, not an IP address.' };
  }
  const labels = hostname.split('.');
  if (
    hostname.length > 253
    || labels.length < 2
    || hostname === 'localhost'
    || labels.some((label) => !HOSTNAME_LABEL.test(label))
  ) {
    return { ok: false, error: 'Enter a public domain name, for example https://hub.nerdvark.com.' };
  }
  return { ok: true, origin: `https://${hostname}`, hostname };
}

export function validateTunnelToken(input) {
  const token = String(input ?? '').trim();
  if (!token) {
    return { ok: false, error: 'Paste the Cloudflare Tunnel token first.' };
  }
  if (token.length < 20 || token.length > 8192 || !TUNNEL_TOKEN_PATTERN.test(token)) {
    return { ok: false, error: 'That does not look like a Cloudflare Tunnel token. Copy the whole token from Cloudflare and paste it again.' };
  }
  return { ok: true, token };
}

export function validateSiteGithubToken(input) {
  const token = String(input ?? '').trim();
  if (!token) {
    return { ok: false, error: 'Paste the GitHub token first.' };
  }
  if (token.length < 20 || token.length > 512 || !SITE_GITHUB_TOKEN_PATTERN.test(token)) {
    return { ok: false, error: 'That does not look like a GitHub fine-grained token. Copy the whole token from GitHub and paste it again.' };
  }
  return { ok: true, token };
}
