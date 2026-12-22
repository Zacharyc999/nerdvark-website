import fs from 'node:fs/promises';
import path from 'node:path';

export const ALLOWED_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.rst', '.csv', '.log']);
export const MAX_SNIPPETS = 4;
export const MAX_SNIPPET_CHARS = 600;
export const MAX_TOTAL_SNIPPET_CHARS = 1500;
export const MAX_SNIPPET_FILES = 3;

export const DEFAULT_LIMITS = Object.freeze({
  maxFiles: 2000,
  maxTotalBytes: 20 * 1024 * 1024,
  maxFileBytes: 1024 * 1024,
  maxDirectoryEntries: 20000,
  maxDepth: 12
});

const BLOCKED_DIRECTORIES = new Set([
  'node_modules', 'venv', '__pycache__', 'secrets', 'credentials',
  '.git', '.svn', '.hg', '.ssh', '.gnupg', '.aws', '.azure',
  'system volume information', '$recycle.bin'
]);

const BLOCKED_FILE_NAMES = new Set([
  'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', 'authorized_keys', 'known_hosts',
  '.netrc', '.npmrc', '.pypirc', 'credentials', 'secrets'
]);

const BLOCKED_FILE_STEM = /^(?:passwords?|passwd|secrets?|credentials?|tokens?|api[-_ ]?keys?|private[-_ ]?keys?)$/i;

const STOPWORDS = new Set([
  'a', 'about', 'after', 'again', 'against', 'all', 'also', 'am', 'an', 'and', 'any', 'anything', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'between', 'both', 'but', 'by', 'can', 'could', 'did', 'do', 'does',
  'doing', 'done', 'down', 'during', 'each', 'few', 'file', 'files', 'folder', 'for', 'from', 'further', 'had',
  'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his', 'how', 'i', 'if',
  'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'many', 'me', 'mention', 'mentioned', 'more', 'most',
  'much', 'must', 'my', 'myself', 'no', 'nor', 'note', 'notes', 'now', 'of', 'off', 'on', 'once', 'one',
  'only', 'or', 'other', 'our', 'ours', 'ourselves', 'out', 'over', 'own', 'please', 'said', 'same', 'say',
  'says', 'she', 'should', 'show',
  'so', 'some', 'something', 'such', 'summarize', 'summary', 'tell', 'than', 'that', 'the', 'their', 'theirs',
  'them', 'themselves', 'then', 'there', 'these', 'they', 'thing', 'things', 'this', 'those', 'through', 'to',
  'too', 'under', 'until', 'up', 'us', 'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while',
  'who', 'whom', 'why', 'will', 'with', 'would', 'you', 'your', 'yours', 'yourself', 'yourselves', 'document',
  'documents', 'computer', 'according', 'find', 'found', 'write', 'written'
]);

// ---------- Folder guard ----------

export async function resolveAllowedFolder(folder) {
  if (typeof folder !== 'string' || folder.trim().length === 0) {
    throw new Error('Choose one allowed folder first.');
  }
  const resolved = path.resolve(folder.trim());
  let real;
  try {
    real = await fs.realpath(resolved);
  } catch {
    throw new Error('That folder was not found. Choose a folder that exists and can be read.');
  }
  let stats;
  try {
    stats = await fs.stat(real);
  } catch {
    throw new Error('That folder cannot be read. Choose another folder or check its permissions.');
  }
  if (!stats.isDirectory()) throw new Error('The allowed path must be a folder, not a file.');
  return real;
}

const isBlockedDirectoryName = (name) => name.startsWith('.') || BLOCKED_DIRECTORIES.has(name.toLowerCase());

const isBlockedFileName = (name) => {
  const lower = name.toLowerCase();
  if (name.startsWith('.')) return true;
  if (BLOCKED_FILE_NAMES.has(lower)) return true;
  const stem = name.replace(/\.[^.]+$/, '');
  return BLOCKED_FILE_STEM.test(stem);
};

// ---------- Redaction ----------

