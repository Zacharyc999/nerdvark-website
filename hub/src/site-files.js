import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const SITE_LIMITS = Object.freeze({
  maxUploadBytes: 25 * 1024 * 1024,
  maxUnpackedBytes: 25 * 1024 * 1024,
  maxFiles: 200,
  maxFileBytes: 10 * 1024 * 1024,
  maxCommitMessageChars: 300,
  previewTtlMs: 10 * 60 * 1000
});

// Root files that make up the public site. worker.js is copied to dist/_worker.js by the build.
export const SITE_ROOT_FILES = Object.freeze([
  '404.html',
  'app.js',
  'favicon.svg',
  'guided-flows.js',
  'index.html',
  'key-guides.js',
  'quick-answers.js',
  'robots.txt',
  'sitemap.xml',
  'styles.css',
  'worker.js'
]);

export const SITE_ALLOWED_PATHS_TEXT = `Root files: ${SITE_ROOT_FILES.join(', ')}. Other files must be inside assets/.`;

export const MAX_UPLOAD_BASE64_CHARS = Math.ceil(SITE_LIMITS.maxUploadBytes / 3) * 4;
// Base64 expands 25 MB to about 33.4 MB, plus a small JSON envelope.
export const SITE_UPLOAD_BODY_LIMIT = 36 * 1024 * 1024;

const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;
const BLOCKED_ROOT_DIRS = new Set(['.github', 'hub', 'hub-desktop', 'connector']);
const BLOCKED_ROOT_FILES = new Set(['freebuff-site.json', '.assetsignore', 'DEPLOYMENT.md']);
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

const fail = (statusCode, code, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.errorCode = code;
  error.userMessage = message;
  throw error;
};

export const decodeUploadBase64 = (value) => {
  if (typeof value !== 'string') {
    fail(400, 'invalid_upload', 'Choose a file or zip to upload.');
  }
  if (value.length > MAX_UPLOAD_BASE64_CHARS) {
    fail(413, 'upload_too_large', 'The upload must be 25 MB or smaller.');
  }
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    fail(400, 'invalid_upload', 'The uploaded file could not be read. Choose it again.');
  }
  const buffer = Buffer.from(value, 'base64');
  if (buffer.length > SITE_LIMITS.maxUploadBytes) {
    fail(413, 'upload_too_large', 'The upload must be 25 MB or smaller.');
  }
  return buffer;
};

const structuralPathCheck = (input) => {
  if (typeof input !== 'string' || input.length < 1 || input.length > 240) {
    fail(400, 'invalid_path', 'A file path in the upload was missing or too long.');
  }
  if (CONTROL_CHARS.test(input)) {
    fail(400, 'invalid_path', 'A file path in the upload contained unsupported control characters.');
  }
  if (input.includes('\\')) {
    fail(400, 'invalid_path', 'Paths in the upload cannot contain backslashes.');
  }
  if (input.startsWith('/') || /^[A-Za-z]:/.test(input)) {
    fail(400, 'invalid_path', 'Absolute paths and drive letters are not allowed in the upload.');
  }
  const segments = input.split('/');
  if (segments.some((segment) => segment.length === 0)) {
    fail(400, 'invalid_path', 'A file path in the upload had an empty part. Check the file or zip.');
  }
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    fail(400, 'invalid_path', 'Paths in the upload cannot contain . or .. segments.');
  }
  if (segments.some((segment) => segment.startsWith('.'))) {
    fail(400, 'blocked_path', 'Hidden files and folders are not allowed in site updates.');
  }
  if (segments.some((segment) => segment.endsWith(' ') || segment.endsWith('.'))) {
    fail(400, 'invalid_path', 'File and folder names cannot end with a space or a dot.');
  }
  return segments;
};

