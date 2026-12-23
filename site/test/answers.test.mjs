import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSite } from '../scripts/build-site.mjs';
import { matchLibrary } from '../src/chat-core.js';
import {
  SITE_ORIGIN,
  buildAnswerLibrary,
  buildLibraryJson,
  buildSitemapXml,
  loadLibraryContent,
  renderAnswerPage,
  renderAnswersIndex
} from '../scripts/generate-answers.mjs';

const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nerdvark-answers-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
};

const htmlText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const paragraphsFromHtml = (html) => [...html.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)]
  .map((match) => htmlText(match[1]))
  .filter(Boolean);

const countMatches = (text, pattern) => (text.match(pattern) || []).length;

test('answer library builds 75 unique question pages: 58 quick answers, 5 FAQs and 12 provider guides', async () => {
  const content = await loadLibraryContent(SITE_ROOT);
  const library = buildAnswerLibrary(content);
  assert.equal(library.pages.length, 75, '58 free answers + 5 FAQs + 12 remaining provider guides');
  assert.equal(library.groups.answers.length, 58);
  assert.equal(library.groups.faq.length, 5);
  assert.equal(library.groups.keys.length, 12);

  const slugs = library.pages.map((page) => page.slug);
  assert.equal(new Set(slugs).size, slugs.length, 'slugs are unique');
  const questions = library.pages.map((page) => page.question.toLowerCase());
  assert.equal(new Set(questions).size, questions.length, 'questions are unique');

  const gemini = library.pageBySlug.get('where-gemini-key');
  assert.equal(gemini.flow && gemini.flow.start, 'have-key', 'Gemini flow is merged into its answer page');
  assert.equal(gemini.guide && gemini.guide.name, 'Gemini', 'Gemini provider guide is merged into its answer page');
  assert.equal(library.pageBySlug.has('provider-gemini'), false, 'no duplicate Gemini provider page');
  assert.equal(library.pageBySlug.has('provider-openai-compatible'), true, 'generic OpenAI-compatible provider guide exists');
  for (const id of ['provider-groq', 'provider-openrouter', 'provider-anthropic', 'provider-openai', 'provider-mistral', 'provider-deepseek', 'provider-xai', 'provider-together', 'provider-cerebras', 'provider-cohere', 'provider-perplexity']) {
    assert.equal(library.pageBySlug.has(id), true, `${id} guide exists`);
  }

  const flowPages = library.pages.filter((page) => page.flow);
  assert.equal(flowPages.length, 4, 'all four guided flows live on answer pages');
  assert.equal(new Set(flowPages.map((page) => page.flow.title)).size, 4, 'each guided flow appears once');
  for (const page of library.pages) {
    for (const related of page.related) {
      assert.ok(library.pageBySlug.has(related), `${page.slug} related link resolves: ${related}`);
      assert.notEqual(related, page.slug, 'no self related link');
    }
    assert.ok(page.description && page.description.length <= 180, `${page.slug} has a short description`);
  }

  // Every page also has searchable static chat data in library.json.
  const data = buildLibraryJson(content);
  assert.equal(data.entries.length, 75);
  assert.deepEqual(data.entries.map((entry) => entry.id), slugs);
  for (const entry of data.entries) {
    assert.ok(entry.question && entry.answer && entry.answer.length > 60, `${entry.id} has an answer for the chat`);
    assert.ok(Array.isArray(entry.related));
  }
  assert.equal(data.entries.some((entry) => /freebuff|hub\.nerdvark/i.test(`${entry.id} ${entry.answer}`)), false, 'no Freebuff or Hub copy remains');
});

