import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const folder = new URL('../../migrations/', import.meta.url);
export async function migrate(ownerUrl: string, appUrl: string, log: (s: string) => void = console.log) {
  const db = new pg.Client({ connectionString: ownerUrl });
  await db.connect();
  try {
    await db.query('select pg_advisory_lock(727001)');
    await db.query(
      'create table if not exists schema_migrations (name text primary key, checksum text not null, applied_at timestamptz not null default now())',
    );
    const done = new Map((await db.query('select name, checksum from schema_migrations')).rows.map((r) => [r.name, r.checksum]));
    for (const name of (await readdir(folder)).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = await readFile(new URL(name, folder), 'utf8');
      const sum = createHash('sha256').update(sql).digest('hex');
      if (done.has(name)) {
        if (done.get(name) !== sum) throw new Error(`${name} was changed after it was applied. Add a new migration instead.`);
        continue;
      }
      await db.query('begin');
      try {
        await db.query(sql);
        await db.query('insert into schema_migrations (name, checksum) values ($1, $2)', [name, sum]);
        await db.query('commit');
        log(`Applied ${name}`);
      } catch (e) {
        await db.query('rollback');
        throw e;
      }
    }
    // The API's own login: it can use the tables but does not own them, so row-level security always applies.
    const u = new URL(appUrl);
    const user = decodeURIComponent(u.username),
      password = decodeURIComponent(u.password);
    const owner = (await db.query('select current_user as u')).rows[0].u;
    if (user === owner) throw new Error('DATABASE_URL must use a different login from MIGRATION_DATABASE_URL');
    const role = (await db.query('select rolsuper, rolbypassrls from pg_roles where rolname = $1', [user])).rows[0];
    if (!role) await db.query(`create role ${pg.escapeIdentifier(user)} login password ${pg.escapeLiteral(password)}`);
    else if (role.rolsuper || role.rolbypassrls)
      throw new Error('The login in DATABASE_URL can bypass row-level security. Use an ordinary login.');
    await db.query(`grant buildsphere_app to ${pg.escapeIdentifier(user)}`);
    log('Database is ready');
  } finally {
    await db.end();
  }
}
const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Set ${k}. See .env.example.`);
  return v;
};
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await migrate(need('MIGRATION_DATABASE_URL'), need('DATABASE_URL')).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
