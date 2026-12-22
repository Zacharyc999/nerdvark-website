import crypto from 'node:crypto';

export const generateDeviceKeys = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
  };
};

export const loadPrivateKey = (privateKeyPem) => crypto.createPrivateKey({ key: privateKeyPem, format: 'pem', type: 'pkcs8' });

export const derivePublicKey = (privateKeyPem) => crypto
  .createPublicKey(loadPrivateKey(privateKeyPem))
  .export({ format: 'der', type: 'spki' })
  .toString('base64url');

export const snippetDigest = (snippet) => crypto
  .createHash('sha256')
  .update(JSON.stringify([snippet.file, snippet.text]))
  .digest('hex');

export const approvalSigningString = ({ requestId, deviceId, decision, expiresAt, snippets }) => JSON.stringify([
  requestId,
  deviceId,
  decision,
  expiresAt,
  snippets.map(snippetDigest)
]);

export const signApproval = ({ privateKeyPem, requestId, deviceId, decision, expiresAt, snippets }) => crypto
  .sign(null, Buffer.from(approvalSigningString({ requestId, deviceId, decision, expiresAt, snippets })), loadPrivateKey(privateKeyPem))
  .toString('base64url');