test('free library matches common questions to the new static answers and leaves other layers alone', async () => {
  const content = await loadLibraryContent(SITE_ROOT);
  const data = buildLibraryJson(content);
  const cases = [
    ['How many ounces are in a cup?', 'ounces-in-a-cup'],
    ['how many oz in a cup', 'ounces-in-a-cup'],
    ['how many cups in a quart', 'cups-in-a-quart'],
    ['how many tablespoons in a cup', 'tablespoons-in-a-cup'],
    ['how many grams in an ounce', 'grams-in-an-ounce'],
    ['how many steps in a mile', 'steps-in-a-mile'],
    ['how many hours of sleep do i need', 'hours-of-sleep-needed'],
    ['how to take a screenshot on windows', 'screenshot-windows'],
    ['how to take a screenshot on iphone', 'screenshot-iphone'],
    ['how to clear my browser cache', 'clear-browser-cache'],
    ['how long to boil eggs', 'boil-eggs'],
    ['how to tie a tie', 'tie-a-tie'],
    ['how to make a budget', 'make-a-budget'],
    ['what is the difference between affect and effect', 'affect-vs-effect'],
    ['when do I use “its” or “it’s”?', 'its-vs-its'],
    ['its vs it’s', 'its-vs-its'],
    ['what does api stand for', 'what-is-an-api'],
    ['What is HTTPS?', 'what-is-https'],
    ['what is a vpn', 'what-is-a-vpn'],
    ['what is phishing', 'what-is-phishing'],
    ['what is machine learning', 'what-is-machine-learning'],
    ['what is 5G?', 'what-is-5g'],
    ['why is the sky blue', 'why-is-the-sky-blue'],
    ['how much water should i drink', 'water-per-day']
  ];
  for (const [question, expected] of cases) {
    const hit = matchLibrary(question, data);
    assert.ok(hit, `library answers: ${question}`);
    assert.equal(hit.libraryId, expected, `library answer for: ${question}`);
  }
  // These must fall through to the instant layer or the general lookup, not the library.
  for (const question of ['how many days until christmas', '10 km to miles', 'convert 100 f to c', 'What is the capital of France?', 'Write a haiku about databases', '100 USD to EUR']) {
    const hit = matchLibrary(question, data);
    assert.equal(hit && hit.libraryId, null, `library leaves this for another layer: ${question}`);
  }
});

