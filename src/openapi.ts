import { kebab, cap, passThrough, hooks } from './engine.js';
import { resources } from './registry/resources.js';
import type { Field } from './registry/types.js';

const json = (schema: object) => ({ content: { 'application/json': { schema } } });
const ref = (n: string) => ({ $ref: `#/components/schemas/${n}` });
const type = (f: Field): object =>
  ({
    money: { type: 'number' },
    num: { type: 'number' },
    pct: { type: 'number', minimum: 0, maximum: 100 },
    date: { type: 'string', format: 'date' },
    bool: { type: 'boolean' },
  })[f.type as 'num'] ?? { type: 'string' };
/** Built from the registry, so it cannot drift from what the API accepts. */
export function openapi() {
  const paths: Record<string, any> = {};
  const schemas: Record<string, any> = {
    Error: {
      type: 'object',
      properties: {
        error: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            message: { type: 'string' },
            fields: { type: 'object', additionalProperties: { type: 'string' } },
            requestId: { type: 'string' },
          },
        },
      },
    },
  };
  const fail = { default: { description: 'Refused or failed', ...json(ref('Error')) } };
  const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
  for (const [k, r] of Object.entries(resources)) {
    const p = `/${kebab(k)}`,
      N = cap(k),
      tags = [r.module];
    const write = r.fields.filter((f) => !f.calc && f.type !== 'status');
    schemas[N] = {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        ...Object.fromEntries(
          r.fields.flatMap((f) => [
            [
              f.key,
              {
                ...type(f),
                description: f.label,
                ...(f.calc && { readOnly: true }),
                ...(f.type === 'status' && { enum: r.status!.values, readOnly: true }),
              },
            ],
            ...(f.type === 'ref' ? [[f.key + 'Id', { type: 'string', format: 'uuid' }]] : []),
          ]),
        ),
        version: { type: 'integer' },
        steps: { type: 'array', items: { type: 'object' }, readOnly: true },
      },
    };
    schemas[N + 'Input'] = {
      type: 'object',
      required: write.filter((f) => f.required && f.type !== 'ref' && f.key !== 'no').map((f) => f.key),
      properties: Object.fromEntries(
        write.flatMap((f) => [
          [f.key, { ...type(f), description: f.type === 'ref' ? `${f.label}, by name. Or send ${f.key}Id.` : f.label }],
          ...(f.type === 'ref' ? [[f.key + 'Id', { type: 'string', format: 'uuid' }]] : []),
        ]),
      ),
    };
    paths[p] = {
      get: {
        tags,
        summary: `List ${r.one} records`,
        parameters: [
          ...['q', 'sort', 'limit', 'offset', 'format'].map((name) => ({ name, in: 'query', schema: { type: 'string' } })),
          ...r.fields.map((f) => ({
            name: f.key,
            in: 'query',
            description: 'Exact match. Separate several values with commas.',
            schema: { type: 'string' },
          })),
        ],
        responses: {
          200: {
            description: 'Found',
            ...json({
              type: 'object',
              properties: {
                data: { type: 'array', items: ref(N) },
                total: { type: 'integer' },
                limit: { type: 'integer' },
                offset: { type: 'integer' },
              },
            }),
          },
          ...fail,
        },
      },
    };
    if (!hooks[k]?.noCreate)
      paths[p].post = {
        tags,
        summary: `Add a ${r.one}`,
        requestBody: json(ref(N + 'Input')),
        responses: { 201: { description: 'Added', ...json(ref(N)) }, ...fail },
      };
    paths[`${p}/{id}`] = {
      parameters: [idParam],
      get: { tags, summary: `Read a ${r.one}`, responses: { 200: { description: 'Found', ...json(ref(N)) }, ...fail } },
      ...(!hooks[k]?.noEdit && {
        patch: {
          tags,
          summary: `Change a ${r.one}. Send version to avoid overwriting someone else's change.`,
          requestBody: json(ref(N + 'Input')),
          responses: { 200: { description: 'Changed', ...json(ref(N)) }, ...fail },
        },
      }),
      delete: { tags, summary: `Delete a ${r.one}`, responses: { 204: { description: 'Deleted' }, ...fail } },
    };
    if (r.status)
      paths[`${p}/{id}/steps`] = {
        parameters: [idParam],
        post: {
          tags,
          summary: `Move a ${r.one} to its next status`,
          requestBody: json({
            type: 'object',
            required: ['to'],
            properties: {
              to: { type: 'string', enum: [...new Set(Object.values(r.status.flow).flatMap((s) => s.map((x) => x.to)))] },
              reason: { type: 'string' },
            },
          }),
          responses: { 200: { description: 'Moved', ...json(ref(N)) }, ...fail },
        },
      };
  }
  const extra: [string, string, string, string][] = [
    ['post', '/auth/login', 'Sign in', 'Sign in with email or mobile number'],
    ['post', '/auth/code', 'Sign in', 'Ask for a one-time code'],
    ['post', '/auth/code/verify', 'Sign in', 'Sign in with a one-time code'],
    ['post', '/auth/refresh', 'Sign in', 'Get new tokens'],
    ['post', '/auth/logout', 'Sign in', 'Sign out'],
    ['post', '/auth/switch', 'Sign in', 'Change company or portal'],
    ['post', '/auth/register', 'Sign in', 'Register a contractor or supplier'],
    ['post', '/auth/password/forgot', 'Sign in', 'Ask for a reset link'],
    ['post', '/auth/password/reset', 'Sign in', 'Set a new password'],
    ['post', '/auth/invitation/accept', 'Sign in', 'Join a company'],
    ['get', '/me', 'Sign in', 'Who is signed in and what they can do'],
    ['get', '/rfqs/{id}/comparison', 'procurement', 'Compare quotations'],
    ['post', '/quotations/{id}/order', 'procurement', 'Create a purchase order from a quotation'],
    ['post', '/goods-receipts', 'goodsReceipt', 'Receive a delivery'],
    ['get', '/supplier-invoices/{id}/match', 'procurement', 'Match order, receipt and invoice'],
    ['get', '/requisitions/{id}/checks', 'requisitions', 'Stock and budget check'],
    ['post', '/ra-bills', 'raBills', 'Create an RA bill from accepted measurements'],
    ['get', '/stock', 'inventory', 'Stock on hand'],
    ['patch', '/stock/{id}', 'inventory', 'Change reserved or reorder level'],
    ['get', '/stock/ledger', 'inventory', 'Stock ledger of a material'],
    ['post', '/client-invoices/{id}/payments', 'payments', 'Record money received'],
    ['post', '/contractors/{id}/login', 'contractors', 'Connect a contractor to its own login'],
    ['delete', '/contractors/{id}/login', 'contractors', 'Disconnect a contractor from its login'],
    ['post', '/suppliers/{id}/login', 'suppliers', 'Connect a supplier to its own login'],
    ['delete', '/suppliers/{id}/login', 'suppliers', 'Disconnect a supplier from its login'],
    ['post', '/leads/{id}/convert', 'clients', 'Turn a won lead into a client'],
    ['post', '/attendance', 'attendance', 'Mark attendance'],
    ['get', '/attendance', 'attendance', 'Muster roll'],
    ['post', '/attendance/approve', 'attendance', 'Approve attendance'],
    ['post', '/sync', 'mobile', 'Send entries saved offline'],
    ['get', '/dashboard', 'reports', 'Company dashboard'],
    ['get', '/approvals', 'reports', 'Everything waiting for me'],
    ['get', '/reports/{name}', 'reports', 'trial-balance, profit-and-loss or balance-sheet'],
    ['get', '/reports/cost-variance', 'reports', 'Budget against cost'],
    ['get', '/contractor-ledger', 'raBills', 'Contractor ledger'],
    ['get', '/earnings', 'procurement', 'Supplier earnings'],
    ['get', '/notifications', 'reports', 'My notifications'],
    ['post', '/notifications/read', 'reports', 'Mark as read'],
    ['get', '/audit', 'admin', 'Audit log'],
    ['get', '/users', 'admin', 'People'],
    ['post', '/users/invite', 'admin', 'Invite a person'],
    ['patch', '/users/{id}', 'admin', 'Change access'],
    ['get', '/roles', 'admin', 'Roles and permissions'],
    ['post', '/roles', 'admin', 'Add a role'],
    ['put', '/roles/{id}', 'admin', 'Change a role'],
    ['get', '/workflows/{id}/approvers', 'admin', 'Approval steps'],
    ['put', '/workflows/{id}/approvers', 'admin', 'Change approval steps'],
    ['get', '/settings/{key}', 'admin', 'Read a setting'],
    ['put', '/settings/{key}', 'admin', 'Save a setting'],
    ['post', '/platform/companies', 'platform', 'Create a company'],
    ['get', '/platform/plans/{id}/modules', 'platform', 'Modules in a plan'],
    ['put', '/platform/plans/{id}/modules', 'platform', 'Change modules in a plan'],
    ['get', '/{type}/{id}/history', 'records', 'History and comments'],
    ['post', '/{type}/{id}/comments', 'records', 'Add a comment'],
    ['get', '/{type}/{id}/files', 'records', 'Files on a record'],
    ['post', '/{type}/{id}/files', 'records', 'Add a file (raw body, up to 4 MB)'],
    ['get', '/{type}/{id}/files/{file}', 'records', 'Download a file'],
  ];
  for (const [m, p, tag, summary] of extra)
    (paths[p] ??= {})[m] = {
      tags: [tag],
      summary,
      parameters: [...p.matchAll(/\{(\w+)\}/g)].map((x) => ({ name: x[1], in: 'path', required: true, schema: { type: 'string' } })),
      ...(tag === 'Sign in' && m === 'post' && !['/auth/logout', '/auth/switch'].includes(p) ? { security: [] } : {}),
      ...(m !== 'get' && { requestBody: json({ type: 'object' }) }),
      responses: { 200: { description: 'Done' }, ...fail },
    };
  schemas.PurchaseOrderExtras = { type: 'object', description: `Extra inputs some records accept: ${[...passThrough].join(', ')}` };
  return {
    openapi: '3.1.0',
    info: {
      title: 'BuildSphere API',
      version: '0.1.0',
      description:
        'Records can be linked by id (projectId) or by name (project). Add an Idempotency-Key header to a POST to make retries safe.',
    },
    servers: [{ url: '/api/v1' }],
    security: [{ bearer: [] }],
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } }, schemas },
    paths,
  };
}
