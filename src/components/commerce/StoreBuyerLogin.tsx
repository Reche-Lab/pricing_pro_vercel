"use client";
import React, { useEffect, useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { storeRequest } from "./store-http";
import styles from "./store.module.css";
import { useStoreAnalytics } from "./StoreAnalytics";
export function BuyerLogin({
  api,
  onLogged,
  disabled,
  forQuote = false,
}: {
  api: string;
  onLogged: () => Promise<void>;
  disabled: boolean;
  forQuote?: boolean;
}) {
  const analytics = useStoreAnalytics();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [configuredSender, setConfiguredSender] = useState<string | null>(null);
  const [deliverySender, setDeliverySender] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setConfiguredSender(null);
    async function loadSender() {
      try {
        const result = await storeRequest(`${api}/auth`);
        if (active) setConfiguredSender(typeof result?.senderEmail === "string" ? result.senderEmail : null);
      } catch { /* Sender lookup must not prevent the customer from requesting a code. */ }
    }
    void loadSender();
    return () => { active = false; };
  }, [api]);
  const senderEmail = challenge ? deliverySender : configuredSender;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (challenge) {
        await storeRequest(`${api}/auth`, "POST", {
          action: "verify",
          challengeId: challenge,
          code,
        });
        analytics.once(`login:${challenge}`, "login", { method: "email_code", customer_state: "identified", journey: forQuote ? "quote" : "purchase" });
        await onLogged();
      } else {
        const result = await storeRequest(`${api}/auth`, "POST", {
          action: "request",
          name,
          email,
        });
        setDeliverySender(typeof result.senderEmail === "string" ? result.senderEmail : null);
        setChallenge(result.challengeId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao acessar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className={`${styles.form} mx-auto max-w-md py-8`}>
      <h2 className={styles.title}>
        {challenge ? "Confira seu e-mail" : forQuote ? "Valide seu e-mail para salvar o orçamento" : "Entre ou crie sua conta"}
      </h2>
      <p className={styles.muted}>
        {challenge
          ? `Enviamos um código para ${email}. Ele é válido por 10 minutos.`
          : forQuote ? "Seus produtos continuam no rascunho. Receba um código por e-mail, sem senha, para guardar o orçamento na sua conta e comprar depois." : "Acesse com um código por e-mail, sem precisar criar uma senha."}
      </p>
      {!challenge ? (
        <>
          <label>
            Seu nome
            <input
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={100}
            />
          </label>
          <label>
            E-mail
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              maxLength={254}
            />
          </label>
        </>
      ) : (
        <label>
          Código de acesso
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) =>
              setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            required
            pattern="[0-9]{6}"
          />
        </label>
      )}
      <aside aria-label="Sobre o e-mail de verificação" className="flex min-w-0 items-start gap-3 border-l-2 border-current/20 pl-3 text-sm leading-6">
        <Mail size={18} aria-hidden="true" className="mt-1 shrink-0 opacity-60"/>
        <div className="min-w-0">
          {senderEmail ? <p className={styles.muted}>Remetente do código: <strong className="break-all font-medium">{senderEmail}</strong></p> : null}
          <p className={styles.muted}>Não recebeu o e-mail? Confira as pastas <strong>Spam</strong> ou <strong>Lixo eletrônico</strong>.</p>
        </div>
      </aside>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <button className={styles.primary} disabled={busy || disabled}>
        {busy ? "Aguarde…" : challenge ? forQuote ? "Validar e continuar orçamento" : "Confirmar acesso" : "Receber código"}
      </button>
      {challenge ? (
        <button
          type="button"
          className="text-sm underline"
          disabled={busy}
          onClick={() => {
            setChallenge("");
            setCode("");
            setDeliverySender(null);
          }}
        >
          Trocar e-mail ou solicitar outro código
        </button>
      ) : null}
    </form>
  );
}
