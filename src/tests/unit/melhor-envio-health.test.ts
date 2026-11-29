// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withManagedMelhorEnvio, checkCarrierHealth } from "@/services/melhor-envio/managed-connection";
import { loadMonitoredConnection, recordCarrierHealth, claimHealthLease, releaseHealthLease } from "@/repositories/melhor-envio-health";
import { getPool } from "@/lib/db/client";
import { MelhorEnvioRequestError, refreshMelhorEnvioToken } from "@/services/melhor-envio/melhor-envio";
import { credentialsFromToken, tokenExpiresAt } from "@/services/melhor-envio/token-lifecycle";
import type { IntegrationConnectionRow } from "@/repositories/integrations";
vi.mock("@/lib/db/client", () => ({ getPool: vi.fn() }));
vi.mock("@/repositories/melhor-envio-health", () => ({ loadMonitoredConnection: vi.fn(), recordCarrierHealth: vi.fn(), claimHealthLease: vi.fn(), releaseHealthLease: vi.fn() }));
vi.mock("@/repositories/integrations", () => ({ decryptIntegrationCredentials: (row: IntegrationConnectionRow) => JSON.parse(row.credentials_encrypted!) }));
vi.mock("@/lib/crypto/secrets", () => ({ encryptTenantSecret: JSON.stringify }));
vi.mock("@/services/melhor-envio/melhor-envio", async original => ({ ...await original<object>(), refreshMelhorEnvioToken: vi.fn() }));
let connection: IntegrationConnectionRow;
const query = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  connection = { id: "connection", provider: "melhor_envio", status: "active", settings: {}, credentials_encrypted: JSON.stringify({ accessToken: "old-token", refreshToken: "old-refresh", clientId: "client", clientSecret: "secret" }) };
  vi.mocked(loadMonitoredConnection).mockImplementation(async () => ({ ...connection }));
  vi.mocked(claimHealthLease).mockResolvedValue(true);
  vi.mocked(releaseHealthLease).mockResolvedValue(undefined);
  vi.mocked(refreshMelhorEnvioToken).mockResolvedValue({ access_token: "new-token", refresh_token: "new-refresh", expires_in: 2592000 });
  query.mockImplementation(async (sql: string, values: unknown[]) => { if (sql.startsWith("update integration_connections")) connection.credentials_encrypted = String(values[1]); return { rows: [], rowCount: 1 }; });
  vi.mocked(getPool).mockReturnValue({ query } as never);
});
afterEach(() => vi.unstubAllGlobals());
describe("managed carrier authorization and health", () => {
  it("retries exactly once after a definitive 401 and saves the rotated token", async () => {
    const operation = vi.fn().mockRejectedValueOnce(new MelhorEnvioRequestError("Unauthenticated.", 401, null)).mockResolvedValue({ label: "done" });
    expect(await withManagedMelhorEnvio("tenant", operation)).toEqual({ label: "done" });
    expect(operation).toHaveBeenCalledTimes(2); expect(operation.mock.calls[0][1].accessToken).toBe("old-token"); expect(operation.mock.calls[1][1].accessToken).toBe("new-token");
    expect(refreshMelhorEnvioToken).toHaveBeenCalledOnce();
    expect(recordCarrierHealth).toHaveBeenLastCalledWith("tenant", connection.credentials_encrypted, "connected", null, 200, expect.any(Number));
  });
  it.each([new Error("timeout"), new MelhorEnvioRequestError("gateway", 502, null)])("never replays a purchase on network errors or provider failure (%s)", async error => {
    const purchase = vi.fn().mockRejectedValue(error);
    await expect(withManagedMelhorEnvio("tenant", purchase)).rejects.toBe(error);
    expect(purchase).toHaveBeenCalledOnce(); expect(refreshMelhorEnvioToken).not.toHaveBeenCalled();
    expect(vi.mocked(recordCarrierHealth).mock.calls.at(-1)?.[2]).toBe("temporarily_unavailable");
  });
  it("renews proactively before expiration and sends the operation only with the current token", async () => {
    connection.credentials_encrypted = JSON.stringify({ ...JSON.parse(connection.credentials_encrypted!), accessTokenExpiresAt: new Date(Date.now() + 3600000).toISOString() });
    const operation = vi.fn().mockResolvedValue("ok");
    await withManagedMelhorEnvio("tenant", operation);
    expect(operation).toHaveBeenCalledOnce(); expect(operation.mock.calls[0][1].accessToken).toBe("new-token");
    expect(query.mock.calls[0][0]).toContain("credentials_encrypted=$3 and settings=$4::jsonb");
  });
  it("classifies rejected refresh grants as reconnection, not transient outages", async () => {
    vi.mocked(refreshMelhorEnvioToken).mockRejectedValue(new MelhorEnvioRequestError("invalid_grant", 400, { error: "invalid_grant" }));
    await expect(withManagedMelhorEnvio("tenant", async () => { throw new MelhorEnvioRequestError("Unauthenticated.", 401, null); })).rejects.toMatchObject({ status: 401, healthState: "reconnect_required" });
    expect(vi.mocked(recordCarrierHealth).mock.calls.at(-1)?.[2]).toBe("reconnect_required");
  });
  it("does not turn an unavailable refresh endpoint into a request for reauthorization", async () => {
    vi.mocked(refreshMelhorEnvioToken).mockRejectedValue(new MelhorEnvioRequestError("unavailable", 503, null));
    await expect(withManagedMelhorEnvio("tenant", async () => { throw new MelhorEnvioRequestError("Unauthenticated.", 401, null); })).rejects.toMatchObject({ status: 503, healthState: "temporarily_unavailable" });
  });
  it("records missing permissions without attempting another payment or refresh", async () => {
    const operation = vi.fn().mockRejectedValue(new MelhorEnvioRequestError("Forbidden", 403, null));
    await expect(withManagedMelhorEnvio("tenant", operation)).rejects.toMatchObject({ status: 403 });
    expect(operation).toHaveBeenCalledOnce(); expect(refreshMelhorEnvioToken).not.toHaveBeenCalled();
    expect(vi.mocked(recordCarrierHealth).mock.calls.at(-1)?.[2]).toBe("permission_required");
  });
  it("probes an authenticated read-only endpoint without consuming or exposing cart data", async () => {
    const cancel = vi.fn(), json = vi.fn(), fetcher = vi.fn(async () => ({ ok: true, status: 200, body: { cancel }, json })); vi.stubGlobal("fetch", fetcher);
    await checkCarrierHealth("tenant");
    expect(fetcher).toHaveBeenCalledWith("https://www.melhorenvio.com.br/api/v2/me/cart", expect.objectContaining({ method: "GET", redirect: "error" }));
    expect(json).not.toHaveBeenCalled(); expect(cancel).toHaveBeenCalledOnce();
    expect(query.mock.calls.every(([, values]) => !values || values[0] === "tenant")).toBe(true);
  });
  it("respects the tenant check cooldown and skips disabled integrations", async () => {
    query.mockResolvedValue({ rows: [{ checked_at: new Date(), next_check_at: new Date(Date.now() + 3600000) }] });
    await checkCarrierHealth("tenant", true); expect(claimHealthLease).not.toHaveBeenCalled();
    connection.status = "disabled"; await checkCarrierHealth("tenant"); expect(claimHealthLease).not.toHaveBeenCalled();
  });
  it("captures token lifetime without interpreting a decoded JWT as proof of connection", () => {
    const now = Date.now(), token = { access_token: "opaque", refresh_token: "rotated", expires_in: 2592000 };
    const credentials = credentialsFromToken({}, token, now);
    expect(tokenExpiresAt(credentials)).toBe(now + 2592000000);
    expect(Date.parse(credentials.refreshTokenExpiresAt!)).toBe(now + 45 * 86400000);
    expect(tokenExpiresAt({ accessToken: "not-a-jwt" })).toBeNull();
  });
});
