/*
 * Nerdvark key setup guides.
 *
 * This file is plain content. Edit the words, links and limits here.
 * app.js reads window.NERDVARK_KEY_GUIDES and builds the provider picker and
 * guides inside the site chat. Nothing in this file makes a network request.
 *
 * Provider fields:
 *   name        Short provider name shown in the guide.
 *   group       'answers' or 'search'.
 *   purpose     One line shown in the provider list.
 *   field       Settings / Keys input name (data-key-input), or null for a
 *               server-only site key with no field in Settings / Keys.
 *   actionLabel Text on the button at the end of the guide.
 *   signup      { text, links: [{ label, url }] } - where to sign up.
 *   create      { text, links: [{ label, url }] } - where to create the key.
 *   keyLooks    { example, text } - what the key looks like.
 *   plan        { badge, free, limit } - whether it is free and its limit.
 *   paste       Text that says exactly where the key goes.
 */
(() => {
  'use strict';

  window.NERDVARK_KEY_GUIDES = {
    updated: 'December 2026',
    groups: {
      answers: {
        title: 'For answers',
        note: 'One answer key turns chat on. More keys add fallbacks.'
      },
      search: {
        title: 'For web search',
        note: 'Search keys add web results to answers. They do not turn chat on by themselves.'
      }
    },
    order: {
      answers: ['gemini', 'groq', 'openrouter', 'anthropic', 'openai', 'freebuff'],
      search: ['tavily', 'serper', 'exa']
    },
    providers: {
      gemini: {
        name: 'Gemini',
        group: 'answers',
        purpose: 'Writes answers and can search the web. A good first free key.',
        field: 'gemini',
        actionLabel: 'Open Settings and paste it',
        signup: {
          text: 'Go to Google AI Studio and sign in with a Google account. Use the account you want to keep the key under. No card is needed to start.',
          links: [{ label: 'Open Google AI Studio', url: 'https://aistudio.google.com/' }]
        },
        create: {
          text: 'Open the API keys page in Google AI Studio. Press Create API key, pick a Google Cloud project (or let it create one), then copy the key. Copy it when it appears: it is easiest to copy then.',
          links: [{ label: 'Open Gemini API keys', url: 'https://aistudio.google.com/app/apikey' }]
        },
        keyLooks: {
          example: 'AIzaSy… or AQ.…',
          text: 'Gemini keys start with AIza or AQ. They are long strings of letters, numbers, dashes, underscores and dots. This site accepts both formats.'
        },
        plan: {
          badge: 'Free tier available',
          free: 'Yes. Google AI Studio has a free tier for several Gemini models, and no card is needed to start.',
          limit: 'Free limits vary by model: requests per minute, requests per day and tokens per minute. Paid use needs billing on the Google Cloud project. Check the Gemini pricing page for current numbers.'
        },
        paste: {
          text: 'Open Settings / Keys in this chat. Paste the key into the Gemini key field (the first field, labelled Gemini key). Press Test to check it, then press Save keys. Your key stays in this browser only.'
        }
      },

      groq: {
        name: 'Groq',
        group: 'answers',
        purpose: 'Writes fast answers and can search the web. Free plan with daily limits.',
        field: 'groq',
        actionLabel: 'Open Settings and paste it',
        signup: {
          text: 'Go to the GroqCloud console and sign up with Google, GitHub or email. No card is needed for the free plan.',
          links: [{ label: 'Open GroqCloud', url: 'https://console.groq.com/' }]
        },
        create: {
          text: 'Open API Keys in the left menu. Press Create API Key, give it a name, then copy the key. Groq shows the full key only once.',
          links: [{ label: 'Open Groq API keys', url: 'https://console.groq.com/keys' }]
        },
        keyLooks: {
          example: 'gsk_…',
          text: 'Groq keys start with gsk_ followed by letters and numbers.'
        },
        plan: {
          badge: 'Free plan',
          free: 'Yes. Groq has a free developer plan, and no card is needed to start.',
          limit: 'The free plan has daily request and token limits for each model. Your limits are listed in the Groq console under Limits. Paid Developer tier removes the free limits. Check the Groq pricing page for current numbers.'
        },
        paste: {
          text: 'Open Settings / Keys in this chat. Paste the key into the Groq key field (labelled Groq key (fallback)). Press Test, then press Save keys. Your key stays in this browser only.'
        }
      },

      openrouter: {
        name: 'OpenRouter',
        group: 'answers',
        purpose: 'One key for many answer models, with some free models.',
        field: 'openrouter',
        actionLabel: 'Open Settings and paste it',
        signup: {
          text: 'Go to OpenRouter and sign in with Google or GitHub, or create an email account. No card is needed to start.',
          links: [{ label: 'Open OpenRouter', url: 'https://openrouter.ai/' }]
        },
        create: {
          text: 'Open the Keys page (also under Settings → Keys). Press Create Key, choose a name and an optional credit limit, then copy the key. The full key shows only once.',
          links: [{ label: 'Open OpenRouter keys', url: 'https://openrouter.ai/keys' }]
        },
        keyLooks: {
          example: 'sk-or-v1-… (64 letters or numbers after the prefix)',
          text: 'OpenRouter keys start with sk-or-v1- followed by 64 lowercase letters and numbers (hex).'
        },
        plan: {
          badge: 'Free models or paid',
          free: 'Partly. There is no monthly fee, and many models have a :free suffix. Other models use credits from your OpenRouter account.',
          limit: 'Free models (the model ID ends with :free) allow about 50 requests a day. A one-time $10 credit top-up raises this to about 1,000 free requests a day, under OpenRouter’s current rules. Each model page shows its own limit. To use a free model here, open Model choices in Settings / Keys and set the OpenRouter model to an ID that ends with :free. Leave it blank for openrouter/auto.'
        },
        paste: {
          text: 'Open Settings / Keys in this chat. Paste the key into the OpenRouter key field (labelled OpenRouter key). Press Test, then press Save keys. If you want a free model, also set OpenRouter model under Model choices. Your key stays in this browser only.'
        }
      },

      anthropic: {
        name: 'Anthropic',
        group: 'answers',
        purpose: 'Writes careful answers with Claude models. Paid.',
        field: 'anthropic',
        actionLabel: 'Open Settings and paste it',
        signup: {
          text: 'Go to the Anthropic Console (Claude Platform) and sign in or create an account. Add a payment method or buy credits to use the API.',
          links: [{ label: 'Open Anthropic Console', url: 'https://platform.claude.com/' }]
        },
        create: {
          text: 'Open API Keys in the console. Press Create Key, give it a name, then copy the key. Do not create or paste an admin key here.',
          links: [{ label: 'Open Anthropic API keys', url: 'https://platform.claude.com/keys/api-keys' }]
        },
        keyLooks: {
          example: 'sk-ant-api03-…',
          text: 'Anthropic API keys start with sk-ant-api, then two digits and a dash, then a long string of letters, numbers, dashes and underscores. This site does not accept admin keys.'
        },
        plan: {
          badge: 'Paid only',
          free: 'No. Anthropic API use is paid as you go; there is no free API tier. Claude apps and plans are separate.',
          limit: 'Limits depend on your usage tier: requests per minute, input tokens per minute and output tokens per minute. New accounts start in a low tier. You pay for input and output tokens. Check Anthropic pricing for current rates.'
        },
        paste: {
          text: 'Open Settings / Keys in this chat. Paste the key into the Anthropic key field (labelled Anthropic key). Press Test, then press Save keys. Your key stays in this browser only.'
        }
      },

      openai: {
        name: 'OpenAI',
        group: 'answers',
        purpose: 'Writes answers with GPT models. Paid.',
        field: 'openai',
        actionLabel: 'Open Settings and paste it',
        signup: {
          text: 'Go to the OpenAI API platform and sign in or create an account. Add billing or prepaid credits to use the API. ChatGPT plans do not include API use.',
          links: [{ label: 'Open OpenAI Platform', url: 'https://platform.openai.com/' }]
        },
        create: {
          text: 'Open API keys in the platform. Press Create new secret key, choose a project, then copy the key. Do not use an admin key. If you restrict the key, allow the Responses API.',
          links: [{ label: 'Open OpenAI API keys', url: 'https://platform.openai.com/api-keys' }]
        },
        keyLooks: {
          example: 'sk-proj-…',
          text: 'OpenAI keys start with sk-. Project keys start with sk-proj-, service account keys start with sk-svcacct-, and older keys start with sk- and letters. This site does not accept admin keys (sk-admin-).'
        },
        plan: {
          badge: 'Paid only',
          free: 'No published free API tier. API use is pay as you go; ChatGPT plans are separate.',
          limit: 'Limits depend on your usage tier: requests per minute and tokens per minute. You pay for input and output tokens. Check the OpenAI API pricing page for current rates.'
        },
        paste: {
          text: 'Open Settings / Keys in this chat. Paste the key into the OpenAI key field (labelled OpenAI key). Press Test, then press Save keys. Your key stays in this browser only.'
        }
      },

      freebuff: {
        name: 'Freebuff',
        group: 'answers',
        purpose: 'Last answer fallback. Runs on the site server only, never from this browser.',
        field: null,
        serverOnly: true,
        actionLabel: 'Open Settings and check Freebuff',
        signup: {
          text: 'Go to freebuff.com to create a Freebuff account, or open the Freebuff API page and join the API waitlist. API access opens a few accounts at a time, in queue order.',
          links: [
            { label: 'Open Freebuff', url: 'https://freebuff.com/' },
            { label: 'Open Freebuff API', url: 'https://api.freebuff.page/' }
          ]
        },
        create: {
          text: 'Freebuff API keys come from your Freebuff account or the Freebuff API page. In the official docs, API keys live under the Developer API settings (freebuff.com/?settings=api). Press the key button there and copy the key.',
          links: [{ label: 'Open Developer API settings', url: 'https://freebuff.com/?settings=api' }]
        },
        keyLooks: {
          example: 'fb-free-…',
          text: 'Freebuff API keys start with fb-free- in the official examples. They use letters, numbers, dots, dashes and underscores. This site accepts 8 to 300 of those characters.'
        },
        plan: {
          badge: 'Free (waitlist)',
          free: 'Yes. The Freebuff API is free and funded by ads, with no card and no credits to buy. Some paid plans can send part of their daily hours to the API.',
          limit: 'Freebuff spends daily hours, not a count of requests. The daily allowance depends on your region (for example 30 hours a day in the United States, and less in other regions), and API access opens from a waitlist. Check the Freebuff API page for current limits.'
        },
        paste: {
          text: 'Freebuff is a site key only. There is no Freebuff field in Settings / Keys, and visitors cannot paste it or save it in this browser. The site owner adds it in Freebuff Sites → Secrets as FREEBUFF_API_KEY, then deploys the site. The server uses it only as the last answer fallback, without web tools. Never put it in site files or browser storage.'
        }
      },

      tavily: {
        name: 'Tavily',
        group: 'search',
        purpose: 'Adds web search results to answers. Free plan: 1,000 credits a month.',
        field: 'tavily',
        actionLabel: 'Open Settings and paste it',
        signup: {
          text: 'Go to the Tavily Platform and sign up with email, Google or GitHub. No card is needed for the free plan.',
          links: [{ label: 'Open Tavily', url: 'https://app.tavily.com/' }]
        },
        create: {
          text: 'After sign-in, your dashboard shows API keys. Copy a key, or press + next to API keys to create one. Give it a name, choose Development (100 requests per minute) or Production (1,000 requests per minute), then copy it.',
          links: [{ label: 'Open Tavily dashboard', url: 'https://app.tavily.com/home' }]
        },
        keyLooks: {
          example: 'tvly-…',
          text: 'Tavily keys start with tvly- followed by letters, numbers, dashes or underscores.'
        },
        plan: {
          badge: 'Free plan',
          free: 'Yes. The free Researcher plan gives 1,000 API credits a month, with no card needed.',
          limit: 'Credits reset on the first day of each month. The free plan allows 100 requests per minute. One search can use one or more credits depending on its depth. When credits run out, requests stop until the reset or an upgrade. Pressing Test in Settings / Keys uses one credit.'
        },
        paste: {
          text: 'Open Settings / Keys in this chat. Paste the key into the Tavily key field (labelled Tavily key (web search)). Press Test (it uses one credit), then press Save keys. A search key only adds web results; it does not turn chat on by itself.'
        }
      },

      serper: {
        name: 'Serper',
        group: 'search',
        purpose: 'Adds Google search results to answers. 2,500 free queries at signup.',
        field: 'serper',
        actionLabel: 'Open Settings and paste it',
        signup: {
          text: 'Go to Serper and create a free account with your name, email and a password. No card is needed.',
          links: [{ label: 'Create a Serper account', url: 'https://serper.dev/signup' }]
        },
        create: {
          text: 'After signup, sign in and open API Keys in the Serper dashboard. Copy your API key, or create a new key and copy it.',
          links: [{ label: 'Open Serper', url: 'https://serper.dev/' }]
        },
        keyLooks: {
          example: '0123456789abcdef… (40 characters)',
          text: 'Serper keys have exactly 40 letters or numbers (hex: 0-9 and a-f). There is no prefix.'
        },
        plan: {
          badge: 'Free trial',
          free: 'Yes to start. New accounts get 2,500 free queries once, with no card needed.',
          limit: 'The 2,500 free queries are a one-time trial, not a monthly refill. After that you buy credits; top-ups start at 50,000 credits for $50 and last 6 months. Pressing Test in Settings / Keys uses one query.'
        },
        paste: {
          text: 'Open Settings / Keys in this chat. Paste the key into the Serper key field (labelled Serper key (web search)). Press Test (it uses one query), then press Save keys. A search key only adds web results; it does not turn chat on by itself.'
        }
      },

      exa: {
        name: 'Exa',
        group: 'search',
        purpose: 'Adds semantic web search to answers. $10 free credits a month.',
        field: 'exa',
        actionLabel: 'Open Settings and paste it',
        signup: {
          text: 'Go to the Exa Dashboard and sign in or create an account. No card is needed for the free Starter plan.',
          links: [{ label: 'Open Exa Dashboard', url: 'https://dashboard.exa.ai/' }]
        },
        create: {
          text: 'Open API Keys in the Exa dashboard. Press Create API key, give it a name, then copy it. You can also set a usage limit for the key on this page.',
          links: [{ label: 'Open Exa API keys', url: 'https://dashboard.exa.ai/api-keys' }]
        },
        keyLooks: {
          example: 'exa_…',
          text: 'Exa keys are long strings of letters, numbers, dashes or underscores (16 or more characters). They often start with exa_.'
        },
        plan: {
          badge: 'Free credits',
          free: 'Yes. The Starter plan gives $10 in free credits every month (about 2,500 Lite searches), plus a one-time $10 onboarding bonus. No card is needed.',
          limit: 'The $10 free balance resets on the first day of every month and does not carry over. Starter allows 10 searches per second. When credits run out, add prepaid credits on the Developer plan. Pressing Test in Settings / Keys uses one search.'
        },
        paste: {
          text: 'Open Settings / Keys in this chat. Paste the key into the Exa key field (labelled Exa key (optional)). Press Test (it uses one search), then press Save keys. A search key only adds web results; it does not turn chat on by itself.'
        }
      }
    }
  };
})();
