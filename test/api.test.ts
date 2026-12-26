import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { kebab } from '../src/engine.js';
import { resources } from '../src/registry/resources.js';
import { as, call, find, owner, password, start, stop, type Reply } from './helper.js';

before(start);
after(stop);
const is = (r: Reply, status: number, code?: string) => {
  assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 400));
  if (code) assert.equal(r.body.error.code, code);
  return r.body;
};
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const later = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const books = async () => is(await (await as('finance')).get('/reports/trial-balance'), 200);
const account = async (code: string) => {
  const x = (await books()).rows.find((r: any) => r.code === code);
  return x.debit - x.credit;
};

test('the registry matches the database, and every table has row-level security', async () => {
  const cols = (
    await owner.query(`select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public'`)
  ).rows.map((r) => r.c);
  for (const [k, r] of Object.entries(resources))
    for (const f of r.fields) if (f.column) assert.ok(cols.includes(`${r.table}.${f.column}`), `${k}.${f.key}`);
  assert.deepEqual(
    (
      await owner.query(
        `select tablename from pg_tables where schemaname = 'public' and not rowsecurity and tablename <> 'schema_migrations'`,
      )
    ).rows,
    [],
  );
  const role = (await owner.query(`select rolsuper, rolbypassrls from pg_roles where rolname = 'buildsphere_test_api'`)).rows[0];
  assert.deepEqual(role, { rolsuper: false, rolbypassrls: false });
});
test('every record type answers for every kind of user, without a server error', async () => {
  let n = 0;
  for (const who of ['nikhil', 'meera', 'kulkarni', 'shetty', 'store', 'finance', 'safety', 'mahesh', 'bhat', 'anil', 'bose', 'thomas']) {
    const u = await as(who);
    for (const k of Object.keys(resources)) {
      const r = await u.get(`/${kebab(k)}?q=a&limit=5`);
      assert.ok([200, 403].includes(r.status), `${who} ${k}: ${JSON.stringify(r.body)}`);
      if (r.status === 200)
        for (const row of r.body.data.slice(0, 1)) {
          is(await u.get(`/${kebab(k)}/${row.id}`), 200);
          is(await u.get(`/${kebab(k)}/${row.id}/history`), 200);
        }
      n++;
    }
  }
  assert.equal(n, 12 * 126);
});
test('one company can never reach another', async () => {
  const other = await as('thomas'),
    mine = await as('nikhil');
  let tried = 0;
  for (const [k, r] of Object.entries(resources)) {
    if (r.owner !== 'tenant') continue;
    const p = `/${kebab(k)}`;
    const rows = (await mine.get(`${p}?limit=3`)).body.data;
    const theirs = (await other.get(`${p}?limit=500`)).body.data ?? [];
    for (const row of rows) {
      assert.ok(!theirs.some((t: any) => t.id === row.id), k);
      if ((await other.get(p)).status === 403) {
        assert.equal((await other.get(`${p}/${row.id}`)).status, 403, k);
        continue;
      }
      assert.equal((await other.get(`${p}/${row.id}`)).status, 404, k);
      assert.ok([404, 409].includes((await other.patch(`${p}/${row.id}`, {})).status), k);
      assert.equal((await other.del(`${p}/${row.id}`)).status, 404, k);
      if (r.status) assert.equal((await other.post(`${p}/${row.id}/steps`, { to: 'Approved' })).status, 404, k);
      tried++;
    }
  }
  assert.ok(tried > 200);
  const project = (await mine.get('/projects?limit=1')).body.data[0];
  is(
    await other.post('/tasks', {
      title: 'x',
      projectId: project.id,
      trade: 'a',
      floor: '1',
      who: 'b',
      start: today,
      due: today,
      done: 0,
      priority: 'High',
    }),
    422,
  );
  is(await other.get(`/reports/cost-variance?projectId=${project.id}`), 404);
  // Even a query that forgets the company finds nothing, because PostgreSQL itself refuses.
  const pg = (await import('pg')).default;
  const raw = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await raw.connect();
  for (const t of ['projects', 'vouchers', 'users', 'journal_lines', 'files', 'sessions', 'tenants', 'audit_log'])
    assert.equal((await raw.query(`select count(*)::int as n from ${t}`)).rows[0].n, 0, t);
  await assert.rejects(raw.query('update journal_lines set debit = 1'), /permission denied/);
  await assert.rejects(raw.query('delete from audit_log'), /permission denied/);
  await assert.rejects(raw.query('update stock_balances set on_hand = 5'), /permission denied/);
  await raw.end();
});
test('people limited to some projects see only those', async () => {
  const m = (await (await as('meera')).get('/projects')).body.data.map((p: any) => p.name).sort();
  assert.deepEqual(m, ['Kothrud clinic block', 'Riverside Heights, Tower B']);
  const t = (await (await as('meera')).get('/tasks?limit=500')).body.data;
  assert.ok(t.length && t.every((x: any) => m.includes(x.project)));
  assert.ok((await (await as('meera')).get('/work-orders')).body.data.every((x: any) => x.project.startsWith('Riverside')));
  is(await (await as('kulkarni')).get('/costs'), 403);
  is(await (await as('store')).get('/vouchers'), 403);
});