const SECRET_KEY_WORDS = '(?:[A-Za-z0-9_]+[_-])?(?:pass(?:word|wd|phrase)?|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?key|client[_-]?secret|private[_-]?key|auth[_-]?token)';
const QUOTED_SECRET = new RegExp(`\\b(${SECRET_KEY_WORDS})\\b(\\s*[:=]\\s*)(["'])([^\\n]*?)\\3`, 'gi');
const BARE_SECRET = new RegExp(`\\b(${SECRET_KEY_WORDS})\\b(\\s*[:=]\\s*)([^\\s"'\`,;]+)`, 'gi');
const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g;

export function redactSecrets(input) {
  let text = String(input);
  text = text.replace(PRIVATE_KEY_BLOCK, '[redacted private key]');
  text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted token]');
  text = text.replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g, '[redacted key]');
  text = text.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[redacted token]');
  text = text.replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted token]');
  text = text.replace(/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted token]');
  text = text.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted key]');
  text = text.replace(/\bAQ\.[0-9A-Za-z_.~-]{20,}/g, '[redacted key]');
  text = text.replace(/\bAKIA[0-9A-Z]{16}\b/g, '[redacted key]');
  text = text.replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (match) => `${match.split(/\s+/)[0]} [redacted]`);
  text = text.replace(QUOTED_SECRET, '$1$2$3[redacted]$3');
  text = text.replace(BARE_SECRET, '$1$2[redacted]');
  text = text.replace(/(?<!\d)(?:\d[ -]?){13,19}\d(?!\d)/g, '[redacted number]');
  return text;
}

// ---------- Query terms and scoring ----------

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function extractTerms(question) {
  const tokens = String(question || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const terms = [];
  for (const token of tokens) {
    if (token.length < 2 || STOPWORDS.has(token)) continue;
    if (!terms.includes(token)) terms.push(token);
    if (terms.length >= 12) break;
  }
  return terms;
}

function stemVariants(term) {
  const variants = new Set([term]);
  const add = (value) => {
    if (value.length >= 3) variants.add(value);
  };
  add(term);
  if (term.endsWith('ies') && term.length > 4) add(`${term.slice(0, -3)}y`);
  if (term.endsWith('es') && term.length > 4) add(term.slice(0, -2));
  if (term.endsWith('s') && term.length > 3) add(term.slice(0, -1));
  if (term.endsWith('ing') && term.length > 5) add(term.slice(0, -3));
  if (term.endsWith('ed') && term.length > 4) add(term.slice(0, -2));
  for (const value of [...variants]) {
    if (value.endsWith('ing') && value.length > 5) add(value.slice(0, -3));
    if (value.endsWith('e') && value.length >= 6) add(value.slice(0, -1));
  }
  return [...variants];
}

function buildMatchers(question) {
  return extractTerms(question).map((term) => ({
    term,
    variants: stemVariants(term).map((variant) => ({
      variant,
      strong: variant === term,
      regex: variant.length >= 4
        ? new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(variant)}`, 'u')
        : new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(variant)}(?![\\p{L}\\p{N}])`, 'u')
    }))
  }));
}

function scoreLine(lineLower, matchers) {
  let score = 0;
  let strong = 0;
  let matchedCount = 0;
  for (const matcher of matchers) {
    let best = 0;
    for (const variant of matcher.variants) {
      if (variant.regex.test(lineLower)) {
        if (variant.strong) {
          best = 2;
          break;
        }
        best = Math.max(best, 1);
      }
    }
    if (best > 0) {
      score += best;
      matchedCount += 1;
      if (best === 2) strong += 1;
    }
  }
  return { score, strong, matchedCount };
}

function findFirstMatch(lower, matchers) {
  let first = -1;
  for (const matcher of matchers) {
    for (const variant of matcher.variants) {
      const match = variant.regex.exec(lower);
      if (match) {
        const index = match.index + match[1].length;
        if (first < 0 || index < first) first = index;
      }
    }
  }
  return first;
}

