// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import type { BuyerSession } from "@/repositories/commerce";
import { buyerFeedbackPreferences, createCustomerFeedback, customerFeedbackDetails, customerFeedbackWorkspace, updateCustomerFeedback } from "@/repositories/commerce-feedback";
import { feedbackQuerySchema, feedbackRequestSchema, type FeedbackContext } from "@/domain/commerce/feedback";
vi.mock("@/lib/env/server", () => ({ getServerEnv: () => ({ APP_ENCRYPTION_KEY: "local-feedback-contract-test-key-not-a-production-secret" }) }));
const url = process.env.COMMERCE_FEEDBACK_TEST_DATABASE_URL;
describe.skipIf(!url)("private feedback isolated PostgreSQL contracts", () => {
  const schema = `feedback_${randomUUID().replaceAll("-", "")}`;
  let admin: pg.Client;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_feedback_")) throw new Error("A dedicated localhost feedback test database is required.");
    admin = new pg.Client({ connectionString: url }); await admin.connect(); await admin.query(`create schema ${schema}`);
    await admin.query("do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; end $$");
    globalThis.__pricingPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 3 });
    await getPool().query(`
      create table commerce_stores(tenant_id uuid primary key);
      create table commerce_customers(id uuid primary key,tenant_id uuid,name text);
      create table commerce_sessions(id uuid primary key,tenant_id uuid,customer_id uuid,cart jsonb default '[]',revision int default 0,expires_at timestamptz default now()+interval '1 day');
      create table commerce_orders(id uuid primary key,tenant_id uuid,customer_id uuid,payment_status text default 'paid',payment_environment text default 'production',cancelled_at timestamptz,deleted_at timestamptz,total_cents int default 5000);
      create table commerce_buyer_quotes(id uuid primary key,tenant_id uuid,customer_id uuid,environment text default 'production');
      create table commerce_payment_connections(tenant_id uuid primary key,payment_environment text default 'production');
      create table app_users(id uuid primary key,name text,status text default 'active',is_super_admin boolean default false);
      create table roles(id uuid primary key,key text);
      create table tenant_members(tenant_id uuid,user_id uuid,role_id uuid,status text default 'active');
      create table permissions(id uuid,key text);
      create table role_permissions(role_id uuid,permission_id uuid);
    `);
    await getPool().query(await readFile("supabase/migrations/0108_commerce_customer_feedback.sql", "utf8"));
  });
  afterAll(async () => {
    await globalThis.__pricingPool?.end(); globalThis.__pricingPool = undefined;
    if (admin) { await admin.query(`drop schema if exists ${schema} cascade`); await admin.end(); }
  });
  const general: FeedbackContext = { journey: "general", page: "product" };
  function request(context = general, patch = {}) { return feedbackRequestSchema.parse({ requestId: randomUUID(), experience: "difficult", source: "google", topics: ["artwork"], comment: "Comentário privado para melhorar o enquadramento.", context, ...patch }); }
  async function fixture(identified = false) {
    const db = getPool(), tenant = randomUUID(), customer = randomUUID(), actor = randomUUID(), role = randomUUID(), order = randomUUID(), quote = randomUUID();
    await db.query("insert into commerce_stores values($1)", [tenant]);
    await db.query("insert into commerce_payment_connections(tenant_id) values($1)", [tenant]);
    await db.query("insert into commerce_customers values($1,$2,'Cliente de teste')", [customer, tenant]);
    await db.query("insert into app_users(id,name) values($1,'Equipe de teste')", [actor]);
    await db.query("insert into roles values($1,'admin')", [role]);
    await db.query("insert into tenant_members(tenant_id,user_id,role_id) values($1,$2,$3)", [tenant, actor, role]);
    const session = await sessionFor(tenant, identified ? customer : null);
    await db.query("insert into commerce_orders(id,tenant_id,customer_id) values($1,$2,$3)", [order, tenant, customer]);
    await db.query("insert into commerce_buyer_quotes(id,tenant_id,customer_id) values($1,$2,$3)", [quote, tenant, customer]);
    return { tenant, customer, actor, order, quote, session };
  }
  async function sessionFor(tenant: string, customer: string | null) {
    const id = randomUUID();
    await getPool().query("insert into commerce_sessions(id,tenant_id,customer_id) values($1,$2,$3)", [id, tenant, customer]);
    return { id, tenant_id: tenant, customer_id: customer, cart: [], revision: 0 } satisfies BuyerSession;
  }
  it("records a guest's optional feedback privately, encrypting text without changing the cart or order", async () => {
    const f = await fixture(), input = request();
    const before = (await getPool().query("select cart,revision from commerce_sessions where id=$1", [f.session.id])).rows[0];
    const saved = await createCustomerFeedback(f.tenant, f.session, input);
    const raw = (await getPool().query("select * from commerce_customer_feedback where id=$1", [saved.id])).rows[0];
    expect(JSON.stringify(raw)).not.toContain(input.comment);
    const details = await customerFeedbackDetails(f.tenant, saved.id!);
    expect(details.entry).toMatchObject({ experience: "difficult", source: "google", comment: input.comment, status: "new", version: 1 });
    expect(details.events).toHaveLength(1);
    expect((await getPool().query("select cart,revision from commerce_sessions where id=$1", [f.session.id])).rows[0]).toEqual(before);
    expect((await getPool().query("select total_cents from commerce_orders where id=$1", [f.order])).rows[0].total_cents).toBe(5000);
  });
  it("stores a minimal one-choice survey with no contacts, written comment or source", async () => {
    const f = await fixture();
    const saved = await createCustomerFeedback(f.tenant, f.session, request(general, { experience: "easy", source: null, topics: [], comment: "" }));
    const raw = (await getPool().query("select comment_encrypted,source,customer_id from commerce_customer_feedback where id=$1", [saved.id])).rows[0];
    expect(raw).toEqual({ comment_encrypted: null, source: null, customer_id: null });
  });
  it("deduplicates simultaneous retries and refuses reuse with different content or another visitor", async () => {
    const f = await fixture(), input = request();
    const pending = createCustomerFeedback(f.tenant, f.session, input), second = createCustomerFeedback(f.tenant, f.session, input);
    const results = [await pending, await second];
    expect(results[0].id).toBe(results[1].id); expect(results.map(item => item.alreadyCreated).sort()).toEqual([false, true]);
    await expect(createCustomerFeedback(f.tenant, f.session, { ...input, comment: "Mensagem diferente." })).rejects.toMatchObject({ status: 409 });
    await expect(createCustomerFeedback(f.tenant, await sessionFor(f.tenant, null), input)).rejects.toMatchObject({ status: 409 });
  });
  it("links verified purchases and quotes and does not invite another answer for the same document", async () => {
    const f = await fixture(true), context: FeedbackContext = { journey: "order", page: "order", orderId: f.order };
    expect(await buyerFeedbackPreferences(f.tenant, f.session, context)).toEqual({ source: null, answered: false });
    await createCustomerFeedback(f.tenant, f.session, request(context));
    const nextSession = await sessionFor(f.tenant, f.customer);
    expect(await buyerFeedbackPreferences(f.tenant, nextSession, context)).toEqual({ source: "google", answered: true });
    expect(await createCustomerFeedback(f.tenant, nextSession, request(context))).toMatchObject({ alreadyCreated: true });
    await createCustomerFeedback(f.tenant, nextSession, request({ journey: "quote", page: "quote", quoteId: f.quote }, { source: "referral" }));
    const rows = (await getPool().query("select source from commerce_customer_feedback where tenant_id=$1 order by created_at", [f.tenant])).rows;
    expect(rows.map(row => row.source)).toEqual(["google", null]);
  });
  it("never links another buyer's documents, another store's documents, or a document supplied by a guest", async () => {
    const f = await fixture(true), other = await fixture(true);
    await expect(createCustomerFeedback(f.tenant, f.session, request({ journey: "order", page: "order", orderId: other.order }))).rejects.toMatchObject({ status: 404 });
    await expect(createCustomerFeedback(f.tenant, f.session, request({ journey: "quote", page: "quote", quoteId: other.quote }))).rejects.toMatchObject({ status: 404 });
    await expect(createCustomerFeedback(other.tenant, f.session, request())).rejects.toMatchObject({ status: 409 });
    await expect(createCustomerFeedback(f.tenant, await sessionFor(f.tenant, null), request({ journey: "order", page: "order", orderId: f.order }))).rejects.toMatchObject({ status: 401 });
  });
  it.each(["pending", "refunded", "cancelled", "deleted", "test"])("does not survey an ineligible %s purchase", async state => {
    const f = await fixture(true);
    if (state === "cancelled" || state === "deleted") await getPool().query(`update commerce_orders set ${state === "cancelled" ? "cancelled_at" : "deleted_at"}=now() where id=$1`, [f.order]);
    else if (state === "test") await getPool().query("update commerce_orders set payment_environment='test' where id=$1", [f.order]);
    else await getPool().query("update commerce_orders set payment_status=$2 where id=$1", [f.order, state]);
    await expect(createCustomerFeedback(f.tenant, f.session, request({ journey: "order", page: "order", orderId: f.order }))).rejects.toMatchObject({ status: 404 });
  });
  it("blocks test quotes and a test-mode store, including general feedback", async () => {
    const f = await fixture(true);
    await getPool().query("update commerce_buyer_quotes set environment='test' where id=$1", [f.quote]);
    await expect(createCustomerFeedback(f.tenant, f.session, request({ journey: "quote", page: "quote", quoteId: f.quote }))).rejects.toMatchObject({ status: 404 });
    await getPool().query("update commerce_payment_connections set payment_environment='test' where tenant_id=$1", [f.tenant]);
    await expect(createCustomerFeedback(f.tenant, f.session, request())).rejects.toMatchObject({ status: 409 });
  });
  it("fences expired sessions and account changes before saving any feedback", async () => {
    const f = await fixture();
    await getPool().query("update commerce_sessions set expires_at=now()-interval '1 minute' where id=$1", [f.session.id]);
    await expect(createCustomerFeedback(f.tenant, f.session, request())).rejects.toMatchObject({ status: 409 });
    await getPool().query("update commerce_sessions set expires_at=now()+interval '1 day',customer_id=$2 where id=$1", [f.session.id, f.customer]);
    await expect(createCustomerFeedback(f.tenant, f.session, request())).rejects.toMatchObject({ status: 409 });
  });
  it("retains the first declared source across sessions, counts origins once, and keeps filters/pagination tenant-scoped", async () => {
    const f = await fixture(true), other = await fixture(true);
    await createCustomerFeedback(f.tenant, f.session, request());
    await createCustomerFeedback(f.tenant, await sessionFor(f.tenant, f.customer), request(general, { source: "referral", experience: "easy", topics: [], comment: "" }));
    const data = await customerFeedbackWorkspace(f.tenant, feedbackQuerySchema.parse({}));
    expect(data.summary).toMatchObject({ total: 2, easy: 1, difficult: 1, new: 2, comments: 1 });
    expect(data.sources).toEqual([{ source: "google", count: 1 }]); expect(data.topics).toEqual([{ topic: "artwork", count: 1 }]);
    expect((await customerFeedbackWorkspace(f.tenant, feedbackQuerySchema.parse({ experience: "easy" }))).entries).toHaveLength(1);
    expect((await customerFeedbackWorkspace(f.tenant, feedbackQuerySchema.parse({ page: 2 }))).entries).toEqual([]);
    expect((await customerFeedbackWorkspace(other.tenant, feedbackQuerySchema.parse({}))).summary.total).toBe(0);
  });
  it("enforces a daily session limit without consuming the idempotent retry", async () => {
    const f = await fixture(); const first = request();
    await createCustomerFeedback(f.tenant, f.session, first);
    for (let index = 1; index < 10; index++) await createCustomerFeedback(f.tenant, f.session, request());
    await expect(createCustomerFeedback(f.tenant, f.session, request())).rejects.toMatchObject({ status: 429 });
    expect(await createCustomerFeedback(f.tenant, f.session, first)).toMatchObject({ alreadyCreated: true });
  });
  it("scopes details/assignees by tenant and records encrypted, optimistic-concurrency protected treatment history", async () => {
    const f = await fixture(), other = await fixture(); const saved = await createCustomerFeedback(f.tenant, f.session, request());
    await expect(customerFeedbackDetails(other.tenant, saved.id!)).rejects.toMatchObject({ status: 404 });
    await expect(updateCustomerFeedback(f.tenant, f.actor, { id: saved.id!, version: 1, status: "in_progress", assigneeId: other.actor, note: "" })).rejects.toMatchObject({ status: 409 });
    const update = { id: saved.id!, version: 1, status: "in_progress" as const, assigneeId: f.actor, note: "Nota interna privada para a equipe." };
    const first = updateCustomerFeedback(f.tenant, f.actor, update), second = updateCustomerFeedback(f.tenant, f.actor, update);
    const outcomes = await Promise.allSettled([first, second]);
    expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
    const current = await customerFeedbackDetails(f.tenant, saved.id!);
    expect(current.entry).toMatchObject({ version: 2, assigneeId: f.actor, status: "in_progress" }); expect(current.events).toHaveLength(2);
    expect(current.events.some(event => event.note === update.note && event.actor === "Equipe de teste")).toBe(true);
    const raw = (await getPool().query("select * from commerce_customer_feedback_events where feedback_id=$1", [saved.id])).rows;
    expect(JSON.stringify(raw)).not.toContain(update.note);
    await updateCustomerFeedback(f.tenant, f.actor, { ...update, version: 2, status: "resolved", note: "" });
    expect((await getPool().query("select resolved_at is not null as resolved from commerce_customer_feedback where id=$1", [saved.id])).rows[0].resolved).toBe(true);
    await updateCustomerFeedback(f.tenant, f.actor, { ...update, version: 3, status: "new", note: "Reaberto para revisão." });
    expect((await getPool().query("select resolved_at from commerce_customer_feedback where id=$1", [saved.id])).rows[0].resolved_at).toBeNull();
  });
  it("keeps private records protected by RLS and available after a visitor session expires or is removed", async () => {
    const f = await fixture(); const saved = await createCustomerFeedback(f.tenant, f.session, request());
    await getPool().query("delete from commerce_sessions where id=$1", [f.session.id]);
    expect((await customerFeedbackDetails(f.tenant, saved.id!)).entry.comment).toContain("Comentário privado");
    const tables = (await getPool().query("select relrowsecurity from pg_class where relnamespace=$1::regnamespace and relname in ('commerce_customer_feedback','commerce_customer_feedback_events')", [schema])).rows;
    expect(tables).toHaveLength(2); expect(tables.every(row => row.relrowsecurity)).toBe(true);
  });
});