test('sign-in: wrong password, lock, refresh, reuse, second step and sign-out', async () => {
  is(await call(undefined, 'GET', '/me'), 401);
  is(await call('nonsense', 'GET', '/me'), 401);
  is(await call(undefined, 'POST', '/auth/login', { identifier: 'nobody@example.com', password: 'x' }), 401);
  for (let i = 0; i < 5; i++)
    is(await call(undefined, 'POST', '/auth/login', { identifier: 'safety@example.com', password: 'wrong' }), 401);
  is(await call(undefined, 'POST', '/auth/login', { identifier: 'safety@example.com', password }), 429, 'locked');
  await owner.query(`update users set locked_until = null where email = 'safety@example.com'`);
  const a = is(await call(undefined, 'POST', '/auth/login', { identifier: '98200 10007', password }), 200);
  const b = is(await call(undefined, 'POST', '/auth/refresh', { refreshToken: a.refreshToken }), 200);
  is(await call(b.accessToken, 'GET', '/me'), 200);
  // A page that reloads in the middle of a refresh may repeat it once within seconds. Later than that, it counts as stolen.
  is(await call(undefined, 'POST', '/auth/refresh', { refreshToken: a.refreshToken }), 200);
  await owner.query(`update sessions set used_at = now() - interval '1 minute' where used_at is not null`);
  is(await call(undefined, 'POST', '/auth/refresh', { refreshToken: a.refreshToken }), 401);
  is(await call(b.accessToken, 'GET', '/me'), 401);
  is(await call(undefined, 'POST', '/auth/refresh', { refreshToken: b.refreshToken }), 401);
  await owner.query(`update users set mfa = true where email = 'safety@example.com'`);
  const m = is(await call(undefined, 'POST', '/auth/login', { identifier: 'safety@example.com', password }), 200);
  assert.ok(m.codeRequired && !m.accessToken);
  const code = /\d{6}/.exec((await owner.query(`select body from outbox order by created_at desc limit 1`)).rows[0].body)![0];
  is(await call(undefined, 'POST', '/auth/code/verify', { identifier: 'safety@example.com', code }), 401);
  is(await call(m.codeToken, 'GET', '/me'), 401);
  const s = is(await call(undefined, 'POST', '/auth/code/verify', { codeToken: m.codeToken, code }), 200);
  is(await call(undefined, 'POST', '/auth/code/verify', { codeToken: m.codeToken, code }), 401);
  is(await call(s.accessToken, 'POST', '/auth/logout'), 204);
  is(await call(s.accessToken, 'GET', '/me'), 401);
  await owner.query(`update users set mfa = false where email = 'safety@example.com'`);
  const c = await call(undefined, 'POST', '/auth/login', { identifier: 'safety@example.com', password, cookie: true });
  assert.equal(c.body.refreshToken, undefined);
  const ck = c.headers.get('set-cookie')!;
  assert.match(ck, /HttpOnly/);
  is(await call(undefined, 'POST', '/auth/refresh', {}, { cookie: ck.split(';')[0] }), 403);
  is(await call(undefined, 'POST', '/auth/refresh', {}, { cookie: ck.split(';')[0], 'x-buildsphere': '1' }), 200);
});
test('an invitation works once and gives the right access; nobody can hand out more than they have', async () => {
  const n = await as('nikhil');
  const roles = is(await n.get('/roles'), 200).data;
  const role = (x: string) => roles.find((r: any) => r.name === x);
  const p = await find('nikhil', '/projects', 'name=Civic Library, Nashik').catch(
    async () => (await n.get('/projects?q=Civic')).body.data[0],
  );
  const inv = is(
    await n.post('/users/invite', { name: 'New Engineer', email: 'new@example.com', roleId: role('Site engineer').id, projectIds: [p.id] }),
    201,
  );
  const code = /: (\S+)$/.exec(
    (await owner.query(`select body from outbox where recipient = 'new@example.com' order by created_at desc limit 1`)).rows[0].body,
  )![1];
  is(await call(undefined, 'POST', '/auth/invitation/accept', { code, name: 'New Engineer', password: 'short' }), 422);
  const t = is(
    await call(undefined, 'POST', '/auth/invitation/accept', { code, name: 'New Engineer', password: 'a-long-enough-one' }),
    200,
  );
  is(await call(undefined, 'POST', '/auth/invitation/accept', { code, name: 'x', password: 'a-long-enough-one' }), 401);
  assert.deepEqual(
    is(await call(t.accessToken, 'GET', '/projects'), 200).data.map((x: any) => x.name),
    ['Civic Library, Nashik'],
  );
  is(await n.patch(`/users/${inv.membershipId}`, { status: 'Inactive' }), 204);
  is(await call(t.accessToken, 'GET', '/projects'), 401);
  const adminRole = is(
    await n.post('/roles', { name: 'Office admin', approveLimit: 0, permissions: { admin: ['view', 'create', 'edit', 'approve'] } }),
    201,
  );
  is(await n.post('/users/invite', { name: 'Office', email: 'office@example.com', roleId: adminRole.id }), 201);
  const oc = /: (\S+)$/.exec((await owner.query(`select body from outbox where recipient = 'office@example.com'`)).rows[0].body)![1];
  const o = is(
    await call(undefined, 'POST', '/auth/invitation/accept', { code: oc, name: 'Office', password: 'a-long-enough-one' }),
    200,
  ).accessToken;
  is(await call(o, 'POST', '/users/invite', { name: 'Friend', email: 'friend@example.com', roleId: role('Director').id }), 403);
  is(await call(o, 'POST', '/roles', { name: 'Big', approveLimit: 1, permissions: {} }), 403);
  is(await call(o, 'POST', '/roles', { name: 'Big', approveLimit: 0, permissions: { payments: ['view', 'approve'] } }), 403);
  const me = (await n.get('/users')).body.data.find((x: any) => x.name === 'Nikhil Patil');
  is(await call(o, 'PATCH', `/users/${me.membershipId}`, { status: 'Inactive' }), 403);
  is(await n.patch(`/users/${me.membershipId}`, { status: 'Inactive' }), 409);
});

