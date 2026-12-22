import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SITE_ORIGIN = 'https://nerdvark.com';
export const SHARE_IMAGE = `${SITE_ORIGIN}/assets/share/nerdvark-share.png`;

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

export function renderPageShell({
  title,
  description,
  canonicalPath,
  body,
  lastmod = '2026-12-22',
  includeChatScripts = false
}) {
  const canonical = `${SITE_ORIGIN}${canonicalPath}`;
  const scripts = includeChatScripts
    ? `\n  <script src="/key-guides.js" defer></script>\n  <script src="/quick-answers.js" defer></script>\n  <script src="/guided-flows.js" defer></script>\n  <script src="/app.js" defer></script>`
    : '';
  return `<!DOCTYPE html>
<html lang="en" class="no-js">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} — Nerdvark</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="theme-color" content="#f3eee2">
  <meta name="color-scheme" content="light">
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
  <link rel="stylesheet" href="/styles.css">
  <script>document.documentElement.className = 'js';</script>
</head>
<body class="answers-body">
  <a class="skip-link" href="#main">Skip to main content</a>
  <header class="site-header is-scrolled">
    <div class="container header-inner">
      <a class="brand" href="/" aria-label="Nerdvark, back to home">
        <span class="brand-word" aria-hidden="true">nerdvark</span>
        <span class="brand-mark" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-dig"></use></svg></span>
      </a>
      <nav class="nav-links" aria-label="Primary">
        <a href="/answers/">Answers</a>
        <a href="/#method">Method</a>
        <a href="/safety/">Safety</a>
        <a href="/?ask=${encodeURIComponent('What is Nerdvark?')}">Ask Nerdvark</a>
      </nav>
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
        </nav>
      </div>
      <div class="footer-bottom">
        <span>© 2026 Nerdvark. Built with a method, not a mood.</span>
        <a href="/">Back to home ↑</a>
      </div>
    </div>
  </footer>
  <svg xmlns="http://www.w3.org/2000/svg" class="svg-sprite" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden">
    <symbol id="i-dig" viewBox="0 0 24 24"><path d="M5.5 7.5 12 14l6.5-6.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></symbol>
    <symbol id="i-chat" viewBox="0 0 24 24"><path d="M4 5.5h16v11H9.5L4 20V5.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
    <symbol id="i-arrow-right" viewBox="0 0 24 24"><path d="M4 12h15m-5.5-5.5L19 12l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>
  </svg>${scripts}
</body>
</html>
`;
}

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
      guide: entry.id === 'where-gemini-key' ? { name: 'Gemini', ...(guideProviders.gemini || {}) } : null,
      updated: entry.updated || quick.updated || '2026-12-22'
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
      updated: entry.updated || faq.updated || '2026-12-22'
    });
  }

  for (const [name, guide] of Object.entries(guideProviders)) {
    if (!guide || name === 'gemini') continue;
    const slug = `provider-${name}`;
    pages.push({
      slug,
      group: 'keys',
      kind: 'Key setup guide',
      question: `How do I set up a ${guide.name || name} key?`,
      short: `${guide.name || name} key setup`,
      description: `How to get, check and paste a ${guide.name || name} key for Nerdvark.`,
      answer: '',
      lead: guide.purpose || '',
      links: [],
      related: ['paste-test-key', 'key-safe', ...(name === 'freebuff' ? ['is-site-free'] : ['where-gemini-key'])],
      flow: null,
      guide: { name: guide.name || name, ...guide },
      updated: guides.updated || '2026-12-22',
      isProvider: true
    });
  }

  const slugSet = new Set(pages.map((page) => page.slug));
  const pageBySlug = new Map(pages.map((page) => [page.slug, page]));
  for (const page of pages) {
    page.related = page.related.filter((slug) => slug !== page.slug && slugSet.has(slug));
  }

  const sortedForIndex = {
    answers: pages.filter((page) => page.group === 'answers'),
    faq: pages.filter((page) => page.group === 'faq'),
    keys: pages.filter((page) => page.group === 'keys')
  };

  return { pages, pageBySlug, groups: sortedForIndex };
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
  parts.push(`<section class="answer-cta" aria-labelledby="ask-title"><h2 id="ask-title">Still have a question?</h2><p>Ask Nerdvark in the live chat. Your question opens ready to send — nothing is sent until you press Dig in.</p><a class="btn btn-primary answer-ask" href="/?ask=${encodeURIComponent(page.question)}">Ask Nerdvark <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-chat"></use></svg></a><p class="answer-cta-note"><a href="/answers/">Browse all answers</a></p></section>`);
  parts.push(`</article>`);
  return renderPageShell({
    title: page.question,
    description: page.description,
    canonicalPath: `/answers/${page.slug}/`,
    body: parts.join('\n'),
    lastmod: page.updated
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
    { loc: `${SITE_ORIGIN}/`, lastmod: '2026-12-22', priority: '1.0' },
    { loc: `${SITE_ORIGIN}/answers/`, lastmod: '2026-12-22', priority: '0.9' },
    ...pages.map((page) => ({ loc: `${SITE_ORIGIN}/answers/${page.slug}/`, lastmod: page.updated, priority: '0.8' })),
    ...extraPages.map((page) => ({ loc: `${SITE_ORIGIN}${page.path}`, lastmod: page.lastmod || '2026-12-22', priority: '0.6' }))
  ];
  const rows = entries.map((entry) => `  <url>\n    <loc>${escapeHtml(entry.loc)}</loc>\n    <lastmod>${escapeHtml(entry.lastmod)}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}

export async function writeAnswerLibrary({ root = SITE_ROOT, outDir, extraPages = [] }) {
  const content = await loadLibraryContent(root);
  const library = buildAnswerLibrary(content);
  const answersDir = path.join(outDir, 'answers');
  await fs.rm(answersDir, { recursive: true, force: true });
  await fs.mkdir(answersDir, { recursive: true });
  await fs.writeFile(path.join(answersDir, 'index.html'), renderAnswersIndex(library), 'utf8');
  for (const page of library.pages) {
    const dir = path.join(answersDir, page.slug);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'index.html'), renderAnswerPage(page, library.pageBySlug), 'utf8');
  }
  await fs.writeFile(path.join(outDir, 'sitemap.xml'), buildSitemapXml(library.pages, extraPages), 'utf8');
  return library;
}
