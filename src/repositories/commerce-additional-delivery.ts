import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/client";
import type { DeliveryAdjustment } from "@/domain/commerce/additional-delivery";
export async function getAdditionalDelivery(tenantId: string, orderId: string, client: Pick<PoolClient, "query"> = getPool()): Promise<DeliveryAdjustment | null> {
  return (await client.query<DeliveryAdjustment>("select * from commerce_order_delivery_adjustments where tenant_id=$1 and order_id=$2", [tenantId, orderId])).rows[0] ?? null;
}
