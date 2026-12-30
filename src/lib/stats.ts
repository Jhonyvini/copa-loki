import { MatchRow, OverallRankingRow, Profile, SwissStanding, Tournament } from './types';

export function recommendedSwissRounds(playerCount: number): number {
  if (playerCount <= 8) return 3;
  if (playerCount <= 16) return 4;
  return 5;
}

export function computeSwissStandingsClient(
  matches: MatchRow[],
  knownPlayers?: { user_id: string; nickname: string }[]
): SwissStanding[] {
  const swissMatches = matches.filter((m) => m.stage === 'swiss');
  const map: Record<string, SwissStanding> = {};
  const opps: Record<string, string[]> = {};
  const h2h: Record<string, Record<string, number>> = {};

  const ensure = (id: string, nick: string) => {
    if (!map[id]) {
      map[id] = {
        user_id: id,
        nickname: nick,
        points: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        byes: 0,
        buchholz: 0,
        cubesWon: 0,
        cubesLost: 0,
        cubeDiff: 0,
        played: 0,
      };
      opps[id] = [];
      h2h[id] = {};
    }
  };

  for (const p of knownPlayers || []) ensure(p.user_id, p.nickname);

  for (const m of swissMatches) {
    if (m.player_a_user_id) ensure(m.player_a_user_id, m.player_a_name);
    if (m.player_b_user_id) ensure(m.player_b_user_id, m.player_b_name);
    if (!['finished', 'walkover', 'bye'].includes(m.status)) continue;

    if (m.is_bye && m.player_a_user_id) {
      const a = map[m.player_a_user_id];
      a.points += 3;
      a.wins += 1;
      a.byes += 1;
      continue;
    }

    if (!m.player_a_user_id || !m.player_b_user_id) continue;
    const a = map[m.player_a_user_id];
    const b = map[m.player_b_user_id];
    a.played += 1;
    b.played += 1;
    opps[a.user_id].push(b.user_id);
    opps[b.user_id].push(a.user_id);

    const cA = Number(m.cubes_a_won || 0);
    const cB = Number(m.cubes_b_won || 0);
    a.cubesWon += cA; a.cubesLost += cB;
    b.cubesWon += cB; b.cubesLost += cA;

    if (m.is_draw || m.winner_slot === 'DRAW') {
      a.points += 1; b.points += 1;
      a.draws += 1; b.draws += 1;
    } else if (m.winner_slot === 'A') {
      a.points += 3; a.wins += 1; b.losses += 1;
      h2h[a.user_id][b.user_id] = (h2h[a.user_id][b.user_id] || 0) + 1;
    } else if (m.winner_slot === 'B') {
      b.points += 3; b.wins += 1; a.losses += 1;
      h2h[b.user_id][a.user_id] = (h2h[b.user_id][a.user_id] || 0) + 1;
    }
  }

  const list = Object.values(map);
  for (const s of list) {
    s.buchholz = (opps[s.user_id] || []).reduce((acc, oid) => acc + (map[oid]?.points || 0), 0);
    s.cubeDiff = s.cubesWon - s.cubesLost;
  }

  list.sort((x, y) => {
    if (y.points !== x.points) return y.points - x.points;
    if (y.buchholz !== x.buchholz) return y.buchholz - x.buchholz;
    if (y.cubeDiff !== x.cubeDiff) return y.cubeDiff - x.cubeDiff;
    const xBeatY = h2h[x.user_id]?.[y.user_id] || 0;
    const yBeatX = h2h[y.user_id]?.[x.user_id] || 0;
    if (xBeatY !== yBeatX) return yBeatX - xBeatY;
    return x.nickname.localeCompare(y.nickname);
  });

  return list;
}

