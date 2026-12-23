export function versionLabel(version) {
  const value = String(version ?? '').trim();
  return value ? `Version ${value}` : '';
}

export function trayTitle({ appName, version, status }) {
  const name = [appName, String(version ?? '').trim()].filter(Boolean).join(' ');
  return `${name}: ${status}`;
}
