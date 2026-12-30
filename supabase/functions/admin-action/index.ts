import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse, shuffle } from '../_shared/crypto.ts';
import { computeSwissStandings, generateSwissPairings, recommendedSwissRounds } from '../_shared/swiss.ts';

function defaultDeadline(): string {
  return new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
}

function knockoutLabel(idx: number, total: number): string {
  const rem = total - idx;
  if (rem === 1) return 'Final';
  if (rem === 2) return 'Semifinal';
  if (rem === 3) return 'Quartas de Final';
  if (rem === 4) return 'Oitavas de Final';
  if (rem === 5) return '1ª Fase (32)';
  return `Rodada ${idx + 1}`;
}

async function cleanupTournamentImages(supabase: any, tournamentId: string) {
  const { data: ms } = await supabase.from('matches').select('id').eq('tournament_id', tournamentId);
  const matchIds = (ms || []).map((m: any) => m.id);
  if (matchIds.length) {
    const [{ data: decks }, { data: rounds }] = await Promise.all([
      supabase.from('match_decks').select('storage_path').in('match_id', matchIds),
      supabase.from('game_rounds').select('proof_storage_path').in('match_id', matchIds),
    ]);
    const paths = [
      ...(decks || []).map((d: any) => d.storage_path).filter(Boolean),
      ...(rounds || []).map((r: any) => r.proof_storage_path).filter(Boolean),
    ];
    if (paths.length) await supabase.storage.from('deck-images').remove(paths);
    const now = new Date().toISOString();
    await supabase.from('match_decks').update({ storage_path: null, cleaned_at: now }).in('match_id', matchIds);
    await supabase.from('game_rounds').update({ proof_storage_path: null }).in('match_id', matchIds);
    await supabase.from('matches').update({ images_cleanup_status: 'cleaned', images_cleaned_at: now }).in('id', matchIds);
  }
}

