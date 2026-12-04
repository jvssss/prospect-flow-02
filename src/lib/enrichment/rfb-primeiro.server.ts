import type { SupabaseClient } from "@supabase/supabase-js";
import type { BaseLocal, RegistroBase } from "@/lib/qsa/base-local";
import { normCidade } from "@/lib/rfb-match";
import { separarCidadeUf, UFS } from "@/lib/uf";

/**
 * Busca de leads com a base da Receita em primeiro lugar.
 *
 *  1. As autoescolas ATIVAS da cidade saem de `public/rfb/<UF>.json` e viram leads
 *     (sem custo, já com CNPJ, razão social e sócios).
 *  2. O Apify (Google Maps) só entra para completar o telefone dos leads da cidade
 *     que estão sem telefone. Ele não cria lead novo.
 */

export type CidadeNaBase = { cidade: string; uf: string; registros: RegistroBase[] };

/**
 * Acha a cidade na base. Com UF ("Ipatinga - MG") olha só aquele arquivo.
 * Sem UF, procura em todos e só aceita se a cidade existir em uma UF só.
 */
export async function localizarCidade(
  base: BaseLocal,
  texto: string,
): Promise<{ ok: CidadeNaBase } | { ambigua: string[] } | { ausente: true }> {
  const { cidade, uf } = separarCidadeUf(texto);
  const chave = normCidade(cidade);
  const ufs = uf ? [uf] : [...UFS];
  const achados: CidadeNaBase[] = [];
  for (const u of ufs) {
    const lista = (await base.arquivo(u))?.cidades[chave];
    if (lista?.length) achados.push({ cidade: lista[0].cidade ?? cidade, uf: u, registros: lista });
  }
  if (achados.length === 1) return { ok: achados[0] };
  if (achados.length > 1) return { ambigua: achados.map((a) => a.uf) };
  return { ausente: true };
}

/** Sócio PF administrador primeiro; senão o primeiro PF. */
function decisor(socios: RegistroBase["socios"]): string | null {
  const pf = socios.filter((s) => s.tipo === "PF");
  return (pf.find((s) => /administrador/i.test(s.qualificacao ?? "")) ?? pf[0])?.nome ?? null;
}

export function rfbParaLead(r: RegistroBase, userId: string, jobId: string | null) {
  const socios = r.socios.map((s) => ({ nome: s.nome, qualificacao: s.qualificacao }));
  return {
    user_id: userId,
    source: "rfb",
    enrichment_job_id: jobId,
    status: "new",
    pipeline_stage: "activate",
    cnpj: r.cnpj,
    razao_social: r.razao,
    nome_fantasia: r.fantasia || r.razao,
    capital_social: r.capital,
    data_abertura: r.abertura,
    bairro: r.bairro,
    cidade: r.cidade,
    uf: r.uf,
    telefone_1: r.telefone,
    telefone_receita: r.telefone,
    email: r.email ? r.email.toLowerCase() : null,
    socios: socios.length ? socios : null,
    proprietario: decisor(r.socios),
    // Já veio da Receita: não precisa passar pela verificação de QSA.
    enrichment_status: "enriched",
  };
}

