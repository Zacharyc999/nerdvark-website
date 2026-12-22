import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig(process.env);
const app = buildApp({ config, logger: { level: 'warn' } });

const shutdown = async () => {
  try {
    await app.close();
  } finally {
    process.exit(0);
  }
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

try {
  await app.listen({ port: config.port, host: config.host });
  console.log(`Nerdvark Hub listening on ${config.origin} (bind ${config.host}:${config.port}, WebAuthn RP ID ${config.rpId})`);
  console.log('AI keys come from each visitor or the server environment. The Hub never stores them.');
} catch (error) {
  console.error('Hub failed to start:', error instanceof Error ? error.message : String(error));
  process.exit(1);
}
