import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BaseLocal, type ArquivoUf, type RegistroBase } from "@/lib/qsa/base-local";
import { completarTelefones, localizarCidade, rfbParaLead } from "./rfb-primeiro.server";

function reg(p: Partial<RegistroBase>): RegistroBase {
  return {
    cnpj: "00000000000100",
    basico: "00000000",
    matriz: true,
    fantasia: null,
    situacao: "02",
    abertura: null,
    bairro: null,
    cep: null,
    uf: "GO",
    cidade: "GOIANIA",
    telefone: null,
    email: null,
    razao: null,
    capital: null,
    socios: [],
    ...p,
  };
}

const arquivos: Record<string, ArquivoUf> = {
  GO: {
    uf: "GO",
    mes: "2026-11",
    fonte: "teste",
    cidades: {
      GOIANIA: [
        reg({ cnpj: "11111111000101", basico: "11111111", fantasia: "AUTOESCOLA ALFA", razao: "ALFA CFC LTDA", bairro: "CENTRO" }),
        reg({ cnpj: "22222222000102", basico: "22222222", fantasia: "CFC BETA", razao: "BETA CFC LTDA", telefone: "6232220000" }),
      ],
      "SANTA HELENA DE GOIAS": [reg({ cnpj: "33333333000103", cidade: "SANTA HELENA DE GOIAS" })],
    },
  },
  PR: {
    uf: "PR",
    mes: "2026-11",
    fonte: "teste",
    cidades: { "SANTA HELENA": [reg({ cnpj: "44444444000104", uf: "PR", cidade: "SANTA HELENA" })] },
  },
  SC: {
    uf: "SC",
    mes: "2026-11",
    fonte: "teste",
    cidades: { "SANTA HELENA": [reg({ cnpj: "55555555000105", uf: "SC", cidade: "SANTA HELENA" })] },
  },
};

const base = () => new BaseLocal(async (uf) => arquivos[uf] ?? null);

/** Supabase falso: só o `update().eq().is()` que `completarTelefones` usa. */
function sbFalso() {
  const updates: { id: string; valores: Record<string, unknown> }[] = [];
  const sb = {
    from: () => ({
      update: (valores: Record<string, unknown>) => ({
        eq: (_c: string, id: string) => ({
          is: async () => {
            updates.push({ id, valores });
            return { error: null };
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return { sb, updates };
}

describe("localizarCidade", () => {
  it("acha a cidade com UF, ignorando acento e caixa", async () => {
    const r = await localizarCidade(base(), "Goiânia - GO");
    expect("ok" in r && r.ok.uf).toBe("GO");
    expect("ok" in r && r.ok.registros).toHaveLength(2);
  });

  it("acha sem UF quando a cidade existe em um estado só", async () => {
    const r = await localizarCidade(base(), "goiania");
    expect("ok" in r && r.ok.uf).toBe("GO");
  });

  it("pede a UF quando o nome existe em mais de um estado", async () => {
    const r = await localizarCidade(base(), "Santa Helena");
    expect("ambigua" in r && r.ambigua.sort()).toEqual(["PR", "SC"]);
  });

  it("devolve ausente para cidade fora da base", async () => {
    expect(await localizarCidade(base(), "Atlantida - GO")).toEqual({ ausente: true });
  });
});

describe("rfbParaLead", () => {
  it("escolhe o sócio administrador PF como dono e marca como enriquecido", () => {
    const l = rfbParaLead(
      reg({
        fantasia: "",
        razao: "ALFA CFC LTDA",
        email: "Contato@Alfa.com",
        socios: [
          { nome: "EMPRESA X", tipo: "PJ", qualificacao: "Sócio-Administrador", desde: null },
          { nome: "MARIA", tipo: "PF", qualificacao: "Sócio", desde: null },
          { nome: "JOAO", tipo: "PF", qualificacao: "Sócio-Administrador", desde: null },
        ],
      }),
      "u1",
      "j1",
    );
    expect(l.proprietario).toBe("JOAO");
    expect(l.nome_fantasia).toBe("ALFA CFC LTDA");
    expect(l.email).toBe("contato@alfa.com");
    expect(l.status).toBe("new");
    expect(l.enrichment_status).toBe("enriched");
  });
});

describe("completarTelefones", () => {
  const alvo = { cidade: "GOIANIA", uf: "GO" };

  it("grava o telefone do Maps só no lead da Receita que casa e está sem telefone", async () => {
    const { sb, updates } = sbFalso();
    const r = await completarTelefones(
      sb,
      base(),
      alvo,
      [{ id: "lead-alfa", cnpj: "11111111000101", nome_fantasia: "AUTOESCOLA ALFA", bairro: "CENTRO" }],
      [
        { title: "Autoescola Alfa", phone: "(62) 99999-0000", neighborhood: "Centro", url: "https://maps/alfa" },
        { title: "Padaria do Zé", phone: "(62) 3333-0000" },
        { title: "CFC Sem Telefone" },
      ],
    );
    expect(r).toEqual({ completados: 1, places_sem_par: 2 });
    expect(updates).toEqual([
      expect.objectContaining({
        id: "lead-alfa",
        valores: expect.objectContaining({ telefone_1: "(62) 99999-0000", google_meu_negocio: "https://maps/alfa" }),
      }),
    ]);
  });

  it("não usa o mesmo lead duas vezes quando o Maps tem duplicata", async () => {
    const { sb, updates } = sbFalso();
    const r = await completarTelefones(
      sb,
      base(),
      alvo,
      [{ id: "lead-alfa", cnpj: "11111111000101", nome_fantasia: "AUTOESCOLA ALFA", bairro: "CENTRO" }],
      [
        { title: "Autoescola Alfa", phone: "(62) 99999-0000" },
        { title: "Auto Escola Alfa", phone: "(62) 98888-0000" },
      ],
    );
    expect(r.completados).toBe(1);
    expect(updates).toHaveLength(1);
  });
});
