import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SITE_ORIGIN = 'https://nerdvark.com';
export const SHARE_IMAGE = `${SITE_ORIGIN}/assets/share/nerdvark-share.png`;
export const SITE_UPDATED = '2026-12-23';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[char]));

const loadWindowScript = async (siteRoot, name) => {
  const code = await fs.readFile(path.join(siteRoot, name), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox, { filename: name });
  return sandbox.window;
};

export async function loadLibraryContent(siteRoot = SITE_ROOT) {
  const quick = (await loadWindowScript(siteRoot, 'quick-answers.js')).NERDVARK_QUICK_ANSWERS || {};
  const flows = (await loadWindowScript(siteRoot, 'guided-flows.js')).NERDVARK_GUIDED_FLOWS || {};
  const guides = (await loadWindowScript(siteRoot, 'key-guides.js')).NERDVARK_KEY_GUIDES || {};
  const faq = (await loadWindowScript(siteRoot, 'faq.js')).NERDVARK_FAQ || {};
  return { quick, flows, guides, faq };
}

const paragraphs = (text) => String(text || '')
  .split(/\n\s*\n/)
  .map((part) => part.trim())
  .filter(Boolean);

const paragraphHtml = (text) => paragraphs(text).map((part) => `<p>${escapeHtml(part)}</p>`).join('\n');

const flowHtml = (flow) => {
  if (!flow || !flow.steps || !flow.start) return '';
  const seen = new Set();
  const order = [];
  const visit = (id) => {
    if (!id || seen.has(id) || !flow.steps[id]) return;
    seen.add(id);
    order.push({ id, ...flow.steps[id] });
    const step = flow.steps[id];
    for (const choice of Array.isArray(step.choices) ? step.choices : []) visit(choice && choice.next);
    visit(step.next);
  };
  visit(flow.start);
  if (!order.length) return '';
  const steps = order.map((step) => {
    const parts = [`<p>${escapeHtml(step.text || '')}</p>`];
    if (step.note) parts.push(`<p class="answer-note">${escapeHtml(step.note)}</p>`);
    const links = (Array.isArray(step.links) ? step.links : [])
      .filter((link) => link && /^https:\/\//.test(link.url || ''))
      .map((link) => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label || link.url)}</a>`);
    if (links.length) parts.push(`<p class="answer-links">${links.join(' ')}</p>`);
    if (Array.isArray(step.choices) && step.choices.length) {
      parts.push(`<p class="answer-note">Choice: ${step.choices.map((choice) => escapeHtml(choice.label || '')).join(' / ')}</p>`);
    }
    if (step.action && step.action.label) parts.push(`<p class="answer-note">Button: ${escapeHtml(step.action.label)}</p>`);
    return `<li><p><strong>${escapeHtml(step.title || step.text || 'Step')}</strong></p>${parts.join('')}</li>`;
  }).join('\n');
  return `<section class="answer-section" aria-labelledby="flow-title"><h2 id="flow-title">${escapeHtml(flow.title || 'Step by step')}</h2><ol class="answer-steps">${steps}</ol></section>`;
};

const guideHtml = (guide, name) => {
  if (!guide) return '';
  const blocks = [];
  const add = (title, text, links) => {
    if (!text && !(links && links.length)) return;
    const linkHtml = (Array.isArray(links) ? links : [])
      .filter((link) => link && /^https:\/\//.test(link.url || ''))
      .map((link) => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label || link.url)}</a>`)
      .join(' ');
    blocks.push(`<div class="answer-guide-block"><h3>${escapeHtml(title)}</h3>${text ? `<p>${escapeHtml(text)}</p>` : ''}${linkHtml ? `<p class="answer-links">${linkHtml}</p>` : ''}</div>`);
  };
  add('Sign up', guide.signup && guide.signup.text, guide.signup && guide.signup.links);
  add('Create the key', guide.create && guide.create.text, guide.create && guide.create.links);
  add('What the key looks like', [guide.keyLooks && guide.keyLooks.example, guide.keyLooks && guide.keyLooks.text].filter(Boolean).join(' — '));
  if (guide.plan) add(`Is it free? ${guide.plan.badge || ''}`.trim(), [guide.plan.free, guide.plan.limit].filter(Boolean).join(' '));
  add('Where to paste it', guide.paste && guide.paste.text);
  if (!blocks.length) return '';
  return `<section class="answer-section" aria-labelledby="provider-title"><h2 id="provider-title">${escapeHtml(guide.name || name)} key setup</h2>${blocks.join('\n')}</section>`;
};

