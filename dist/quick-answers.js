/*
 * Nerdvark free answers and local search settings.
 *
 * This file is plain content and logic settings. Edit the starter questions,
 * answers, keywords, synonyms, links and limits here.
 * app.js reads window.NERDVARK_QUICK_ANSWERS and answers these questions in the
 * browser with no server call and no API key. Nothing in this file makes a
 * network request. Meaning search is optional and loads only when a visitor
 * clicks its button.
 *
 * Entry fields:
 *   id          Stable short name used by related IDs and flow links.
 *   question    The starter question shown on a chip and matched by free search.
 *   shortLabel  Short chip and close-match button text.
 *   answer      Plain-text answer. Blank lines separate paragraphs.
 *   keywords    Extra words and phrases that should match this answer.
 *   links       Optional [{ label, url }] shown under the answer.
 *   related     Optional IDs of related free answers.
 *   flow        Optional flow ID from guided-flows.js shown as a steps button.
 *   updated     Date the answer was checked against the site.
 *   note        Short source note shown in the answer meta line.
 */
(() => {
  'use strict';

  window.NERDVARK_QUICK_ANSWERS = {
    updated: 'December 2026',

    ui: {
      freeTag: 'Free answer',
      liveTag: 'Live answer',
      sourceNote: 'Built into this page',
      askAi: 'Ask AI instead',
      askAiNeedsKey: 'Add a key to ask AI',
      openFlow: 'Show me the steps',
      flowTag: 'Guided steps',
      closeFlow: 'Close steps',
      restartFlow: 'Start over',
      backFlow: 'Back',
      nextFlow: 'Next step',
      liveSkipped: 'That question needs live or current facts.',
      noMatch: 'I do not have a free answer for that yet.',
      noMatchNoAi: 'Add your own AI key to ask the live AI. Free answers still work without a key.',
      closeMatches: 'Do you mean one of these?',
      relatedTitle: 'Related free answers',
      meaningToggleOff: 'Search by meaning',
      meaningToggleOn: 'Meaning search on',
      meaningLoading: 'Loading meaning search…',
      meaningReady: 'Meaning search is on: close matches can use related wording. Free answers still use keywords first.',
      meaningFailed: 'Meaning search is not available right now. Free answers still use keywords.',
      meaningHint: 'Optional. Loads a small model in this browser when you turn it on.',
      freeChatState: 'Free answers',
      liveChatState: 'Live now',
      openSettings: 'Open Settings / Keys'
    },

    matcher: {
      confident: 0.82,
      margin: 0.15,
      close: 0.45,
      closeRatio: 0.72,
      maxClose: 3,
      minFuzzyLength: 4,
      maxFuzzyDistance: 2
    },

    semantic: {
      enabled: true,
      cdnUrl: 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2',
      model: 'Xenova/all-MiniLM-L6-v2',
      dtype: 'q8',
      threshold: 0.32,
      topK: 3,
      cacheKey: 'nerdvark.meaning-cache.v1'
    },

    stopwords: [
      'a', 'about', 'am', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could',
      'did', 'do', 'does', 'for', 'from', 'get', 'had', 'has', 'have', 'how', 'i', 'if',
      'in', 'into', 'is', 'it', 'its', 'just', 'know', 'me', 'my', 'of', 'on', 'or',
      'please', 'should', 'tell', 'that', 'the', 'these', 'this', 'those', 'to', 'was',
      'were', 'what', 'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would',
      'you', 'your'
    ],

    // Words in one group match each other during free-answer keyword search.
    synonyms: {
      cost: ['price', 'pricing', 'pay', 'paid', 'payment', 'charge', 'charges', 'money', 'billing', 'bill', 'fee', 'fees', 'expense', 'expensive'],
      free: ['gratis', 'freebie'],
      key: ['apikey', 'token', 'credential', 'credentials', 'secret', 'secrets'],
      gemini: ['google', 'aistudio', 'studio'],
      safe: ['security', 'secure', 'privacy', 'private', 'protect', 'protected', 'risk', 'leak', 'leaks', 'stolen'],
      local: ['computer', 'machine', 'device', 'locally', 'stays', 'stay', 'leaves', 'leave', 'upload', 'uploads', 'uploaded', 'cloud', 'server', 'offline'],
      folder: ['directory', 'directories', 'files', 'file', 'documents', 'document'],
      connector: ['tray', 'helper', 'install', 'installer', 'installing', 'pair', 'pairing', 'desktop'],
      windows: ['win', 'win10', 'win11', 'pc'],
      mac: ['macos', 'macbook', 'osx', 'apple', 'linux']
    },

    // Questions that ask for live or changing facts skip free answers and go to live AI.
    liveQuestionPatterns: [
      '\\b(latest|today|today\'s|tonight|yesterday|tomorrow|this week|this month|right now|just now|breaking|recent news|news about|weather|forecast|stock price|share price|exchange rate|bitcoin price|who won|game score|match score|election results?)\\b',
      '\\b(price|prices) (of|for)\\b',
      '\\b(what|which) (is|are) the (current|latest|new) '
    ],

    entries: [
      {
        id: 'what-is-nerdvark',
        question: 'What is Nerdvark?',
        shortLabel: 'What is Nerdvark?',
        answer: 'Nerdvark is an AI agent for research, code and messy work. Digs deeper. Shows its work. It reads first, plans out loud, shows every move and checks its answer. It also tells you what it could not prove. It works in a scratch copy, keeps a plain log, and asks before editing files, sending messages, spending money or touching live systems.',
        keywords: ['nerdvark', 'what is nerdvark', 'nerdvark ai', 'about nerdvark', 'ai agent', 'research agent', 'what does nerdvark do', 'agent'],
        links: [],
        related: ['is-site-free', 'stays-local'],
        flow: null,
        updated: '2026-12-22',
        note: 'From the site description.'
      },
      {
        id: 'is-site-free',
        question: 'Is the site free?',
        shortLabel: 'Is the site free?',
        answer: 'Yes. You can read the site, open the guides and use these free answers without paying or creating an account. Free answers are built into this page and run in your browser.\n\nThe live AI chat is free when this site already has a key ready. If you add your own key, the AI provider bills your account directly when you use it. Some providers have free tiers; others are paid.',
        keywords: ['site free', 'website free', 'free to use', 'no sign up', 'no signup', 'account', 'pricing', 'pay for site', 'is it free', 'site', 'free'],
        links: [],
        related: ['does-ai-cost', 'where-gemini-key'],
        flow: null,
        updated: '2026-12-22',
        note: 'Site and chat key behavior.'
      },
      {
        id: 'does-ai-cost',
        question: 'Does the AI cost me money?',
        shortLabel: 'Does AI cost money?',
        answer: 'It depends on which key writes the answer. If this site has a key ready, the live AI answers at no cost to you. If you paste your own key, the provider charges your account directly, and this site adds no fee.\n\nGemini and Groq have free tiers, OpenRouter has free models, and Anthropic and OpenAI are paid. The rough cost shown under an answer is only an estimate from public list prices. Check your provider dashboard for real usage.',
        keywords: ['ai cost', 'ai price', 'cost me money', 'does ai cost', 'pay', 'billing', 'expensive', 'api cost', 'ai free', 'do i pay', 'money', 'cost', 'ai'],
        links: [],
        related: ['is-site-free', 'key-safe'],
        flow: null,
        updated: '2026-12-22',
        note: 'Provider plans can change.'
      },
      {
        id: 'where-gemini-key',
        question: 'Where can I get a free Gemini key?',
        shortLabel: 'Get a free Gemini key',
        answer: 'Open Google AI Studio at aistudio.google.com/app/apikey and sign in with your Google account. Press Create API key, pick a Google Cloud project (or let it create one), then copy the key. Gemini keys start with AIza or AQ. and this site accepts both formats.\n\nThen paste the key into the Gemini field in Settings / Keys, press Test, and press Save keys. Gemini has a free tier for several models, and no card is needed to start. Limits vary by model.',
        keywords: ['gemini key', 'google gemini key', 'free gemini key', 'api key gemini', 'where to get gemini key', 'aistudio', 'google ai studio', 'gemini api', 'free key', 'api key', 'gemini'],
        links: [
          { label: 'Open Google AI Studio API keys', url: 'https://aistudio.google.com/app/apikey' }
        ],
        related: ['paste-test-key', 'key-safe'],
        flow: 'gemini-key',
        updated: '2026-12-22',
        note: 'Google AI Studio guide.'
      },
      {
        id: 'paste-test-key',
        question: 'How do I paste and test my key?',
        shortLabel: 'Paste and test a key',
        answer: 'Open Settings / Keys in this chat (the key icon in the chat header). Paste your key into the matching provider field, press Test to check it with the provider, then press Save keys. A saved key stays in this browser only.\n\nYou can also press the key icon beside the message box to see setup guides for each provider. After you save a valid answer key, the chat shows Live now. Use Remove key in Settings / Keys to delete a saved key.',
        keywords: ['paste key', 'test key', 'save key', 'enter key', 'how to paste key', 'test my key', 'save my key', 'add key', 'remove key', 'key field', 'settings keys', 'settings', 'paste', 'test', 'key', 'api'],
        links: [
          { label: 'Open Google AI Studio API keys', url: 'https://aistudio.google.com/app/apikey' }
        ],
        related: ['where-gemini-key', 'key-safe'],
        flow: 'paste-test-key',
        updated: '2026-12-22',
        note: 'Site Settings / Keys workflow.'
      },
      {
        id: 'key-safe',
        question: 'Is my key safe?',
        shortLabel: 'Is my key safe?',
        answer: 'Your key is saved in this browser on this device only. It is not saved in your account or on the server. Each question you send carries the key over HTTPS to this site’s API, which uses it for that one request and does not save or log it.\n\nUse Remove key in Settings / Keys to delete a saved key. On a shared computer, remove your key when you are done, or use the site key if one is ready.',
        keywords: ['key safe', 'key security', 'key privacy', 'safe', 'security', 'privacy', 'key storage', 'stored key', 'localstorage', 'remove key', 'leak', 'my key safe', 'keys safe', 'key', 'api'],
        links: [],
        related: ['paste-test-key', 'stays-local'],
        flow: null,
        updated: '2026-12-22',
        note: 'Site key handling.'
      },
      {
        id: 'browser-folder-mode',
        question: 'What is browser folder mode?',
        shortLabel: 'What is browser folder mode?',
        answer: 'Browser folder mode lets you ask questions about one folder on the Nerdvark Hub’s /computer page without installing the Connector. Choose “A folder in this browser” and pick a folder.\n\nThe Hub reads the folder in your browser tab only: up to 300 plain-text files, 64 KB each, and nothing is uploaded. You review the matching snippets and only the snippets you tick are sent to the AI. It needs Chrome or Edge on HTTPS or localhost. Closing the tab clears the folder data.',
        keywords: ['browser folder', 'folder mode', 'browser mode', 'folder in browser', 'no connector', 'pick a folder', 'hub computer', 'local folder', 'files in browser', 'browser', 'folder', 'mode', 'directory', 'files', 'chrome', 'edge', 'hub'],
        links: [],
        related: ['connector', 'stays-local'],
        flow: 'browser-folder-mode',
        updated: '2026-12-22',
        note: 'Hub browser folder mode.'
      },
      {
        id: 'connector',
        question: 'What is the Connector?',
        shortLabel: 'What is the Connector?',
        answer: 'The Nerdvark Connector is a small tray helper for Windows 10/11 that connects one folder on your computer to the Nerdvark Hub. It is read-only and searches your folder locally.\n\nWhen a question arrives, a local window asks Allow once or Deny and shows the exact snippets that would be sent. There is no always-allow. Only approved snippets and your key go to the Hub for that one answer. Keys are stored encrypted on your device.\n\nThe Windows installer is tested in CI. macOS and Linux builds exist in version 0.2.0, but a manual Mac install is not verified yet.',
        keywords: ['connector', 'nerdvark connector', 'tray app', 'windows helper', 'install connector', 'pair computer', 'allow once', 'desktop app', 'local helper', 'folder helper', 'tray', 'helper', 'install', 'installer', 'pairing'],
        links: [
          { label: 'Connector install notes on GitHub', url: 'https://github.com/Zacharyc999/nerdvark-website/blob/main/connector/README.md' }
        ],
        related: ['browser-folder-mode', 'works-windows-mac'],
        flow: 'connector',
        updated: '2026-12-22',
        note: 'Connector README.'
      },
      {
        id: 'stays-local',
        question: 'What stays on my computer?',
        shortLabel: 'What stays on my computer?',
        answer: 'Your API keys stay in this browser until you remove them. In browser folder mode, the folder stays in the browser tab and only the snippets you tick are sent. With the Connector, the folder stays on your computer and the helper sends only snippets you allow after a question arrives.\n\nYour questions and the snippets or key sent with them do go to the AI provider so it can write the answer. This site’s server does not save or log visitor keys.',
        keywords: ['stays local', 'stays on computer', 'what stays', 'my computer', 'my device', 'files stay', 'privacy', 'data stays', 'data stored', 'upload', 'uploads', 'local', 'computer', 'device', 'leave my computer', 'stays on my machine', 'private', 'stays'],
        links: [],
        related: ['key-safe', 'browser-folder-mode', 'connector'],
        flow: null,
        updated: '2026-12-22',
        note: 'Site, Hub and Connector behavior.'
      },
      {
        id: 'works-windows-mac',
        question: 'Does it work on Windows and Mac?',
        shortLabel: 'Windows and Mac?',
        answer: 'Yes. The Nerdvark site and its live chat work in modern browsers on Windows and Mac. Browser folder mode needs Chrome or Edge on HTTPS or localhost, on either system.\n\nThe Connector is a Windows 10/11 tray app, and its installer is tested in CI. macOS and Linux builds are included in version 0.2.0, but a manual install on a real Mac is not verified yet. The Linux and macOS builds are smoke-tested on GitHub runners.',
        keywords: ['windows', 'mac', 'macos', 'windows and mac', 'does it work', 'work on windows', 'work on mac', 'linux', 'browser support', 'system requirements', 'pc', 'macbook', 'compatibility', 'work'],
        links: [],
        related: ['connector', 'browser-folder-mode'],
        flow: null,
        updated: '2026-12-22',
        note: 'Site and Connector support.'
      }
    ]
  };
})();
