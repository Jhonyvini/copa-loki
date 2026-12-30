export interface Profile {
  user_id: string;
  nickname: string;
  full_name?: string;
  avatar_path?: string | null;
  role: 'player' | 'admin';
  legacy_titles?: number;
  created_at?: string;
}

export interface Tournament {
  id: string;
  name: string;
  edition: string;
  description?: string;
  max_entries_per_player?: number;
  prize_1_cash?: number;
  prize_1_extra?: string;
  prize_2_cash?: number;
  prize_2_extra?: string;
  prize_3_cash?: number;
  prize_3_extra?: string;
  has_third_place?: boolean;
  starts_at: string | null;
  entry_fee: number;
  max_players: number;
  format: 'single_elim' | 'swiss';
  best_of: 1 | 3;
  deck_count: 1 | 2 | 3;
  ban_enabled: boolean;
  deck_rule: 'locked' | 'free';
  swiss_rounds: number;
  swiss_playoff_cut: 'none' | 'top4' | 'top8';
  current_swiss_round: number;
  phase: 'registration' | 'swiss' | 'playoffs' | 'finished';
  status: 'open' | 'in_progress' | 'archived' | 'cancelled';
  is_active: boolean;
  bracket_size: number | null;
  champion_user_id: string | null;
  champion_nickname: string | null;
  runner_up_nickname: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface TournamentRegistration {
  id: string;
  tournament_id: string;
  user_id: string;
  nickname: string;
  full_name?: string;
  status: 'pending' | 'approved' | 'rejected' | 'removed';
  receipt_storage_path: string | null;
  receipt_mime_type: string | null;
  receipt_size_bytes: number | null;
  receipt_signed_url?: string | null;
  entry_number?: number;
  had_bye: boolean;
  created_at: string;
  reviewed_at: string | null;
}

export interface MatchRow {
  id: string;
  tournament_id: string;
  match_number: number;
  stage: 'knockout' | 'swiss' | 'playoff';
  round_idx: number;
  round_label: string;
  bracket_pos: number;
  player_a_user_id: string | null;
  player_b_user_id: string | null;
  player_a_name: string;
  player_b_name: string;
  next_match_id: string | null;
  next_slot: 'A' | 'B' | null;
  status:
    | 'pending'
    | 'pending_opponent'
    | 'waiting_decks'
    | 'waiting_bans'
    | 'bans_revealed'
    | 'in_progress'
    | 'finished'
    | 'walkover'
    | 'bye';
  player_a_decks_confirmed_at?: string | null;
  player_b_decks_confirmed_at?: string | null;
  player_a_ban_committed_at?: string | null;
  player_b_ban_committed_at?: string | null;
  bans_revealed_at?: string | null;
  winner_slot: 'A' | 'B' | 'DRAW' | null;
  score_a: number;
  score_b: number;
  cubes_a_won: number;
  cubes_b_won: number;
  is_draw: boolean;
  is_bye: boolean;
  is_wo: boolean;
  current_round_number?: number;
  deadline_at: string | null;
  finalized_at: string | null;
}

export interface DeckRow {
  id: string;
  match_id: string;
  user_id: string;
  player_slot: 'A' | 'B';
  deck_number: number;
  has_image: boolean;
  signed_url: string | null;
  confirmed: boolean;
}

export interface GameRound {
  id: string;
  match_id: string;
  round_number: number;
  winner_slot: 'A' | 'B';
  cubes: number;
  proof_storage_path: string | null;
  proof_signed_url?: string | null;
  status: 'pending' | 'confirmed';
  recorded_by_slot: 'A' | 'B' | 'ADMIN' | null;
  confirmed_by_slot: 'A' | 'B' | 'ADMIN' | null;
}

export interface MatchMessage {
  id: string;
  match_id: string;
  sender_slot: 'A' | 'B' | 'ADMIN';
  sender_name: string;
  body: string;
  created_at: string;
}

export interface BanReveal {
  player_slot: 'A' | 'B';
  banned_opponent_deck: number;
  nonce: string;
  commit_hash: string;
  verified: boolean;
}

export interface SwissStanding {
  user_id: string;
  nickname: string;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  buchholz: number;
  cubesWon: number;
  cubesLost: number;
  cubeDiff: number;
  played: number;
}

export interface OverallRankingRow {
  user_id: string;
  nickname: string;
  avatar_path: string | null;
  titles: number;
  tournamentsPlayed: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number; // 0..100
  cubesWon: number;
  cubesLost: number;
  cubeDiff: number;
  cubeRate: number; // 0..100
  top8Count: number;
}
