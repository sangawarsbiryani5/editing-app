create table users (
  id text primary key,
  email text unique,
  phone text unique,
  name text not null default '',
  password_hash text,
  google_sub text unique,
  role text not null default 'user' check (role in ('user','admin')),
  plan text not null default 'free' check (plan in ('free','creator','pro')),
  settings jsonb not null default '{}',
  created_at timestamptz not null default now(),
  check (email is null or email = lower(email))
);

create table sessions (
  token_hash text primary key,
  user_id text not null references users(id) on delete cascade,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user on sessions(user_id);

create table password_resets (
  token_hash text primary key,
  user_id text not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

create table projects (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null check (kind in ('video','photo')),
  name text not null,
  width int not null check (width between 16 and 8192),
  height int not null check (height between 16 and 8192),
  doc jsonb not null,
  revision int not null default 1,
  thumbnail_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index projects_user on projects(user_id, updated_at desc);

create table project_versions (
  project_id text not null references projects(id) on delete cascade,
  revision int not null,
  doc jsonb not null,
  created_at timestamptz not null default now(),
  primary key (project_id, revision)
);

create table assets (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null check (kind in ('video','image','audio','export','lut')),
  name text not null,
  mime text not null,
  size bigint not null check (size > 0),
  status text not null default 'uploading' check (status in ('uploading','processing','ready','failed')),
  error text,
  storage_key text not null,
  upload_id text,
  part_size int,
  -- Generated files: proxy, master, poster, preview, peaks. Values are storage keys.
  variants jsonb not null default '{}',
  -- Bytes used by variants. Counted against the storage quota together with size.
  variant_size bigint not null default 0,
  duration double precision,
  width int,
  height int,
  fps double precision,
  has_audio boolean not null default false,
  source_asset_id text references assets(id) on delete set null,
  created_at timestamptz not null default now()
);
create index assets_user on assets(user_id, created_at desc);

create table jobs (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  asset_id text references assets(id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts int not null default 0,
  max_attempts int not null default 3,
  error text,
  run_after timestamptz not null default now(),
  heartbeat_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index jobs_queue on jobs(run_after) where status in ('queued','running');

create table exports (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  project_id text references projects(id) on delete set null,
  project_name text not null,
  format text not null,
  settings jsonb not null default '{}',
  status text not null default 'rendering' check (status in ('rendering','done','failed','cancelled')),
  error text,
  asset_id text references assets(id) on delete set null,
  size bigint,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index exports_user on exports(user_id, created_at desc);

create table brand_kits (
  user_id text primary key references users(id) on delete cascade,
  colors jsonb not null default '[]',
  heading_font text not null default 'Poppins',
  body_font text not null default 'Poppins',
  logo_asset_id text references assets(id) on delete set null
);

create table rate_limits (
  key text primary key,
  count int not null,
  resets_at timestamptz not null
);
