/*
 * Nerdvark homepage FAQ, full answers.
 * The homepage shows short summaries that link here; each full answer is
 * published as its own page under /answers/. Nothing in this file runs a request.
 */
(() => {
  'use strict';

  window.NERDVARK_FAQ = {
    updated: '2026-12-22',
    entries: [
      {
        id: 'faq-ai-real',
        question: 'Is the chat a real AI?',
        short: 'Yes. A live AI model writes each reply.',
        answer: 'Yes. Press any “Ask Nerdvark” button and a live chat opens. A real AI model writes the reply — nothing is scripted. Live answers can still be wrong, so check anything important. You do not need an account. If the site has its own key ready, you can ask right away. Otherwise open Settings / Keys in the chat (the key icon in the chat header), or press the key icon beside the message box for a provider picker and step-by-step setup guides, then paste your own AI key — Gemini, Groq, OpenRouter, Anthropic or OpenAI — and add Exa, Tavily or Serper if you want extra web search. You can also press Test in Settings / Keys to check a key before you save it. Your keys stay in your browser only and are sent with each question for that one answer.',
        related: ['where-gemini-key', 'paste-test-key', 'is-site-free', 'key-safe'],
        updated: '2026-12-22'
      },
      {
        id: 'faq-different',
        question: 'What makes Nerdvark different from a chatbot?',
        short: 'It follows a visible method, not just a single reply.',
        answer: 'A chatbot answers. Nerdvark works in a loop: it digs into the context, makes a plan, uses tools, checks the result and only then reports back. You see the steps and the proof, not just a confident paragraph.',
        related: ['what-is-nerdvark', 'faq-checked', 'faq-ai-real'],
        updated: '2026-12-22'
      },
      {
        id: 'faq-rules',
        question: 'What stops Nerdvark from going off-script?',
        short: 'A short tool list, a sandbox and an approval rule.',
        answer: 'A short tool list, a sandbox and your permission slip. Nerdvark can read files, run tests and work in a scratch copy. Editing your files, sending messages, spending money or touching live systems needs your say-so. You can stop, steer or rewind file edits at any point.',
        related: ['stays-local', 'connector', 'faq-not-good-for'],
        updated: '2026-12-22'
      },
      {
        id: 'faq-checked',
        question: 'What does “checked” actually mean?',
        short: 'Proof depends on the job: tests, sources or dates.',
        answer: 'It depends on the job. For code: tests and a run in real browsers. For research: sources with dates and page numbers. For plans: dates that trace back to the original messages. If proof is missing, it goes under “Left open for you”. The web chat on this site can search the web and list its sources, but it cannot open your files or run tests.',
        related: ['what-is-nerdvark', 'faq-different', 'faq-not-good-for'],
        updated: '2026-12-22'
      },
      {
        id: 'faq-not-good-for',
        question: 'What is Nerdvark not good for?',
        short: 'Anything that needs a licence, a signature or a leap of faith.',
        answer: 'Anything that needs a license, a final signature or a real-world leap of faith. Nerdvark is a careful assistant, not your lawyer, doctor or accountant. It shows its work so a human can make the call.',
        related: ['what-is-nerdvark', 'faq-checked', 'faq-rules'],
        updated: '2026-12-22'
      }
    ]
  };
})();
