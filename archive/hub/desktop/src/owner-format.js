import crypto from 'node:crypto';

// Pure helpers with no SQLite import: safe for the Electron main process.
// 192 bits of randomness: 48 hexadecimal characters.
export function generateOwnerSetupCode() {
  return crypto.randomBytes(24).toString('hex');
}

export function isOwnerSetupCodeFormat(code) {
  return typeof code === 'string' && /^[0-9a-f]{48}$/.test(code);
}
