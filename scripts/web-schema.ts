import { readFileSync, writeFileSync } from 'node:fs';
import { modules } from '../src/access.js';
import { resources } from '../src/registry/resources.js';

/**
 * Writes the web portals' record definitions from the API's own, so both sides always use the same fields.
 * Run it after changing src/registry/resources.ts. Suggested choices that are already in the web file are kept.
 */
const file = process.argv[2] ?? '../web/packages/data/src/schema.ts';
const old = readFileSync(file, 'utf8');
const before = new Function(
  `return ${old
    .slice(old.indexOf('defs: Record<string, EntityDef> = ') + 34)
    .trim()
    .replace(/;$/, '')}`,
)();
const defs = Object.fromEntries(
  Object.entries(resources).map(([key, r]) => [
    key,
    {
      one: r.one,
      label: r.label,
      module: r.module,
      owner: r.owner,
      ...(r.portal && { portal: Object.fromEntries(Object.entries(r.portal).map(([s, p]) => [s, p!.can])) }),
      fields: r.fields.map((f) => {
        const was = before[key]?.fields.find((x: { key: string }) => x.key === f.key);
        return {
          key: f.key,
          label: f.label,
          type: f.type,
          ...(f.required && { req: true }),
          ...(f.calc && { calc: true }),
          ...(f.ref && { ref: f.ref }),
          ...(was?.options && { options: was.options }),
          ...(f.negative && { negative: true }),
          ...(was?.strict && { strict: true }),
        };
      }),
      ...(r.status && { statuses: r.status.values }),
    },
  ]),
);
writeFileSync(
  file,
  `${old.slice(0, old.indexOf('export const planModule'))}export const planModule: Record<string, string> = ${JSON.stringify(modules)};\nexport const defs: Record<string, EntityDef> = ${JSON.stringify(defs)};\n`,
);
console.log(`Wrote ${Object.keys(defs).length} record types to ${file}`);