test('answer pages have unique metadata, one h1, real domain tags, related links, module app and an Ask handoff', async () => {
  const content = await loadLibraryContent(SITE_ROOT);
  const library = buildAnswerLibrary(content);
  const titles = new Set();
  const descriptions = new Set();
  const bodies = new Set();

  for (const page of library.pages) {
    const html = renderAnswerPage(page, library.pageBySlug);
    const titleMatch = html.match(/<title>([^<]+)<\/title>/);
    const descMatch = html.match(/<meta name="description" content="([^"]+)">/);
    assert.ok(titleMatch, `${page.slug} has a title`);
    assert.ok(descMatch, `${page.slug} has a description`);
    assert.equal(titles.has(titleMatch[1]), false, `duplicate title on ${page.slug}`);
    assert.equal(descriptions.has(descMatch[1]), false, `duplicate description on ${page.slug}`);
    titles.add(titleMatch[1]);
    descriptions.add(descMatch[1]);

    assert.equal(countMatches(html, /<h1[\s>]/g), 1, `${page.slug} has exactly one h1`);
    assert.ok(html.includes(`<link rel="canonical" href="${SITE_ORIGIN}/answers/${page.slug}/">`), `${page.slug} canonical`);
    assert.ok(html.includes(`<meta property="og:url" content="${SITE_ORIGIN}/answers/${page.slug}/">`), `${page.slug} og:url`);
    assert.ok(html.includes(`<meta property="og:image" content="${SITE_ORIGIN}/assets/share/nerdvark-share.png">`), `${page.slug} og:image`);
    assert.ok(html.includes(`<meta name="twitter:image" content="${SITE_ORIGIN}/assets/share/nerdvark-share.png">`), `${page.slug} twitter:image`);
    assert.equal(/freebuff\.site/.test(html), false, `${page.slug} has no preview domain`);
    assert.equal(html.includes('nerdvark.example'), false, `${page.slug} has no placeholder domain`);
    assert.equal(/freebuff|hub\.nerdvark|connector\//i.test(html), false, `${page.slug} has no old Freebuff or Hub links`);

    // The static client adds the floating chat and settings on every page.
    assert.ok(html.includes('<script type="module" src="/app.js"></script>'), `${page.slug} loads the module client`);
    assert.equal(/quick-answers\.js|key-guides\.js|guided-flows\.js|app\.js" defer/.test(html), false, `${page.slug} has no legacy scripts`);
    assert.ok(html.includes('data-chat-open'), `${page.slug} has a chat opener`);
    assert.ok(html.includes('href="/answers/"'), `${page.slug} links to the library index`);
    assert.ok(html.includes('href="/safety/"'), `${page.slug} links to the safety page`);

    const askLink = `href="/?ask=${encodeURIComponent(page.question)}"`;
    assert.ok(html.includes(askLink), `${page.slug} passes the question to chat`);
    assert.ok(html.includes('>Ask Nerdvark'), `${page.slug} has an Ask Nerdvark button`);
    assert.ok(html.includes('press Dig in'), `${page.slug} says nothing is sent until Dig in`);
    assert.ok(html.indexOf('answer-cta') < html.indexOf('answer-ask'), 'Ask button sits in the closing panel');

    for (const related of page.related) {
      assert.ok(html.includes(`href="/answers/${related}/"`), `${page.slug} links to related ${related}`);
    }
    const bodyText = htmlText(html);
    assert.ok(bodyText.length > 120, `${page.slug} has readable content`);
    assert.equal(bodies.has(bodyText), false, `duplicate body text on ${page.slug}`);
    bodies.add(bodyText);
  }
});

test('homepage, library index, robots and sitemap use nerdvark.com and pass the early Nerdvark look forward', async () => {
  const content = await loadLibraryContent(SITE_ROOT);
  const library = buildAnswerLibrary(content);
  const indexSrc = await fs.readFile(path.join(SITE_ROOT, 'index.html'), 'utf8');
  const robots = await fs.readFile(path.join(SITE_ROOT, 'robots.txt'), 'utf8');
  const libraryIndex = renderAnswersIndex(library);
  const sitemap = buildSitemapXml(library.pages, [{ path: '/safety/', lastmod: '2026-12-23' }]);

  assert.equal(/freebuff\.site/.test(indexSrc), false, 'homepage has no preview domain');
  assert.equal(/freebuff|hub\.nerdvark|connector\//i.test(indexSrc), false, 'homepage has no old Freebuff or Hub links');
  assert.ok(indexSrc.includes('<link rel="canonical" href="https://nerdvark.com/">'));
  assert.ok(indexSrc.includes('<meta property="og:url" content="https://nerdvark.com/">'));
  assert.ok(indexSrc.includes('<meta property="og:image" content="https://nerdvark.com/assets/share/nerdvark-share.png">'));
  assert.ok(indexSrc.includes('<meta name="twitter:image" content="https://nerdvark.com/assets/share/nerdvark-share.png">'));
  assert.ok(indexSrc.includes('href="/answers/"'), 'homepage links to the library');
  assert.ok(indexSrc.includes('href="/answers/faq-ai-real/"'), 'homepage FAQ links to full answers');
  assert.ok(indexSrc.includes('href="/safety/"'), 'homepage links to safety');
  assert.ok(indexSrc.includes('Digs deeper. Shows its work.'), 'tagline is back');
  assert.ok(indexSrc.includes('Curiosity in.'), 'early hero line is back');
  assert.ok(indexSrc.includes('class="mark"') || indexSrc.includes('<span class="mark">'), 'lime hero mark is back');
  assert.ok(indexSrc.includes('data-chat-open'), 'homepage opens the floating chat');
  assert.ok(indexSrc.includes('<script type="module" src="/app.js"></script>'), 'homepage loads the module client');
  assert.ok(indexSrc.includes('href="https://aistudio.google.com/app/apikey"') === false, 'homepage does not hardcode key links');
  assert.ok(robots.includes('Sitemap: https://nerdvark.com/sitemap.xml'));
  assert.equal(/freebuff\.site/.test(robots), false);

  for (const page of library.pages) {
    assert.ok(libraryIndex.includes(`href="/answers/${page.slug}/"`), `library index links ${page.slug}`);
  }
  assert.equal(/freebuff\.site/.test(libraryIndex), false, 'library index has no preview domain');
  assert.ok(libraryIndex.includes(`<link rel="canonical" href="${SITE_ORIGIN}/answers/">`));
  assert.equal(countMatches(libraryIndex, /<h1[\s>]/g), 1);

  const homepageParagraphs = new Set(paragraphsFromHtml(indexSrc).filter((text) => text.length >= 80));
  const libraryParagraphs = new Map();
  for (const page of library.pages) {
    const html = renderAnswerPage(page, library.pageBySlug);
    const answerBlocks = [...html.matchAll(/<div class="answer-body">([\s\S]*?)<\/div>/g)].flatMap((match) => paragraphsFromHtml(match[1]));
    for (const paragraph of paragraphsFromHtml(page.flow ? '' : html)) {
      if (paragraph.length < 80) continue;
      assert.equal(homepageParagraphs.has(paragraph), false, `homepage must not duplicate a full answer paragraph from ${page.slug}`);
    }
    for (const answer of answerBlocks) {
      assert.equal(libraryParagraphs.has(answer), false, `answer copy must not repeat between pages: ${page.slug} and ${libraryParagraphs.get(answer)}`);
      libraryParagraphs.set(answer, page.slug);
    }
  }

  assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}/</loc>`));
  assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}/answers/</loc>`));
  assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}/safety/</loc>`));
  for (const page of library.pages) {
    assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}/answers/${page.slug}/</loc>`), `sitemap lists ${page.slug}`);
  }
  assert.equal(/freebuff\.site/.test(sitemap), false);
  assert.equal(/<loc>[^<]*\.html<\/loc>/.test(sitemap), false, 'sitemap uses clean URLs');
});

