// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { createBuyerSession, type BuyerSession } from "@/repositories/commerce";
import { createSupportTicket, supportTicketDetails, supportWorkspace, updateSupportTicket, supportPrefill } from "@/repositories/commerce-support";
import { supportRequestSchema } from "@/domain/commerce/support";
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("isolated support inbox PostgreSQL", () => {
  let tenant: string, other: string, actor: string, foreignActor: string, product: string;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_")) throw new Error("An isolated local database is required");
    vi.stubEnv("DATABASE_URL", url); vi.stubEnv("DATABASE_SSL", "false"); vi.stubEnv("COMMERCE_ENABLED", "true");
    const pool = getPool();
    tenant = (await pool.query("select id from tenants where slug='ground-shop'")).rows[0].id;
    other = (await pool.query("insert into tenants(name,slug) values('Another support store',$1) returning id", [`support-${randomUUID()}`])).rows[0].id;
    for (const id of [tenant, other]) await pool.query("insert into commerce_stores(tenant_id,enabled,status) values($1,true,'published') on conflict(tenant_id) do nothing", [id]);
    for (const [index, id] of [tenant, other].entries()) {
      const user = (await pool.query("insert into app_users(name,email,password_hash,status) values('Atendimento teste',$1,'unused','active') returning id", [`support-${randomUUID()}@example.test`])).rows[0].id;
      await pool.query("insert into tenant_members(tenant_id,user_id,role_id,status) select $1,$2,id,'active' from roles where key='support'", [id, user]);
      if (index) foreignActor = user; else actor = user;
    }
    const variant = (await pool.query("select id from product_variants where tenant_id=$1 limit 1", [tenant])).rows[0].id;
    product = (await pool.query("insert into commerce_products(tenant_id,variant_id,snapshot) values($1,$2,'{\"name\":\"Botton teste\"}') returning id", [tenant, variant])).rows[0].id;
  });
  afterAll(async () => { await getPool().end(); globalThis.__pricingPool = undefined; vi.unstubAllEnvs(); });
  const input = () => supportRequestSchema.parse({ requestId: randomUUID(), name: "Comprador de teste", preferred: "whatsapp", whatsapp: "11999990000", email: "", topic: "payment", message: "Não consegui concluir meu pagamento na loja.", consent: true, location: "checkout" });
  async function idFor(reference: string) { return (await getPool().query("select id from commerce_support_tickets where tenant_id=$1 and reference=$2", [tenant, reference])).rows[0].id as string; }
  async function customer(session: BuyerSession, tenantId = tenant) {
    const id = (await getPool().query("insert into commerce_customers(tenant_id,name,email) values($1,'Comprador verificado',$2) returning id", [tenantId, `${randomUUID()}@example.test`])).rows[0].id;
    await getPool().query("update commerce_sessions set customer_id=$2 where id=$1", [session.id, id]); session.customer_id = id; return id;
  }
  it("saves guest contacts encrypted without modifying the cart, and captures no artwork, document or URL", async () => {
    const { session } = await createBuyerSession(tenant);
    const cart = [{ productId: product, quantity: 5, artworkName: "Nome privado da arte", dataUrl: "not-to-capture", document: "not-to-capture" }];
    await getPool().query("update commerce_sessions set cart=$2,revision=7 where id=$1", [session.id, JSON.stringify(cart)]);
    const request = input(), saved = await createSupportTicket(tenant, session, request);
    const id = await idFor(saved.reference);
    const details = await supportTicketDetails(tenant, id);
    expect(details.ticket).toMatchObject({ name: request.name, whatsapp: "+5511999990000", message: request.message, status: "new", version: 1, context: { location: "checkout", cart: [{ productId: product, name: "Botton teste", quantity: 5 }] } });
    const stored = (await getPool().query("select * from commerce_support_tickets where id=$1", [id])).rows[0];
    expect(JSON.stringify(stored)).not.toContain(request.message); expect(JSON.stringify(stored)).not.toContain("5511999990000"); expect(JSON.stringify(stored.context)).not.toContain("Nome privado");
    expect((await getPool().query("select cart,revision from commerce_sessions where id=$1", [session.id])).rows[0]).toEqual({ cart, revision: 7 });
    expect(details.events).toHaveLength(1);
  });
  it("deduplicates simultaneous submissions and refuses reuse by another visitor or with changed contents", async () => {
    const { session } = await createBuyerSession(tenant), request = input();
    const results = await Promise.all([createSupportTicket(tenant, session, request), createSupportTicket(tenant, session, request)]);
    expect(results[0].reference).toBe(results[1].reference); expect(results.map(result => result.alreadyCreated).sort()).toEqual([false, true]);
    await expect(createSupportTicket(tenant, session, { ...request, message: "Uma mensagem diferente para a mesma tentativa." })).rejects.toMatchObject({ status: 409 });
    const otherVisitor = (await createBuyerSession(tenant)).session;
    await expect(createSupportTicket(tenant, otherVisitor, request)).rejects.toMatchObject({ status: 409 });
    expect((await supportTicketDetails(tenant, await idFor(results[0].reference))).events).toHaveLength(1);
  });
  it("keeps requests available across expired/deleted sessions and handles a malformed cart", async () => {
    const { session } = await createBuyerSession(tenant);
    await getPool().query("update commerce_sessions set cart='[{\"productId\":\"invalid\",\"quantity\":1}]' where id=$1", [session.id]);
    const result = await createSupportTicket(tenant, session, input()), id = await idFor(result.reference);
    await getPool().query("delete from commerce_sessions where id=$1", [session.id]);
    expect((await supportTicketDetails(tenant, id)).ticket.context.cart).toEqual([]);
    expect((await getPool().query("select session_id from commerce_support_tickets where id=$1", [id])).rows[0].session_id).toBeNull();
  });
  it("isolates lists, details, assignees and versioned internal notes by tenant", async () => {
    const { session } = await createBuyerSession(tenant);
    const result = await createSupportTicket(tenant, session, input()), id = await idFor(result.reference);
    await expect(supportTicketDetails(other, id)).rejects.toMatchObject({ status: 404 });
    expect((await supportWorkspace(other, "all", 1)).tickets).toEqual([]);
    await expect(updateSupportTicket(tenant, actor, id, { version: 1, status: "in_progress", assigneeId: foreignActor, note: "" })).rejects.toMatchObject({ status: 409 });
    const outcomes = await Promise.allSettled([0, 1].map(index => updateSupportTicket(tenant, actor, id, { version: 1, status: "in_progress", assigneeId: actor, note: `Contato privado número ${index}.` })));
    expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
    const current = await supportTicketDetails(tenant, id);
    expect(current.ticket).toMatchObject({ version: 2, status: "in_progress", assigneeId: actor }); expect(current.events).toHaveLength(2);
    expect(JSON.stringify((await getPool().query("select * from commerce_support_events where ticket_id=$1", [id])).rows)).not.toContain("Contato privado");
    const resolved = await updateSupportTicket(tenant, actor, id, { version: 2, status: "resolved", assigneeId: actor, note: "Compra retomada." });
    expect(resolved.ticket.status).toBe("resolved");
    expect((await updateSupportTicket(tenant, actor, id, { version: 3, status: "in_progress", assigneeId: actor, note: "Cliente retornou." })).events).toHaveLength(4);
  });
  it("links only a verified buyer's own order; forged references never disclose or block help", async () => {
    const own = (await createBuyerSession(tenant)).session, stranger = (await createBuyerSession(tenant)).session;
    const buyer = await customer(own); await customer(stranger);
    const order = (await getPool().query("insert into commerce_orders(tenant_id,customer_id,session_id,cart_revision,snapshot,subtotal_cents,shipping_cents,total_cents,provider) values($1,$2,$3,0,'{}',100,0,100,'manual') returning id", [tenant, buyer, own.id])).rows[0].id;
    const real = await createSupportTicket(tenant, own, { ...input(), orderId: order });
    expect((await supportTicketDetails(tenant, await idFor(real.reference))).ticket.orderId).toBe(order);
    const forged = await createSupportTicket(tenant, stranger, { ...input(), orderId: order });
    expect((await supportTicketDetails(tenant, await idFor(forged.reference))).ticket.orderId).toBeNull();
    expect(await supportPrefill(tenant, stranger)).toMatchObject({ name: "Comprador verificado", whatsapp: "" });
  });
  it("denies direct browser reads or writes of contacts and internal notes", async () => {
    const client = await getPool().connect();
    try { await client.query("set role anon"); await expect(client.query("select * from commerce_support_tickets")).rejects.toMatchObject({ code: "42501" }); await expect(client.query("select * from commerce_support_events")).rejects.toMatchObject({ code: "42501" }); }
    finally { await client.query("reset role"); client.release(); }
  });
});
