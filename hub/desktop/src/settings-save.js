import { normalizeHubAddress, validateTunnelToken } from './settings.js';

// Validates one Save settings request without changing saved state.
// - A blank tunnel token box keeps the saved token.
// - A different Hub address needs an explicit confirmAddressChange: true.
export function checkSettingsInput(input, { hubAddress = '', tunnelToken = '' } = {}) {
  const parsed = normalizeHubAddress(input && input.hubAddress);
  if (!parsed.ok) return { ok: false, error: parsed.error, field: 'address' };
  const rawToken = typeof input?.tunnelToken === 'string' ? input.tunnelToken.trim() : '';
  let token = tunnelToken;
  if (rawToken) {
    const checked = validateTunnelToken(rawToken);
    if (!checked.ok) return { ok: false, error: checked.error, field: 'token' };
    token = checked.token;
  }
  if (!token) return { ok: false, error: 'Paste the Cloudflare Tunnel token first.', field: 'token' };

  const saved = hubAddress ? normalizeHubAddress(hubAddress) : { ok: false };
  const savedOrigin = saved.ok ? saved.origin : hubAddress;
  const addressChanged = Boolean(savedOrigin && savedOrigin !== parsed.origin);
  if (addressChanged && input?.confirmAddressChange !== true) {
    return {
      ok: false,
      needsConfirm: true,
      field: 'address',
      from: savedOrigin,
      to: parsed.origin
    };
  }
  return { ok: true, hubAddress: parsed.origin, tunnelToken: token, addressChanged };
}

// Runs one Save settings request: validate, wait for the explicit address
// confirmation, save, then restart the Hub and tunnel. Canceled or rejected
// requests return before any state or file changes.
export async function applyHubSettingsSave(input, {
  getState,
  setState,
  persistState,
  restartServices,
  prepareState = (next) => next
}) {
  const current = getState();
  const checked = checkSettingsInput(input, current);
  if (!checked.ok) return checked;
  const next = prepareState({ ...current, hubAddress: checked.hubAddress, tunnelToken: checked.tunnelToken });
  setState(next);
  try {
    await persistState(next);
  } catch (error) {
    setState(current);
    return {
      ok: false,
      error: error instanceof Error && error.message ? error.message : 'Could not save settings. Try again.'
    };
  }
  const restarted = await restartServices();
  if (restarted && restarted.ok === false) {
    return { ok: false, error: restarted.error || 'The Hub did not restart with the new settings. Try again.' };
  }
  return { ok: true, origin: checked.hubAddress, addressChanged: checked.addressChanged };
}