test('build emits library pages, library.json, robots, generated sitemap and keeps the output allowlisted', async (t) => {
  const outDir = path.join(await tempDir(t), 'dist');
  const result = await buildSite({ root: SITE_ROOT, outDir });
  const content = await loadLibraryContent(SITE_ROOT);
  const library = buildAnswerLibrary(content);

  assert.ok(result.files.includes('sitemap.xml'));
  assert.ok(result.files.includes('library.json'));
  assert.ok(result.files.includes('robots.txt'));
  assert.ok(result.files.includes('answers/index.html'));
  assert.ok(result.files.includes('safety/index.html'));
  assert.ok(result.files.includes('model-prices.json'));
  for (const page of library.pages) {
    const relative = `answers/${page.slug}/index.html`;
    assert.ok(result.files.includes(relative), `built ${relative}`);
    const html = await fs.readFile(path.join(outDir, relative), 'utf8');
    assert.ok(html.includes(`<link rel="canonical" href="${SITE_ORIGIN}/answers/${page.slug}/">`));
  }
  const sitemap = await fs.readFile(path.join(outDir, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<loc>https://nerdvark.com/</loc>'));
  assert.equal(/freebuff\.site/.test(sitemap), false);
  assert.equal(result.files.includes('faq.js'), false, 'faq.js is build input, not a shipped asset');
  assert.equal(result.files.includes('quick-answers.js'), false, 'quick-answers.js is build input, not a shipped asset');
  assert.equal(result.files.includes('key-guides.js'), false, 'key-guides.js is build input, not a shipped asset');
  assert.equal(result.files.includes('guided-flows.js'), false, 'guided-flows.js is build input, not a shipped asset');
  assert.equal(result.files.includes('_worker.js'), false, 'no worker is shipped');

  const pest = JSON.parse(await fs.readFile(path.join(outDir, 'model-prices.json'), 'utf8'));
  assert.equal(pest.checkedOn, '2026-12-23');
  for (const provider of ['gemini', 'groq', 'anthropic', 'openai', 'mistral', 'deepseek', 'xai', 'together', 'cerebras', 'cohere', 'perplexity']) {
    assert.ok(pest.models[provider], `price table has ${provider}`);
  }
});