function clipAround(text, matchers, maxLen) {
  if (text.length <= maxLen) return text;
  const first = findFirstMatch(text.toLowerCase(), matchers);
  if (first < 0) return `${text.slice(0, maxLen - 1).trimEnd()}\u2026`;
  const budget = maxLen - 2;
  let start = Math.max(0, first - Math.floor(budget / 3));
  let end = Math.min(text.length, start + budget);
  if (end - start < budget) start = Math.max(0, end - budget);
  const prefix = start > 0 ? '\u2026' : '';
  const suffix = end < text.length ? '\u2026' : '';
  const available = maxLen - prefix.length - suffix.length;
  const body = text.slice(start, start + available).trim();
  return `${prefix}${body}${suffix}`;
}

// ---------- Folder walk ----------

async function collectCandidateFiles(root, limits, stats) {
  const files = [];
  const rootPrefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;

  async function walk(absDir, relDir, depth) {
    if (depth > limits.maxDepth) return;
    let entries;
    try {
      entries = await fs.readdir(absDir, { withFileTypes: true });
    } catch {
      stats.errors += 1;
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (stats.entriesVisited >= limits.maxDirectoryEntries) {
        stats.hitEntryLimit = true;
        return;
      }
      stats.entriesVisited += 1;
      const name = entry.name;
      const absPath = path.join(absDir, name);
      const relPath = relDir ? `${relDir}/${name}` : name;
      if (entry.isSymbolicLink()) {
        stats.skippedBlocked += 1;
        continue;
      }
      if (entry.isDirectory()) {
        if (isBlockedDirectoryName(name)) {
          stats.skippedBlocked += 1;
          continue;
        }
        await walk(absPath, relPath, depth + 1);
        if (stats.hitEntryLimit) return;
        continue;
      }
      if (!entry.isFile()) continue;
      if (isBlockedFileName(name)) {
        stats.skippedBlocked += 1;
        continue;
      }
      if (!ALLOWED_EXTENSIONS.has(path.extname(name).toLowerCase())) continue;
      if (files.length >= limits.maxFiles) {
        stats.hitFileLimit = true;
        return;
      }
      let real;
      try {
        real = await fs.realpath(absPath);
      } catch {
        stats.errors += 1;
        continue;
      }
      if (!real.startsWith(rootPrefix)) {
        stats.skippedBlocked += 1;
        continue;
      }
      files.push({ absPath: real, relPath, size: entry.isFile() ? undefined : 0 });
    }
  }

  await walk(root, '', 0);
  return files;
}

const toLimit = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
};

// ---------- Public local search ----------

