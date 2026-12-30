-- ============================================================================
-- MIGRAÇÃO RÁPIDA COPA LOKI v3.4 -> v3.5 (não apaga nenhum dado!)
-- Rode este arquivo no SQL Editor do Supabase.
-- ============================================================================

-- 1. Premiação (1º, 2º e 3º lugar: valor em R$ + prêmio extra livre) e disputa de 3º lugar
ALTER TABLE public.tournaments
  ADD COLUMN IF NOT EXISTS prize_1_cash numeric(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS prize_1_extra text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS prize_2_cash numeric(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS prize_2_extra text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS prize_3_cash numeric(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS prize_3_extra text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS has_third_place boolean NOT NULL DEFAULT false;

-- 2. Encaminhamento automático dos perdedores das semifinais para a Disputa de 3º Lugar
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS loser_next_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS loser_next_slot text CHECK (loser_next_slot IN ('A', 'B'));