/** Grava como lead as autoescolas ativas da cidade que o usuário ainda não tem. */
export async function importarDaBase(
  sb: SupabaseClient,
  userId: string,
  jobId: string,
  alvo: CidadeNaBase,
): Promise<{ criados: number; ja_existiam: number; inativas: number }> {
  const ativas = alvo.registros.filter((r) => r.situacao === "02");
  const cnpjs = ativas.map((r) => r.cnpj);

  const existentes = new Set<string>();
  for (let i = 0; i < cnpjs.length; i += 200) {
    const { data, error } = await sb
      .from("leads")
      .select("cnpj")
      .eq("user_id", userId)
      .in("cnpj", cnpjs.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const r of data ?? []) existentes.add(r.cnpj as string);
  }

  const novos = ativas.filter((r) => !existentes.has(r.cnpj)).map((r) => rfbParaLead(r, userId, jobId));
  for (let i = 0; i < novos.length; i += 500) {
    const { error } = await sb.from("leads").insert(novos.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
  return { criados: novos.length, ja_existiam: existentes.size, inativas: alvo.registros.length - ativas.length };
}

export type LeadSemTelefone = { id: string; cnpj: string | null; nome_fantasia: string | null; bairro: string | null };

/**
 * Leads da cidade, de qualquer origem, que continuam sem telefone.
 * `grafias`: a da Receita ("GOIANIA") e a digitada ("Goiânia"); o banco compara
 * sem caixa mas com acento, então cada grafia vira uma consulta.
 */
export async function leadsSemTelefone(
  sb: SupabaseClient,
  userId: string,
  grafias: string[],
  uf: string,
): Promise<LeadSemTelefone[]> {
  const chave = normCidade(grafias[0]);
  const vistos = new Map<string, LeadSemTelefone>();
  for (const g of new Set(grafias.map((x) => x.trim()).filter(Boolean))) {
    const { data, error } = await sb
      .from("leads")
      .select("id,cnpj,nome_fantasia,bairro,cidade")
      .eq("user_id", userId)
      .eq("uf", uf)
      .is("telefone_1", null)
      .is("telefone_2", null)
      .ilike("cidade", g.replace(/[%_]/g, ""))
      .limit(1000);
    if (error) throw new Error(error.message);
    for (const l of data ?? []) {
      if (normCidade(l.cidade as string) === chave) vistos.set(l.id as string, l as LeadSemTelefone);
    }
  }
  return [...vistos.values()];
}

type Place = {
  title?: string;
  name?: string;
  phone?: string;
  phoneUnformatted?: string;
  neighborhood?: string;
  address?: string;
  website?: string;
  totalScore?: number;
  reviewsCount?: number;
  openingHours?: unknown;
  url?: string;
  placeId?: string;
};

/**
 * Cruza os places do Maps com os leads sem telefone. O par sai do mesmo matcher
 * da verificação de QSA (`base.porNome`): place -> CNPJ da Receita -> lead.
 * Se o CNPJ exato não for de um lead sem telefone, aceita uma filial da mesma
 * raiz, desde que só um lead sem telefone tenha aquela raiz.
 */
export async function completarTelefones(
  sb: SupabaseClient,
  base: BaseLocal,
  alvo: { cidade: string; uf: string },
  semTelefone: LeadSemTelefone[],
  places: Place[],
): Promise<{ completados: number; places_sem_par: number }> {
  const porCnpj = new Map(semTelefone.filter((l) => l.cnpj).map((l) => [l.cnpj as string, l]));
  const porRaiz = new Map<string, LeadSemTelefone[]>();
  for (const l of semTelefone) {
    if (!l.cnpj) continue;
    const k = l.cnpj.slice(0, 8);
    porRaiz.set(k, [...(porRaiz.get(k) ?? []), l]);
  }

  const usados = new Set<string>();
  let completados = 0;
  let semPar = 0;
  for (const p of places) {
    const telefone = p.phone ?? p.phoneUnformatted ?? null;
    const nome = p.title ?? p.name;
    if (!telefone || !nome) {
      semPar++;
      continue;
    }
    const achado = await base.porNome(nome, alvo.cidade, alvo.uf, p.neighborhood ?? null, [telefone]);
    const cnpj = achado?.empresa.cnpj;
    let lead = cnpj ? porCnpj.get(cnpj) : undefined;
    if (!lead && cnpj) {
      const irmas = porRaiz.get(cnpj.slice(0, 8)) ?? [];
      if (irmas.length === 1) lead = irmas[0];
    }
    if (!lead || usados.has(lead.id)) {
      semPar++;
      continue;
    }
    usados.add(lead.id);

    const { error } = await sb
      .from("leads")
      .update({
        telefone_1: telefone,
        telefone_google: telefone,
        website: p.website ?? null,
        google_rating: p.totalScore ?? null,
        google_reviews: p.reviewsCount ?? null,
        opening_hours: p.openingHours ?? null,
        google_meu_negocio:
          p.url ?? (p.placeId ? `https://www.google.com/maps/place/?q=place_id:${p.placeId}` : null),
      })
      .eq("id", lead.id)
      .is("telefone_1", null);
    if (error) throw new Error(error.message);
    completados++;
  }
  return { completados, places_sem_par: semPar };
}