export const validateSitePath = (input) => {
  const path = typeof input === 'string' ? input : '';
  const segments = structuralPathCheck(path);
  const root = segments[0];
  const lowerRoot = root.toLowerCase();
  if (BLOCKED_ROOT_DIRS.has(root) || (segments.length > 1 && BLOCKED_ROOT_DIRS.has(lowerRoot))) {
    fail(400, 'blocked_path', `That path is blocked from site updates: ${path}`);
  }
  if (root === '.github' || lowerRoot === '.github' || lowerRoot.startsWith('package') && root.endsWith('.json')) {
    fail(400, 'blocked_path', `That path is blocked from site updates: ${path}`);
  }
  if (segments.length === 1) {
    if (BLOCKED_ROOT_FILES.has(root)) {
      fail(400, 'blocked_path', `That path is blocked from site updates: ${path}`);
    }
    if (lowerRoot.startsWith('package') && lowerRoot.endsWith('.json')) {
      fail(400, 'blocked_path', `That path is blocked from site updates: ${path}`);
    }
    if (lowerRoot.startsWith('wrangler')) {
      fail(400, 'blocked_path', `That path is blocked from site updates: ${path}`);
    }
    if (!SITE_ROOT_FILES.includes(path)) {
      fail(400, 'path_not_allowed', `That file is not on the site allowlist. ${SITE_ALLOWED_PATHS_TEXT}`);
    }
    return path;
  }
  if (segments[0] !== 'assets' || segments.length < 2) {
    fail(400, 'path_not_allowed', `That path is not on the site allowlist. Only assets/ can contain new files or subfolders. ${SITE_ALLOWED_PATHS_TEXT}`);
  }
  return path;
};

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
    }
    table[index] = value >>> 0;
  }
  return table;
})();

const crc32 = (buffer) => {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buffer) >>> 0;
  let crc = 0xFFFFFFFF;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
};

export const gitBlobSha = (buffer) => crypto.createHash('sha1')
  .update(`blob ${buffer.length}\0`)
  .update(buffer)
  .digest('hex');

