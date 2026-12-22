"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BarChart3,
  Boxes,
  ClipboardList,
  CreditCard,
  Gauge,
  MessagesSquare,
  MessageSquareText,
  Package,
  Paintbrush,
  ScrollText,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
  Users,
  WalletCards
} from "lucide-react";

const primaryItems = [
  { href: "/dashboard", label: "Dashboard", icon: Gauge },
  { href: "/pricing", label: "Precificador", icon: BarChart3 },
  { href: "/studio", label: "Estúdio de criação", icon: Paintbrush },
  { href: "/finance", label: "Financeiro", icon: WalletCards }
];

const settingsItems = [
  { href: "/settings", label: "Geral", icon: Settings },
  { href: "/billing", label: "Assinatura", icon: CreditCard },
  { href: "/products", label: "Produtos", icon: Package },
  { href: "/platforms", label: "Canais", icon: Store },
  { href: "/packaging", label: "Embalagens", icon: Boxes },
  { href: "/shipping", label: "Frete", icon: Truck },
  { href: "/customers", label: "Clientes", icon: Users },
  { href: "/quotes", label: "Orcamentos", icon: ClipboardList },
  { href: "/users", label: "Usuarios", icon: ShieldCheck },
  { href: "/audit", label: "Auditoria", icon: ScrollText }
];

export function SidebarNav({ isSuperAdmin = false }: { isSuperAdmin?: boolean }) {
  const pathname = usePathname();
  const [canAccessFinance, setCanAccessFinance] = useState(isSuperAdmin);
  const [commerce, setCommerce] = useState({ read: false, configure: false, support: false });
  const [supportCount, setSupportCount] = useState(0);

  useEffect(() => {
    let active = true;
    fetch("/api/me", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (!active || !payload?.profile) return;
        const profile = payload.profile as { role?: string; is_super_admin?: boolean };
        setCanAccessFinance(Boolean(profile.is_super_admin || profile.role === "owner" || profile.role === "admin"));
        setCommerce({ read: Boolean(payload.commerce?.read), configure: Boolean(payload.commerce?.configure), support: Boolean(payload.commerce?.support) });
      })
      .catch(() => null);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!commerce.support) return;
    const controller = new AbortController(); let working = false;
    async function update() {
      if (document.hidden || working) return; working = true;
      try { const response = await fetch("/api/commerce/admin/support?summary=1", { cache: "no-store", signal: controller.signal }); if (response.ok) { const data = await response.json(); if (!controller.signal.aborted) setSupportCount(Number(data.summary?.new) || 0); } } catch {} finally { working = false; }
    }
    void update(); const timer = window.setInterval(() => void update(), 60000);
    const refresh = () => { void update(); };
    window.addEventListener("commerce:support-updated", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("commerce:support-updated", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [commerce.support]);

  return (
    <nav className="flex gap-2 overflow-x-auto pb-1 text-sm [-webkit-overflow-scrolling:touch] lg:grid lg:gap-6 lg:overflow-visible lg:pb-0">
      <div className="flex shrink-0 gap-2 lg:grid lg:gap-1">
        {primaryItems.filter((item) => item.href !== "/finance" || canAccessFinance).map((item) => (
          <NavItem active={isActive(pathname, item.href)} href={item.href} icon={item.icon} key={item.href}>
            {item.label}
          </NavItem>
        ))}
        {commerce.read ? <NavItem active={isActive(pathname, "/commerce/orders")} href="/commerce/orders" icon={ClipboardList}>Pedidos da loja</NavItem> : null}
        {commerce.configure ? <NavItem active={isActive(pathname, "/commerce/feedback")} href="/commerce/feedback" icon={MessageSquareText}>Voz do cliente</NavItem> : null}
        {commerce.support ? <NavItem active={isActive(pathname, "/commerce/support")} href="/commerce/support" icon={MessagesSquare}>Atendimento da loja{supportCount > 0 ? <span aria-label={supportCount === 1 ? "1 nova solicitação" : `${supportCount} novas solicitações`} className={`ml-2 inline-grid min-w-5 place-items-center rounded px-1.5 text-xs font-semibold ${isActive(pathname, "/commerce/support") ? "bg-zinc-950/15 text-zinc-950" : "bg-sky-400/15 text-sky-200"}`}>{supportCount > 99 ? "99+" : supportCount}</span> : null}</NavItem> : null}
        {isSuperAdmin ? (
          <NavItem active={isActive(pathname, "/superadmin")} href="/superadmin" icon={Sparkles}>
            Superadmin global
          </NavItem>
        ) : null}
      </div>

      <div className="flex shrink-0 gap-2 lg:block">
        <div className="hidden lg:mb-2 lg:flex lg:items-center lg:gap-2 lg:px-3 lg:text-xs lg:font-semibold lg:uppercase lg:tracking-wide lg:text-zinc-500">
          <Settings size={14} />
          Configuracoes
        </div>
        <div className="flex gap-2 lg:grid lg:gap-1">
          {settingsItems.map((item) => (
            <NavItem active={isActive(pathname, item.href)} href={item.href} icon={item.icon} key={item.href} nested>
              {item.label}
            </NavItem>
          ))}
          {commerce.configure ? <NavItem active={isActive(pathname, "/commerce")} href="/commerce" icon={Store} nested>Loja online</NavItem> : null}
        </div>
      </div>
    </nav>
  );
}

function NavItem({
  active,
  children,
  href,
  icon: Icon,
  nested = false
}: {
  active: boolean;
  children: React.ReactNode;
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  nested?: boolean;
}) {
  return (
    <Link
      className={[
        "group relative flex shrink-0 items-center gap-2 rounded-lg px-3 py-2.5 transition-colors lg:gap-3",
        nested ? "lg:ml-2" : "",
        active
          ? "bg-amber-500 text-zinc-950 shadow-lg shadow-amber-500/10"
          : "text-zinc-300 hover:bg-zinc-800/90 hover:text-white"
      ].join(" ")}
      href={href}
    >
      <span
        className={[
          "absolute left-0 top-1/2 hidden h-6 w-1 -translate-y-1/2 rounded-r-full transition-opacity lg:block",
          active ? "bg-zinc-950 opacity-100" : "bg-amber-400 opacity-0 group-hover:opacity-70"
        ].join(" ")}
      />
      <Icon className={active ? "text-zinc-950" : "text-zinc-500 group-hover:text-amber-300"} size={17} />
      <span className="whitespace-nowrap font-medium">{children}</span>
    </Link>
  );
}

function isActive(pathname: string, href: string) {
  if (href === "/commerce/orders") return pathname === href || pathname.startsWith(`${href}/`);
  if (href === "/dashboard") return pathname === href;
  if (href === "/quotes") return pathname === "/quotes" || pathname.startsWith("/quotes/");
  return pathname === href;
}
