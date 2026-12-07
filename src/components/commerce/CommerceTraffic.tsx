"use client";
import React, { useState } from "react";
import { ChevronDown, Eye, Fingerprint, Monitor, ShieldCheck, Smartphone, Tablet, Waypoints } from "lucide-react";
import type { CommerceTrafficReport, TrafficDevice } from "@/domain/commerce/traffic";
import styles from "./commerce-analytics.module.css";

const count = (n: number) => n.toLocaleString("pt-BR");
const day = (value: string) => new Date(`${value}T12:00:00-03:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const devices = { mobile: ["Celular", Smartphone], desktop: ["Computador", Monitor], tablet: ["Tablet", Tablet], unknown: ["Não identificado", Waypoints] } as const;

export function CommerceTraffic({ data, enabled, environment }: { data?: CommerceTrafficReport; enabled: boolean; environment: string }) {
  const [metric, setMetric] = useState<"pageViews" | "visits" | "browsers">("visits"), [selected, setSelected] = useState("");
  if (!data?.available) return <p className={styles.hint}>As métricas de visitas dependem da migration 0098_commerce_traffic.sql. Pedidos e contadores anteriores continuam disponíveis.</p>;
  if (environment === "test") return <p className={styles.hint}>Visitas são medidas somente na loja publicada em produção. A prévia e os pagamentos de teste não entram nesta contagem.</p>;
  const summary = data.summary, coverage = summary.pageViews ? summary.consentedPageViews / summary.pageViews * 100 : 0;
  const max = Math.max(1, ...data.daily.map(d => d[metric])), selectedDay = data.daily.find(d => d.day === selected) ?? data.daily.at(-1);
  return <section aria-label="Visitas e dispositivos" className={styles.traffic}>
    <div className={styles.sectionHeading}><h3>Alcance da loja</h3><span className={styles.trafficBadge}><ShieldCheck size={14}/>{enabled ? "Visitas com consentimento" : "Somente contadores agregados"}</span></div>
    <div className={styles.pulse}>{([
      ["Visualizações de páginas", count(summary.pageViews), "Inclui retornos e recarregamentos", Eye],
      ["Visitas medidas", enabled || summary.visits ? count(summary.visits) : "—", "Nova visita após 30 min sem atividade", Waypoints],
      ["Navegadores únicos", enabled || summary.browsers ? count(summary.browsers) : "—", "Estimativa no período, com permissão", Fingerprint],
      ["Cobertura da medição", `${coverage.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`, `${count(summary.consentedPageViews)} visualizações com permissão`, ShieldCheck],
    ] as const).map(([label, value, hint, Icon]) => <div key={label} className={styles.pulseMetric}><h4 className={styles.metricTitle}><Icon size={16}/>{label}</h4><strong>{value}</strong><p className={styles.trafficHint}>{hint}</p></div>)}</div>
    {!enabled ? <p className={styles.hint}>Para medir visitas e retornos, ative a medição opcional em Configurar métricas. Cada visitante decide se permite.</p> : null}
    <details className={styles.businessDetails}><summary className={styles.detailsTrigger}>Evolução e tipos de dispositivo<ChevronDown size={16}/></summary>
      <div className={styles.columns}><section className={styles.section} aria-label="Evolução de visitas"><div className={styles.sectionHeading}><h4>Evolução diária</h4><select aria-label="Indicador de visitas" className={styles.metricSelect} value={metric} onChange={event => setMetric(event.target.value as typeof metric)}><option value="visits">Visitas</option><option value="pageViews">Visualizações</option><option value="browsers">Navegadores por dia</option></select></div>
        <div className={styles.chartScroll}><div className={styles.chart} style={{ minWidth: data.daily.length > 30 ? data.daily.length * 8 : 0 }}>{data.daily.map(d => <button type="button" className={styles.barButton} key={d.day} aria-label={`${day(d.day)}: ${count(d[metric])}`} aria-pressed={d.day === selectedDay?.day} title={`${day(d.day)} · ${count(d[metric])}`} onClick={() => setSelected(d.day)}><span style={{ height: `${Math.max(1, d[metric] / max * 100)}%` }}/></button>)}</div></div>
        <div className={styles.chartAxis}><span>{data.daily[0] ? day(data.daily[0].day) : ""}</span><span>{data.daily.at(-1) ? day(data.daily.at(-1)!.day) : ""}</span></div>
        {selectedDay ? <p className={styles.dayDetails} aria-live="polite">{day(selectedDay.day)} · {count(selectedDay.visits)} visitas · {count(selectedDay.pageViews)} visualizações · {count(selectedDay.browsers)} navegadores</p> : null}
      </section><section className={styles.section} aria-label="Tipos de dispositivo"><h4>De onde as pessoas acessam</h4><p className={styles.hint}>Visitas com permissão, por categoria de dispositivo.</p><dl className={styles.breakdown}>{data.devices.map(row => {
        const [label, Icon] = devices[row.device as TrafficDevice] ?? devices.unknown;
        const percent = summary.visits ? row.visits / summary.visits * 100 : 0;
        return <div key={row.device}><dt><span className={styles.metricTitle}><Icon size={16}/>{label}</span><small>{count(row.pageViews)} visualizações</small></dt><dd>{count(row.visits)} <small>{percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% das visitas</small></dd></div>;
      })}</dl></section></div>
      <p className={styles.source}>Um navegador não equivale a uma pessoa ou aparelho: navegadores diferentes e limpeza de dados podem aumentar a estimativa. Os únicos do período são deduplicados, não a soma dos dias. Não há identificação por IP nem vínculo com o cadastro do cliente. Robôs conhecidos, equipe autenticada, prévia e teste são excluídos; bloqueadores podem reduzir a coleta.</p>
    </details>
    <p className={styles.trafficHint}>{data.since ? `Histórico de tráfego disponível desde ${day(data.since)}. ` : "Aguardando as primeiras visualizações após a ativação. "}Horário de Brasília · até 90 dias de histórico. Os contadores antigos não foram convertidos em visitas.</p>
  </section>;
}
