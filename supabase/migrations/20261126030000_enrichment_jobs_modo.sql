-- Busca de leads com a base da Receita primeiro.
-- modo:   'rfb'   = leads saíram da base local; Apify só completa telefone.
--         'apify' = cidade fora da base (ou nicho que não é autoescola); busca completa no Maps.
-- resumo: contagens da importação e do complemento, para a tela mostrar.
ALTER TABLE public.enrichment_jobs
  ADD COLUMN IF NOT EXISTS modo text NOT NULL DEFAULT 'apify',
  ADD COLUMN IF NOT EXISTS resumo jsonb;
