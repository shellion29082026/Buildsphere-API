import { requirePermission } from '../access.js';
import { all, one, type Actor, type Db } from '../db.js';
import { ApiError, bad, fromDatabase } from '../errors.js';
import { audit, create, isId, read, step, update } from '../engine.js';
import { receiveGoods } from './buying.js';
import { today } from './shared.js';

export type Mark = { workerId: string; mark: 'P' | 'H' | 'A'; method?: 'manual' | 'qr' | 'gps' | 'selfie' };
/** Saves attendance for many workers. Approved days are left alone and reported back, never overwritten. */
export async function markAttendance(db: Db, a: Actor, date: string, marks: Mark[], capturedAt?: string) {
  requirePermission(a, 'attendance', 'create');
  if (date > today()) throw bad('Attendance cannot be marked for a future date', { date: 'In the future' });
  const people = await all(
    db,
    'select w.id, w.name, w.site_id, w.status, t.mark, t.approved_at, app.can_site(w.site_id) as ok from workers w left join attendance t on t.worker_id = w.id and t.work_date = $2 where w.id = any($1::uuid[])',
    [marks.map((m) => m.workerId), date],
  );
  const conflicts: { workerId: string; name: string; onServer: string; sent: string }[] = [];
  let saved = 0;
  for (const m of marks) {
    const w = people.find((p) => p.id === m.workerId);
    if (!w || !w.ok) throw bad('A worker was not found on your sites', { workerId: m.workerId });
    if (w.approved_at) {
      if (w.mark !== m.mark) conflicts.push({ workerId: w.id, name: w.name, onServer: w.mark, sent: m.mark });
      continue;
    }
    await db.query(
      `insert into attendance (tenant_id, worker_id, site_id, work_date, mark, method, captured_at, recorded_by) values ($1,$2,$3,$4,$5,$6,coalesce($7::timestamptz, now()),$8) on conflict (worker_id, work_date) do update set mark = excluded.mark, method = excluded.method, captured_at = excluded.captured_at, recorded_by = excluded.recorded_by`,
      [a.tenantId, w.id, w.site_id, date, m.mark, m.method ?? 'manual', capturedAt ?? null, a.userId],
    );
    saved++;
  }
  await audit(db, a, 'Marked attendance', 'attendance', undefined, { label: date, after: { saved, conflicts: conflicts.length } });
  return { saved, conflicts };
}
export async function muster(db: Db, a: Actor, from: string, to: string, siteId?: string) {
  requirePermission(a, 'attendance', 'view');
  return all(
    db,
    `select w.id as "workerId", w.name, w.trade, w.employer, w.wage, coalesce(jsonb_object_agg(t.work_date, t.mark) filter (where t.id is not null), '{}') as marks, coalesce(sum(case t.mark when 'P' then 1 when 'H' then 0.5 else 0 end), 0) as days, round(coalesce(sum(case t.mark when 'P' then 1 when 'H' then 0.5 else 0 end), 0) * w.wage, 2) as earned, coalesce(bool_and(t.approved_at is not null), false) as approved from workers w left join attendance t on t.worker_id = w.id and t.work_date between $1 and $2 where w.status = 'Active' and ($3::uuid is null or w.site_id = $3) group by w.id order by w.name`,
    [from, to, siteId ?? null],
  );
}
export async function approveAttendance(db: Db, a: Actor, siteId: string, from: string, to: string) {
  requirePermission(a, 'attendance', 'approve');
  const r = await db.query(
    'update attendance set approved_at = now(), approved_by = $4 where site_id = $1 and work_date between $2 and $3 and approved_at is null',
    [siteId, from, to, a.userId],
  );
  await audit(db, a, 'Approved attendance', 'attendance', undefined, { label: `${from} to ${to}`, after: { days: r.rowCount } });
  return { approved: r.rowCount };
}