test('from request to paid invoice', async () => {
  const eng = await as('kulkarni'),
    pm = await as('meera'),
    buyer = await as('shetty'),
    dir = await as('nikhil'),
    sup = await as('bhat'),
    store = await as('store'),
    fin = await as('finance');
  is(
    await eng.post('/requisitions', {
      material: 'TMT bar Fe 500D, 12 mm',
      qty: 0,
      unit: 't',
      project: 'Riverside Heights, Tower B',
      needed: later(9),
      amount: 1,
      code: 'CC-200',
      by: 'A. Kulkarni',
    }),
    422,
  );
  const pr = is(
    await eng.post('/requisitions', {
      material: 'TMT bar Fe 500D, 12 mm',
      qty: 20,
      unit: 't',
      project: 'Riverside Heights, Tower B',
      needed: later(9),
      amount: 1_150_000,
      code: 'CC-200',
      by: 'A. Kulkarni',
    }),
    201,
  );
  assert.equal(pr.no, 'PR-0237');
  assert.equal(pr.status, 'Waiting');
  const step = (u: any, to: string, reason?: string) => u.post(`/requisitions/${pr.id}/steps`, { to, reason });
  is(await step(eng, 'Approved'), 403);
  is(await step(buyer, 'Approved'), 403);
  assert.ok(is(await pm.get('/approvals'), 200).data.some((x: any) => x.id === pr.id));
  assert.ok(!is(await buyer.get('/approvals'), 200).data.some((x: any) => x.id === pr.id));
  assert.equal(is(await step(pm, 'Approved'), 200).status, 'Waiting');
  is(await step(pm, 'Approved'), 403);
  is(
    await buyer.post('/orders', {
      item: 'x',
      qty: 1,
      unit: 't',
      supplier: 'Sahyadri Steel Traders',
      amount: 1,
      date: today,
      due: later(3),
      received: 0,
      requisitionId: pr.id,
    }),
    409,
    'not_approved',
  );
  assert.equal(is(await step(buyer, 'Approved'), 200).status, 'Approved');
  assert.ok(is(await buyer.get(`/requisitions/${pr.id}/history`), 200).data.length >= 3);
  is(await eng.patch(`/requisitions/${pr.id}`, { qty: 50 }), 409, 'settled');
  const checks = is(await buyer.get(`/requisitions/${pr.id}/checks`), 200);
  assert.equal(checks.stock.available, 0);
  assert.equal(checks.budget.left, 22_500_000);
  const rfq = is(
    await buyer.post('/rfqs', {
      item: 'TMT bar Fe 500D, 12 mm',
      qty: 20,
      unit: 't',
      place: 'Baner, Pune',
      needed: later(9),
      closes: later(3),
      project: 'Riverside Heights, Tower B',
      code: 'CC-200',
    }),
    201,
  );
  assert.ok(is(await sup.get('/rfqs?limit=100'), 200).data.some((x: any) => x.id === rfq.id));
  const quote = is(
    await sup.post('/quotations', {
      rfqId: rfq.id,
      rate: 56_000,
      qty: 999,
      freight: 20_000,
      gst: 18,
      arrives: later(5),
      terms: '30 days',
      valid: later(10),
      cert: 'Attached',
    }),
    201,
  );
  assert.equal(quote.qty, 20);
  assert.equal(quote.supplier, 'Sahyadri Steel Traders');
  is(
    await sup.post('/quotations', {
      rfqId: rfq.id,
      rate: 1,
      qty: 1,
      freight: 0,
      gst: 18,
      arrives: later(5),
      terms: 'x',
      valid: later(10),
      cert: 'x',
    }),
    409,
    'duplicate',
  );
  // A cheaper but later offer from someone else, added directly.
  await owner.query(
    `insert into quotations (tenant_id, partner_id, number, rfq_id, rate, qty, freight, gst, arrives, terms, valid, cert, status) select tenant_id, (select id from partners where name = 'Konkan Ispat Supply'), 'Q-X', id, 55000, 20, 0, 18, needed + 5, '15 days', needed, 'None', 'Received' from rfqs where id = $1`,
    [rfq.id],
  );
  const cmp = is(await buyer.get(`/rfqs/${rfq.id}/comparison`), 200);
  assert.equal(cmp.recommendedId, quote.id);
  assert.notEqual(cmp.lowestId, quote.id);
  assert.equal(cmp.quotations.find((x: any) => x.id === quote.id).total, 1_345_200);
  is(await sup.get(`/rfqs/${rfq.id}/comparison`), 403);
  assert.equal(is(await sup.get(`/quotations?rfqId=${rfq.id}`), 200).total, 1);
  is(await buyer.post(`/quotations/${quote.id}/order`, {}), 422);
  is(await buyer.post(`/quotations/${quote.id}/order`, { reason: 'Arrives in time' }), 403); // above the purchase manager's limit
  const key = { 'idempotency-key': 'order-key-0001' };
  const order = is(await dir.post(`/quotations/${quote.id}/order`, { reason: 'Arrives in time', requisitionId: pr.id }, key), 201);
  const again = await dir.post(`/quotations/${quote.id}/order`, { reason: 'Arrives in time', requisitionId: pr.id }, key);
  is(again, 201);
  assert.equal(again.body.id, order.id);
  assert.equal(again.headers.get('idempotency-replayed'), 'true');
  is(await dir.post(`/quotations/${quote.id}/order`, { reason: 'other' }, key), 409, 'key_reused');
  assert.equal(order.amount, 1_345_200);
  assert.equal(is(await dir.get(`/requisitions/${pr.id}`), 200).status, 'Ordered');
  is(await dir.post(`/quotations/${quote.id}/order`, { reason: 'twice' }), 409);
  const seen = is(await sup.get(`/orders/${order.id}`), 200);
  assert.ok(!('project' in seen));
  for (const to of ['Accepted', 'Dispatched', 'Delivered'])
    assert.equal(is(await sup.post(`/orders/${order.id}/steps`, { to }), 200).status, to);
  is(await sup.post(`/orders/${order.id}/steps`, { to: 'Received' }), 403);
  const tower = await find('store', '/stores', 'name=Tower B site');
  const stock = async () =>
    is(await store.get('/stock'), 200).data.find((s: any) => s.material.startsWith('TMT') && s.storeId === tower.id).onhand;
  const was = await stock();
  const grn = { orderId: order.id, accepted: 12, rejected: 0, vehicle: 'MH 12 XX 0000', storeId: tower.id };
  is(await store.post('/goods-receipts', { ...grn, accepted: 25 }), 409, 'too_many');
  is(await store.post('/goods-receipts', { ...grn, rejected: 1 }), 422);
  const both = await Promise.all([store.post('/goods-receipts', grn), store.post('/goods-receipts', grn)]);
  assert.deepEqual(both.map((x) => x.status).sort(), [201, 409], 'two people cannot receive the same goods');
  assert.equal(await stock(), was + 12);
  assert.equal(is(await buyer.get(`/orders/${order.id}`), 200).status, 'Part received');
  const inv = is(
    await sup.post('/supplier-invoices', { no: 'SST/9001', orderId: order.id, date: today, due: later(30), qty: 20, amount: 1_345_200 }),
    201,
  );
  assert.equal(is(await fin.get(`/supplier-invoices/${inv.id}`), 200).status, 'Mismatch');
  const match = is(await fin.get(`/supplier-invoices/${inv.id}/match`), 200);
  assert.equal(match.payable.qty, 12);
  assert.equal(match.payable.amount, 807_120);
  is(await fin.post(`/supplier-invoices/${inv.id}/steps`, { to: 'Approved' }), 403);
  const pay0 = await account('2001');
  assert.equal(is(await dir.post(`/supplier-invoices/${inv.id}/steps`, { to: 'Approved' }), 200).amount, 807_120);
  assert.equal(await account('2001'), pay0 - 807_120);
  assert.equal(is(await fin.post(`/supplier-invoices/${inv.id}/steps`, { to: 'Paid' }), 200).status, 'Paid');
  assert.equal(await account('2001'), pay0);
  assert.ok((await books()).balanced);
  const cost = is(await fin.get(`/reports/cost-variance?projectId=${order.projectId}`), 200).rows.find((r: any) => r.code === 'CC-200');
  assert.equal(cost.committed, 145_500_000 + 1_140_000);
  assert.equal(cost.actual, 119_000_000 + 684_000);
  is(
    await buyer.post('/orders', {
      item: 'Nails',
      qty: 1,
      unit: 'kg',
      supplier: 'Sahyadri Steel Traders',
      amount: 100,
      date: today,
      due: today,
      received: 0,
    }),
    422,
  );
});
test('stock moves through its ledger and never below zero', async () => {
  const s = await as('store'),
    pm = await as('nikhil');
  const m = { material: 'River sand', store: 'Tower B site', date: today, other: 'Floor 9', unit: 'm³', by: 'S. Patil' };
  const now = async (st = 'Tower B site') =>
    is(await s.get('/stock'), 200).data.find((x: any) => x.material === 'River sand' && x.store === st)?.onhand ?? 0;
  const a = await now();
  is(await s.post('/moves', { ...m, kind: 'Issue', qty: a + 1 }), 409, 'not_enough_stock');
  is(await s.post('/moves', { ...m, kind: 'Issue', qty: 6 }), 201);
  assert.equal(await now(), a - 6);
  const t = is(await s.post('/moves', { ...m, kind: 'Transfer', qty: 10, toStore: 'Pier 3 site' }), 201);
  assert.equal(await now(), a - 16);
  assert.equal(await now('Pier 3 site'), 0);
  is(await s.post(`/moves/${t.id}/steps`, { to: 'Posted' }), 403);
  is(await pm.post(`/moves/${t.id}/steps`, { to: 'Posted' }), 200);
  assert.equal(await now('Pier 3 site'), 10);
  is(await pm.post(`/moves/${t.id}/steps`, { to: 'Posted' }), 409);
  const d = is(await s.post('/moves', { ...m, kind: 'Damage', qty: 2 }), 201);
  assert.equal(d.status, 'Waiting');
  assert.equal(await now(), a - 16);
  is(await pm.post(`/moves/${d.id}/steps`, { to: 'Posted' }), 200);
  assert.equal(await now(), a - 18);
  is(await s.patch(`/moves/${d.id}`, { qty: 1 }), 409);
  const race = await Promise.all(Array.from({ length: 6 }, () => s.post('/moves', { ...m, kind: 'Issue', qty: 10 })));
  const left = await now();
  assert.ok(left >= 0);
  assert.equal(race.filter((x) => x.status === 201).length, Math.floor((a - 18) / 10));
  const sum = (
    await owner.query(
      `select bool_and(b.on_hand = l.n) as ok from stock_balances b join (select material_id, store_id, sum(qty) as n from stock_ledger group by 1, 2) l using (material_id, store_id)`,
    )
  ).rows[0];
  assert.equal(sum.ok, true);
  await assert.rejects(owner.query('delete from stock_ledger'), /cannot be changed/);
});
test('contractor: measurement, RA bill, approvals and payment', async () => {
  const c = await as('mahesh'),
    eng = await as('kulkarni'),
    pm = await as('meera'),
    fin = await as('finance');
  const wo = await find('mahesh', '/work-orders', 'no=WO-0087');
  assert.equal(wo.project, 'Riverside Heights, Tower B');
  assert.equal((await c.get('/work-orders')).body.total, 2);
  is(await c.get('/projects'), 403);
  is(await c.get('/vouchers'), 403);
  const other = (await (await as('nikhil')).get('/work-orders?no=WO-0083')).body.data[0];
  is(await c.get(`/work-orders/${other.id}`), 404);
  is(
    await c.post('/measurements', { orderId: other.id, item: 'x', place: 'y', claimed: 1, accepted: 0, unit: 'm²', date: today, by: 'x' }),
    422,
  );
  const m = is(
    await c.post('/measurements', {
      orderId: wo.id,
      item: 'Block masonry, 200 mm',
      place: 'Floor 10',
      claimed: 100,
      accepted: 100,
      unit: 'm²',
      date: today,
      by: 'me',
    }),
    201,
  );
  assert.equal(m.accepted, 0);
  assert.equal(m.status, 'Waiting');
  is(await c.post(`/measurements/${m.id}/steps`, { to: 'Approved' }), 403);
  is(await c.post('/ra-bills', { orderId: wo.id, measurementIds: [m.id] }), 409, 'not_accepted');
  is(await eng.post(`/measurements/${m.id}/steps`, { to: 'Approved', accepted: 90 }), 422);
  is(await eng.post(`/measurements/${m.id}/steps`, { to: 'Approved', accepted: 101 }), 422);
  assert.equal(
    is(await eng.post(`/measurements/${m.id}/steps`, { to: 'Approved', accepted: 90, reason: 'Lintel band missing' }), 200).accepted,
    90,
  );
  assert.ok(is(await c.get(`/measurements/${m.id}/history`), 200).data.some((h: any) => h.note === 'Lintel band missing'));
  const b = is(await c.post('/ra-bills', { orderId: wo.id, measurementIds: [m.id] }), 201);
  assert.deepEqual([b.work, b.gst, b.retention, b.tds, b.recovery, b.net], [26_100, 4_698, 1_305, 522, 0, 28_971]);
  is(await c.post('/ra-bills', { orderId: wo.id, measurementIds: [m.id] }), 409, 'already_billed');
  is(await fin.post(`/ra-bills/${b.id}/steps`, { to: 'Approved' }), 403);
  assert.equal(is(await pm.post(`/ra-bills/${b.id}/steps`, { to: 'Approved' }), 200).status, 'Waiting');
  assert.equal(is(await fin.post(`/ra-bills/${b.id}/steps`, { to: 'Approved' }), 200).status, 'Approved');
  const r = await find('mahesh', '/retentions', `orderId=${wo.id}&kind=Retention`);
  assert.equal(r.held, 53_400 + 1_305);
  is(await fin.post(`/ra-bills/${b.id}/steps`, { to: 'Paid' }), 200);
  assert.equal(is(await c.get('/contractor-ledger'), 200).data.find((x: any) => x.doc === b.no).paid, 28_971);
  assert.ok((await books()).balanced);
});
test('one contractor login works with several builders, and only after each builder connects it', async () => {
  const other = await as('thomas'),
    c = await as('mahesh'),
    d = await as('nikhil');
  const x = is(
    await other.post('/contractors', {
      name: 'Shree Masonry',
      trade: 'Masonry',
      contact: 'Mahesh',
      phone: '9800000001',
      city: 'Pune',
      rating: 4,
    }),
    201,
  );
  const o = { doc: 'PF registration', holderId: x.id, number: 'PF-1', from: '2026-01-01', cover: 0, expires: '2099-01-01' };
  is(await c.post('/compliance', o), 422);
  is(await d.post(`/contractors/${x.id}/login`, { identifier: 'mahesh@example.com' }), 404);
  is(await c.post(`/contractors/${x.id}/login`, { identifier: 'mahesh@example.com' }), 403);
  is(await (await as('store')).post(`/contractors/${x.id}/login`, { identifier: 'mahesh@example.com' }), 403);
  for (const who of ['nobody@example.com', 'bhat@example.com', 'nikhil@example.com'])
    is(await other.post(`/contractors/${x.id}/login`, { identifier: who }), 404);
  is(await other.post(`/contractors/${x.id}/login`, { identifier: 'Mahesh@Example.com' }), 200);
  is(await other.post(`/contractors/${x.id}/login`, { identifier: 'mahesh@example.com' }), 200);
  const y = is(
    await other.post('/contractors', { name: 'Second', trade: 'Masonry', contact: 'M', phone: '9800000002', city: 'Pune', rating: 4 }),
    201,
  );
  is(await other.post(`/contractors/${y.id}/login`, { identifier: 'mahesh@example.com' }), 409, 'already_connected');
  const doc = is(await c.post('/compliance', o), 201);
  is(await other.get(`/compliance/${doc.id}`), 200);
  is(await d.get(`/compliance/${doc.id}`), 404);
  assert.equal((await c.get('/work-orders')).body.total, 2);
  assert.equal((await other.del(`/contractors/${x.id}/login`)).status, 204);
  is(await c.get(`/compliance/${doc.id}`), 404);
  assert.equal((await c.get('/work-orders')).body.total, 2);
});
test('accounts: opening balances, vouchers, own approval, reversal and closed periods', async () => {
  const f = await as('finance'),
    d = await as('nikhil');
  const t = await books();
  assert.ok(t.balanced);
  const sheet = is(await f.get('/reports/balance-sheet'), 200);
  assert.ok(sheet.balanced);
  is(await f.get('/reports/profit-and-loss'), 200);
  const v = {
    kind: 'Payment',
    date: today,
    party: 'Security agency',
    debit: 'Site overhead',
    credit: 'Bank accounts',
    amount: 150_000,
    project: 'Riverside Heights, Tower B',
  };
  is(await f.post('/vouchers', { ...v, credit: 'Site overhead' }), 422);
  const x = is(await f.post('/vouchers', v), 201);
  assert.equal(x.status, 'Draft');
  const bank = await account('1001');
  is(await f.post(`/vouchers/${x.id}/steps`, { to: 'Waiting' }), 200);
  is(await f.post(`/vouchers/${x.id}/steps`, { to: 'Posted' }), 409, 'own_request');
  const y = is(await d.post('/vouchers', { ...v, party: 'Water supply' }), 201);
  is(await d.post(`/vouchers/${y.id}/steps`, { to: 'Waiting' }), 200);
  assert.equal(is(await f.post(`/vouchers/${y.id}/steps`, { to: 'Posted' }), 200).status, 'Waiting');
  is(await d.post(`/vouchers/${y.id}/steps`, { to: 'Posted' }), 409, 'own_request');
  assert.equal(await account('1001'), bank);
  is(await d.put('/settings/allowSelfApproval', { value: true }), 200);
  assert.equal(is(await d.post(`/vouchers/${y.id}/steps`, { to: 'Posted' }), 200).status, 'Posted');
  is(await d.put('/settings/allowSelfApproval', { value: false }), 200);
  assert.equal(await account('1001'), bank - 150_000);
  is(await f.patch(`/vouchers/${y.id}`, { amount: 1 }), 409, 'settled');
  is(await f.del(`/vouchers/${y.id}`), 403);
  is(await d.del(`/vouchers/${y.id}`), 409);
  is(await f.post(`/vouchers/${y.id}/steps`, { to: 'Reversed' }), 422);
  is(await f.post(`/vouchers/${y.id}/steps`, { to: 'Reversed', reason: 'Wrong party' }), 200);
  assert.equal(await account('1001'), bank);
  const old = is(await f.post('/vouchers', { ...v, kind: 'Expense', amount: 10, date: '2026-10-05' }), 201);
  is(await f.post(`/vouchers/${old.id}/steps`, { to: 'Waiting' }), 200);
  is(await d.post(`/vouchers/${old.id}/steps`, { to: 'Posted' }), 409, 'period_closed');
  const p = (await f.get('/periods?limit=100')).body.data.find((q: any) => q.from <= today && q.to >= today);
  is(await f.post(`/periods/${p.id}/steps`, { to: 'Closed', reason: 'Month end' }), 409, 'unposted');
  const i = await find('finance', '/client-invoices', 'no=INV-0064');
  is(await f.post(`/client-invoices/${i.id}/payments`, { amount: 99_000_000 }), 422);
  assert.equal(is(await f.post(`/client-invoices/${i.id}/payments`, { amount: 7_100_000 }), 201).left, 20_000_000);
  assert.equal(is(await f.get(`/client-invoices/${i.id}`), 200).received, 7_100_000);
  is(await f.post(`/client-invoices/${i.id}/steps`, { to: 'Paid' }), 200);
  assert.equal(is(await f.get(`/client-invoices/${i.id}`), 200).received, 27_100_000);
  assert.ok((await books()).balanced);
  await assert.rejects(
    owner.query(
      `with e as (insert into journal_entries (tenant_id, entry_date, narration, source_type, source_id) select id, current_date, 'x', 'opening', gen_random_uuid() from tenants where name like 'Samarth%' returning *) insert into journal_lines (tenant_id, entry_id, account_id, debit) select e.tenant_id, e.id, (select id from accounts a where a.tenant_id = e.tenant_id limit 1), 5 from e`,
    ),
    /does not balance|foreign key/,
  );
});
test('client portal: own project only, no budget, and approvals', async () => {
  const c = await as('anil'),
    d = await as('nikhil');
  const p = is(await c.get('/projects'), 200);
  assert.equal(p.total, 1);
  assert.ok(!('budget' in p.data[0]) && !('forecast' in p.data[0]));
  is(await c.get('/projects?budget=1'), 422);
  is(await c.get('/costs'), 403);
  is(await c.get('/daily-reports'), 403);
  assert.ok((await c.get('/documents')).body.data.every((x: any) => x.access === 'Client and team'));
  const g = is(await c.get('/drawings'), 200).data;
  assert.ok(g.length && g.every((x: any) => x.no === 'A-112'));
  const b = g.find((x: any) => x.rev === 'B');
  is(await c.post(`/drawings/${b.id}/steps`, { to: 'Returned' }), 422);
  assert.equal(is(await c.post(`/drawings/${b.id}/steps`, { to: 'Current' }), 200).status, 'Current');
  is(await c.post(`/drawings/${b.id}/steps`, { to: 'Superseded', reason: 'x' }), 403);
  const ch = is(await c.post('/changes', { title: 'Bigger lobby door', project: 'Riverside Heights, Tower B' }), 201);
  assert.equal(ch.status, 'Waiting');
  is(await c.post(`/changes/${ch.id}/steps`, { to: 'Approved' }), 403);
  const m = is(await c.post('/messages', { text: 'Hello' }), 201);
  assert.equal(m.from, 'Anil Rao');
  assert.ok((await d.get('/messages?q=Hello')).body.total >= 1);
  is(await c.post('/complaints', { subject: 'Noise at night', project: 'Riverside Heights, Tower B' }), 201);
  is(await c.get('/client-invoices'), 200);
});
test('attendance and phone sync keep approved entries and ignore repeats', async () => {
  const e = await as('kulkarni'),
    d = await as('nikhil');
  const w = (await e.get('/workers?limit=100')).body.data;
  const v = w.find((x: any) => x.name === 'Vijay More'),
    r = w.find((x: any) => x.name === 'Ramesh Kale');
  const res = is(await e.post('/attendance', { date: '2026-12-24', marks: [{ workerId: v.id, mark: 'H' }] }), 200);
  assert.deepEqual([res.saved, res.conflicts[0].onServer], [0, 'P']);
  is(await e.post('/attendance', { date: later(5), marks: [{ workerId: v.id, mark: 'P' }] }), 422);
  const fix = is(
    await e.post('/attendance-fixes', {
      worker: 'Vijay More',
      date: '2026-12-24',
      was: 'Present',
      wants: 'Half day',
      reason: 'Clinic',
      by: 'A. Kulkarni',
    }),
    201,
  );
  is(await d.post(`/attendance-fixes/${fix.id}/steps`, { to: 'Approved' }), 200);
  const row = is(await e.get('/attendance?from=2026-12-21&to=2026-12-26'), 200).data.find((x: any) => x.workerId === v.id);
  assert.equal(row.marks['2026-12-24'], 'H');
  assert.equal(row.days, 3.5);
  assert.equal(row.earned, 2_975);
  const site = await find('kulkarni', '/sites', 'name=Tower B site');
  const at = new Date().toISOString();
  const entries = [
    {
      clientId: 'phone-000001',
      kind: 'Labour attendance',
      title: '12 workers',
      at,
      values: { siteId: site.id, 'Ramesh Kale': 'P', 'Vijay More': 'A', Nobody: 'P' },
    },
    { clientId: 'phone-000002', kind: 'Issue', title: 'Low water pressure', at, values: { siteId: site.id, Impact: 'High' } },
    { clientId: 'phone-000003', kind: 'Work update', title: 'Slab ready', at, values: {} },
  ];
  const s = is(await e.post('/sync', { entries }), 200).entries;
  assert.deepEqual(
    s.map((x: any) => x.result),
    ['applied', 'applied', 'stored'],
  );
  assert.match(s[0].detail, /1 names were not found/);
  const again = is(await e.post('/sync', { entries }), 200).entries;
  assert.ok(again.every((x: any) => x.repeated));
  assert.equal((await e.get('/issues?title=Low water pressure')).body.total, 1);
  is(await e.post('/attendance/approve', { siteId: site.id, from: today, to: today }), 403);
  is(await d.post('/attendance/approve', { siteId: site.id, from: today, to: today }), 200);
  const late = is(
    await e.post('/sync', {
      entries: [{ clientId: 'phone-000004', kind: 'Labour attendance', title: 'x', at, values: { siteId: site.id, 'Ramesh Kale': 'A' } }],
    }),
    200,
  ).entries[0];
  assert.equal(late.result, 'conflict');
  void r;
});
test('entries from the phone become real records, and refusals are explained', async () => {
  const eng = await as('kulkarni'),
    store = await as('store');
  const site = await find('kulkarni', '/sites', 'limit=1');
  const lines = is(await store.get('/stock'), 200).data;
  const line = lines.find((x: any) => x.onhand > 10);
  const at = new Date().toISOString();
  let n = 0;
  const entry = (kind: string, title: string, values: Record<string, string>) => ({
    clientId: `test-entry-${++n}`,
    kind,
    title,
    at,
    values,
  });
  const task = await find('kulkarni', '/tasks', 'status=In progress');
  const machine = await find('kulkarni', '/equipment', 'limit=1');
  const r = is(
    await eng.post('/sync', {
      entries: [
        entry('Material request', line.material, {
          siteId: site.id,
          materialId: line.materialId,
          qty: '5',
          needed: later(3),
          'Used for': 'Floor 9',
        }),
        entry('Daily report', site.name, { siteId: site.id, Weather: 'Clear', present: '12', issues: '0', Note: 'Slab ready' }),
        entry('Task progress', task.title, { taskId: task.id, done: '100', Blocker: 'None' }),
        entry('Leave', 'Casual leave, 1 day', { from: later(5), to: later(5), days: '1', Reason: 'Family' }),
        entry('Equipment', machine.name, { machineId: machine.id, Hours: '6', Idle: '1', fuel: '20', Fault: 'None' }),
        entry('Safety', 'Work at height', { siteId: site.id, 'Helmets worn': 'Pass', 'Nets fixed': 'Fail', Findings: 'One gap' }),
        entry('Work update', 'Pour starts tomorrow', {}),
        entry('Material request', 'x', { siteId: site.id, materialId: line.materialId, qty: 'many', needed: later(3) }),
      ],
    }),
    200,
  ).entries;
  assert.deepEqual(
    r.map((x: any) => [x.result, x.resource]),
    [
      ['applied', 'requisitions'],
      ['applied', 'dailyReports'],
      ['applied', 'tasks'],
      ['applied', 'leaves'],
      ['applied', 'meterLogs'],
      ['applied', 'safetyChecks'],
      ['stored', null],
      ['stored', null],
    ],
  );
  assert.match(r[7].detail, /not a number/);
  assert.equal(is(await eng.get(`/tasks/${task.id}`), 200).status, 'Done');
  assert.equal(is(await eng.get(`/requisitions/${r[0].recordId}`), 200).qty, 5);
  const before = line.onhand;
  const used = is(
    await store.post('/sync', {
      entries: [
        entry('Material used', line.material, {
          materialId: line.materialId,
          storeId: line.storeId,
          used: '2',
          wasted: '0',
          Where: 'Floor 9',
        }),
      ],
    }),
    200,
  ).entries[0];
  assert.equal(used.result, 'applied', used.detail);
  assert.equal(is(await store.get('/stock'), 200).data.find((x: any) => x.id === line.id).onhand, before - 2);
});
test('support tickets work from every portal, and the platform team records them for a company', async () => {
  const v = { subject: 'Help', area: 'Billing', raised: today, priority: 'Medium', owner: 'Support desk' };
  const seen = new Set<string>();
  for (const who of ['mahesh', 'bhat', 'anil', 'nikhil']) seen.add(is(await (await as(who)).post('/tickets', v), 201).no);
  assert.equal(seen.size, 4);
  const p = await as('bose');
  is(await p.post('/tickets', v), 422);
  const t = is(await p.get('/tenants?limit=1'), 200).data[0];
  assert.equal(is(await p.post('/tickets', { ...v, companyId: t.id }), 201).company, t.name);
  const bill = { plan: 'Growth', period: 'January 2027', date: today, amount: 100, method: 'Card' };
  is(await p.post('/plan-invoices', bill), 422);
  assert.equal(is(await p.post('/plan-invoices', { ...bill, companyId: t.id }), 201).company, t.name);
});
test('steps are offered only to people who can take them', async () => {
  const w = await find('nikhil', '/requisitions', 'status=Waiting');
  const seen = async (who: string) => is(await (await as(who)).get(`/requisitions/${w.id}`), 200).steps.length;
  assert.ok((await seen('nikhil')) > 0);
  assert.equal(await seen('store'), 0);
  for (const o of is(await (await as('bhat')).get('/orders'), 200).data) assert.ok(!o.steps.some((s: any) => s.to === 'Received'));
});
test('what the portals read: cash flow, builders, projects, usage and private files', async () => {
  const f = await as('finance'),
    c = await as('mahesh'),
    p = await as('bose');
  const cash = is(await f.get('/reports/cash-flow?from=2026-04-01'), 200);
  assert.equal(Math.round((cash.opening + cash.change) * 100), Math.round(cash.closing * 100));
  assert.equal(cash.closing, (await account('1001')) + (await account('1002')));
  is(await c.get('/reports/cash-flow?from=2026-04-01'), 403);
  assert.ok(is(await c.get('/my-builders'), 200).data.some((x: any) => x.builder === 'Samarth Infra Pvt Ltd'));
  assert.ok(is(await c.get('/contractor-projects'), 200).data.every((x: any) => x.name && x.builder && x.orders > 0));
  assert.deepEqual(is(await f.get('/my-builders'), 200).data, []);
  assert.ok(is(await p.get('/platform/usage'), 200).data.length >= 2);
  is(await f.get('/platform/usage'), 403);
  is(await f.get('/platform/team'), 403);
  // A new supplier gets a verification to add documents to, and only the platform team can open them.
  const phone = '9811100022';
  is(
    await call(undefined, 'POST', '/auth/register', {
      kind: 'supplier',
      company: 'New Bricks',
      name: 'R',
      phone,
      city: 'Pune',
      password: 'a-good-pass-1',
    }),
    202,
  );
  const code = /\d{6}/.exec((await owner.query(`select body from outbox order by created_at desc limit 1`)).rows[0].body)![0];
  const t = is(await call(undefined, 'POST', '/auth/code/verify', { identifier: phone, code }), 200).accessToken;
  const v = is(await call(t, 'GET', '/verifications'), 200).data;
  assert.deepEqual([v.length, v[0].name, v[0].status], [1, 'New Bricks', 'Documents needed']);
  const pdf = new TextEncoder().encode('%PDF-1.4 test');
  const file = is(await call(t, 'POST', `/verifications/${v[0].id}/files?name=gst.pdf`, pdf, { 'content-type': 'application/pdf' }), 201);
  is(await p.get(`/verifications/${v[0].id}/files/${file.id}`), 200);
  is(await (await as('bhat')).get(`/verifications/${v[0].id}/files`), 404);
});
test('files are checked, private and linked to a record', async () => {
  const e = await as('kulkarni'),
    t = await as('thomas');
  const i = await find('kulkarni', '/issues', 'limit=1');
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const f = is(
    await e.post(`/issues/${i.id}/files?name=${encodeURIComponent('../photo 1.png')}`, png, { 'content-type': 'image/png' }),
    201,
  );
  assert.equal(f.name, '.._photo 1.png');
  is(await e.post(`/issues/${i.id}/files?name=x.png`, new TextEncoder().encode('<script>'), { 'content-type': 'image/png' }), 415);
  is(await e.post(`/issues/${i.id}/files?name=x.html`, new TextEncoder().encode('<b>'), { 'content-type': 'text/html' }), 415);
  const got = await fetch((await import('./helper.js')).base + `/issues/${i.id}/files/${f.id}`, {
    headers: { authorization: `Bearer ${e.token}` },
  });
  assert.equal(got.status, 200);
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), png);
  assert.match(got.headers.get('content-disposition')!, /^attachment/);
  is(await t.get(`/issues/${i.id}/files/${f.id}`), 404);
  is(await t.get(`/issues/${i.id}/files`), 404);
  const c = await as('mahesh');
  const m = await find('mahesh', '/measurements', 'limit=1');
  const g = is(await c.post(`/measurements/${m.id}/files?name=wall.png`, png, { 'content-type': 'image/png' }), 201);
  assert.ok(
    (await (await as('nikhil')).get(`/measurements/${m.id}/files`)).body.data.some((x: any) => x.id === g.id),
    'the builder can open the contractor evidence',
  );
});
test('registration, verification and plans', async () => {
  is(
    await call(undefined, 'POST', '/auth/register', {
      kind: 'supplier',
      company: 'New Steel Co',
      name: 'R. Kadam',
      phone: '98200 55555',
      city: 'Pune',
      password: 'a-long-enough-one',
    }),
    202,
  );
  is(await call(undefined, 'POST', '/auth/login', { identifier: '9820055555', password: 'a-long-enough-one' }), 401);
  const code = /\d{6}/.exec(
    (await owner.query(`select body from outbox where recipient = '+919820055555' order by created_at desc limit 1`)).rows[0].body,
  )![0];
  const s = is(await call(undefined, 'POST', '/auth/code/verify', { identifier: '9820055555', code }), 200).accessToken;
  const rfq = is(await call(s, 'GET', '/rfqs?status=Open'), 200).data[0];
  is(
    await call(s, 'POST', '/quotations', {
      rfqId: rfq.id,
      rate: 1,
      qty: 1,
      freight: 0,
      gst: 18,
      arrives: later(5),
      terms: 'x',
      valid: later(10),
      cert: 'x',
    }),
    409,
    'not_verified',
  );
  assert.equal(is(await call(s, 'GET', '/orders'), 200).total, 0);
  assert.equal(is(await call(s, 'GET', '/quotations'), 200).total, 0);
  const k = await as('bose');
  is(await k.get('/projects'), 403);
  is(await k.get('/vouchers'), 403);
  const plan = is(await k.get('/platform-plans'), 200).data.find((p: any) => p.name === 'Starter');
  const n = is(
    await k.post('/platform/companies', {
      name: 'Fresh Builders',
      planId: plan.id,
      city: 'Pune',
      ownerName: 'O. Owner',
      ownerEmail: 'owner@example.com',
    }),
    201,
  );
  const ic = /: (\S+)$/.exec((await owner.query(`select body from outbox where recipient = 'owner@example.com'`)).rows[0].body)![1];
  const o = is(
    await call(undefined, 'POST', '/auth/invitation/accept', { code: ic, name: 'O. Owner', password: 'a-long-enough-one' }),
    200,
  ).accessToken;
  is(await call(o, 'GET', '/equipment'), 403, 'not_in_plan');
  assert.equal(is(await call(o, 'GET', '/projects'), 200).total, 0);
  const c = is(await call(o, 'POST', '/clients', { name: 'First client', contact: 'x', phone: '1', city: 'Pune', kind: 'Private' }), 201);
  assert.equal(c.projects, 0);
  is(await k.post(`/tenants/${n.id}/steps`, { to: 'Active' }), 200);
  is(await k.post(`/tenants/${n.id}/steps`, { to: 'Suspended', reason: 'Unpaid' }), 200);
  is(await call(o, 'POST', '/clients', { name: 'x' }), 403, 'suspended');
  is(await call(o, 'GET', '/clients'), 200);
  is(
    await (
      await as('nikhil')
    ).post('/platform/companies', { name: 'x', planId: plan.id, city: 'x', ownerName: 'x', ownerEmail: 'x@example.com' }),
    403,
  );
});
test('hostile input is refused cleanly', async () => {
  const d = await as('nikhil');
  for (const p of [
    '/projects?sort=budget;drop table users',
    '/projects?__proto__=1',
    '/projects?tenant_id=1',
    '/projects?limit=abc',
    '/projects?name=a&name=b',
  ])
    assert.ok([200, 422].includes((await d.get(p)).status), p);
  is(await d.get("/projects?q=' or 1=1 --"), 200);
  is(await d.get('/constructor'), 404);
  is(await d.get('/__proto__'), 404);
  is(await d.get('/projects/not-an-id'), 404);
  is(await d.post('/tasks', { title: 'x', tenant_id: 'y' }), 422);
  is(await d.post('/projects', []), 422);
  assert.equal(
    (
      await fetch((await import('./helper.js')).base + '/projects', {
        method: 'POST',
        headers: { authorization: `Bearer ${d.token}`, 'content-type': 'application/json' },
        body: '{bad',
      })
    ).status,
    400,
  );
  is(await d.patch(`/projects/${(await d.get('/projects')).body.data[0].id}`, { status: 'Closed' }), 422);
  const csv = await d.get('/suppliers?format=csv');
  assert.match(csv.body, /Supplier,/);
  is(await (await as('kulkarni')).get('/tasks?format=csv'), 403);
  for (let i = 0; i < 12; i++) await call(undefined, 'POST', '/auth/code', { identifier: 'nobody@example.com' });
  is(await call(undefined, 'POST', '/auth/code', { identifier: 'nobody@example.com' }), 429);
  const doc = await fetch((await import('./helper.js')).base.replace('/api/v1', '/openapi.json'));
  const spec = (await doc.json()) as any;
  assert.ok(Object.keys(spec.paths).length > 300);
  assert.ok(is(await d.get('/audit?limit=5'), 200).data.length === 5);
  is(await d.get('/dashboard'), 200);
  is(await d.get('/notifications'), 200);
});
test('a director can add, change and reload every ordinary record type', async () => {
  const u = await as('nikhil');
  const failed: string[] = [];
  let made = 0;
  for (const [k, r] of Object.entries(resources)) {
    if (
      r.owner !== 'tenant' ||
      [
        'raBills',
        'grns',
        'quotations',
        'numbering',
        'workflows',
        'periods',
        'moves',
        'orders',
        'measurements',
        'supplierInvoices',
        'retentions',
        'messages',
        'attendanceFixes',
      ].includes(k)
    )
      continue;
    const src = (await u.get(`/${kebab(k)}?limit=1`)).body.data[0];
    if (!src) {
      assert.equal(k, 'reviews');
      continue;
    }
    const input: Record<string, any> = {};
    for (const f of r.fields) {
      if (f.calc || f.type === 'status' || f.key === 'no') continue;
      if (f.type === 'ref') {
        if (src[f.key + 'Id']) input[f.key + 'Id'] = src[f.key + 'Id'];
      } else if (src[f.key] !== null) input[f.key] = f.key === r.label && f.type !== 'date' ? `${src[f.key]} copy` : src[f.key];
    }
    if (k === 'costs') input.code = 'CC-999';
    if (k === 'accounts') input.code = '9999';
    if (k === 'clientInvoices') input.date = today;
    const c = await u.post(`/${kebab(k)}`, input);
    if (c.status !== 201) {
      failed.push(`${k}: ${c.status} ${JSON.stringify(c.body)}`);
      continue;
    }
    made++;
    const text = r.fields.find(
      (f) => ['text', 'option', 'long'].includes(f.type) && !f.calc && f.key !== 'no' && f.key !== 'code' && f.key !== 'item',
    );
    if (text) {
      const p = await u.patch(`/${kebab(k)}/${c.body.id}`, { [text.key]: 'Changed', version: c.body.version });
      if (p.body.error?.code === 'settled') continue;
      if (p.status !== 200 || p.body[text.key] !== 'Changed') failed.push(`${k} edit: ${p.status} ${JSON.stringify(p.body)}`);
      else if ((await u.patch(`/${kebab(k)}/${c.body.id}`, { [text.key]: 'Old copy', version: c.body.version })).status !== 409)
        failed.push(`${k}: a stale edit was accepted`);
    }
  }
  assert.deepEqual(failed, []);
  assert.ok(made > 85, String(made));
});
