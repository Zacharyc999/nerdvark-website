import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig(process.env);
const app = buildApp({ config, logger: { level: 'warn' } });

const shutdown = async (signal) => {
  try {
    await app.close();
  } finally {
    process.exit(0);
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

try {
  await app.listen({ port: config.port, host: config.host });
  console.log(`Nerdvark Hub listening on ${config.origin} (bind ${config.host}:${config.port}, WebAuthn RP ID ${config.rpId})`);
  if (!config.geminiApiKey && !config.groqApiKey) {
    console.log('Local research: no GEMINI_API_KEY or GROQ_API_KEY set. Accounts and pairing work; computer questions will wait until a key is added.');
  }
} catch (error) {
  console.error('Hub failed to start:', error instanceof Error ? error.message : String(error));
  process.exit(1);
}
