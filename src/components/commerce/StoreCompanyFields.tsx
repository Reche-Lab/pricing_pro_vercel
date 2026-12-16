"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import { Building2, Loader2, RefreshCw } from "lucide-react";
import { companyDocumentSchema, companyLookupSchema, companyRegistration, type CompanyLookup } from "@/domain/commerce/company-lookup";
import type { ContactDraft } from "@/domain/commerce/checkout-draft";
import { formatCheckoutDocument } from "@/domain/commerce/checkout";
import { isValidCpfOrCnpj } from "@/lib/validation/documents";
import styles from "./store.module.css";

export function StoreCompanyFields({ value, onChange, errors, api, onBusyChange }: {
  value: ContactDraft; onChange: (value: ContactDraft) => void; errors: Record<string, string>; api?: string; onBusyChange: (busy: boolean) => void;
}) {
  const id = useId(), latest = useRef(value), change = useRef(onChange), reportBusy = useRef(onBusyChange);
  latest.current = value; change.current = onChange; reportBusy.current = onBusyChange;
  const document = value.document.replace(/\D/g, ""), isCompany = document.length === 14;
  const [company, setCompany] = useState<CompanyLookup | null>(null), [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false), [retry, setRetry] = useState(0);
  const autoName = useRef(""), autoRegistration = useRef(""), registrationEdited = useRef(false), generation = useRef(0);
  const exempt = value.stateRegistration === "ISENTO";
  useEffect(() => {
    const token = ++generation.current;
    const abort = new AbortController();
    let active = true;
    setCompany(null); setMessage(""); setBusy(false); reportBusy.current(false);
    if (!api || !companyDocumentSchema.safeParse(document).success) return;
    const timer = window.setTimeout(async () => {
      const snapshot = latest.current;
      setBusy(true); reportBusy.current(true);
      const deadline = window.setTimeout(() => abort.abort(), 12000);
      try {
        const response = await fetch(`${api}/company-lookup`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ document }), signal: abort.signal, cache: "no-store",
        });
        const result = await response.json();
        if (!active || token !== generation.current || latest.current.document.replace(/\D/g, "") !== document || abort.signal.aborted) return;
        if (!response.ok) throw new Error("Company lookup unavailable");
        const found = companyLookupSchema.safeParse(result.company);
        if (!found.success || found.data.document !== document) {
          setMessage(result.status === "not_found" ? "CNPJ não localizado nas bases consultadas. Confira os números e preencha os dados manualmente." : "Consulta indisponível no momento. Preencha a razão social e a inscrição estadual ou selecione ISENTO, quando aplicável.");
          return;
        }
        setCompany(found.data);
        if (!latest.current.name || latest.current.name === snapshot.name) {
          autoName.current = found.data.name;
          change.current({ ...latest.current, name: found.data.name });
        }
      } catch {
        if (active && token === generation.current) setMessage("Não foi possível consultar agora. Preencha os dados manualmente ou tente novamente.");
      } finally {
        window.clearTimeout(deadline);
        if (active && token === generation.current) { setBusy(false); reportBusy.current(false); }
      }
    }, 650);
    return () => { active = false; window.clearTimeout(timer); abort.abort(); reportBusy.current(false); };
  }, [document, api, retry]);

  useEffect(() => {
    if (!company || company.document !== document || registrationEdited.current) return;
    const current = latest.current;
    if (current.stateRegistration && current.stateRegistration !== autoRegistration.current) return;
    const number = companyRegistration(company, current.state);
    if ((number ?? "") === current.stateRegistration) return;
    autoRegistration.current = number ?? "";
    change.current({ ...current, stateRegistration: number ?? "" });
  }, [company, document, value.state]);

  function editDocument(next: string) {
    const formatted = formatCheckoutDocument(next);
    if (formatted.replace(/\D/g, "") === document) { onChange({ ...value, document: formatted }); return; }
    generation.current++;
    setCompany(null); setMessage("");
    const name = autoName.current && value.name === autoName.current ? "" : value.name;
    autoName.current = ""; autoRegistration.current = ""; registrationEdited.current = false;
    onChange({ ...value, name, document: formatted, stateRegistration: "" });
  }
  function fiscal(value: string) { registrationEdited.current = true; onChange({ ...latest.current, stateRegistration: value }); }
  const error = (key: string) => errors[`billing.${key}`];
  const hint = (key: string) => error(key) ? <small id={`${id}-${key}-error`} role="alert" className={styles.fiscalError}>{error(key)}</small> : null;
  const invalidDocument = [11, 14].includes(document.length) && !isValidCpfOrCnpj(document);
  return <>
    <div className="min-w-0">
      <label htmlFor={`${id}-document`}>CPF/CNPJ para faturamento
        <input id={`${id}-document`} name="billing.document" required inputMode="numeric" maxLength={18} value={formatCheckoutDocument(value.document)}
          aria-invalid={Boolean(error("document")) || invalidDocument} aria-describedby={`${id}-document-hint${error("document") ? ` ${id}-document-error` : ""}`}
          onChange={event => editDocument(event.target.value)}/>
      </label>
      <small id={`${id}-document-hint`} className={invalidDocument ? styles.fiscalError : styles.muted}>
        {invalidDocument ? "Confira os números do CPF/CNPJ." : isCompany ? "Pessoa jurídica" : document.length === 11 ? "Pessoa física" : ""}
      </small>{hint("document")}
    </div>
    <div className="min-w-0"><label htmlFor={`${id}-name`}>Nome completo / Razão social
      <input id={`${id}-name`} name="billing.name" autoComplete="billing name" required maxLength={100} value={value.name}
        aria-invalid={Boolean(error("name"))} aria-describedby={error("name") ? `${id}-name-error` : undefined}
        onChange={event => onChange({ ...value, name: event.target.value })}/>
    </label>{hint("name")}</div>
    {isCompany ? <div className={`${styles.companyFields} sm:col-span-2`}>
      {api ? <div className={styles.companyLookup}>
        <div className="min-w-0" role="status" aria-live="polite">
          <p className="flex items-center gap-2 font-medium">{busy ? <Loader2 size={16} className="shrink-0 animate-spin"/> : <Building2 size={16} className="shrink-0"/>}{busy ? "Consultando CNPJ…" : company ? "Empresa localizada" : "Dados da empresa"}</p>
          <small>{busy ? "Buscando razão social e inscrição estadual." : message || (company ? `Fonte: ${company.source === "cnpj_ws" ? "CNPJ.ws" : "BrasilAPI"}. Confira os dados antes de continuar.${company.status && company.status.toUpperCase() !== "ATIVA" ? ` Situação cadastral: ${company.status}.` : ""}` : "A consulta começa após preencher um CNPJ válido.")}</small>
        </div>
        <button type="button" className={styles.secondary} aria-label="Consultar CNPJ novamente" title="Tentar consultar novamente a razão social e a inscrição estadual" disabled={busy || !companyDocumentSchema.safeParse(document).success} onClick={() => setRetry(current => current + 1)}><RefreshCw size={17}/></button>
      </div> : null}
      <div className={styles.companyRegistration}>
        <div className="min-w-0"><label htmlFor={`${id}-registration`}>Inscrição estadual
          <input id={`${id}-registration`} name="billing.stateRegistration" required={!exempt} disabled={exempt} maxLength={30} value={exempt ? "" : value.stateRegistration} placeholder={exempt ? "ISENTO" : "Número da inscrição estadual"}
            aria-invalid={Boolean(error("stateRegistration"))} aria-describedby={`${id}-registration-hint${error("stateRegistration") ? ` ${id}-stateRegistration-error` : ""}`}
            onChange={event => fiscal(event.target.value.toUpperCase())}/>
        </label>{hint("stateRegistration")}</div>
        <label className={styles.companyExempt}><input type="checkbox" checked={exempt} onChange={event => fiscal(event.target.checked ? "ISENTO" : "")}/><span>ISENTO<small>Minha empresa é isenta de inscrição estadual.</small></span></label>
      </div>
      <small id={`${id}-registration-hint`} className={styles.muted}>
        {company && companyRegistration(company, value.state) && value.stateRegistration === autoRegistration.current && !registrationEdited.current ? `IE encontrada para ${value.state || company.state}. Confira se corresponde ao seu cadastro.` : "Informe a IE do estado de faturamento. Se for isenta, selecione ISENTO. Nem todos os estados estão disponíveis na consulta."}
      </small>
    </div> : null}
  </>;
}
