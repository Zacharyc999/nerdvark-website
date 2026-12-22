(function () {
  'use strict';

  // Browser folder mode. Files are read in this tab only. Nothing leaves the page until
  // findSnippets() picks a few short excerpts and the user presses Allow once.

  const TEXT_EXTENSIONS = /\.(txt|md|markdown|rst|csv|log)$/i;
  const MAX_FILES = 300;
  const MAX_DEPTH = 6;
  const MAX_FILE_BYTES = 65536;
  const MAX_SNIPPETS = 4;
  const MAX_SNIPPET_CHARS = 600;
  const MAX_TOTAL_CHARS = 1500;
  const STOP_WORDS = new Set([
    'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'any', 'can', 'had', 'her', 'was', 'one', 'our',
    'out', 'has', 'his', 'how', 'its', 'may', 'new', 'now', 'old', 'see', 'two', 'way', 'who', 'did', 'does',
    'what', 'when', 'where', 'which', 'while', 'with', 'from', 'that', 'this', 'these', 'those', 'there', 'their',
    'about', 'would', 'could', 'should', 'have', 'into', 'over', 'under', 'after', 'before', 'between', 'please',
    'tell', 'show', 'give', 'find', 'file', 'files', 'folder', 'notes', 'note', 'my', 'me', 'we', 'us', 'is', 'it',
    'to', 'of', 'in', 'on', 'at', 'by', 'or', 'if', 'as', 'be', 'do', 'an', 'a'
  ]);

  function supported() {
    return typeof window.showDirectoryPicker === 'function';
  }

  function safeLabel(label) {
    return label.replace(/[\\:]/g, '_').slice(0, 160);
  }

  async function collectFiles(dir, prefix, depth, state) {
    for await (const [name, handle] of dir.entries()) {
      if (state.files.length >= MAX_FILES) {
        state.truncated = true;
        break;
      }
      if (!name || name.startsWith('.')) continue;
      const label = prefix ? `${prefix}/${name}` : name;
      if (handle.kind === 'directory') {
        if (depth < MAX_DEPTH) await collectFiles(handle, label, depth + 1, state);
        continue;
      }
      if (handle.kind !== 'file' || !TEXT_EXTENSIONS.test(name)) {
        state.skipped += 1;
        continue;
      }
      try {
        const file = await handle.getFile();
        if (!file.size) {
          state.skipped += 1;
          continue;
        }
        const text = await file.slice(0, MAX_FILE_BYTES).text();
        if (text.includes('\u0000')) {
          state.skipped += 1;
          continue;
        }
        state.files.push({ file: safeLabel(label), text });
      } catch (error) {
        state.skipped += 1;
      }
    }
  }

  async function pickFolder() {
    if (!supported()) {
      throw new Error('Folder mode needs a browser with folder access, such as Chrome or Edge, on a secure page (HTTPS or localhost).');
    }
    let dir;
    try {
      dir = await window.showDirectoryPicker({ mode: 'read' });
    } catch (error) {
      if (error && error.name === 'AbortError') return null;
      throw new Error('Could not open that folder. Check the folder permissions and try again.');
    }
    const state = { files: [], skipped: 0, truncated: false };
    await collectFiles(dir, '', 1, state);
    return { name: dir.name || 'Selected folder', files: state.files, skipped: state.skipped, truncated: state.truncated };
  }

  function tokenize(question) {
    const words = String(question || '').toLowerCase().match(/[a-z0-9][a-z0-9_-]{2,}/g) || [];
    const terms = [];
    for (const word of words) {
      if (STOP_WORDS.has(word) || terms.includes(word)) continue;
      terms.push(word);
      if (terms.length >= 12) break;
    }
    return terms;
  }

  function cleanLine(line) {
    return String(line || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function lineScore(line, terms, phrase) {
    const lower = line.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (lower.includes(term)) score += 1;
    }
    if (phrase && phrase.length >= 8 && lower.includes(phrase)) score += 3;
    return score;
  }

  function trimSnippet(text, limit) {
    if (text.length <= limit) return text;
    return `${text.slice(0, Math.max(1, limit - 1)).trimEnd()}\u2026`;
  }

  function findSnippets(files, question) {
    if (!Array.isArray(files) || !files.length) return [];
    const terms = tokenize(question);
    if (!terms.length) return [];
    const phrase = String(question || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const ranked = [];

    for (const entry of files) {
      if (!entry || typeof entry.file !== 'string' || typeof entry.text !== 'string') continue;
      const lines = entry.text.split(/\r?\n/);
      const nameLower = entry.file.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (nameLower.includes(term)) score += 2;
      }
      const hits = [];
      for (let index = 0; index < lines.length; index += 1) {
        const hitScore = lineScore(lines[index], terms, phrase);
        if (hitScore > 0) {
          score += hitScore;
          hits.push({ index, score: hitScore });
        }
      }
      if (!hits.length || score <= 0) continue;
      hits.sort((a, b) => b.score - a.score || a.index - b.index);
      const best = hits[0].index;
      const from = Math.max(0, best - 2);
      const to = Math.min(lines.length, best + 5);
      const excerptLines = [];
      for (let index = from; index < to; index += 1) {
        const cleaned = cleanLine(lines[index]);
        if (cleaned) excerptLines.push(cleaned);
      }
      const text = trimSnippet(excerptLines.join('\n').trim(), MAX_SNIPPET_CHARS);
      if (!text) continue;
      ranked.push({ file: entry.file, text, score });
    }

    ranked.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
    const snippets = [];
    let total = 0;
    for (const item of ranked) {
      if (snippets.length >= MAX_SNIPPETS) break;
      const remaining = MAX_TOTAL_CHARS - total;
      if (remaining < 20) break;
      const text = trimSnippet(item.text, Math.min(MAX_SNIPPET_CHARS, remaining));
      if (!text) continue;
      snippets.push({ file: item.file, text });
      total += text.length;
    }
    return snippets;
  }

  window.NVLocalFolder = {
    supported: supported,
    pickFolder: pickFolder,
    findSnippets: findSnippets,
    MAX_FILES: MAX_FILES
  };
})();
