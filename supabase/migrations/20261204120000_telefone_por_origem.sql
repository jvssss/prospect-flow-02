-- Telefone por origem. telefone_1 continua sendo o número "de discagem" do lead;
-- estas colunas guardam de onde cada número veio, para o Modo Foco mostrar os dois.
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS telefone_receita text,
  ADD COLUMN IF NOT EXISTS telefone_google text;

-- Backfill.
-- Lead da Receita sem link do Maps: telefone_1 veio do arquivo da Receita.
UPDATE public.leads
   SET telefone_receita = telefone_1
 WHERE source = 'rfb'
   AND google_meu_negocio IS NULL
   AND telefone_1 IS NOT NULL
   AND telefone_receita IS NULL;

-- Lead do Maps, ou da Receita completado pelo Maps: telefone_1 veio do Google.
UPDATE public.leads
   SET telefone_google = telefone_1
 WHERE (source = 'apify_gmaps' OR google_meu_negocio IS NOT NULL)
   AND telefone_1 IS NOT NULL
   AND telefone_google IS NULL;
