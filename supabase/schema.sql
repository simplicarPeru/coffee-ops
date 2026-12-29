-- Neira OS: esquema de base de datos (PostgreSQL / Supabase)
-- Se puede ejecutar varias veces sin romper nada.

create table if not exists users (
  id text primary key,
  name text not null,
  username text not null unique,
  role text not null check (role in ('admin', 'administrativo', 'leader', 'barista')),
  active boolean not null default true,
  pin_salt text not null,
  pin_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists stores (
  id text primary key,
  name text not null,
  open_by text not null,                 -- hora de apertura 'HH:MM' (hora de Lima)
  lat double precision,
  lng double precision,
  radius integer not null default 150,   -- metros
  leader_id text references users(id) on delete set null,
  barista_ids text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token text primary key,
  user_id text not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists checks (
  day date not null,
  store_id text not null references stores(id) on delete cascade,
  moment text not null check (moment in ('opening', 'midday', 'closing')),
  items jsonb not null default '{}'::jsonb,
  photos jsonb not null default '[]'::jsonb,
  primary key (day, store_id, moment)
);

create table if not exists approvals (
  day date not null,
  store_id text not null references stores(id) on delete cascade,
  status text not null check (status in ('approved', 'rejected')),
  by_user_id text,
  by_name text not null,
  by_role text not null,
  note text not null default '',
  at timestamptz not null default now(),
  primary key (day, store_id)
);

-- Bitácora de eventos: de aquí salen las horas de apertura, presencia y reportes.
create table if not exists events (
  seq bigint generated always as identity primary key,
  id text not null unique,
  at timestamptz not null default now(),
  type text not null,
  day date,
  store_id text,
  moment text,
  user_id text,
  user_name text,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists events_day_idx on events (day);
create index if not exists events_store_idx on events (store_id, seq desc);

-- Acceso solo desde el servidor (con la cadena de conexión de la base).
-- Activar RLS sin políticas bloquea cualquier acceso directo con la clave pública (anon).
alter table users enable row level security;
alter table stores enable row level security;
alter table sessions enable row level security;
alter table checks enable row level security;
alter table approvals enable row level security;
alter table events enable row level security;

-- ---------- Comercial ----------
-- Rol comercial (CRM, pedidos B2B y resumen). Se puede ejecutar varias veces.
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in ('admin', 'administrativo', 'comercial', 'tostaduria', 'calidad', 'leader', 'barista'));

create table if not exists crm_contacts (
  id text primary key,
  name text not null,
  company text not null default '',
  role_title text not null default '',
  phone text not null default '',
  email text not null default '',
  source text not null default '',          -- evento, referido, web, otro
  tags text[] not null default '{}',
  notes text not null default '',
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists crm_opportunities (
  id text primary key,
  title text not null,
  contact_id text references crm_contacts(id) on delete set null,
  event_name text not null default '',
  event_date date,
  stage text not null default 'lead'
    check (stage in ('lead', 'contactado', 'propuesta', 'negociacion', 'ganado', 'perdido')),
  estimated_value numeric(12, 2) not null default 0,
  probability integer not null default 20 check (probability between 0 and 100),
  expected_close date,
  next_action text not null default '',
  next_action_date date,
  notes text not null default '',
  owner_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists b2b_orders (
  id text primary key,
  customer text not null,
  contact_name text not null default '',
  phone text not null default '',
  address text not null default '',
  items jsonb not null default '[]'::jsonb,   -- [{product, qty, unit_price}]
  total numeric(12, 2) not null default 0,
  status text not null default 'pendiente'
    check (status in ('pendiente', 'preparando', 'en_ruta', 'entregado', 'cancelado')),
  delivery_date date,
  delivery_window text not null default '',
  assigned_to text,
  notes text not null default '',
  proof jsonb,                                  -- {file, at, by}: foto de entrega
  delivered_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table crm_contacts enable row level security;
alter table crm_opportunities enable row level security;
alter table b2b_orders enable row level security;

-- ---------- Pedidos unificados, catálogo, logística y notificaciones ----------
-- Pedidos B2B (comercial) y pedidos de insumos de tienda viven en la misma tabla.
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in ('admin', 'administrativo', 'comercial', 'tostaduria', 'calidad', 'leader', 'barista'));

create table if not exists product_types (
  id text primary key,
  name text not null unique,
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id text primary key,
  sku text not null default '',
  name text not null,
  type_id text references product_types(id) on delete set null,
  unit text not null default 'unidad',     -- kg, unidad, paquete…
  price numeric(12, 2) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id text primary key,
  source text not null check (source in ('b2b', 'tienda')),
  customer text not null,
  store_id text references stores(id) on delete set null,
  contact_name text not null default '',
  phone text not null default '',
  address text not null default '',
  status text not null default 'pendiente'
    check (status in ('pendiente', 'preparando', 'en_ruta', 'entregado', 'cancelado')),
  delivery_date date,
  delivery_window text not null default '',
  assigned_to text not null default '',
  notes text not null default '',
  total numeric(12, 2) not null default 0,
  proof jsonb,                              -- {file, at, by}: foto de entrega
  delivered_at timestamptz,
  requested_by text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists order_items (
  id text primary key,
  order_id text not null references orders(id) on delete cascade,
  product_id text references products(id) on delete set null,
  product_name text not null,
  qty integer not null check (qty > 0),
  unit_price numeric(12, 2) not null default 0,
  line_total numeric(12, 2) not null default 0,
  seq integer not null default 0
);

create table if not exists notifications (
  id text primary key,
  audience text[] not null,                 -- roles que deben verlas: tostaduria, comercial, admin…
  kind text not null,
  title text not null,
  body text not null default '',
  order_id text references orders(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_by text[] not null default '{}'
);

create index if not exists orders_status_idx on orders (status, delivery_date);
create index if not exists order_items_order_idx on order_items (order_id);
create index if not exists notifications_created_idx on notifications (created_at desc);

-- Reemplaza la tabla de la primera versión de pedidos B2B (no tenía datos reales).
drop table if exists b2b_orders;

alter table product_types enable row level security;
alter table products enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table notifications enable row level security;

-- ---------- Configuración: etapas del CRM, campos personalizados y ajustes de la plataforma ----------
create table if not exists crm_stages (
  id text primary key,
  label text not null,
  position integer not null default 0,
  kind text not null default 'open' check (kind in ('open', 'won', 'lost')),
  color text not null default '#635bff',
  created_at timestamptz not null default now()
);

-- Las etapas ahora son configurables: se quita la lista fija y se valida contra crm_stages
alter table crm_opportunities drop constraint if exists crm_opportunities_stage_check;

insert into crm_stages (id, label, position, kind, color) values
  ('lead', 'Lead', 1, 'open', '#8792a2'),
  ('contactado', 'Contactado', 2, 'open', '#0a7ea4'),
  ('propuesta', 'Propuesta', 3, 'open', '#635bff'),
  ('negociacion', 'Negociación', 4, 'open', '#b06ab3'),
  ('ganado', 'Ganado', 5, 'won', '#0e6245'),
  ('perdido', 'Perdido', 6, 'lost', '#b3263f')
on conflict (id) do nothing;

create table if not exists crm_fields (
  id text primary key,
  key text not null unique,
  label text not null,
  type text not null check (type in ('text', 'number', 'date', 'select')),
  options text[] not null default '{}',
  position integer not null default 0,
  created_at timestamptz not null default now()
);

alter table crm_opportunities add column if not exists extra jsonb not null default '{}'::jsonb;

create table if not exists platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table crm_stages enable row level security;
alter table crm_fields enable row level security;
alter table platform_settings enable row level security;

-- Mi tienda · horarios semanales (una fila por persona y día; sin fila = libre)
alter table stores add column if not exists min_staff integer not null default 2;
-- Días de entrega de almacén por tienda (1 = lunes ... 7 = domingo)
alter table stores add column if not exists supply_days integer[] not null default '{1}';

create table if not exists schedules (
  id text primary key,
  store_id text not null references stores(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  day date not null,
  start_time text not null,              -- 'HH:MM' (hora de Lima)
  end_time text not null,
  created_by text,
  updated_at timestamptz not null default now()
);
-- Varios bloques por persona y día (turnos partidos); las reglas se validan en la aplicación
alter table schedules drop constraint if exists schedules_store_id_user_id_day_key;
create index if not exists schedules_store_day on schedules (store_id, day);

alter table schedules enable row level security;

-- Área de calidad: rol propio y auditorías por tienda
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in ('admin', 'administrativo', 'comercial', 'tostaduria', 'calidad', 'leader', 'barista'));

create table if not exists quality_audits (
  id text primary key,
  store_id text not null references stores(id) on delete cascade,
  day date not null,
  auditor_id text references users(id) on delete set null,
  auditor_name text not null,
  results jsonb not null default '{}'::jsonb,
  percent numeric not null default 0,
  observations integer not null default 0,
  critical integer not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists quality_audits_store_day on quality_audits (store_id, day);
alter table quality_audits enable row level security;

-- Checklists configurables: plantillas versionadas, versiones inmutables y registros llenados
create table if not exists checklist_templates (
  id text primary key,
  name text not null,
  description text not null default '',
  status text not null default 'activa' check (status in ('activa', 'archivada')),
  current_version integer not null default 1,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists checklist_versions (
  template_id text not null references checklist_templates(id) on delete cascade,
  version integer not null,
  schema jsonb not null,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  primary key (template_id, version)
);
create table if not exists checklist_runs (
  id text primary key,
  template_id text not null references checklist_templates(id),
  version integer not null,
  store_id text not null references stores(id) on delete cascade,
  day date not null,
  status text not null default 'completa' check (status in ('completa', 'borrador')),
  answers jsonb not null default '{}'::jsonb,
  percent numeric not null default 0,
  obtained integer not null default 0,
  applicable integer not null default 0,
  observations integer not null default 0,
  criticals integer not null default 0,
  notes text not null default '',
  filled_by text references users(id) on delete set null,
  filled_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists checklist_runs_template_day on checklist_runs (template_id, day);
create index if not exists checklist_runs_store_day on checklist_runs (store_id, day);
alter table checklist_templates enable row level security;
alter table checklist_versions enable row level security;
alter table checklist_runs enable row level security;

-- Documentos municipales por tienda, con vencimiento y alertas
create table if not exists municipal_doc_types (
  id text primary key,
  name text not null,
  expires boolean not null default true,        -- false = no vence (p. ej. licencia indeterminada)
  alert_days integer not null default 30,       -- días antes del vencimiento para avisar
  active boolean not null default true,
  position integer not null default 0
);
create table if not exists store_documents (
  id text primary key,
  store_id text not null references stores(id) on delete cascade,
  doc_type_id text not null references municipal_doc_types(id),
  number text not null default '',
  issuer text not null default '',
  issued_on date,
  expires_on date,
  file_path text,
  file_name text,
  version integer not null default 0,
  updated_by_name text not null default '',
  updated_at timestamptz not null default now(),
  unique (store_id, doc_type_id)
);
create table if not exists store_document_versions (
  id text primary key,
  store_document_id text not null references store_documents(id) on delete cascade,
  version integer not null,
  number text not null default '',
  issued_on date,
  expires_on date,
  file_path text,
  file_name text,
  renewed_by_name text not null default '',
  renewed_at timestamptz not null default now()
);
insert into municipal_doc_types (id, name, expires, alert_days, position) values
  ('licencia-funcionamiento', 'Licencia de funcionamiento', false, 30, 1),
  ('itse', 'ITSE (Inspección técnica de seguridad)', true, 30, 2),
  ('extintores', 'Mantenimiento de extintores', true, 15, 3),
  ('defensa-civil', 'Certificado de Defensa Civil', true, 30, 4)
on conflict (id) do nothing;
alter table municipal_doc_types enable row level security;
alter table store_documents enable row level security;
alter table store_document_versions enable row level security;