export type SyncEntry = { clientId: string; kind: string; title: string; at: string; values: Record<string, string> };
type Site = { id: string; name: string; project: string; projectId: string };
type Made = { resource: string; id: string };
const num = (v: string | undefined, label: string) => {
  const n = Number(v ?? '');
  if (!v?.trim() || !Number.isFinite(n)) throw bad(`${label} is not a number`);
  return n;
};
/** How each kind of phone entry becomes a real record. Kinds that are not listed are kept as sent. */
const makers: Record<string, (db: Db, a: Actor, e: SyncEntry, day: string, site: Site) => Promise<Made>> = {
  Issue: async (db, a, e, day, site) => {
    const r = await create(db, a, 'issues', {
      title: e.title,
      projectId: site.projectId,
      kind: 'Issue',
      impact: e.values.Impact ?? 'Medium',
      owner: a.name,
      raised: day,
    });
    return { resource: 'issues', id: r.id };
  },
  Incident: async (db, a, e, day, site) => {
    const r = await create(db, a, 'incidents', {
      title: e.values['What happened']?.slice(0, 300) ?? e.title,
      kind: e.title.split(',')[0],
      siteId: site.id,
      place: e.title.split(',').slice(1).join(',').trim() || site.name,
      when: day,
      hurt: e.values['Anyone hurt'] === 'Yes' ? 1 : 0,
      owner: 'Safety officer',
    });
    return { resource: 'incidents', id: r.id };
  },
  'Material request': async (db, a, e, _day, site) => {
    const m = await read(db, a, 'materials', e.values.materialId ?? '');
    const qty = num(e.values.qty, 'Quantity');
    const r = await create(db, a, 'requisitions', {
      materialId: m.id,
      qty,
      unit: m.unit,
      projectId: site.projectId,
      needed: e.values.needed,
      amount: qty * m.rate,
      code: e.values.code || 'Not set',
      by: a.name,
      reason: [e.values['Used for'], e.values.Reason].filter(Boolean).join('. '),
    });
    return { resource: 'requisitions', id: r.id };
  },
  'Material used': async (db, a, e, day) => {
    const m = await read(db, a, 'materials', e.values.materialId ?? '');
    const used = num(e.values.used, 'Used'),
      wasted = num(e.values.wasted || '0', 'Wasted');
    const move = (kind: string, qty: number) =>
      create(db, a, 'moves', {
        kind,
        date: day,
        materialId: m.id,
        storeId: e.values.storeId,
        other: e.values.Where || 'Site',
        qty,
        unit: m.unit,
        by: a.name,
      });
    const made = [];
    if (used > 0) made.push(await move('Issue', used));
    if (wasted > 0) made.push(await move('Damage', wasted));
    if (!made.length) throw bad('Enter a quantity');
    return { resource: 'moves', id: made[0].id };
  },
  'Daily report': async (db, a, e, day, site) => {
    const r = await create(db, a, 'dailyReports', {
      date: day,
      siteId: site.id,
      by: a.name,
      weather: e.values.Weather,
      present: num(e.values.present, 'Present'),
      work: e.values.Note,
      material: e.values.material || 'None recorded',
      issues: num(e.values.issues || '0', 'Issues'),
    });
    return { resource: 'dailyReports', id: r.id };
  },
  Leave: async (db, a, e) => {
    // Everyone may ask for their own leave, whatever else their role allows.
    const r = await create(db, { ...a, trusted: true }, 'leaves', {
      who: a.name,
      kind: e.title.split(' ')[0],
      from: e.values.from,
      to: e.values.to,
      days: num(e.values.days, 'Days'),
      reason: e.values.Reason,
    });
    return { resource: 'leaves', id: r.id };
  },
  'Goods receipt': async (db, a, e, day) => {
    const r = await receiveGoods(db, a, {
      orderId: e.values.orderId ?? '',
      storeId: e.values.storeId ?? '',
      accepted: num(e.values.accepted, 'Accepted'),
      rejected: num(e.values.rejected || '0', 'Rejected'),
      reason: e.values.Reason,
      vehicle: e.values.Vehicle ?? '',
      date: day,
    });
    return { resource: 'grns', id: r.id };
  },
  'Task progress': async (db, a, e) => {
    const t = await update(db, a, 'tasks', e.values.taskId ?? '', { done: num(e.values.done, 'Done') });
    const want = e.values.Blocker && e.values.Blocker !== 'None' ? 'Blocked' : t.done >= 100 ? 'Done' : 'In progress';
    if (t.status !== want) {
      if (t.status !== 'In progress') await step(db, a, 'tasks', t.id, { to: 'In progress' });
      if (want !== 'In progress') await step(db, a, 'tasks', t.id, { to: want, reason: e.values.Blocker });
    }
    return { resource: 'tasks', id: t.id };
  },
  Equipment: async (db, a, e, day) => {
    const m = await read(db, a, 'equipment', e.values.machineId ?? '');
    const hours = num(e.values.Hours || '0', 'Hours'),
      idle = num(e.values.Idle || '0', 'Idle');
    let made: Made | undefined;
    if (hours + idle > 0) {
      const last = await one(db, 'select max(end_value) as n from meter_logs where machine_id = $1', [m.id]);
      const start = (last?.n ?? m.hours) as number;
      const r = await create(db, a, 'meterLogs', {
        machineId: m.id,
        date: day,
        start,
        end: start + hours,
        hours,
        fuel: num(e.values.fuel || '0', 'Fuel'),
        idle,
        by: a.name,
      });
      made = { resource: 'meterLogs', id: r.id };
    }
    if (e.values.Fault && e.values.Fault !== 'None') {
      const r = await create(db, a, 'breakdowns', { machineId: m.id, when: day, fault: e.values.Fault, down: 0, parts: 0, by: a.name });
      made = { resource: 'breakdowns', id: r.id };
    }
    if (!made) throw bad('Enter the hours or a fault');
    return made;
  },
  Measurement: async (db, a, e, day) => {
    const o = await read(db, a, 'workOrders', e.values.orderId ?? '');
    const r = await create(db, a, 'measurements', {
      orderId: o.id,
      contractorId: o.contractorId,
      item: e.values.Item,
      place: e.title,
      claimed: num(e.values.claimed, 'Quantity'),
      accepted: 0,
      unit: e.values.unit,
      date: day,
      by: a.name,
    });
    return { resource: 'measurements', id: r.id };
  },
  Photos: async (db, a, e, day, site) => {
    const r = await create(db, a, 'documents', {
      name: e.title,
      kind: 'Photo',
      projectId: site.projectId,
      rev: '1',
      by: a.name,
      date: day,
      size: `${e.values.count || '1'} photos`,
      access: 'Project team',
    });
    return { resource: 'documents', id: r.id };
  },
  'Attendance correction': async (db, a, e) => {
    const r = await create(db, a, 'attendanceFixes', {
      workerId: e.values.workerId,
      date: e.values.date,
      was: e.values.was,
      wants: e.values.wants,
      reason: e.values.Reason || 'Sent from the phone',
      by: a.name,
    });
    return { resource: 'attendanceFixes', id: r.id };
  },
  Safety: async (db, a, e, day, site) => {
    const marks = Object.values(e.values).filter((v) => v === 'Pass' || v === 'Fail');
    const r = await create(db, a, 'safetyChecks', {
      list: e.title,
      siteId: site.id,
      date: day,
      by: a.name,
      ok: marks.filter((v) => v === 'Pass').length,
      total: marks.length,
      note: e.values.Findings,
    });
    return { resource: 'safetyChecks', id: r.id };
  },
  Inspection: async (db, a, e, day, site) => {
    const marks = Object.values(e.values).filter((v) => v === 'Pass' || v === 'Fail');
    const r = await create(db, a, 'inspections', {
      what: e.title,
      plan: e.values.plan || 'Site checklist',
      projectId: site.projectId,
      place: e.values.place || site.name,
      asked: day,
      by: a.name,
      passed: marks.filter((v) => v === 'Pass').length,
      total: marks.length,
      note: e.values.Findings,
    });
    return { resource: 'inspections', id: r.id };
  },
};
const needsSite = new Set(['Issue', 'Incident', 'Material request', 'Daily report', 'Safety', 'Inspection', 'Photos']);
/**
 * Receives what the phone saved while offline. Each entry is kept exactly as sent, and sending it again changes nothing.
 * An entry that breaks a rule is kept too, with the reason, so the phone can show it.
 */
