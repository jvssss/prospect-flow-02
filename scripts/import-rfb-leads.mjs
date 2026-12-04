// Importa as autoescolas ATIVAS da base da Receita (public/rfb/*.json) como leads.
//
// Uso:
//   node scripts/import-rfb-leads.mjs <user_id> [UF,UF,...]
//
// Lê SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do .env e do .env.local.
// Idempotente: pula CNPJ que o usuário já tem. Para desfazer:
//   delete from public.leads where source = 'rfb' and user_id = '<user_id>';

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function lerEnv() {
  const env = {};
  for (const f of [".env", ".env.local"]) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    for (const linha of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/);
      if (m) env[m[1]] = m[2];
    }
  }
  return { ...env, ...process.env };
}

const env = lerEnv();
const URL_ = env.SUPABASE_URL;
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
const userId = process.argv[2];
const ufs = process.argv[3] ? process.argv[3].toUpperCase().split(",") : null;

if (!URL_ || !KEY) throw new Error("Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env/.env.local");
if (!/^[0-9a-f-]{36}$/.test(userId ?? "")) throw new Error("Passe o user_id (uuid) como primeiro argumento");

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

/** Sócio PF administrador primeiro; senão o primeiro PF; senão nenhum. */
function decisor(socios) {
  const pf = socios.filter((s) => s.tipo === "PF");
  return (pf.find((s) => /administrador/i.test(s.qualificacao ?? "")) ?? pf[0])?.nome ?? null;
}

function paraLead(r) {
  const socios = (r.socios ?? []).map((s) => ({ nome: s.nome, qualificacao: s.qualificacao }));
  return {
    user_id: userId,
    source: "rfb",
    status: "new",
    pipeline_stage: "activate",
    cnpj: r.cnpj,
    razao_social: r.razao ?? null,
    nome_fantasia: r.fantasia || r.razao || null,
    capital_social: r.capital ?? null,
    data_abertura: r.abertura ?? null,
    bairro: r.bairro ?? null,
    cidade: r.cidade ?? null,
    uf: r.uf ?? null,
    telefone_1: r.telefone ?? null,
    telefone_receita: r.telefone ?? null,
    email: r.email ? String(r.email).toLowerCase() : null,
    socios: socios.length ? socios : null,
    proprietario: decisor(r.socios ?? []),
    // Já veio da Receita: não precisa passar pela verificação de QSA.
    enrichment_status: "enriched",
  };
}

async function cnpjsExistentes() {
  const vistos = new Set();
  for (let de = 0; ; de += 1000) {
    const res = await fetch(
      `${URL_}/rest/v1/leads?select=cnpj&user_id=eq.${userId}&cnpj=not.is.null&order=id`,
      { headers: { ...headers, Range: `${de}-${de + 999}` } },
    );
    if (!res.ok) throw new Error(`Leitura dos leads falhou: ${res.status} ${await res.text()}`);
    const linhas = await res.json();
    for (const l of linhas) vistos.add(l.cnpj);
    if (linhas.length < 1000) return vistos;
  }
}

const dir = path.join(ROOT, "public", "rfb");
const ja = await cnpjsExistentes();
const novos = [];
for (const f of fs.readdirSync(dir).sort()) {
  if (f.startsWith("_") || !f.endsWith(".json")) continue;
  if (ufs && !ufs.includes(f.slice(0, 2))) continue;
  const arq = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  for (const lista of Object.values(arq.cidades)) {
    for (const r of lista) {
      if (r.situacao !== "02" || !r.cnpj || ja.has(r.cnpj)) continue;
      ja.add(r.cnpj);
      novos.push(paraLead(r));
    }
  }
}

console.log(`Já existiam: ${ja.size - novos.length}. A importar: ${novos.length}.`);
const LOTE = 500;
for (let i = 0; i < novos.length; i += LOTE) {
  const res = await fetch(`${URL_}/rest/v1/leads`, {
    method: "POST",
    headers: { ...headers, Prefer: "return=minimal" },
    body: JSON.stringify(novos.slice(i, i + LOTE)),
  });
  if (!res.ok) throw new Error(`Lote ${i / LOTE} falhou: ${res.status} ${await res.text()}`);
  process.stdout.write(`\r${Math.min(i + LOTE, novos.length)}/${novos.length}`);
}
console.log("\nPronto.");
