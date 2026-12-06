import { createHash } from "node:crypto";
import type { CartLine } from "@/domain/commerce/schemas";
export function nfcOrderFingerprint(lines: CartLine[]) {
  return createHash("sha256").update(JSON.stringify(lines.filter(line => line.nfc?.mode === "team").map(line => ({ id: line.id, quantity: line.quantity, nfc: line.nfc })))).digest("hex");
}