const THEME_SCRIPT = `<script>
    (function () {
      try {
        var s = JSON.parse(localStorage.getItem('nerdvark.settings.v1') || '{}');
        var t = s.theme || 'system';
        var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
        var r = document.documentElement;
        r.dataset.theme = dark ? 'dark' : 'light';
        r.dataset.accent = s.accent === 'contrast' ? 'contrast' : 'lime';
        r.dataset.text = ['sm', 'md', 'lg'].indexOf(s.textSize) >= 0 ? s.textSize : 'md';
        r.dataset.motion = s.reduceMotion ? 'reduce' : 'auto';
      } catch (e) {}
      document.documentElement.className = 'js';
    })();
  </script>`;

export function renderPageShell({
  title,
  description,
  canonicalPath,
  body
}) {
  const canonical = `${SITE_ORIGIN}${canonicalPath}`;
  return `<!DOCTYPE html>
<html lang="en" class="no-js">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} — Nerdvark</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="theme-color" content="#f3eee2">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <meta property="og:site_name" content="Nerdvark">
  <meta property="og:title" content="${escapeHtml(title)} — Nerdvark">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta property="og:image" content="${SHARE_IMAGE}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Nerdvark — Digs deeper. Shows its work.">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)} — Nerdvark">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${SHARE_IMAGE}">
  <meta name="twitter:image:alt" content="Nerdvark — Digs deeper. Shows its work.">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/assets/fonts/bricolage-grotesque-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/assets/fonts/jetbrains-mono-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/styles.css">
  ${THEME_SCRIPT}
</head>
<body class="answers-body has-chat-launcher">
  <a class="skip-link" href="#main">Skip to main content</a>
  <header class="site-header is-scrolled">
    <div class="container header-inner">
      <a class="brand" href="/" aria-label="Nerdvark, back to home">
        <span class="brand-word" aria-hidden="true">nerdvark</span>
        <span class="brand-mark" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-dig"></use></svg></span>
      </a>
      <div class="nav-menu">
        <nav class="nav-links" aria-label="Primary">
          <a href="/#method">Method</a>
          <a href="/answers/">Answers</a>
          <a href="/safety/">Safety</a>
        </nav>
        <button class="nav-cta" type="button" data-chat-open>
          Dig in <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-chat"></use></svg>
        </button>
      </div>
    </div>
  </header>
  <main id="main" class="answers-main">
    <div class="container">
${body}
    </div>
  </main>
  <footer class="site-footer">
    <div class="container">
      <div class="footer-top">
        <div>
          <a class="brand" href="/" aria-label="Nerdvark, back to home">
            <span class="brand-word" aria-hidden="true">nerdvark</span>
            <span class="brand-mark" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-dig"></use></svg></span>
          </a>
          <p class="footer-tagline">Digs deeper. Shows its work.</p>
        </div>
        <nav class="footer-links" aria-label="Footer">
          <a href="/">Home</a>
          <a href="/answers/">Answers</a>
          <a href="/safety/">Safety</a>
          <a href="/#faq">Questions</a>
          <button class="footer-link-btn" type="button" data-chat-open>Dig in</button>
        </nav>
      </div>
      <div class="footer-bottom">
        <span>© 2026 Nerdvark. Built with a method, not a mood.</span>
        <a href="/">Back to home ↑</a>
      </div>
    </div>
  </footer>
  <svg xmlns="http://www.w3.org/2000/svg" class="svg-sprite" aria-hidden="true" focusable="false">
    <symbol id="i-dig" viewBox="0 0 24 24"><path d="M5.5 7.5 12 14l6.5-6.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></symbol>
    <symbol id="i-chat" viewBox="0 0 24 24"><path d="M4 5.5h16v11H9.5L4 20V5.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
    <symbol id="i-arrow-right" viewBox="0 0 24 24"><path d="M4 12h15m-5.5-5.5L19 12l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>
    <symbol id="i-face" viewBox="0 0 64 64">
      <circle cx="32" cy="32" r="31" fill="#d6ff3f"/>
      <circle cx="32" cy="32" r="31" fill="none" stroke="#132018" stroke-width="2"/>
      <path d="M24 18c1.5-4.5 5-6.5 8.5-4.5 3-3.5 8-2 9 2.5" fill="none" stroke="#132018" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="23" cy="32" r="8.5" fill="#fffdf7" stroke="#132018" stroke-width="2.5"/>
      <circle cx="42" cy="32" r="8.5" fill="#fffdf7" stroke="#132018" stroke-width="2.5"/>
      <path d="M31.5 32h2" fill="none" stroke="#132018" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="24.5" cy="33" r="2" fill="#132018"/>
      <circle cx="40.5" cy="33" r="2" fill="#132018"/>
      <path d="M27 45c3 3 7 3 10 0" fill="none" stroke="#132018" stroke-width="2.5" stroke-linecap="round"/>
    </symbol>
  </svg>
  <script type="module" src="/app.js"></script>
</body>
</html>
`;
}

