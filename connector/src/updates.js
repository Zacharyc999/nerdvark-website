export const UPDATE_REPO = 'Zacharyc999/nerdvark-website';
export const RELEASES_PAGE = `https://github.com/${UPDATE_REPO}/releases`;

export const isAllowedReleaseUrl = (raw) => {
  try {
    const url = new URL(String(raw || ''));
    return url.protocol === 'https:' && url.hostname === 'github.com' && url.pathname.startsWith(`/${UPDATE_REPO}/releases`);
  } catch {
    return false;
  }
};

const versionParts = (value) => String(value || '').trim().replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);

export const isNewerVersion = (latest, current) => {
  const a = versionParts(latest);
  const b = versionParts(current);
  for (let index = 0; index < 3; index += 1) {
    if ((a[index] || 0) > (b[index] || 0)) return true;
    if ((a[index] || 0) < (b[index] || 0)) return false;
  }
  return false;
};

export const pickAsset = (assets, platform = process.platform, arch = process.arch) => {
  if (!Array.isArray(assets)) return null;
  const names = assets
    .filter((asset) => asset && typeof asset.browser_download_url === 'string' && isAllowedReleaseUrl(asset.browser_download_url))
    .map((asset) => ({ name: String(asset.name || ''), url: asset.browser_download_url, lower: String(asset.name || '').toLowerCase() }));
  const preferArch = (list, token) => list.find((asset) => asset.lower.includes(token)) || null;
  const extensions = platform === 'win32'
    ? ['.exe']
    : platform === 'darwin'
      ? ['.dmg', '.zip']
      : ['.appimage', '.deb', '.tar.gz'];
  let found = null;
  for (const extension of extensions) {
    const matches = names.filter((asset) => asset.lower.endsWith(extension));
    if (!matches.length) continue;
    const archToken = arch === 'arm64' ? 'arm64' : 'x64';
    const byArch = preferArch(matches, archToken);
    found = byArch || matches[0];
    if (found) break;
  }
  return found ? { name: found.name, url: found.url } : null;
};

// Checks the latest GitHub release. No download starts here; the returned URL opens the asset in a browser.
export const checkForUpdates = async ({
  currentVersion,
  fetchImpl = globalThis.fetch,
  platform = process.platform,
  arch = process.arch,
  timeoutMs = 8000
} = {}) => {
  if (!currentVersion) return { ok: false, error: 'The app version is not available.' };
  let response;
  try {
    response = await fetchImpl(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Nerdvark-Connector' },
      signal: AbortSignal.timeout(Number(timeoutMs) > 0 ? Number(timeoutMs) : 8000)
    });
  } catch (error) {
    if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return { ok: false, error: 'Could not check for updates in time. Check your connection and try again.' };
    }
    return { ok: false, error: 'Could not check for updates. Check your connection and try again.' };
  }
  if (response.status === 404) {
    return { ok: true, available: false, currentVersion, latestVersion: '', message: 'No desktop releases have been published yet.', releaseUrl: RELEASES_PAGE, downloadUrl: RELEASES_PAGE };
  }
  if (!response.ok) return { ok: false, error: `Update check failed (HTTP ${response.status}). Try again later.` };
  let data;
  try {
    data = await response.json();
  } catch (error) {
    return { ok: false, error: 'The update service sent an unexpected answer.' };
  }
  const latestVersion = String(data?.tag_name || data?.name || '').trim().replace(/^v/i, '');
  if (!latestVersion || !/^[0-9]/.test(latestVersion)) return { ok: false, error: 'The latest release has no usable version tag.' };
  const available = isNewerVersion(latestVersion, currentVersion);
  const asset = available ? pickAsset(data?.assets, platform, arch) : null;
  const releaseUrl = isAllowedReleaseUrl(data?.html_url) ? data.html_url : RELEASES_PAGE;
  return {
    ok: true,
    available,
    currentVersion,
    latestVersion,
    releaseUrl,
    downloadUrl: asset ? asset.url : releaseUrl,
    assetName: asset ? asset.name : '',
    message: available
      ? `Version ${latestVersion} is ready. You have ${currentVersion}.`
      : `You have the latest version (${currentVersion}).`
  };
};
