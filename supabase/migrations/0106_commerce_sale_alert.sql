-- Future paid sales only. Reuse the durable notification outbox, never send in a trigger.
alter table commerce_order_notifications add column recipient_email text;
alter table commerce_order_notifications drop constraint commerce_order_notifications_event_type_check;
alter table commerce_order_notifications add constraint commerce_order_notifications_event_type_check check (event_type in (
  'order.created','payment.paid','payment.refunded',
  'fulfillment.production','fulfillment.shipped','fulfillment.completed',
  'artwork.publish','artwork.review_requested','shipping.posted','shipping.delivered','shipping.exception','shipping.tracking_available',
  'invoice.store_email_requested','sale.paid'
));
alter table commerce_order_notifications add constraint commerce_sale_alert_recipient_check
  check (event_type <> 'sale.paid' or (recipient_email is not null and length(recipient_email) between 3 and 254 and recipient_email !~ '[[:cntrl:]]'));

create function enqueue_commerce_sale_alert() returns trigger
language plpgsql set search_path=public as $$
declare recipient text;
begin
  if new.payment_environment <> 'production' or new.payment_status <> 'paid'
    or new.cancelled_at is not null or new.deleted_at is not null then return new; end if;
  if tg_op='UPDATE' then
    if old.payment_status='paid' or old.payment_environment <> 'production' then return new; end if;
  end if;
  select lower(btrim(s.settings->>'saleAlertEmail')) into recipient
    from commerce_stores s join tenants t on t.id=s.tenant_id
    where s.tenant_id=new.tenant_id and s.enabled and t.status='active';
  if recipient is null or length(recipient) > 254 or recipient !~ '^[^[:space:]<>@,;]+@[^[:space:]<>@,;]+\.[^[:space:]<>@,;]+$' then return new; end if;
  insert into commerce_order_notifications(tenant_id,order_id,event_type,event_key,recipient_email)
    values(new.tenant_id,new.id,'sale.paid','sale.paid',recipient)
    on conflict(tenant_id,order_id,event_key) do nothing;
  return new;
end $$;
create trigger commerce_sale_alert_outbox after insert or update of payment_status on commerce_orders
  for each row execute function enqueue_commerce_sale_alert();
revoke all on function enqueue_commerce_sale_alert() from public,anon,authenticated;
