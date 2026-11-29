// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPool } from "@/lib/db/client";
import { encryptTenantSecret } from "@/lib/crypto/secrets";
import { decryptIntegrationCredentials } from "@/repositories/integrations";
import { withManagedMelhorEnvio, checkCarrierHealth } from "@/services/melhor-envio/managed-connection";
import { loadMonitoredConnection, ensureCarrierHealth, invalidateCarrierHealth, recordCarrierHealth, readCarrierHealth } from "@/repositories/melhor-envio-health";
import { refreshMelhorEnvioToken, MelhorEnvioRequestError } from "@/services/melhor-envio/melhor-envio";
import { processCarrierHealthEmails } from "@/services/melhor-envio/health-emails";
import { sendEmail } from "@/services/email/invite-email";
vi.mock("@/services/melhor-envio/melhor-envio", async original => ({ ...await original<object>(), refreshMelhorEnvioToken: vi.fn() }));
vi.mock("@/services/email/invite-email", () => ({ sendEmail: vi.fn() }));
const url = process.env.COMMERCE_TEST_DATABASE_URL;
describe.skipIf(!url)("isolated carrier health and rotating OAuth tokens", () => {
  beforeAll(() => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_")) throw new Error("Isolated local database required");
    vi.stubEnv("DATABASE_URL", url); vi.stubEnv("DATABASE_SSL", "false"); vi.stubEnv("APP_URL", "https://platform.example.test");
  });
  beforeEach(() => { vi.mocked(refreshMelhorEnvioToken).mockReset().mockResolvedValue({ access_token: "new-token", refresh_token: "new-refresh", expires_in: 2592000 }); vi.mocked(sendEmail).mockReset().mockResolvedValue({ sent: true, provider: "smtp", message: "mock SMTP" }); });
  afterAll(async () => { await getPool().end(); globalThis.__pricingPool = undefined; vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  async function fixture() {
    const tenantId = (await getPool().query("insert into tenants(name,slug) values('Empresa teste',$1) returning id", [`health-${randomUUID()}`])).rows[0].id;
    const encrypted = encryptTenantSecret({ accessToken: "old-token", refreshToken: "old-refresh", clientId: "client", clientSecret: "private-client-secret" });
    await getPool().query("insert into integration_connections(tenant_id,provider,status,settings,credentials_encrypted) values($1,'melhor_envio','active','{}',$2)", [tenantId, encrypted]);
    await ensureCarrierHealth(tenantId);
    return { tenantId, encrypted };
  }
  it("serializes two concurrent refreshes, persists the rotated refresh token and never logs credentials", async () => {
    const f = await fixture(); let release!: () => void, started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; }), entered = new Promise<void>(resolve => { started = resolve; });
    vi.mocked(refreshMelhorEnvioToken).mockImplementationOnce(async () => { started(); await gate; return { access_token: "new-token", refresh_token: "new-refresh", expires_in: 2592000 }; });
    const operation = async (_settings: unknown, credentials: { accessToken?: string }) => { if (credentials.accessToken === "old-token") throw new MelhorEnvioRequestError("Unauthenticated.", 401, null); return "ok"; };
    const first = withManagedMelhorEnvio(f.tenantId, operation); await entered;
    const second = withManagedMelhorEnvio(f.tenantId, operation); release();
    expect(await Promise.all([first, second])).toEqual(["ok", "ok"]); expect(refreshMelhorEnvioToken).toHaveBeenCalledOnce();
    const connection = (await loadMonitoredConnection(f.tenantId))!;
    expect(decryptIntegrationCredentials(connection)).toMatchObject({ accessToken: "new-token", refreshToken: "new-refresh" });
    expect(await readCarrierHealth(f.tenantId, true)).toMatchObject({ state: "connected", configured: true });
    const logs = JSON.stringify((await getPool().query("select metadata,message from integration_logs where tenant_id=$1", [f.tenantId])).rows);
    expect(logs).not.toContain("private-client-secret"); expect(logs).not.toContain("old-token"); expect(logs).not.toContain("new-refresh");
  });
  it("does not let an old request mark a newly authorized connection as disconnected", async () => {
    const f = await fixture(), encrypted = encryptTenantSecret({ accessToken: "oauth-reconnected", clientId: "client", clientSecret: "secret" });
    await getPool().query("update integration_connections set credentials_encrypted=$2 where tenant_id=$1 and provider='melhor_envio'", [f.tenantId, encrypted]);
    await invalidateCarrierHealth(f.tenantId, encrypted);
    await recordCarrierHealth(f.tenantId, f.encrypted, "reconnect_required", "old_failure", 401);
    expect((await readCarrierHealth(f.tenantId, false)).state).toBe("unknown");
    await recordCarrierHealth(f.tenantId, encrypted, "connected", null, 200);
    const other = await fixture(); expect((await readCarrierHealth(other.tenantId, false)).state).toBe("unknown");
    expect((await readCarrierHealth(f.tenantId, false)).state).toBe("connected");
  });
  it("distinguishes temporary outages from rejected grants and does not expose credentials in the status view", async () => {
    const f = await fixture(); vi.stubGlobal("fetch", vi.fn(async () => new Response("temporary", { status: 503 })));
    await checkCarrierHealth(f.tenantId, true);
    expect((await readCarrierHealth(f.tenantId, false)).state).toBe("temporarily_unavailable");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rejected", { status: 401 })));
    vi.mocked(refreshMelhorEnvioToken).mockRejectedValue(new MelhorEnvioRequestError("invalid_grant", 400, { error: "invalid_grant" }));
    await getPool().query("update melhor_envio_connection_health set checked_at=now()-interval '2 minutes' where tenant_id=$1", [f.tenantId]);
    await checkCarrierHealth(f.tenantId, true);
    const view = await readCarrierHealth(f.tenantId, false);
    expect(view.state).toBe("reconnect_required"); expect(view.history).toEqual([]); expect(JSON.stringify(view)).not.toContain("token");
  });
  it("keeps a rejected grant visible when another request succeeds with the same old token", async () => {
    const f = await fixture();
    await recordCarrierHealth(f.tenantId, f.encrypted, "reconnect_required", "authorization_rejected", 401);
    await recordCarrierHealth(f.tenantId, f.encrypted, "connected", null, 200);
    expect((await readCarrierHealth(f.tenantId, false)).state).toBe("reconnect_required");
    const next = encryptTenantSecret({ accessToken: "new", refreshToken: "new-refresh" });
    await getPool().query("update integration_connections set credentials_encrypted=$2 where tenant_id=$1 and provider='melhor_envio'", [f.tenantId, next]);
    await recordCarrierHealth(f.tenantId, next, "connected", null, 200);
    expect((await readCarrierHealth(f.tenantId, false)).state).toBe("connected");
  });
  it("creates one email per active tenant administrator and incident, and suppresses alerts after recovery", async () => {
    const f = await fixture(), owner = (await getPool().query("insert into app_users(email,name,password_hash,status) values($1,'Responsável','unused','active') returning id", [`owner-${randomUUID()}@example.test`])).rows[0].id;
    await getPool().query("insert into tenant_members(tenant_id,user_id,role_id,status) select $1,$2,id,'active' from roles where key='owner'", [f.tenantId, owner]);
    await getPool().query("update melhor_envio_connection_health set email_alerts=true where tenant_id=$1", [f.tenantId]);
    await recordCarrierHealth(f.tenantId, f.encrypted, "reconnect_required", "authorization_rejected", 401);
    await recordCarrierHealth(f.tenantId, f.encrypted, "reconnect_required", "authorization_rejected", 401);
    expect((await getPool().query("select * from melhor_envio_health_emails where tenant_id=$1", [f.tenantId])).rowCount).toBe(1);
    await processCarrierHealthEmails(); expect(sendEmail).toHaveBeenCalledOnce();
    expect(vi.mocked(sendEmail).mock.calls[0][0].text).toContain("https://platform.example.test/settings?section=melhor-envio");
    await processCarrierHealthEmails(); expect(sendEmail).toHaveBeenCalledOnce();
    await invalidateCarrierHealth(f.tenantId, f.encrypted);
    await recordCarrierHealth(f.tenantId, f.encrypted, "connected", null, 200);
    await recordCarrierHealth(f.tenantId, f.encrypted, "reconnect_required", "authorization_rejected", 401);
    expect((await getPool().query("select * from melhor_envio_health_emails where tenant_id=$1", [f.tenantId])).rowCount).toBe(2);
    await invalidateCarrierHealth(f.tenantId, f.encrypted);
    await recordCarrierHealth(f.tenantId, f.encrypted, "connected", null, 200);
    await processCarrierHealthEmails(); expect(sendEmail).toHaveBeenCalledOnce();
  });
});