const readZipEntries = (buffer) => {
  if (buffer.length < 22) {
    fail(400, 'invalid_zip', 'The zip file is not valid or is damaged.');
  }
  let eocd = -1;
  const stop = Math.max(0, buffer.length - 22 - 0xFFFF);
  for (let offset = buffer.length - 22; offset >= stop; offset -= 1) {
    if (buffer.readUInt32LE(offset) !== 0x06054B50) continue;
    const commentLength = buffer.readUInt16LE(offset + 20);
    if (offset + 22 + commentLength === buffer.length) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) fail(400, 'invalid_zip', 'The zip file is not valid or is damaged.');

  const diskNumber = buffer.readUInt16LE(eocd + 4);
  const centralDisk = buffer.readUInt16LE(eocd + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocd + 8);
  const entriesTotal = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entriesTotal) {
    fail(400, 'invalid_zip', 'Multi-part zip files are not supported. Upload one normal zip.');
  }
  if (entriesTotal === 0xFFFF || centralSize === 0xFFFFFFFF || centralOffset === 0xFFFFFFFF) {
    fail(400, 'invalid_zip', 'ZIP64 archives are not supported. Use a smaller or standard zip.');
  }
  if (entriesTotal === 0) fail(400, 'invalid_zip', 'The zip file is empty.');
  if (entriesTotal > 1000) {
    fail(400, 'too_many_files', `The upload can contain at most ${SITE_LIMITS.maxFiles} files.`);
  }
  if (centralOffset + centralSize > eocd) {
    fail(400, 'invalid_zip', 'The zip file is not valid or is damaged.');
  }

  const entries = [];
  let cursor = centralOffset;
  const centralEnd = centralOffset + centralSize;
  for (let index = 0; index < entriesTotal; index += 1) {
    if (cursor + 46 > centralEnd || buffer.readUInt32LE(cursor) !== 0x02014B50) {
      fail(400, 'invalid_zip', 'The zip file is not valid or is damaged.');
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const diskStart = buffer.readUInt16LE(cursor + 34);
    const externalAttributes = buffer.readUInt32LE(cursor + 38);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const recordEnd = cursor + 46 + nameLength + extraLength + commentLength;
    if (recordEnd > centralEnd) {
      fail(400, 'invalid_zip', 'The zip file is not valid or is damaged.');
    }
    if ((flags & 0x0001) || (flags & 0x0040) || method === 99) {
      fail(400, 'zip_encrypted', 'Encrypted or password-protected zips are not allowed. Remove the password and try again.');
    }
    if (diskStart !== 0) {
      fail(400, 'invalid_zip', 'Multi-part zip files are not supported. Upload one normal zip.');
    }
    if (compressedSize === 0xFFFFFFFF || uncompressedSize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) {
      fail(400, 'invalid_zip', 'ZIP64 archives are not supported. Use a smaller or standard zip.');
    }
    const extraStart = cursor + 46 + nameLength;
    const extraEnd = extraStart + extraLength;
    let extraCursor = extraStart;
    while (extraCursor + 4 <= extraEnd) {
      const headerId = buffer.readUInt16LE(extraCursor);
      const fieldLength = buffer.readUInt16LE(extraCursor + 2);
      if (headerId === 0x0001) {
        fail(400, 'invalid_zip', 'ZIP64 archives are not supported. Use a smaller or standard zip.');
      }
      extraCursor += 4 + fieldLength;
    }
    if (method !== 0 && method !== 8) {
      fail(400, 'invalid_zip', 'The zip uses a compression method that is not supported. Re-zip the files as a normal zip.');
    }
    const unixMode = (externalAttributes >>> 16) & 0xFFFF;
    if ((unixMode & 0o170000) === 0o120000) {
      fail(400, 'blocked_path', 'Zips with symbolic links are not allowed.');
    }
    let name;
    try {
      name = UTF8_DECODER.decode(buffer.subarray(cursor + 46, cursor + 46 + nameLength));
    } catch {
      fail(400, 'invalid_path', 'A file name in the zip was not valid UTF-8.');
    }
    const isDirectory = name.endsWith('/');
    if (!isDirectory) {
      structuralPathCheck(name);
    }
    if (!isDirectory) {
      entries.push({ name, flags, method, crc, compressedSize, uncompressedSize, localOffset });
    }
    cursor = recordEnd;
  }
  if (entries.length === 0) fail(400, 'invalid_zip', 'The zip file has no files.');
  return entries;
};

