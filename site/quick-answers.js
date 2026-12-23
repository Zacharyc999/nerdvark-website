/*
 * Nerdvark free answers: plain content and keywords.
 *
 * This file is a build input. The site build renders one /answers/<id>/ page
 * per entry and writes the searchable library the chat uses first. Nothing in
 * this file makes a network request.
 *
 * Entry fields:
 *   id          Stable short name used in /answers/<id>/ and related links.
 *   question    The question shown on cards and pages.
 *   shortLabel  Short label for chips and the library index.
 *   answer      Plain-text answer. Blank lines separate paragraphs.
 *   keywords    Extra words and phrases the library matcher should accept.
 *   links       Optional [{ label, url }] shown under the answer.
 *   related     Optional IDs of related library pages.
 *   flow        Optional flow ID from guided-flows.js shown as steps.
 *   updated     Date the answer was last checked.
 *   note        Short source note shown on the answer page.
 */
(() => {
  'use strict';

  window.NERDVARK_QUICK_ANSWERS = {
    updated: '2026-12-23',

    entries: [
      {
        id: 'what-is-nerdvark',
        question: 'What is Nerdvark?',
        shortLabel: 'What is Nerdvark?',
        answer: 'Nerdvark is a small, standalone website that digs deeper and shows its work. You do not need an account, an app or a server. Ask a question in the chat and it answers in a clear order: first the free Nerdvark answer library; then a no-key web lookup layer (Wikipedia, Wikidata, DuckDuckGo, weather, currency, books, npm and GitHub); then the AI provider you picked, using your own API key. If that provider fails or has no key, it tries your backup providers in the order you set.\n\nNothing runs on Zach’s PC. Everything runs in your browser, and the site is plain static files.',
        keywords: ['nerdvark', 'what is nerdvark', 'about nerdvark', 'what does nerdvark do', 'how does nerdvark work', 'static site', 'website'],
        links: [],
        related: ['is-site-free', 'free-lookups', 'key-safe'],
        flow: null,
        updated: '2026-12-23',
        note: 'From the site overview.'
      },
      {
        id: 'is-site-free',
        question: 'Is the site free?',
        shortLabel: 'Is the site free?',
        answer: 'Yes. The pages, the free answer library, the guided flows and the no-key web lookups are free and need no account. The site has no sign-up and no ads.\n\nAI answers use a key you bring yourself. Your AI provider bills your account directly, and Nerdvark adds no fee. Some providers have free tiers; others are paid. You can use the library and web lookups without any key at all.',
        keywords: ['site free', 'website free', 'free to use', 'no sign up', 'no signup', 'account', 'pricing', 'pay for site', 'is it free', 'free'],
        links: [],
        related: ['does-ai-cost', 'free-lookups', 'where-gemini-key'],
        flow: null,
        updated: '2026-12-23',
        note: 'Site pricing and key behavior.'
      },
      {
        id: 'does-ai-cost',
        question: 'Does the AI cost me money?',
        shortLabel: 'Does AI cost money?',
        answer: 'Only what your provider charges you. Nerdvark has no fee and no site-owned keys. When you add your own key, the provider bills your account directly for the tokens used.\n\nEach AI reply shows a rough cost estimate from public list prices when the model is in the price table. That number is an estimate, not your bill. Check your provider dashboard for real usage. Gemini, Groq and some OpenRouter models have free tiers; Anthropic, OpenAI and most others are paid.',
        keywords: ['ai cost', 'ai price', 'cost me money', 'does ai cost', 'pay', 'billing', 'expensive', 'api cost', 'ai free', 'do i pay', 'money', 'cost'],
        links: [],
        related: ['is-site-free', 'key-safe', 'fallback-order'],
        flow: null,
        updated: '2026-12-23',
        note: 'Provider plans can change.'
      },
      {
        id: 'where-gemini-key',
        question: 'Where can I get a free Gemini key?',
        shortLabel: 'Get a free Gemini key',
        answer: 'Open Google AI Studio at aistudio.google.com/app/apikey and sign in with your Google account. Press Create API key, pick a Google Cloud project (or let it create one), then copy the key. Gemini keys start with AIza or AQ. and Nerdvark accepts both formats.\n\nThen open Settings → Keys in the chat (the gear button, then the Keys group). Paste the key into the Gemini card, press Test to check it, then press Save. The key stays in this browser on this device. Gemini has a free tier for several models and no card is needed to start; limits vary by model.',
        keywords: ['gemini key', 'google gemini key', 'free gemini key', 'api key gemini', 'where to get gemini key', 'aistudio', 'google ai studio', 'gemini api', 'free key', 'api key', 'gemini'],
        links: [
          { label: 'Open Google AI Studio API keys', url: 'https://aistudio.google.com/app/apikey' }
        ],
        related: ['paste-test-key', 'key-safe', 'fallback-order'],
        flow: 'gemini-key',
        updated: '2026-12-23',
        note: 'Google AI Studio guide.'
      },
      {
        id: 'paste-test-key',
        question: 'How do I paste and test a key?',
        shortLabel: 'Paste and test a key',
        answer: 'Open the Settings panel in the chat (the gear icon, or press Alt+S), then open the Keys group. Find your provider’s card, paste the key into the field and press Test. Nerdvark sends one tiny request straight from your browser to that provider. If the key works, press Save. If it does not, the card shows the reason in plain words.\n\nYou can also press Save without testing when a provider blocks browser calls. Use Remove to delete a saved key. Keys are kept only in this browser’s local storage and are never sent to a Nerdvark server.',
        keywords: ['paste key', 'test key', 'save key', 'enter key', 'how to paste key', 'test my key', 'save my key', 'add key', 'remove key', 'key field', 'settings keys', 'settings', 'paste', 'test', 'key', 'api'],
        links: [
          { label: 'Open Google AI Studio API keys', url: 'https://aistudio.google.com/app/apikey' }
        ],
        related: ['where-gemini-key', 'key-safe', 'fallback-order'],
        flow: 'paste-test-key',
        updated: '2026-12-23',
        note: 'Settings → Keys workflow.'
      },
      {
        id: 'key-safe',
        question: 'Is my key safe?',
        shortLabel: 'Is my key safe?',
        answer: 'Your key stays in this browser on this device, in local storage. Nerdvark has no server, no database and no account, so the key never goes to Nerdvark. When you ask an AI question, your browser sends the key over HTTPS directly to the provider you picked, together with your question.\n\nAny script running on this page could read local storage, so keep the site tab clean and do not paste keys into unknown sites. Use Remove in Settings → Keys to delete a saved key. On a shared computer, remove your keys or use a private window when you are done.',
        keywords: ['key safe', 'key security', 'key privacy', 'safe', 'security', 'privacy', 'key storage', 'stored key', 'localstorage', 'remove key', 'leak', 'my key safe', 'keys safe', 'key'],
        links: [],
        related: ['paste-test-key', 'stays-local', 'does-ai-cost'],
        flow: null,
        updated: '2026-12-23',
        note: 'How this static site stores keys.'
      },
      {
        id: 'stays-local',
        question: 'What stays on my computer?',
        shortLabel: 'What stays on my computer?',
        answer: 'Your keys, settings, chat history and profile stay in this browser’s local storage. Nothing is sent to a Nerdvark server, because there is none. Temporary chat saves nothing, and you can turn off “Keep chats on this device”, export chats, or clear them at any time in Settings → Privacy and data.\n\nOnly what you send leaves your browser: library answers and free lookups make no AI call (lookups go to public data sources such as Wikipedia or Open-Meteo), and an AI question goes straight to the provider whose key you saved. The site does not log your questions.',
        keywords: ['stays local', 'stays on computer', 'what stays', 'my computer', 'my device', 'privacy', 'data stays', 'data stored', 'upload', 'local', 'computer', 'device', 'leave my computer', 'private', 'stays', 'temporary chat'],
        links: [],
        related: ['key-safe', 'free-lookups', 'no-install'],
        flow: null,
        updated: '2026-12-23',
        note: 'Browser storage and network behavior.'
      },
      {
        id: 'free-lookups',
        question: 'What can Nerdvark answer without a key?',
        shortLabel: 'Answers without a key',
        answer: 'Plenty. First it checks the free answer library built into this site. If nothing fits, it tries a small set of public web lookups that work straight from your browser: Wikipedia for general facts and people, Wikidata for numbers and dates, DuckDuckGo Instant Answer for quick summaries, Open-Meteo for weather, Frankfurter for exchange rates, Open Library for books, and the npm registry and GitHub REST API for code basics.\n\nThe lookup router picks one source from the question type and shows a source line with a link and the date it was fetched. Repeats are cached in your browser for a while. If no free source fits, Nerdvark says so and offers the key step. It does not pretend to know.',
        keywords: ['without a key', 'no key', 'free lookups', 'free answers', 'web lookup', 'wikipedia', 'wikidata', 'duckduckgo', 'weather', 'currency', 'exchange rate', 'books', 'open library', 'npm', 'github', 'sources', 'lookup'],
        links: [],
        related: ['is-site-free', 'fallback-order', 'stays-local'],
        flow: 'free-lookups',
        updated: '2026-12-23',
        note: 'Free library and browser lookup sources.'
      },
      {
        id: 'fallback-order',
        question: 'What happens when my AI provider fails?',
        shortLabel: 'Fallback order',
        answer: 'Nerdvark tries your chosen default provider first. If that provider fails, returns an error or has no key, it moves to the next provider in your fallback order. It only tries providers that have a saved key. The chat shows the chain near the input, for example “Tries: Gemini then Groq”.\n\nTo set it up, open Settings → Keys. Paste a key for each provider you want to use, drag the cards into the order you want (or use the arrow buttons), and pick your default provider and model in Settings → Chat. If every provider fails, the chat lists each failure in plain words. A browser CORS block is explained separately, with a next step.',
        keywords: ['fallback', 'fallback order', 'backup provider', 'provider fails', 'try next', 'cors', 'chain', 'backup', 'order', 'tries'],
        links: [],
        related: ['paste-test-key', 'does-ai-cost', 'free-lookups'],
        flow: 'fallback-order',
        updated: '2026-12-23',
        note: 'Fallback chain behavior.'
      },
      {
        id: 'no-install',
        question: 'Do I need to install anything?',
        shortLabel: 'Do I need to install anything?',
        answer: 'No. Nerdvark is a static website: plain HTML, CSS and JavaScript files. There is no app to install, no connector, no account and no server running on anyone’s PC. Open nerdvark.com in a modern browser on Windows, Mac, Linux, Android or iOS and use the chat button in the corner.\n\nThe old Nerdvark Hub and Connector projects are retired from the main site. Their source stays in the repository’s archive folder for history.',
        keywords: ['install', 'app', 'download', 'connector', 'nerdvark hub', 'desktop', 'windows', 'mac', 'phone', 'mobile', 'browser', 'do i need', 'setup', 'extension'],
        links: [],
        related: ['what-is-nerdvark', 'stays-local', 'is-site-free'],
        flow: null,
        updated: '2026-12-23',
        note: 'Static site, no install.'
      }
    ]
  };
})();
