import crypto from 'node:crypto';

export const toBase64Url = (value) => Buffer.from(value).toString('base64url');
export const fromBase64Url = (value) => Buffer.from(String(value), 'base64url');

export const randomId = () => toBase64Url(crypto.randomBytes(16));
export const randomToken = (bytes = 32) => toBase64Url(crypto.randomBytes(bytes));
export const sha256Hex = (value) => crypto.createHash('sha256').update(value).digest('hex');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomCode = (length) => {
  let raw = '';
  for (let i = 0; i < length; i += 1) raw += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return raw;
};

export const generateRecoveryCode = () => randomCode(16).match(/.{1,4}/g).join('-');

export const normalizeRecoveryCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const hashRecoveryCode = (code) => sha256Hex(`nv-recovery-v1:${normalizeRecoveryCode(code)}`);

export const generateUserCode = () => {
  const raw = randomCode(8);
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
};

export const hashOwnerSetupCode = (code) => sha256Hex(`nv-owner-setup-v1:${String(code || '').trim()}`);

export const normalizeUserCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const isValidEd25519PublicKey = (value) => {
  if (typeof value !== 'string' || value.length < 32 || value.length > 200) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(value, 'base64url'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
};

export const snippetDigest = (snippet) => sha256Hex(JSON.stringify([snippet.file, snippet.text]));

export const localReplyDigest = (localReply) => sha256Hex(JSON.stringify([
  localReply.reply,
  localReply.model || '',
  Number(localReply.usage?.inputTokens) || 0,
  Number(localReply.usage?.outputTokens) || 0
]));

export const approvalSigningString = ({ requestId, deviceId, decision, expiresAt, snippets, localReply = null }) => {
  const parts = [
    requestId,
    deviceId,
    decision,
    expiresAt,
    snippets.map(snippetDigest)
  ];
  // A local model answer is covered by the signature only when it is present.
  if (localReply) parts.push(localReplyDigest(localReply));
  return JSON.stringify(parts);
};

export const verifyApprovalSignature = ({ publicKey, payload, signature }) => {
  if (typeof signature !== 'string' || signature.length < 40 || signature.length > 200) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(signature)) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64url'), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.from(approvalSigningString(payload)), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
};
