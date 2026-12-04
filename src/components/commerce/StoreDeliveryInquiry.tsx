"use client";
import React, { useEffect, useRef, useState } from "react";
import { LoaderCircle, Truck } from "lucide-react";
import type { CartLine } from "@/domain/commerce/schemas";
import type { CommerceDeliveryResult } from "@/domain/commerce/delivery";
import Link from "next/link";
import { formatCep } from "@/lib/cep";
import { storeMoney, storeRequest } from "./store-http";
import styles from "./store.module.css";
import { DeliveryTimeline } from "@/components/shipping/DeliveryTimeline";
import type { ProductionSettings } from "@/domain/shipping/production-lead-time";
import { useStoreAnalytics } from "./StoreAnalytics";

export function StoreDeliveryInquiry({ api, lines, disabled, disabledReason, production }: { api: string; lines: CartLine[]; disabled: boolean; disabledReason?: string; production?: ProductionSettings }) {
  const analytics = useStoreAnalytics();
  const [cep, setCep] = useState("");
  const [result, setResult] = useState<CommerceDeliveryResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef({ value: 0 });
  useEffect(() => {
    const requests = generation.current;
    requests.value++;
    setResult(null); setError(""); setBusy(false);
    return () => { requests.value++; };
  }, [api, lines]);
  return <section className={styles.deliveryInquiry} aria-label="Consultar frete do produto">
    <h2><Truck size={18} aria-hidden="true" /> Calcule a entrega</h2>
    <form onSubmit={async event => {
      event.preventDefault();
      if (disabled || busy) return;
      const current = ++generation.current.value;
      setBusy(true); setError(""); setResult(null);
      const measurement = { event_source: "product" as const, quantity: lines.reduce((sum, line) => sum + line.quantity, 0), ...(new Set(lines.map(line => line.productId)).size === 1 ? { items: [{ item_id: lines[0].productId, item_name: "Produto", quantity: 1, price: 0 }] } : {}) };
      analytics.track("shipping_quote_requested", measurement);
      analytics.measure("shipping_quote_requested", measurement);
      try {
        const data = await storeRequest(`${api}/delivery`, "POST", { postalCode: cep, lines });
        analytics.track("shipping_quote", { ...measurement, result_count: data.options.length, result: data.options.length ? "success" : "empty" });
        analytics.measure("shipping_quote", { ...measurement, result: data.options.length ? "success" : "empty" });
        if (current === generation.current.value) setResult(data);
      } catch (cause) {
        analytics.track("shipping_quote_failed", { ...measurement, result: "error" });
        analytics.measure("shipping_quote_failed", { ...measurement, result: "error" });
        if (current === generation.current.value) setError(cause instanceof Error ? cause.message : "Não foi possível consultar a entrega.");
      } finally { if (current === generation.current.value) setBusy(false); }
    }}>
      <label>CEP de destino<input value={cep} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" required pattern="[0-9]{5}-[0-9]{3}" maxLength={9}
        onChange={event => { generation.current.value++; setCep(formatCep(event.target.value)); setResult(null); setError(""); setBusy(false); }} /></label>
      <button className={styles.primary} disabled={disabled || busy || cep.length !== 9} type="submit">
        {busy ? <LoaderCircle size={17} className="animate-spin" /> : <Truck size={17} />} {busy ? "Consultando…" : "Consultar"}
      </button>
    </form>
    {disabled ? <p role="status" className={styles.deliveryError}>{disabledReason || "Revise a quantidade de produtos e artes para consultar a entrega."}</p> : null}
    {error ? <p role="alert" className={styles.deliveryError}>{error}</p> : null}
    {result ? <div role="status" className={styles.deliveryResults}>
      {!result.options.length && !result.warnings?.length ? <p>Nenhuma opção de entrega ou retirada foi configurada para esta loja. Entre em contato com a loja.</p> : result.options.map(option => <div key={option.id}>
        <span>{option.name}<small>{option.id === "delivery" ? "Tarifa de entrega da loja" : option.description}</small><DeliveryTimeline compact quantity={lines.reduce((sum, line) => sum + line.quantity, 0)} transportDays={option.transitDays} settings={production} pickup={option.id === "pickup"}/></span>
        <strong>{option.priceCents === 0 ? "Grátis" : storeMoney(option.priceCents)}</strong>
      </div>)}
      {result.warnings?.map(warning => <p key={warning} className={styles.deliveryError}>{warning}</p>)}
      {result.options.length ? <p className={styles.muted}>Datas projetadas se pagamento e artes forem confirmados hoje. Produção e transporte são contados separadamente em dias úteis.</p> : null}
      {result.previewCarrier ? <p className={styles.muted}>Cotação real do Melhor Envio para conferência no preview. Para oferecer estes serviços aos compradores, habilite o frete Melhor Envio na loja. O checkout calcula novamente para todo o carrinho; esta consulta não compra um frete.</p> : null}
      {api.startsWith("/api/commerce/") ? <p className="flex flex-wrap gap-3 text-sm">
        <Link href="/settings?section=melhor-envio" target="_blank" rel="noopener noreferrer" className="underline">Configurar Melhor Envio</Link>
        <Link href="/commerce" target="_blank" rel="noopener noreferrer" className="underline">Configurar entrega da loja</Link>
      </p> : null}
    </div> : null}
    <p className={styles.muted}>Consulta para este produto. O frete final será confirmado para todo o carrinho no checkout.</p>
  </section>;
}
