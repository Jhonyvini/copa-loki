-- ============================================================================
-- MIGRAÇÃO RÁPIDA COPA LOKI v3.1 -> v3.2 (não apaga nenhum dado!)
-- Rode este arquivo no SQL Editor do Supabase.
-- ============================================================================

-- 1. Títulos históricos (legados) da Copa Loki no perfil do jogador
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS legacy_titles integer NOT NULL DEFAULT 0 CHECK (legacy_titles >= 0);

-- 2. Atualiza a view pública para expor apenas dados públicos (nunca full_name!)
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT user_id, nickname, avatar_path, role, legacy_titles, created_at
FROM public.profiles;

GRANT SELECT ON public.public_profiles TO anon, authenticated, service_role;
