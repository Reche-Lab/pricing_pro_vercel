import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommerceOrderArtworks } from "@/components/commerce/CommerceOrderArtworks";
import { StoreArtworkTools } from "@/components/commerce/StoreArtworkTools";
import { storeRequest } from "@/components/commerce/store-http";
vi.mock("next/dynamic", () => ({ default: () => ({ initialAsset }: { initialAsset: { approved: boolean } }) => <div data-testid="artwork-studio" data-approved={initialAsset.approved}/> }));
const mockup = vi.hoisted(() => ({ failBack: false }));
vi.mock("@/components/commerce/StoreProductMockup", () => ({ StoreProductMockup: ({ fixedSide, onRenderReady, onRenderError }: { fixedSide?: string; onRenderReady?: () => void; onRenderError?: (message: string) => void }) => {
  const loaded = React.useRef(() => mockup.failBack && fixedSide === "back" ? onRenderError?.("Não foi possível carregar o verso.") : onRenderReady?.());
  React.useEffect(() => { loaded.current(); }, []);
  return <div>Prévia do acabamento · {fixedSide}</div>;
} }));
vi.mock("@/components/commerce/store-http", () => ({ storeRequest: vi.fn() }));
const product = {
  id: "8c82b392-f45e-4c87-82d1-c0c3eea5da14", name: "Botton", description: "", category: "", imageUrl: "",
  minQuantity: 1, maxQuantity: 100, maxArtworks: 3, personalized: true, pricingRule: "per_art" as const,
  geometry: { shape: "circle" as const, widthMm: 35, heightMm: 35, cornerStyle: "sharp" as const, cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true }, margins: { bleedMm: 2, safeMarginMm: 2 }, unitCents: 500,
  artworkOptions: { allowTeamPreparation: true, discountFixedCents: 150, maxDiscountPercent: 10 },
  offer: { originalUnitCents: 500, minimumUnitCents: 500, maxDiscountPercent: 0, discountQuantity: 1 },
};
const proof = { product, lineId: crypto.randomUUID(), revision: 3, prepared: true, approvedAt: null, crop: null, quantity: 10, artworkName: "Logo da empresa" };
beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); mockup.failBack = false; });
describe("store preparation and proof approval", () => {
  it("requires an explicit reason and confirmation to reopen an approved proof, then opens the unapproved editor", async () => {
    const approved = { ...proof, approvedAt: new Date().toISOString() };
    let reopened = false;
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => {
      if (method === "POST") { reopened = true; return { revision: 4 }; }
      return { canOverrideApproval: true, editable: true, proofs: [{ ...approved, ...(reopened ? { revision: 4, approvedAt: null } : {}) }] };
    });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin/>);
    fireEvent.click(await screen.findByRole("button", { name: "Alterar arte aprovada" }));
    const modal = screen.getByRole("dialog"), save = within(modal).getByRole("button", { name: "Reabrir e editar arte" });
    expect(save).toBeDisabled();
    fireEvent.change(within(modal).getByLabelText("Motivo da alteração"), { target: { value: "Cliente pediu para corrigir o telefone." } });
    expect(save).toBeDisabled();
    fireEvent.click(within(modal).getByRole("checkbox"));
    fireEvent.click(save);
    await screen.findByTestId("artwork-studio");
    expect(screen.getByTestId("artwork-studio")).toHaveAttribute("data-approved", "false");
    expect(storeRequest).toHaveBeenCalledWith("/admin/proofs", "POST", { action: "reopen", lineId: proof.lineId, side: "front", revision: 3, note: "Cliente pediu para corrigir o telefone.", confirmApprovedChange: true });
  });
  it("replaces an approved image atomically and identifies the internal editor and reason", async () => {
    const approved = { ...proof, approvedAt: new Date().toISOString(), changes: [{ action: "prepare", revision: 3, actorId: "actor", actorName: "Maria da produção", note: "Ajuste do fundo solicitado pelo cliente.", changedAt: new Date().toISOString(), previouslyApproved: false }] };
    let replaced = false;
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => {
      if (method === "POST") { replaced = true; return { revision: 4 }; }
      return { canOverrideApproval: true, editable: true, proofs: [{ ...approved, ...(replaced ? { revision: 4, approvedAt: null, prepared: false } : {}) }] };
    });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin/>);
    expect(await screen.findByText("Última alteração: Maria da produção")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Substituir imagem" }));
    const modal = screen.getByRole("dialog");
    fireEvent.change(within(modal).getByLabelText(/Nova imagem/), { target: { files: [new File(["fake-image"], "marca.png", { type: "image/png" })] } });
    fireEvent.change(within(modal).getByLabelText("Motivo da alteração"), { target: { value: "Nova marca recebida por WhatsApp." } });
    fireEvent.click(within(modal).getByRole("checkbox"));
    fireEvent.submit(within(modal).getByRole("button", { name: "Salvar nova arte" }).closest("form")!);
    await screen.findByTestId("artwork-studio");
    expect(storeRequest).toHaveBeenCalledWith("/admin/proofs", "POST", expect.objectContaining({ action: "source", revision: 3, confirmApprovedChange: true, note: "Nova marca recebida por WhatsApp.", fileName: "marca.png", mimeType: "image/png", dataUrl: expect.stringContaining("data:image/png;base64,") }));
  });
  it.each([true, false])("never offers an approved override to delegated editors or a frozen order (editable=%s)", async editable => {
    vi.mocked(storeRequest).mockResolvedValue({ canOverrideApproval: !editable, editable, proofs: [{ ...proof, approvedAt: new Date().toISOString() }] });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin/>);
    await screen.findByText(/Aprovada pelo cliente/);
    expect(screen.queryByRole("button", { name: "Alterar arte aprovada" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Substituir imagem" })).not.toBeInTheDocument();
  });
  it("copies the customer approval URL after publishing the reviewed set, without sending an email", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined); vi.stubGlobal("navigator", { clipboard: { writeText } });
    const reviewUrl = "https://shop.example.test/pedidos/123?artes=aprovar#artes-do-pedido";
    vi.mocked(storeRequest).mockResolvedValue({ proofs: [proof], editable: true, review: { total: 1, reviewed: 1, approved: 0, ready: true, reviewUrl } });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin/>);
    fireEvent.click(await screen.findByRole("button", { name: "Copiar link de aprovação" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(reviewUrl));
    expect(storeRequest).toHaveBeenCalledWith("/admin/proofs", "POST", { action: "share_review", proofs: [{ lineId: proof.lineId, side: "front", revision: 3 }] });
    expect(vi.mocked(storeRequest).mock.calls.filter(([, method]) => method === "POST")).toHaveLength(1);
  });
  it("requires a reason and explicit staff authorization before starting production without a customer response", async () => {
    let released = false;
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => { if (method === "POST") released = true; return { proofs: [proof], editable: !released, canRelease: true, review: { total: 1, reviewed: 1, approved: 0, ready: true } }; });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin/>);
    fireEvent.click(await screen.findByRole("button", { name: "Produzir sem aguardar o cliente" }));
    const modal = screen.getByRole("dialog"); expect(modal).toHaveTextContent("sem esperar a resposta");
    const authorize = within(modal).getByRole("button", { name: "Autorizar e iniciar produção" }); expect(authorize).toBeDisabled();
    fireEvent.change(within(modal).getByLabelText("Motivo da liberação"), { target: { value: "Pedido conferido e autorizado por telefone." } });
    fireEvent.click(within(modal).getByRole("checkbox"));
    fireEvent.submit(authorize.closest("form")!);
    await screen.findByText(/Produção iniciada por autorização interna/);
    expect(storeRequest).toHaveBeenCalledWith("/admin/proofs", "POST", { action: "authorize_production", proofs: [{ lineId: proof.lineId, side: "front", revision: 3 }], note: "Pedido conferido e autorizado por telefone." });
    expect(screen.queryByRole("button", { name: "Produzir sem aguardar o cliente" })).not.toBeInTheDocument();
  });
  it("previews the customer's published proofs without offering an approval action to staff", async () => {
    vi.mocked(storeRequest).mockResolvedValue({ proofs: [proof], editable: false });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin/>);
    fireEvent.click(screen.getByRole("button", { name: "Ver como o cliente" }));
    const modal = screen.getByRole("dialog");
    expect(await within(modal).findByText(/Prévia somente leitura/)).toBeInTheDocument();
    expect(storeRequest).toHaveBeenCalledWith("/admin/proofs/customer-preview");
    fireEvent.click(within(modal).getByRole("button", { name: "Visualizar prova" }));
    expect(within(modal).getAllByText(/Prévia do acabamento/)).toHaveLength(2);
    expect(within(modal).queryByRole("button", { name: "Revisar e aprovar esta versão" })).not.toBeInTheDocument();
  });
  it("offers one explicit invitation for the complete reviewed set, with confirmation and no automatic email", async () => {
    const second = { ...proof, lineId: crypto.randomUUID(), artworkName: "Segunda arte", reviewedAt: new Date().toISOString() };
    const review = { total: 2, reviewed: 2, approved: 0, ready: true, recipientEmail: "cliente@example.test", blockedReason: null, notification: null };
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => method === "POST" ? { status: "pending" } : { proofs: [{ ...proof, reviewedAt: second.reviewedAt }, second], editable: true, review });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin />);
    const button = await screen.findByRole("button", { name: "Solicitar aprovação de todas as artes" });
    expect(button).toBeEnabled(); expect(vi.mocked(storeRequest).mock.calls.some(([, method]) => method === "POST")).toBe(false);
    fireEvent.click(button);
    expect(screen.getByRole("dialog")).toHaveTextContent("um único e-mail");
    expect(screen.getByRole("dialog")).toHaveTextContent("cliente@example.test");
    fireEvent.click(screen.getByRole("button", { name: "Enviar convite ao cliente" }));
    await screen.findByText(/Convite registrado/);
    expect(storeRequest).toHaveBeenCalledWith("/admin/proofs", "POST", { action: "request_review", proofs: [proof, second].map(item => ({ lineId: item.lineId, side: "front", revision: item.revision })) });
  });
  it("sends an optional editor message without exposing the internal adjustment note", async () => {
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => method === "POST" ? { status: "pending" } : { proofs: [proof], editable: true, review: { total: 1, reviewed: 1, approved: 0, ready: true } });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin/>);
    fireEvent.change(await screen.findByLabelText("Orientação / motivo do ajuste"), { target: { value: "Observação somente para a equipe." } });
    fireEvent.click(await screen.findByRole("button", { name: "Solicitar aprovação de todas as artes" }));
    const modal = screen.getByRole("dialog"), input = within(modal).getByLabelText(/Mensagem do editor para o cliente/);
    expect(input).toHaveAttribute("maxlength", "1500");
    fireEvent.change(input, { target: { value: "  Centralizamos a marca.\nConfira o verso antes de aprovar.  " } });
    fireEvent.click(within(modal).getByRole("button", { name: "Enviar convite ao cliente" }));
    await screen.findByText(/Convite registrado/);
    expect(storeRequest).toHaveBeenCalledWith("/admin/proofs", "POST", { action: "request_review", proofs: [{ lineId: proof.lineId, side: "front", revision: proof.revision }], editorMessage: "Centralizamos a marca.\nConfira o verso antes de aprovar." });
  });
  it("can save the editor message and copy a link without requesting an email", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined); vi.stubGlobal("navigator", { clipboard: { writeText } });
    const reviewUrl = "https://shop.example.test/pedidos/123?artes=aprovar#artes-do-pedido";
    vi.mocked(storeRequest).mockResolvedValue({ proofs: [proof], editable: true, review: { total: 1, reviewed: 1, approved: 0, ready: true, reviewUrl } });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin/>);
    fireEvent.click(await screen.findByRole("button", { name: "Solicitar aprovação de todas as artes" }));
    const modal = screen.getByRole("dialog");
    fireEvent.change(within(modal).getByLabelText(/Mensagem do editor para o cliente/), { target: { value: "Confira o texto e as cores." } });
    fireEvent.click(within(modal).getByRole("button", { name: "Salvar mensagem e copiar link sem e-mail" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(reviewUrl));
    expect(storeRequest).toHaveBeenCalledWith("/admin/proofs", "POST", { action: "share_review", proofs: [{ lineId: proof.lineId, side: "front", revision: proof.revision }], editorMessage: "Confira o texto e as cores." });
    expect(vi.mocked(storeRequest).mock.calls.filter(([, method]) => method === "POST")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it.each([false, true])("displays the persisted editor message as text in the customer view (preview=%s)", async customerPreview => {
    const editorMessage = 'Confira o verso.\n<script>alert("teste")</script>';
    vi.mocked(storeRequest).mockResolvedValue({ proofs: [proof], editable: false, editorMessage });
    render(<CommerceOrderArtworks endpoint="/buyer/proofs" customerPreview={customerPreview}/>);
    if (!customerPreview) fireEvent.click(screen.getByRole("button", { name: "Minhas artes e aprovação" }));
    const message = await screen.findByRole("complementary", { name: "Mensagem da equipe sobre as artes" });
    expect(message.textContent).toContain(editorMessage);
    expect(message.querySelector("script")).toBeNull();
  });
  it.each([
    { reviewed: 1, ready: false, notification: null },
    { reviewed: 2, ready: true, notification: { status: "pending", sentAt: null, requestedAt: new Date().toISOString() } },
    { reviewed: 2, ready: true, notification: { status: "sent", sentAt: new Date().toISOString(), requestedAt: new Date().toISOString() } },
  ])("blocks incomplete reviews or duplicate invitations (%j)", async state => {
    vi.mocked(storeRequest).mockResolvedValue({ proofs: [proof], editable: true, review: { total: 2, approved: 0, recipientEmail: "cliente@example.test", blockedReason: null, ...state } });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin />);
    const label = state.notification?.status === "sent" ? "Convite enviado" : state.notification ? "Envio solicitado" : "Solicitar aprovação de todas as artes";
    expect(await screen.findByRole("button", { name: label })).toBeDisabled();
  });
  it("keeps invitation errors visible in the modal and does not claim delivery succeeded", async () => {
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => { if (method === "POST") throw new Error("As artes mudaram."); return { proofs: [proof], editable: true, review: { total: 1, reviewed: 1, approved: 0, ready: true, notification: null } }; });
    render(<CommerceOrderArtworks endpoint="/admin/proofs" admin />);
    fireEvent.click(await screen.findByRole("button", { name: "Solicitar aprovação de todas as artes" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar convite ao cliente" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("As artes mudaram."));
    expect(screen.queryByText(/Convite registrado/)).not.toBeInTheDocument();
  });
  it.each(["Ground Shop", "Outra loja"])("names %s in staff preparation without changing the selection behavior", async (storeName) => {
    const change = vi.fn();
    render(<StoreArtworkTools slug="shop" storeName={storeName} product={product} artworks={[]} preparation="team" onPreparationChange={change} onSelect={vi.fn()} onRefresh={vi.fn()} />);
    expect(screen.getByLabelText(`Prefiro que a ${storeName} faça os ajustes finais`)).toBeChecked();
    fireEvent.click(screen.getByLabelText(/Quero preparar e aprovar/));
    expect(change).toHaveBeenCalledWith("customer");
    expect(screen.getByText(/Benefício de até/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/Quero preparar e aprovar/)).toBeEnabled());
  });
  it("requires explicit confirmation and sends the reviewed revision", async () => {
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => method === "POST" ? { revision: 3 } : { proofs: [proof], editable: true });
    render(<CommerceOrderArtworks endpoint="/api/store/shop/orders/order/artworks" />);
    fireEvent.click(screen.getByRole("button", { name: "Minhas artes e aprovação" }));
    fireEvent.click(await screen.findByRole("button", { name: "Visualizar prova" }));
    fireEvent.click(await screen.findByRole("button", { name: "Revisar e aprovar esta versão" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("versão 3");
    expect(vi.mocked(storeRequest).mock.calls.some(([, method]) => method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
    await screen.findByText("Arte aprovada para impressão.");
    expect(storeRequest).toHaveBeenCalledWith("/api/store/shop/orders/order/artworks", "POST", { action: "approve", lineId: proof.lineId, side: "front", revision: 3 });
  });
  it("keeps a failed approval visible inside the confirmation", async () => {
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => { if (method === "POST") throw new Error("A prova mudou. Atualize e revise."); return { proofs: [proof], editable: true }; });
    render(<CommerceOrderArtworks endpoint="/proofs" />);
    fireEvent.click(screen.getByRole("button", { name: "Minhas artes e aprovação" }));
    fireEvent.click(await screen.findByRole("button", { name: "Visualizar prova" }));
    fireEvent.click(await screen.findByRole("button", { name: "Revisar e aprovar esta versão" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("A prova mudou."));
    expect(screen.queryByText("Arte aprovada para impressão.")).not.toBeInTheDocument();
  });
  it("does not approve when the back of the finished product fails to render", async () => {
    mockup.failBack = true;
    vi.mocked(storeRequest).mockResolvedValue({ proofs: [proof], editable: true });
    render(<CommerceOrderArtworks endpoint="/proofs" />);
    fireEvent.click(screen.getByRole("button", { name: "Minhas artes e aprovação" }));
    fireEvent.click(await screen.findByRole("button", { name: "Visualizar prova" }));
    fireEvent.click(screen.getByRole("button", { name: "Revisar e aprovar esta versão" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Não foi possível carregar o verso.");
    expect(screen.getByRole("button", { name: "Confirmar aprovação" })).toBeDisabled();
    expect(vi.mocked(storeRequest).mock.calls.some(([, method]) => method === "POST")).toBe(false);
  });
  it("offers repeating or independent back artwork and persists production instructions", async () => {
    const front = { id: crypto.randomUUID(), product_id: product.id, file_name: "frente.png", approved_at: null };
    const back = { ...front, id: crypto.randomUUID(), file_name: "verso.png" };
    const select = vi.fn().mockResolvedValue(undefined), selectBack = vi.fn().mockResolvedValue(undefined), notes = vi.fn().mockResolvedValue(undefined);
    render(<StoreArtworkTools slug="shop" storeName="Ground Shop" product={{ ...product, artworkOptions: { ...product.artworkOptions, doubleSided: true } }} artwork={front} artworks={[front, back]} onSelect={select} onBackSelect={selectBack} onRefresh={vi.fn()} onProductionNotesChange={notes} />);
    expect(screen.getByRole("status")).toHaveTextContent("a mesma arte será utilizada na frente e no verso");
    fireEvent.click(screen.getByRole("button", { name: "Verso · Enviar arte" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Versão da arte" }), { target: { value: back.id } });
    await waitFor(() => expect(selectBack).toHaveBeenCalledWith(back.id, undefined));
    expect(select).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Usar a arte da frente" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Usar a arte da frente" }));
    await waitFor(() => expect(selectBack).toHaveBeenCalledWith(front.id));
    fireEvent.click(screen.getByText("Adicionar instruções para a produção"));
    const field = screen.getByLabelText(/Instruções para a produção/);
    fireEvent.change(field, { target: { value: "Manter os nomes na vertical." } }); fireEvent.blur(field);
    await waitFor(() => expect(notes).toHaveBeenCalledWith("Manter os nomes na vertical."));
  });
  it("approves only the selected back proof even when both faces belong to the same line", async () => {
    const double = { ...product, artworkOptions: { ...product.artworkOptions, doubleSided: true } };
    const proofs = [{ ...proof, product: double, side: "front", productionNotes: "Não girar o logotipo." }, { ...proof, product: double, side: "back", revision: 5 }];
    vi.mocked(storeRequest).mockImplementation(async (_url, method) => method === "POST" ? { revision: 5 } : { proofs, editable: true });
    render(<CommerceOrderArtworks endpoint="/proofs" admin={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Minhas artes e aprovação" }));
    expect(await screen.findByText("Não girar o logotipo.")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Visualizar prova" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "Revisar e aprovar esta versão" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("versão 5");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
    await waitFor(() => expect(storeRequest).toHaveBeenCalledWith("/proofs", "POST", { action: "approve", lineId: proof.lineId, side: "back", revision: 5 }));
  });
});
