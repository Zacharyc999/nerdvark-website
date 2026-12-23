// Live CORS check for the built-in AI providers. Uses the network and fake keys only.
// It sends the exact browser preflight (OPTIONS) and a real POST with a fake key
// from Origin https://nerdvark.com, then reports whether a browser could use the API.
//
// Run: npm run check:providers

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PROVIDERS, CORS_CHECKED_ON, endpointFor, requestHeadersFor, preflightHeaderNames, buildRequestBody
} from '../src/providers.js';

export const CORS_ORIGIN = 'https://nerdvark.com';
export const FAKE_KEY = 'nerdvark-cors-check-not-a-real-key';
const HIDDEN_ERROR_HINT = 'error replies hidden — a bad key looks like a network error';

const headerList = (value) => String(value || '').split(',').map((part) => part.trim().toLowerCase()).filter(Boolean);

// Decides whether a preflight response lets the browser send the request headers.
export function evaluatePreflight({ status, headers, requested, origin = CORS_ORIGIN }) {
  const allowOrigin = headers.get('access-control-allow-origin') || '';
  const allowHeaders = headerList(headers.get('access-control-allow-headers'));
  const originOk = allowOrigin === '*' || allowOrigin === origin;
  const missing = requested.filter((name) => !allowHeaders.includes(name.toLowerCase()) && !allowHeaders.includes('*'));
  const wildcardOnly = requested.filter((name) => !allowHeaders.includes(name.toLowerCase()) && allowHeaders.includes('*'));
  return {
    ok: status >= 200 && status < 300 && originOk && missing.length === 0,
    status,
    allowOrigin,
    allowHeaders,
    missing,
    wildcardOnly
  };
}

export function responseOriginOk(headers, origin = CORS_ORIGIN) {
  const allowOrigin = headers.get('access-control-allow-origin') || '';
  return allowOrigin === '*' || allowOrigin === origin;
}

async function runFetch(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Checks one hosted provider. Never throws: failures come back in the result row.
export async function checkProviderCors(provider, { fetchImpl = fetch, origin = CORS_ORIGIN, timeoutMs = 20000 } = {}) {
  const row = { id: provider.id, label: provider.label, ok: false, origin, checkedOn: CORS_CHECKED_ON, url: '', note: provider.browserCorsNote || '' };
  if (!provider || provider.generic) {
    return { ...row, ok: true, skipped: true, reason: 'Custom endpoints depend on their own CORS settings.' };
  }
  const entry = { providerId: provider.id, provider, key: FAKE_KEY, baseUrl: provider.baseUrl, model: provider.defaultModel };
  const url = endpointFor(entry);
  row.url = url;
  const headers = requestHeadersFor(entry);
  const requested = preflightHeaderNames(entry);
  row.requested = requested;

  // 1. Browser preflight: OPTIONS with Origin, method and header names.
  let preflightResponse;
  try {
    preflightResponse = await runFetch(fetchImpl, url, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': requested.join(',')
      }
    }, timeoutMs);
  } catch (error) {
    return { ...row, stage: 'preflight', error: `Network error during preflight: ${error && error.message ? error.message : error}` };
  }
  row.preflight = evaluatePreflight({ status: preflightResponse.status, headers: preflightResponse.headers, requested, origin });
  row.ok = row.preflight.ok;

  // 2. Real POST with a fake key: shows whether error replies include CORS headers,
  //    so the browser can read an auth error instead of reporting a network failure.
  let body = '{}';
  try {
    body = JSON.stringify(buildRequestBody(entry, {
      system: 'Connection check. Reply with the single word OK.',
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      maxTokens: 16
    }));
  } catch {
    // Use an empty object if the body cannot be built.
  }
  try {
    const postResponse = await runFetch(fetchImpl, url, {
      method: 'POST',
      headers: { ...headers, Origin: origin },
      body
    }, timeoutMs);
    row.postStatus = postResponse.status;
    row.errorReadable = responseOriginOk(postResponse.headers, origin);
    try {
      const text = await postResponse.text();
      row.postSnippet = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    } catch {
      row.postSnippet = '';
    }
  } catch (error) {
    row.errorReadable = false;
    row.postError = error && error.name === 'AbortError' ? 'timed out' : 'blocked before a reply was readable';
  }
  if (row.ok && row.errorReadable === false) row.warning = HIDDEN_ERROR_HINT;
  return row;
}

export async function checkAllProviders({ fetchImpl = fetch, origin = CORS_ORIGIN, timeoutMs = 20000, onRow = null } = {}) {
  const rows = [];
  for (const provider of PROVIDERS.filter((item) => !item.generic)) {
    const row = await checkProviderCors(provider, { fetchImpl, origin, timeoutMs });
    rows.push(row);
    if (onRow) onRow(row);
  }
  return { checkedOn: CORS_CHECKED_ON, origin, rows, ok: rows.every((row) => row.ok) };
}

function formatRow(row) {
  if (row.stage) return `${row.label.padEnd(10)} FAIL  ${row.error}`;
  if (!row.ok) {
    const p = row.preflight || {};
    const bits = [];
    if (p.status < 200 || p.status >= 300) bits.push(`HTTP ${p.status}`);
    if (p.allowOrigin !== '*' && p.allowOrigin !== row.origin) bits.push(`origin is “${p.allowOrigin || 'not allowed'}”`);
    if (p.missing && p.missing.length) bits.push(`missing headers: ${p.missing.join(', ')}`);
    return `${row.label.padEnd(10)} FAIL  preflight ${bits.join('; ') || 'failed'}`;
  }
  const p = row.preflight;
  const origin = p.allowOrigin === '*' ? '*' : 'origin echoed';
  const readable = row.errorReadable === false ? HIDDEN_ERROR_HINT : `error replies readable (HTTP ${row.postStatus})`;
  const wildcard = p.wildcardOnly && p.wildcardOnly.length ? ` · wildcard covers ${p.wildcardOnly.join(', ')}` : '';
  return `${row.label.padEnd(10)} OK    preflight ${p.status}, allow-origin ${origin}, ${readable}${wildcard}`;
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  console.log(`CORS check from ${CORS_ORIGIN} — ${CORS_CHECKED_ON}`);
  console.log('Uses fake keys only. No account or real key is needed.\n');
  const result = await checkAllProviders({ onRow: (row) => console.log(formatRow(row)) });
  const passed = result.rows.filter((row) => row.ok).length;
  console.log(`\n${passed}/${result.rows.length} built-in providers allow browser calls.`);
  if (result.ok && result.rows.some((row) => row.errorReadable === false)) {
    console.log('Note: a provider marked “error replies hidden” still allows browser calls, but a rejected key can look like a network error. Nerdvark’s hint tells the visitor to press Test.');
  }
  if (!result.ok) process.exitCode = 1;
}