const unpackZip = (buffer) => {
  const entries = readZipEntries(buffer);
  const firstSegments = new Set(entries.map((entry) => (entry.name.includes('/') ? entry.name.split('/')[0] : null)));
  const onlyFirst = firstSegments.size === 1 ? [...firstSegments][0] : null;
  const wrapper = onlyFirst && onlyFirst !== 'assets' && !SITE_ROOT_FILES.includes(onlyFirst)
    ? `${onlyFirst}/`
    : '';

  const files = [];
  const seen = new Set();
  let declaredTotal = 0;
  for (const entry of entries) {
    const normalized = wrapper ? entry.name.slice(wrapper.length) : entry.name;
    validateSitePath(normalized);
    if (seen.has(normalized)) {
      fail(400, 'duplicate_path', `The zip contains the same file twice: ${normalized}`);
    }
    seen.add(normalized);
    if (entry.uncompressedSize > SITE_LIMITS.maxFileBytes) {
      fail(413, 'file_too_large', `Each file must be 10 MB or smaller: ${normalized}`);
    }
    declaredTotal += entry.uncompressedSize;
    if (declaredTotal > SITE_LIMITS.maxUnpackedBytes) {
      fail(413, 'upload_too_large', 'The unpacked files must be 25 MB or smaller in total.');
    }
    files.push({ ...entry, path: normalized });
  }
  if (files.length > SITE_LIMITS.maxFiles) {
    fail(400, 'too_many_files', `The upload can contain at most ${SITE_LIMITS.maxFiles} files.`);
  }

  let total = 0;
  const output = [];
  for (const entry of files) {
    if (entry.localOffset + 30 > buffer.length || buffer.readUInt32LE(entry.localOffset) !== 0x04034B50) {
      fail(400, 'invalid_zip', 'The zip file is not valid or is damaged.');
    }
    const localFlags = buffer.readUInt16LE(entry.localOffset + 6);
    if ((localFlags & 0x0001) || (localFlags & 0x0040)) {
      fail(400, 'zip_encrypted', 'Encrypted or password-protected zips are not allowed. Remove the password and try again.');
    }
    const localNameLength = buffer.readUInt16LE(entry.localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(entry.localOffset + 28);
    const dataStart = entry.localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > buffer.length) {
      fail(400, 'invalid_zip', 'The zip file is not valid or is damaged.');
    }
    const compressed = buffer.subarray(dataStart, dataEnd);
    let content;
    if (entry.method === 0) {
      if (entry.compressedSize !== entry.uncompressedSize) {
        fail(400, 'invalid_zip', `The zip entry ${entry.path} is damaged.`);
      }
      content = Buffer.from(compressed);
    } else {
      const remaining = SITE_LIMITS.maxUnpackedBytes - total;
      const maxOutput = Math.min(SITE_LIMITS.maxFileBytes, Math.max(0, remaining)) + 1;
      try {
        content = zlib.inflateRawSync(compressed, { maxOutputLength: maxOutput });
      } catch {
        fail(400, 'invalid_zip', `The zip entry ${entry.path} is damaged or is larger than the zip index says.`);
      }
    }
    if (content.length !== entry.uncompressedSize) {
      fail(400, 'invalid_zip', `The zip entry ${entry.path} is damaged or is larger than the zip index says.`);
    }
    if (content.length > SITE_LIMITS.maxFileBytes) {
      fail(413, 'file_too_large', `Each file must be 10 MB or smaller: ${entry.path}`);
    }
    total += content.length;
    if (total > SITE_LIMITS.maxUnpackedBytes) {
      fail(413, 'upload_too_large', 'The unpacked files must be 25 MB or smaller in total.');
    }
    if (crc32(content) !== entry.crc) {
      fail(400, 'invalid_zip', `The zip file is damaged (checksum mismatch for ${entry.path}).`);
    }
    output.push({ path: entry.path, content, size: content.length });
  }
  output.sort((left, right) => left.path.localeCompare(right.path));
  return { kind: 'zip', files: output };
};

export const parseSiteUpload = ({ filename, buffer }) => {
  if (!(buffer instanceof Buffer)) fail(400, 'invalid_upload', 'Choose a file or zip to upload.');
  if (buffer.length > SITE_LIMITS.maxUploadBytes) {
    fail(413, 'upload_too_large', 'The upload must be 25 MB or smaller.');
  }
  if (typeof filename !== 'string' || !filename || filename.length > 255 || CONTROL_CHARS.test(filename)) {
    fail(400, 'invalid_filename', 'Choose a file or zip to upload.');
  }
  if (/\.zip$/i.test(filename)) return unpackZip(buffer);

  structuralPathCheck(filename);
  validateSitePath(filename);
  if (buffer.length > SITE_LIMITS.maxFileBytes) {
    fail(413, 'file_too_large', 'Each file must be 10 MB or smaller.');
  }
  return {
    kind: 'file',
    files: [{ path: filename, content: Buffer.from(buffer), size: buffer.length }]
  };
};

export const validateCommitMessage = (raw) => {
  if (raw === undefined || raw === null || raw === '') return 'Update site files from Nerdvark Hub';
  if (typeof raw !== 'string') fail(400, 'invalid_commit_message', 'Enter a short commit message.');
  const message = raw.trim();
  if (!message) return 'Update site files from Nerdvark Hub';
  if (message.length > SITE_LIMITS.maxCommitMessageChars) {
    fail(400, 'invalid_commit_message', `Keep the commit message to ${SITE_LIMITS.maxCommitMessageChars} characters or fewer.`);
  }
  if (CONTROL_CHARS.test(message)) {
    fail(400, 'invalid_commit_message', 'The commit message contained unsupported control characters.');
  }
  return message;
};
