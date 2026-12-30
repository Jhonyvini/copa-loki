-- ============================================================================
-- COPA LOKI - TORNEIOS MARVEL SNAP (v3 SCHEMA COMPLETO)
-- Execute este arquivo no SQL Editor do Supabase (projeto novo ou migração).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. PERFIS DE JOGADORES E ADMINS
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nickname text NOT NULL,
  nickname_normalized text NOT NULL UNIQUE,
  full_name text NOT NULL,
  avatar_path text,
  role text NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
  legacy_titles integer NOT NULL DEFAULT 0 CHECK (legacy_titles >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = auth.uid() AND role = 'admin');
$$;

-- View pública: NUNCA expõe full_name!
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT user_id, nickname, avatar_path, role, legacy_titles, created_at
FROM public.profiles;

-- 2. CONTROLE DE TENTATIVAS DE LOGIN (rate limit)
CREATE TABLE IF NOT EXISTS public.login_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname_normalized text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  succeeded boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_nick_time ON public.login_attempts(nickname_normalized, attempted_at DESC);

-- 3. TORNEIOS (apenas 1 torneio ativo por vez)
CREATE TABLE IF NOT EXISTS public.tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  edition text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  max_entries_per_player integer NOT NULL DEFAULT 1 CHECK (max_entries_per_player BETWEEN 1 AND 4),
  prize_1_cash numeric(10, 2) NOT NULL DEFAULT 0,
  prize_1_extra text NOT NULL DEFAULT '',
  prize_2_cash numeric(10, 2) NOT NULL DEFAULT 0,
  prize_2_extra text NOT NULL DEFAULT '',
  prize_3_cash numeric(10, 2) NOT NULL DEFAULT 0,
  prize_3_extra text NOT NULL DEFAULT '',
  has_third_place boolean NOT NULL DEFAULT false,
  starts_at timestamptz,
  entry_fee numeric(10, 2) NOT NULL DEFAULT 0,
  max_players integer NOT NULL DEFAULT 32 CHECK (max_players BETWEEN 2 AND 64),
  format text NOT NULL DEFAULT 'single_elim' CHECK (format IN ('single_elim', 'swiss')),
  best_of integer NOT NULL DEFAULT 3 CHECK (best_of IN (1, 3)),
  deck_count integer NOT NULL DEFAULT 3 CHECK (deck_count IN (1, 2, 3)),
  ban_enabled boolean NOT NULL DEFAULT true,
  deck_rule text NOT NULL DEFAULT 'free' CHECK (deck_rule IN ('locked', 'free')),
  swiss_rounds integer NOT NULL DEFAULT 3 CHECK (swiss_rounds BETWEEN 1 AND 10),
  swiss_playoff_cut text NOT NULL DEFAULT 'none' CHECK (swiss_playoff_cut IN ('none', 'top4', 'top8')),
  current_swiss_round integer NOT NULL DEFAULT 0,
  phase text NOT NULL DEFAULT 'registration' CHECK (phase IN ('registration', 'swiss', 'playoffs', 'finished')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'archived', 'cancelled')),
  is_active boolean NOT NULL DEFAULT true,
  bracket_size integer,
  champion_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  champion_nickname text,
  runner_up_nickname text,
  finished_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Permite múltiplos torneios ativos simultâneos (limite controlado pela Edge Function admin-action)
DROP INDEX IF EXISTS public.idx_one_active_tournament;

-- 4. INSCRIÇÕES E COMPROVANTES PIX
CREATE TABLE IF NOT EXISTS public.tournament_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nickname text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'removed')),
  receipt_storage_path text,
  receipt_mime_type text,
  receipt_size_bytes integer,
  entry_number integer NOT NULL DEFAULT 1,
  had_bye boolean NOT NULL DEFAULT false,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tournament_id, user_id, entry_number)
);
CREATE INDEX IF NOT EXISTS idx_regs_tournament ON public.tournament_registrations(tournament_id, status);

-- 5. DECKS TRAVADOS PARA O TORNEIO INTEIRO (quando deck_rule = 'locked')
CREATE TABLE IF NOT EXISTS public.player_locked_decks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  deck_number integer NOT NULL CHECK (deck_number IN (1, 2, 3)),
  storage_path text,
  mime_type text,
  unlocked_by_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tournament_id, user_id, deck_number)
);

