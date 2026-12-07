import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Search, Upload, Plus, Phone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { LeadProfile } from "@/components/lead-profile";
import { formatPhoneBR } from "@/lib/goldenMath";

export const Route = createFileRoute("/_authenticated/cidades")({
  head: () => ({ meta: [{ title: "Cidades · Meta Prospect" }] }),
  component: CidadesPage,
});

type Lead = {
  id: string;
  nome_fantasia: string | null;
  razao_social: string | null;
  cidade: string | null;
  uf: string | null;
  bairro: string | null;
  proprietario: string | null;
  telefone_1: string | null;
  status: string | null;
};
type Ligacao = { lead_id: string | null; outcome: string; created_at: string };
type Toque = { lead_id: string | null; created_at: string };

type Resultado = "novo" | "meeting_scheduled" | "callback" | "gatekeeper" | "not_interested" | "no_answer" | "ligado";

const RESULTADOS: Record<Resultado, { rotulo: string; cor: string }> = {
  novo: { rotulo: "Nunca liguei", cor: "bg-primary/10 text-primary" },
  meeting_scheduled: { rotulo: "Reunião marcada", cor: "bg-emerald-100 text-emerald-700" },
  callback: { rotulo: "Retornar", cor: "bg-amber-100 text-amber-700" },
  gatekeeper: { rotulo: "Secretária atendeu", cor: "bg-violet-100 text-violet-700" },
  not_interested: { rotulo: "Sem interesse", cor: "bg-rose-100 text-rose-700" },
  no_answer: { rotulo: "Não atendeu", cor: "bg-slate-100 text-slate-600" },
  ligado: { rotulo: "Ligação registrada", cor: "bg-blue-100 text-blue-700" },
};

type Escola = Lead & { resultado: Resultado; vezes: number; quando: string | null };

type Cidade = { chave: string; nome: string; uf: string | null; escolas: Escola[]; feitas: number };

type Filtro = "todas" | "falta" | "ligadas" | "reuniao" | "retorno";
const FILTROS: { id: Filtro; rotulo: string; passa: (e: Escola) => boolean }[] = [
  { id: "todas", rotulo: "Todas", passa: () => true },
  { id: "falta", rotulo: "Falta ligar", passa: (e) => e.vezes === 0 },
  { id: "ligadas", rotulo: "Já liguei", passa: (e) => e.vezes > 0 },
  { id: "reuniao", rotulo: "Reunião marcada", passa: (e) => e.resultado === "meeting_scheduled" },
  { id: "retorno", rotulo: "Retornar", passa: (e) => e.resultado === "callback" },
];

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** O Supabase devolve no máximo 1000 linhas por consulta; busca em páginas. */
async function buscarTudo<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: unknown; error: unknown }>) {
  const tudo: T[] = [];
  for (let de = 0; de < 50_000; de += 1000) {
    const { data, error } = await pagina(de, de + 999);
    if (error) throw error;
    const lote = (data ?? []) as T[];
    tudo.push(...lote);
    if (lote.length < 1000) break;
  }
  return tudo;
}

/**
 * Uma ligação pode ter sido registrada no Modo Foco (`call_logs`) ou pelo
 * Disparo / ficha do lead (`disparos` com canal "ligacao"). O Modo Foco grava
 * nos dois, por isso a contagem é o maior dos dois e não a soma.
 */
function montarCidades(leads: Lead[], ligacoes: Ligacao[], toques: Toque[]): Cidade[] {
  const porLead = new Map<string, { logs: number; toques: number; ultimo: string | null; outcome: string | null; outcomeEm: string }>();
  const entrada = (id: string) => {
    let e = porLead.get(id);
    if (!e) porLead.set(id, (e = { logs: 0, toques: 0, ultimo: null, outcome: null, outcomeEm: "" }));
    return e;
  };
  for (const l of ligacoes) {
    if (!l.lead_id) continue;
    const e = entrada(l.lead_id);
    e.logs++;
    if (!e.ultimo || l.created_at > e.ultimo) e.ultimo = l.created_at;
    if (l.created_at > e.outcomeEm) {
      e.outcomeEm = l.created_at;
      e.outcome = l.outcome;
    }
  }
  for (const t of toques) {
    if (!t.lead_id) continue;
    const e = entrada(t.lead_id);
    e.toques++;
    if (!e.ultimo || t.created_at > e.ultimo) e.ultimo = t.created_at;
  }

  const mapa = new Map<string, Cidade>();
  for (const l of leads) {
    const nome = l.cidade?.trim() || "Sem cidade";
    const chave = `${semAcento(nome)}|${l.uf ?? ""}`;
    let c = mapa.get(chave);
    if (!c) mapa.set(chave, (c = { chave, nome, uf: l.uf, escolas: [], feitas: 0 }));
    const h = porLead.get(l.id);
    const vezes = h ? Math.max(h.logs, h.toques) : 0;
    const resultado: Resultado =
      vezes === 0 ? "novo" : h?.outcome && h.outcome in RESULTADOS ? (h.outcome as Resultado) : "ligado";
    c.escolas.push({ ...l, vezes, resultado, quando: h?.ultimo ?? null });
    if (vezes > 0) c.feitas++;
  }

  // Em andamento primeiro, depois as não começadas, por último as concluídas.
  const grupo = (c: Cidade) => (c.feitas === 0 ? 1 : c.feitas === c.escolas.length ? 2 : 0);
  return [...mapa.values()].sort((a, b) => grupo(a) - grupo(b) || b.feitas - a.feitas || a.nome.localeCompare(b.nome, "pt-BR"));
}

