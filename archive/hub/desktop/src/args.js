export const QUIT_EXISTING_FLAG = '--quit-existing';

// True when a "Nerdvark Hub.exe --quit-existing" launch asks a running copy to
// quit cleanly. The installer uses this before it uninstalls the old version.
export function requestsQuitExisting(argv) {
  return Array.isArray(argv) && argv.includes(QUIT_EXISTING_FLAG);
}
