alter table commerce_nfc_projects
  add column activation_order_id uuid,
  add column activation_line_id uuid,
  add column activation_unit integer check (activation_unit > 0),
  add column test_expires_at timestamptz,
  add constraint commerce_nfc_activation_order_fk foreign key (tenant_id, activation_order_id)
    references commerce_orders(tenant_id,id),
  add constraint commerce_nfc_activation_slot unique (tenant_id,activation_order_id,activation_line_id,activation_unit),
  add constraint commerce_nfc_activation_complete check (
    (activation_order_id is null and activation_line_id is null and activation_unit is null) or
    (activation_order_id is not null and activation_line_id is not null and activation_unit is not null)
  );

create index commerce_nfc_activation_customer on commerce_nfc_projects(tenant_id,customer_id,activation_order_id);
create index commerce_nfc_paid_orders on commerce_orders(tenant_id,customer_id,created_at)
  where payment_status='paid' and cancelled_at is null;

-- Public rendering receives only the claim result, never private orders or draft data.
create function commerce_claim_nfc_page(p_tenant uuid, p_code text, p_customer uuid, p_matching boolean)
returns boolean language plpgsql set search_path=public as $$
declare
  project commerce_nfc_projects%rowtype;
  candidate record;
  available_unit integer;
begin
  select * into project from commerce_nfc_projects p
    where p.tenant_id=p_tenant and p.code=p_code and (p_customer is null or p.customer_id=p_customer)
    for update;
  if not found or project.published is null then return false; end if;
  if exists(select 1 from commerce_orders o where o.tenant_id=p_tenant and o.id=project.activation_order_id
    and o.customer_id=project.customer_id and o.payment_status='paid' and o.cancelled_at is null
    and coalesce(o.payment_environment,'production')<>'test') then return true; end if;
  perform 1 from commerce_customers c where c.tenant_id=p_tenant and c.id=project.customer_id for update;
  select o.id,l.value as line into candidate from commerce_orders o
    cross join lateral jsonb_array_elements(o.snapshot->'lines') l
    where o.tenant_id=p_tenant and o.customer_id=project.customer_id and o.payment_status='paid'
      and o.cancelled_at is null and coalesce(o.payment_environment,'production')<>'test'
      and exists(select 1 from jsonb_array_elements(o.snapshot->'products') p
        where p->>'id'=l.value->>'productId' and p->>'nfcEnabled'='true')
      and (not p_matching or l.value->'nfc'->>'projectId'=project.id::text)
      and (select count(*) from commerce_nfc_projects used where used.tenant_id=p_tenant
        and used.activation_order_id=o.id and used.activation_line_id=(l.value->>'id')::uuid and used.id<>project.id)
        < (l.value->>'quantity')::int
    order by o.created_at,o.id,l.value->>'id' limit 1 for update of o;
  if not found then return false; end if;
  select slots.unit_number into available_unit from generate_series(1,(candidate.line->>'quantity')::int) as slots(unit_number)
    where not exists(select 1 from commerce_nfc_projects used where used.tenant_id=p_tenant
      and used.activation_order_id=candidate.id and used.activation_line_id=(candidate.line->>'id')::uuid
      and used.activation_unit=slots.unit_number and used.id<>project.id)
    order by slots.unit_number limit 1;
  if available_unit is null then return false; end if;
  update commerce_nfc_projects set activation_order_id=candidate.id,
    activation_line_id=(candidate.line->>'id')::uuid,activation_unit=available_unit
    where tenant_id=p_tenant and id=project.id;
  return true;
end;
$$;
revoke all on function commerce_claim_nfc_page(uuid,text,uuid,boolean) from public,anon,authenticated;
