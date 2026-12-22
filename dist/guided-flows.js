/*
 * Nerdvark guided flows.
 *
 * This file is plain content. Edit the steps, choices, links and button labels here.
 * app.js reads window.NERDVARK_GUIDED_FLOWS and shows a flow as a set of step buttons
 * in the chat. Nothing in this file makes a network request.
 *
 * Flow fields:
 *   title   Heading shown on the flow card.
 *   start   ID of the first step.
 *   steps   Map of step ID to step.
 *
 * Step fields:
 *   text      Main step text.
 *   note      Optional smaller note.
 *   links     Optional [{ label, url }]. https links open in a new tab; paths open in this tab.
 *   action    Optional { type: 'open-settings', provider, label }. Opens Settings / Keys
 *             and focuses the provider field (or the Freebuff site-key row).
 *   choices   Optional [{ label, next }]. Each button moves to the next step.
 *   next      Optional next step ID shown as a Next button.
 *   nextLabel Optional label for the Next button.
 */
(() => {
  'use strict';

  window.NERDVARK_GUIDED_FLOWS = {
    updated: 'December 2026',

    flows: {
      'gemini-key': {
        title: 'Get a free Gemini key',
        start: 'have-key',
        steps: {
          'have-key': {
            text: 'Do you already have a Gemini API key?',
            choices: [
              { label: 'No — show me where to get one', next: 'signup' },
              { label: 'Yes — paste it in Settings', next: 'paste' }
            ]
          },
          signup: {
            text: 'Open Google AI Studio and sign in with the Google account you want to keep the key under. No card is needed to start.',
            links: [{ label: 'Open Google AI Studio', url: 'https://aistudio.google.com/' }],
            next: 'create'
          },
          create: {
            text: 'Open the API keys page. Press Create API key, pick a Google Cloud project (or let it create one), then copy the key. Gemini keys start with AIza or AQ. and this site accepts both formats.',
            links: [{ label: 'Open Gemini API keys', url: 'https://aistudio.google.com/app/apikey' }],
            next: 'paste'
          },
          paste: {
            text: 'Open Settings / Keys in this chat. Paste the key into the Gemini field, press Test to check it, then press Save keys. The key stays in this browser only.',
            action: { type: 'open-settings', provider: 'gemini', label: 'Open Settings and paste it' },
            next: 'done'
          },
          done: {
            text: 'When Save keys succeeds, the chat shows Live now. You can now ask the live AI. Use Remove key in Settings / Keys to delete the key later.',
            choices: [
              { label: 'I want to ask a free question', next: 'free' }
            ]
          },
          free: {
            text: 'Free answers still work without a key. Close these steps and pick a starter question, or type a question in the box.'
          }
        }
      },

      'paste-test-key': {
        title: 'Paste and test a key in Settings',
        start: 'choose',
        steps: {
          choose: {
            text: 'Does this site already have a key ready? If the chat says Live now, you can ask the live AI without adding your own key.',
            choices: [
              { label: 'I have my own key to paste', next: 'open' },
              { label: 'I need a free key first', next: 'gemini' }
            ]
          },
          gemini: {
            text: 'Gemini is a good first free key. Open the guide to create one, then come back to Settings / Keys.',
            links: [{ label: 'Open Gemini API keys', url: 'https://aistudio.google.com/app/apikey' }],
            next: 'open'
          },
          open: {
            text: 'Open Settings / Keys in this chat. Paste your key into the matching provider field. Keys stay in this browser only.',
            action: { type: 'open-settings', provider: 'gemini', label: 'Open Settings / Keys' },
            next: 'test'
          },
          test: {
            text: 'Press Test next to the key field. The site makes one small request to the provider and shows a message. Invalid keys are not saved.',
            next: 'save'
          },
          save: {
            text: 'Press Save keys. When the key is saved, the chat shows Live now and the saved key appears in the key picker. Use Remove key to delete it later.',
            next: 'done'
          },
          done: {
            text: 'You can close the steps and ask a question. If you do not want to use a key, close Settings / Keys and keep using the free answers.'
          }
        }
      },

      'browser-folder-mode': {
        title: 'Use browser folder mode',
        start: 'open-hub',
        steps: {
          'open-hub': {
            text: 'Open the Nerdvark Hub and go to /computer. Choose “A folder in this browser”. This works in Chrome or Edge on HTTPS or localhost, with no Connector install.',
            next: 'pick'
          },
          pick: {
            text: 'Press Choose folder and pick one folder. The Hub reads up to 300 plain-text files in this browser tab only, 64 KB each. Nothing is uploaded.',
            next: 'ask'
          },
          ask: {
            text: 'Type a question about the folder and press Ask this folder. The Hub searches in the tab and shows a preview of the matching snippets with checkboxes.',
            next: 'allow'
          },
          allow: {
            text: 'Tick only the snippets you want to share, then press Allow once. Only the ticked snippets are sent to the AI for that one answer. Closing the tab clears the folder data.',
            next: 'done'
          },
          done: {
            text: 'That is browser folder mode. It works without installing anything. Use the Connector only if you want a tray helper for a folder on Windows.'
          }
        }
      },

      connector: {
        title: 'Install the Connector',
        start: 'check-system',
        steps: {
          'check-system': {
            text: 'The Connector is a small tray helper for Windows 10/11. macOS and Linux builds exist in 0.2.0, but a manual Mac install is not verified yet.',
            choices: [
              { label: 'I am on Windows 10 or 11', next: 'install' },
              { label: 'I am on Mac or Linux', next: 'mac' }
            ]
          },
          mac: {
            text: 'The Windows installer is the tested path. On Mac or Linux, use browser folder mode for one folder without installing anything, or build the desktop app from the connector folder.',
            links: [{ label: 'Read connector build notes', url: 'https://github.com/Zacharyc999/nerdvark-website/blob/main/connector/README.md' }],
            next: 'browser'
          },
          browser: {
            text: 'Browser folder mode needs Chrome or Edge on HTTPS or localhost. Choose “A folder in this browser” on Hub /computer, pick a folder and review snippets before sending.'
          },
          install: {
            text: 'Get the Windows installer (Nerdvark-Connector-Setup) from the project releases or build it with npm run dist:win in the connector folder. The installer is not code signed, so Windows may show a SmartScreen warning.',
            links: [{ label: 'Open project releases', url: 'https://github.com/Zacharyc999/nerdvark-website/releases' }],
            next: 'setup'
          },
          setup: {
            text: 'Open Nerdvark Connector from the tray. Enter the Hub address and a computer name, press Choose folder and pick exactly one folder, then paste your own key in Settings / Keys and press Save keys and models.',
            next: 'pair'
          },
          pair: {
            text: 'Press Pair this computer. The app shows a code and opens the Hub approval page in your browser. Approve it while signed in to your Hub account.',
            next: 'ask'
          },
          ask: {
            text: 'On Hub /computer, choose My connected computer and ask a question. Your computer searches the folder locally and opens an Allow once / Deny window with the exact snippets.',
            next: 'allow'
          },
          allow: {
            text: 'Press Allow once to send only the shown snippets and your key for that one answer. Press Deny or Escape to send nothing. There is no always-allow option.',
            next: 'done'
          },
          done: {
            text: 'That is the Connector flow. The app stays in the tray and keeps only your chosen folder connected.'
          }
        }
      }
    }
  };
})();
