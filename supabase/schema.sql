-- ============================================================================
-- COPA LOKI - TORNEIOS MARVEL SNAP (SCHEMA FINAL v2)
-- ============================================================================
-- Execute no SQL Editor do Supabase.
-- Recursos:
--  * Até 32 inscrições por torneio (suporta "Mano" e "Mano 2")
--  * 1 PIN fixo por inscrição para o campeonato INTEIRO (envie 1 vez no WhatsApp)
--  * Chaveamento estilo Challonge com avanço automático do vencedor
--  * Banimento secreto COMMIT-REVEAL (SHA-256 + nonce isolado em ban_secrets)
--  * Rotação MD3: GANHOU continua | PERDEU troca | BANIDO nunca é utilizado
--  * Limpeza silenciosa e verificada das imagens no Storage ao finalizar
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. ADMINISTRADORES
CREATE TABLE IF NOT EXISTS public.admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('superadmin', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (SELECT 1 FROM public.admins WHERE user_id = auth.uid());
$$;

-- 2. CAMPEONATOS (nome e edição totalmente livres!)
CREATE TABLE IF NOT EXISTS public.tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  edition text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('draft', 'in_progress', 'archived')),
  is_active boolean NOT NULL DEFAULT false,
  bracket_size integer NOT NULL DEFAULT 32,
  total_rounds integer NOT NULL DEFAULT 5,
  deadline_hours integer NOT NULL DEFAULT 48,
  champion_name text,
  runner_up_name text,
  finished_at timestamptz,
  created_by uuid REFERENCES public.admins(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. INSCRIÇÕES / JOGADORES (1 PIN FIXO POR INSCRIÇÃO PARA O TORNEIO TODO!)
CREATE TABLE IF NOT EXISTS public.tournament_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  display_name text NOT NULL,          -- ex: "Mano" ou "Mano 2"
  base_name text NOT NULL,             -- ex: "mano" (para anti-confronto e prioridade de BYE)
  is_second_entry boolean NOT NULL DEFAULT false,
  pin_hash text NOT NULL,              -- SHA-256(tournament_id:pin)
  pin_plain_for_admin text,            -- visível SOMENTE para o admin enviar no WhatsApp
  pin_version integer NOT NULL DEFAULT 1,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  revoked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. CONFRONTOS DO CHAVEAMENTO (estilo Challonge)
CREATE TABLE IF NOT EXISTS public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_number integer NOT NULL,
  round_idx integer NOT NULL,          -- 0 = 1ª fase, ..., total_rounds-1 = Final
  round_label text NOT NULL,
  bracket_pos integer NOT NULL,
  player_a_entry_id uuid REFERENCES public.tournament_entries(id) ON DELETE SET NULL,
  player_b_entry_id uuid REFERENCES public.tournament_entries(id) ON DELETE SET NULL,
  player_a_name text,                  -- pode ser 'BYE' ou NULL ("A definir")
  player_b_name text,
  room_code text UNIQUE,               -- gerado automaticamente quando ambos existem
  next_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  next_slot text CHECK (next_slot IN ('A', 'B')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending',
      'waiting_decks',
      'waiting_bans',
      'bans_revealed',
      'in_progress',
      'finished',
      'walkover',
      'bye'
    )),
  player_a_decks_confirmed_at timestamptz,
  player_b_decks_confirmed_at timestamptz,
  player_a_ban_committed_at timestamptz,
  player_b_ban_committed_at timestamptz,
  bans_revealed_at timestamptz,
  winner_slot text CHECK (winner_slot IN ('A', 'B')),
  score_a integer NOT NULL DEFAULT 0,
  score_b integer NOT NULL DEFAULT 0,
  is_wo boolean NOT NULL DEFAULT false,
  current_round_number integer NOT NULL DEFAULT 1,
  player_a_active_deck integer CHECK (player_a_active_deck IN (1, 2, 3)),
  player_b_active_deck integer CHECK (player_b_active_deck IN (1, 2, 3)),
  finalized_at timestamptz,
  images_cleaned_at timestamptz,
  images_cleanup_status text NOT NULL DEFAULT 'pending'
    CHECK (images_cleanup_status IN ('pending', 'cleaned', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. IMAGENS TEMPORÁRIAS DOS DECKS (3 por jogador)
CREATE TABLE IF NOT EXISTS public.deck_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_slot text NOT NULL CHECK (player_slot IN ('A', 'B')),
  deck_number integer NOT NULL CHECK (deck_number IN (1, 2, 3)),
  storage_path text,
  mime_type text,
  size_bytes integer,
  confirmed boolean NOT NULL DEFAULT false,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  cleaned_at timestamptz,
  UNIQUE (match_id, player_slot, deck_number)
);

-- 6. COMPROMISSOS CRIPTOGRÁFICOS DE BANIMENTO (IMUTÁVEIS)
CREATE TABLE IF NOT EXISTS public.ban_commits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_slot text NOT NULL CHECK (player_slot IN ('A', 'B')),
  commit_hash text NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, player_slot)
);

