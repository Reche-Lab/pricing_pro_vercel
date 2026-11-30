// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { filterMelhorEnvioServices, melhorEnvioServicesSelectionSchema, parseMelhorEnvioServices, selectedMelhorEnvioServices } from "@/domain/shipping/melhor-envio-services";
import { buildMelhorEnvioQuotePayload, quoteMelhorEnvioShipping } from "@/services/melhor-envio/melhor-envio";
const packaging = { boxesNeeded: 1, grossWeightPerBoxKg: .4, box: { widthCm: 12, heightCm: 4, lengthCm: 20 } };
const input = { originPostalCode: "12212650", destinationPostalCode: "04026090", declaredValue: 50, packaging };
afterEach(() => vi.unstubAllGlobals());
describe("tenant carrier services", () => {
  it("reads provider IDs without hard-coding PAC, SEDEX or Mini identifiers", () => {
    expect(parseMelhorEnvioServices([{ id: 101, name: "PAC", company: { name: "Correios" } }, { id: "205", name: "SEDEX", company: { name: "Correios" } }, { id: "invalid", name: "Mini" }, { id: 101, name: "PAC", company: { name: "Correios" } }])).toEqual([{ id: "101", name: "PAC", company: "Correios" }, { id: "205", name: "SEDEX", company: "Correios" }]);
    expect(parseMelhorEnvioServices(null)).toEqual([]);
  });
  it("requires at least one valid service and rejects tenant overrides or unsupported fields", () => {
    expect(melhorEnvioServicesSelectionSchema.safeParse({ services: [] }).success).toBe(false);
    expect(melhorEnvioServicesSelectionSchema.safeParse({ services: ["1"], tenantId: "other" }).success).toBe(false);
    expect(melhorEnvioServicesSelectionSchema.safeParse({ services: ["1,2"] }).success).toBe(false);
  });
  it("keeps old tenants unrestricted until they select services, and narrows explicit requests", () => {
    expect(selectedMelhorEnvioServices({})).toEqual([]);
    expect(selectedMelhorEnvioServices({ services: [] }, ["17"])).toEqual(["17"]);
    expect(selectedMelhorEnvioServices({ services: ["1", "2"] }, ["2", "17"])).toEqual(["2"]);
    expect(buildMelhorEnvioQuotePayload(input as never, { services: ["1", "2"] }).services).toBe("1,2");
    expect(() => buildMelhorEnvioQuotePayload({ ...input, serviceIds: ["17"] } as never, { services: ["1", "2"] })).toThrow("não está liberado");
  });
  it("filters disabled services out even if the provider ignores the request selection", async () => {
    const results = [{ id: 1, name: "PAC" }, { id: 2, name: "SEDEX" }, { id: 17, name: "Mini" }];
    expect(filterMelhorEnvioServices(results, ["1", "2"])).toHaveLength(2);
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(results)));
    vi.stubGlobal("fetch", fetch);
    expect(await quoteMelhorEnvioShipping(input as never, { services: ["1", "2"] }, { accessToken: "secret" })).toEqual(results.slice(0, 2));
    expect(JSON.parse(fetch.mock.calls[0][1].body).services).toBe("1,2");
  });
});
