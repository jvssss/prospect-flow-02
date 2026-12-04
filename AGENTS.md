# Agentes

- Deploy: Vercel, a partir do branch `main` do GitHub. O build usa Nitro com o preset `vercel` (`vite.config.ts`).
- Banco: Supabase, projeto `zhoscxlnbnkqvnfmpcsk` (compartilhado com o atlas-clone; as tabelas do atlas têm prefixo `atlas_`, as deste app não têm prefixo, todas no schema `public`).
- Toda mudança de schema vai em `supabase/migrations/`. Não crie tabela ou coluna direto no banco.
- O projeto não usa mais o Lovable.
