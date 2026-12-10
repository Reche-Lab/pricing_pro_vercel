import { describe, expect, it } from "vitest";
import { buildCommerceShipmentPayload } from "@/domain/commerce/shipping-payload";
import type { CommerceOrder } from "@/repositories/commerce";
import type { TenantShippingProfile } from "@/repositories/tenant-settings";
import { testCommerceBilling } from "../fixtures/commerce-checkout";

describe("shipment sender and recipient state registration", () => {
  const carrier = { originPostalCode: "12212650", destinationPostalCode: testCommerceBilling.postalCode,
    insuranceValueCents: 10000, volumes: [{ width: 15, height: 8, length: 20, weight: 0.5 }] };
  const tenant = { name: "Loja", company_phone: "11999999999", company_document: "11222333000181", postal_code: carrier.originPostalCode,
    address_line: "Rua origem", address_number: "10", district: "Centro", city: "São José dos Campos", state: "SP" } as TenantShippingProfile;
  function payload(recipientDocument: string | undefined, billingDocument = "11222333000181") {
    const order = { id: "test-order", snapshot: { address: { ...testCommerceBilling, document: recipientDocument }, billing: { ...testCommerceBilling, document: billingDocument },
      customer: { email: "buyer@example.test" }, shippingOption: { id: "melhor_envio:2" }, items: [{ name: "Botton", quantity: 3, totalCents: 10000 }] } } as unknown as CommerceOrder;
    return buildCommerceShipmentPayload(order, tenant, carrier, "1".repeat(44), "110042490114")[0];
  }
  it("sets ISENTO for the individual recipient, preserving the sender's own registration", () => {
    expect(payload("529.982.247-25")).toMatchObject({ from: { state_register: "110042490114", company_document: "11222333000181" }, to: { state_register: "ISENTO", document: "52998224725" } });
  });
  it("uses the delivery document rather than inferring exemption from billing", () => {
    const company = payload("11.222.333/0001-81", "52998224725");
    expect(company.to).toMatchObject({ company_document: "11222333000181" });
    expect(company.to).not.toHaveProperty("state_register");
    expect(payload(undefined, "52998224725").to).toMatchObject({ document: "52998224725", state_register: "ISENTO" });
  });
  it("rejects invalid recipient documents instead of silently marking them exempt", () => {
    expect(() => payload("00000000000")).toThrow("CPF/CNPJ válido");
  });
});
