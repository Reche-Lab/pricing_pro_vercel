import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import sharp from "sharp";
import type { CommerceOrder } from "@/repositories/commerce";
import type { PrintArtwork, ImpositionPlan } from "@/services/artwork/imposition";
import { mmToPoints } from "@/services/artwork/production";
import type { ProductionPrintOptions } from "@/domain/commerce/production-print";
import type { DeliveryAdjustment } from "@/domain/commerce/additional-delivery";
import { effectiveDeliveryOrder } from "@/domain/commerce/additional-delivery";
import { calculatePrintGuideDimensions } from "@/domain/artwork/geometry";
import { pdfImagePng } from "./pdf-images";

const PAGE: [number, number] = [mmToPoints(210), mmToPoints(297)];
const MARGIN = 40, BOTTOM = 52, WIDTH = PAGE[0] - MARGIN * 2;
const ink = rgb(.12, .19, .2), muted = rgb(.36, .41, .42), accent = rgb(.08, .36, .3), ruleColor = rgb(.82, .86, .85);
const clean = (value: string) => String(value).normalize("NFC").replace(/[^\x20-\x7e\xa0-\xff\n]/g, " ");
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

function wrap(value: string, width: number, font: PDFFont, size: number) {
  const lines: string[] = [];
  for (const paragraph of clean(value).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/[ \t\r]+/).filter(Boolean)) {
      if (line && font.widthOfTextAtSize(`${line} ${word}`, size) > width) { lines.push(line); line = ""; }
      for (const character of (line ? ` ${word}` : word)) {
        if (line && font.widthOfTextAtSize(line + character, size) > width) { lines.push(line); line = ""; }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}
function fitted(value: string, width: number, font: PDFFont, size: number) {
  const text = clean(value).replace(/\n/g, " ");
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let low = 0, high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (font.widthOfTextAtSize(`${text.slice(0, middle)}...`, size) <= width) low = middle;
    else high = middle - 1;
  }
  return `${text.slice(0, low)}...`;
}