-- 6. PARTIDAS (SEM PIN — acesso por conta autenticada!)
CREATE TABLE IF NOT EXISTS public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_number integer NOT NULL,
  stage text NOT NULL DEFAULT 'knockout' CHECK (stage IN ('knockout', 'swiss', 'playoff')),
  round_idx integer NOT NULL,
  round_label text NOT NULL,
  bracket_pos integer NOT NULL,
  player_a_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  player_b_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  player_a_name text NOT NULL DEFAULT 'A definir',
  player_b_name text NOT NULL DEFAULT 'A definir',
  next_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  next_slot text CHECK (next_slot IN ('A', 'B')),
  loser_next_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  loser_next_slot text CHECK (loser_next_slot IN ('A', 'B')),
  status text NOT NULL DEFAULT 'pending_opponent'
    CHECK (status IN (
      'pending',
      'pending_opponent',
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
  winner_slot text CHECK (winner_slot IN ('A', 'B', 'DRAW')),
  score_a integer NOT NULL DEFAULT 0,
  score_b integer NOT NULL DEFAULT 0,
  cubes_a_won integer NOT NULL DEFAULT 0,
  cubes_b_won integer NOT NULL DEFAULT 0,
  is_draw boolean NOT NULL DEFAULT false,
  is_bye boolean NOT NULL DEFAULT false,
  is_wo boolean NOT NULL DEFAULT false,
  current_round_number integer NOT NULL DEFAULT 1,
  deadline_at timestamptz,
  finalized_at timestamptz,
  images_cleanup_status text NOT NULL DEFAULT 'pending' CHECK (images_cleanup_status IN ('pending', 'cleaned', 'failed')),
  images_cleaned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_matches_tournament ON public.matches(tournament_id, stage, round_idx, bracket_pos);

CREATE OR REPLACE VIEW public.public_matches AS
SELECT
  id, tournament_id, match_number, stage, round_idx, round_label, bracket_pos,
  player_a_user_id, player_b_user_id, player_a_name, player_b_name,
  next_match_id, next_slot, status, winner_slot, score_a, score_b,
  cubes_a_won, cubes_b_won, is_draw, is_bye, is_wo, deadline_at, finalized_at
FROM public.matches;

-- 7. DECKS ENVIADOS NA PARTIDA
CREATE TABLE IF NOT EXISTS public.match_decks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  player_slot text NOT NULL CHECK (player_slot IN ('A', 'B')),
  deck_number integer NOT NULL CHECK (deck_number IN (1, 2, 3)),
  storage_path text,
  mime_type text,
  size_bytes integer,
  confirmed boolean NOT NULL DEFAULT false,
  cleaned_at timestamptz,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, player_slot, deck_number)
);
CREATE INDEX IF NOT EXISTS idx_match_decks_match ON public.match_decks(match_id);

-- 8. BANIMENTO SECRETO (Commit-Reveal SHA-256)
CREATE TABLE IF NOT EXISTS public.ban_commits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_slot text NOT NULL CHECK (player_slot IN ('A', 'B')),
  commit_hash text NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, player_slot)
);

-- Tabela blindada: ZERO políticas RLS — só Edge Function (Service Role) acessa!
CREATE TABLE IF NOT EXISTS public.ban_secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_slot text NOT NULL CHECK (player_slot IN ('A', 'B')),
  banned_deck_number integer NOT NULL CHECK (banned_deck_number IN (1, 2, 3)),
  nonce text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, player_slot)
);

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

-- Permite DELETE em cascata ao apagar torneio, bloqueando qualquer edição/exclusão direta
CREATE OR REPLACE FUNCTION public.prevent_ban_commit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Compromissos de banimento são imutáveis.';
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_ban_commits ON public.ban_commits;
CREATE TRIGGER trg_immutable_ban_commits
  BEFORE UPDATE OR DELETE ON public.ban_commits
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ban_commit_mutation();

-- 9. JOGOS INDIVIDUAIS (MD1 / MD3, cubos 1-10, confirmação dupla, print opcional)
CREATE TABLE IF NOT EXISTS public.game_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  round_number integer NOT NULL CHECK (round_number IN (1, 2, 3)),
  winner_slot text NOT NULL CHECK (winner_slot IN ('A', 'B')),
  cubes integer NOT NULL DEFAULT 1 CHECK (cubes BETWEEN 1 AND 10),
  proof_storage_path text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed')),
  recorded_by_slot text CHECK (recorded_by_slot IN ('A', 'B', 'ADMIN')),
  confirmed_by_slot text CHECK (confirmed_by_slot IN ('A', 'B', 'ADMIN')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  UNIQUE (match_id, round_number)
);

