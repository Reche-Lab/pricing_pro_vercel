"use client";
import React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowUpRight, ExternalLink, ShoppingBag, Store } from "lucide-react";
import type { DashboardStore } from "@/repositories/dashboard-commerce";
import styles from "./dashboard.module.css";

const Analytics = dynamic(() => import("@/components/commerce/CommerceAnalytics").then(module => module.CommerceAnalytics), {
  loading: () => <div className={styles.skeleton} role="status" aria-label="Carregando métricas da loja">{[0,1,2,3].map(index => <div key={index}/>)}</div>,
});
const status = { draft: "Em preparação", published: "Publicada", paused: "Pausada" };

export function DashboardCommerce({ store }: { store: DashboardStore }) {
  return <section id="loja-online" className={styles.commerce} aria-labelledby="dashboard-store-title">
    <header className={styles.sectionHeader}>
      <div className={styles.sectionIdentity}><span className={`${styles.sectionIcon} ${styles.storeIcon}`}><Store size={20}/></span><div><p className={styles.eyebrow}>Loja online <span className={styles.storeStatus} data-status={store.status}>{status[store.status]}</span></p><h2 id="dashboard-store-title">{store.name}</h2></div></div>
      <div className={styles.actions}><Link href="/commerce/orders" className={styles.primaryLink}><ShoppingBag size={16}/>Pedidos<ArrowUpRight size={15}/></Link>{store.status === "published" ? <Link href={`/loja/${encodeURIComponent(store.slug)}`} target="_blank" rel="noopener noreferrer" className={styles.iconButton} title="Abrir loja publicada" aria-label="Abrir loja publicada"><ExternalLink size={18}/></Link> : <Link href="/commerce" className={styles.secondaryLink}>Gerenciar loja<ArrowUpRight size={15}/></Link>}</div>
    </header>
    {store.status !== "published" ? <p className={styles.notice}>A loja está {store.status === "paused" ? "pausada" : "em preparação"}. O histórico continua disponível; isso não significa que novas compras estejam liberadas.</p> : null}
    <Analytics embedded/>
  </section>;
}
