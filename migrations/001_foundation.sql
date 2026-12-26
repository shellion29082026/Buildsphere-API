-- Foundation: companies, people, sign-in, roles, settings, files, audit.
create extension if not exists pgcrypto;

-- The API signs in to PostgreSQL as a login that belongs to this role. It owns nothing, so row-level security always applies to it.
do $$ begin create role buildsphere_app nologin; exception when duplicate_object then null; end $$;

create schema app;

-- Who is asking. The API sets these at the start of every transaction.
create function app.ctx(k text) returns text language sql stable as $$ select nullif(current_setting('app.' || k, true), '') $$;
create function app.scope() returns text language sql stable as $$ select coalesce(app.ctx('scope'), 'none') $$;
create function app.user_id() returns uuid language sql stable as $$ select app.ctx('user_id')::uuid $$;
create function app.tenant_id() returns uuid language sql stable as $$ select app.ctx('tenant_id')::uuid $$;
create function app.partner_id() returns uuid language sql stable as $$ select app.ctx('partner_id')::uuid $$;
create function app.client_id() returns uuid language sql stable as $$ select app.ctx('client_id')::uuid $$;
create function app.can_project(p uuid) returns boolean language sql stable as $$ select p is null or app.ctx('project_ids') is null or p = any (string_to_array(app.ctx('project_ids'), ',')::uuid[]) $$;

create table platform_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  monthly numeric(18,2) not null check (monthly >= 0),
  yearly numeric(18,2) not null check (yearly >= 0),
  users numeric(18,4) not null check (users >= 0),
  projects numeric(18,4) not null check (projects >= 0),
  storage numeric(18,4) not null check (storage >= 0),
  support text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
-- Modules in each plan: included, or sold as a paid add-on.
create table plan_modules (plan_id uuid not null references platform_plans(id) on delete cascade, module text not null, access text not null check (access in ('included', 'addon')), primary key (plan_id, module));

create table tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  plan_id uuid not null references platform_plans(id),
  hosting text not null default 'Shared' check (hosting in ('Shared', 'Dedicated')),
  seats numeric(18,4) not null default 10 check (seats >= 0),
  addons text[] not null default '{}',
  city text not null default '',
  time_zone text not null default 'Asia/Kolkata',
  currency text not null default 'INR',
  renews date not null default current_date + 14,
  status text not null default 'Trial' check (status in ('Active', 'Trial', 'Suspended', 'Payment failed')),
  version integer not null default 1,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid
);
create index on tenants (plan_id);

-- A contractor or supplier business. It exists once and can work with many companies.
create table partners (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('contractor', 'supplier')),
  name text not null,
  status text not null default 'New' check (status in ('New', 'Verified', 'Blocked')),
  profile jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (kind, name)
);

create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  password_hash text,
  mfa boolean not null default false,
  status text not null default 'Active' check (status in ('Invited', 'Active', 'Inactive')),
  failed_tries integer not null default 0,
  locked_until timestamptz,
  last_active timestamptz,
  created_at timestamptz not null default now(),
  check (email is not null or phone is not null)
);
create unique index users_email on users (lower(email));
create unique index users_phone on users (phone);

create table roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  approve_limit numeric(18,2) not null default 0 check (approve_limit >= 0),
  offline boolean not null default false,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_at timestamptz not null default now(),
  unique (tenant_id, name), unique (tenant_id, id)
);
create table role_permissions (role_id uuid not null references roles(id) on delete cascade, module text not null, actions text[] not null, primary key (role_id, module));