const guideAnswerText = (guide) => {
  const parts = [];
  if (guide.purpose) parts.push(guide.purpose);
  if (guide.signup && guide.signup.text) parts.push(guide.signup.text);
  if (guide.create && guide.create.text) parts.push(guide.create.text);
  const looks = [guide.keyLooks && guide.keyLooks.example, guide.keyLooks && guide.keyLooks.text].filter(Boolean).join(' — ');
  if (looks) parts.push(`What the key looks like: ${looks}`);
  if (guide.plan) parts.push([guide.plan.free, guide.plan.limit].filter(Boolean).join(' '));
  if (guide.paste && guide.paste.text) parts.push(guide.paste.text);
  return parts.filter(Boolean).join('\n\n');
};

export function buildAnswerLibrary({ quick, flows, guides, faq }) {
  const quickEntries = Array.isArray(quick.entries) ? quick.entries : [];
  const faqEntries = Array.isArray(faq.entries) ? faq.entries : [];
  const flowMap = flows.flows || {};
  const guideProviders = guides.providers || {};
  const pages = [];

  for (const entry of quickEntries) {
    if (!entry || typeof entry.id !== 'string' || !entry.question) continue;
    const flowId = entry.flow && flowMap[entry.flow] ? entry.flow : null;
    pages.push({
      slug: entry.id,
      group: 'answers',
      kind: flowId ? 'Free answer and guided steps' : 'Free answer',
      question: entry.question,
      short: entry.shortLabel || entry.question,
      description: `A free, built-in answer from Nerdvark: ${entry.question}`,
      answer: entry.answer,
      lead: entry.note || 'Built into this page. No account and no key needed.',
      links: Array.isArray(entry.links) ? entry.links : [],
      related: Array.isArray(entry.related) ? entry.related : [],
      flow: flowId ? flowMap[flowId] : null,
      guide: entry.id === 'where-gemini-key' ? { ...(guideProviders.gemini || {}), name: 'Gemini' } : null,
      updated: entry.updated || quick.updated || SITE_UPDATED
    });
  }

  for (const entry of faqEntries) {
    if (!entry || typeof entry.id !== 'string' || !entry.question) continue;
    pages.push({
      slug: entry.id,
      group: 'faq',
      kind: 'Common question',
      question: entry.question,
      short: entry.short || entry.question,
      description: entry.short || `Nerdvark answers: ${entry.question}`,
      answer: entry.answer,
      lead: 'A straight answer about how Nerdvark works.',
      links: [],
      related: Array.isArray(entry.related) ? entry.related : [],
      flow: null,
      guide: null,
      updated: entry.updated || faq.updated || SITE_UPDATED
    });
  }

  for (const [name, guide] of Object.entries(guideProviders)) {
    if (!guide || name === 'gemini') continue;
    const slug = `provider-${name}`;
    const label = guide.name || name;
    pages.push({
      slug,
      group: 'keys',
      kind: 'Key setup guide',
      question: `How do I set up a ${label} key?`,
      short: `${label} key setup`,
      description: `How to get, check and paste a ${label} key for Nerdvark.`,
      answer: '',
      lead: guide.purpose || '',
      links: [],
      related: ['paste-test-key', 'key-safe', 'where-gemini-key'],
      flow: null,
      guide: { ...guide, name: label },
      updated: guides.updated || SITE_UPDATED,
      isProvider: true
    });
  }

  const slugSet = new Set(pages.map((page) => page.slug));
  for (const page of pages) {
    page.related = page.related.filter((slug) => slug !== page.slug && slugSet.has(slug));
    if (typeof page.description === 'string' && page.description.length > 180) page.description = `${page.description.slice(0, 177).trimEnd()}…`;
  }

  const groups = {
    answers: pages.filter((page) => page.group === 'answers'),
    faq: pages.filter((page) => page.group === 'faq'),
    keys: pages.filter((page) => page.group === 'keys')
  };

  return { pages, pageBySlug: new Map(pages.map((page) => [page.slug, page])), groups };
}

