import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  corsHeaders,
  generateNonce,
  jsonResponse,
  randomRoomCode,
  sha256Hex,
  verifyEntryToken,
} from '../_shared/crypto.ts';

async function cleanupMatchImages(supabase: any, matchId: string) {
  const { data: decks } = await supabase.from('deck_submissions').select('storage_path').eq('match_id', matchId);
  const paths = (decks || []).map((d: any) => d.storage_path).filter(Boolean);
  if (!paths.length) {
    await supabase.from('matches').update({ images_cleanup_status: 'cleaned', images_cleaned_at: new Date().toISOString() }).eq('id', matchId);
    return;
  }
  const { error } = await supabase.storage.from('deck-images').remove(paths);
  const now = new Date().toISOString();
  if (!error) {
    await supabase.from('deck_submissions').update({ storage_path: null, cleaned_at: now }).eq('match_id', matchId);
    await supabase.from('matches').update({ images_cleanup_status: 'cleaned', images_cleaned_at: now }).eq('id', matchId);
  } else {
    await supabase.from('matches').update({ images_cleanup_status: 'failed' }).eq('id', matchId);
  }
}

async function advanceMatchWinner(supabase: any, match: any, winnerSlot: 'A' | 'B', scoreA: number, scoreB: number) {
  const now = new Date().toISOString();
  await supabase.from('matches').update({
    status: 'finished',
    winner_slot: winnerSlot,
    score_a: scoreA,
    score_b: scoreB,
    finalized_at: now,
  }).eq('id', match.id);

  // Limpeza silenciosa das imagens do confronto encerrado
  await cleanupMatchImages(supabase, match.id);

  if (!match.next_match_id) return;
  const winnerEntryId = winnerSlot === 'A' ? match.player_a_entry_id : match.player_b_entry_id;
  const winnerName = winnerSlot === 'A' ? match.player_a_name : match.player_b_name;

  const updateFields = match.next_slot === 'A'
    ? { player_a_entry_id: winnerEntryId, player_a_name: winnerName }
    : { player_b_entry_id: winnerEntryId, player_b_name: winnerName };

  const { data: nextMatch } = await supabase
    .from('matches')
    .update(updateFields)
    .eq('id', match.next_match_id)
    .select('*')
    .single();

  if (nextMatch && nextMatch.player_a_entry_id && nextMatch.player_b_entry_id && !nextMatch.room_code) {
    await supabase.from('matches').update({
      room_code: randomRoomCode(),
      status: 'waiting_decks',
    }).eq('id', nextMatch.id);
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const tokenSecret = Deno.env.get('PLAYER_TOKEN_SECRET') || serviceKey;

    const session = await verifyEntryToken(req.headers.get('x-player-token') || '', tokenSecret);
    if (!session) return jsonResponse({ error: 'Sessão expirada. Entre novamente com seu PIN.' }, 401);

    const supabase = createClient(supabaseUrl, serviceKey);
    const { data: entry } = await supabase
      .from('tournament_entries')
      .select('id, display_name, pin_version, revoked')
      .eq('id', session.entryId)
      .single();

    if (!entry || entry.revoked || entry.pin_version !== session.pinVersion) {
      return jsonResponse({ error: 'PIN revogado pelo administrador.' }, 403);
    }

    const body = await req.json();
    const { action } = body;

    // Encontra automaticamente o confronto ATUAL do jogador (ou o último finalizado)
    const { data: myMatches } = await supabase
      .from('matches')
      .select('*')
      .eq('tournament_id', session.tournamentId)
      .or(`player_a_entry_id.eq.${entry.id},player_b_entry_id.eq.${entry.id}`)
      .order('round_idx', { ascending: false });

    const activeMatch =
      (myMatches || []).find((m) => m.status !== 'finished' && m.status !== 'walkover' && m.status !== 'bye') ||
      (myMatches || [])[0];

    if (!activeMatch) {
      return jsonResponse({ noMatch: true, displayName: entry.display_name });
    }

    const mySlot: 'A' | 'B' = activeMatch.player_a_entry_id === entry.id ? 'A' : 'B';
    const oppSlot: 'A' | 'B' = mySlot === 'A' ? 'B' : 'A';
    const matchId = activeMatch.id;

    if (action === 'get_state') {
      const { data: decks } = await supabase.from('deck_submissions').select('*').eq('match_id', matchId).order('deck_number');
      const bothConfirmed = Boolean(activeMatch.player_a_decks_confirmed_at && activeMatch.player_b_decks_confirmed_at);

      const decorate = async (rows: any[], canView: boolean) => {
        const out = [];
        for (const d of rows) {
          let signedUrl: string | null = null;
          if (canView && d.storage_path && !d.cleaned_at) {
            const { data: s } = await supabase.storage.from('deck-images').createSignedUrl(d.storage_path, 900);
            signedUrl = s?.signedUrl || null;
          }
          out.push({
            id: d.id,
            player_slot: d.player_slot,
            deck_number: d.deck_number,
            confirmed: d.confirmed,
            has_image: Boolean(d.storage_path && !d.cleaned_at),
            signed_url: signedUrl,
          });
        }
        return out;
      };

      const { data: commits } = await supabase.from('ban_commits').select('player_slot, commit_hash, committed_at').eq('match_id', matchId);
      const { data: reveals } = await supabase.from('ban_reveals').select('*').eq('match_id', matchId);
      const { data: rounds } = await supabase.from('game_rounds').select('*').eq('match_id', matchId).order('round_number');

      return jsonResponse({
        displayName: entry.display_name,
        mySlot,
        match: activeMatch,
        myDecks: await decorate((decks || []).filter((d) => d.player_slot === mySlot), true),
        opponentDecks: bothConfirmed ? await decorate((decks || []).filter((d) => d.player_slot === oppSlot), true) : [],
        commits: commits || [],
        reveals: reveals || [],
        rounds: rounds || [],
      });
    }

    if (action === 'get_upload_url') {
      const deckNum = Number(body.deckNumber);
      const mimeType = String(body.mimeType || 'image/webp');
      if (![1, 2, 3].includes(deckNum)) return jsonResponse({ error: 'Deck inválido.' }, 400);
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) return jsonResponse({ error: 'Use JPG, PNG ou WEBP.' }, 400);
      const confirmedField = mySlot === 'A' ? 'player_a_decks_confirmed_at' : 'player_b_decks_confirmed_at';
      if (activeMatch[confirmedField]) return jsonResponse({ error: 'Seus decks já estão travados.' }, 403);

      const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const storagePath = `${matchId}/${mySlot}/deck_${deckNum}_${Date.now()}.${ext}`;

      const { data: old } = await supabase.from('deck_submissions').select('storage_path').eq('match_id', matchId).eq('player_slot', mySlot).eq('deck_number', deckNum).maybeSingle();
      if (old?.storage_path) await supabase.storage.from('deck-images').remove([old.storage_path]);

      const { data: up, error: upErr } = await supabase.storage.from('deck-images').createSignedUploadUrl(storagePath);
      if (upErr || !up) return jsonResponse({ error: 'Erro ao preparar upload.' }, 500);

      await supabase.from('deck_submissions').upsert({
        match_id: matchId,
        player_slot: mySlot,
        deck_number: deckNum,
        storage_path: storagePath,
        mime_type: mimeType,
        size_bytes: Number(body.fileSize || 0),
        confirmed: false,
        cleaned_at: null,
        uploaded_at: new Date().toISOString(),
      }, { onConflict: 'match_id,player_slot,deck_number' });

      return jsonResponse({ signedUrl: up.signedUrl, path: storagePath });
    }

    if (action === 'confirm_decks') {
      const { data: mine } = await supabase.from('deck_submissions').select('*').eq('match_id', matchId).eq('player_slot', mySlot);
      if (!mine || mine.length < 3 || mine.some((d) => !d.storage_path)) {
        return jsonResponse({ error: 'Envie os 3 decks antes de confirmar.' }, 400);
      }
      const now = new Date().toISOString();
      await supabase.from('deck_submissions').update({ confirmed: true }).eq('match_id', matchId).eq('player_slot', mySlot);
      const field = mySlot === 'A' ? 'player_a_decks_confirmed_at' : 'player_b_decks_confirmed_at';
      const oppConfirmed = mySlot === 'A' ? Boolean(activeMatch.player_b_decks_confirmed_at) : Boolean(activeMatch.player_a_decks_confirmed_at);
      await supabase.from('matches').update({ [field]: now, status: oppConfirmed ? 'waiting_bans' : 'waiting_decks' }).eq('id', matchId);
      return jsonResponse({ ok: true, bothReady: oppConfirmed });
    }

    if (action === 'submit_ban') {
      const bannedDeck = Number(body.bannedDeckNumber);
      if (![1, 2, 3].includes(bannedDeck)) return jsonResponse({ error: 'Escolha um deck válido.' }, 400);
      if (!activeMatch.player_a_decks_confirmed_at || !activeMatch.player_b_decks_confirmed_at) {
        return jsonResponse({ error: 'Os dois jogadores precisam confirmar os 3 decks antes de banir.' }, 400);
      }
      const { data: existing } = await supabase.from('ban_commits').select('id').eq('match_id', matchId).eq('player_slot', mySlot).maybeSingle();
      if (existing) return jsonResponse({ error: 'Seu banimento já foi travado.' }, 409);

      const nonce = generateNonce(24);
      const commitHash = await sha256Hex(`${matchId}|${mySlot}|${bannedDeck}|${nonce}`);
      const now = new Date().toISOString();

      await supabase.from('ban_commits').insert({ match_id: matchId, player_slot: mySlot, commit_hash: commitHash, committed_at: now });
      await supabase.from('ban_secrets').insert({ match_id: matchId, player_slot: mySlot, banned_deck_number: bannedDeck, nonce });
      await supabase.from('matches').update({ [mySlot === 'A' ? 'player_a_ban_committed_at' : 'player_b_ban_committed_at']: now }).eq('id', matchId);

      const { data: allCommits } = await supabase.from('ban_commits').select('*').eq('match_id', matchId);
      let revealed = false;
      if (allCommits && allCommits.length === 2) {
        const { data: secrets } = await supabase.from('ban_secrets').select('*').eq('match_id', matchId);
        if (secrets && secrets.length === 2) {
          const rows = [];
          for (const sec of secrets) {
            const c = allCommits.find((x) => x.player_slot === sec.player_slot);
            const check = await sha256Hex(`${matchId}|${sec.player_slot}|${sec.banned_deck_number}|${sec.nonce}`);
            rows.push({
              match_id: matchId,
              player_slot: sec.player_slot,
              banned_opponent_deck: sec.banned_deck_number,
              nonce: sec.nonce,
              commit_hash: c?.commit_hash || check,
              verified: check === c?.commit_hash,
              revealed_at: now,
            });
          }
          await supabase.from('ban_reveals').upsert(rows, { onConflict: 'match_id,player_slot' });
          const banForA = secrets.find((s) => s.player_slot === 'B')!.banned_deck_number;
          const banForB = secrets.find((s) => s.player_slot === 'A')!.banned_deck_number;
          await supabase.from('matches').update({
            status: 'bans_revealed',
            bans_revealed_at: now,
            current_round_number: 1,
            player_a_active_deck: [1, 2, 3].find((n) => n !== banForA),
            player_b_active_deck: [1, 2, 3].find((n) => n !== banForB),
          }).eq('id', matchId);
          revealed = true;
        }
      }
      return jsonResponse({ ok: true, commitHash, revealed });
    }

    if (action === 'set_initial_deck') {
      const num = Number(body.deckNumber);
      const { data: rds } = await supabase.from('game_rounds').select('id').eq('match_id', matchId);
      if (rds && rds.length > 0) return jsonResponse({ error: 'Partida 1 já começou.' }, 400);
      const { data: rev } = await supabase.from('ban_reveals').select('*').eq('match_id', matchId).eq('player_slot', oppSlot).single();
      if (rev?.banned_opponent_deck === num) return jsonResponse({ error: 'Este deck foi banido e não pode ser usado.' }, 403);
      await supabase.from('matches').update({ [mySlot === 'A' ? 'player_a_active_deck' : 'player_b_active_deck']: num }).eq('id', matchId);
      return jsonResponse({ ok: true });
    }

    if (action === 'submit_round_result') {
      const winnerSlot = body.winnerSlot as 'A' | 'B';
      if (winnerSlot !== 'A' && winnerSlot !== 'B') return jsonResponse({ error: 'Vencedor inválido.' }, 400);
      const { data: reveals } = await supabase.from('ban_reveals').select('*').eq('match_id', matchId);
      const banForA = reveals!.find((r) => r.player_slot === 'B')!.banned_opponent_deck;
      const banForB = reveals!.find((r) => r.player_slot === 'A')!.banned_opponent_deck;
      const availA = [1, 2, 3].filter((n) => n !== banForA);
      const availB = [1, 2, 3].filter((n) => n !== banForB);
      const usedA = activeMatch.player_a_active_deck || availA[0];
      const usedB = activeMatch.player_b_active_deck || availB[0];

      await supabase.from('game_rounds').upsert({
        match_id: matchId,
        round_number: activeMatch.current_round_number || 1,
        player_a_deck: usedA,
        player_b_deck: usedB,
        winner_slot: winnerSlot,
        recorded_by_slot: mySlot,
      }, { onConflict: 'match_id,round_number' });

      const scoreA = (activeMatch.score_a || 0) + (winnerSlot === 'A' ? 1 : 0);
      const scoreB = (activeMatch.score_b || 0) + (winnerSlot === 'B' ? 1 : 0);
      const nextA = winnerSlot === 'A' ? usedA : availA.find((d) => d !== usedA)!;
      const nextB = winnerSlot === 'B' ? usedB : availB.find((d) => d !== usedB)!;

      if (scoreA >= 2 || scoreB >= 2) {
        await advanceMatchWinner(supabase, activeMatch, scoreA >= 2 ? 'A' : 'B', scoreA, scoreB);
      } else {
        await supabase.from('matches').update({
          status: 'in_progress',
          score_a: scoreA,
          score_b: scoreB,
          current_round_number: Math.min(3, (activeMatch.current_round_number || 1) + 1),
          player_a_active_deck: nextA,
          player_b_active_deck: nextB,
        }).eq('id', matchId);
      }
      return jsonResponse({ ok: true, scoreA, scoreB, seriesComplete: scoreA >= 2 || scoreB >= 2 });
    }

    return jsonResponse({ error: 'Ação inválida.' }, 400);
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Erro interno.' }, 500);
  }
});
