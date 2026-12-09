-- Manual, deduplicated invoice delivery through the store's own tested sender.
alter table commerce_order_notifications drop constraint commerce_order_notifications_event_type_check;
alter table commerce_order_notifications add constraint commerce_order_notifications_event_type_check check (event_type in (
  'order.created','payment.paid','payment.refunded',
  'fulfillment.production','fulfillment.shipped','fulfillment.completed',
  'artwork.publish','artwork.review_requested','shipping.posted','shipping.delivered','shipping.exception','shipping.tracking_available',
  'invoice.store_email_requested'
));
