export class HubApiError extends Error {
  constructor(message, status = 0, code = 'hub_error') {
    super(message);
    this.name = 'HubApiError';
    this.status = status;
    this.code = code;
    this.aborted = false;
  }
}

const normalizeHubUrl = (hubUrl) => {
  let url;
  try {
    url = new URL(String(hubUrl || '').trim());
  } catch {
    throw new Error('Enter the Hub address, for example https://hub.example.com.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('The Hub address must start with https:// (or http:// for local testing).');
  }
  if (url.username || url.password) throw new Error('Do not put a username or password in the Hub address.');
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
};

export class HubApi {
  constructor({ hubUrl, deviceToken = null, fetchImpl = globalThis.fetch, defaultTimeoutMs = 30000 } = {}) {
    this.baseUrl = normalizeHubUrl(hubUrl);
    this.deviceToken = deviceToken;
    this.fetchImpl = fetchImpl;
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  setDeviceToken(token) {
    this.deviceToken = token;
  }

  async request(pathname, { method = 'GET', body, auth = false, signal, timeoutMs } = {}) {
    const headers = { 'Accept': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth) {
      if (!this.deviceToken) throw new HubApiError('This computer is not paired yet.', 401, 'device_unauthenticated');
      headers.Authorization = `Bearer ${this.deviceToken}`;
    }
    const signals = [];
    const effectiveTimeout = timeoutMs === undefined ? this.defaultTimeoutMs : timeoutMs;
    if (effectiveTimeout > 0) signals.push(AbortSignal.timeout(effectiveTimeout));
    if (signal) signals.push(signal);
    const combined = signals.length > 1 ? AbortSignal.any(signals) : signals[0];

    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${pathname}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: combined
      });
    } catch (error) {
      const timedOut = error && error.name === 'TimeoutError';
      const wrapped = new HubApiError(
        timedOut ? 'The Hub did not respond in time.' : 'Could not reach the Hub. Check the address and your connection.',
        0,
        timedOut ? 'timeout' : 'network_error'
      );
      wrapped.aborted = Boolean(signal && signal.aborted);
      throw wrapped;
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      throw new HubApiError(
        (data && data.error) || `The Hub answered with status ${response.status}.`,
        response.status,
        (data && data.code) || 'hub_error'
      );
    }
    if (data === null) throw new HubApiError('The Hub sent an unexpected answer.', response.status, 'bad_response');
    return data;
  }

  async health() {
    return this.request('/healthz');
  }

  async pairStart({ deviceName, publicKey, folderLabel = '' }) {
    return this.request('/api/devices/pair/start', {
      method: 'POST',
      body: { deviceName, publicKey, folderLabel }
    });
  }

  async pairToken(deviceCode, { signal } = {}) {
    return this.request('/api/devices/pair/token', {
      method: 'POST',
      body: { deviceCode },
      signal
    });
  }

  async poll({ signal } = {}) {
    return this.request('/api/devices/poll', {
      method: 'POST',
      body: {},
      auth: true,
      signal,
      timeoutMs: 45000
    });
  }

  async heartbeat({ folderLabel } = {}, { signal } = {}) {
    const body = folderLabel === undefined ? {} : { folderLabel };
    return this.request('/api/devices/heartbeat', {
      method: 'POST',
      body,
      auth: true,
      signal
    });
  }

  async submitResult(payload, { signal } = {}) {
    return this.request('/api/connector/results', {
      method: 'POST',
      body: payload,
      auth: true,
      signal
    });
  }
}
