export type FieldType = 'text' | 'option' | 'long' | 'money' | 'num' | 'pct' | 'date' | 'bool' | 'status' | 'ref';
export type Field = {
  key: string;
  label: string;
  type: FieldType;
  column?: string;
  ref?: string;
  required?: boolean;
  negative?: boolean;
  calc?: string;
};
export type Step = { label: string; to: string; reason?: boolean };
export type Scope = 'staff' | 'contractor' | 'supplier' | 'client' | 'platform';
/** What a portal may do: r read, c create, u update, a take a status step, d delete. */
export type PortalAccess = { by: string; can: string; only?: string; hide?: string[] };
export type Resource = {
  module: string;
  table: string;
  one: string;
  owner: string;
  label: string;
  portal?: Partial<Record<string, PortalAccess>>;
  fields: Field[];
  status?: {
    values: string[];
    start: string;
    flow: Record<string, Step[]>;
    /** Set when the status depends on a date, such as an invoice that becomes overdue. */ sql?: string;
  };
};
