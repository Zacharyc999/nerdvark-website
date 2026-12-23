/*
 * Nerdvark guided flows: plain content, rendered as steps on answer pages.
 *
 * Flow fields:
 *   title   Heading shown on the flow section.
 *   start   ID of the first step.
 *   steps   Map of step ID to step.
 *
 * Step fields:
 *   text      Main step text.
 *   note      Optional smaller note.
 *   links     Optional [{ label, url }] with https links.
 *   choices   Optional [{ label, next }]. Each choice moves to the next step.
 *   next      Optional next step ID.
 *   nextLabel Optional label for the next step.
 */
(() => {
  'use strict';

  window.NERDVARK_GUIDED_FLOWS = {
    updated: '2026-12-23',

    flows: {
      'gemini-key': {
        title: 'Get a free Gemini key',
        start: 'have-key',
        steps: {
          'have-key': {
            text: 'Do you already have a Gemini API key?',
            choices: [
              { label: 'No — show me where to get one', next: 'signup' },
              { label: 'Yes — paste it in Settings → Keys', next: 'paste' }
            ]
          },
          signup: {
            text: 'Open Google AI Studio and sign in with the Google account you want to keep the key under. No card is needed to start.',
            links: [{ label: 'Open Google AI Studio', url: 'https://aistudio.google.com/' }],
            next: 'create'
          },
          create: {
            text: 'Open the API keys page. Press Create API key, pick a Google Cloud project (or let it create one), then copy the key. Gemini keys start with AIza or AQ. and Nerdvark accepts both formats.',
            links: [{ label: 'Open Gemini API keys', url: 'https://aistudio.google.com/app/apikey' }],
            next: 'paste'
          },
          paste: {
            text: 'Open Settings → Keys in the chat (gear icon, or press Alt+S). Paste the key into the Gemini card, press Test to check it, then press Save. The key stays in this browser only.',
            next: 'done'
          },
          done: {
            text: 'When Save succeeds, Gemini joins your provider chain. Pick it as your default in Settings → Chat, or just ask a question. Use Remove in Settings → Keys to delete the key later.'
          }
        }
      },

      'paste-test-key': {
        title: 'Paste and test a key',
        start: 'choose',
        steps: {
          choose: {
            text: 'Do you already have an AI provider key?',
            choices: [
              { label: 'Yes — I have a key to paste', next: 'open' },
              { label: 'No — help me get a free key first', next: 'gemini' }
            ]
          },
          gemini: {
            text: 'Gemini is a good first free key. Open the guide to create one, then come back to Settings → Keys.',
            links: [{ label: 'Open Gemini API keys', url: 'https://aistudio.google.com/app/apikey' }],
            next: 'open'
          },
          open: {
            text: 'Open Settings → Keys in the chat. Find your provider’s card and paste the key into its field. Keys stay in this browser’s local storage only.',
            next: 'test'
          },
          test: {
            text: 'Press Test next to the key field. Nerdvark sends one tiny request straight from your browser to the provider and shows a plain message. You can also press Save without testing.',
            next: 'save'
          },
          save: {
            text: 'Press Save. The provider joins your fallback order and the chain line near the input shows it. Use Remove to delete the key later.',
            next: 'done'
          },
          done: {
            text: 'You can close Settings and ask a question. With no key at all, the library and free web lookups still work.'
          }
        }
      },

      'free-lookups': {
        title: 'Try a free lookup without a key',
        start: 'ask',
        steps: {
          ask: {
            text: 'Open the chat with the round lime button and type a question. Try “what is 15% of 80”, “10 km to miles”, “weather in Paris”, “20 USD to EUR” or “who is Ada Lovelace”.',
            next: 'router'
          },
          router: {
            text: 'The lookup layer first works out simple math, percentages, unit conversions and date questions on your device, with no network call. Other questions go to the lookup router, which picks one source: Open-Meteo for weather, Frankfurter for currency, Open Library for books, npm or GitHub for code basics, Wikidata for facts and numbers, Wikipedia for general facts, and DuckDuckGo Instant Answer as a fallback.',
            next: 'source'
          },
          source: {
            text: 'Read the receipt under the reply. Web lookups show the source name, a link and the date it was fetched; instant answers say “worked out on this device”. Repeats of web lookups are cached in your browser for a while, but instant answers are never cached.',
            next: 'none'
          },
          none: {
            text: 'If no free source fits, Nerdvark says so and offers the key step. Nothing is invented. Add your own AI key in Settings → Keys when you want a model to answer.'
          }
        }
      },

      'fallback-order': {
        title: 'Set up keys and fallback order',
        start: 'first-key',
        steps: {
          'first-key': {
            text: 'Open Settings → Keys in the chat. Paste a key for your first provider, press Test, then press Save. That provider is now your default.',
            next: 'backups'
          },
          backups: {
            text: 'Add a key for at least one backup provider, for example Groq or OpenRouter if your default is Gemini. Only providers with a saved key are tried.',
            next: 'reorder'
          },
          reorder: {
            text: 'Drag the provider cards into the order you want, or use the ↑ and ↓ buttons on each card. That order is your fallback order.',
            next: 'default'
          },
          default: {
            text: 'Open Settings → Chat and pick your default provider and model. The chain near the input shows the result, for example “Tries: Gemini then Groq”.',
            next: 'done'
          },
          done: {
            text: 'Ask a question. If the default provider fails or has no key, Nerdvark tries the next provider in your order. If all fail, it lists each failure in plain words, explains any browser CORS block, and suggests a next step.'
          }
        }
      }
    }
  };
})();
