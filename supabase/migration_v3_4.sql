-- ============================================================================
-- MIGRAÇÃO RÁPIDA COPA LOKI v3.3 -> v3.4 (não apaga nenhum dado!)
-- Rode este arquivo no SQL Editor do Supabase.
-- ============================================================================

-- 1. Controle anti-bot para cadastros (guarda apenas hash SHA-256 do IP, nunca o IP puro)
CREATE TABLE IF NOT EXISTS public.register_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_hash text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_register_attempts_ip_time
  ON public.register_attempts (ip_hash, attempted_at DESC);

ALTER TABLE public.register_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.register_attempts FROM anon, authenticated;
GRANT ALL ON public.register_attempts TO service_role;

-- 2. Lista pública de inscritos aprovados (somente nickname — zero nome real/comprovante!)
CREATE OR REPLACE VIEW public.public_approved_players AS
SELECT
  tournament_id,
  user_id,
  nickname,
  entry_number,
  created_at
FROM public.tournament_registrations
WHERE status = 'approved'
ORDER BY created_at ASC;

GRANT SELECT ON public.public_approved_players TO anon, authenticated, service_role;
