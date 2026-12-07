import { Link, useRouterState } from "@tanstack/react-router";
import {
  Target,
  LogOut,
  Gauge,
  Send,
  KanbanSquare,
  MapPin,
  BarChart3,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";

// Cinco itens no menu. "Leads" é aberta pelos botões da tela Cidades.
const TABS = [
  { to: "/cidades", label: "Cidades", icon: MapPin, grupo: ["/cidades", "/leads"] },
  { to: "/cockpit", label: "Ligar", icon: Gauge, grupo: ["/cockpit"] },
  { to: "/crm", label: "Funil", icon: KanbanSquare, grupo: ["/crm", "/sdr", "/closer", "/qualify"] },
  { to: "/disparo", label: "Disparo", icon: Send, grupo: ["/disparo"] },
  { to: "/demandas", label: "Resultados", icon: BarChart3, grupo: ["/demandas", "/diario", "/goals"] },
] as const;

const RESULTADOS = [
  { to: "/demandas", label: "Hoje" },
  { to: "/diario", label: "Diário" },
  { to: "/goals", label: "Números" },
] as const;

const dentro = (pathname: string, base: string) => pathname === base || pathname.startsWith(base + "/");

export function TopNav({ user }: { user: { email?: string | null; user_metadata?: any } | null }) {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const qc = useQueryClient();

  async function handleLogout() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    toast.success("Sessão encerrada");
    window.location.href = "/auth";
  }

  const name =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Usuário";
  const initial = String(name).trim().charAt(0).toUpperCase();

  return (
    <header className="sticky top-0 z-30 pt-3">
      <div className="mx-auto grid h-16 max-w-[1500px] grid-cols-[auto_1fr_auto] items-center gap-4 px-6">
        <Link to="/cidades" className="flex items-center gap-2.5">
          <div className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-primary to-[color:var(--primary-glow)] text-primary-foreground shadow-[var(--shadow-elegant)]">
            <Target className="h-4 w-4" />
          </div>
          <span className="hidden font-display text-xl tracking-tight sm:inline">
            meta<span className="text-primary">prospect</span>
          </span>
        </Link>

        <nav className="mx-auto flex items-center gap-1 rounded-full border border-[color:var(--border-subtle)] bg-white/70 p-1 shadow-[var(--shadow-glass)] backdrop-blur-xl">
          {TABS.map((t) => {
            const active = t.grupo.some((g) => dentro(pathname, g));
            const Icon = t.icon;
            return (
              <Link
                key={t.to}
                to={t.to}
                preload="intent"
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? "bg-foreground text-background shadow-[var(--shadow-soft)]"
                    : "text-muted-foreground hover:bg-white/60 hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden md:inline">{t.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 rounded-full border border-[color:var(--border-subtle)] bg-white/70 p-1 shadow-[var(--shadow-glass)] backdrop-blur-xl">
          <div
            title={user?.email ?? name}
            className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-primary to-[color:var(--primary-glow)] text-sm font-bold text-primary-foreground shadow-[var(--shadow-elegant)]">
            {initial}
          </div>
          <button
            onClick={handleLogout}
            title="Sair"
            className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground transition hover:bg-white/60 hover:text-foreground"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {RESULTADOS.some((r) => dentro(pathname, r.to)) && (
        <div className="mt-1 flex justify-center">
          <div className="flex gap-1 rounded-full border border-[color:var(--border-subtle)] bg-white/70 p-1 backdrop-blur-xl">
            {RESULTADOS.map((r) => (
              <Link
                key={r.to}
                to={r.to}
                className={`rounded-full px-4 py-1 text-xs font-semibold ${dentro(pathname, r.to) ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {r.label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </header>
  );
}
