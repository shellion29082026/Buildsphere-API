import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { modules } from '../access.js';
import { hashPassword } from '../auth.js';
import { chart, openPeriods, setUpCompany } from '../services/company.js';
import type { Db } from '../db.js';
import { resources } from '../registry/resources.js';

/** Loads the example companies used in the web portals. For development and testing only. */
export async function seed(ownerUrl: string, password: string, log: (s: string) => void = console.log) {
  const rows: Record<string, any[]> = JSON.parse(await readFile(new URL('../../seed/sample.json', import.meta.url), 'utf8'));
  const c = new pg.Client({ connectionString: ownerUrl });
  await c.connect();
  const db = c as unknown as Db;
  const q = async (sql: string, v: unknown[] = []) => (await c.query(sql, v)).rows;
  const id = async (sql: string, v: unknown[] = []) => (await q(sql, v))[0].id as string;
  try {
    if ((await q('select 1 from tenants limit 1')).length)
      throw new Error('The database already has companies. Sample data goes only into an empty database.');
    await c.query('begin');
    const hash = await hashPassword(password);
    const plans: Record<string, string> = {};
    for (const p of rows.platformPlans)
      plans[p.name] = await id(
        'insert into platform_plans (name, monthly, yearly, users, projects, storage, support) values ($1,$2,$3,$4,$5,$6,$7) returning id',
        [p.name, p.monthly, p.yearly, p.users, p.projects, p.storage, p.support],
      );
    const paid = [...new Set(Object.values(modules))].filter((m) => m !== 'core');
    const starter = ['projects', 'workforce', 'inventory', 'procurement'];
    for (const m of paid) {
      if (starter.includes(m)) await q('insert into plan_modules values ($1,$2,$3)', [plans.Starter, m, 'included']);
      if (m !== 'ai') await q('insert into plan_modules values ($1,$2,$3)', [plans.Growth, m, 'included']);
      await q('insert into plan_modules values ($1,$2,$3)', [plans.Enterprise, m, m === 'ai' ? 'addon' : 'included']);
    }
    const tenants: Record<string, string> = {},
      roles: Record<string, Record<string, string>> = {};
    for (const t of rows.tenants)
      tenants[t.name] = await id(
        'insert into tenants (name, plan_id, hosting, seats, addons, city, renews, status) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id',
        [t.name, plans[t.plan], t.hosting, t.seats, t.plan === 'Enterprise' ? ['ai'] : [], t.city, t.renews, t.status],
      );
    const main = tenants['Samarth Infra Pvt Ltd'];
    for (const n of ['Samarth Infra Pvt Ltd', 'Greenfield Homes', 'Vastu Projects']) {
      roles[n] = await setUpCompany(db, tenants[n]);
      await openPeriods(db, tenants[n], 2026);
    }
    await c.query(`update periods set status = 'Closed', by_person = 'F. D''Souza' where tenant_id = $1 and to_date < '2026-12-01'`, [
      main,
    ]);
    const partners: Record<string, string> = {};
    const partner = async (kind: string, name: string, status = 'Verified', profile = {}) =>
      (partners[name] ??= await id('insert into partners (kind, name, status, profile) values ($1,$2,$3,$4) returning id', [
        kind,
        name,
        status,
        JSON.stringify(profile),
      ]));
    for (const s of rows.suppliers)
      await partner('supplier', s.name, s.verified === 'Verified' ? 'Verified' : 'New', {
        contact: s.contact,
        phone: s.phone,
        city: s.city,
      });
    for (const s of rows.verifications) await partner('supplier', s.name, s.status === 'Verified' ? 'Verified' : 'New', { city: s.city });
    await partner('contractor', 'Shree Masonry Works', 'Verified', { contact: 'Mahesh Salunkhe', phone: '9820002001', city: 'Pune' });

    // Load record types so that linked records come first.
    const order: string[] = [];
    const visit = (k: string) => {
      if (order.includes(k)) return;
      for (const f of resources[k].fields) if (f.ref && f.ref !== k) visit(f.ref);
      order.push(k);
    };
    Object.keys(resources).forEach(visit);
    const skip = new Set(['tenants', 'platformPlans', 'numbering', 'workflows', 'accounts', 'periods', 'messages']);
    const seen: Record<string, string> = {};
    let skipped = 0,
      loaded = 0;
    for (const [n, t] of Object.entries(tenants))
      for (const a of await q('select id, name from accounts where tenant_id = $1', [t])) {
        seen[`${t}/accounts/${a.name}`] = a.id;
        void n;
      }
    rows.workOrderItems = [
      ['Block masonry, 200 mm', 'WO-0087', 'm²', 6000, 290],
      ['Block masonry, 100 mm', 'WO-0087', 'm²', 5200, 195],
      ['Lintels and sill bands', 'WO-0087', 'm³', 86, 2150],
      ['Internal plaster', 'WO-0091', 'm²', 8900, 210],
      ['Reinforcement', 'WO-0079', 't', 905, 10200],
    ].map(([item, order, unit, qty, rate]) => ({ item, order, unit, qty, rate }));
    for (const x of [...rows.suppliers].filter((s) => s.name === 'Sahyadri Steel Traders'))
      for (const t of ['Greenfield Homes', 'Vastu Projects']) rows.suppliers.push({ ...x, _tenant: t });
    // Sample records are always older than anything added later, so new records come first in lists.
    const base = Date.now() - 864e5;
    for (const k of order) {
      if (skip.has(k)) continue;
      const r = resources[k];
      const list = rows[k] ?? [];
      for (const [n, row] of list.entries()) {
        const buyer = row._tenant ?? row.buyer ?? row.company;
        const tenant = buyer && tenants[buyer] ? tenants[buyer] : main;
        const v: Record<string, unknown> = { created_at: new Date(base - n * 60_000) };
        let ok = true;
        if (r.owner === 'tenant' || r.owner === 'tenant-billing') v.tenant_id = tenant;
        if (r.owner === 'shared') {
          if (tenants[row.company]) v.tenant_id = tenant;
          else v.partner_id = partners[row.company];
        }
        if (r.owner === 'partner') v.partner_id = partners[row.supplier ?? row.name] ?? partners['Shree Masonry Works'];
        if (k === 'gang') v.partner_id = partners['Shree Masonry Works'];
        if (k === 'listings') v.partner_id = partners[row.supplier] ?? (await partner('supplier', row.supplier));
        if (k === 'quotations') v.partner_id = partners[row.supplier];
        if (k === 'suppliers' || k === 'contractors') v.partner_id = partners[row.name] ?? null;
        for (const f of r.fields) {
          if (f.calc) continue;
          let x = row[f.key];
          if (f.type === 'status') {
            v.status = x;
            continue;
          }
          if (f.ref) {
            const hit = f.ref === 'workOrderItems' ? seen[`${tenant}/workOrderItems/${row.item}`] : seen[`${tenant}/${f.ref}/${x}`];
            if (!hit && f.required) ok = false;
            x = hit ?? null;
          }
          if (f.type === 'bool') x = k === 'drawings' && row.no === 'A-112';
          v[f.column!] = x === undefined ? null : x;
        }
        if (!ok) {
          skipped++;
          continue;
        }
        if (k === 'orders' && row.project?.startsWith('Riverside')) v.cost_code = 'CC-300';
        if (k === 'workOrders')
          v.cost_code = { 'WO-0087': 'CC-300', 'WO-0091': 'CC-400', 'WO-0079': 'CC-200', 'WO-0083': 'CC-500' }[row.no as string] ?? null;
        if (k === 'rfqs' && row.no === 'RFQ-0142') {
          v.project_id = seen[`${main}/projects/Riverside Heights, Tower B`];
          v.cost_code = 'CC-200';
        }
        const cols = Object.keys(v);
        const rid = await id(
          `insert into ${r.table} (${cols.map((x) => `"${x}"`).join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning id`,
          Object.values(v),
        );
        const label = row[r.label];
        if (label !== undefined) seen[`${tenant}/${k}/${label}`] ??= rid;
        loaded++;
      }
    }
    // Opening figures go through the ledgers, so every balance can be traced.
    for (const s of rows.stock) {
      const m = seen[`${main}/materials/${s.material}`],
        st = seen[`${main}/stores/${s.store}`];
      await q(
        `insert into stock_ledger (tenant_id, material_id, store_id, qty, source_type, source_id) values ($1,$2,$3,$4,'opening',gen_random_uuid())`,
        [main, m, st, s.onhand],
      );
      await q('update stock_balances set reserved = $3, reorder = $4 where material_id = $1 and store_id = $2', [
        m,
        st,
        s.reserved,
        s.reorder,
      ]);
    }
    for (const x of rows.costs)
      for (const kind of ['committed', 'actual'])
        await q(
          `insert into cost_entries (tenant_id, cost_code_id, kind, amount, source_type, source_id, source_label) values ($1,$2,$3,$4,'opening',gen_random_uuid(),'Opening figure')`,
          [main, seen[`${main}/costs/${x.code}`], kind, x[kind]],
        );
    const e = await id(
      `insert into journal_entries (tenant_id, entry_date, narration, source_type, source_id) values ($1,'2026-12-24','Opening balances','opening',gen_random_uuid()) returning id`,
      [main],
    );
    for (const x of rows.accounts)
      if (chart.some((y) => y[0] === x.code))
        await q('insert into journal_lines (tenant_id, entry_id, account_id, debit, credit) values ($1,$2,$3,$4,$5)', [
          main,
          e,
          seen[`${main}/accounts/${x.name}`],
          x.debit,
          x.credit,
        ]);
    await q(
      `update measurements set ra_bill_id = (select id from ra_bills where tenant_id = $1 and number = 'RA-0087-6') where tenant_id = $1 and number in ('ME-0212', 'ME-0213')`,
      [main],
    );
    for (const m of rows.messages)
      await q('insert into messages (tenant_id, client_id, contractor_id, sender, body, created_at) values ($1,$2,$3,$4,$5,$6)', [
        main,
        seen[`${main}/clients/${m.room}`] ?? null,
        seen[`${main}/contractors/${m.room}`] ?? null,
        m.from,
        m.text,
        `${m.date}T${m.time}:00+05:30`,
      ]);
    const marks: Record<string, string> = {
      'Ramesh Kale': 'PPPP',
      'Sunil Dhage': 'PPAP',
      'Anita Pawar': 'PPPP',
      'Vijay More': 'PPPP',
      'Ganesh Shinde': 'PAPP',
      'Imran Khan': 'PPPP',
      'Lata Jadhav': 'PPPP',
      'Suresh Gaikwad': 'PHPP',
      'Mahesh Salunkhe': 'PPPP',
      'Prakash Yadav': 'PPPP',
    };
    for (const [n, s] of Object.entries(marks))
      for (const [i, m] of [...s].entries())
        await q('insert into attendance (tenant_id, worker_id, site_id, work_date, mark, approved_at) values ($1,$2,$3,$4,$5,now())', [
          main,
          seen[`${main}/workers/${n}`],
          seen[`${main}/sites/Tower B site`],
          `2026-12-${21 + i}`,
          m,
        ]);
    // Continue numbering after the highest sample number.
    for (const [k, r] of Object.entries(resources)) {
      const no = r.fields.find((f) => f.key === 'no' && !f.calc);
      if (!no || r.owner !== 'tenant') continue;
      await q(
        `update number_series s set next = 1 + x.n from (select tenant_id, max(substring("${no.column}" from '^[A-Z]+-(\\d+)')::int) as n from ${r.table} group by tenant_id) x where x.tenant_id = s.tenant_id and s.resource = $1 and x.n is not null`,
        [k],
      );
    }

    const people: [string, string, string, string, string?, string[]?][] = [
      ['Nikhil Patil', 'nikhil@example.com', '9820010001', 'staff', 'Director'],
      [
        'Meera Joshi',
        'meera@example.com',
        '9820010002',
        'staff',
        'Project manager',
        ['Riverside Heights, Tower B', 'Kothrud clinic block'],
      ],
      [
        'A. Kulkarni',
        'kulkarni@example.com',
        '9820010003',
        'staff',
        'Site engineer',
        ['Riverside Heights, Tower B', 'Kothrud clinic block'],
      ],
      ['K. Shetty', 'shetty@example.com', '9820010004', 'staff', 'Purchase manager'],
      ['S. Patil', 'store@example.com', '9820010005', 'staff', 'Store keeper'],
      ["F. D'Souza", 'finance@example.com', '9820010006', 'staff', 'Accountant'],
      ['Q. Ansari', 'safety@example.com', '9820010007', 'staff', 'Safety officer'],
      ['Mahesh Salunkhe', 'mahesh@example.com', '9820010008', 'contractor'],
      ['V. Bhat', 'bhat@example.com', '9820010009', 'supplier'],
      ['Anil Rao', 'anil@example.com', '9820010010', 'client'],
      ['K. Bose', 'bose@example.com', '9820010011', 'platform'],
      ['L. Thomas', 'thomas@example.com', '9820010012', 'greenfield', 'Director'],
    ];
    for (const [name, email, phone, kind, role, projects] of people) {
      const u = await id(`insert into users (name, email, phone, password_hash) values ($1,$2,$3,$4) returning id`, [
        name,
        email,
        `+91${phone}`,
        hash,
      ]);
      const co = kind === 'greenfield' ? 'Greenfield Homes' : 'Samarth Infra Pvt Ltd';
      await q(
        'insert into memberships (user_id, scope, tenant_id, partner_id, client_id, role_id, project_ids) values ($1,$2,$3,$4,$5,$6,$7)',
        [
          u,
          kind === 'greenfield' ? 'staff' : kind,
          ['staff', 'greenfield', 'client'].includes(kind) ? tenants[co] : null,
          kind === 'contractor' ? partners['Shree Masonry Works'] : kind === 'supplier' ? partners['Sahyadri Steel Traders'] : null,
          kind === 'client' ? seen[`${main}/clients/Riverside Developers LLP`] : null,
          role ? roles[co][role] : null,
          projects?.map((p) => seen[`${main}/projects/${p}`]) ?? null,
        ],
      );
    }
    await c.query('commit');
    log(`Loaded ${loaded} sample records. ${skipped} were left out because they point to records of companies that are not in the sample.`);
    return people.map((p) => p[1]);
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Sample data is not loaded in production');
    process.exit(1);
  }
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) {
    console.error('Set MIGRATION_DATABASE_URL. See .env.example.');
    process.exit(1);
  }
  const password = process.env.SEED_PASSWORD ?? randomBytes(9).toString('base64url');
  await seed(url, password)
    .then((l) => console.log(`Sample accounts: ${l.join(', ')}\nPassword for all of them: ${password}`))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
