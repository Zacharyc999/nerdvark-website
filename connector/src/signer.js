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

export const localReplyDigest = (localReply) => crypto
  .createHash('sha256')
  .update(JSON.stringify([
    localReply.reply,
    localReply.model || '',
    Number(localReply.usage?.inputTokens) || 0,
    Number(localReply.usage?.outputTokens) || 0
  ]))
  .digest('hex');

export const approvalSigningString = ({ requestId, deviceId, decision, expiresAt, snippets, localReply = null }) => {
  const parts = [
    requestId,
    deviceId,
    decision,
    expiresAt,
    snippets.map(snippetDigest)
  ];
  // A local answer rides with an approval only when it is signed too.
  if (localReply) parts.push(localReplyDigest(localReply));
  return JSON.stringify(parts);
};

export const signApproval = ({ privateKeyPem, requestId, deviceId, decision, expiresAt, snippets, localReply = null }) => crypto
  .sign(null, Buffer.from(approvalSigningString({ requestId, deviceId, decision, expiresAt, snippets, localReply })), loadPrivateKey(privateKeyPem))
  .toString('base64url');