// Static answer data shipped as /library.json for the chat's free step.
export function buildLibraryJson({ quick, guides, faq }) {
  const entries = [];
  for (const entry of Array.isArray(quick.entries) ? quick.entries : []) {
    if (!entry || typeof entry.id !== 'string' || !entry.question) continue;
    entries.push({
      id: entry.id,
      group: 'answers',
      question: entry.question,
      shortLabel: entry.shortLabel || entry.question,
      answer: entry.answer || '',
      keywords: Array.isArray(entry.keywords) ? entry.keywords : [],
      related: Array.isArray(entry.related) ? entry.related : [],
      links: Array.isArray(entry.links) ? entry.links : [],
      updated: entry.updated || quick.updated || SITE_UPDATED
    });
  }
  for (const entry of Array.isArray(faq.entries) ? faq.entries : []) {
    if (!entry || typeof entry.id !== 'string' || !entry.question) continue;
    entries.push({
      id: entry.id,
      group: 'faq',
      question: entry.question,
      shortLabel: entry.short || entry.question,
      answer: entry.answer || '',
      keywords: [],
      related: Array.isArray(entry.related) ? entry.related : [],
      links: [],
      updated: entry.updated || faq.updated || SITE_UPDATED
    });
  }
  const guideProviders = guides.providers || {};
  for (const [name, guide] of Object.entries(guideProviders)) {
    if (!guide || name === 'gemini') continue;
    const label = guide.name || name;
    const slug = `provider-${name}`;
    const keywords = [
      `${label} key`, `${label} api key`, `how to get ${label} key`, `set up ${label}`, `${label} key setup`, `${label} key guide`
    ];
    if (name === 'openai-compatible') {
      keywords.push('openai compatible', 'openai compatible key', 'custom endpoint', 'custom provider', 'generic openai', 'base url key', 'local model key');
    }
    entries.push({
      id: slug,
      group: 'keys',
      question: `How do I set up a ${label} key?`,
      shortLabel: `${label} key setup`,
      answer: guideAnswerText(guide),
      keywords,
      related: ['paste-test-key', 'key-safe', 'where-gemini-key'],
      links: [],
      updated: guides.updated || SITE_UPDATED,
      field: guide.field || name
    });
  }
  const ids = new Set(entries.map((entry) => entry.id));
  for (const entry of entries) entry.related = entry.related.filter((slug) => ids.has(slug) && slug !== entry.id);
  return { version: 1, updated: quick.updated || SITE_UPDATED, entries };
}

