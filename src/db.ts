import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { config } from './config.js';
import type { Scope } from './registry/types.js';

pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(20, Number); // bigint
pg.types.setTypeParser(1082, (v) => v); // date stays "YYYY-MM-DD"

let pool: pg.Pool | undefined;
export const getPool = () => {
  if (pool) return pool;
  pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: Number(process.env.DB_POOL ?? 10),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
  });
  // PostgreSQL may close idle connections, for example when it restarts. The pool opens new ones, so the API must keep running.
  pool.on('error', (e) => console.error(JSON.stringify({ level: 'error', message: `Database connection lost: ${e.message}` })));
  return pool;
};
export const closePool = async () => {
  const p = pool;
  pool = undefined;
  await p?.end();
};

export type Db = pg.PoolClient;
export type Actor = {
  scope: Scope | 'system';
  userId?: string;
  name: string;
  membershipId?: string;
  tenantId?: string;
  partnerId?: string;
  clientId?: string;
  roleId?: string;
  roleName?: string;
  approveLimit: number;
  projectIds?: string[] | null;
  permissions: Map<string, Set<string>>;
  modules?: Map<string, string>;
  /** Set only by asCompany, after the portal user's own access was checked. */
  trusted?: boolean;
  requestId?: string;
};
export const system: Actor = { scope: 'system', name: 'System', approveLimit: 0, permissions: new Map() };

/** Tells PostgreSQL who is asking. Row-level security reads these values, which end with the transaction. */
export async function setActor(db: Db, a: Actor) {
  await db.query(
    `select set_config('app.scope', $1, true), set_config('app.user_id', $2, true), set_config('app.tenant_id', $3, true), set_config('app.partner_id', $4, true), set_config('app.client_id', $5, true), set_config('app.project_ids', $6, true)`,
    [
      a.scope,
      a.userId ?? '',
      a.tenantId ?? '',
      a.partnerId ?? '',
      a.clientId ?? '',
      a.projectIds?.length ? a.projectIds.join(',') : a.projectIds ? '00000000-0000-0000-0000-000000000000' : '',
    ],
  );
}
const nesting = new AsyncLocalStorage<true>();
export async function transaction<T>(a: Actor, work: (db: Db) => Promise<T>): Promise<T> {
  if (nesting.getStore()) throw new Error('Transactions must not be nested');
  const db = await getPool().connect();
  try {
    await db.query('begin');
    // Set for each transaction, not for the connection: pooled database addresses (Neon, Supabase, PgBouncer) refuse it there.
    await db.query('set local statement_timeout = 20000');
    await setActor(db, a);
    const out = await nesting.run(true, () => work(db));
    await db.query('commit');
    return out;
  } catch (e) {
    await db.query('rollback').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}
/**
 * Runs one step as the company itself. Use it only after checking what the portal user may do,
 * for example when a contractor's bill needs the builder's tax settings.
 */
export async function asCompany<T>(db: Db, a: Actor, tenantId: string, work: (company: Actor) => Promise<T>): Promise<T> {
  const company: Actor = {
    ...a,
    scope: 'staff',
    tenantId,
    partnerId: undefined,
    clientId: undefined,
    projectIds: null,
    trusted: true,
    modules: undefined,
  };
  await setActor(db, company);
  const out = await work(company);
  await setActor(db, a);
  return out;
}
export const one = async <T = any>(db: Db, sql: string, values: unknown[] = []): Promise<T | undefined> =>
  (await db.query(sql, values)).rows[0];
export const all = async <T = any>(db: Db, sql: string, values: unknown[] = []): Promise<T[]> => (await db.query(sql, values)).rows;