export async function sync(db: Db, a: Actor, entries: SyncEntry[]) {
  if (a.scope !== 'staff') throw new ApiError(403, 'forbidden', 'Only company staff can send site entries');
  const out = [];
  for (const e of entries) {
    const old = await one(
      db,
      `select result, detail, resource, record_id as "recordId" from mobile_entries where user_id = $1 and client_id = $2`,
      [a.userId, e.clientId],
    );
    if (old) {
      out.push({ clientId: e.clientId, repeated: true, ...old });
      continue;
    }
    let result = 'stored',
      detail: string | null = null,
      resource: string | null = null,
      recordId: string | null = null,
      conflicts: { workerId: string; name: string; onServer: string; sent: string }[] = [];
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(e.at));
    await db.query('savepoint entry');
    try {
      const site = isId(e.values.siteId)
        ? await one<Site>(
            db,
            'select s.id, s.name, p.name as project, p.id as "projectId" from sites s join projects p on p.id = s.project_id where s.id = $1',
            [e.values.siteId],
          )
        : undefined;
      if (e.kind === 'Labour attendance') {
        const names = Object.entries(e.values).filter(([, m]) => ['P', 'H', 'A'].includes(m));
        const w = await all(
          db,
          `select id, name from workers where status = 'Active' and (name = any($1) or id::text = any($1)) and ($2::uuid is null or site_id = $2)`,
          [names.map(([n]) => n), site?.id ?? null],
        );
        const marks = names.flatMap(([n, m]) => {
          const hit = w.filter((x) => x.name === n || x.id === n);
          return hit.length === 1 ? [{ workerId: hit[0].id, mark: m as Mark['mark'] }] : [];
        });
        const r = await markAttendance(db, a, day, marks, e.at);
        const unknown = names.length - marks.length;
        conflicts = r.conflicts;
        result = r.conflicts.length ? 'conflict' : 'applied';
        resource = 'attendance';
        detail =
          [
            r.conflicts.length && `${r.conflicts.map((c) => c.name).join(', ')}: the approved entry was kept`,
            unknown && `${unknown} names were not found`,
          ]
            .filter(Boolean)
            .join('. ') || null;
      } else if (Object.hasOwn(makers, e.kind) && (site || !needsSite.has(e.kind))) {
        const made = await makers[e.kind](db, a, e, day, site!);
        result = 'applied';
        resource = made.resource;
        recordId = made.id;
      }
      await db.query('release savepoint entry');
    } catch (x) {
      const known = x instanceof ApiError ? x : fromDatabase(x);
      if (!known) throw x;
      await db.query('rollback to savepoint entry');
      result = 'stored';
      resource = null;
      detail = known.message;
    }
    await db.query(
      'insert into mobile_entries (tenant_id, user_id, client_id, kind, title, "values", captured_at, result, detail, resource, record_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [a.tenantId, a.userId, e.clientId, e.kind, e.title, JSON.stringify(e.values), e.at, result, detail, resource, recordId],
    );
    out.push({
      clientId: e.clientId,
      repeated: false,
      result,
      detail,
      resource,
      recordId,
      ...(conflicts.length && { conflicts, date: day }),
    });
  }
  return { entries: out };
}