export function renderAnswerPage(page, pageBySlug) {
  const related = page.related.map((slug) => pageBySlug.get(slug)).filter(Boolean);
  const parts = [];
  parts.push(`<article class="answer-page">`);
  parts.push(`<p class="answer-kicker">${escapeHtml(page.kind)}</p>`);
  parts.push(`<h1>${escapeHtml(page.question)}</h1>`);
  if (page.lead) parts.push(`<p class="answer-lead">${escapeHtml(page.lead)}</p>`);
  if (page.answer) parts.push(`<div class="answer-body">${paragraphHtml(page.answer)}</div>`);
  if (page.guide) parts.push(guideHtml(page.guide, page.slug));
  if (page.flow) parts.push(flowHtml(page.flow));
  if (page.links && page.links.length) {
    const links = page.links
      .filter((link) => link && /^https:\/\//.test(link.url || ''))
      .map((link) => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label || link.url)}</a>`)
      .join(' ');
    if (links) parts.push(`<p class="answer-links">${links}</p>`);
  }
  if (page.updated) parts.push(`<p class="answer-updated">Checked: ${escapeHtml(page.updated)}</p>`);
  if (related.length) {
    parts.push(`<section class="answer-related" aria-labelledby="related-title"><h2 id="related-title">Related questions</h2><ul>`);
    for (const item of related) {
      parts.push(`<li><a href="/answers/${escapeHtml(item.slug)}/">${escapeHtml(item.question)}</a></li>`);
    }
    parts.push(`</ul></section>`);
  }
  parts.push(`<section class="answer-cta" aria-labelledby="ask-title"><h2 id="ask-title">Still have a question?</h2><p>Open the chat with this question ready to send — nothing is sent until you press Dig in.</p><a class="btn btn-primary answer-ask" href="/?ask=${encodeURIComponent(page.question)}">Ask Nerdvark <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-chat"></use></svg></a><p class="answer-cta-note"><a href="/answers/">Browse all answers</a></p></section>`);
  parts.push(`</article>`);
  return renderPageShell({
    title: page.question,
    description: page.description,
    canonicalPath: `/answers/${page.slug}/`,
    body: parts.join('\n')
  });
}

export function renderAnswersIndex(library) {
  const intro = `<section class="answers-hero"><p class="answer-kicker">Nerdvark library</p><h1>Answers you can browse.</h1><p class="answer-lead">Free guides and straight answers built into Nerdvark. Every page answers one question. Open any page and press “Ask Nerdvark” to carry the question into the chat.</p></section>`;
  const section = (title, note, items) => {
    if (!items.length) return '';
    const cards = items.map((page) => `<li><a class="answer-card" href="/answers/${escapeHtml(page.slug)}/"><span class="answer-card-kicker">${escapeHtml(page.kind)}</span><strong>${escapeHtml(page.question)}</strong><span class="answer-card-desc">${escapeHtml(page.short)}</span></a></li>`).join('\n');
    return `<section class="answers-group" aria-label="${escapeHtml(title)}"><div class="answers-group-head"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(note)}</p></div><ul class="answer-grid">${cards}</ul></section>`;
  };
  const body = [
    intro,
    section('Free answers and guides', 'Built into the page. No key, no account, no network call.', library.groups.answers),
    section('Common questions', 'How Nerdvark works, what it checks and what it will not do.', library.groups.faq),
    section('Key setup guides', 'How to get a key, what it costs and where it goes.', library.groups.keys)
  ].join('\n');
  return renderPageShell({
    title: 'Answers and guides',
    description: 'Browse free Nerdvark answers, guides and key setup help. Each page answers one question and links to the live chat.',
    canonicalPath: '/answers/',
    body
  });
}

export function buildSitemapXml(pages, extraPages = []) {
  const entries = [
    { loc: `${SITE_ORIGIN}/`, lastmod: SITE_UPDATED, priority: '1.0' },
    { loc: `${SITE_ORIGIN}/answers/`, lastmod: SITE_UPDATED, priority: '0.9' },
    ...pages.map((page) => ({ loc: `${SITE_ORIGIN}/answers/${page.slug}/`, lastmod: page.updated || SITE_UPDATED, priority: '0.8' })),
    ...extraPages.map((page) => ({ loc: `${SITE_ORIGIN}${page.path}`, lastmod: page.lastmod || SITE_UPDATED, priority: '0.6' }))
  ];
  const rows = entries.map((entry) => `  <url>\n    <loc>${escapeHtml(entry.loc)}</loc>\n    <lastmod>${escapeHtml(entry.lastmod)}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}

export async function writeAnswerLibrary({ root = SITE_ROOT, outDir, extraPages = [] }) {
  const content = await loadLibraryContent(root);
  const library = buildAnswerLibrary(content);
  const libraryJson = buildLibraryJson(content);
  const answersDir = path.join(outDir, 'answers');
  await fs.rm(answersDir, { recursive: true, force: true });
  await fs.mkdir(answersDir, { recursive: true });
  await fs.writeFile(path.join(answersDir, 'index.html'), renderAnswersIndex(library), 'utf8');
  for (const page of library.pages) {
    const dir = path.join(answersDir, page.slug);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'index.html'), renderAnswerPage(page, library.pageBySlug), 'utf8');
  }
  await fs.writeFile(path.join(outDir, 'library.json'), `${JSON.stringify(libraryJson, null, 2)}\n`, 'utf8');
  await fs.writeFile(path.join(outDir, 'sitemap.xml'), buildSitemapXml(library.pages, extraPages), 'utf8');
  return library;
}
