import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  corsHeaders,
  getBaseName,
  isSecondEntryName,
  jsonResponse,
  randomPin,
  randomRoomCode,
  sha256Hex,
  shuffle,
} from '../_shared/crypto.ts';

function roundLabel(idx: number, total: number): string {
  const rem = total - idx;
  if (rem === 1) return 'Final';
  if (rem === 2) return 'Semifinal';
  if (rem === 3) return 'Quartas de Final';
  if (rem === 4) return 'Oitavas de Final';
  if (rem === 5) return '1ª Fase (32)';
  return `Rodada ${idx + 1}`;
}

async function cleanupImages(supabase: any, matchId: string) {
  const { data: decks } = await supabase.from('deck_submissions').select('storage_path').eq('match_id', matchId);
  const paths = (decks || []).map((d: any) => d.storage_path).filter(Boolean);
  if (paths.length) await supabase.storage.from('deck-images').remove(paths);
  const now = new Date().toISOString();
  await supabase.from('deck_submissions').update({ storage_path: null, cleaned_at: now }).eq('match_id', matchId);
  await supabase.from('matches').update({ images_cleanup_status: 'cleaned', images_cleaned_at: now }).eq('id', matchId);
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
    const { data: admin } = await supabase.from('admins').select('id, name').eq('user_id', user.id).maybeSingle();
    if (!admin) return jsonResponse({ error: 'Permissão administrativa negada.' }, 403);

    const body = await req.json();
    const { action } = body;

    // ------------------------------------------------------------------
    // CREATE_TOURNAMENT_AND_BRACKET (até 32 inscrições, regra Mano/Mano 2,
    // prioridade de BYE para 1 inscrição e 1 PIN fixo por inscrição!)
    // ------------------------------------------------------------------
    if (action === 'create_tournament_bracket') {
      const name = String(body.name || 'Copa Loki').trim();
      const edition = String(body.edition || 'Nova Edição').trim();
      const rawNames: string[] = (body.players || []).map((x: string) => String(x || '').trim()).filter(Boolean);
      const shouldShuffle = Boolean(body.shuffle);

      if (rawNames.length < 2) return jsonResponse({ error: 'Informe pelo menos 2 jogadores.' }, 400);
      if (rawNames.length > 32) return jsonResponse({ error: 'Limite máximo: até 32 inscrições.' }, 400);

      let size = 2;
      while (size < rawNames.length) size *= 2;
      const totalRounds = Math.log2(size);
      const numByes = size - rawNames.length;

      // Desativa torneio anterior ativo
      await supabase.from('tournaments').update({ is_active: false }).eq('is_active', true);

      const { data: tournament, error: tErr } = await supabase
        .from('tournaments')
        .insert({
          name,
          edition,
          status: 'in_progress',
          is_active: true,
          bracket_size: size,
          total_rounds: totalRounds,
          created_by: admin.id,
        })
        .select()
        .single();

      if (tErr || !tournament) return jsonResponse({ error: tErr?.message || 'Erro ao criar torneio.' }, 400);

      // Cria entradas com 1 PIN fixo único por inscrição
      const usedPins = new Set<string>();
      const entryRows = [];
      for (const display of rawNames) {
        let pin = randomPin();
        while (usedPins.has(pin)) pin = randomPin();
        usedPins.add(pin);
        entryRows.push({
          tournament_id: tournament.id,
          display_name: display,
          base_name: getBaseName(display),
          is_second_entry: isSecondEntryName(display),
          pin_hash: await sha256Hex(`${tournament.id}:${pin}`),
          pin_plain_for_admin: pin,
        });
      }

      const { data: entries } = await supabase.from('tournament_entries').insert(entryRows).select();
      const counts: Record<string, number> = {};
      for (const e of entries!) counts[e.base_name] = (counts[e.base_name] || 0) + 1;

      // Organiza slots da 1ª rodada
      const ordered: Array<any | 'BYE'> = new Array(size).fill('BYE');
      if (shouldShuffle) {
        const singles = shuffle(entries!.filter((e) => counts[e.base_name] === 1));
        const doubles = shuffle(entries!.filter((e) => counts[e.base_name] >= 2));

        // PRIORIDADE DE BYE PARA QUEM TEM APENAS 1 INSCRIÇÃO
        const byeWinners: any[] = [];
        while (byeWinners.length < numByes && singles.length) byeWinners.push(singles.pop());
        while (byeWinners.length < numByes && doubles.length) byeWinners.push(doubles.pop());

        const matchOrder = shuffle([...Array(size / 2).keys()]);
        let mIdx = 0;
        for (const w of byeWinners) {
          const mi = matchOrder[mIdx++];
          ordered[mi * 2] = w;
          ordered[mi * 2 + 1] = 'BYE';
        }

        // EVITA "Mano" vs "Mano 2" na 1ª rodada
        const pool = shuffle([...singles, ...doubles]);
        for (const mi of matchOrder.slice(mIdx)) {
          const p1 = pool.shift() || 'BYE';
          let p2Idx = pool.findIndex((c) => c.base_name !== p1.base_name);
          if (p2Idx === -1) p2Idx = 0;
          const p2 = pool.length ? pool.splice(p2Idx, 1)[0] : 'BYE';
          ordered[mi * 2] = p1;
          ordered[mi * 2 + 1] = p2;
        }
      } else {
        for (let i = 0; i < entries!.length; i++) ordered[i] = entries![i];
      }

      // Cria confrontos de todas as rodadas
      const roundsIds: string[][] = [];
      let matchNumber = 1;
      for (let r = 0; r < totalRounds; r++) {
        const cnt = size / Math.pow(2, r + 1);
        const ids: string[] = [];
        for (let p = 0; p < cnt; p++) {
          const slotA = r === 0 ? ordered[p * 2] : null;
          const slotB = r === 0 ? ordered[p * 2 + 1] : null;
          const hasBothReal = r === 0 && slotA && slotB && slotA !== 'BYE' && slotB !== 'BYE';
          const { data: m } = await supabase.from('matches').insert({
            tournament_id: tournament.id,
            match_number: matchNumber++,
            round_idx: r,
            round_label: roundLabel(r, totalRounds),
            bracket_pos: p,
            player_a_entry_id: slotA && slotA !== 'BYE' ? slotA.id : null,
            player_b_entry_id: slotB && slotB !== 'BYE' ? slotB.id : null,
            player_a_name: slotA === 'BYE' ? 'BYE' : slotA?.display_name || null,
            player_b_name: slotB === 'BYE' ? 'BYE' : slotB?.display_name || null,
            room_code: hasBothReal ? randomRoomCode() : null,
            status: hasBothReal ? 'waiting_decks' : 'pending',
          }).select('id').single();
          ids.push(m!.id);
        }
        roundsIds.push(ids);
      }

      // Conecta próximos confrontos
      for (let r = 0; r < totalRounds - 1; r++) {
        for (let p = 0; p < roundsIds[r].length; p++) {
          await supabase.from('matches').update({
            next_match_id: roundsIds[r + 1][Math.floor(p / 2)],
            next_slot: p % 2 === 0 ? 'A' : 'B',
          }).eq('id', roundsIds[r][p]);
        }
      }

      // Avança automaticamente qualquer BYE da 1ª rodada
      const { data: r0 } = await supabase.from('matches').select('*').eq('tournament_id', tournament.id).eq('round_idx', 0);
      for (const m of r0 || []) {
        if (m.player_a_name === 'BYE' && m.player_b_entry_id) {
          await supabase.from('matches').update({ status: 'bye', winner_slot: 'B', score_a: 0, score_b: 2 }).eq('id', m.id);
          await supabase.from('matches').update(
            m.next_slot === 'A'
              ? { player_a_entry_id: m.player_b_entry_id, player_a_name: m.player_b_name }
              : { player_b_entry_id: m.player_b_entry_id, player_b_name: m.player_b_name }
          ).eq('id', m.next_match_id);
        } else if (m.player_b_name === 'BYE' && m.player_a_entry_id) {
          await supabase.from('matches').update({ status: 'bye', winner_slot: 'A', score_a: 2, score_b: 0 }).eq('id', m.id);
          await supabase.from('matches').update(
            m.next_slot === 'A'
              ? { player_a_entry_id: m.player_a_entry_id, player_a_name: m.player_a_name }
              : { player_b_entry_id: m.player_a_entry_id, player_b_name: m.player_a_name }
          ).eq('id', m.next_match_id);
        }
      }

      // Abre sala para confrontos da 2ª rodada que já receberam dois BYEs
      const { data: r1 } = await supabase.from('matches').select('*').eq('tournament_id', tournament.id).eq('round_idx', 1);
      for (const m of r1 || []) {
        if (m.player_a_entry_id && m.player_b_entry_id && !m.room_code) {
          await supabase.from('matches').update({ room_code: randomRoomCode(), status: 'waiting_decks' }).eq('id', m.id);
        }
      }

      return jsonResponse({ ok: true, tournament, entriesCount: entries!.length });
    }

    // Troca manual de dois jogadores na 1ª rodada
    if (action === 'swap_round1_players') {
      const { matchId1, slot1, matchId2, slot2 } = body;
      const { data: m1 } = await supabase.from('matches').select('*').eq('id', matchId1).single();
      const { data: m2 } = await supabase.from('matches').select('*').eq('id', matchId2).single();
      if (!m1 || !m2 || m1.round_idx !== 0 || m2.round_idx !== 0) {
        return jsonResponse({ error: 'Troca permitida apenas na 1ª fase.' }, 400);
      }

      const id1 = slot1 === 'A' ? m1.player_a_entry_id : m1.player_b_entry_id;
      const nm1 = slot1 === 'A' ? m1.player_a_name : m1.player_b_name;
      const id2 = slot2 === 'A' ? m2.player_a_entry_id : m2.player_b_entry_id;
      const nm2 = slot2 === 'A' ? m2.player_a_name : m2.player_b_name;

      await supabase.from('matches').update(slot1 === 'A' ? { player_a_entry_id: id2, player_a_name: nm2 } : { player_b_entry_id: id2, player_b_name: nm2 }).eq('id', m1.id);
      await supabase.from('matches').update(slot2 === 'A' ? { player_a_entry_id: id1, player_a_name: nm1 } : { player_b_entry_id: id1, player_b_name: nm1 }).eq('id', m2.id);
      return jsonResponse({ ok: true });
    }

    // Regenera o PIN fixo de uma inscrição específica
    if (action === 'regenerate_entry_pin') {
      const { entryId } = body;
      const { data: entry } = await supabase.from('tournament_entries').select('*').eq('id', entryId).single();
      const newPin = randomPin();
      await supabase.from('tournament_entries').update({
        pin_hash: await sha256Hex(`${entry.tournament_id}:${newPin}`),
        pin_plain_for_admin: newPin,
        pin_version: (entry.pin_version || 1) + 1,
        failed_attempts: 0,
        locked_until: null,
        revoked: false,
      }).eq('id', entryId);
      return jsonResponse({ ok: true, newPin });
    }

    // Finaliza um confronto manualmente (W.O. ou placar) e avança vencedor
    if (action === 'finalize_match') {
      const { matchId, winnerSlot, scoreA, scoreB, isWo } = body;
      const { data: match } = await supabase.from('matches').select('*').eq('id', matchId).single();
      await supabase.from('matches').update({
        status: isWo ? 'walkover' : 'finished',
        winner_slot: winnerSlot,
        score_a: Number(scoreA),
        score_b: Number(scoreB),
        is_wo: Boolean(isWo),
        finalized_at: new Date().toISOString(),
      }).eq('id', matchId);

      await cleanupImages(supabase, matchId);

      if (match.next_match_id) {
        const wId = winnerSlot === 'A' ? match.player_a_entry_id : match.player_b_entry_id;
        const wName = winnerSlot === 'A' ? match.player_a_name : match.player_b_name;
        const { data: next } = await supabase.from('matches').update(
          match.next_slot === 'A' ? { player_a_entry_id: wId, player_a_name: wName } : { player_b_entry_id: wId, player_b_name: wName }
        ).eq('id', match.next_match_id).select('*').single();
        if (next && next.player_a_entry_id && next.player_b_entry_id && !next.room_code) {
          await supabase.from('matches').update({ room_code: randomRoomCode(), status: 'waiting_decks' }).eq('id', next.id);
        }
      }
      return jsonResponse({ ok: true });
    }

    // Encerra e arquiva o torneio no Histórico
    if (action === 'archive_tournament') {
      const { tournamentId } = body;
      const { data: ms } = await supabase.from('matches').select('*').eq('tournament_id', tournamentId).order('round_idx', { ascending: false });
      const finalMatch = ms?.[0];
      const champion = finalMatch?.winner_slot ? (finalMatch.winner_slot === 'A' ? finalMatch.player_a_name : finalMatch.player_b_name) : null;
      const runnerUp = finalMatch?.winner_slot ? (finalMatch.winner_slot === 'A' ? finalMatch.player_b_name : finalMatch.player_a_name) : null;

      await supabase.from('tournaments').update({
        status: 'archived',
        is_active: false,
        champion_name: champion,
        runner_up_name: runnerUp,
        finished_at: new Date().toISOString(),
      }).eq('id', tournamentId);

      for (const m of ms || []) await cleanupImages(supabase, m.id);
      return jsonResponse({ ok: true, champion, runnerUp });
    }

    return jsonResponse({ error: 'Ação desconhecida.' }, 400);
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Erro interno.' }, 500);
  }
});
