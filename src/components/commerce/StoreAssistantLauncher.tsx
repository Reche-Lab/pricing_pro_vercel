"use client";
import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { MessageCircle } from "lucide-react";
import type { StoreSettings } from "@/domain/commerce/schemas";
import styles from "./assistant.module.css";
import type { StoreSupportContext } from "./store-support-events";
import { feedbackPage, type FeedbackContext, type FeedbackEntry } from "@/domain/commerce/feedback";
import type { StoreFeedbackOpen } from "./store-feedback-events";
const Feedback = dynamic(() => import("./StoreFeedback").then(m => m.StoreFeedbackDialog), { ssr: false });
const HelpChoices = dynamic(() => import("./StoreFeedback").then(m => m.StoreFeedbackHelp), { ssr: false });
const Panel = dynamic(() => import("./StoreAssistantPanel").then(m => m.StoreAssistantPanel), { ssr: false, loading: () => <p role="status" className={styles.loading}>Preparando atendimento…</p> });
const Support = dynamic(() => import("./StoreSupportForm").then(m => m.StoreSupportForm), { ssr: false });
export type AssistantPublicConfig = { enabled: boolean; name: string; welcome: string; retentionDays: number; quotes: boolean; orders: boolean };
export function StoreAssistantLauncher({ api, base, settings, buyerId, onCartChanged, context = { location: "other" }, page = "other", feedbackEnabled = true }: { api: string; base: string; settings: StoreSettings; buyerId?: string; onCartChanged: () => Promise<void>; context?: StoreSupportContext; page?: string; feedbackEnabled?: boolean }) {
  const [config, setConfig] = useState<AssistantPublicConfig | null>(null), [open, setOpen] = useState<"chat" | "support" | "choices" | "feedback" | null>(null), [covered, setCovered] = useState(false);
  const [feedback, setFeedback] = useState<{ context: FeedbackContext; experience?: FeedbackEntry["experience"] }>({ context: { journey: "general", page: "other" } });
  const [supportContext, setSupportContext] = useState<StoreSupportContext>(context);
  const currentContext = useRef(context); currentContext.current = context;
  useEffect(() => {
    const abort = new AbortController();
    setConfig(null); setOpen(null);
    void fetch(`${api}/assistant`, { signal: abort.signal, cache: "no-store" }).then(r => r.ok ? r.json() : null).then(value => setConfig(value?.enabled ? value : null)).catch(() => {});
    return () => abort.abort();
  }, [api]);
  useEffect(() => { setOpen(null); }, [buyerId]);
  useEffect(() => { if (!feedbackEnabled) setOpen(current => current === "feedback" || current === "choices" ? null : current); }, [feedbackEnabled]);
  useEffect(() => {
    function evaluate(event: Event) {
      const detail = (event as CustomEvent<StoreFeedbackOpen>).detail;
      if (!feedbackEnabled || detail?.api !== api) return;
      setFeedback({ context: detail.context, experience: detail.experience }); setOpen("feedback");
    }
    const choices = (event: Event) => { if ((event as CustomEvent<{ api: string }>).detail?.api === api && feedbackEnabled) setOpen("choices"); };
    window.addEventListener("commerce:feedback-open", evaluate); window.addEventListener("commerce:help-open", choices);
    return () => { window.removeEventListener("commerce:feedback-open", evaluate); window.removeEventListener("commerce:help-open", choices); };
  }, [api, feedbackEnabled]);
  useEffect(() => {
    function help(event: Event) {
      const data = (event as CustomEvent<{ api: string; context: StoreSupportContext }>).detail;
      if (data?.api !== api) return;
      setSupportContext(data.context); setOpen("support");
    }
    window.addEventListener("commerce:support-open", help);
    return () => window.removeEventListener("commerce:support-open", help);
  }, [api]);
  useEffect(() => {
    const check = () => setCovered(Boolean(document.querySelector("dialog[open]")));
    const observer = new MutationObserver(check); observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"], childList: true }); check();
    return () => observer.disconnect();
  }, []);
  const help = (details?: { conversationId?: string }) => { setSupportContext({ ...currentContext.current, ...details }); setOpen("support"); };
  const generalContext: FeedbackContext = { journey: "general", page: feedbackPage(page) };
  return <><button type="button" className={styles.launcher} hidden={covered || Boolean(open)} title={feedbackEnabled ? "Pedir ajuda ou sugerir uma melhoria" : "Pedir ajuda à loja"} aria-label={feedbackEnabled ? "Ajuda e sugestões" : config ? "Abrir assistente virtual da loja" : "Pedir ajuda à loja"} aria-haspopup="dialog" onClick={() => feedbackEnabled ? setOpen("choices") : config ? setOpen("chat") : help()}><MessageCircle size={22}/><span>{feedbackEnabled ? "Ajuda e sugestões" : config ? "Posso ajudar?" : "Precisa de ajuda?"}</span>{config ? <small>IA</small> : null}</button>{open === "choices" ? <HelpChoices api={api} context={generalContext} onHelp={() => help()} onClose={() => setOpen(null)} onAssistant={config ? () => setOpen("chat") : undefined} onFeedback={() => { setFeedback({ context: generalContext }); setOpen("feedback"); }}/> : null}{open === "feedback" ? <Feedback key={`${api}:${buyerId ?? "guest"}:${feedback.context.journey}:${feedback.context.orderId ?? feedback.context.quoteId ?? "general"}`} api={api} context={feedback.context} initialExperience={feedback.experience} onClose={() => setOpen(null)} onHelp={() => help()}/> : null}{open === "chat" && config ? <AssistantBoundary onSupport={() => help()} onClose={() => setOpen(null)}><Panel config={config} api={api} base={base} settings={settings} buyerId={buyerId} onCartChanged={onCartChanged} onSupport={help} onClose={() => setOpen(null)}/></AssistantBoundary> : null}{open === "support" ? <Support key={`${api}:${buyerId ?? "guest"}`} api={api} settings={settings} context={supportContext} onClose={() => setOpen(null)} onBack={config ? () => setOpen("chat") : undefined}/> : null}</>;
}
class AssistantBoundary extends React.Component<{ children: React.ReactNode; onClose: () => void; onSupport: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className={styles.loading} role="alert"><p>O atendimento virtual ficou indisponível. Você ainda pode enviar sua mensagem à equipe.</p><button type="button" onClick={this.props.onSupport}>Pedir ajuda à loja</button><button type="button" onClick={this.props.onClose}>Fechar aviso</button></div> : this.props.children; }
}
