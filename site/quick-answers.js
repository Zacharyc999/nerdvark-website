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
        answer: 'Yes. The pages, the free answer library, the instant on-device tools, the guided flows and the no-key web lookups are free and need no account. The site has no sign-up and no ads.\n\nAI answers use a key you bring yourself. Your AI provider bills your account directly, and Nerdvark adds no fee. Some providers have free tiers; others are paid. You can use the library, instant answers and web lookups without any key at all.',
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
        answer: 'Only what your provider charges you. Nerdvark has no fee and no site-owned keys. When you add your own key, the provider bills your account directly for the tokens used.\n\nEach AI reply shows a rough cost estimate from public list prices when the model is in the price table. That number is an estimate, not your bill. Check your provider dashboard for real usage. Gemini and Groq have free tiers, OpenRouter has free models, and Cerebras gives a one-time trial credit; Anthropic, OpenAI, Mistral, DeepSeek and most others are paid. Library answers, instant answers and web lookups are always free.',
        keywords: ['ai cost', 'ai price', 'cost me money', 'does ai cost', 'pay', 'billing', 'expensive', 'api cost', 'ai free', 'do i pay', 'money', 'cost', 'free ai', 'free models'],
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
        answer: 'Open the Settings panel in the chat (the gear icon, or press Alt+S), then open the Keys group. Find your provider’s card, paste the key into the field and press Test. Nerdvark sends one tiny request straight from your browser to that provider. If the key works, press Save. If it does not, the card shows the reason in plain words.\n\nYou can also press Save without testing if you prefer to try it in chat first. Use Remove to delete a saved key. Keys are kept only in this browser’s local storage and are never sent to a Nerdvark server.',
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
        answer: 'Plenty. First it checks the free answer library built into this site. Next it works out simple math, percentages, unit conversions and date questions on your device, with no network call. If nothing fits there, it tries a small set of public web lookups that work straight from your browser: Wikipedia for general facts and people, Wikidata for numbers and dates, DuckDuckGo Instant Answer for quick summaries, Open-Meteo for weather, Frankfurter for exchange rates, Open Library for books, and the npm registry and GitHub REST API for code basics.\n\nThe lookup router picks one source from the question type and shows a source line with a link and the date it was fetched. Web lookup repeats are cached in your browser for a while, while instant answers are never cached. If no free source fits, Nerdvark says so and offers the key step. It does not pretend to know.',
        keywords: ['without a key', 'no key', 'free lookups', 'free answers', 'web lookup', 'wikipedia', 'wikidata', 'duckduckgo', 'weather', 'currency', 'exchange rate', 'books', 'open library', 'npm', 'github', 'sources', 'lookup', 'instant answers', 'calculator', 'unit converter', 'math'],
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
      },
      {
        id: 'ounces-in-a-cup',
        question: 'How many ounces are in a cup?',
        shortLabel: 'Ounces in a cup',
        answer: 'One US cup holds 8 US fluid ounces, which is about 237 milliliters. That is the same as 16 tablespoons or 48 teaspoons.\n\nA metric cup is 250 milliliters and a UK cup is about 284 milliliters, so use the US figure for US recipes and check the cup markings when you can.',
        keywords: ['how many ounces in a cup', 'ounces in a cup', 'oz in a cup', 'how many oz in a cup', 'fluid ounces in a cup', 'how many ounces are in a cup', 'cup to oz', 'cups to ounces', 'how many ounces are in one cup'],
        links: [{ label: 'NIST kitchen measurement equivalencies', url: 'https://www.nist.gov/pml/owm/metric-si/metric-kitchen/metric-kitchen-cooking-measurement-equivalencies' }],
        related: ['cups-in-a-quart', 'tablespoons-in-a-cup', 'grams-in-an-ounce', 'sticks-of-butter-in-a-cup'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST cooking measurement equivalencies.'
      },
      {
        id: 'tablespoons-in-a-cup',
        question: 'How many tablespoons are in a cup?',
        shortLabel: 'Tablespoons in a cup',
        answer: 'Sixteen US tablespoons make 1 cup. That is 8 fluid ounces or 48 teaspoons, so half a cup is 8 tablespoons and a quarter cup is 4 tablespoons.\n\nThree teaspoons make 1 tablespoon, which is about 15 milliliters.',
        keywords: ['how many tablespoons in a cup', 'tablespoons in a cup', 'tbsp in a cup', 'how many tbsp in a cup', 'how many tablespoons are in a cup', 'tablespoons to cups', 'tbsp to cup'],
        links: [{ label: 'NIST kitchen measurement equivalencies', url: 'https://www.nist.gov/pml/owm/metric-si/metric-kitchen/metric-kitchen-cooking-measurement-equivalencies' }],
        related: ['teaspoons-in-a-tablespoon', 'ounces-in-a-cup', 'sticks-of-butter-in-a-cup'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST cooking measurement equivalencies.'
      },
      {
        id: 'teaspoons-in-a-tablespoon',
        question: 'How many teaspoons are in a tablespoon?',
        shortLabel: 'Teaspoons in a tablespoon',
        answer: 'Three teaspoons make 1 tablespoon. A tablespoon is half a fluid ounce, about 15 milliliters, and a teaspoon is about 5 milliliters.\n\nSo 1 cup is 16 tablespoons, and a stick of butter is 8 tablespoons or 24 teaspoons.',
        keywords: ['how many teaspoons in a tablespoon', 'teaspoons in a tablespoon', 'tsp in a tablespoon', 'tsp in tbsp', 'how many tsp in a tbsp', 'teaspoons in a tbsp', 'how many teaspoons are in a tablespoon'],
        links: [{ label: 'NIST kitchen measurement equivalencies', url: 'https://www.nist.gov/pml/owm/metric-si/metric-kitchen/metric-kitchen-cooking-measurement-equivalencies' }],
        related: ['tablespoons-in-a-cup', 'ounces-in-a-cup', 'sticks-of-butter-in-a-cup'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST cooking measurement equivalencies.'
      },
      {
        id: 'cups-in-a-quart',
        question: 'How many cups are in a quart?',
        shortLabel: 'Cups in a quart',
        answer: 'Four US cups make 1 US quart. A quart is 32 fluid ounces or about 946 milliliters, and it equals 2 pints.\n\nHalf a quart is 2 cups, which is also 1 pint.',
        keywords: ['how many cups in a quart', 'cups in a quart', 'quart to cups', 'quarts to cups', 'how many cups are in a quart', 'cups to quarts', 'how many cups in a qt'],
        links: [{ label: 'NIST kitchen measurement equivalencies', url: 'https://www.nist.gov/pml/owm/metric-si/metric-kitchen/metric-kitchen-cooking-measurement-equivalencies' }],
        related: ['quarts-in-a-gallon', 'ounces-in-a-cup', 'liters-in-a-gallon', 'cups-in-a-liter'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST cooking measurement equivalencies.'
      },
      {
        id: 'quarts-in-a-gallon',
        question: 'How many quarts are in a gallon?',
        shortLabel: 'Quarts in a gallon',
        answer: 'Four quarts make 1 US gallon. That is 16 cups, 128 fluid ounces or about 3.785 liters.\n\nA UK imperial gallon is larger, about 4.546 liters, so check which gallon a recipe means.',
        keywords: ['how many quarts in a gallon', 'quarts in a gallon', 'gallon to quarts', 'quarts per gallon', 'how many quarts are in a gallon', 'quarts to gallons'],
        links: [{ label: 'NIST guide to SI units (PDF)', url: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.365-2024.pdf' }],
        related: ['cups-in-a-quart', 'liters-in-a-gallon', 'cups-in-a-liter'],
        flow: null,
        updated: '2026-12-23',
        note: 'US customary volume definitions.'
      },
      {
        id: 'liters-in-a-gallon',
        question: 'How many liters are in a gallon?',
        shortLabel: 'Liters in a gallon',
        answer: 'One US gallon is about 3.785 liters. A UK imperial gallon is larger, about 4.546 liters.\n\nUse the US figure for US recipes, fuel economy and product labels that say US gallon.',
        keywords: ['liters in a gallon', 'how many liters in a gallon', 'liters per gallon', 'gallon to liters', 'how many liters are in a gallon', 'gallons to liters', 'how many litres in a gallon'],
        links: [{ label: 'NIST guide to SI units (PDF)', url: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.365-2024.pdf' }],
        related: ['quarts-in-a-gallon', 'cups-in-a-liter', 'ounces-in-a-cup'],
        flow: null,
        updated: '2026-12-23',
        note: 'US and imperial gallon definitions.'
      },
      {
        id: 'cups-in-a-liter',
        question: 'How many cups are in a liter?',
        shortLabel: 'Cups in a liter',
        answer: 'One liter is about 4.23 US cups. A US cup is about 237 milliliters, so 2 liters is about 8.45 cups and 1 cup is about 0.24 liters.',
        keywords: ['how many cups in a liter', 'cups in a liter', 'cups in a litre', 'liters to cups', 'how many cups are in a liter', 'how many cups in 2 liters', 'liter to cups'],
        links: [{ label: 'NIST kitchen measurement equivalencies', url: 'https://www.nist.gov/pml/owm/metric-si/metric-kitchen/metric-kitchen-cooking-measurement-equivalencies' }],
        related: ['liters-in-a-gallon', 'ounces-in-a-cup', 'cups-in-a-quart'],
        flow: null,
        updated: '2026-12-23',
        note: 'US cup to liter conversion.'
      },
      {
        id: 'ounces-in-a-pound',
        question: 'How many ounces are in a pound?',
        shortLabel: 'Ounces in a pound',
        answer: 'Sixteen ounces make 1 pound. A pound is about 454 grams, so 1 ounce is about 28.35 grams.\n\nOunces here measure weight. Fluid ounces are different: they measure volume, and 1 US fluid ounce is about 30 milliliters.',
        keywords: ['how many ounces in a pound', 'ounces in a pound', 'oz in a pound', 'how many oz in a pound', 'how many ounces are in a pound', 'pounds to ounces', 'pound to oz'],
        links: [{ label: 'NIST guide to SI units (PDF)', url: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.365-2024.pdf' }],
        related: ['grams-in-an-ounce', 'ounces-in-a-cup', 'sticks-of-butter-in-a-cup'],
        flow: null,
        updated: '2026-12-23',
        note: 'US customary weight definitions.'
      },
      {
        id: 'grams-in-an-ounce',
        question: 'How many grams are in an ounce?',
        shortLabel: 'Grams in an ounce',
        answer: 'One ounce of weight is about 28.35 grams. Half an ounce is about 14.2 grams.\n\nA US fluid ounce is not the same thing: it measures volume and is about 29.57 milliliters.',
        keywords: ['grams in an ounce', 'how many grams in an ounce', 'how many grams are in an ounce', 'ounce to grams', 'oz to grams', 'grams per ounce', 'how many grams in 1 oz'],
        links: [{ label: 'NIST guide to SI units (PDF)', url: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.365-2024.pdf' }],
        related: ['ounces-in-a-pound', 'ounces-in-a-cup', 'sticks-of-butter-in-a-cup'],
        flow: null,
        updated: '2026-12-23',
        note: 'US customary weight definitions.'
      },
      {
        id: 'sticks-of-butter-in-a-cup',
        question: 'How many sticks of butter are in a cup?',
        shortLabel: 'Sticks of butter in a cup',
        answer: 'One US stick of butter is 1/2 cup. That is 8 tablespoons, 4 ounces or about 113 grams.\n\nTwo sticks make 1 cup, and four sticks make 1 pound. If a recipe uses cups, weigh or cut the stick by the markings on its wrapper.',
        keywords: ['how many sticks of butter in a cup', 'sticks of butter in a cup', 'how much is a stick of butter', 'stick of butter', 'butter stick in cups', 'how many sticks of butter are in a cup', 'how much butter is in a stick'],
        links: [{ label: 'USDA measurement conversion tables', url: 'https://www.ars.usda.gov/northeast-area/beltsville-md-bhnrc/beltsville-human-nutrition-research-center/methods-and-application-of-food-composition-laboratory/mafcl-site-pages/measurement-conversion-tables/' }],
        related: ['ounces-in-a-cup', 'tablespoons-in-a-cup', 'ounces-in-a-pound'],
        flow: null,
        updated: '2026-12-23',
        note: 'US butter stick sizes.'
      },
      {
        id: 'feet-in-a-mile',
        question: 'How many feet are in a mile?',
        shortLabel: 'Feet in a mile',
        answer: 'One mile is 5,280 feet. That is 1,760 yards or about 1.609 kilometers, so a 5K run is 3.1 miles.',
        keywords: ['feet in a mile', 'how many feet in a mile', 'how many feet are in a mile', 'mile to feet', 'ft in a mile', 'yards in a mile', 'how many yards in a mile'],
        links: [{ label: 'NIST guide to SI units (PDF)', url: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.365-2024.pdf' }],
        related: ['steps-in-a-mile', 'seconds-in-a-day', 'weeks-in-a-year'],
        flow: null,
        updated: '2026-12-23',
        note: 'International mile definition.'
      },
      {
        id: 'steps-in-a-mile',
        question: 'How many steps are in a mile?',
        shortLabel: 'Steps in a mile',
        answer: 'Most adults take about 2,000 to 2,500 steps per mile when walking, and 2,000 is a common rule of thumb. Running takes fewer, often about 1,400 to 1,700.\n\nStride length, height and pace change the number, so a fitness watch gives a better estimate. At 2,000 steps per mile, 10,000 steps is about 5 miles.',
        keywords: ['steps in a mile', 'how many steps in a mile', 'steps per mile', 'how many steps are in a mile', '10000 steps in miles', 'how many steps in 1 mile'],
        links: [{ label: 'University of Nebraska Medical Center: walking', url: 'https://www.unmc.edu/cfhl/resources/walking.html' }],
        related: ['feet-in-a-mile', 'seconds-in-a-day', 'hours-of-sleep-needed'],
        flow: null,
        updated: '2026-12-23',
        note: 'Walking guidance from UNMC.'
      },
      {
        id: 'convert-fahrenheit-to-celsius',
        question: 'How do I convert Fahrenheit to Celsius?',
        shortLabel: 'Fahrenheit to Celsius',
        answer: 'To convert Fahrenheit to Celsius, subtract 32, then multiply by 5/9. For example, 350 °F minus 32 is 318, and 318 times 5/9 is about 177 °C.\n\nFor a quick estimate in your head, subtract 30 and divide by 2. Nerdvark can also work out a specific value: ask “100 F to C”.',
        keywords: ['convert fahrenheit to celsius', 'fahrenheit to celsius', 'fahrenheit to centigrade', 'how to convert fahrenheit to celsius', 'celsius formula', 'fahrenheit to celsius formula'],
        links: [{ label: 'NIST guide to SI units (PDF)', url: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.365-2024.pdf' }],
        related: ['ounces-in-a-pound', 'grams-in-an-ounce', 'seconds-in-a-day'],
        flow: null,
        updated: '2026-12-23',
        note: 'Temperature conversion formula.'
      },
      {
        id: 'days-in-each-month',
        question: 'How many days are in each month?',
        shortLabel: 'Days in each month',
        answer: 'January, March, May, July, August, October and December have 31 days. April, June, September and November have 30 days.\n\nFebruary has 28 days in a common year and 29 days in a leap year. Leap years are divisible by 4, except century years that are not divisible by 400.',
        keywords: ['how many days in a month', 'days in each month', 'days in a month', 'days in months', 'how many days in february', 'how many days in january', 'how many days are in each month', 'days per month'],
        links: [],
        related: ['weeks-in-a-year', 'seconds-in-a-day'],
        flow: null,
        updated: '2026-12-23',
        note: 'Gregorian calendar.'
      },
      {
        id: 'weeks-in-a-year',
        question: 'How many weeks are in a year?',
        shortLabel: 'Weeks in a year',
        answer: 'A 365-day year is 52 weeks plus 1 day. A leap year of 366 days is 52 weeks plus 2 days.\n\nOver a full leap cycle of 400 years, the average is about 52.18 weeks per year.',
        keywords: ['weeks in a year', 'how many weeks in a year', 'how many weeks are in a year', 'weeks per year', 'how many weeks in 1 year', 'work weeks in a year'],
        links: [],
        related: ['days-in-each-month', 'seconds-in-a-day', 'feet-in-a-mile'],
        flow: null,
        updated: '2026-12-23',
        note: 'Gregorian calendar.'
      },
      {
        id: 'seconds-in-a-day',
        question: 'How many seconds are in a day?',
        shortLabel: 'Seconds in a day',
        answer: 'A day has 24 hours, 1,440 minutes and 86,400 seconds. An hour has 3,600 seconds and a minute has 60 seconds.\n\nLeap seconds are added to atomic time now and then, but a normal calendar day is 86,400 seconds.',
        keywords: ['seconds in a day', 'how many seconds in a day', 'how many seconds are in a day', 'seconds in an hour', 'how many minutes in a day', 'hours in a day', 'how many hours in a day', 'seconds in a week'],
        links: [],
        related: ['weeks-in-a-year', 'days-in-each-month', 'feet-in-a-mile'],
        flow: null,
        updated: '2026-12-23',
        note: 'Time unit definitions.'
      },
      {
        id: 'screenshot-windows',
        question: 'How do I take a screenshot on Windows?',
        shortLabel: 'Screenshot on Windows',
        answer: 'Press Windows key + Shift + S to open the snipping toolbar, then drag to select part of the screen. Pressing Print Screen (PrtSc) copies the whole screen on many keyboards.\n\nWindows 11 also has the Snipping Tool app, which can take full-screen, window and video clips. The capture is saved to Pictures → Screenshots and copied to the clipboard.',
        keywords: ['how to take a screenshot on windows', 'screenshot windows', 'screenshot on windows 11', 'windows screenshot shortcut', 'how to screenshot on windows', 'print screen', 'snipping tool', 'how to take a screenshot on a pc'],
        links: [{ label: 'Microsoft: use Snipping Tool to capture screenshots', url: 'https://support.microsoft.com/en-us/windows/apps/use-snipping-tool-to-capture-screenshots' }],
        related: ['screenshot-mac', 'screenshot-chromebook', 'clear-browser-cache'],
        flow: null,
        updated: '2026-12-23',
        note: 'Microsoft support.'
      },
      {
        id: 'screenshot-mac',
        question: 'How do I take a screenshot on a Mac?',
        shortLabel: 'Screenshot on Mac',
        answer: 'Press Shift + Command + 3 to capture the whole screen. Press Shift + Command + 4 to select an area, or Shift + Command + 5 to open the Screenshot app with more options.\n\nBy default, screenshots save to the Desktop. Hold Control with the shortcut to copy the capture to the clipboard instead.',
        keywords: ['how to take a screenshot on mac', 'screenshot mac', 'mac screenshot shortcut', 'screenshot on macbook', 'how to screenshot on mac', 'command shift 4', 'shift command 4'],
        links: [{ label: 'Apple: take a screenshot on your Mac', url: 'https://support.apple.com/en-us/102646' }],
        related: ['screenshot-windows', 'screenshot-iphone', 'clear-browser-cache'],
        flow: null,
        updated: '2026-12-23',
        note: 'Apple support.'
      },
      {
        id: 'screenshot-iphone',
        question: 'How do I take a screenshot on an iPhone?',
        shortLabel: 'Screenshot on iPhone',
        answer: 'On an iPhone with Face ID, press the side button and the Volume Up button at the same time. On a model with a Home button, press the side or top button and the Home button.\n\nThe screen flashes and the screenshot saves to Photos. If you press too slowly, the phone may show the power-off slider instead.',
        keywords: ['how to take a screenshot on iphone', 'screenshot iphone', 'iphone screenshot buttons', 'how to screenshot on iphone', 'screenshot on iphone'],
        links: [{ label: 'Apple: take a screenshot on iPhone', url: 'https://support.apple.com/en-us/HT200289' }],
        related: ['screenshot-android', 'screenshot-mac', 'clear-cache-iphone'],
        flow: null,
        updated: '2026-12-23',
        note: 'Apple support.'
      },
      {
        id: 'screenshot-android',
        question: 'How do I take a screenshot on Android?',
        shortLabel: 'Screenshot on Android',
        answer: 'Press the Power button and the Volume Down button at the same time. If that does nothing, hold Power for a moment, then tap Screenshot in the menu.\n\nThe exact buttons can vary by phone maker, such as Samsung or Pixel. The screenshot is saved to your gallery or Screenshots folder.',
        keywords: ['how to take a screenshot on android', 'screenshot android', 'android screenshot buttons', 'how to screenshot on android', 'screenshot on samsung', 'screenshot on pixel'],
        links: [{ label: 'Google: take a screenshot or record your screen', url: 'https://support.google.com/android/answer/9075928?hl=en' }],
        related: ['screenshot-iphone', 'screenshot-windows', 'screenshot-chromebook'],
        flow: null,
        updated: '2026-12-23',
        note: 'Google support.'
      },
      {
        id: 'screenshot-chromebook',
        question: 'How do I take a screenshot on a Chromebook?',
        shortLabel: 'Screenshot on Chromebook',
        answer: 'Press the Screenshot key if your Chromebook has one, or press Shift + Ctrl + Show windows. Then pick full screen, partial or window in the menu.\n\nThe capture is copied to the clipboard and saved in Files → Downloads.',
        keywords: ['how to take a screenshot on chromebook', 'screenshot chromebook', 'chromebook screenshot shortcut', 'how to screenshot on chromebook', 'chromebook screenshot key'],
        links: [{ label: 'Google: take a screenshot on a Chromebook', url: 'https://support.google.com/chromebook/answer/10474268?hl=en' }],
        related: ['screenshot-windows', 'screenshot-mac', 'clear-browser-cache'],
        flow: null,
        updated: '2026-12-23',
        note: 'Google support.'
      },
      {
        id: 'clear-browser-cache',
        question: 'How do I clear my browser cache?',
        shortLabel: 'Clear browser cache',
        answer: 'In Chrome, open the three-dot menu and choose Delete browsing data. Pick a time range, tick Cached images and files, then confirm. In Firefox, go to Settings → Privacy & Security → Cookies and Site Data → Clear Data.\n\nClearing cookies too will sign you out of sites, so untick cookies if you only want to clear the cache. A reload may feel slower for a moment while files download again.',
        keywords: ['how to clear cache', 'clear browser cache', 'clear cache chrome', 'clear cache firefox', 'clear cache on computer', 'delete browsing data', 'clear browsing data', 'how to clear browser cache'],
        links: [{ label: 'Google: clear cache and cookies', url: 'https://support.google.com/accounts/answer/32050?hl=en' }],
        related: ['clear-cache-iphone', 'screenshot-windows', 'stays-local'],
        flow: null,
        updated: '2026-12-23',
        note: 'Google and Firefox help pages.'
      },
      {
        id: 'clear-cache-iphone',
        question: 'How do I clear the Safari cache on an iPhone?',
        shortLabel: 'Clear iPhone Safari cache',
        answer: 'For Safari on iPhone, go to Settings → Apps → Safari → Clear History and Website Data. To clear website data but keep history, go to Settings → Apps → Safari → Advanced → Website Data → Remove All Website Data.\n\nOn older iOS versions, Safari appears directly in Settings instead of under Apps. For Chrome on iPhone, open the three-dot menu → Delete Browsing Data.',
        keywords: ['how to clear cache on iphone', 'clear safari cache', 'clear cache iphone', 'clear safari history', 'iphone safari cache', 'clear iphone cache', 'how to clear safari cache on iphone'],
        links: [{ label: 'Apple: clear history and cookies in Safari', url: 'https://support.apple.com/en-us/105082' }],
        related: ['clear-browser-cache', 'screenshot-iphone', 'stays-local'],
        flow: null,
        updated: '2026-12-23',
        note: 'Apple support.'
      },
      {
        id: 'boil-eggs',
        question: 'How long should I boil eggs?',
        shortLabel: 'Boil eggs',
        answer: 'Lower the eggs into gently simmering water. Cook about 6 minutes for a runny yolk, 8 minutes for a soft-set yolk, or 10 minutes for hard-boiled.\n\nMove them to cold water afterward to stop the cooking. Times start once the water returns to a gentle simmer, and larger eggs need a little longer.',
        keywords: ['how long to boil eggs', 'boil eggs', 'how to boil an egg', 'soft boiled egg time', 'hard boiled egg time', 'boiled eggs time', 'how long do you boil eggs'],
        links: [{ label: 'Queensland Health: how to boil an egg', url: 'https://hw.qld.gov.au/cooking-skills/how-to-boil-an-egg/' }],
        related: ['cook-rice', 'make-a-budget', 'water-per-day'],
        flow: null,
        updated: '2026-12-23',
        note: 'Queensland Health cooking guide.'
      },
      {
        id: 'cook-rice',
        question: 'How do I cook rice on the stove?',
        shortLabel: 'Cook rice',
        answer: 'For plain white rice, rinse it, then use about 1 part rice to 2 parts water. Bring it to a boil, cover, and cook on low heat for about 18 minutes.\n\nTake it off the heat and let it rest, covered, for 5 to 10 minutes, then fluff with a fork. Brown rice needs more water, about 2.5 parts, and 35 to 45 minutes. Check the package directions for your rice.',
        keywords: ['how to cook rice', 'cook rice', 'how long to cook rice', 'rice to water ratio', 'how to make rice', 'white rice water ratio'],
        links: [],
        related: ['boil-eggs', 'ounces-in-a-cup', 'make-a-budget'],
        flow: null,
        updated: '2026-12-23',
        note: 'General stovetop method; follow the package.'
      },
      {
        id: 'tie-a-tie',
        question: 'How do I tie a tie?',
        shortLabel: 'Tie a tie',
        answer: 'Start with the wide end on your right and the thin end on your left, with the thin end near your belt. Cross the wide end over the front, then bring it under and up through the neck loop.\n\nDrop the wide end down through the loop you just made in front, then pull it gently and slide the knot up. This is the four-in-hand knot, and it works with most ties.',
        keywords: ['how to tie a tie', 'tie a tie', 'four in hand knot', 'simple tie knot', 'how to tie a necktie', 'tie a necktie'],
        links: [{ label: 'Ties.com: four-in-hand knot', url: 'https://www.ties.com/how-to-tie-a-tie/four-in-hand' }],
        related: ['change-a-tire', 'make-a-budget', 'boil-eggs'],
        flow: null,
        updated: '2026-12-23',
        note: 'Ties.com knot guide.'
      },
      {
        id: 'change-a-tire',
        question: 'How do I change a flat tire?',
        shortLabel: 'Change a tire',
        answer: 'Pull fully off the road onto flat, firm ground. Turn on the hazard lights and set the parking brake. Loosen the lug nuts about a half turn while the wheel is still on the ground.\n\nRaise the car with the jack at the maker’s jacking point, swap the wheel, and tighten the nuts in a star pattern. Lower the car, tighten again, and check the spare’s pressure soon after.',
        keywords: ['how to change a tire', 'change a tire', 'change a flat tire', 'how to change a flat tire', 'tire change steps', 'replace a tire'],
        links: [{ label: 'AAA: how to change a tire', url: 'https://www.aaa.com/autorepair/articles/auto-repair-basics/how-to-change-a-tire-in-11-easy-steps' }],
        related: ['tie-a-tie', 'make-a-budget', 'clear-browser-cache'],
        flow: null,
        updated: '2026-12-23',
        note: 'AAA guide.'
      },
      {
        id: 'make-a-budget',
        question: 'How do I make a monthly budget?',
        shortLabel: 'Make a budget',
        answer: 'Start with your monthly take-home pay, then list essentials: housing, food, utilities, transport and minimum debt payments. A common guide is 50/30/20: 50% of take-home pay for needs, 30% for wants, and 20% for savings and extra debt payments.\n\nAdjust the split to fit your situation. Track spending for a month to see what is realistic, and review it each month.',
        keywords: ['how to make a budget', 'make a budget', '50 30 20 rule', 'budgeting', 'how to budget', 'monthly budget', '50 30 20 budget'],
        links: [{ label: 'Consumer Financial Protection Bureau: budget guide', url: 'https://files.consumerfinance.gov/f/documents/cfpb_building_block_activities_learning-about-budgets_guide.pdf' }],
        related: ['what-is-compound-interest', 'what-is-apr', 'what-is-inflation'],
        flow: null,
        updated: '2026-12-23',
        note: 'Consumer Financial Protection Bureau.'
      },
      {
        id: 'what-is-a-stock',
        question: 'What is a stock?',
        shortLabel: 'What is a stock?',
        answer: 'A stock, or share, is a unit of ownership in a company. If the company does well, the stock may rise in value, and some companies pay part of their profits to shareholders as dividends.\n\nShare prices can fall, and you can lose the money you put in. Stocks are not savings accounts.',
        keywords: ['what is a stock', 'what are stocks', 'stock meaning', 'how does a stock work', 'stock definition', 'define stock', 'what is a share'],
        links: [{ label: 'Consumer Financial Protection Bureau glossary', url: 'https://files.consumerfinance.gov/f/documents/cfpb_building_block_activities_glossary.pdf' }],
        related: ['what-is-an-index-fund', 'what-is-compound-interest', 'what-is-inflation'],
        flow: null,
        updated: '2026-12-23',
        note: 'General explainer; not financial advice.'
      },
      {
        id: 'what-is-compound-interest',
        question: 'What is compound interest?',
        shortLabel: 'What is compound interest?',
        answer: 'Compound interest is interest paid on both the original money and the interest already earned. For example, $1,000 at 5% a year grows to $1,050 after one year and $1,102.50 after two.\n\nIt helps savings grow faster. On debt, such as a credit card, it works against you because unpaid interest is added to the balance.',
        keywords: ['what is compound interest', 'compound interest', 'compound interest meaning', 'how does compound interest work', 'define compound interest', 'interest on interest'],
        links: [{ label: 'Consumer Financial Protection Bureau: how compound interest works', url: 'https://www.consumerfinance.gov/ask-cfpb/how-does-compound-interest-work-en-1683/' }],
        related: ['what-is-apr', 'make-a-budget', 'what-is-a-stock'],
        flow: null,
        updated: '2026-12-23',
        note: 'Consumer Financial Protection Bureau.'
      },
      {
        id: 'what-is-apr',
        question: 'What is APR?',
        shortLabel: 'What is APR?',
        answer: 'APR stands for annual percentage rate. It is the yearly cost of borrowing, shown as a percentage.\n\nBecause it includes the interest rate and some fees, an APR lets you compare loans and credit cards on the same basis. A lower APR is usually cheaper, but check the other terms too.',
        keywords: ['what is apr', 'what does apr mean', 'apr meaning', 'annual percentage rate', 'apr vs interest rate', 'define apr', 'what is apr interest'],
        links: [{ label: 'Consumer Financial Protection Bureau: credit card key terms', url: 'https://www.consumerfinance.gov/consumer-tools/credit-cards/answers/key-terms/' }],
        related: ['what-is-compound-interest', 'make-a-budget', 'what-is-a-stock'],
        flow: null,
        updated: '2026-12-23',
        note: 'Consumer Financial Protection Bureau.'
      },
      {
        id: 'what-is-an-index-fund',
        question: 'What is an index fund?',
        shortLabel: 'What is an index fund?',
        answer: 'An index fund is a mutual fund or ETF built to track a market index such as the S&P 500. It holds many of the investments in that index instead of picking a few.\n\nIt usually costs less than an actively managed fund, but it still rises and falls with the market. Index funds do not promise a profit.',
        keywords: ['what is an index fund', 'index fund', 'index fund meaning', 'index funds explained', 'what is an index fund and how does it work', 'define index fund'],
        links: [{ label: 'Investor.gov: mutual funds and ETFs', url: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/mutual-funds-and-exchange-traded-4' }],
        related: ['what-is-a-stock', 'what-is-compound-interest', 'what-is-inflation'],
        flow: null,
        updated: '2026-12-23',
        note: 'Investor.gov; not financial advice.'
      },
      {
        id: 'what-is-inflation',
        question: 'What is inflation?',
        shortLabel: 'What is inflation?',
        answer: 'Inflation is the rate at which prices for goods and services rise over time. When inflation is 3% a year, something that costs $100 today costs about $103 a year later.\n\nInflation reduces what each dollar can buy. Central banks often raise interest rates to slow it down.',
        keywords: ['what is inflation', 'inflation meaning', 'inflation definition', 'how does inflation work', 'define inflation', 'what causes inflation'],
        links: [{ label: 'U.S. Bureau of Labor Statistics: Consumer Price Index', url: 'https://www.bls.gov/cpi/' }],
        related: ['what-is-apr', 'what-is-compound-interest', 'make-a-budget'],
        flow: null,
        updated: '2026-12-23',
        note: 'General economics explainer.'
      },
      {
        id: 'what-is-artificial-intelligence',
        question: 'What is artificial intelligence?',
        shortLabel: 'What is AI?',
        answer: 'AI, or artificial intelligence, is a field of computer science that builds systems to do tasks that normally need human intelligence, such as recognizing images, understanding language or helping make decisions.\n\nModern AI often uses machine learning, where a program learns patterns from data. AI is a broad label, and it does not mean a computer thinks like a person.',
        keywords: ['what is ai', 'what is artificial intelligence', 'artificial intelligence definition', 'ai meaning', 'define ai', 'what does ai stand for', 'ai definition'],
        links: [{ label: 'NIST AI glossary', url: 'https://csrc.nist.gov/glossary/term/artificial_intelligence' }],
        related: ['what-is-machine-learning', 'what-is-an-api', 'what-is-5g'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST Computer Security Resource Center glossary.'
      },
      {
        id: 'what-is-an-api',
        question: 'What is an API?',
        shortLabel: 'What is an API?',
        answer: 'An API, or application programming interface, is a set of rules that lets one program ask another for data or actions. For example, a weather app calls a weather service’s API to get a forecast without knowing how that service works inside.\n\nWeb APIs usually use web addresses and data formats such as JSON. Nerdvark uses provider APIs directly from your browser.',
        keywords: ['what is an api', 'api meaning', 'application programming interface', 'what does api stand for', 'api definition', 'define api', 'what is api'],
        links: [{ label: 'NIST glossary: application programming interface', url: 'https://csrc.nist.gov/glossary/term/application_programming_interface' }],
        related: ['what-is-https', 'what-is-artificial-intelligence', 'free-lookups'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST glossary.'
      },
      {
        id: 'what-is-a-vpn',
        question: 'What is a VPN?',
        shortLabel: 'What is a VPN?',
        answer: 'A VPN, or virtual private network, makes an encrypted tunnel between your device and a VPN server, then sends your traffic through it. It hides your traffic from the local network, such as public Wi-Fi, and shows the VPN server’s address to websites instead of yours.\n\nIt does not make you anonymous by itself, and HTTPS still protects the sites you visit.',
        keywords: ['what is a vpn', 'vpn meaning', 'virtual private network', 'what does vpn stand for', 'vpn definition', 'define vpn', 'what is vpn'],
        links: [{ label: 'CISA glossary', url: 'https://www.cisa.gov/resources-tools/resources/project-upskill-glossary' }],
        related: ['what-is-https', 'what-is-phishing', 'what-is-dns'],
        flow: null,
        updated: '2026-12-23',
        note: 'CISA glossary.'
      },
      {
        id: 'what-is-phishing',
        question: 'What is phishing?',
        shortLabel: 'What is phishing?',
        answer: 'Phishing is a scam that tricks people into giving away passwords, card numbers or other private data. The scammer sends a fake email, text or site that looks like a real company, often with a fake login page.\n\nDo not use links or phone numbers in unexpected messages. Open the company’s site or app directly instead, and turn on two-step sign-in where you can.',
        keywords: ['what is phishing', 'phishing meaning', 'phishing definition', 'phishing email', 'define phishing', 'what is a phishing scam'],
        links: [{ label: 'NIST glossary: phishing', url: 'https://csrc.nist.gov/glossary/term/phishing' }],
        related: ['what-is-a-vpn', 'what-is-https', 'what-is-dns'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST glossary.'
      },
      {
        id: 'what-is-blockchain',
        question: 'What is a blockchain?',
        shortLabel: 'What is blockchain?',
        answer: 'A blockchain is a shared digital ledger of records grouped into blocks. Each block is linked to the one before it with cryptography, which makes past records very hard to change, and copies live on many computers.\n\nBitcoin and other cryptocurrencies use blockchains, but blockchains are also used for other records that need a shared history.',
        keywords: ['what is blockchain', 'what is a blockchain', 'blockchain meaning', 'blockchain definition', 'how does blockchain work', 'define blockchain'],
        links: [{ label: 'NIST glossary: blockchain', url: 'https://csrc.nist.gov/glossary/term/blockchain' }],
        related: ['what-is-cryptocurrency', 'what-is-machine-learning', 'what-is-https'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST glossary.'
      },
      {
        id: 'what-is-cryptocurrency',
        question: 'What is cryptocurrency?',
        shortLabel: 'What is cryptocurrency?',
        answer: 'Cryptocurrency is digital money that uses cryptography and a shared ledger, usually a blockchain, to record and verify transfers without a central bank. Bitcoin, started in 2009, was the first widely used one, and thousands exist now.\n\nPrices can swing sharply, and losing your private key can mean losing the funds. Only invest money you could afford to lose.',
        keywords: ['what is cryptocurrency', 'what is crypto', 'cryptocurrency meaning', 'crypto meaning', 'cryptocurrency definition', 'define cryptocurrency', 'how does cryptocurrency work'],
        links: [],
        related: ['what-is-blockchain', 'what-is-a-stock', 'what-is-phishing'],
        flow: null,
        updated: '2026-12-23',
        note: 'General explainer; not financial advice.'
      },
      {
        id: 'what-is-machine-learning',
        question: 'What is machine learning?',
        shortLabel: 'What is machine learning?',
        answer: 'Machine learning is a type of AI where a computer learns patterns from data instead of following only hand-written rules. More or better data can improve its accuracy at a task, such as sorting photos or predicting demand.\n\nIt can also repeat bias or mistakes found in the data, so its answers are not automatically right.',
        keywords: ['what is machine learning', 'machine learning meaning', 'machine learning definition', 'how does machine learning work', 'define machine learning', 'what is ml'],
        links: [{ label: 'NIST glossary: machine learning', url: 'https://csrc.nist.gov/glossary/term/machine_learning' }],
        related: ['what-is-artificial-intelligence', 'what-is-an-api', 'what-is-5g'],
        flow: null,
        updated: '2026-12-23',
        note: 'NIST glossary.'
      },
      {
        id: 'what-is-5g',
        question: 'What is 5G?',
        shortLabel: 'What is 5G?',
        answer: '5G is the fifth generation of mobile phone network technology, following 4G. It offers faster data speeds and lower delay, called latency, than earlier networks.\n\nReal speed and coverage depend on your carrier, your phone and where you are. A 5G symbol on the screen does not always mean a fast connection.',
        keywords: ['what is 5g', '5g meaning', '5g definition', 'what does 5g mean', 'fifth generation network', 'what is 5g network'],
        links: [],
        related: ['what-is-https', 'what-is-artificial-intelligence', 'what-is-dns'],
        flow: null,
        updated: '2026-12-23',
        note: 'General technology definition.'
      },
      {
        id: 'what-is-https',
        question: 'What is HTTPS?',
        shortLabel: 'What is HTTPS?',
        answer: 'HTTPS is the secure version of HTTP, the protocol browsers use to load web pages. It encrypts the traffic between your browser and the website with TLS, so other people on the network cannot read or change it.\n\nLook for the padlock or “https://” in the address bar, and never enter a password on a page that uses plain HTTP. HTTPS protects the connection, but it does not prove the site is honest.',
        keywords: ['what is https', 'https meaning', 'what is http', 'difference between http and https', 'is https safe', 'http vs https', 'what does https mean', 'why is https important'],
        links: [{ label: 'MDN glossary: HTTPS', url: 'https://developer.mozilla.org/en-US/docs/Glossary/HTTPS' }],
        related: ['what-is-a-vpn', 'what-is-dns', 'what-is-phishing'],
        flow: null,
        updated: '2026-12-23',
        note: 'MDN web docs.'
      },
      {
        id: 'what-is-dns',
        question: 'What is DNS?',
        shortLabel: 'What is DNS?',
        answer: 'DNS, or Domain Name System, is the internet’s phone book. It turns a name people can read, such as example.com, into the numeric IP address that computers use to find the server.\n\nYour device asks a DNS resolver, which often belongs to your internet provider or a public service. If DNS fails, websites may not load even when your connection works.',
        keywords: ['what is dns', 'dns meaning', 'domain name system', 'what does dns stand for', 'dns definition', 'define dns', 'how does dns work'],
        links: [{ label: 'MDN glossary: DNS', url: 'https://developer.mozilla.org/en-US/docs/Glossary/DNS' }],
        related: ['what-is-https', 'what-is-a-vpn', 'what-is-an-api'],
        flow: null,
        updated: '2026-12-23',
        note: 'MDN web docs.'
      },
      {
        id: 'hours-of-sleep-needed',
        question: 'How much sleep do I need?',
        shortLabel: 'Hours of sleep needed',
        answer: 'Most adults need 7 to 9 hours of sleep a night. Teenagers need 8 to 10 hours, children aged 6 to 12 need 9 to 12, and younger children need more.\n\nSleep needs vary by person, and feeling rested most days is a good sign. Talk to a doctor if you often feel very sleepy during the day or cannot sleep.',
        keywords: ['how much sleep do i need', 'how many hours of sleep', 'hours of sleep needed', 'how many hours of sleep do i need', 'sleep hours by age', 'how much sleep', 'how much sleep should i get'],
        links: [{ label: 'NHLBI: how much sleep is enough', url: 'https://www.nhlbi.nih.gov/health/sleep/how-much-sleep' }],
        related: ['water-per-day', 'why-is-the-sky-blue', 'boil-eggs'],
        flow: null,
        updated: '2026-12-23',
        note: 'National Heart, Lung, and Blood Institute.'
      },
      {
        id: 'why-is-the-sky-blue',
        question: 'Why is the sky blue?',
        shortLabel: 'Why is the sky blue?',
        answer: 'Sunlight is a mix of all colors, and air molecules scatter the shorter blue wavelengths much more than the red ones. That scattered blue light reaches your eyes from all directions, so the sky looks blue.\n\nNear the horizon the sky looks paler because the light has passed through more air. At sunset, the blue is scattered away and reds and oranges reach you directly.',
        keywords: ['why is the sky blue', 'why sky blue', 'why is sky blue', 'sky blue reason', 'why is the sky blue for kids', 'why is the sky blue science'],
        links: [{ label: 'NOAA: why is the sky blue?', url: 'https://www.nesdis.noaa.gov/about/k-12-education/atmosphere/why-the-sky-blue' }],
        related: ['hours-of-sleep-needed', 'water-per-day', 'what-is-5g'],
        flow: null,
        updated: '2026-12-23',
        note: 'NOAA satellite and information service.'
      },
      {
        id: 'affect-vs-effect',
        question: 'What is the difference between affect and effect?',
        shortLabel: 'Affect vs effect',
        answer: '“Affect” is usually a verb meaning to influence: “The weather affects my mood.” “Effect” is usually a noun meaning a result: “The effect was immediate.”\n\nA few set phrases break the rule, such as “effect a change” (to bring it about) and “affect” as a technical word for emotion. For everyday writing, verb = affect, noun = effect.',
        keywords: ['affect vs effect', 'effect vs affect', 'difference between affect and effect', 'affect or effect', 'when to use affect and effect', 'affect vs effect examples', 'when to use affect vs effect'],
        links: [{ label: 'Merriam-Webster: affect vs effect', url: 'https://www.merriam-webster.com/grammar/affect-vs-effect-usage-difference' }],
        related: ['its-vs-its', 'hours-of-sleep-needed', 'why-is-the-sky-blue'],
        flow: null,
        updated: '2026-12-23',
        note: 'Merriam-Webster usage note.'
      },
      {
        id: 'water-per-day',
        question: 'How much water should I drink a day?',
        shortLabel: 'Water per day',
        answer: 'As a general guide, men need about 13 cups (3 liters) of fluids a day and women about 9 cups (2.2 liters). That includes water, other drinks and water from food.\n\nNeeds rise with heat, exercise and some health conditions. Thirst and pale-yellow urine are useful everyday signs, and a doctor can give personal advice if your kidneys or heart need fluid limits.',
        keywords: ['how much water should i drink', 'how much water a day', 'cups of water a day', 'daily water intake', 'how much water should you drink a day', 'water per day', 'how much water per day'],
        links: [{ label: 'National Academies: dietary reference intakes for water', url: 'https://www.nationalacademies.org/read/10925/chapter/6' }],
        related: ['hours-of-sleep-needed', 'ounces-in-a-cup', 'why-is-the-sky-blue'],
        flow: null,
        updated: '2026-12-23',
        note: 'National Academies dietary reference intakes.'
      },
      {
        id: 'its-vs-its',
        question: 'When do I use “its” or “it’s”?',
        shortLabel: 'Its vs it’s',
        answer: '“Its” without an apostrophe shows possession: “The cat licked its paw.” “It’s” with an apostrophe is short for “it is” or “it has”: “It’s raining” or “It’s been a long day.”\n\nIf you can swap in “it is” and the sentence still makes sense, use “it’s”. Otherwise use “its”.',
        keywords: ['when do i use its or it s', 'its vs it s', 'its or it s', 'difference between its and it s', 'when to use its and it s', 'its apostrophe rule', 'when to use its vs it s'],
        links: [],
        related: ['affect-vs-effect', 'hours-of-sleep-needed', 'why-is-the-sky-blue'],
        flow: null,
        updated: '2026-12-23',
        note: 'General grammar rule.'
      }
    ]
  };
})();
