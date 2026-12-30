-- ============================================================================
-- MIGRAÇÃO RÁPIDA COPA LOKI v3 -> v3.1 (não apaga nenhum dado!)
-- Rode este arquivo no SQL Editor do Supabase.
-- ============================================================================

-- 1. Novos campos na tabela tournaments
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS max_entries_per_player integer NOT NULL DEFAULT 1 CHECK (max_entries_per_player BETWEEN 1 AND 4);

-- 2. Permitir múltiplas inscrições do mesmo jogador (só usado no Mata-Mata)
ALTER TABLE public.tournament_registrations
  ADD COLUMN IF NOT EXISTS entry_number integer NOT NULL DEFAULT 1;

ALTER TABLE public.tournament_registrations
  DROP CONSTRAINT IF EXISTS tournament_registrations_tournament_id_user_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_regs_tournament_user_entry
  ON public.tournament_registrations (tournament_id, user_id, entry_number);

-- 3. Contagem pública de vagas (visível mesmo SEM login, sem expor dados pessoais!)
CREATE OR REPLACE VIEW public.public_registration_counts AS
SELECT
  tournament_id,
  COUNT(*) FILTER (WHERE status = 'approved')::integer AS approved_count,
  COUNT(*) FILTER (WHERE status = 'pending')::integer AS pending_count
FROM public.tournament_registrations
GROUP BY tournament_id;

GRANT SELECT ON public.public_registration_counts TO anon, authenticated, service_role;
