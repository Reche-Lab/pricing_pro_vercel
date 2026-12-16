// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ query: vi.fn(), request: vi.fn(), encrypted: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getPool: () => ({ query: mocks.query }) }));
vi.mock("@/repositories/commerce", () => ({ commerceTransaction: async (fn: (client: unknown) => unknown) => fn({ query: mocks.query }) }));
vi.mock("@/services/commerce/olist-client", () => ({ commerceOlistRequest: mocks.request }));
vi.mock("@/lib/crypto/secrets", () => ({ encryptTenantSecret: mocks.encrypted }));
import { readOrderFiscalSnapshot, reviewOrderFiscal, changeOrderFiscal } from "@/services/commerce/order-fiscal";
import { buildOlistContactFiscalUpdate } from "@/services/commerce/olist-contact-update";
import { fiscalActionSchema } from "@/domain/commerce/fiscal-review";
import type { CommerceOrder } from "@/repositories/commerce";
import type { CommerceOlistJob } from "@/domain/commerce/olist";
import { testCommerceBilling } from "../fixtures/commerce-checkout";

const fields = { name: "Empresa LTDA", stateRegistration: "110042490114" }, document = "11222333000181";
const clone = <T,>(value: T): T => structuredClone(value);
let order: CommerceOrder, job: CommerceOlistJob, contact: Record<string, unknown>, invoice: Record<string, unknown>, events: { type: string; metadata: Record<string, unknown> }[], timeline: string[], rejectionProof: boolean;
beforeEach(() => {
  vi.clearAllMocks(); rejectionProof = false;
  order = { id: "order", tenant_id: "tenant", payment_status: "paid", payment_environment: "production", cancelled_at: null, deleted_at: null, total_cents: 1000,
    snapshot: { billing: { ...testCommerceBilling, ...fields, document, personType: "J" }, address: { ...testCommerceBilling, name: "Outro destinatário" }, items: [{ totalCents: 1000 }], customer: { name: "Conta da loja" } } } as unknown as CommerceOrder;
  job = { customer_id: "11", sales_order_id: "22", invoice_id: "33", invoice_status: 5, status: "review", attempt_stage: "invoice_authorize", authorization_requested_at: "2026-12-15", email_requested_at: "2026-12-15", expedition_id: null } as CommerceOlistJob;
  contact = { id: 11, nome: fields.name, cpfCnpj: document, inscricaoEstadual: fields.stateRegistration, endereco: { uf: "SP", endereco: "Rua preservada", numero: "1" }, email: "financeiro@example.test", emailNfe: "nfe@example.test", tipos: [{ id: 2, descricao: "Cliente" }], situacao: "B", codigo: "ERP-11", limiteCredito: 0 };
  invoice = { id: 33, numero: "123", valor: 10, situacao: 5, cliente: clone(contact) }; events = []; timeline = [];
  mocks.encrypted.mockImplementation(value => `encrypted:${JSON.stringify(value)}`);
  mocks.query.mockImplementation(async (sql: string, args: unknown[] = []) => {
    if (sql.includes("select o.*,to_jsonb(j)")) return { rows: [{ ...clone(order), job: clone(job) }] };
    if (sql.includes("as confirmed")) return { rows: [{ confirmed: rejectionProof }] };
    if (sql.includes("insert into commerce_olist_leases")) return { rows: [{ token: args[1] }], rowCount: 1 };
    if (sql.startsWith("select * from commerce_orders")) return { rows: [clone(order)] };
    if (sql.startsWith("select * from commerce_olist_orders")) return { rows: [clone(job)] };
    if (sql.startsWith("select settings")) return { rows: [{ settings: { enabled: true } }] };
    if (sql.startsWith("select lock_key")) return { rows: [{}, {}], rowCount: 2 };
    if (sql.startsWith("update commerce_orders")) { order.snapshot.billing = JSON.parse(String(args[2])); return { rowCount: 1 }; }
    if (sql.includes("update commerce_olist_orders set status='blocked'")) { job.status = "blocked"; if (args[3] === 5) job.invoice_status = 5; return { rowCount: 1 }; }
    if (sql.includes("update commerce_olist_orders set status='pending'")) { job = { ...job, status: "pending", attempt_stage: null, authorization_requested_at: null, email_requested_at: null, invoice_status: job.invoice_id ? 1 : null }; return { rowCount: 1 }; }
    if (sql.startsWith("insert into commerce_order_events")) {
      const type = sql.match(/'olist\.[a-z_]+'/)![0].slice(1, -1); events.push({ type, metadata: JSON.parse(String(args[2])) }); timeline.push(type); return { rowCount: 1 };
    }
    if (sql.startsWith("delete from commerce_olist_leases")) return { rowCount: 2 };
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  mocks.request.mockImplementation(async (_tenant, path, method = "GET", body) => {
    if (path === "/contatos/11" && method === "GET") return clone(contact);
    if (path === "/notas/33" && method === "GET") return clone(invoice);
    if (path === "/contatos/11" && method === "PUT") { timeline.push("PUT contact"); contact = { ...contact, ...body }; return {}; }
    throw new Error(`Unexpected ERP mutation: ${method} ${path}`);
  });
});
const read = () => readOrderFiscalSnapshot(order, job, path => mocks.request("tenant", path));
describe("fiscal snapshot and ERP boundaries", () => {
  it("shows rejected notes as editable but never ready to emit", async () => {
    const { review } = await read(); expect(review.editable).toBe(true); expect(review.canResume).toBe(false); expect(review.invoice?.status).toBe(5);
    expect(JSON.stringify(review)).not.toContain("financeiro@example.test");
  });
  it.each([2, 3, 4, 6, 7, 10])( "blocks changes for live invoice status %i even if local state is rejected", async status => {
    invoice.situacao = status;
    const { review } = await read(); expect(review.editable).toBe(false); expect(review.canResume).toBe(false);
  });
  it("never clears an uncertain authorization based only on a pending invoice", async () => {
    invoice.situacao = 1; job.invoice_status = 1;
    expect((await read()).review.editable).toBe(false);
    job.invoice_status = 5;
    expect((await read()).review.canResume).toBe(true);
  });
  it("rejects wrong customer, wrong note, total mismatch and invalid CNPJ", async () => {
    contact.cpfCnpj = "27865757000102"; await expect(read()).rejects.toThrow(/CNPJ/); contact.cpfCnpj = document;
    invoice.id = 44; await expect(read()).rejects.toThrow(/diverge/); invoice.id = 33;
    invoice.valor = 11; await expect(read()).rejects.toThrow(/diverge/); invoice.valor = 10;
    order.snapshot.billing!.document = "11111111111111"; await expect(read()).rejects.toThrow(/CNPJ/);
  });
  it("rejects stale review tokens and refuses to resume a rejected note", async () => {
    const { review } = await read(); contact.codigo = "MANUAL-CHANGE";
    await expect(changeOrderFiscal("tenant", "order", "actor", { action: "update", fields, reviewToken: review.reviewToken, note: "Correção solicitada" })).rejects.toThrow(/mudaram/);
    expect(events).toEqual([]);
    const fresh = (await read()).review;
    await expect(changeOrderFiscal("tenant", "order", "actor", { action: "resume", reviewToken: fresh.reviewToken, note: "Cliente confirmou IE" })).rejects.toThrow(/pendente/);
    expect(mocks.request.mock.calls.filter(call => call[2] === "PUT")).toHaveLength(0);
  });
  it("preserves all unrelated writable data and strips read-only ERP fields", () => {
    const payload = buildOlistContactFiscalUpdate({ ...contact, dataCriacao: "2020", unknown: "no" }, { name: "Razão atualizada", stateRegistration: "ISENTO" });
    expect(payload).toMatchObject({ nome: "Razão atualizada", inscricaoEstadual: "ISENTO", email: contact.email, emailNfe: contact.emailNfe, cpfCnpj: document, endereco: contact.endereco, tipos: [2] });
    expect(payload).not.toHaveProperty("id"); expect(payload).not.toHaveProperty("dataCriacao"); expect(payload).not.toHaveProperty("unknown"); expect(payload).not.toHaveProperty("limiteCredito");
  });
  it("requires explicit confirmation, reason and a nonempty IE without accepting identity overrides", () => {
    const body = { action: "update", reviewToken: "a".repeat(64), fields, note: "Cliente confirmou", confirmed: true };
    expect(fiscalActionSchema.safeParse(body).success).toBe(true);
    for (const patch of [{ confirmed: false }, { confirmed: undefined }, { note: "" }, { fields: { ...fields, document } }, { fields: { ...fields, stateRegistration: "" } }, { tenantId: "another" }])
      expect(fiscalActionSchema.safeParse({ ...body, ...patch }).success).toBe(false);
  });
});
describe("fiscal corrections with durable audit", () => {
  it("uses rejection proof from the same invoice and authorization attempt after a local-only status sync", async () => {
    invoice.situacao = 1; job.invoice_status = 1; job.attempts = 3;
    expect((await reviewOrderFiscal("tenant", "order")).canResume).toBe(false);
    rejectionProof = true;
    const review = await reviewOrderFiscal("tenant", "order"); expect(review.canResume).toBe(true);
    const proofQuery = mocks.query.mock.calls.find(call => call[0].includes("as confirmed"));
    expect(proofQuery?.[1]).toEqual(["tenant", "order", "33", "3", "2026-12-15T00:00:00.000Z"]);
    expect(proofQuery?.[0]).toContain("metadata->>'authorization_attempts'=$4::text");
    const result = await changeOrderFiscal("tenant", "order", "actor", { action: "resume", reviewToken: review.reviewToken, note: "Nota corrigida após sincronização" });
    expect(result.resumed).toBe(true); expect(job.invoice_id).toBe("33");
    expect(mocks.request.mock.calls.every(call => !call[2] || call[2] === "GET")).toBe(true);
  });
  it("saves the declaration and audit before the ERP write, preserving the original note and attempt markers", async () => {
    const before = clone(order), review = await reviewOrderFiscal("tenant", "order");
    const result = await changeOrderFiscal("tenant", "order", "actor", { action: "update", reviewToken: review.reviewToken, fields: { name: "Razão nova", stateRegistration: "ISENTO" }, note: "Cliente confirmou isenção" });
    expect(order.snapshot.billing).toMatchObject({ name: "Razão nova", stateRegistration: "ISENTO", document });
    expect(order.snapshot.address).toEqual(before.snapshot.address); expect(order.snapshot.items).toEqual(before.snapshot.items); expect(order.snapshot.customer).toEqual(before.snapshot.customer);
    expect(order.total_cents).toBe(1000); expect(result.resumed).toBe(false);
    expect(job).toMatchObject({ invoice_id: "33", attempt_stage: "invoice_authorize", authorization_requested_at: "2026-12-15", status: "blocked" });
    expect(timeline).toEqual(["olist.fiscal_update_requested", "PUT contact", "olist.fiscal_update_checked"]);
    expect(events[0].metadata).toMatchObject({ actor: "actor", note: "Cliente confirmou isenção", changes_encrypted: expect.stringContaining("encrypted:") });
    expect(events[0].metadata).not.toHaveProperty("before");
    expect(mocks.request.mock.calls.filter(call => call[2] && call[2] !== "GET").map(call => [call[1], call[2]])).toEqual([["/contatos/11", "PUT"]]);
  });
  it("keeps the order blocked after an uncertain contact update and reconciles before retrying", async () => {
    const review = await reviewOrderFiscal("tenant", "order");
    const implementation = mocks.request.getMockImplementation()!;
    mocks.request.mockImplementation(async (...args) => { const result = await implementation(...args); if (args[2] === "PUT") throw new Error("Response lost"); return result; });
    await expect(changeOrderFiscal("tenant", "order", "actor", { action: "update", reviewToken: review.reviewToken, fields: { ...fields, stateRegistration: "ISENTO" }, note: "Cliente confirmou" })).rejects.toThrow(/salvos no pedido/);
    expect(job.status).toBe("blocked"); expect(job.attempt_stage).toBe("invoice_authorize");
    expect(order.snapshot.billing!.stateRegistration).toBe("ISENTO");
    mocks.request.mockImplementation(implementation);
    const after = await reviewOrderFiscal("tenant", "order");
    const count = mocks.request.mock.calls.filter(call => call[2] === "PUT").length;
    await changeOrderFiscal("tenant", "order", "actor", { action: "update", reviewToken: after.reviewToken, fields: { ...fields, stateRegistration: "ISENTO" }, note: "Conferência após falha" });
    expect(mocks.request.mock.calls.filter(call => call[2] === "PUT")).toHaveLength(count);
  });
  it("resumes only the same confirmed pending invoice after an explicit second approval", async () => {
    invoice.situacao = 1;
    const review = await reviewOrderFiscal("tenant", "order"); expect(review.canResume).toBe(true);
    const result = await changeOrderFiscal("tenant", "order", "actor", { action: "resume", reviewToken: review.reviewToken, note: "Nota corrigida e conferida" });
    expect(result.resumed).toBe(true); expect(job).toMatchObject({ invoice_id: "33", invoice_status: 1, status: "pending", attempt_stage: null, authorization_requested_at: null });
    expect(events[0].type).toBe("olist.fiscal_resume_confirmed");
    expect(mocks.request.mock.calls.every(call => !call[2] || call[2] === "GET")).toBe(true);
  });
});
