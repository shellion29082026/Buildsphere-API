import { randomBytes } from 'node:crypto';
import { seed } from '../src/db/seed.js';

/** npm run db:seed. Adds the sample companies. For development and testing only. */
if (process.env.NODE_ENV === 'production') {
  console.error('Sample data is not loaded in production');
  process.exit(1);
}
const url = process.env.MIGRATION_DATABASE_URL;
if (!url) {
  console.error('MIGRATION_DATABASE_URL is not set. Add it to the .env file in this folder. See .env.example.');
  process.exit(1);
}
const password = process.env.SEED_PASSWORD || randomBytes(9).toString('base64url');
console.log('Adding the sample data...');
await seed(url, password)
  .then((l) => console.log(`Sample accounts: ${l.join(', ')}\nPassword for all of them: ${password}`))
  .catch((e) => {
    console.error(`Not finished: ${e.message || e.code}`);
    process.exit(1);
  });