-- 10. CHAT PRIVADO POR SALA (2 jogadores + Admin)
CREATE TABLE IF NOT EXISTS public.match_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  sender_slot text NOT NULL CHECK (sender_slot IN ('A', 'B', 'ADMIN')),
  sender_name text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_match_messages_match ON public.match_messages(match_id, created_at);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_locked_decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ban_commits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ban_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ban_reveals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_messages ENABLE ROW LEVEL SECURITY;

-- Profiles: nome real visível só para o próprio usuário ou Admin!
DROP POLICY IF EXISTS "profiles_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_self_or_admin" ON public.profiles
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
CREATE POLICY "profiles_admin_all" ON public.profiles
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Torneios: leitura pública, escrita Admin
DROP POLICY IF EXISTS "tournaments_public_read" ON public.tournaments;
CREATE POLICY "tournaments_public_read" ON public.tournaments FOR SELECT USING (true);
DROP POLICY IF EXISTS "tournaments_admin_all" ON public.tournaments;
CREATE POLICY "tournaments_admin_all" ON public.tournaments
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Inscrições: próprio jogador ou Admin
DROP POLICY IF EXISTS "regs_self_read" ON public.tournament_registrations;
CREATE POLICY "regs_self_read" ON public.tournament_registrations
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "regs_admin_all" ON public.tournament_registrations;
CREATE POLICY "regs_admin_all" ON public.tournament_registrations
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Locked decks: próprio ou Admin
DROP POLICY IF EXISTS "locked_decks_self_or_admin" ON public.player_locked_decks;
CREATE POLICY "locked_decks_self_or_admin" ON public.player_locked_decks
  FOR ALL USING (user_id = auth.uid() OR public.is_admin()) WITH CHECK (public.is_admin());

-- Matches / Decks / Rounds / Messages / Reveals / Commits: Admin direto; jogadores via Edge Function
DROP POLICY IF EXISTS "matches_admin_all" ON public.matches;
CREATE POLICY "matches_admin_all" ON public.matches FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "match_decks_admin_all" ON public.match_decks;
CREATE POLICY "match_decks_admin_all" ON public.match_decks FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "commits_admin_read" ON public.ban_commits;
CREATE POLICY "commits_admin_read" ON public.ban_commits FOR SELECT USING (public.is_admin());
DROP POLICY IF EXISTS "reveals_admin_read" ON public.ban_reveals;
CREATE POLICY "reveals_admin_read" ON public.ban_reveals FOR SELECT USING (public.is_admin());
DROP POLICY IF EXISTS "rounds_admin_all" ON public.game_rounds;
CREATE POLICY "rounds_admin_all" ON public.game_rounds FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "messages_admin_all" ON public.match_messages;
CREATE POLICY "messages_admin_all" ON public.match_messages FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ============================================================================
-- GRANTS EXPLÍCITOS
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

CREATE OR REPLACE VIEW public.public_registration_counts AS
SELECT
  tournament_id,
  COUNT(*) FILTER (WHERE status = 'approved')::integer AS approved_count,
  COUNT(*) FILTER (WHERE status = 'pending')::integer AS pending_count
FROM public.tournament_registrations
GROUP BY tournament_id;

GRANT SELECT ON public.public_profiles, public.tournaments, public.public_matches, public.public_registration_counts TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.profiles, public.tournaments, public.tournament_registrations,
  public.player_locked_decks, public.matches, public.match_decks,
  public.ban_commits, public.ban_reveals, public.game_rounds, public.match_messages
TO authenticated;

REVOKE ALL ON public.ban_secrets FROM anon, authenticated;
REVOKE ALL ON public.login_attempts FROM anon, authenticated;

-- ============================================================================
-- STORAGE BUCKETS
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('deck-images', 'deck-images', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('payment-receipts', 'payment-receipts', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('avatars', 'avatars', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Avatars public read" ON storage.objects;
CREATE POLICY "Avatars public read" ON storage.objects FOR SELECT USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Admins manage private buckets" ON storage.objects;
CREATE POLICY "Admins manage private buckets" ON storage.objects
  FOR ALL USING (bucket_id IN ('deck-images', 'payment-receipts') AND public.is_admin())
  WITH CHECK (bucket_id IN ('deck-images', 'payment-receipts') AND public.is_admin());