-- One person can belong to several companies and portals.
create table memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  scope text not null check (scope in ('staff', 'contractor', 'supplier', 'client', 'platform')),
  tenant_id uuid references tenants(id),
  partner_id uuid references partners(id),
  client_id uuid,
  role_id uuid,
  project_ids uuid[], -- null means every project
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, role_id) references roles (tenant_id, id),
  check (case scope
    when 'staff' then tenant_id is not null and role_id is not null and partner_id is null and client_id is null
    when 'client' then tenant_id is not null and client_id is not null and role_id is null and partner_id is null
    when 'platform' then tenant_id is null and partner_id is null and client_id is null
    else partner_id is not null and tenant_id is null and client_id is null end)
);
create unique index memberships_staff on memberships (user_id, tenant_id) where scope = 'staff';
create index on memberships (tenant_id);
create index on memberships (partner_id);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  family uuid not null,
  user_id uuid not null references users(id),
  membership_id uuid references memberships(id),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz
);
create index on sessions (family);
create index on sessions (user_id);
create table login_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  purpose text not null check (purpose in ('login', 'reset', 'invite')),
  code_hash text not null,
  tries integer not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index on login_codes (user_id, purpose);
create table rate_limits (key text not null, window_start timestamptz not null, hits integer not null default 1, primary key (key, window_start));
-- Messages waiting for an email, SMS or push provider.
create table outbox (id uuid primary key default gen_random_uuid(), channel text not null check (channel in ('email', 'sms', 'push')), recipient text not null, subject text not null, body text not null, status text not null default 'Waiting' check (status in ('Waiting', 'Sent', 'Failed')), tries integer not null default 0, created_at timestamptz not null default now(), sent_at timestamptz);

create table tenant_settings (tenant_id uuid not null references tenants(id), key text not null, value jsonb not null, updated_at timestamptz not null default now(), primary key (tenant_id, key));
create table user_settings (user_id uuid not null references users(id), key text not null, value jsonb not null, updated_at timestamptz not null default now(), primary key (user_id, key));

create table number_series (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  resource text not null,
  doc text not null,
  prefix text not null,
  next numeric(18,0) not null default 1 check (next > 0),
  reset text not null default 'Never',
  width integer not null default 4 check (width between 1 and 10),
  version integer not null default 1,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  unique (tenant_id, resource), unique (tenant_id, id)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  tenant_id uuid references tenants(id),
  title text not null, detail text not null default '', resource text, record_id uuid,
  read_at timestamptz, created_at timestamptz not null default now()
);
create index on notifications (user_id, created_at desc);

-- Files live in PostgreSQL, so the API needs no other storage.
create table files (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references tenants(id), partner_id uuid references partners(id),
  resource text not null, record_id uuid not null,
  name text not null, mime text not null, size integer not null check (size > 0), sha256 text not null, data bytea not null,
  created_at timestamptz not null default now(), created_by uuid not null references users(id)
);
create index on files (resource, record_id);
create index on files (tenant_id);
alter table files alter column data set storage external;

create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  tenant_id uuid, partner_id uuid,
  user_id uuid, user_name text not null, scope text not null,
  action text not null, resource text not null, record_id uuid, record_label text,
  before jsonb, after jsonb, note text, request_id text
);
create index on audit_log (resource, record_id, id desc);
create index on audit_log (tenant_id, id desc);

create table idempotency_keys (user_id uuid not null, key text not null, request_hash text not null, status integer, response jsonb, created_at timestamptz not null default now(), primary key (user_id, key));

-- History, ledgers and journals can be added to but never changed.
create function app.block_change() returns trigger language plpgsql as $$ begin raise exception '% cannot be changed or deleted', tg_table_name using errcode = 'BS001'; end $$;
create trigger audit_fixed before update or delete on audit_log for each row execute function app.block_change();

-- Small lookups that must work across companies. They run as the table owner and return only what is named here.
create function app.tenant_name(t uuid) returns text language sql stable security definer set search_path = public as $$ select name from tenants where id = t $$;
create function app.time_zone() returns text language sql stable security definer set search_path = public as $$ select coalesce((select time_zone from tenants where id = app.tenant_id()), 'Asia/Kolkata') $$;
create function app.next_number(t uuid, r text) returns text language plpgsql security definer set search_path = public as $$
declare s number_series; begin
  update number_series set next = next + 1 where tenant_id = t and resource = r returning * into s;
  if not found then raise exception 'No number series for %', r using errcode = 'BS002'; end if;
  return s.prefix || lpad((s.next - 1)::text, s.width, '0');
end $$;
