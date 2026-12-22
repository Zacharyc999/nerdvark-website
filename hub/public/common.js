(function () {
  'use strict';

  let cachedDeviceKey = null;

  function randomDeviceKey() {
    const bytes = new Uint8Array(18);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function deviceKey() {
    if (cachedDeviceKey) return cachedDeviceKey;
    try {
      const stored = window.localStorage.getItem('nvhub_device_key');
      if (stored && /^[A-Za-z0-9_-]{8,100}$/.test(stored)) {
        cachedDeviceKey = stored;
        return cachedDeviceKey;
      }
      const created = randomDeviceKey();
      window.localStorage.setItem('nvhub_device_key', created);
      cachedDeviceKey = created;
      return cachedDeviceKey;
    } catch (error) {
      cachedDeviceKey = randomDeviceKey();
      return cachedDeviceKey;
    }
  }

  function deviceLabel() {
    const ua = navigator.userAgent || '';
    const browser = /Edg\//.test(ua) ? 'Edge'
      : /OPR\//.test(ua) ? 'Opera'
        : /Firefox\//.test(ua) ? 'Firefox'
          : /Chrome\//.test(ua) ? 'Chrome'
            : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const os = /Windows/.test(ua) ? 'Windows'
      : /Android/.test(ua) ? 'Android'
        : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
          : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
            : /Linux/.test(ua) ? 'Linux' : '';
    return os ? browser + ' on ' + os : browser;
  }

  function deviceInfo() {
    return { deviceLabel: deviceLabel(), deviceKey: deviceKey() };
  }

  async function api(path, options) {
    const opts = options || {};
    const hasBody = opts.body !== undefined;
    let response;
    try {
      response = await fetch(path, {
        method: opts.method || 'GET',
        credentials: 'same-origin',
        headers: hasBody ? { 'Content-Type': 'application/json', 'Accept': 'application/json' } : { 'Accept': 'application/json' },
        body: hasBody ? JSON.stringify(opts.body) : undefined
      });
    } catch (networkError) {
      const error = new Error('Could not reach the Hub. Check your connection and try again.');
      error.status = 0;
      error.code = 'network_error';
      throw error;
    }
    let data = null;
    try {
      data = await response.json();
    } catch (parseError) {
      data = null;
    }
    if (!response.ok) {
      const error = new Error((data && data.error) || 'The request failed. Please try again.');
      error.status = response.status;
      error.code = (data && data.code) || 'request_failed';
      throw error;
    }
    return data;
  }

  function passkeyErrorMessage(error, fallback) {
    const name = (error && error.name) || (error && error.cause && error.cause.name) || '';
    const detail = [error && error.message, error && error.cause && error.cause.message].filter(Boolean).join(' ');
    if (name === 'NotAllowedError' || /not allowed|timed out|abort/i.test(detail)) {
      return 'The passkey prompt was cancelled or timed out. Try again when you are ready.';
    }
    if (name === 'InvalidStateError' || /already registered|exclude/i.test(detail)) {
      return 'That passkey is already registered. Try signing in instead.';
    }
    if (name === 'SecurityError' || /security|rp id|origin/i.test(detail)) {
      return 'Passkeys need the Hub\u2019s exact secure address. Open the Hub URL shown in your browser and try again.';
    }
    if (name === 'NotSupportedError' || /not supported/i.test(detail)) {
      return 'This browser or device did not offer a passkey. Try another browser, or a security key.';
    }
    return fallback || 'The passkey step did not finish. Please try again.';
  }

  function formatDateTime(value) {
    if (!value) return 'Never';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown';
    return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function safeNextPath() {
    let raw = null;
    try {
      raw = new URLSearchParams(window.location.search).get('next');
    } catch (error) {
      raw = null;
    }
    if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
    return raw;
  }

  function setBusy(button, busy, busyText) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.originalText) button.dataset.originalText = button.textContent;
      button.disabled = true;
      button.textContent = busyText || 'Working\u2026';
      button.setAttribute('aria-busy', 'true');
    } else {
      button.disabled = false;
      if (button.dataset.originalText) button.textContent = button.dataset.originalText;
      button.removeAttribute('aria-busy');
    }
  }

  function setMessage(element, text, kind) {
    if (!element) return;
    element.textContent = text || '';
    element.classList.remove('ok', 'error', 'info');
    if (text) element.classList.add(kind || 'info');
    element.hidden = !text;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  window.NVHub = {
    api: api,
    deviceInfo: deviceInfo,
    passkeyErrorMessage: passkeyErrorMessage,
    formatDateTime: formatDateTime,
    safeNextPath: safeNextPath,
    setBusy: setBusy,
    setMessage: setMessage,
    el: el
  };
})();
