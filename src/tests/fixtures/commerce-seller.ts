import type { StoreSeller } from "@/domain/commerce/seller";
import { discoverySettings } from "./commerce-discovery";

export const testStoreSeller: StoreSeller = {
  companyName: "Empresa de teste", document: "11222333000181", phone: "11999990000",
  address: { street: "Rua Exemplo", number: "42", complement: "Sala 2", district: "Centro", city: "São Paulo", state: "SP", postalCode: "01001000" },
};
export const testSellerSettings = { ...discoverySettings, seller: testStoreSeller };
