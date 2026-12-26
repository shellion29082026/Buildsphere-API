import { app } from './app.js';
import { config } from './config.js';
import { closePool } from './db.js';

void config.databaseUrl;
void config.jwtSecret; // stop at once if these are missing
const server = app.listen(config.port, () => console.log(`BuildSphere API on http://localhost:${config.port}`));
for (const s of ['SIGINT', 'SIGTERM'] as const)
  process.on(s, () => {
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  });
