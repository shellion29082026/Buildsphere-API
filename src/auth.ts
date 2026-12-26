import { createHash, randomBytes, randomInt, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { SignJWT, jwtVerify } from 'jose';
import { config } from './config.js';
import { all, one, system, transaction, type Actor, type Db, setActor } from './db.js';
import { ApiError, bad, conflict, signIn } from './errors.js';
import type { Scope } from './registry/types.js';

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, l: number, o: object) => Promise<Buffer>;
const cost = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `s1$${salt.toString('base64url')}$${(await scrypt(p.normalize('NFKC'), salt, 32, cost)).toString('base64url')}`;
}
async function passwordOk(p: string, stored: string | null) {
  const [, s, h] = (stored ?? 's1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA').split('$');
  const got = await scrypt(p.normalize('NFKC'), Buffer.from(s, 'base64url'), 32, cost);
  const want = Buffer.from(h, 'base64url');
  return want.length === got.length && timingSafeEqual(want, got) && !!stored;
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const codeHash = (id: string, c: string) => sha(`${config.jwtSecret}:${id}:${c}`);
export function checkPassword(p: string) {
  if (p.length < 10) throw bad('Use at least 10 characters', { password: 'Use at least 10 characters' });
  if (p.length > 200) throw bad('Use at most 200 characters', { password: 'Too long' });
  if (/^(.)\1+$/.test(p) || ['1234567890', 'password123', 'qwertyuiop', 'password1234'].includes(p.toLowerCase()))
    throw bad('Choose a password that is harder to guess', { password: 'Too easy to guess' });
}
const secret = () => new TextEncoder().encode(config.jwtSecret);
const jwt = (claims: Record<string, string>, use: string, minutes: number) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setIssuer('buildsphere')
    .setAudience(use)
    .setExpirationTime(`${minutes}m`)
    .sign(secret());
async function open(token: string, use: string) {
  try {
    return (await jwtVerify(token, secret(), { issuer: 'buildsphere', audience: use, algorithms: ['HS256'] })).payload as Record<
      string,
      string
    >;
  } catch {
    throw signIn('Your session has ended. Sign in again.');
  }
}

/** Counts tries in PostgreSQL, so the limit also holds when the API runs as many short-lived functions. */
export async function limit(key: string, max: number, seconds: number) {
  const hits = await transaction(system, async (db) => {
    const r = await one(
      db,
      `insert into rate_limits (key, window_start) values ($1, to_timestamp(floor(extract(epoch from now()) / $2) * $2)) on conflict (key, window_start) do update set hits = rate_limits.hits + 1 returning hits`,
      [sha(key), seconds],
    );
    if (Math.random() < 0.01) await db.query(`delete from rate_limits where window_start < now() - interval '1 day'`);
    return r!.hits as number;
  });
  if (hits > max) throw new ApiError(429, 'too_many_tries', 'Too many tries. Wait a few minutes and try again.');
}
export const normal = (id: string) => {
  const s = id.trim();
  if (s.includes('@')) return s.toLowerCase();
  const d = s.replace(/[^\d+]/g, '');
  return d.startsWith('+') ? d : d.length === 10 ? `+91${d}` : `+${d}`;
};
const find = (db: Db, id: string) => one(db, 'select * from users where lower(email) = $1 or phone = $1', [normal(id)]);
type Membership = {
  id: string;
  scope: Scope;
  tenant_id: string | null;
  tenant: string | null;
  tenant_status: string | null;
  partner_id: string | null;
  partner: string | null;
  client_id: string | null;
  role_id: string | null;
  role: string | null;
  approve_limit: number | null;
  project_ids: string[] | null;
  addons: string[] | null;
  plan_id: string | null;
};
const memberships = (db: Db, userId: string) =>
  all<Membership>(
    db,
    `select m.id, m.scope, m.tenant_id, t.name as tenant, t.status as tenant_status, t.addons, t.plan_id, m.partner_id, p.name as partner, m.client_id, m.role_id, r.name as role, r.approve_limit, m.project_ids from memberships m left join tenants t on t.id = m.tenant_id left join partners p on p.id = m.partner_id left join roles r on r.id = m.role_id where m.user_id = $1 and m.status = 'Active' and (r.id is null or r.status = 'Active') order by m.created_at`,
    [userId],
  );
export const describe = (m: Membership) => ({
  id: m.id,
  portal: m.scope === 'staff' ? 'erp' : m.scope === 'platform' ? 'admin' : m.scope,
  company: m.tenant ?? m.partner ?? 'BuildSphere',
  role: m.role,
});

async function issue(db: Db, user: any, membershipId?: string, family: string = randomUUID()) {
  const list = await memberships(db, user.id);
  if (!list.length) throw new ApiError(403, 'no_access', 'Your account has no active company');
  const m = list.find((x) => x.id === membershipId) ?? list[0];
  const refresh = randomBytes(32).toString('base64url');
  const s = await one(
    db,
    `insert into sessions (family, user_id, membership_id, token_hash, expires_at) values ($1, $2, $3, $4, now() + make_interval(days => $5)) returning id`,
    [family, user.id, m.id, sha(refresh), config.refreshDays],
  );
  await db.query('update users set last_active = now(), failed_tries = 0, locked_until = null where id = $1', [user.id]);
  return {
    accessToken: await jwt({ sub: user.id, mid: m.id, sid: s!.id, fam: family }, 'access', config.accessMinutes),
    refreshToken: refresh,
    expiresIn: config.accessMinutes * 60,
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone },
    current: describe(m),
    memberships: list.map(describe),
  };
}
async function sendCode(db: Db, user: any, purpose: 'login' | 'reset' | 'invite', minutes: number) {
  await db.query('update login_codes set used_at = now() where user_id = $1 and purpose = $2 and used_at is null', [user.id, purpose]);
  const code = purpose === 'login' ? String(randomInt(0, 1_000_000)).padStart(6, '0') : randomBytes(32).toString('base64url');
  const id = randomUUID();
  await db.query(
    `insert into login_codes (id, user_id, purpose, code_hash, expires_at) values ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
    [id, user.id, purpose, codeHash(purpose === 'login' ? user.id : 'link', code), minutes],
  );
  const to = purpose === 'login' && user.phone ? user.phone : (user.email ?? user.phone);
  await db.query('insert into outbox (channel, recipient, subject, body) values ($1,$2,$3,$4)', [
    to.includes('@') ? 'email' : 'sms',
    to,
    { login: 'Your BuildSphere code', reset: 'Reset your BuildSphere password', invite: 'You are invited to BuildSphere' }[purpose],
    purpose === 'login' ? `Your code is ${code}. It works for ${minutes} minutes.` : `Use this code to continue: ${code}`,
  ]);
  if (config.showCodes) console.log(`[development] ${purpose} code for ${to}: ${code}`);
  return code;
}
export { sendCode };
export async function login(identifier: string, password: string, ip: string) {
  await limit(`login:${ip}`, 30, 300);
  await limit(`login:${normal(identifier)}`, 10, 300);
  const user = await transaction(system, (db) => find(db, identifier));
  const ok = await passwordOk(password, user?.password_hash ?? null);
  const wrong = signIn('The email, mobile number or password is wrong');
  if (user?.locked_until && user.locked_until > new Date())
    throw new ApiError(429, 'locked', 'This account is locked for a few minutes after several wrong tries');
  if (!user || !ok) {
    if (user)
      await transaction(system, (db) =>
        db.query(
          `update users set failed_tries = failed_tries + 1, locked_until = case when failed_tries + 1 >= 5 then now() + interval '10 minutes' end where id = $1`,
          [user.id],
        ),
      );
    throw wrong;
  }
  if (user.status !== 'Active') throw wrong;
  return transaction(system, async (db) => {
    if (user.mfa) {
      await sendCode(db, user, 'login', 10);
      return { codeRequired: true as const, codeToken: await jwt({ sub: user.id }, 'code', 10) };
    }
    return issue(db, user);
  });
}
export async function requestCode(identifier: string, ip: string) {
  await limit(`code:${ip}`, 10, 600);
  await limit(`code:${normal(identifier)}`, 3, 600);
  await transaction(system, async (db) => {
    const u = await find(db, identifier);
    if (u && u.status !== 'Inactive') await sendCode(db, u, 'login', 10);
  });
}
export async function verifyCode(input: { identifier?: string; codeToken?: string; code: string }, ip: string) {
  await limit(`verify:${ip}`, 30, 600);
  const sub = input.codeToken ? (await open(input.codeToken, 'code')).sub : undefined;
  const wrong = signIn('The code is wrong or has expired');
  const r = await transaction(system, async (db) => {
    const u = sub ? await one(db, 'select * from users where id = $1', [sub]) : await find(db, input.identifier ?? '');
    if (!u || u.status === 'Inactive') return;
    const c = await one(
      db,
      `select * from login_codes where user_id = $1 and purpose = 'login' and used_at is null and expires_at > now() order by created_at desc limit 1 for update`,
      [u.id],
    );
    if (!c || c.tries >= 5) return;
    if (c.code_hash !== codeHash(u.id, input.code)) {
      await db.query('update login_codes set tries = tries + 1 where id = $1', [c.id]);
      return;
    }
    // An account with a second step needs its password first. A code alone is not enough.
    if (u.mfa && !sub) return;
    await db.query('update login_codes set used_at = now() where id = $1', [c.id]);
    if (u.status === 'Invited') await db.query(`update users set status = 'Active' where id = $1`, [u.id]);
    return issue(db, u);
  });
  if (!r) throw wrong;
  return r;
}
export async function refresh(token: string) {
  const r = await transaction(system, async (db) => {
    const s = await one(
      db,
      'select s.*, u.status as user_status from sessions s join users u on u.id = s.user_id where token_hash = $1 for update of s',
      [sha(token)],
    );
    if (!s) return;
    if (s.used_at || s.revoked_at) {
      // A page that reloads while it renews its session sends the old token once more. That is allowed for a few seconds.
      if (!s.revoked_at && Date.now() - +s.used_at < 15_000 && s.expires_at > new Date() && s.user_status === 'Active')
        return issue(db, await one(db, 'select * from users where id = $1', [s.user_id]), s.membership_id, s.family);
      await db.query('update sessions set revoked_at = now() where family = $1 and revoked_at is null', [s.family]);
      return;
    }
    if (s.expires_at < new Date() || s.user_status !== 'Active') return;
    await db.query('update sessions set used_at = now() where id = $1', [s.id]);
    return issue(db, await one(db, 'select * from users where id = $1', [s.user_id]), s.membership_id, s.family);
  });
  if (!r) throw signIn('Your session has ended. Sign in again.');
  return r;
}
export const logout = (family: string) =>
  transaction(system, (db) => db.query('update sessions set revoked_at = now() where family = $1 and revoked_at is null', [family]));
export async function switchTo(userId: string, membershipId: string, family: string) {
  return transaction(system, async (db) => {
    const u = await one(db, 'select * from users where id = $1', [userId]);
    if (!(await memberships(db, userId)).some((m) => m.id === membershipId))
      throw new ApiError(403, 'forbidden', 'You do not belong to this company');
    await db.query('update sessions set used_at = now() where family = $1 and used_at is null', [family]);
    return issue(db, u, membershipId, family);
  });
}
export async function forgot(identifier: string, ip: string) {
  await limit(`forgot:${ip}`, 10, 3600);
  await limit(`forgot:${normal(identifier)}`, 3, 3600);
  await transaction(system, async (db) => {
    const u = await find(db, identifier);
    if (u && u.status === 'Active') await sendCode(db, u, 'reset', 30);
  });
}
export async function redeem(purpose: 'reset' | 'invite', code: string, password: string, name?: string) {
  checkPassword(password);
  const hash = await hashPassword(password);
  return transaction(system, async (db) => {
    const c = await one(
      db,
      'select * from login_codes where code_hash = $1 and purpose = $2 and used_at is null and expires_at > now() for update',
      [codeHash('link', code), purpose],
    );
    if (!c) throw signIn('This link is wrong or has expired');
    await db.query('update login_codes set used_at = now() where id = $1', [c.id]);
    const u = await one(
      db,
      `update users set password_hash = $2, name = coalesce($3, name), status = 'Active', failed_tries = 0, locked_until = null where id = $1 returning *`,
      [c.user_id, hash, name?.trim() || null],
    );
    await db.query('update sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [c.user_id]);
    // A second step still applies after a password reset.
    if (u.mfa) {
      await sendCode(db, u, 'login', 10);
      return { codeRequired: true as const, codeToken: await jwt({ sub: u.id }, 'code', 10) };
    }
    return issue(db, u);
  });
}
export async function register(
  i: { kind: 'contractor' | 'supplier'; company: string; name: string; phone: string; email?: string; city: string; password: string },
  ip: string,
) {
  await limit(`register:${ip}`, 5, 3600);
  checkPassword(i.password);
  const hash = await hashPassword(i.password);
  await transaction(system, async (db) => {
    if ((await find(db, i.phone)) || (i.email && (await find(db, i.email))))
      throw conflict('An account with this mobile number or email already exists. Sign in instead.', 'duplicate');
    const p = await one(db, 'insert into partners (kind, name, profile) values ($1,$2,$3) returning id', [
      i.kind,
      i.company,
      JSON.stringify({ city: i.city, contact: i.name, phone: normal(i.phone) }),
    ]);
    const u = await one(db, `insert into users (name, email, phone, password_hash, status) values ($1,$2,$3,$4,'Invited') returning *`, [
      i.name,
      i.email?.toLowerCase() ?? null,
      normal(i.phone),
      hash,
    ]);
    await db.query('insert into memberships (user_id, scope, partner_id) values ($1,$2,$3)', [u.id, i.kind, p!.id]);
    if (i.kind === 'supplier') {
      await setActor(db, { ...system, scope: 'platform' });
      await db.query(
        `insert into verifications (partner_id, category, city, sent, gst, pan, bank, address, licence, status) values ($1,'Not chosen',$2,current_date,'Missing','Missing','Missing','Missing','Missing','Documents needed')`,
        [p!.id, i.city],
      );
      await setActor(db, system);
    }
    await sendCode(db, u, 'login', 10);
  });
}
/** Finds the person behind a request. Role, company and plan are read fresh each time, so removals act at once. */
export async function authenticate(
  header: string | undefined,
  requestId: string,
): Promise<{ actor: Actor; family: string; suspended: boolean }> {
  const token = /^Bearer (.+)$/.exec(header ?? '')?.[1];
  if (!token) throw signIn();
  const c = await open(token, 'access');
  return transaction(system, async (db) => {
    const s = await one(
      db,
      'select u.name, u.status, exists (select 1 from sessions where family = $2 and revoked_at is not null) as revoked from users u where u.id = $1',
      [c.sub, c.fam],
    );
    if (!s || s.status !== 'Active' || s.revoked) throw signIn('Your session has ended. Sign in again.');
    const m = (await memberships(db, c.sub)).find((x) => x.id === c.mid);
    if (!m) throw signIn('You no longer have access to this company');
    const permissions = new Map<string, Set<string>>();
    let modules: Map<string, string> | undefined;
    if (m.role_id)
      for (const p of await all(db, 'select module, actions from role_permissions where role_id = $1', [m.role_id]))
        permissions.set(p.module, new Set(p.actions));
    if (m.plan_id) {
      modules = new Map();
      for (const p of await all(db, 'select module, access from plan_modules where plan_id = $1', [m.plan_id]))
        if (p.access === 'included' || m.addons?.includes(p.module)) modules.set(p.module, p.access);
    }
    return {
      family: c.fam,
      suspended: m.tenant_status === 'Suspended',
      actor: {
        scope: m.scope,
        userId: c.sub,
        name: s.name,
        membershipId: m.id,
        tenantId: m.tenant_id ?? undefined,
        partnerId: m.partner_id ?? undefined,
        clientId: m.client_id ?? undefined,
        roleId: m.role_id ?? undefined,
        roleName: m.role ?? undefined,
        approveLimit: m.approve_limit ?? 0,
        projectIds: m.project_ids,
        permissions,
        modules,
        requestId,
      },
    };
  });
}
