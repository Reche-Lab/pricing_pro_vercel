import { z } from "zod";
import { commerceTransaction, type CommerceOrder } from "@/repositories/commerce";
import { CommerceError } from "@/domain/commerce/commerce";
import { checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { nfcOrderFingerprint } from "@/services/commerce/nfc-order";
const schema = z.object({ confirmed: z.literal(true), note: z.string().trim().min(10).max(500) }).strict();
export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    checkCommerceOrigin(request);
    const { session } = await requireCommerceOrderAccess("commerce:orders:manage"), id = z.string().uuid().parse((await params).orderId);
    const input = await readCommerceBody(request, schema, 4096);
    await commerceTransaction(async client => {
      const order = (await client.query<CommerceOrder>("select * from commerce_orders where tenant_id=$1 and id=$2 and deleted_at is null for update", [session.tenantId, id])).rows[0];
      if (!order) throw new CommerceError("Pedido não encontrado.", 404);
      if (order.cancelled_at || order.payment_status !== "paid" || order.payment_environment === "test" || order.fulfillment_status !== "production") throw new CommerceError("Confira o pagamento e inicie a produção antes de registrar a gravação física.", 409);
      if (!order.snapshot.lines.some(line => line.nfc?.mode === "team")) throw new CommerceError("Este pedido não solicita gravação pela equipe.", 409);
      const fingerprint = nfcOrderFingerprint(order.snapshot.lines);
      if ((await client.query("select 1 from commerce_order_events where tenant_id=$1 and order_id=$2 and type='nfc.checked' and metadata->>'fingerprint'=$3 limit 1", [session.tenantId, id, fingerprint])).rowCount) return;
      await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'nfc.checked',$3)", [session.tenantId, id, JSON.stringify({ actorId: session.userId, fingerprint, note: input.note })]);
    });
    return commerceJson({ ok: true });
  } catch (error) { return commerceFailure(error, "nfc.production_check"); }
}
