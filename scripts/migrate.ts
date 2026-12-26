import { migrate } from '../src/db/migrate.js';

/** npm run db:migrate. It always says what it did, or what is missing. */
const need = (k: string) => {
  const v = process.env[k];
  if (!v) {
    console.error(`${k} is not set. Add it to the .env file in this folder. See .env.example.`);
    process.exit(1);
  }
  return v;
};
console.log('Setting up the database...');
await migrate(need('MIGRATION_DATABASE_URL'), need('DATABASE_URL')).catch((e) => {
  console.error(`Not finished: ${e.message || e.code}`);
  process.exit(1);
});