const nomeDe = (e: Lead) => e.nome_fantasia ?? e.razao_social ?? "Lead sem nome";

function CidadesPage() {
  const qc = useQueryClient();
  const [chave, setChave] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [termo, setTermo] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);
  const [mostrar, setMostrar] = useState(100);

  const { data, isLoading, error } = useQuery({
    queryKey: ["cidades-painel"],
    queryFn: async () => {
      const db = supabase as unknown as SupabaseClient;
      const [leads, ligacoes, toques] = await Promise.all([
        buscarTudo<Lead>((de, ate) =>
          db.from("leads").select("id,nome_fantasia,razao_social,cidade,uf,bairro,proprietario,telefone_1,status").order("nome_fantasia").order("id").range(de, ate),
        ),
        buscarTudo<Ligacao>((de, ate) => db.from("call_logs").select("lead_id,outcome,created_at").order("id").range(de, ate)),
        buscarTudo<Toque>((de, ate) => db.from("disparos").select("lead_id,created_at").eq("canal", "ligacao").order("id").range(de, ate)),
      ]);
      return montarCidades(leads, ligacoes, toques);
    },
    staleTime: 15_000,
    refetchOnMount: "always",
  });

  const cidades = data ?? [];
  const atual = cidades.find((c) => c.chave === chave) ?? cidades[0] ?? null;

  const total = cidades.reduce((s, c) => s + c.escolas.length, 0);
  const feitas = cidades.reduce((s, c) => s + c.feitas, 0);

  const universo = useMemo(() => {
    const t = semAcento(termo);
    if (!t) return atual?.escolas ?? [];
    return (data ?? []).flatMap((c) => c.escolas).filter((e) => semAcento(`${nomeDe(e)} ${e.razao_social ?? ""}`).includes(t));
  }, [termo, atual, data]);

  const linhas = universo.filter(FILTROS.find((f) => f.id === filtro)!.passa);

  useEffect(() => setMostrar(100), [chave, filtro, termo]);

  /** O Modo Foco lê a cidade escolhida do localStorage. */
  const guardarCidade = (nome: string) => window.localStorage.setItem("cockpit-city", nome);

  return (
    <div className="mx-auto max-w-[1180px] px-4 pt-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">Cidades e autoescolas</div>
          <h1 className="mt-1 text-2xl md:text-3xl">Onde eu já liguei</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <b className="tabular-nums text-foreground">{feitas}</b> de <b className="tabular-nums text-foreground">{total}</b> autoescolas já receberam ligação ·{" "}
            <b className="tabular-nums text-foreground">{total - feitas}</b> faltando · <b className="tabular-nums text-foreground">{cidades.length}</b> cidades
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              placeholder="Já liguei pra essa autoescola?"
              aria-label="Buscar autoescola em todas as cidades"
              className="h-10 rounded-full bg-card pl-9"
            />
          </div>
          <Button asChild variant="outline" className="h-10 rounded-2xl">
            <Link to="/leads"><Upload className="mr-2 h-4 w-4" /> Importar planilha</Link>
          </Button>
          <Button asChild className="h-10 rounded-2xl shadow-[var(--shadow-elegant)]">
            <Link to="/leads"><Plus className="mr-2 h-4 w-4" /> Buscar cidade nova</Link>
          </Button>
        </div>
      </div>

      {error ? (
        <p className="glass-card mt-4 rounded-3xl p-8 text-center text-sm text-destructive">Não deu para carregar as ligações. Atualize a página.</p>
      ) : isLoading ? (
        <p className="glass-card mt-4 rounded-3xl p-8 text-center text-sm text-muted-foreground">Carregando…</p>
      ) : !atual ? (
        <p className="glass-card mt-4 rounded-3xl p-8 text-center text-sm text-muted-foreground">Nenhuma autoescola ainda. Use "Buscar cidade nova".</p>
      ) : (
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <div className="glass-card max-h-[70vh] overflow-y-auto rounded-3xl">
            {cidades.map((c) => {
              const t = c.escolas.length;
              const pct = Math.round((c.feitas / t) * 100);
              const ativa = !termo && c.chave === atual.chave;
              return (
                <button
                  key={c.chave}
                  onClick={() => { setChave(c.chave); setTermo(""); setFiltro("todas"); }}
                  aria-pressed={ativa}
                  className={`block w-full border-b border-l-[3px] px-4 py-3 text-left last:border-b-0 ${ativa ? "border-l-primary bg-accent" : "border-l-transparent hover:bg-white/60"}`}
                >
                  <span className="flex justify-between gap-2 text-sm font-semibold">
                    <span className="truncate">{c.nome}</span>
                    <span className="tabular-nums">{c.feitas}/{t}</span>
                  </span>
                  <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-border">
                    <span className={`block h-full rounded-full ${pct === 100 ? "bg-emerald-600" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                  </span>
                  <span className="mt-1 flex justify-between text-xs text-muted-foreground">
                    <span>{c.feitas === 0 ? "não comecei" : c.feitas === t ? "concluída" : `faltam ${t - c.feitas}`}</span>
                    <span>{c.uf}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="glass-card overflow-hidden rounded-3xl">
            <div className="flex flex-wrap items-center gap-1 border-b px-3 py-2.5">
              {FILTROS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFiltro(f.id)}
                  aria-pressed={filtro === f.id}
                  className={`rounded-full px-3 py-1.5 text-sm font-semibold ${filtro === f.id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {f.rotulo} <span className="tabular-nums">{universo.filter(f.passa).length}</span>
                </button>
              ))}
              {!termo && atual.nome !== "Sem cidade" && (
                <Button asChild size="sm" className="ml-auto rounded-full">
                  <Link to="/cockpit" onClick={() => guardarCidade(atual.nome)}><Phone className="mr-1.5 h-3.5 w-3.5" /> Ligar em {atual.nome}</Link>
                </Button>
              )}
            </div>

            {linhas.length === 0 && (
              <p className="p-8 text-center text-sm text-muted-foreground">{termo ? "Nenhuma autoescola com esse nome." : "Nada aqui nesta cidade."}</p>
            )}
            {linhas.slice(0, mostrar).map((e) => (
              <div key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b px-4 py-2.5 last:border-b-0 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{nomeDe(e)}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {[termo ? e.cidade : null, e.bairro, e.proprietario].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="col-start-1 text-xs tabular-nums text-muted-foreground md:col-start-auto">{e.telefone_1 ? formatPhoneBR(e.telefone_1) : "sem telefone"}</div>
                <div className="col-start-1 md:col-start-auto">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${RESULTADOS[e.resultado].cor}`}>{RESULTADOS[e.resultado].rotulo}</span>
                  {e.vezes > 0 && e.quando && (
                    <div className="text-xs text-muted-foreground">
                      {new Date(e.quando).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} · {e.vezes} {e.vezes > 1 ? "ligações" : "ligação"}
                    </div>
                  )}
                </div>
                <Button size="sm" variant="outline" className="col-start-2 row-start-1 rounded-xl md:col-start-auto md:row-start-auto" onClick={() => setAberto(e.id)}>
                  Abrir
                </Button>
              </div>
            ))}
            {linhas.length > mostrar && (
              <button onClick={() => setMostrar((n) => n + 100)} className="w-full py-3 text-sm font-semibold text-primary">
                Mostrar mais ({linhas.length - mostrar})
              </button>
            )}
          </div>
        </div>
      )}

      <LeadProfile
        leadId={aberto}
        open={!!aberto}
        onOpenChange={(v) => {
          if (!v) {
            setAberto(null);
            qc.invalidateQueries({ queryKey: ["cidades-painel"] });
          }
        }}
        onChanged={() => qc.invalidateQueries({ queryKey: ["cidades-painel"] })}
      />
    </div>
  );
}
