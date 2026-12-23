/*
 * Nerdvark key setup guides: plain content for the provider pages and the chat.
 *
 * The build turns each provider except Gemini into a /answers/provider-<id>/ page.
 * Gemini's guide is merged into the "Where can I get a free Gemini key?" page.
 * Nothing in this file makes a network request.
 *
 * Provider fields:
 *   name        Short provider name shown on the guide and in Settings → Keys.
 *   purpose     One line shown as the page lead.
 *   field       Settings → Keys provider id.
 *   actionLabel Text for the Settings button described in the guide.
 *   signup      { text, links: [{ label, url }] } - where to sign up.
 *   create      { text, links: [{ label, url }] } - where to create the key.
 *   keyLooks    { example, text } - what the key looks like.
 *   plan        { badge, free, limit } - whether it is free and its limits.
 *   paste       Text that says exactly where the key goes.
 */
(() => {
  'use strict';

  window.NERDVARK_KEY_GUIDES = {
    updated: '2026-12-23',

    providers: {
      gemini: {
        name: 'Gemini',
        purpose: 'Writes answers with Gemini models. A good first free key. Browser calls are allowed.',
        field: 'gemini',
        actionLabel: 'Open Settings → Keys',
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
          text: 'Gemini keys start with AIza or AQ. They are long strings of letters, numbers, dashes, underscores and dots. Nerdvark accepts both formats.'
        },
        plan: {
          badge: 'Free tier available',
          free: 'Yes. Google AI Studio has a free tier for several Gemini models, and no card is needed to start.',
          limit: 'Free limits vary by model: requests per minute, requests per day and tokens per minute. Paid use needs billing on the Google Cloud project. Check the Gemini pricing page for current numbers.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat (gear icon, then Keys). Paste the key into the Gemini card, press Test to check it, then press Save. Your key stays in this browser only.'
        }
      },

      groq: {
        name: 'Groq',
        purpose: 'Writes fast answers with open models. Free plan with daily limits. Browser calls are allowed.',
        field: 'groq',
        actionLabel: 'Open Settings → Keys',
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
          text: 'Open Settings → Keys in the chat. Paste the key into the Groq card, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      openrouter: {
        name: 'OpenRouter',
        purpose: 'One key for many answer models, with some free models. Browser calls are allowed.',
        field: 'openrouter',
        actionLabel: 'Open Settings → Keys',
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
          text: 'OpenRouter keys start with sk-or-v1- followed by letters and numbers. Older keys may differ.'
        },
        plan: {
          badge: 'Free models or paid',
          free: 'Partly. There is no monthly fee, and many models have a :free suffix. Other models use credits from your OpenRouter account.',
          limit: 'Free model limits change; check the OpenRouter activity page. The default model is openrouter/auto, which picks a model for you and is paid. Pick openrouter/free on the OpenRouter card in Settings → Keys to use free models, or type an ID that ends with :free. openrouter/free has its own request limits per minute and per day.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the OpenRouter card, pick or type a model, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      anthropic: {
        name: 'Anthropic',
        purpose: 'Writes careful answers with Claude models. Paid as you go. Browser calls are allowed with a header Nerdvark sends.',
        field: 'anthropic',
        actionLabel: 'Open Settings → Keys',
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
          text: 'Anthropic API keys start with sk-ant-api, then two digits and a dash, then a long string of letters, numbers, dashes and underscores. Nerdvark does not accept admin keys.'
        },
        plan: {
          badge: 'Paid only',
          free: 'No. Anthropic API use is paid as you go; there is no free API tier. Claude apps and plans are separate.',
          limit: 'Limits depend on your usage tier: requests per minute, input tokens per minute and output tokens per minute. You pay for input and output tokens. Some organization settings, such as zero data retention or a customer-managed encryption key, block browser calls even with a valid key. Check Anthropic pricing for current rates.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the Anthropic card, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      openai: {
        name: 'OpenAI',
        purpose: 'Writes answers with GPT models. Paid as you go. Browser calls are allowed.',
        field: 'openai',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'Go to the OpenAI API platform and sign in or create an account. Add billing or prepaid credits to use the API. ChatGPT plans do not include API use.',
          links: [{ label: 'Open OpenAI Platform', url: 'https://platform.openai.com/' }]
        },
        create: {
          text: 'Open API keys in the platform. Press Create new secret key, choose a project, then copy the key. Do not use an admin key.',
          links: [{ label: 'Open OpenAI API keys', url: 'https://platform.openai.com/api-keys' }]
        },
        keyLooks: {
          example: 'sk-proj-…',
          text: 'OpenAI keys start with sk-. Project keys start with sk-proj-, service account keys start with sk-svcacct-, and older keys start with sk- and letters. Nerdvark does not accept admin keys (sk-admin-).'
        },
        plan: {
          badge: 'Paid as you go',
          free: 'Mostly pay as you go. OpenAI lists a limited “Free” usage tier for some accounts in some countries; ChatGPT plans are separate.',
          limit: 'Limits depend on your usage tier: requests per minute and tokens per minute. You pay for input and output tokens. Check the OpenAI API pricing page for current rates.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the OpenAI card, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      mistral: {
        name: 'Mistral',
        purpose: 'Writes answers with Mistral models. Paid as you go. Browser calls are allowed.',
        field: 'mistral',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'Go to the Mistral AI console (La Plateforme) and sign in or create an account. To use the API, add billing or a paid plan in the console.',
          links: [{ label: 'Open Mistral console', url: 'https://console.mistral.ai/' }]
        },
        create: {
          text: 'Open API Keys in the console. Press Create new key, give it a name, then copy the key. Treat it like a password.',
          links: [{ label: 'Open Mistral API keys', url: 'https://console.mistral.ai/api-keys' }]
        },
        keyLooks: {
          example: '32 letters and numbers, no prefix',
          text: 'Mistral API keys are usually a short string of letters and numbers with no prefix. Copy the whole value.'
        },
        plan: {
          badge: 'Paid as you go',
          free: 'No free API usage on the free plan: API requests fail with HTTP 402 until you enable pay-as-you-go billing or a paid plan. Some accounts may get trial credit; check the console.',
          limit: 'Limits and prices depend on the plan and the model. The default is mistral-small-latest (Mistral Small 4); other choices include mistral-5-flash, mistral-5-nano and mistral-large-latest. Check the Mistral console for your plan and Mistral pricing for token rates.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the Mistral card, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      deepseek: {
        name: 'DeepSeek',
        purpose: 'Writes answers with DeepSeek Flash and V4 Pro models. Paid as you go.',
        field: 'deepseek',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'Go to the DeepSeek platform and sign in or create an account. Top up your balance to use the API.',
          links: [{ label: 'Open DeepSeek platform', url: 'https://platform.deepseek.com/' }]
        },
        create: {
          text: 'Open API keys in the platform. Press Create new API key, give it a name, then copy the key. It is shown only once.',
          links: [{ label: 'Open DeepSeek API keys', url: 'https://platform.deepseek.com/api_keys' }]
        },
        keyLooks: {
          example: 'sk-…',
          text: 'DeepSeek keys start with sk- followed by letters and numbers.'
        },
        plan: {
          badge: 'Paid as you go',
          free: 'No permanent free API tier. New accounts sometimes get trial credit; check the platform for current offers.',
          limit: 'You pay per token for input and output, priced per model; rates are lower at off-peak hours. Nerdvark turns thinking mode off for quick chat answers. Check the DeepSeek pricing page for current rates.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the DeepSeek card, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      xai: {
        name: 'xAI',
        purpose: 'Writes answers with Grok models. Paid as you go.',
        field: 'xai',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'Go to the xAI console and sign in or create an account. Add credits or a payment method to use the API.',
          links: [{ label: 'Open xAI console', url: 'https://console.x.ai/' }]
        },
        create: {
          text: 'Open API Keys in the console. Press Create API key, give it a name, then copy the key.',
          links: [{ label: 'Open xAI API keys', url: 'https://console.x.ai/' }]
        },
        keyLooks: {
          example: 'xai-…',
          text: 'xAI API keys start with xai- followed by letters and numbers.'
        },
        plan: {
          badge: 'Paid',
          free: 'Paid only. Some accounts may have promotional credit; check the console.',
          limit: 'You pay per token; rates depend on the model. Check the xAI console for current prices and limits.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the xAI card, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      together: {
        name: 'Together',
        purpose: 'Writes answers with open models hosted by Together AI. Paid as you go.',
        field: 'together',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'Go to Together AI and sign in or create an account. Add credits to use the API.',
          links: [{ label: 'Open Together AI', url: 'https://api.together.ai/' }]
        },
        create: {
          text: 'Open API Keys in your Together settings. Copy an existing key or create a new one.',
          links: [{ label: 'Open Together API keys', url: 'https://api.together.ai/settings/api-keys' }]
        },
        keyLooks: {
          example: 'a long string of letters and numbers (about 64 characters)',
          text: 'Together API keys are long strings with no prefix. Copy the whole value.'
        },
        plan: {
          badge: 'Paid as you go',
          free: 'No permanent free tier. Some accounts get starter credit; check the dashboard.',
          limit: 'You pay per token for each model. The default is zai-org/GLM-5.3-Flash; other choices include Qwen/Qwen3.5-9B, meta-models/Muse-Glimmer-30B and MiniMaxAI/MiniMax-M3.1-Flash. Check the Together dashboard for current rates and limits.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the Together card, pick a model or type one, press Test, then press Save.'
        }
      },

      cerebras: {
        name: 'Cerebras',
        purpose: 'Writes very fast answers with open models on Cerebras Inference. One-time trial credit.',
        field: 'cerebras',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'Go to Cerebras Inference Cloud and sign in or create an account. Add a payment method to get a one-time $5 trial credit that lasts 30 days.',
          links: [{ label: 'Open Cerebras Cloud', url: 'https://cloud.cerebras.ai/' }]
        },
        create: {
          text: 'Open API Keys in the Cerebras Cloud console. Press Create API Key, give it a name, then copy the key.',
          links: [{ label: 'Open Cerebras API keys', url: 'https://cloud.cerebras.ai/' }]
        },
        keyLooks: {
          example: 'csk-…',
          text: 'Cerebras API keys start with csk- followed by letters and numbers.'
        },
        plan: {
          badge: 'One-time trial credit',
          free: 'No renewing free tier. Add a payment method to get a one-time $5 promotional credit, valid for 30 days. API access pauses when the credit runs out unless you buy pay-as-you-go credits.',
          limit: 'Limits depend on your tier and model. Pay-as-you-go rates are about $0.35 per million input tokens and $0.75 per million output tokens for gpt-oss-120b. Some failed authorizations arrive without browser CORS headers, so a bad key can look like a network error; press Test in Settings → Keys to check it.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the Cerebras card, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      cohere: {
        name: 'Cohere',
        purpose: 'Writes answers with Cohere Command models. Free trial keys with limits.',
        field: 'cohere',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'Go to the Cohere dashboard and sign in or create an account. Trial API keys are free; production keys are paid.',
          links: [{ label: 'Open Cohere dashboard', url: 'https://dashboard.cohere.com/' }]
        },
        create: {
          text: 'Open API Keys in the dashboard. Copy a trial key or create a new production key.',
          links: [{ label: 'Open Cohere API keys', url: 'https://dashboard.cohere.com/api-keys' }]
        },
        keyLooks: {
          example: 'a long string of letters and numbers',
          text: 'Cohere API keys have no fixed prefix and are long strings of letters and numbers.'
        },
        plan: {
          badge: 'Free trial or paid',
          free: 'Trial keys are free with monthly call limits. Production keys are pay as you go.',
          limit: 'Trial keys allow about 1,000 calls a month and 20 requests a minute. Production keys are pay as you go. Check the Cohere dashboard for current limits and pricing.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the Cohere card, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      perplexity: {
        name: 'Perplexity',
        purpose: 'Answers with Perplexity Sonar models and web search, and shows citations. Paid as you go.',
        field: 'perplexity',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'Go to the Perplexity API settings and sign in or create an account. Buy API credits in the API console to use the Agent API; a sign-up credit alone does not unlock it. Perplexity Pro is separate from API billing.',
          links: [{ label: 'Open Perplexity API settings', url: 'https://www.perplexity.ai/settings/api' }]
        },
        create: {
          text: 'Open the API Keys section in the Perplexity settings. Generate a key and copy it.',
          links: [{ label: 'Open Perplexity API keys', url: 'https://www.perplexity.ai/settings/api' }]
        },
        keyLooks: {
          example: 'pplx-…',
          text: 'Perplexity API keys start with pplx- followed by letters and numbers.'
        },
        plan: {
          badge: 'Paid as you go',
          free: 'API use is paid as you go. Some new accounts get a one-time signup credit, but you need purchased API credits before the Agent API works. Perplexity Pro is a separate subscription.',
          limit: 'You pay per token for the model plus a small fee for each web search (about $0.0025). The cost estimate in Nerdvark covers tokens only. Check the Perplexity pricing page for current rates.'
        },
        paste: {
          text: 'Open Settings → Keys in the chat. Paste the key into the Perplexity card, pick perplexity/sonar or perplexity/hydra-1-flash, press Test, then press Save. Your key stays in this browser only.'
        }
      },

      'openai-compatible': {
        name: 'OpenAI-compatible',
        purpose: 'Any endpoint that speaks the OpenAI Chat Completions API: local servers, gateways or another host.',
        field: 'openai-compatible',
        actionLabel: 'Open Settings → Keys',
        signup: {
          text: 'There is no single signup. Use the base URL, key and model name from your endpoint. Local servers such as LM Studio or Ollama often need no key.',
          links: []
        },
        create: {
          text: 'Find the base URL (it usually ends with /v1), an API key if the endpoint needs one, and the exact model name. For a local server, use its address, for example http://127.0.0.1:1234/v1.',
          links: []
        },
        keyLooks: {
          example: 'depends on your endpoint; local servers may accept any text or none',
          text: 'Hosted endpoints give you a key in their dashboard. Local endpoints may accept any value or no key at all.'
        },
        plan: {
          badge: 'Depends on the endpoint',
          free: 'Local servers are free to run on your own machine. Hosted endpoints bill you directly.',
          limit: 'Your endpoint sets the limits and prices. Browser CORS support depends on the endpoint too.'
        },
        paste: {
          text: 'Open Settings → Keys, open the OpenAI-compatible card, enter the base URL, key if needed, and model name, then press Save. It joins the fallback order like any other provider.'
        }
      }
    }
  };
})();
