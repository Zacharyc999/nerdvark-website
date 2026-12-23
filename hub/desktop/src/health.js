const HUB_ADDRESS_HINT = 'Check the Hub address: it must be the address you use to open the Hub, not another site.';

export async function checkHealth({ url, fetchImpl = fetch, timeoutMs = 3000, headers = {} }) {
  if (!url) return { ok: false, status: 0, error: 'No health address.' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: { Accept: 'application/json', ...headers }
    });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (!response.ok) {
      const notHub = body === null ? ` That address did not return a Hub health reply. ${HUB_ADDRESS_HINT}` : '';
      return { ok: false, status: response.status, error: `Health check returned HTTP ${response.status}.${notHub}` };
    }
    if (!body || body.ok !== true) {
      return { ok: false, status: response.status, error: `Health check returned an unexpected reply. ${HUB_ADDRESS_HINT}` };
    }
    return { ok: true, status: response.status, body };
  } catch (error) {
    const aborted = error && error.name === 'AbortError';
    return { ok: false, status: 0, error: aborted ? 'Health check timed out.' : 'Could not reach the health check.' };
  } finally {
    clearTimeout(timer);
  }
}
