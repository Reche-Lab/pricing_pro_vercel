"use client";
import React from "react";
import { LifeBuoy } from "lucide-react";
import { openStoreSupport, type StoreSupportContext } from "./store-support-events";
import styles from "./support.module.css";
export function StoreSupportButton({ api, context }: { api: string; context: StoreSupportContext }) {
  return <div className={styles.entry}><LifeBuoy size={18} aria-hidden="true"/><span>Encontrou alguma dificuldade?</span><button type="button" onClick={() => openStoreSupport(api, context)}>Pedir ajuda à loja</button></div>;
}
