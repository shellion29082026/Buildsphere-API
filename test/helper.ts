import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import pg from 'pg';

// Tests create and remove their own database. Point TEST_OWNER_URL at any PostgreSQL 14+ server where you may create databases.
const ownerBase = process.env.TEST_OWNER_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';
const name = `buildsphere_test_${randomBytes(4).toString('hex')}`;
const at = (u: string, db: string, user?: string, pass?: string) => {
  const x = new URL(u);
  x.pathname = `/${db}`;
  if (user) {
    x.username = user;
    x.password = pass!;
  }
  return x.toString();
};
export const ownerUrl = at(ownerBase, name);
const appUrl = at(ownerBase, name, 'buildsphere_test_api', 'test-only');
export const password = 'sample-pass-2026';
process.env.DATABASE_URL = appUrl;
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1';
process.env.ALLOWED_ORIGINS = 'http://localhost:5171';
let server: Server;
export let base = '';
export const owner = new pg.Client({ connectionString: ownerUrl });
export async function start() {
  const c = new pg.Client({ connectionString: ownerBase });
  await c.connect();
  await c.query(`create database ${name}`);
  await c.end();
  const { migrate } = await import('../src/db/migrate.js');
  const { seed } = await import('../src/db/seed.js');
  await migrate(ownerUrl, appUrl, () => {});
  await seed(ownerUrl, password, () => {});
  await owner.connect();
  const { app } = await import('../src/app.js');
  await new Promise<void>((r) => {
    server = app.listen(0, () => r());
  });
  base = `http://localhost:${(server.address() as any).port}/api/v1`;
}
export async function stop() {
  server?.close();
  server?.closeAllConnections();
  await owner.end();
  const { closePool } = await import('../src/db.js');
  await closePool();
  const c = new pg.Client({ connectionString: ownerBase });
  await c.connect();
  await c.query(`drop database ${name} with (force)`);
  await c.end();
}
export type Reply = { status: number; body: any; headers: Headers };
export async function call(
  token: string | undefined,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Reply> {
  const raw = body instanceof Uint8Array;
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && !raw && { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : raw ? (body as any) : JSON.stringify(body),
  });
  const t = await r.text();
  let b: any = t;
  try {
    b = JSON.parse(t);
  } catch {
    /* not JSON */
  }
  return { status: r.status, body: b, headers: r.headers };
}
const tokens: Record<string, string> = {};
export async function as(who: string) {
  if (!tokens[who]) {
    const r = await call(undefined, 'POST', '/auth/login', { identifier: `${who}@example.com`, password });
    if (r.status !== 200) throw new Error(`${who}: ${JSON.stringify(r.body)}`);
    tokens[who] = r.body.accessToken;
  }
  const t = tokens[who];
  return {
    get: (p: string) => call(t, 'GET', p),
    post: (p: string, b: unknown = {}, h = {}) => call(t, 'POST', p, b, h),
    patch: (p: string, b: unknown) => call(t, 'PATCH', p, b),
    put: (p: string, b: unknown) => call(t, 'PUT', p, b),
    del: (p: string) => call(t, 'DELETE', p),
    token: t,
  };
}
export const find = async (who: string, path: string, query: string) => {
  const r = await (await as(who)).get(`${path}?${query}`);
  if (!r.body.data?.[0]) throw new Error(`Nothing at ${path}?${query}: ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body.data[0];
};
