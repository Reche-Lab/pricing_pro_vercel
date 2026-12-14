create table if not exists public.studio_assets (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id),
  created_by uuid not null references public.app_users(id),
  file_name text not null,
  mime_type text not null,
  file_size integer not null check (file_size > 0 and file_size <= 5242880),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  storage_path text,
  data_url text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (storage_path is not null or data_url is not null)
);
create index if not exists studio_assets_tenant on public.studio_assets(tenant_id, created_at desc);

create table if not exists public.studio_projects (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id),
  name text not null check (length(name) between 1 and 120),
  variant_id uuid not null references public.product_variants(id),
  recipe jsonb not null,
  retouched_asset_id uuid,
  revision integer not null default 1,
  created_by uuid not null references public.app_users(id),
  updated_by uuid not null references public.app_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, retouched_asset_id) references public.studio_assets(tenant_id, id)
);
create index if not exists studio_projects_recent on public.studio_projects(tenant_id, updated_at desc);
create table if not exists public.studio_project_versions (
  tenant_id uuid not null,
  project_id uuid not null,
  revision integer not null,
  document jsonb not null,
  created_by uuid not null references public.app_users(id),
  created_at timestamptz not null default now(),
  primary key (tenant_id, project_id, revision),
  foreign key (tenant_id, project_id) references public.studio_projects(tenant_id, id) on delete cascade
);
do $$ declare tab text; begin
  foreach tab in array array['studio_assets','studio_projects','studio_project_versions'] loop
    execute format('alter table public.%I enable row level security', tab);
    execute format('revoke all on public.%I from public, anon, authenticated', tab);
    execute format('drop policy if exists studio_tenant_write on public.%I', tab);
    execute format('create policy studio_tenant_write on public.%I for all using (tenant_id = current_tenant_id() and current_user_has_permission(''quotes:write'')) with check (tenant_id = current_tenant_id() and current_user_has_permission(''quotes:write''))', tab);
  end loop;
end $$;
