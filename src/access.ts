import type { Actor } from './db.js';
import { ApiError, denied } from './errors.js';
import type { Resource } from './registry/types.js';

/** Permission modules a company role can have, and the plan module that must be bought for each. */
export const modules: Record<string, string> = {
  projects: 'projects',
  dailyReports: 'projects',
  documents: 'projects',
  drawings: 'projects',
  messages: 'projects',
  workforce: 'workforce',
  attendance: 'workforce',
  inventory: 'inventory',
  requisitions: 'procurement',
  goodsReceipt: 'procurement',
  procurement: 'procurement',
  contractors: 'contractors',
  measurements: 'raBills',
  raBills: 'raBills',
  budget: 'budget',
  finance: 'core',
  payments: 'core',
  accounting: 'accounting',
  equipment: 'equipment',
  quality: 'quality',
  incidents: 'quality',
  ai: 'ai',
  clients: 'core',
  admin: 'core',
  support: 'core',
};
export const actions = ['view', 'create', 'edit', 'delete', 'submit', 'approve', 'export'] as const;
export type Action = (typeof actions)[number];

export const allowed = (a: Actor, module: string, action: Action) => a.scope === 'staff' && !!a.permissions.get(module)?.has(action);
export function requireModule(a: Actor, module: string) {
  const plan = modules[module] ?? 'core';
  if (a.scope === 'staff' && plan !== 'core' && a.modules && !a.modules.has(plan))
    throw new ApiError(403, 'not_in_plan', 'This module is not part of your plan');
}
export function requirePermission(a: Actor, module: string, action: Action) {
  if (a.scope !== 'staff') throw denied();
  if (a.trusted) return;
  requireModule(a, module);
  if (!allowed(a, module, action)) throw denied();
}
/** Checks a request on a record type, for company staff, portals and the platform team. */
export function requireAccess(a: Actor, r: Resource, action: Action) {
  if (a.scope === 'platform') {
    if (
      r.owner === 'platform' ||
      r.owner === 'tenant-billing' ||
      r.owner === 'shared' ||
      ['listings', 'verifications', 'disputes'].some((t) => r.table === t)
    )
      return;
    throw denied();
  }
  if (a.scope === 'staff') {
    if (r.table === 'listings' || r.table === 'marketplace_categories') {
      if (action === 'view') return requirePermission(a, 'procurement', 'view');
      throw denied();
    }
    if (r.owner === 'tenant-billing')
      return action === 'view'
        ? requirePermission(a, 'admin', 'view')
        : (() => {
            throw denied();
          })();
    if (r.owner === 'platform' || r.owner === 'partner') throw denied();
    return requirePermission(a, r.module, action);
  }
  const p = r.portal?.[a.scope];
  const letter = { view: 'r', export: 'r', create: 'c', submit: 'a', approve: 'a', edit: 'u', delete: 'd' }[action];
  if (!p || !p.can.includes(letter)) throw denied();
}
