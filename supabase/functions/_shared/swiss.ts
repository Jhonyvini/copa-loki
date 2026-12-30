export interface SwissPlayer {
  user_id: string;
  nickname: string;
  had_bye: boolean;
}

export interface SwissMatchRow {
  player_a_user_id: string | null;
  player_b_user_id: string | null;
  winner_slot: 'A' | 'B' | 'DRAW' | null;
  is_bye: boolean;
  is_draw: boolean;
  cubes_a_won: number;
  cubes_b_won: number;
  status: string;
  stage: string;
}

export interface SwissStanding {
  user_id: string;
  nickname: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  buchholz: number;
  cubes_won: number;
  cubes_lost: number;
  cube_diff: number;
  had_bye: boolean;
  opponents: string[];
}

export function recommendedSwissRounds(playerCount: number): number {
  if (playerCount <= 8) return 3;
  if (playerCount <= 16) return 4;
  return 5;
}

export function computeSwissStandings(players: SwissPlayer[], matches: SwissMatchRow[]): SwissStanding[] {
  const map: Record<string, SwissStanding> = {};
  for (const p of players) {
    map[p.user_id] = {
      user_id: p.user_id,
      nickname: p.nickname,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      buchholz: 0,
      cubes_won: 0,
      cubes_lost: 0,
      cube_diff: 0,
      had_bye: Boolean(p.had_bye),
      opponents: [],
    };
  }

  const h2h: Record<string, number> = {};
  const addH2h = (a: string, b: string, val: number) => {
    h2h[`${a}|${b}`] = (h2h[`${a}|${b}`] || 0) + val;
  };

  for (const m of matches) {
    if (m.stage !== 'swiss') continue;
    const done = m.status === 'finished' || m.status === 'walkover' || m.status === 'bye';
    if (!done) continue;

    if (m.is_bye || m.status === 'bye') {
      const winnerId = m.winner_slot === 'B' ? m.player_b_user_id : m.player_a_user_id;
      if (winnerId && map[winnerId]) {
        map[winnerId].wins += 1;
        map[winnerId].points += 3;
        map[winnerId].had_bye = true;
      }
      continue;
    }

    const aId = m.player_a_user_id;
    const bId = m.player_b_user_id;
    if (!aId || !bId || !map[aId] || !map[bId]) continue;

    const A = map[aId];
    const B = map[bId];
    A.played += 1; B.played += 1;
    A.opponents.push(bId); B.opponents.push(aId);
    A.cubes_won += m.cubes_a_won || 0; A.cubes_lost += m.cubes_b_won || 0;
    B.cubes_won += m.cubes_b_won || 0; B.cubes_lost += m.cubes_a_won || 0;

    if (m.is_draw || m.winner_slot === 'DRAW') {
      A.draws += 1; B.draws += 1;
      A.points += 1; B.points += 1;
    } else if (m.winner_slot === 'A') {
      A.wins += 1; B.losses += 1;
      A.points += 3;
      addH2h(aId, bId, 1); addH2h(bId, aId, -1);
    } else if (m.winner_slot === 'B') {
      B.wins += 1; A.losses += 1;
      B.points += 3;
      addH2h(bId, aId, 1); addH2h(aId, bId, -1);
    }
  }

  // Calcula Buchholz Total (soma dos pontos dos adversários enfrentados, sem BYE)
  for (const s of Object.values(map)) {
    s.cube_diff = s.cubes_won - s.cubes_lost;
    s.buchholz = s.opponents.reduce((sum, oppId) => sum + (map[oppId]?.points || 0), 0);
  }

  // Ordem: Pontos > Buchholz > Saldo de cubos > Confronto direto
  return Object.values(map).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
    if (b.cube_diff !== a.cube_diff) return b.cube_diff - a.cube_diff;
    const direct = h2h[`${a.user_id}|${b.user_id}`] || 0;
    if (direct !== 0) return -direct;
    return a.nickname.localeCompare(b.nickname, 'pt-BR');
  });
}

/**
 * Emparelhamento Suíço com backtracking leve:
 * - Pontuações iguais ou mais próximas
 * - Nunca repete confronto (fallback apenas se matematicamente impossível)
 * - No máximo 1 BYE por torneio (prioriza menor pontuação sem BYE)
 */
export function generateSwissPairings(
  standings: SwissStanding[],
  previousMatches: SwissMatchRow[]
): { pairs: [SwissStanding, SwissStanding][]; byePlayer: SwissStanding | null } {
  const played = new Set<string>();
  for (const m of previousMatches) {
    if (m.stage !== 'swiss' || !m.player_a_user_id || !m.player_b_user_id) continue;
    played.add(`${m.player_a_user_id}|${m.player_b_user_id}`);
    played.add(`${m.player_b_user_id}|${m.player_a_user_id}`);
  }

  const list = [...standings];
  let byePlayer: SwissStanding | null = null;
  if (list.length % 2 === 1) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (!list[i].had_bye) {
        byePlayer = list.splice(i, 1)[0];
        break;
      }
    }
    if (!byePlayer) byePlayer = list.pop()!;
  }

  function backtrack(rem: SwissStanding[], strictNoRepeat: boolean): [SwissStanding, SwissStanding][] | null {
    if (rem.length === 0) return [];
    const first = rem[0];
    for (let i = 1; i < rem.length; i++) {
      const opp = rem[i];
      if (strictNoRepeat && played.has(`${first.user_id}|${opp.user_id}`)) continue;
      const rest = rem.filter((_, idx) => idx !== 0 && idx !== i);
      const sub = backtrack(rest, strictNoRepeat);
      if (sub) return [[first, opp], ...sub];
    }
    return null;
  }

  const pairs = backtrack(list, true) || backtrack(list, false) || [];
  return { pairs, byePlayer };
}
