import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { requireAccess } from '../access.js';
import { all, asCompany, one, type Actor, type Db } from '../db.js';
import { ApiError, bad, denied, missing } from '../errors.js';
import { audit, get, isId, read } from '../engine.js';

const kinds: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 5).toString() === '%PDF-',
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  'text/csv': (b) => !b.includes(0),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': (b) => b.subarray(0, 2).toString() === 'PK',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b) => b.subarray(0, 2).toString() === 'PK',
};
const company = async (db: Db, a: Actor, resource: string, id: string) =>
  a.tenantId ??
  (get(resource).owner === 'tenant'
    ? ((await one(db, `select tenant_id from ${get(resource).table} where id = $1`, [id]))?.tenant_id as string)
    : undefined);
export async function upload(db: Db, a: Actor, i: { resource: string; recordId: string; name: string; mime: string; data: Buffer }) {
  const row = await read(db, a, i.resource, i.recordId);
  const r = get(i.resource);
  // Suppliers add their business documents to their own verification.
  let ok = a.scope === 'supplier' && i.resource === 'verifications';
  for (const x of ['edit', 'create'] as const) {
    try {
      requireAccess(a, r, x);
      ok = true;
    } catch {
      /* try the next */
    }
  }
  if (!ok) throw denied();
  if (!i.data.length) throw bad('The file is empty');
  if (i.data.length > config.maxFileBytes) throw new ApiError(413, 'too_large', 'The file is larger than 4 MB');
  if (!Object.hasOwn(kinds, i.mime) || !kinds[i.mime](i.data))
    throw new ApiError(415, 'file_type', 'Send a PDF, PNG, JPEG, WebP, CSV, Excel or Word file');
  const name = i.name.replace(/[\u0000-\u001f/\\"<>|:*?]/g, '_').slice(0, 150) || 'file';
  const t = await company(db, a, i.resource, row.id);
  const sha = createHash('sha256').update(i.data).digest('hex');
  if (t)
    await asCompany(db, a, t, async () => {
      const u = await one(
        db,
        'select coalesce((select sum(size) from files where tenant_id = $1), 0) as used, p.storage * 1024 * 1024 * 1024 as most from tenants t join platform_plans p on p.id = t.plan_id where t.id = $1',
        [t],
      );
      if (u!.used + i.data.length > u!.most) throw new ApiError(403, 'plan_limit', 'Your storage is full');
    });
  const save = () =>
    one(
      db,
      `insert into files (tenant_id, partner_id, resource, record_id, name, mime, size, sha256, data, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id, name, mime, size, created_at as "createdAt"`,
      [t ?? null, t ? null : (a.partnerId ?? null), i.resource, row.id, name, i.mime, i.data.length, sha, i.data, a.userId],
    );
  const f = t ? await asCompany(db, a, t, save) : await save();
  await audit(db, a, 'Added a file', i.resource, { ...row, tenantId: t }, { note: name });
  return f;
}
export async function listFiles(db: Db, a: Actor, resource: string, id: string) {
  const row = await read(db, a, resource, id);
  const t = await company(db, a, resource, row.id);
  const go = () =>
    all(
      db,
      'select id, name, mime, size, created_at as "createdAt" from files where resource = $1 and record_id = $2 order by created_at desc',
      [resource, row.id],
    );
  return t ? asCompany(db, a, t, go) : go();
}
export async function download(db: Db, a: Actor, resource: string, recordId: string, id: string) {
  const row = await read(db, a, resource, recordId);
  if (!isId(id)) throw missing('File');
  const t = await company(db, a, resource, row.id);
  const go = () => one(db, 'select name, mime, data from files where id = $1 and resource = $2 and record_id = $3', [id, resource, row.id]);
  const f = t ? await asCompany(db, a, t, go) : await go();
  if (!f) throw missing('File');
  await audit(db, a, 'Downloaded a file', resource, { ...row, tenantId: t }, { note: f.name });
  return f as { name: string; mime: string; data: Buffer };
}
