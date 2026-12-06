/* eslint-disable @next/next/no-img-element */
import React from "react";
import { ArrowUpRight, Download, Mail, MessageCircle } from "lucide-react";
import { nfcHttpsUrl, type NfcDocument } from "@/domain/commerce/nfc";
import s from "./nfc.module.css";

export function NfcPageView({ document: page, imageUrl, contactUrl, preview = false }: { document: NfcDocument; imageUrl?: string; contactUrl?: string; preview?: boolean }) {
  const Heading = preview ? "h2" : "h1";
  const links = (page.template === "message" ? page.links.slice(0, 1) : page.links).filter(link => nfcHttpsUrl.safeParse(link.url).success);
  return <article className={s.page} data-accent={page.accent} aria-label={preview ? "Prévia da página NFC" : "Página digital"}>
    <header className={s.pageHead}>{imageUrl ? <img src={imageUrl} alt="" width={450} height={250}/> : null}<Heading>{page.title}</Heading>{page.template === "card" && (page.role || page.company) ? <p>{[page.role, page.company].filter(Boolean).join(" · ")}</p> : null}{page.description ? <p>{page.description}</p> : null}</header>
    <div className={s.pageBody}>{page.template === "message" && page.message ? <p>{page.message}</p> : null}
      {page.template === "card" && page.phone && /^\+?[1-9]\d{9,14}$/.test(page.phone) ? <a className={s.pageLink} href={`https://wa.me/${page.phone.replace(/\D/g, "")}`} target="_blank" rel="ugc nofollow noopener noreferrer">WhatsApp<MessageCircle size={18}/></a> : null}
      {page.template === "card" && page.email && !/[\r\n]/.test(page.email) ? <a className={s.pageLink} href={`mailto:${encodeURIComponent(page.email)}`}>Enviar e-mail<Mail size={18}/></a> : null}
      {links.map(link => <a key={link.id} className={s.pageLink} href={link.url} target="_blank" rel="ugc nofollow noopener noreferrer">{link.label}<ArrowUpRight size={18}/></a>)}
      {page.template === "card" ? contactUrl ? <a className={s.pageLink} href={contactUrl} download>Salvar contato<Download size={18}/></a> : <span className={s.pageLink} aria-disabled="true" title="Disponível na página publicada">Salvar contato<Download size={18}/></span> : null}
    </div>
  </article>;
}