export async function searchFolder({ folder, question, limits: limitOverrides } = {}) {
  const root = await resolveAllowedFolder(folder);
  const limits = {
    maxFiles: toLimit(limitOverrides?.maxFiles, DEFAULT_LIMITS.maxFiles),
    maxTotalBytes: toLimit(limitOverrides?.maxTotalBytes, DEFAULT_LIMITS.maxTotalBytes),
    maxFileBytes: toLimit(limitOverrides?.maxFileBytes, DEFAULT_LIMITS.maxFileBytes),
    maxDirectoryEntries: toLimit(limitOverrides?.maxDirectoryEntries, DEFAULT_LIMITS.maxDirectoryEntries),
    maxDepth: toLimit(limitOverrides?.maxDepth, DEFAULT_LIMITS.maxDepth)
  };
  const stats = {
    filesConsidered: 0,
    filesScanned: 0,
    bytesRead: 0,
    entriesVisited: 0,
    skippedLarge: 0,
    skippedBinary: 0,
    skippedBlocked: 0,
    errors: 0,
    hitFileLimit: false,
    hitByteLimit: false,
    hitEntryLimit: false,
    truncated: false,
    terms: 0
  };
  const matchers = buildMatchers(question);
  stats.terms = matchers.length;
  if (matchers.length === 0) return { snippets: [], stats };

  const files = await collectCandidateFiles(root, limits, stats);
  stats.filesConsidered = files.length;
  if (files.length === 0) {
    stats.truncated = stats.hitFileLimit || stats.hitByteLimit || stats.hitEntryLimit;
    return { snippets: [], stats };
  }

  const fileRecords = [];
  for (const file of files) {
    let stat;
    try {
      stat = await fs.lstat(file.absPath);
    } catch {
      stats.errors += 1;
      continue;
    }
    if (!stat.isFile() || stat.isSymbolicLink()) {
      stats.skippedBlocked += 1;
      continue;
    }
    if (stat.size === 0) continue;
    if (stat.size > limits.maxFileBytes) {
      stats.skippedLarge += 1;
      continue;
    }
    if (stats.bytesRead + stat.size > limits.maxTotalBytes) {
      stats.hitByteLimit = true;
      break;
    }
    let buffer;
    try {
      buffer = await fs.readFile(file.absPath);
    } catch {
      stats.errors += 1;
      continue;
    }
    stats.bytesRead += buffer.length;
    stats.filesScanned += 1;
    if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) {
      stats.skippedBinary += 1;
      continue;
    }
    let text = buffer.toString('utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    // Remove whole private-key blocks before line splitting so no key body line can become a snippet.
    text = text.replace(PRIVATE_KEY_BLOCK, '[redacted private key]');
    const replacements = (text.match(/\uFFFD/g) || []).length;
    if (replacements > Math.max(4, text.length * 0.02)) {
      stats.skippedBinary += 1;
      continue;
    }

    const lines = text.split(/\r\n|\n|\r/);
    const hits = [];
    for (let index = 0; index < lines.length; index += 1) {
      const raw = lines[index];
      if (!raw || !raw.trim()) continue;
      const scored = scoreLine(raw.toLowerCase(), matchers);
      if (scored.score <= 0) continue;
      hits.push({
        lineNumber: index + 1,
        text: raw,
        score: scored.score,
        strong: scored.strong,
        matchedCount: scored.matchedCount
      });
    }
    if (hits.length === 0) continue;
    hits.sort((a, b) => b.score - a.score || b.strong - a.strong || a.lineNumber - b.lineNumber);
    const top = hits.slice(0, 8);
    fileRecords.push({
      file: file.relPath,
      score: top[0].score + top[0].matchedCount * 2,
      hits: top
    });
  }
  stats.truncated = stats.hitFileLimit || stats.hitByteLimit || stats.hitEntryLimit;
  if (fileRecords.length === 0) return { snippets: [], stats };

  fileRecords.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  const selectedFiles = fileRecords.slice(0, MAX_SNIPPET_FILES);
  const snippets = [];
  const seen = new Set();
  let totalChars = 0;

  const tryAdd = (record, hit) => {
    if (snippets.length >= MAX_SNIPPETS) return false;
    const cleaned = hit.text.replace(/\s+/g, ' ').trim();
    if (!cleaned) return false;
    const redacted = redactSecrets(cleaned);
    const clipped = clipAround(redacted, matchers, MAX_SNIPPET_CHARS).trim();
    if (!clipped) return false;
    const key = `${record.file}\u0000${clipped}`;
    if (seen.has(key)) return false;
    if (totalChars + clipped.length > MAX_TOTAL_SNIPPET_CHARS) return false;
    seen.add(key);
    totalChars += clipped.length;
    snippets.push({ file: record.file, text: clipped });
    return true;
  };

  // One best snippet per file first (up to 3 files), then fill remaining slots by score.
  for (const record of selectedFiles) {
    if (snippets.length >= MAX_SNIPPETS) break;
    if (record.hits[0]) tryAdd(record, record.hits[0]);
  }
  const remaining = [];
  for (const record of selectedFiles) {
    for (let index = 1; index < record.hits.length; index += 1) remaining.push({ record, hit: record.hits[index] });
  }
  remaining.sort((a, b) => b.hit.score - a.hit.score || a.record.file.localeCompare(b.record.file) || a.hit.lineNumber - b.hit.lineNumber);
  for (const item of remaining) {
    if (snippets.length >= MAX_SNIPPETS) break;
    tryAdd(item.record, item.hit);
  }

  return { snippets, stats };
}