-- 7. SEGREDOS DO BANIMENTO (ZERO ACESSO PARA CLIENTE OU ADMIN!)
CREATE TABLE IF NOT EXISTS public.ban_secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_slot text NOT NULL CHECK (player_slot IN ('A', 'B')),
  banned_deck_number integer NOT NULL CHECK (banned_deck_number IN (1, 2, 3)),
  nonce text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, player_slot)
);

-- 8. REVELAÇÕES SIMULTÂNEAS
CREATE TABLE IF NOT EXISTS public.ban_reveals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_slot text NOT NULL CHECK (player_slot IN ('A', 'B')),
  banned_opponent_deck integer NOT NULL CHECK (banned_opponent_deck IN (1, 2, 3)),
  nonce text NOT NULL,
  commit_hash text NOT NULL,
  verified boolean NOT NULL DEFAULT true,
  revealed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, player_slot)
);

-- 9. RODADAS MD3 E ROTAÇÃO AUTOMÁTICA
CREATE TABLE IF NOT EXISTS public.game_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  round_number integer NOT NULL CHECK (round_number IN (1, 2, 3)),
  player_a_deck integer NOT NULL CHECK (player_a_deck IN (1, 2, 3)),
  player_b_deck integer NOT NULL CHECK (player_b_deck IN (1, 2, 3)),
  winner_slot text NOT NULL CHECK (winner_slot IN ('A', 'B')),
  recorded_by_slot text CHECK (recorded_by_slot IN ('A', 'B')),
  is_admin_correction boolean NOT NULL DEFAULT false,
  note text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, round_number)
);

-- 10. AUDITORIA & REGISTRO INTERNO DE LIMPEZA
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE,
  actor_type text NOT NULL,
  actor_label text,
  event_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Imutabilidade dos compromissos SHA-256
CREATE OR REPLACE FUNCTION public.prevent_ban_commit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Compromissos de banimento são imutáveis.';
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_ban_commits ON public.ban_commits;
CREATE TRIGGER trg_immutable_ban_commits
  BEFORE UPDATE OR DELETE ON public.ban_commits
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ban_commit_mutation();

-- ============================================================================
-- VIEW PÚBLICA SEGURA DO CHAVEAMENTO (NUNCA EXPÕE PINS OU SEGREDOS!)
-- ============================================================================
CREATE OR REPLACE VIEW public.public_bracket_matches AS
SELECT
  id, tournament_id, match_number, round_idx, round_label, bracket_pos,
  player_a_name, player_b_name, room_code, next_match_id, next_slot,
  status, winner_slot, score_a, score_b, is_wo
FROM public.matches;

GRANT SELECT ON public.public_bracket_matches TO anon, authenticated;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deck_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ban_commits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ban_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ban_reveals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Admins
CREATE POLICY "admins_self" ON public.admins FOR SELECT USING (user_id = auth.uid());

-- Torneios: leitura pública (para Chaveamento e Histórico), escrita apenas Admin
CREATE POLICY "tournaments_public_read" ON public.tournaments FOR SELECT USING (true);
CREATE POLICY "tournaments_admin_write" ON public.tournaments FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Inscrições (PINs): APENAS ADMIN!
CREATE POLICY "entries_admin_all" ON public.tournament_entries FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Confrontos: APENAS ADMIN (público usa a view public_bracket_matches sem dados sensíveis)
CREATE POLICY "matches_admin_all" ON public.matches FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Decks: APENAS ADMIN (jogadores acessam somente via Signed URL da Edge Function)
CREATE POLICY "decks_admin_all" ON public.deck_submissions FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Commits, Reveals, Rounds, Logs: leitura Admin
CREATE POLICY "commits_admin_read" ON public.ban_commits FOR SELECT USING (public.is_admin());
CREATE POLICY "reveals_admin_read" ON public.ban_reveals FOR SELECT USING (public.is_admin());
CREATE POLICY "rounds_admin_all" ON public.game_rounds FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "logs_admin_all" ON public.audit_logs FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ban_secrets: NENHUMA POLÍTICA (bloqueado para anon, authenticated e admin!)

-- ============================================================================
-- STORAGE PRIVADO (deck-images)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('deck-images', 'deck-images', false, 3145728, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 3145728;

DROP POLICY IF EXISTS "Admins manage deck-images" ON storage.objects;
CREATE POLICY "Admins manage deck-images" ON storage.objects
  FOR ALL USING (bucket_id = 'deck-images' AND public.is_admin())
  WITH CHECK (bucket_id = 'deck-images' AND public.is_admin());

CREATE INDEX IF NOT EXISTS idx_entries_tournament ON public.tournament_entries(tournament_id);
CREATE INDEX IF NOT EXISTS idx_matches_tournament ON public.matches(tournament_id, round_idx, bracket_pos);
CREATE INDEX IF NOT EXISTS idx_decks_match ON public.deck_submissions(match_id);
