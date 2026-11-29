-- Internal review does not publish a proof or notify the buyer on its own.
alter table commerce_artwork_proofs add column if not exists reviewed_at timestamptz;
update commerce_artwork_proofs set reviewed_at=coalesce(published_at,approved_at)
where reviewed_at is null and (published_at is not null or approved_at is not null);

alter table commerce_order_notifications drop constraint commerce_order_notifications_event_type_check;
alter table commerce_order_notifications add constraint commerce_order_notifications_event_type_check check (event_type in (
  'order.created','payment.paid','payment.refunded',
  'fulfillment.production','fulfillment.shipped','fulfillment.completed',
  'artwork.publish','artwork.review_requested','shipping.posted','shipping.delivered','shipping.exception','shipping.tracking_available'
));

-- Do not deliver pending individual invitations after switching to batch review.
update commerce_order_notifications set status='skipped',claim_token=null,claim_expires_at=null,
  sent_at=null,last_error_code='manual_review_required',updated_at=now()
where event_type='artwork.publish' and status in ('pending','sending','failed');

create or replace function enqueue_commerce_order_event_notification() returns trigger
language plpgsql set search_path=public as $$
declare dedupe_key text; tracking_code_value text;
begin
  if new.type not in ('artwork.review_requested','shipping.posted','shipping.delivered','shipping.exception','shipping.tracking_available') then
    return new;
  end if;
  if not exists (select 1 from commerce_orders o where o.tenant_id=new.tenant_id and o.id=new.order_id
    and o.payment_environment='production' and o.cancelled_at is null and o.deleted_at is null) then
    return new;
  end if;
  dedupe_key := case new.type when 'shipping.posted' then 'fulfillment.shipped'
    when 'shipping.delivered' then 'fulfillment.completed' else new.type end;
  if new.type='shipping.tracking_available' then
    for tracking_code_value in
      select distinct upper(btrim(code)) from (
        select new.metadata->>'trackingCode' as code
        union all select jsonb_array_elements_text(case when jsonb_typeof(new.metadata->'trackingCodes')='array'
          then new.metadata->'trackingCodes' else '[]'::jsonb end)
        union all select parcel->>'trackingCode' from jsonb_array_elements(case when jsonb_typeof(new.metadata->'parcels')='array'
          then new.metadata->'parcels' else '[]'::jsonb end) parcel
        union all select s.tracking_code from commerce_order_shipments s
          where s.tenant_id=new.tenant_id and s.order_id=new.order_id
        union all select p.tracking_code from commerce_order_shipment_parcels p
          join commerce_order_shipments s on s.tenant_id=p.tenant_id and s.id=p.shipment_id
          where s.tenant_id=new.tenant_id and s.order_id=new.order_id
      ) codes where btrim(code) ~ '^[a-zA-Z0-9._-]{3,100}$'
    loop
      insert into commerce_order_notifications(tenant_id,order_id,event_type,event_key,source_event_id)
      values(new.tenant_id,new.order_id,new.type,dedupe_key || ':' || md5(tracking_code_value),new.id)
      on conflict(tenant_id,order_id,event_key) do nothing;
    end loop;
    return new;
  end if;
  if new.type='artwork.review_requested' then
    if coalesce(new.metadata->>'batchKey','') !~ '^[0-9a-f]{64}$'
      or jsonb_typeof(new.metadata->'proofs') is distinct from 'array' then return new; end if;
    if jsonb_array_length(new.metadata->'proofs') not between 1 and 80 then return new; end if;
    dedupe_key := dedupe_key || ':' || (new.metadata->>'batchKey');
  end if;
  insert into commerce_order_notifications(tenant_id,order_id,event_type,event_key,source_event_id)
  values(new.tenant_id,new.order_id,new.type,dedupe_key,new.id)
  on conflict(tenant_id,order_id,event_key) do nothing;
  return new;
end $$;
revoke all on function enqueue_commerce_order_event_notification() from public,anon,authenticated;