export function computeOverallRanking(
  tournaments: Tournament[],
  allMatches: MatchRow[],
  publicProfiles: Profile[]
): OverallRankingRow[] {
  const validTournaments = tournaments.filter((t) => t.status !== 'cancelled');
  const validIds = new Set(validTournaments.map((t) => t.id));
  const profileMap: Record<string, Profile> = {};
  for (const p of publicProfiles) profileMap[p.user_id] = p;

  const stats: Record<string, OverallRankingRow & { playedTournaments: Set<string>; top8Tournaments: Set<string> }> = {};

  const ensure = (id: string, nick: string) => {
    if (!stats[id]) {
      stats[id] = {
        user_id: id,
        nickname: profileMap[id]?.nickname || nick,
        avatar_path: profileMap[id]?.avatar_path || null,
        titles: 0,
        tournamentsPlayed: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        winRate: 0,
        cubesWon: 0,
        cubesLost: 0,
        cubeDiff: 0,
        cubeRate: 0,
        top8Count: 0,
        playedTournaments: new Set(),
        top8Tournaments: new Set(),
      };
    }
    return stats[id];
  };

  // Inclui títulos históricos (legados) da Copa Loki mesmo sem partidas registradas no sistema
  for (const p of publicProfiles) {
    const legacy = Math.max(0, Number(p.legacy_titles || 0));
    if (legacy > 0) {
      const row = ensure(p.user_id, p.nickname);
      row.titles += legacy;
    }
  }

  for (const t of validTournaments) {
    if (t.status === 'archived' && t.champion_user_id) {
      const champ = ensure(t.champion_user_id, t.champion_nickname || 'Campeão');
      champ.titles += 1;
      champ.playedTournaments.add(t.id);
      champ.top8Tournaments.add(t.id);
    }

    const tMatches = allMatches.filter((m) => m.tournament_id === t.id);

    // Top 8 em mata-mata/playoff
    const koMatches = tMatches.filter((m) => m.stage !== 'swiss');
    if (koMatches.length > 0) {
      const maxRound = Math.max(...koMatches.map((m) => m.round_idx));
      for (const m of koMatches) {
        const playersInRound = Math.pow(2, maxRound - m.round_idx + 1);
        if (playersInRound <= 8) {
          if (m.player_a_user_id && !m.is_bye) ensure(m.player_a_user_id, m.player_a_name).top8Tournaments.add(t.id);
          if (m.player_b_user_id && !m.is_bye) ensure(m.player_b_user_id, m.player_b_name).top8Tournaments.add(t.id);
        }
      }
    } else if (t.format === 'swiss' && t.status === 'archived') {
      const st = computeSwissStandingsClient(tMatches);
      for (const s of st.slice(0, 8)) {
        ensure(s.user_id, s.nickname).top8Tournaments.add(t.id);
      }
    }
  }

  for (const m of allMatches) {
    if (!validIds.has(m.tournament_id)) continue;
    if (m.is_bye) continue;
    if (!['finished', 'walkover'].includes(m.status)) continue;
    if (!m.player_a_user_id || !m.player_b_user_id) continue;

    const a = ensure(m.player_a_user_id, m.player_a_name);
    const b = ensure(m.player_b_user_id, m.player_b_name);
    a.playedTournaments.add(m.tournament_id);
    b.playedTournaments.add(m.tournament_id);

    const cA = Number(m.cubes_a_won || 0);
    const cB = Number(m.cubes_b_won || 0);
    a.cubesWon += cA; a.cubesLost += cB;
    b.cubesWon += cB; b.cubesLost += cA;

    if (m.is_draw || m.winner_slot === 'DRAW') {
      a.draws += 1;
      b.draws += 1;
    } else if (m.winner_slot === 'A') {
      a.wins += 1;
      b.losses += 1;
    } else if (m.winner_slot === 'B') {
      b.wins += 1;
      a.losses += 1;
    }
  }

  const out: OverallRankingRow[] = Object.values(stats).map((s) => {
    const totalMatches = s.wins + s.losses + s.draws;
    const totalCubes = s.cubesWon + s.cubesLost;
    return {
      user_id: s.user_id,
      nickname: s.nickname,
      avatar_path: s.avatar_path,
      titles: s.titles,
      tournamentsPlayed: s.playedTournaments.size,
      wins: s.wins,
      losses: s.losses,
      draws: s.draws,
      winRate: totalMatches > 0 ? (s.wins / totalMatches) * 100 : 0,
      cubesWon: s.cubesWon,
      cubesLost: s.cubesLost,
      cubeDiff: s.cubesWon - s.cubesLost,
      cubeRate: totalCubes > 0 ? (s.cubesWon / totalCubes) * 100 : 0,
      top8Count: s.top8Tournaments.size,
    };
  });

  // Ordenar por títulos e depois por aproveitamento
  out.sort((a, b) => {
    if (b.titles !== a.titles) return b.titles - a.titles;
    if (Math.abs(b.winRate - a.winRate) > 0.001) return b.winRate - a.winRate;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return b.cubeDiff - a.cubeDiff;
  });

  return out;
}
