-- Mais schema que existia só no banco do Lovable, reconstruído a partir do código:
-- a base local da Receita (rfb_autoescolas, rfb_socios) e os campos do perfil do lead.

CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() não é IMMUTABLE, então não pode entrar numa coluna gerada direto.
-- O wrapper fixa o dicionário e devolve o mesmo que normCidade() em src/lib/rfb-match.ts:
-- sem acento, maiúsculo, tudo que não é A-Z0-9 vira um espaço, sem espaço nas pontas.
CREATE OR REPLACE FUNCTION public.rfb_norm_cidade(s text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public AS $$
  SELECT trim(regexp_replace(upper(public.unaccent('public.unaccent'::regdictionary, coalesce(s, ''))), '[^A-Z0-9]+', ' ', 'g'));
$$;

-- Estabelecimentos de autoescola (CNAE 8599601). Carga: _dados-rfb/LOTE_autoescolas_*.sql
CREATE TABLE IF NOT EXISTS public.rfb_autoescolas (
  cnpj text PRIMARY KEY,
  cnpj_basico text NOT NULL,
  nome_fantasia text,
  razao_social text,
  cidade text,
  uf text,
  bairro text,
  cep text,
  telefone text,
  ativa boolean NOT NULL DEFAULT true,
  matriz boolean NOT NULL DEFAULT false,
  cidade_norm text GENERATED ALWAYS AS (public.rfb_norm_cidade(cidade)) STORED
);
CREATE INDEX IF NOT EXISTS rfb_autoescolas_cidade_norm_idx ON public.rfb_autoescolas (cidade_norm, uf);
CREATE INDEX IF NOT EXISTS rfb_autoescolas_cnpj_basico_idx ON public.rfb_autoescolas (cnpj_basico);
GRANT SELECT ON public.rfb_autoescolas TO authenticated;
GRANT ALL ON public.rfb_autoescolas TO service_role;
ALTER TABLE public.rfb_autoescolas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated read rfb_autoescolas" ON public.rfb_autoescolas
  FOR SELECT TO authenticated USING (true);

-- Quadro de sócios por empresa. Carga: _dados-rfb/LOTE_socios_*.sql
CREATE TABLE IF NOT EXISTS public.rfb_socios (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cnpj_basico text NOT NULL,
  nome text NOT NULL,
  qualificacao text
);
CREATE INDEX IF NOT EXISTS rfb_socios_cnpj_basico_idx ON public.rfb_socios (cnpj_basico);
GRANT SELECT ON public.rfb_socios TO authenticated;
GRANT ALL ON public.rfb_socios TO service_role;
ALTER TABLE public.rfb_socios ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated read rfb_socios" ON public.rfb_socios
  FOR SELECT TO authenticated USING (true);

-- Perfil do lead (src/components/lead-profile.tsx).
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS icp text,
  ADD COLUMN IF NOT EXISTS temperatura text,
  ADD COLUMN IF NOT EXISTS oportunidade numeric,
  ADD COLUMN IF NOT EXISTS responsavel text,
  ADD COLUMN IF NOT EXISTS etiquetas text[],
  ADD COLUMN IF NOT EXISTS campos_extras jsonb;
CREATE INDEX IF NOT EXISTS leads_etiquetas_idx ON public.leads USING gin (etiquetas);
