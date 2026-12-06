import type { NfcDocument } from "@/domain/commerce/nfc";

function escape(value: string) { return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,"); }
function fold(line: string) {
  let result = "", current = "";
  for (const char of line) {
    if (Buffer.byteLength(current + char, "utf8") > 75) { result += `${current}\r\n`; current = " "; }
    current += char;
  }
  return result + current;
}
export function nfcVcard(page: NfcDocument) {
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${escape(page.title)}`, `N:;${escape(page.title)};;;`,
    ...(page.company ? [`ORG:${escape(page.company)}`] : []), ...(page.role ? [`TITLE:${escape(page.role)}`] : []),
    ...(page.email ? [`EMAIL;TYPE=INTERNET:${escape(page.email)}`] : []), ...(page.phone ? [`TEL;TYPE=CELL:${escape(page.phone)}`] : []),
    ...page.links.map(link => `URL:${escape(link.url)}`), "END:VCARD"];
  return lines.map(fold).join("\r\n") + "\r\n";
}
