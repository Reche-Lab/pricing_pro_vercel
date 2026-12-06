create table tenant_nfc_contracts (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  status text not null default 'disabled' check(status in ('disabled','trial','pending','active','cancelled')),
  amount_cents integer not null default 15000 check(amount_cents between 0 and 10000000),
  valid_until timestamptz,
  activated_invoice_id uuid references billing_invoices(id),
  policy jsonb not null default '{"inactiveDays":90,"recoveryDays":30,"testDays":7,"hostingMonths":24,"freeProjects":3,"accountPages":20,"tenantPages":5000,"draftWarnings":[30,7],"hostingWarnings":[60,30,7],"renewal":"contact","closureNoticeDays":90}',
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);
alter table tenant_nfc_contracts enable row level security;
revoke all on tenant_nfc_contracts from public,anon,authenticated;
create function commerce_nfc_entitled(p_tenant uuid) returns boolean language sql stable as $$
  select exists(select 1 from tenant_nfc_contracts where tenant_id=p_tenant and status in ('active','trial','cancelled') and valid_until>now());
$$;
revoke all on function commerce_nfc_entitled(uuid) from public,anon,authenticated;
-- Preserve existing pilots without silently enrolling or charging them.
insert into tenant_nfc_contracts(tenant_id,status,valid_until)
  select tenant_id,'trial',now()+interval '30 days' from commerce_stores where settings->>'nfcEnabled'='true';

alter table commerce_nfc_projects
  add column last_activity_at timestamptz not null default now(),
  add column archived_at timestamptz,
  add column purge_after timestamptz,
  add column deleted_at timestamptz,
  add column hosting_expires_at timestamptz,
  add column hosting_policy jsonb,
  add column retention_policy jsonb;
alter table commerce_nfc_projects add column suspended_at timestamptz,add column suspension_note text;
alter table commerce_nfc_projects add column lifecycle_checked_at timestamptz;
update commerce_nfc_projects p set hosting_expires_at=now()+interval '24 months',
  hosting_policy=coalesce((select c.policy from tenant_nfc_contracts c where c.tenant_id=p.tenant_id),'{"hostingMonths":24}'::jsonb)
  where p.activation_order_id is not null;
create index commerce_nfc_retention on commerce_nfc_projects(last_activity_at) where deleted_at is null;
alter table commerce_nfc_projects alter column customer_id drop not null;
alter table commerce_orders add column nfc_paid_at timestamptz;
create function commerce_nfc_payment_date() returns trigger language plpgsql as $$
begin
  if new.payment_status='paid' and new.nfc_paid_at is null then new.nfc_paid_at=now(); end if;
  return new;
end;
$$;
create trigger commerce_nfc_payment_date before insert or update of payment_status on commerce_orders
  for each row execute function commerce_nfc_payment_date();
create table commerce_nfc_notices (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id),
  project_id uuid not null references commerce_nfc_projects(id), kind text not null,
  deadline timestamptz not null, sent_at timestamptz,
  attempts integer not null default 0, next_attempt_at timestamptz not null default now(),
  claim_token uuid, claim_until timestamptz,
  unique(project_id,kind,deadline)
);
alter table commerce_nfc_notices enable row level security;
revoke all on commerce_nfc_notices from public,anon,authenticated;

create or replace function commerce_claim_nfc_page(p_tenant uuid,p_code text,p_customer uuid,p_matching boolean)
returns boolean language plpgsql set search_path=public as $$
declare project commerce_nfc_projects%rowtype; candidate record; available_unit integer; terms jsonb;
begin
  select * into project from commerce_nfc_projects p where p.tenant_id=p_tenant and p.code=p_code
    and (p_customer is null or p.customer_id=p_customer) and p.deleted_at is null for update;
  if not found or project.published is null then return false; end if;
  if exists(select 1 from commerce_orders o where o.tenant_id=p_tenant and o.id=project.activation_order_id
    and o.customer_id=project.customer_id and o.payment_status='paid' and o.cancelled_at is null
    and coalesce(o.payment_environment,'production')<>'test') then return true; end if;
  perform 1 from commerce_customers c where c.tenant_id=p_tenant and c.id=project.customer_id for update;
  select o.id,o.snapshot,o.created_at,coalesce(o.nfc_paid_at,o.created_at) as paid_at,l.value as line into candidate from commerce_orders o
    cross join lateral jsonb_array_elements(o.snapshot->'lines') l
    where o.tenant_id=p_tenant and o.customer_id=project.customer_id and o.payment_status='paid' and o.cancelled_at is null
      and coalesce(o.payment_environment,'production')<>'test'
      and exists(select 1 from jsonb_array_elements(o.snapshot->'products') p where p->>'id'=l.value->>'productId' and p->>'nfcEnabled'='true')
      and (not p_matching or l.value->'nfc'->>'projectId'=project.id::text)
      and (select count(*) from commerce_nfc_projects used where used.tenant_id=p_tenant and used.activation_order_id=o.id
        and used.activation_line_id=(l.value->>'id')::uuid and used.id<>project.id)<(l.value->>'quantity')::int
    order by o.created_at,o.id,l.value->>'id' limit 1 for update of o;
  if not found then return false; end if;
  select n into available_unit from generate_series(1,(candidate.line->>'quantity')::int) n where not exists(
    select 1 from commerce_nfc_projects used where used.tenant_id=p_tenant and used.activation_order_id=candidate.id
      and used.activation_line_id=(candidate.line->>'id')::uuid and used.activation_unit=n and used.id<>project.id) order by n limit 1;
  if available_unit is null then return false; end if;
  terms=coalesce(candidate.snapshot->'nfcTerms'->'policy','{"hostingMonths":24}'::jsonb);
  update commerce_nfc_projects set activation_order_id=candidate.id,activation_line_id=(candidate.line->>'id')::uuid,
    activation_unit=available_unit,hosting_policy=terms,
    hosting_expires_at=candidate.paid_at+make_interval(months=>coalesce((terms->>'hostingMonths')::int,24)),
    archived_at=null,purge_after=null,retention_policy=null where tenant_id=p_tenant and id=project.id;
  return true;
end;
$$;