export async function decorateCommerceProductionPdf(input: {
  bytes: Uint8Array; plan: ImpositionPlan; artworks: PrintArtwork[]; order: CommerceOrder;
  options: ProductionPrintOptions;
  store?: { name: string; logoUrl: string | null };
  adjustment?: DeliveryAdjustment | null;
  trackingCodes?: string[];
  editorMessage?: string | null;
}) {
  if (!input.options.orderSheet && !input.options.identifySheets) return input.bytes;
  const pdf = await PDFDocument.load(input.bytes);
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const code = input.order.id.slice(0, 8).toUpperCase(), artworkPages = pdf.getPages();
  pdf.setTitle(`Produção do pedido #${code}`);
  if (input.options.identifySheets) {
    for (const [index, page] of artworkPages.entries()) {
      const pageLabel = `Folha de artes ${index + 1}/${artworkPages.length}`;
      const labels = [...new Set(input.plan.placements.filter(p => p.pageIndex === index).map(p => p.label))].join(" | ");
      const left = mmToPoints(7), right = page.getWidth() - left, size = 6.5;
      const pageLabelWidth = regular.widthOfTextAtSize(pageLabel, size);
      // The imposition keeps at least 10 mm clear below the artwork; never move or resize it.
      page.drawText(fitted(`Pedido #${code} | ${labels}`, right - left - pageLabelWidth - 12, regular, size), { x: left, y: mmToPoints(7), size, font: regular, color: muted });
      page.drawText(pageLabel, { x: right - pageLabelWidth, y: mmToPoints(7), size, font: regular, color: muted });
    }
  }
  if (!input.options.orderSheet) return pdf.save({ useObjectStreams: false });

  const order = effectiveDeliveryOrder(input.order, input.adjustment ?? null);
  const sheetPages = [];
  let page = pdf.insertPage(0, PAGE), y = 0;
  sheetPages.push(page);
  function text(value: string, x: number, baseline: number, size = 10, strong = false, color = ink) {
    page.drawText(clean(value), { x, y: baseline, size, font: strong ? bold : regular, color });
  }
  function rule() { page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE[0] - MARGIN, y }, thickness: .6, color: ruleColor }); }
  function header(first = false) {
    y = PAGE[1] - MARGIN;
    text(first ? "Produção e expedição" : "Produção e expedição - continuação", MARGIN, y, 16, true, accent);
    y -= 24;
    text(`PEDIDO #${code}`, MARGIN, y, 12, true); y -= 21;
    rule(); y -= 22;
  }
  function nextPage() { page = pdf.insertPage(sheetPages.length, PAGE); sheetPages.push(page); header(); }
  function ensure(height: number) { if (y - height < BOTTOM) nextPage(); }
  function paragraph(value: string, strong = false, size = 9, x = MARGIN, width = WIDTH) {
    for (const line of wrap(value, width, strong ? bold : regular, size)) { ensure(size + 6); text(line, x, y, size, strong); y -= size + 6; }
  }
  function section(title: string, reserve = 40) { ensure(reserve + 26); y -= 5; text(title, MARGIN, y, 11, true, accent); y -= 21; }
  header(true);
  const logoBytes = await pdfImagePng(input.store?.logoUrl);
  if (logoBytes) {
    const logo = await pdf.embedPng(logoBytes), ratio = Math.min(48 / logo.width, 48 / logo.height);
    page.drawImage(logo, { x: MARGIN, y: y - 39, width: logo.width * ratio, height: logo.height * ratio });
  }
  const brandX = MARGIN + (logoBytes ? 62 : 0), brandStart = y;
  paragraph(input.store?.name ?? "Loja", true, 12, brandX, WIDTH - (brandX - MARGIN));
  const created = new Date(order.created_at);
  if (Number.isFinite(created.getTime())) paragraph(`Compra: ${created.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}`, false, 8, brandX, WIDTH - (brandX - MARGIN));
  if (logoBytes) y = Math.min(y, brandStart - 54);
  paragraph(`Identificador completo: ${order.id}`, false, 8);
  paragraph("Uso interno - não substitui a nota fiscal nem a etiqueta de envio.", false, 8);

  section("Comprador e entrega");
  paragraph(order.snapshot.billing?.name || order.snapshot.customer.name, true, 10);
  paragraph(order.snapshot.delivery === "pickup" ? "Retirada no local" : `Entrega: ${order.snapshot.shippingOption?.name ?? "Serviço a confirmar"}`);
  if (input.options.includeContact) {
    const contact = [order.snapshot.billing?.email || order.snapshot.customer.email, order.snapshot.billing?.phone].filter(Boolean).join(" | ");
    if (contact) paragraph(`Contato da compra: ${contact}`);
    const address = order.snapshot.address;
    if (order.snapshot.delivery !== "pickup" && address) {
      paragraph(`Destinatário: ${address.name}`, true);
      if (address.attention) paragraph(`Aos cuidados de: ${address.attention}`, true);
      paragraph([address.street, address.number, address.complement].filter(Boolean).join(", "));
      paragraph([address.district, `${address.city} - ${address.state}`, `CEP ${address.postalCode}`].filter(Boolean).join(" | "));
      if (address.phone) paragraph(`Contato do destinatário: ${address.phone}`);
    }
  }
  for (const [index, tracking] of [...new Set(input.trackingCodes ?? [])].entries()) paragraph(`Rastreio${(input.trackingCodes?.length ?? 0) > 1 ? ` do volume ${index + 1}` : ""}: ${tracking}`);
  if (order.snapshot.production?.productionDays != null) paragraph(`Produção prevista: ${order.snapshot.production.productionDays} dias úteis`);

  section("Produtos e artes para impressão", 85);
  for (const [index, line] of order.snapshot.lines.entries()) {
    const product = order.snapshot.products.find(p => p.id === line.productId);
    const faces = input.artworks.filter(art => art.id.startsWith(`${line.id}:`));
    const name = product?.name ?? order.snapshot.items.find(item => item.id === line.id)?.name ?? "Produto";
    const imageColumn = faces.length ? Math.min(faces.length, 2) * 60 + 10 : 0;
    const x = MARGIN + imageColumn, width = WIDTH - imageColumn;
    const info = [
      { value: `${index + 1}. ${name}`, strong: true, size: 10 },
      { value: `${line.quantity} unidades${line.artworkName ? ` | Arte: ${line.artworkName}` : ""}`, strong: false, size: 9 },
    ];
    if (faces.length) info.push({ value: `${faces.reduce((sum, face) => sum + face.quantity, 0)} impressões${faces.length === 2 ? ` (${line.quantity} frente + ${line.quantity} verso)` : ""}`, strong: false, size: 9 });
    if (product?.geometry) {
      const dimensions = calculatePrintGuideDimensions({ safeWidthMm: product.geometry.widthMm, safeHeightMm: product.geometry.heightMm, sangriaIncrementMm: product.margins.safeMarginMm, cutIncrementMm: product.margins.bleedMm });
      info.push({ value: `Corte: ${Number(dimensions.cutWidthMm.toFixed(2))} × ${Number(dimensions.cutHeightMm.toFixed(2))} mm`, strong: false, size: 8 });
    }
    if (input.options.includeValues) {
      const item = order.snapshot.items.find(item => item.id === line.id);
      if (item) info.push({ value: `Unitário: ${money(item.unitCents)} | Total do item: ${money(item.totalCents)}`, strong: false, size: 9 });
    }
    const infoHeight = info.reduce((height, row) => height + wrap(row.value, width, row.strong ? bold : regular, row.size).length * (row.size + 6), 0);
    const height = Math.max(faces.length ? 76 : 0, infoHeight);
    ensure(height + 12);
    const top = y;
    for (const [faceIndex, art] of faces.slice(0, 2).entries()) {
      const imageBytes = await pdfImagePng(art.preparedDataUrl);
      if (imageBytes) {
        const image = await pdf.embedPng(await sharp(imageBytes).resize({ width: 180, height: 180, fit: "inside", withoutEnlargement: true }).png().toBuffer());
        const ratio = Math.min(50 / image.width, 50 / image.height);
        page.drawImage(image, { x: MARGIN + faceIndex * 60 + (50 - image.width * ratio) / 2, y: top - 50 + (50 - image.height * ratio) / 2, width: image.width * ratio, height: image.height * ratio });
      }
      text(art.id.endsWith(":back") ? "Verso" : "Frente", MARGIN + faceIndex * 60, top - 62, 8);
    }
    for (const row of info) paragraph(row.value, row.strong, row.size, x, width);
    y = Math.min(y, top - height);
    if (line.productionNotes) paragraph(`Orientações do cliente: ${line.productionNotes}`);
    ensure(12); y -= 5; rule(); y -= 16;
  }
  const extras = input.artworks.filter(art => art.kind);
  if (extras.length) {
    section("Extras exclusivos da impressão", 50);
    paragraph("Reservas e brindes abaixo não alteram os produtos, quantidades ou valores da compra.", false, 9);
    for (const art of extras) paragraph(`${art.quantity} impressões | ${art.label}`, false, 9);
  }
  if (input.editorMessage) { section("Orientações da equipe"); paragraph(input.editorMessage); }
  if (input.options.includeValues) {
    section("Valores da compra original");
    const discount = order.snapshot.artworkDiscountCents ?? 0;
    const quoteDiscount = order.snapshot.quoteDiscountCents ?? 0;
    paragraph(`Produtos: ${money(order.subtotal_cents + discount + quoteDiscount)}`);
    if (discount) paragraph(`Desconto por arte pronta: -${money(discount)}`);
    if (quoteDiscount) paragraph(`Desconto do orçamento: -${money(quoteDiscount)}`);
    paragraph(`Frete da compra: ${money(order.shipping_cents)}`);
    paragraph(`Total da compra: ${money(order.total_cents)}`, true);
    if (input.adjustment) paragraph(input.adjustment.payer === "store" ? `Frete adicional assumido pela loja: ${money(input.adjustment.shipping_option.priceCents)}` : `Frete adicional, separado da compra: ${money(input.adjustment.amount_cents)} (${input.adjustment.payment_status === "paid" ? "recebido" : "aguardando recebimento"})`);
  }
  section("Conferência antes do despacho", 100);
  for (const label of ["Artes e faces conferidas", "Quantidade e acabamento conferidos", "Embalagem e identificação conferidas", order.snapshot.delivery === "pickup" ? "Retirada conferida com o responsável" : "Destinatário e etiqueta de envio conferidos"]) {
    ensure(20); page.drawRectangle({ x: MARGIN, y: y - 1, width: 8, height: 8, borderWidth: .7, borderColor: muted }); text(label, MARGIN + 17, y, 9); y -= 20;
  }
  paragraph("Conferido por: __________________________    Data: ____/____/________", false, 9);
  for (const [index, sheet] of sheetPages.entries()) sheet.drawText(`Pedido #${code} | Ficha ${index + 1}/${sheetPages.length} | Folhas de artes a seguir: ${artworkPages.length}`, { x: MARGIN, y: 28, size: 8, font: regular, color: muted });
  return pdf.save({ useObjectStreams: false });
}