async function createKnockoutBracket(
  supabase: any,
  tournamentId: string,
  seededPlayers: { user_id: string; nickname: string }[],
  stage: 'knockout' | 'playoff',
  startMatchNum = 1,
  hasThirdPlace = false
) {
  let size = 2;
  while (size < seededPlayers.length) size *= 2;
  const totalRounds = Math.log2(size);
  const slots: ({ user_id: string; nickname: string } | null)[] = [];
  for (let i = 0; i < size; i++) slots.push(seededPlayers[i] || null);

  // Para Top 4 e Top 8: #1 vs #último, #2 vs #penúltimo...
  if (stage === 'playoff' && seededPlayers.length === 4) {
    slots[0] = seededPlayers[0]; slots[1] = seededPlayers[3];
    slots[2] = seededPlayers[1]; slots[3] = seededPlayers[2];
  } else if (stage === 'playoff' && seededPlayers.length === 8) {
    slots[0] = seededPlayers[0]; slots[1] = seededPlayers[7];
    slots[2] = seededPlayers[3]; slots[3] = seededPlayers[4];
    slots[4] = seededPlayers[1]; slots[5] = seededPlayers[6];
    slots[6] = seededPlayers[2]; slots[7] = seededPlayers[5];
  }

  const roundsCreated: any[][] = [];
  let matchNum = startMatchNum;

  for (let r = totalRounds - 1; r >= 0; r--) {
    const count = size / Math.pow(2, r + 1);
    const rowInserts = [];
    for (let p = 0; p < count; p++) {
      const isR0 = r === 0;
      const pA = isR0 ? slots[p * 2] : null;
      const pB = isR0 ? slots[p * 2 + 1] : null;
      const hasBoth = Boolean(pA && pB);
      rowInserts.push({
        tournament_id: tournamentId,
        match_number: matchNum++,
        stage,
        round_idx: r,
        round_label: stage === 'playoff' ? `Playoff • ${knockoutLabel(r, totalRounds)}` : knockoutLabel(r, totalRounds),
        bracket_pos: p,
        player_a_user_id: pA?.user_id || null,
        player_b_user_id: pB?.user_id || null,
        player_a_name: isR0 ? (pA?.nickname || 'BYE') : 'A definir',
        player_b_name: isR0 ? (pB?.nickname || 'BYE') : 'A definir',
        deadline_at: hasBoth ? defaultDeadline() : null,
        status: hasBoth ? 'waiting_decks' : 'pending_opponent',
      });
    }
    const { data: inserted, error } = await supabase.from('matches').insert(rowInserts).select('*').order('bracket_pos');
    if (error || !inserted) throw new Error(error?.message || 'Erro ao criar partidas.');
    roundsCreated[r] = inserted;
  }

  for (let r = 0; r < totalRounds - 1; r++) {
    for (let p = 0; p < roundsCreated[r].length; p++) {
      const cur = roundsCreated[r][p];
      const nxt = roundsCreated[r + 1][Math.floor(p / 2)];
      await supabase.from('matches').update({ next_match_id: nxt.id, next_slot: p % 2 === 0 ? 'A' : 'B' }).eq('id', cur.id);
    }
  }

  // Disputa de 3º Lugar: perdedores das semifinais se enfrentam!
  if (hasThirdPlace && totalRounds >= 2 && roundsCreated[totalRounds - 2]?.length === 2) {
    const { data: thirdMatch } = await supabase.from('matches').insert({
      tournament_id: tournamentId,
      match_number: matchNum++,
      stage,
      round_idx: totalRounds - 1,
      round_label: stage === 'playoff' ? 'Playoff • Disputa de 3º Lugar' : 'Disputa de 3º Lugar',
      bracket_pos: 1,
      player_a_name: 'Perdedor Semi 1',
      player_b_name: 'Perdedor Semi 2',
      status: 'pending_opponent',
    }).select('*').single();
    if (thirdMatch) {
      const semis = roundsCreated[totalRounds - 2];
      await supabase.from('matches').update({ loser_next_match_id: thirdMatch.id, loser_next_slot: 'A' }).eq('id', semis[0].id);
      await supabase.from('matches').update({ loser_next_match_id: thirdMatch.id, loser_next_slot: 'B' }).eq('id', semis[1].id);
    }
  }

  // Avança BYEs da 1ª rodada
  const { data: r0 } = await supabase.from('matches').select('*').eq('tournament_id', tournamentId).eq('stage', stage).eq('round_idx', 0);
  for (const m of r0 || []) {
    if (m.player_a_name === 'BYE' && m.player_b_user_id && m.next_match_id) {
      await supabase.from('matches').update({ status: 'bye', is_bye: true, winner_slot: 'B', score_a: 0, score_b: 2 }).eq('id', m.id);
      await supabase.from('matches').update(
        m.next_slot === 'A'
          ? { player_a_user_id: m.player_b_user_id, player_a_name: m.player_b_name }
          : { player_b_user_id: m.player_b_user_id, player_b_name: m.player_b_name }
      ).eq('id', m.next_match_id);
    } else if (m.player_b_name === 'BYE' && m.player_a_user_id && m.next_match_id) {
      await supabase.from('matches').update({ status: 'bye', is_bye: true, winner_slot: 'A', score_a: 2, score_b: 0 }).eq('id', m.id);
      await supabase.from('matches').update(
        m.next_slot === 'A'
          ? { player_a_user_id: m.player_a_user_id, player_a_name: m.player_a_name }
          : { player_b_user_id: m.player_a_user_id, player_b_name: m.player_a_name }
      ).eq('id', m.next_match_id);
    }
  }

  // Libera partidas da 2ª rodada que receberam dois BYEs
  const { data: r1 } = await supabase.from('matches').select('*').eq('tournament_id', tournamentId).eq('stage', stage).eq('round_idx', 1);
  for (const m of r1 || []) {
    if (m.player_a_user_id && m.player_b_user_id && m.status === 'pending_opponent') {
      await supabase.from('matches').update({ status: 'waiting_decks', deadline_at: defaultDeadline() }).eq('id', m.id);
    }
  }

  return size;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const authHeader = req.headers.get('Authorization') || '';
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return jsonResponse({ error: 'Faça login como administrador.' }, 401);

    const supabase = createClient(supabaseUrl, serviceKey);
    const { data: adminProfile } = await supabase.from('profiles').select('user_id, nickname, role').eq('user_id', user.id).maybeSingle();
    if (!adminProfile || adminProfile.role !== 'admin') {
      return jsonResponse({ error: 'Permissão administrativa negada.' }, 403);
    }

    const body = await req.json();
    const { action } = body;

    // 1. CRIAR TORNEIO (sem digitar nomes — jogadores se inscrevem!)
    if (action === 'create_tournament') {
      const name = String(body.name || 'Copa Loki').trim();
      const edition = String(body.edition || '').trim();
      const description = String(body.description || '').trim();
      const startsAt = body.startsAt ? new Date(body.startsAt).toISOString() : null;
      const entryFee = Math.max(0, Number(body.entryFee || 0));
      const maxPlayers = Math.min(64, Math.max(2, Number(body.maxPlayers || 32)));
      const format = body.format === 'swiss' ? 'swiss' : 'single_elim';
      const maxEntriesPerPlayer = format === 'single_elim' ? Math.min(4, Math.max(1, Number(body.maxEntriesPerPlayer || 1))) : 1;
      const prize1Cash = Math.max(0, Number(body.prize1Cash || 0));
      const prize1Extra = String(body.prize1Extra || '').trim();
      const prize2Cash = Math.max(0, Number(body.prize2Cash || 0));
      const prize2Extra = String(body.prize2Extra || '').trim();
      const prize3Cash = Math.max(0, Number(body.prize3Cash || 0));
      const prize3Extra = String(body.prize3Extra || '').trim();
      const hasThirdPlace = Boolean(body.hasThirdPlace);
      const bestOf = Number(body.bestOf) === 1 ? 1 : 3;
      const deckCount = [1, 2, 3].includes(Number(body.deckCount)) ? Number(body.deckCount) : 3;
      const banEnabled = deckCount >= 2 ? Boolean(body.banEnabled) : false;
      const deckRule = body.deckRule === 'locked' ? 'locked' : 'free';
      const swissRounds = Number(body.swissRounds) || recommendedSwissRounds(maxPlayers);
      const swissPlayoffCut = ['none', 'top4', 'top8'].includes(body.swissPlayoffCut) ? body.swissPlayoffCut : 'none';

      // Até 3 torneios ativos simultâneos
      const { count: activeCount } = await supabase.from('tournaments').select('id', { count: 'exact', head: true }).eq('is_active', true);
      if ((activeCount || 0) >= 3) {
        return jsonResponse({ error: 'Limite de 3 torneios ativos simultâneos atingido. Encerre ou cancele um antes de criar outro.' }, 409);
      }

      const { data: t, error } = await supabase.from('tournaments').insert({
        name,
        edition,
        description,
        max_entries_per_player: maxEntriesPerPlayer,
        prize_1_cash: prize1Cash,
        prize_1_extra: prize1Extra,
        prize_2_cash: prize2Cash,
        prize_2_extra: prize2Extra,
        prize_3_cash: prize3Cash,
        prize_3_extra: prize3Extra,
        has_third_place: hasThirdPlace,
        starts_at: startsAt,
        entry_fee: entryFee,
        max_players: maxPlayers,
        format,
        best_of: bestOf,
        deck_count: deckCount,
        ban_enabled: banEnabled,
        deck_rule: deckRule,
        swiss_rounds: swissRounds,
        swiss_playoff_cut: swissPlayoffCut,
        phase: 'registration',
        status: 'open',
        is_active: true,
        created_by: user.id,
      }).select('*').single();

      if (error || !t) return jsonResponse({ error: error?.message || 'Erro ao criar torneio.' }, 500);
      return jsonResponse({ ok: true, tournament: t });
    }

    // 2. LISTAR JOGADORES (com nome real — apenas Admin!)
    if (action === 'list_players_admin') {
      const { data: players } = await supabase
        .from('profiles')
        .select('user_id, nickname, full_name, role, avatar_path, legacy_titles, created_at')
        .order('nickname');
      return jsonResponse({ ok: true, players: players || [] });
    }

    // 2b. EDITAR JOGADOR (nickname, nome real e títulos históricos)
    if (action === 'update_player_admin') {
      const userId = String(body.userId || '');
      const nickname = String(body.nickname || '').trim();
      const fullName = String(body.fullName || '').trim();
      const legacyTitles = Math.max(0, Math.floor(Number(body.legacyTitles || 0)));

      if (!userId) return jsonResponse({ error: 'Jogador inválido.' }, 400);
      if (nickname.length < 2 || nickname.length > 24) {
        return jsonResponse({ error: 'Nickname deve ter entre 2 e 24 caracteres.' }, 400);
      }
      if (fullName.length < 2 || fullName.length > 80) {
        return jsonResponse({ error: 'Informe o nome completo.' }, 400);
      }

      const nickNorm = nickname.toLowerCase().replace(/\s+/g, ' ');
      const { data: conflict } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('nickname_normalized', nickNorm)
        .neq('user_id', userId)
        .maybeSingle();
      if (conflict) {
        return jsonResponse({ error: 'Já existe outro jogador com este nickname.' }, 409);
      }

      const { error: uErr } = await supabase.from('profiles').update({
        nickname,
        nickname_normalized: nickNorm,
        full_name: fullName,
        legacy_titles: legacyTitles,
        updated_at: new Date().toISOString(),
      }).eq('user_id', userId);
      if (uErr) return jsonResponse({ error: uErr.message }, 500);

      // Atualiza nickname exibido em inscrições de torneios (mantendo sufixo "(2)" se houver)
      const { data: regs } = await supabase
        .from('tournament_registrations')
        .select('id, entry_number')
        .eq('user_id', userId);
      for (const r of regs || []) {
        const displayNick = Number(r.entry_number || 1) > 1 ? `${nickname} (${r.entry_number})` : nickname;
        await supabase.from('tournament_registrations').update({ nickname: displayNick }).eq('id', r.id);
      }
      await supabase.from('tournaments').update({ champion_nickname: nickname }).eq('champion_user_id', userId);
      return jsonResponse({ ok: true });
    }

    // 2c. EXCLUIR CONTA DE UM JOGADOR
    if (action === 'delete_player_admin') {
      const userId = String(body.userId || '');
      if (!userId) return jsonResponse({ error: 'Jogador inválido.' }, 400);
      if (userId === user.id) {
        return jsonResponse({ error: 'Você não pode excluir a própria conta de ADM.' }, 400);
      }
      const { error: dErr } = await supabase.auth.admin.deleteUser(userId);
      if (dErr) return jsonResponse({ error: dErr.message }, 500);
      return jsonResponse({ ok: true });
    }

    // 3. REDEFINIR SENHA DE UM JOGADOR
    if (action === 'reset_player_password') {
      const { userId, newPassword } = body;
      if (!userId || String(newPassword || '').length < 6) {
        return jsonResponse({ error: 'A nova senha precisa ter pelo menos 6 caracteres.' }, 400);
      }
      const { error } = await supabase.auth.admin.updateUserById(userId, { password: String(newPassword) });
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ ok: true });
    }

    // 4. LISTAR INSCRIÇÕES + GERAR LINK ASSINADO DO COMPROVANTE
    if (action === 'list_registrations_admin') {
      const { tournamentId } = body;
      const { data: regs } = await supabase
        .from('tournament_registrations')
        .select('*')
        .eq('tournament_id', tournamentId)
        .order('created_at', { ascending: true });

      const userIds = (regs || []).map((r: any) => r.user_id);
      const { data: profs } = userIds.length
        ? await supabase.from('profiles').select('user_id, full_name, nickname').in('user_id', userIds)
        : { data: [] };
      const profMap: Record<string, any> = {};
      for (const p of profs || []) profMap[p.user_id] = p;

      const enriched = [];
      for (const r of regs || []) {
        let receipt_signed_url: string | null = null;
        if (r.receipt_storage_path) {
          const { data: s } = await supabase.storage.from('payment-receipts').createSignedUrl(r.receipt_storage_path, 900);
          receipt_signed_url = s?.signedUrl || null;
        }
        enriched.push({ ...r, full_name: profMap[r.user_id]?.full_name || '', receipt_signed_url });
      }
      return jsonResponse({ ok: true, registrations: enriched });
    }

    if (action === 'review_registration') {
      const { registrationId, decision } = body; // 'approved' | 'rejected' | 'removed'
      if (!['approved', 'rejected', 'removed'].includes(decision)) return jsonResponse({ error: 'Decisão inválida.' }, 400);
      const { error } = await supabase.from('tournament_registrations').update({
        status: decision,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      }).eq('id', registrationId);
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ ok: true });
    }

    // 5. INICIAR TORNEIO (Mata-Mata ou Rodada 1 Suíça)
    if (action === 'start_tournament') {
      const { tournamentId, swissRoundsOverride } = body;
      const { data: t } = await supabase.from('tournaments').select('*').eq('id', tournamentId).single();
      if (!t) return jsonResponse({ error: 'Torneio não encontrado.' }, 404);
      const { data: regs } = await supabase.from('tournament_registrations').select('*').eq('tournament_id', tournamentId).eq('status', 'approved');
      const approved = regs || [];
      if (approved.length < 2) return jsonResponse({ error: 'Aprove pelo menos 2 jogadores antes de iniciar.' }, 400);

      if (t.format === 'swiss') {
        const roundsToPlay = Number(swissRoundsOverride) || recommendedSwissRounds(approved.length);
        const players = shuffle(approved.map((r: any) => ({ user_id: r.user_id, nickname: r.nickname, had_bye: false })));
        let byePlayer: any = null;
        if (players.length % 2 === 1) byePlayer = players.pop()!;

        let matchNum = 1;
        const inserts: any[] = [];
        for (let i = 0; i < players.length; i += 2) {
          const a = players[i], b = players[i + 1];
          inserts.push({
            tournament_id: tournamentId,
            match_number: matchNum++,
            stage: 'swiss',
            round_idx: 0,
            round_label: 'Rodada 1 (Suíço)',
            bracket_pos: i / 2,
            player_a_user_id: a.user_id,
            player_b_user_id: b.user_id,
            player_a_name: a.nickname,
            player_b_name: b.nickname,
            deadline_at: defaultDeadline(),
            status: 'waiting_decks',
          });
        }
        if (byePlayer) {
          inserts.push({
            tournament_id: tournamentId,
            match_number: matchNum++,
            stage: 'swiss',
            round_idx: 0,
            round_label: 'Rodada 1 (Suíço)',
            bracket_pos: Math.floor(players.length / 2),
            player_a_user_id: byePlayer.user_id,
            player_b_user_id: null,
            player_a_name: byePlayer.nickname,
            player_b_name: 'BYE',
            status: 'bye',
            is_bye: true,
            winner_slot: 'A',
            score_a: 1,
            score_b: 0,
            finalized_at: new Date().toISOString(),
          });
          await supabase.from('tournament_registrations').update({ had_bye: true }).eq('tournament_id', tournamentId).eq('user_id', byePlayer.user_id);
        }

        await supabase.from('matches').insert(inserts);
        await supabase.from('tournaments').update({
          phase: 'swiss',
          status: 'in_progress',
          swiss_rounds: roundsToPlay,
          current_swiss_round: 1,
        }).eq('id', tournamentId);
        return jsonResponse({ ok: true, swissRounds: roundsToPlay });
      } else {
        // Embaralha e distribui múltiplas inscrições do mesmo user_id em metades/grupos opostos
        // para evitar confronto entre duas vagas do mesmo jogador nas primeiras rodadas.
        const rawEntries = shuffle(approved.map((r: any) => ({ user_id: r.user_id, nickname: r.nickname })));
        const byUser: Record<string, { user_id: string; nickname: string }[]> = {};
        for (const item of rawEntries) {
          if (!byUser[item.user_id]) byUser[item.user_id] = [];
          byUser[item.user_id].push(item);
        }
        const groups = Object.values(byUser).sort((a, b) => b.length - a.length);
        let bSize = 2;
        while (bSize < rawEntries.length) bSize *= 2;
        const placed: ({ user_id: string; nickname: string } | null)[] = new Array(bSize).fill(null);

        // Ordem de espalhamento máximo (metades opostas, depois quartos, etc.)
        const spreadOrder: number[] = [];
        for (let i = 0; i < bSize; i++) {
          let rev = 0, tmp = i;
          for (let b = 1; b < bSize; b <<= 1) { rev = (rev << 1) | (tmp & 1); tmp >>= 1; }
          spreadOrder.push(rev);
        }
        const freeIndices = [...spreadOrder];
        for (const grp of groups) {
          // Distribui as vagas deste jogador pelos índices mais distantes disponíveis
          const step = Math.max(1, Math.floor(freeIndices.length / grp.length));
          const usedPos: number[] = [];
          for (let k = 0; k < grp.length; k++) {
            const pickPos = Math.min(freeIndices.length - 1, (k * step) % freeIndices.length);
            const idx = freeIndices.splice(pickPos, 1)[0];
            placed[idx] = grp[k];
            usedPos.push(idx);
          }
        }
        const seeded = placed.filter(Boolean) as { user_id: string; nickname: string }[];
        const size = await createKnockoutBracket(supabase, tournamentId, seeded, 'knockout', 1, Boolean(t.has_third_place));
        await supabase.from('tournaments').update({
          phase: 'playoffs',
          status: 'in_progress',
          bracket_size: size,
        }).eq('id', tournamentId);
        return jsonResponse({ ok: true, bracketSize: size });
      }
    }

    // 6. GERAR PRÓXIMA RODADA SUÍÇA (só quando todos os resultados da rodada atual estiverem lançados!)
    if (action === 'generate_next_swiss_round') {
      const { tournamentId } = body;
      const { data: t } = await supabase.from('tournaments').select('*').eq('id', tournamentId).single();
      if (!t || t.format !== 'swiss') return jsonResponse({ error: 'Torneio não é Modo Suíço.' }, 400);

      const { data: allMatches } = await supabase.from('matches').select('*').eq('tournament_id', tournamentId).eq('stage', 'swiss');
      const unfinished = (allMatches || []).filter((m: any) => !['finished', 'walkover', 'bye'].includes(m.status));
      if (unfinished.length > 0) {
        return jsonResponse({ error: `Ainda há ${unfinished.length} partida(s) em aberto nesta rodada.` }, 400);
      }

      const nextRound = (t.current_swiss_round || 1) + 1;
      if (nextRound > t.swiss_rounds) {
        return jsonResponse({ error: 'Todas as rodadas suíças já foram concluídas! Encerre o torneio ou gere o Top 4/8.' }, 400);
      }

      const { data: regs } = await supabase.from('tournament_registrations').select('*').eq('tournament_id', tournamentId).eq('status', 'approved');
      const standings = computeSwissStandings(
        (regs || []).map((r: any) => ({ user_id: r.user_id, nickname: r.nickname, had_bye: r.had_bye })),
        allMatches || []
      );
      const { pairs, byePlayer } = generateSwissPairings(standings, allMatches || []);

      let matchNum = (allMatches || []).length + 1;
      const inserts: any[] = pairs.map(([a, b], idx) => ({
        tournament_id: tournamentId,
        match_number: matchNum++,
        stage: 'swiss',
        round_idx: nextRound - 1,
        round_label: `Rodada ${nextRound} (Suíço)`,
        bracket_pos: idx,
        player_a_user_id: a.user_id,
        player_b_user_id: b.user_id,
        player_a_name: a.nickname,
        player_b_name: b.nickname,
        deadline_at: defaultDeadline(),
        status: 'waiting_decks',
      }));

      if (byePlayer) {
        inserts.push({
          tournament_id: tournamentId,
          match_number: matchNum++,
          stage: 'swiss',
          round_idx: nextRound - 1,
          round_label: `Rodada ${nextRound} (Suíço)`,
          bracket_pos: pairs.length,
          player_a_user_id: byePlayer.user_id,
          player_b_user_id: null,
          player_a_name: byePlayer.nickname,
          player_b_name: 'BYE',
          status: 'bye',
          is_bye: true,
          winner_slot: 'A',
          score_a: 1,
          score_b: 0,
          finalized_at: new Date().toISOString(),
        });
        await supabase.from('tournament_registrations').update({ had_bye: true }).eq('tournament_id', tournamentId).eq('user_id', byePlayer.user_id);
      }

      await supabase.from('matches').insert(inserts);
      await supabase.from('tournaments').update({ current_swiss_round: nextRound }).eq('id', tournamentId);
      return jsonResponse({ ok: true, round: nextRound });
    }

    // 7. GERAR MATA-MATA TOP 4 / TOP 8 APÓS O SUÍÇO
    if (action === 'generate_playoffs') {
      const { tournamentId } = body;
      const { data: t } = await supabase.from('tournaments').select('*').eq('id', tournamentId).single();
      const cut = t?.swiss_playoff_cut === 'top8' ? 8 : 4;
      const { data: allMatches } = await supabase.from('matches').select('*').eq('tournament_id', tournamentId).eq('stage', 'swiss');
      const unfinished = (allMatches || []).filter((m: any) => !['finished', 'walkover', 'bye'].includes(m.status));
      if (unfinished.length > 0) return jsonResponse({ error: 'Finalize todas as rodadas suíças primeiro.' }, 400);

      const { data: regs } = await supabase.from('tournament_registrations').select('*').eq('tournament_id', tournamentId).eq('status', 'approved');
      const standings = computeSwissStandings(
        (regs || []).map((r: any) => ({ user_id: r.user_id, nickname: r.nickname, had_bye: r.had_bye })),
        allMatches || []
      );
      const top = standings.slice(0, Math.min(cut, standings.length)).map((s) => ({ user_id: s.user_id, nickname: s.nickname }));
      await createKnockoutBracket(supabase, tournamentId, top, 'playoff', (allMatches || []).length + 1, Boolean(t?.has_third_place));
      await supabase.from('tournaments').update({ phase: 'playoffs' }).eq('id', tournamentId);
      return jsonResponse({ ok: true, cut: top.length });
    }

    // 8. EDITAR RESULTADO (na sala ou no Histórico! 2-0, 2-1, 1-0, 0-2, 1-2, 0-1, empate, cubos)
    if (action === 'edit_match_result') {
      const { matchId, scoreA, scoreB, cubesA, cubesB, isDraw } = body;
      const sA = Number(scoreA), sB = Number(scoreB);
      const cA = Math.max(0, Number(cubesA || 0)), cB = Math.max(0, Number(cubesB || 0));
      const { data: m } = await supabase.from('matches').select('*').eq('id', matchId).single();
      if (!m) return jsonResponse({ error: 'Partida não encontrada.' }, 404);

      const draw = Boolean(isDraw) || sA === sB;
      const winnerSlot: 'A' | 'B' | 'DRAW' = draw ? 'DRAW' : sA > sB ? 'A' : 'B';

      await supabase.from('matches').update({
        status: 'finished',
        score_a: sA,
        score_b: sB,
        cubes_a_won: cA,
        cubes_b_won: cB,
        is_draw: draw,
        winner_slot: winnerSlot,
        finalized_at: m.finalized_at || new Date().toISOString(),
      }).eq('id', matchId);

      // Se for mata-mata / playoff, atualiza quem avança na próxima partida
      if (m.stage !== 'swiss' && winnerSlot !== 'DRAW') {
        const lSlot: 'A' | 'B' = winnerSlot === 'A' ? 'B' : 'A';
        if (m.next_match_id) {
          const wId = winnerSlot === 'A' ? m.player_a_user_id : m.player_b_user_id;
          const wName = winnerSlot === 'A' ? m.player_a_name : m.player_b_name;
          const { data: next } = await supabase.from('matches').update(
            m.next_slot === 'A' ? { player_a_user_id: wId, player_a_name: wName } : { player_b_user_id: wId, player_b_name: wName }
          ).eq('id', m.next_match_id).select('*').single();
          if (next && next.player_a_user_id && next.player_b_user_id && next.status === 'pending_opponent') {
            await supabase.from('matches').update({ status: 'waiting_decks', deadline_at: defaultDeadline() }).eq('id', next.id);
          }
        }
        if (m.loser_next_match_id) {
          const lId = lSlot === 'A' ? m.player_a_user_id : m.player_b_user_id;
          const lName = lSlot === 'A' ? m.player_a_name : m.player_b_name;
          const { data: third } = await supabase.from('matches').update(
            m.loser_next_slot === 'A' ? { player_a_user_id: lId, player_a_name: lName } : { player_b_user_id: lId, player_b_name: lName }
          ).eq('id', m.loser_next_match_id).select('*').single();
          if (third && third.player_a_user_id && third.player_b_user_id && third.status === 'pending_opponent') {
            await supabase.from('matches').update({ status: 'waiting_decks', deadline_at: defaultDeadline() }).eq('id', third.id);
          }
        }
      }

      // Se torneio já está arquivado e era a final, atualiza campeão automaticamente
      const { data: t } = await supabase.from('tournaments').select('*').eq('id', m.tournament_id).single();
      if (t?.status === 'archived' && m.stage !== 'swiss' && !m.next_match_id && winnerSlot !== 'DRAW') {
        await supabase.from('tournaments').update({
          champion_user_id: winnerSlot === 'A' ? m.player_a_user_id : m.player_b_user_id,
          champion_nickname: winnerSlot === 'A' ? m.player_a_name : m.player_b_name,
          runner_up_nickname: winnerSlot === 'A' ? m.player_b_name : m.player_a_name,
        }).eq('id', t.id);
      }

      return jsonResponse({ ok: true });
    }

    // 9. LIBERAR TROCA DE DECK TRAVADO ERRADO
    if (action === 'unlock_player_decks') {
      const { tournamentId, userId, matchId } = body;
      await supabase.from('player_locked_decks').update({ unlocked_by_admin: true }).eq('tournament_id', tournamentId).eq('user_id', userId);
      if (matchId) {
        const { data: m } = await supabase.from('matches').select('*').eq('id', matchId).single();
        if (m) {
          const field = m.player_a_user_id === userId ? 'player_a_decks_confirmed_at' : 'player_b_decks_confirmed_at';
          await supabase.from('matches').update({ [field]: null, status: 'waiting_decks' }).eq('id', matchId);
        }
      }
      return jsonResponse({ ok: true });
    }

    // 10. AJUSTAR PRAZO DE 48H
    if (action === 'adjust_match_deadline') {
      const { matchId, deltaHours } = body;
      const hours = Number(deltaHours);
      const { data: m } = await supabase.from('matches').select('deadline_at').eq('id', matchId).single();
      const base = m?.deadline_at ? Math.max(Date.now(), new Date(m.deadline_at).getTime()) : Date.now();
      const nextIso = new Date(Math.max(Date.now() + 60_000, base + hours * 3600_000)).toISOString();
      await supabase.from('matches').update({ deadline_at: nextIso }).eq('id', matchId);
      return jsonResponse({ ok: true, deadline_at: nextIso });
    }

    // 11. ENCERRAR / CANCELAR / APAGAR TORNEIO
    if (action === 'archive_tournament') {
      const { tournamentId } = body;
      const { data: t } = await supabase.from('tournaments').select('*').eq('id', tournamentId).single();
      const { data: ms } = await supabase.from('matches').select('*').eq('tournament_id', tournamentId).order('round_idx', { ascending: false });
      const { data: regs } = await supabase.from('tournament_registrations').select('*').eq('tournament_id', tournamentId).eq('status', 'approved');

      let championUserId: string | null = null;
      let championNick: string | null = null;
      let runnerUpNick: string | null = null;

      const koFinal = (ms || []).find((m: any) => m.stage !== 'swiss' && !m.next_match_id && m.bracket_pos === 0 && m.winner_slot && m.winner_slot !== 'DRAW');
      if (koFinal) {
        championUserId = koFinal.winner_slot === 'A' ? koFinal.player_a_user_id : koFinal.player_b_user_id;
        championNick = koFinal.winner_slot === 'A' ? koFinal.player_a_name : koFinal.player_b_name;
        runnerUpNick = koFinal.winner_slot === 'A' ? koFinal.player_b_name : koFinal.player_a_name;
      } else if (t?.format === 'swiss') {
        const st = computeSwissStandings((regs || []).map((r: any) => ({ user_id: r.user_id, nickname: r.nickname, had_bye: r.had_bye })), ms || []);
        championUserId = st[0]?.user_id || null;
        championNick = st[0]?.nickname || null;
        runnerUpNick = st[1]?.nickname || null;
      }

      await supabase.from('tournaments').update({
        status: 'archived',
        phase: 'finished',
        is_active: false,
        champion_user_id: championUserId,
        champion_nickname: championNick,
        runner_up_nickname: runnerUpNick,
        finished_at: new Date().toISOString(),
      }).eq('id', tournamentId);

      await cleanupTournamentImages(supabase, tournamentId);
      return jsonResponse({ ok: true, champion: championNick, runnerUp: runnerUpNick });
    }

    if (action === 'cancel_tournament') {
      const { tournamentId } = body;
      await supabase.from('tournaments').update({ status: 'cancelled', phase: 'finished', is_active: false, finished_at: new Date().toISOString() }).eq('id', tournamentId);
      await cleanupTournamentImages(supabase, tournamentId);
      return jsonResponse({ ok: true });
    }

    if (action === 'delete_tournament') {
      const { tournamentId } = body;
      await cleanupTournamentImages(supabase, tournamentId);
      const { data: regs } = await supabase.from('tournament_registrations').select('receipt_storage_path').eq('tournament_id', tournamentId);
      const rPaths = (regs || []).map((r: any) => r.receipt_storage_path).filter(Boolean);
      if (rPaths.length) await supabase.storage.from('payment-receipts').remove(rPaths);
      const { error } = await supabase.from('tournaments').delete().eq('id', tournamentId);
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ ok: true });
    }

    // 12. EDITAR TORNEIO JÁ CRIADO
    if (action === 'update_tournament') {
      const { tournamentId } = body;
      if (!tournamentId) return jsonResponse({ error: 'Torneio não informado.' }, 400);
      const { data: existing } = await supabase.from('tournaments').select('format').eq('id', tournamentId).single();
      if (!existing) return jsonResponse({ error: 'Torneio não encontrado.' }, 404);

      const updates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (typeof body.name === 'string' && body.name.trim()) updates.name = body.name.trim();
      if (typeof body.edition === 'string') updates.edition = body.edition.trim();
      if (typeof body.description === 'string') updates.description = body.description.trim();
      if (body.startsAt !== undefined) updates.starts_at = body.startsAt ? new Date(body.startsAt).toISOString() : null;
      if (body.entryFee !== undefined) updates.entry_fee = Math.max(0, Number(body.entryFee || 0));
      if (body.maxPlayers !== undefined) updates.max_players = Math.min(64, Math.max(2, Number(body.maxPlayers || 32)));
      if (existing.format === 'single_elim' && body.maxEntriesPerPlayer !== undefined) {
        updates.max_entries_per_player = Math.min(4, Math.max(1, Number(body.maxEntriesPerPlayer || 1)));
      }
      if (body.prize1Cash !== undefined) updates.prize_1_cash = Math.max(0, Number(body.prize1Cash || 0));
      if (typeof body.prize1Extra === 'string') updates.prize_1_extra = body.prize1Extra.trim();
      if (body.prize2Cash !== undefined) updates.prize_2_cash = Math.max(0, Number(body.prize2Cash || 0));
      if (typeof body.prize2Extra === 'string') updates.prize_2_extra = body.prize2Extra.trim();
      if (body.prize3Cash !== undefined) updates.prize_3_cash = Math.max(0, Number(body.prize3Cash || 0));
      if (typeof body.prize3Extra === 'string') updates.prize_3_extra = body.prize3Extra.trim();
      if (body.hasThirdPlace !== undefined) updates.has_third_place = Boolean(body.hasThirdPlace);

      const { data: t, error } = await supabase.from('tournaments').update(updates).eq('id', tournamentId).select('*').single();
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ ok: true, tournament: t });
    }

    // 13. APLICAR W.O. EM 1 CLIQUE
    if (action === 'award_walkover') {
      const { matchId, winnerSlot } = body;
      if (winnerSlot !== 'A' && winnerSlot !== 'B') return jsonResponse({ error: 'Vencedor inválido.' }, 400);
      const { data: m } = await supabase.from('matches').select('*').eq('id', matchId).single();
      if (!m) return jsonResponse({ error: 'Partida não encontrada.' }, 404);
      const { data: t } = await supabase.from('tournaments').select('best_of').eq('id', m.tournament_id).single();
      const targetWins = t?.best_of === 1 ? 1 : 2;

      await supabase.from('matches').update({
        status: 'walkover',
        is_wo: true,
        is_draw: false,
        winner_slot: winnerSlot,
        score_a: winnerSlot === 'A' ? targetWins : 0,
        score_b: winnerSlot === 'B' ? targetWins : 0,
        finalized_at: new Date().toISOString(),
      }).eq('id', matchId);

      if (m.stage !== 'swiss') {
        const lSlot: 'A' | 'B' = winnerSlot === 'A' ? 'B' : 'A';
        if (m.next_match_id) {
          const wId = winnerSlot === 'A' ? m.player_a_user_id : m.player_b_user_id;
          const wName = winnerSlot === 'A' ? m.player_a_name : m.player_b_name;
          const { data: next } = await supabase.from('matches').update(
            m.next_slot === 'A' ? { player_a_user_id: wId, player_a_name: wName } : { player_b_user_id: wId, player_b_name: wName }
          ).eq('id', m.next_match_id).select('*').single();
          if (next && next.player_a_user_id && next.player_b_user_id && next.status === 'pending_opponent') {
            await supabase.from('matches').update({ status: 'waiting_decks', deadline_at: defaultDeadline() }).eq('id', next.id);
          }
        }
        if (m.loser_next_match_id) {
          const lId = lSlot === 'A' ? m.player_a_user_id : m.player_b_user_id;
          const lName = lSlot === 'A' ? m.player_a_name : m.player_b_name;
          const { data: third } = await supabase.from('matches').update(
            m.loser_next_slot === 'A' ? { player_a_user_id: lId, player_a_name: lName } : { player_b_user_id: lId, player_b_name: lName }
          ).eq('id', m.loser_next_match_id).select('*').single();
          if (third && third.player_a_user_id && third.player_b_user_id && third.status === 'pending_opponent') {
            await supabase.from('matches').update({ status: 'waiting_decks', deadline_at: defaultDeadline() }).eq('id', third.id);
          }
        }
      }
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Ação desconhecida.' }, 400);
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Erro interno.' }, 500);
  }
});
