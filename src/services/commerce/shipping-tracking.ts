import { createHash } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { getOrderShipment, isoUnknown, persistShippingParcel } from "@/repositories/commerce-shipping";
import { normalizedShipmentStatus } from "@/domain/commerce/order-shipping";
import { commerceShippingRequest } from "./shipping-client";

/** Read-only reconciliation. Claim due work before calling the carrier, never buy/generate labels. */
export async function processCommerceShippingTracking(limit = 2) {
  if (process.env.COMMERCE_ENABLED !== "true") return 0;
  const batch = Number.isFinite(limit) ? Math.min(2, Math.max(0, Math.floor(limit))) : 2;
  if (!batch) return 0;
  const pool = getPool();
  const jobs = (await pool.query<{ tenant_id: string; order_id: string; id: string }>(`with due as (
    select s.id from commerce_order_shipments s
    join commerce_orders o on o.tenant_id=s.tenant_id and o.id=s.order_id
    join commerce_stores st on st.tenant_id=s.tenant_id and st.enabled
    join tenants t on t.id=s.tenant_id and t.status='active'
    join integration_connections i on i.tenant_id=s.tenant_id and i.id=s.connection_id and i.provider='melhor_envio'
      and i.status<>'disabled' and i.credentials_encrypted is not null and coalesce(i.settings->>'environment','')<>'sandbox'
    where o.payment_status='paid' and o.payment_environment='production' and o.cancelled_at is null and o.deleted_at is null
      and s.status in ('purchased','label_ready','posted','exception','review') and s.operation is null
      and s.tracking_next_at<=now()
      and exists(select 1 from commerce_order_shipment_parcels p where p.tenant_id=s.tenant_id and p.shipment_id=s.id and p.provider_id is not null)
    order by s.tracking_next_at,s.id limit $1 for update of s skip locked
  ) update commerce_order_shipments s set tracking_next_at=now()+interval '30 minutes'
    from due where s.id=due.id returning s.id,s.tenant_id,s.order_id`, [batch])).rows;
  for (const job of jobs) {
    try {
      const shipment = await getOrderShipment(job.tenant_id, job.order_id);
      if (!shipment || shipment.id !== job.id || shipment.operation || ["delivered", "cancelled"].includes(shipment.status)) continue;
      const expected = shipment.snapshot.carrier?.volumes.length;
      if (!expected || shipment.parcels.length !== expected || shipment.parcels.some(parcel => !parcel.provider_id)) throw new Error("incomplete_parcels");
      const response = await commerceShippingRequest<Record<string, unknown>>(job.tenant_id, "/me/shipment/tracking", "POST", { orders: shipment.parcels.map(parcel => parcel.provider_id) });
      for (const parcel of shipment.parcels) {
        const entry = response?.[parcel.provider_id!];
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("invalid_tracking_response");
        const data = entry as Record<string, unknown>;
        if (data.error || String(data.id) !== parcel.provider_id || typeof data.status !== "string"
          || !["pending", "released", "paid", "generated", "received", "posted", "delivered", "undelivered", "paused", "suspended", "cancelled", "canceled"].includes(data.status)) throw new Error("invalid_tracking_response");
      }
      for (const parcel of shipment.parcels) {
        const data = response[parcel.provider_id!] as Record<string, unknown>;
        const status = normalizedShipmentStatus(data);
        // Tracking may lag label generation. Only transport milestones change fulfillment here.
        if (!["posted", "delivered", "exception", "cancelled"].includes(status)) continue;
        const at = isoUnknown(data.updated_at) ?? isoUnknown(data.delivered_at) ?? isoUnknown(data.posted_at) ?? new Date().toISOString();
        const key = `tracking:${parcel.provider_id}:${createHash("sha256").update(JSON.stringify(data)).digest("hex")}`;
        await persistShippingParcel(job.tenant_id, job.id, parcel.id, data, key, at, true);
      }
      await pool.query("update commerce_order_shipments set tracking_checked_at=now(),tracking_poll_error=null where tenant_id=$1 and id=$2", [job.tenant_id, job.id]);
    } catch {
      // Do not persist upstream bodies: they can contain customer data or access tokens.
      await pool.query(`update commerce_order_shipments set tracking_poll_error='tracking_unavailable',
        tracking_next_at=now()+interval '15 minutes' where tenant_id=$1 and id=$2`, [job.tenant_id, job.id]);
    }
  }
  return jobs.length;
}
