/*
 * Nerdvark FAQ, full answers.
 * The homepage shows short summaries that link here; each full answer is
 * published as its own page under /answers/. Nothing in this file runs a request.
 */
(() => {
  'use strict';

  window.NERDVARK_FAQ = {
    updated: '2026-12-23',
    entries: [
      {
        id: 'faq-ai-real',
        question: 'Is the chat a real AI?',
        short: 'Only when you bring a key. The free layers work without one.',
        answer: 'It can be. The chat first checks the free Nerdvark answer library, then works out simple math, unit conversions and date questions on your device, then tries a set of no-key web lookups that run in your browser. Those steps are not AI: they return built-in answers, on-device results or public data with a source line. For everything else, Nerdvark calls the AI provider whose key you saved, straight from your browser. Without a key, the chat still answers from the library, instant tools and lookups, and says plainly when it cannot answer. Nerdvark never shows a made-up answer when no source fits.',
        related: ['what-is-nerdvark', 'free-lookups', 'key-safe'],
        updated: '2026-12-23'
      },
      {
        id: 'faq-different',
        question: 'What makes Nerdvark different from a chatbot?',
        short: 'It answers in a clear order and shows which step answered.',
        answer: 'Most chatbots answer first and hope. Nerdvark answers in order: free library, instant on-device answers, free web lookup, your default AI provider, then your backup providers. Every reply shows which step answered, which source or model was used, and a cost estimate for AI answers. It digs deeper and shows its work, and it tells you when nothing free fits instead of making something up. There is no account and no Nerdvark server in the middle.',
        related: ['what-is-nerdvark', 'faq-ai-real', 'faq-checked'],
        updated: '2026-12-23'
      },
      {
        id: 'faq-rules',
        question: 'What are the rules?',
        short: 'Static site, your keys in your browser, no site keys, no logs.',
        answer: 'Short list. The site is static files only. Your keys, chats and settings stay in your browser’s local storage unless you export or clear them. Keys go only to the AI provider you picked, never to Nerdvark. Instant answers are worked out on your device and send nothing. Free lookups call public data sources directly from your browser and show a source line with the fetch date. There are no site-owned keys, no accounts, no missed-question logging and no ads. And Nerdvark will not pretend to know: if no source fits, it says so.',
        related: ['stays-local', 'key-safe', 'faq-not-good-for'],
        updated: '2026-12-23'
      },
      {
        id: 'faq-checked',
        question: 'What does “show its work” mean?',
        short: 'Show the step, the source or model, the date and the cost estimate.',
        answer: 'It means every reply carries receipts. A library answer links to its answer page and the date it was checked. An instant answer says it was worked out on this device, with no network call. A web lookup shows the source name, a link and the date it was fetched. An AI reply shows the provider and model that wrote it and a rough cost estimate from public list prices; if the provider returns citations, they are shown too. For lookups and AI answers, check the source before you rely on it: Nerdvark can still be wrong, and it will tell you what it could not verify.',
        related: ['what-is-nerdvark', 'free-lookups', 'does-ai-cost'],
        updated: '2026-12-23'
      },
      {
        id: 'faq-not-good-for',
        question: 'What is Nerdvark not good for?',
        short: 'Anything that needs a licence, a signature or live private data.',
        answer: 'Anything that needs a license, a final signature or a real-world leap of faith. Nerdvark cannot open your files, run code on your computer, see live prices or read your private accounts. Web lookups cover a small set of public sources, and AI answers depend on the model and key you bring. Nerdvark is a careful assistant that shows its work, not your lawyer, doctor or accountant.',
        related: ['what-is-nerdvark', 'faq-rules', 'faq-checked'],
        updated: '2026-12-23'
      }
    ]
  };
})();
