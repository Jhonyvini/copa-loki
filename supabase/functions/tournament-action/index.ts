import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, generateNonce, jsonResponse, sha256Hex } from '../_shared/crypto.ts';

function defaultDeadline(): string {
  return new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
}

async function advanceKnockoutWinner(supabase: any, match: any, winnerSlot: 'A' | 'B') {
  const loserSlot: 'A' | 'B' = winnerSlot === 'A' ? 'B' : 'A';
  const sendToMatch = async (targetId: string | null, targetSlot: 'A' | 'B' | null, uId: string | null, uName: string) => {
    if (!targetId || !targetSlot) return;
    const fields = targetSlot === 'A'
      ? { player_a_user_id: uId, player_a_name: uName }
      : { player_b_user_id: uId, player_b_name: uName };
    const { data: nextMatch } = await supabase.from('matches').update(fields).eq('id', targetId).select('*').single();
    if (nextMatch && nextMatch.player_a_user_id && nextMatch.player_b_user_id && nextMatch.status === 'pending_opponent') {
      await supabase.from('matches').update({ status: 'waiting_decks', deadline_at: defaultDeadline() }).eq('id', nextMatch.id);
    }
  };

  await sendToMatch(
    match.next_match_id,
    match.next_slot,
    winnerSlot === 'A' ? match.player_a_user_id : match.player_b_user_id,
    winnerSlot === 'A' ? match.player_a_name : match.player_b_name
  );
  await sendToMatch(
    match.loser_next_match_id,
    match.loser_next_slot,
    loserSlot === 'A' ? match.player_a_user_id : match.player_b_user_id,
    loserSlot === 'A' ? match.player_a_name : match.player_b_name
  );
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
    if (!user) return jsonResponse({ error: 'Faça login para continuar.' }, 401);

    const supabase = createClient(supabaseUrl, serviceKey);
    const { data: profile } = await supabase
      .from('profiles')
      .select('user_id, nickname, role')
      .eq('user_id', user.id)
      .single();

    if (!profile) return jsonResponse({ error: 'Perfil não encontrado.' }, 404);
    const isAdmin = profile.role === 'admin';

    const body = await req.json();
    const { action } = body;

    // ------------------------------------------------------------------
    // INSCRIÇÃO COM COMPROVANTE PIX (imagem ou PDF, max 5 MB)
    // ------------------------------------------------------------------
    if (action === 'get_receipt_upload_url') {
      const { tournamentId, mimeType, fileSize } = body;
      const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
      if (!allowed.includes(String(mimeType))) {
        return jsonResponse({ error: 'Envie imagem (JPG, PNG, WEBP) ou PDF.' }, 400);
      }
      if (Number(fileSize) > 5 * 1024 * 1024) {
        return jsonResponse({ error: 'Arquivo muito grande. Máximo permitido: 5 MB.' }, 400);
      }

      const { data: t } = await supabase.from('tournaments').select('*').eq('id', tournamentId).single();
      if (!t || !t.is_active || t.phase !== 'registration') {
        return jsonResponse({ error: 'Inscrições encerradas para este torneio.' }, 400);
      }

      const { count } = await supabase
        .from('tournament_registrations')
        .select('id', { count: 'exact', head: true })
        .eq('tournament_id', tournamentId)
        .in('status', ['pending', 'approved']);

      const maxPerPlayer = t.format === 'single_elim' ? Math.max(1, Number(t.max_entries_per_player || 1)) : 1;
      const { data: myRegs } = await supabase
        .from('tournament_registrations')
        .select('id, status, entry_number')
        .eq('tournament_id', tournamentId)
        .eq('user_id', user.id)
        .order('entry_number', { ascending: true });

      const activeMyRegs = (myRegs || []).filter((r: any) => r.status === 'pending' || r.status === 'approved');
      const rejectedReg = (myRegs || []).find((r: any) => r.status === 'rejected');

      if (!rejectedReg && (count || 0) >= t.max_players) {
        return jsonResponse({ error: 'Limite de vagas atingido.' }, 400);
      }
      if (!rejectedReg && activeMyRegs.length >= maxPerPlayer) {
        return jsonResponse({ error: maxPerPlayer === 1 ? 'Você já possui uma inscrição neste torneio.' : `Você já atingiu o limite de ${maxPerPlayer} inscrições neste torneio.` }, 409);
      }

      const ext = mimeType === 'application/pdf' ? 'pdf' : mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const path = `${tournamentId}/${user.id}/comprovante_${Date.now()}.${ext}`;
      const { data: up, error: upErr } = await supabase.storage.from('payment-receipts').createSignedUploadUrl(path);
      if (upErr || !up) return jsonResponse({ error: 'Erro ao preparar envio do comprovante.' }, 500);
      return jsonResponse({ ok: true, signedUrl: up.signedUrl, path });
    }

    if (action === 'submit_registration') {
      const { tournamentId, receiptPath, mimeType, fileSize } = body;
      if (!receiptPath || !String(receiptPath).startsWith(`${tournamentId}/${user.id}/`)) {
        return jsonResponse({ error: 'Anexe o comprovante de pagamento Pix antes de concluir.' }, 400);
      }

      const { data: t } = await supabase.from('tournaments').select('format, max_entries_per_player, max_players').eq('id', tournamentId).single();
      const maxPerPlayer = t?.format === 'single_elim' ? Math.max(1, Number(t?.max_entries_per_player || 1)) : 1;
      const requestedQty = Math.max(1, Math.min(maxPerPlayer, Math.floor(Number(body.quantity || 1))));

      const { data: myRegs } = await supabase
        .from('tournament_registrations')
        .select('id, status, entry_number')
        .eq('tournament_id', tournamentId)
        .eq('user_id', user.id)
        .order('entry_number', { ascending: true });

      const activeMyRegs = (myRegs || []).filter((r: any) => r.status === 'pending' || r.status === 'approved');
      const remainingForPlayer = Math.max(0, maxPerPlayer - activeMyRegs.length);
      if (remainingForPlayer <= 0) {
        return jsonResponse({ error: `Limite de ${maxPerPlayer} inscrição(ões) por jogador atingido.` }, 409);
      }

      const finalQty = Math.min(requestedQty, remainingForPlayer);
      const { count: totalTaken } = await supabase
        .from('tournament_registrations')
        .select('id', { count: 'exact', head: true })
        .eq('tournament_id', tournamentId)
        .in('status', ['pending', 'approved']);
      if ((totalTaken || 0) + finalQty > Number(t?.max_players || 64)) {
        return jsonResponse({ error: 'Não há vagas suficientes disponíveis para esta quantidade.' }, 400);
      }

      const rejectedRegs = (myRegs || []).filter((r: any) => r.status === 'rejected');
      let maxEntryNum = (myRegs || []).reduce((mx: number, r: any) => Math.max(mx, Number(r.entry_number || 1)), 0);
      const createdRegs: any[] = [];

      for (let i = 0; i < finalQty; i++) {
        const reuse = rejectedRegs[i];
        if (reuse) {
          const displayNick = Number(reuse.entry_number) > 1 ? `${profile.nickname} (${reuse.entry_number})` : profile.nickname;
          const res = await supabase
            .from('tournament_registrations')
            .update({
              nickname: displayNick,
              status: 'pending',
              receipt_storage_path: receiptPath,
              receipt_mime_type: String(mimeType || 'image/webp'),
              receipt_size_bytes: Number(fileSize || 0),
              reviewed_at: null,
              admin_note: null,
            })
            .eq('id', reuse.id)
            .select('*')
            .single();
          if (res.error) return jsonResponse({ error: res.error.message }, 500);
          createdRegs.push(res.data);
        } else {
          maxEntryNum += 1;
          const displayNick = maxEntryNum > 1 ? `${profile.nickname} (${maxEntryNum})` : profile.nickname;
          const res = await supabase
            .from('tournament_registrations')
            .insert({
              tournament_id: tournamentId,
              user_id: user.id,
              entry_number: maxEntryNum,
              nickname: displayNick,
              status: 'pending',
              receipt_storage_path: receiptPath,
              receipt_mime_type: String(mimeType || 'image/webp'),
              receipt_size_bytes: Number(fileSize || 0),
            })
            .select('*')
            .single();
          if (res.error) return jsonResponse({ error: res.error.message }, 500);
          createdRegs.push(res.data);
        }
      }

      return jsonResponse({ ok: true, registration: createdRegs[0], count: createdRegs.length });
    }

    // ------------------------------------------------------------------
    // SALA DA PARTIDA (SEM PIN — validado por conta autenticada!)
    // ------------------------------------------------------------------
    const matchId = String(body.matchId || '');
    if (!matchId) return jsonResponse({ error: 'Partida não informada.' }, 400);

    const { data: match } = await supabase.from('matches').select('*').eq('id', matchId).single();
    if (!match) return jsonResponse({ error: 'Partida não encontrada.' }, 404);

    const isPlayerA = match.player_a_user_id === user.id;
    const isPlayerB = match.player_b_user_id === user.id;
    if (!isPlayerA && !isPlayerB && !isAdmin) {
      return jsonResponse({ error: 'Apenas os dois jogadores desta partida e o ADM podem acessar esta sala.' }, 403);
    }

    const isSelfMatch = Boolean(match.player_a_user_id && match.player_b_user_id && match.player_a_user_id === match.player_b_user_id);
    const mySlot: 'A' | 'B' | 'ADMIN' = isPlayerA ? 'A' : isPlayerB ? 'B' : 'ADMIN';
    const oppSlot: 'A' | 'B' = mySlot === 'A' ? 'B' : 'A';
    const { data: tournament } = await supabase.from('tournaments').select('*').eq('id', match.tournament_id).single();
    const deckCount = tournament?.deck_count || 3;
    const banEnabled = Boolean(tournament?.ban_enabled) && deckCount >= 2;
    const isLockedRule = tournament?.deck_rule === 'locked';

    if (action === 'get_room_state') {
      const [{ data: matchDecks }, { data: lockedDecks }, { data: commits }, { data: reveals }, { data: rounds }, { data: messages }] = await Promise.all([
        supabase.from('match_decks').select('*').eq('match_id', matchId).order('deck_number'),
        supabase.from('player_locked_decks').select('*').eq('tournament_id', match.tournament_id).order('deck_number'),
        supabase.from('ban_commits').select('player_slot, commit_hash, committed_at').eq('match_id', matchId),
        supabase.from('ban_reveals').select('*').eq('match_id', matchId),
        supabase.from('game_rounds').select('*').eq('match_id', matchId).order('round_number'),
        supabase.from('match_messages').select('*').eq('match_id', matchId).order('created_at', { ascending: true }).limit(200),
      ]);

      // Para regra "locked", se o jogador já tem decks travados no torneio e não foram desbloqueados, exibe automaticamente
      const signDecks = async (rows: any[], canView: boolean) => {
        const out = [];
        for (const d of rows) {
          let signed_url: string | null = null;
          if (canView && d.storage_path && !d.cleaned_at) {
            const { data: s } = await supabase.storage.from('deck-images').createSignedUrl(d.storage_path, 900);
            signed_url = s?.signedUrl || null;
          }
          out.push({ ...d, has_image: Boolean(d.storage_path && !d.cleaned_at), signed_url });
        }
        return out;
      };

      const bothConfirmed = Boolean(match.player_a_decks_confirmed_at && match.player_b_decks_confirmed_at);
      const aRows = (matchDecks || []).filter((d) => d.player_slot === 'A');
      const bRows = (matchDecks || []).filter((d) => d.player_slot === 'B');
      const myLocked = mySlot !== 'ADMIN' ? (lockedDecks || []).filter((d) => d.user_id === user.id) : [];

      const roundsWithProof = [];
      for (const r of rounds || []) {
        let proof_signed_url: string | null = null;
        if (r.proof_storage_path) {
          const { data: s } = await supabase.storage.from('deck-images').createSignedUrl(r.proof_storage_path, 900);
          proof_signed_url = s?.signedUrl || null;
        }
        roundsWithProof.push({ ...r, proof_signed_url });
      }

      return jsonResponse({
        ok: true,
        mySlot,
        isAdmin,
        isSelfMatch,
        tournament,
        match,
        decksA: await signDecks(aRows, isAdmin || mySlot === 'A' || bothConfirmed),
        decksB: await signDecks(bRows, isAdmin || mySlot === 'B' || bothConfirmed),
        myLockedDecks: myLocked,
        commits: commits || [],
        reveals: reveals || [],
        rounds: roundsWithProof,
        messages: messages || [],
      });
    }

    if (action === 'send_message') {
      const text = String(body.body || '').trim();
      if (!text) return jsonResponse({ error: 'Digite uma mensagem.' }, 400);
      if (text.length > 500) return jsonResponse({ error: 'Máximo de 500 caracteres.' }, 400);
      const { error: mErr } = await supabase.from('match_messages').insert({
        match_id: matchId,
        sender_slot: mySlot,
        sender_name: isAdmin && !isPlayerA && !isPlayerB ? `Admin (${profile.nickname})` : profile.nickname,
        body: text,
      });
      if (mErr) return jsonResponse({ error: mErr.message }, 500);
      return jsonResponse({ ok: true });
    }

    if (action === 'get_deck_upload_url') {
      if (mySlot === 'ADMIN') return jsonResponse({ error: 'Apenas os jogadores enviam decks.' }, 403);
      const deckNum = Number(body.deckNumber);
      const mimeType = String(body.mimeType || 'image/webp');
      if (deckNum < 1 || deckNum > deckCount) return jsonResponse({ error: 'Número de deck inválido.' }, 400);
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) return jsonResponse({ error: 'Use JPG, PNG ou WEBP.' }, 400);

      const confirmedField = mySlot === 'A' ? 'player_a_decks_confirmed_at' : 'player_b_decks_confirmed_at';
      if (match[confirmedField]) {
        return jsonResponse({ error: 'Seus decks já estão travados nesta partida.' }, 403);
      }

      if (isLockedRule) {
        const { data: locked } = await supabase
          .from('player_locked_decks')
          .select('*')
          .eq('tournament_id', match.tournament_id)
          .eq('user_id', user.id)
          .eq('deck_number', deckNum)
          .maybeSingle();
        if (locked?.storage_path && !locked.unlocked_by_admin) {
          return jsonResponse({ error: 'Regra de decks travados: peça ao ADM para liberar a troca se registrou errado.' }, 403);
        }
      }

      const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const storagePath = `${matchId}/${mySlot}/deck_${deckNum}_${Date.now()}.${ext}`;
      const { data: up, error: upErr } = await supabase.storage.from('deck-images').createSignedUploadUrl(storagePath);
      if (upErr || !up) return jsonResponse({ error: 'Erro ao preparar upload.' }, 500);

      await supabase.from('match_decks').upsert({
        match_id: matchId,
        user_id: user.id,
        player_slot: mySlot,
        deck_number: deckNum,
        storage_path: storagePath,
        mime_type: mimeType,
        size_bytes: Number(body.fileSize || 0),
        confirmed: false,
        cleaned_at: null,
        uploaded_at: new Date().toISOString(),
      }, { onConflict: 'match_id,player_slot,deck_number' });

      if (isLockedRule) {
        await supabase.from('player_locked_decks').upsert({
          tournament_id: match.tournament_id,
          user_id: user.id,
          deck_number: deckNum,
          storage_path: storagePath,
          mime_type: mimeType,
          unlocked_by_admin: false,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'tournament_id,user_id,deck_number' });
      }

      return jsonResponse({ ok: true, signedUrl: up.signedUrl, path: storagePath });
    }

    if (action === 'use_locked_decks') {
      if (mySlot === 'ADMIN') return jsonResponse({ error: 'Apenas jogadores.' }, 403);
      const { data: locked } = await supabase
        .from('player_locked_decks')
        .select('*')
        .eq('tournament_id', match.tournament_id)
        .eq('user_id', user.id);

      if (!locked || locked.length < deckCount || locked.some((d) => !d.storage_path)) {
        return jsonResponse({ error: `Envie seus ${deckCount} baralho(s) antes.` }, 400);
      }

      for (const d of locked) {
        await supabase.from('match_decks').upsert({
          match_id: matchId,
          user_id: user.id,
          player_slot: mySlot,
          deck_number: d.deck_number,
          storage_path: d.storage_path,
          mime_type: d.mime_type || 'image/webp',
          confirmed: true,
          uploaded_at: new Date().toISOString(),
        }, { onConflict: 'match_id,player_slot,deck_number' });
      }

      const field = mySlot === 'A' ? 'player_a_decks_confirmed_at' : 'player_b_decks_confirmed_at';
      const oppConfirmed = mySlot === 'A' ? Boolean(match.player_b_decks_confirmed_at) : Boolean(match.player_a_decks_confirmed_at);
      const nextStatus = oppConfirmed ? (banEnabled ? 'waiting_bans' : 'bans_revealed') : 'waiting_decks';
      await supabase.from('matches').update({ [field]: new Date().toISOString(), status: nextStatus }).eq('id', matchId);
      return jsonResponse({ ok: true, bothReady: oppConfirmed });
    }

    if (action === 'confirm_decks') {
      if (mySlot === 'ADMIN') return jsonResponse({ error: 'Apenas jogadores.' }, 403);
      const { data: mine } = await supabase.from('match_decks').select('*').eq('match_id', matchId).eq('player_slot', mySlot);
      if (!mine || mine.length < deckCount || mine.some((d) => !d.storage_path)) {
        return jsonResponse({ error: `Envie seus ${deckCount} deck(s) antes de confirmar.` }, 400);
      }
      await supabase.from('match_decks').update({ confirmed: true }).eq('match_id', matchId).eq('player_slot', mySlot);
      const field = mySlot === 'A' ? 'player_a_decks_confirmed_at' : 'player_b_decks_confirmed_at';
      const oppConfirmed = mySlot === 'A' ? Boolean(match.player_b_decks_confirmed_at) : Boolean(match.player_a_decks_confirmed_at);
      const nextStatus = oppConfirmed ? (banEnabled ? 'waiting_bans' : 'bans_revealed') : 'waiting_decks';
      await supabase.from('matches').update({ [field]: new Date().toISOString(), status: nextStatus }).eq('id', matchId);
      return jsonResponse({ ok: true, bothReady: oppConfirmed });
    }

    if (action === 'submit_ban') {
      if (!banEnabled) return jsonResponse({ error: 'Banimento está desligado neste torneio.' }, 400);
      if (mySlot === 'ADMIN') return jsonResponse({ error: 'Apenas jogadores.' }, 403);
      const bannedDeck = Number(body.bannedDeckNumber);
      if (bannedDeck < 1 || bannedDeck > deckCount) return jsonResponse({ error: 'Deck inválido.' }, 400);
      if (!match.player_a_decks_confirmed_at || !match.player_b_decks_confirmed_at) {
        return jsonResponse({ error: 'Os dois jogadores precisam confirmar os decks antes do banimento.' }, 400);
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
          await supabase.from('matches').update({ status: 'bans_revealed', bans_revealed_at: now, current_round_number: 1 }).eq('id', matchId);
          revealed = true;
        }
      }
      return jsonResponse({ ok: true, commitHash, revealed });
    }

    if (action === 'get_round_proof_upload_url') {
      const mimeType = String(body.mimeType || 'image/webp');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) return jsonResponse({ error: 'Use JPG, PNG ou WEBP.' }, 400);
      const roundNum = match.current_round_number || 1;
      const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const storagePath = `${matchId}/proofs/round_${roundNum}_${Date.now()}.${ext}`;
      const { data: up, error: upErr } = await supabase.storage.from('deck-images').createSignedUploadUrl(storagePath);
      if (upErr || !up) return jsonResponse({ error: 'Erro ao preparar envio do print.' }, 500);
      return jsonResponse({ ok: true, signedUrl: up.signedUrl, path: storagePath });
    }

    if (action === 'submit_round_result') {
      if (mySlot === 'ADMIN') return jsonResponse({ error: 'Use o painel de edição do ADM.' }, 403);
      const winnerSlot = body.winnerSlot as 'A' | 'B';
      const cubes = Math.round(Number(body.cubes));
      const proofPath = typeof body.proofPath === 'string' && body.proofPath.startsWith(`${matchId}/proofs/`) ? body.proofPath : null;
      if (winnerSlot !== 'A' && winnerSlot !== 'B') return jsonResponse({ error: 'Vencedor inválido.' }, 400);
      if (!Number.isFinite(cubes) || cubes < 1 || cubes > 10) return jsonResponse({ error: 'Informe de 1 a 10 cubos.' }, 400);

      const roundNum = match.current_round_number || 1;
      const { data: existing } = await supabase.from('game_rounds').select('id, status').eq('match_id', matchId).eq('round_number', roundNum).maybeSingle();
      if (existing?.status === 'pending') return jsonResponse({ error: 'Já existe um resultado aguardando confirmação.' }, 409);

      await supabase.from('game_rounds').upsert({
        match_id: matchId,
        round_number: roundNum,
        winner_slot: winnerSlot,
        cubes,
        proof_storage_path: proofPath,
        status: 'pending',
        recorded_by_slot: mySlot,
        confirmed_by_slot: null,
        confirmed_at: null,
      }, { onConflict: 'match_id,round_number' });

      return jsonResponse({ ok: true, pending: true });
    }

    if (action === 'confirm_round_result') {
      if (mySlot === 'ADMIN') return jsonResponse({ error: 'Use o painel de edição do ADM.' }, 403);
      const roundNum = match.current_round_number || 1;
      const { data: pending } = await supabase.from('game_rounds').select('*').eq('match_id', matchId).eq('round_number', roundNum).eq('status', 'pending').maybeSingle();
      if (!pending) return jsonResponse({ error: 'Nenhum resultado pendente.' }, 404);
      if (pending.recorded_by_slot === mySlot) return jsonResponse({ error: 'Aguarde o adversário confirmar.' }, 403);

      await supabase.from('game_rounds').update({ status: 'confirmed', confirmed_by_slot: mySlot, confirmed_at: new Date().toISOString() }).eq('id', pending.id);

      const w = pending.winner_slot as 'A' | 'B';
      const targetWins = tournament?.best_of === 1 ? 1 : 2;
      const scoreA = (match.score_a || 0) + (w === 'A' ? 1 : 0);
      const scoreB = (match.score_b || 0) + (w === 'B' ? 1 : 0);
      const cubesA = (match.cubes_a_won || 0) + (w === 'A' ? (pending.cubes || 0) : 0);
      const cubesB = (match.cubes_b_won || 0) + (w === 'B' ? (pending.cubes || 0) : 0);

      if (scoreA >= targetWins || scoreB >= targetWins) {
        const winnerSlot: 'A' | 'B' = scoreA >= targetWins ? 'A' : 'B';
        await supabase.from('matches').update({
          status: 'finished',
          winner_slot: winnerSlot,
          score_a: scoreA,
          score_b: scoreB,
          cubes_a_won: cubesA,
          cubes_b_won: cubesB,
          finalized_at: new Date().toISOString(),
        }).eq('id', matchId);

        if (match.stage !== 'swiss') {
          await advanceKnockoutWinner(supabase, match, winnerSlot);
        }
      } else {
        await supabase.from('matches').update({
          status: 'in_progress',
          score_a: scoreA,
          score_b: scoreB,
          cubes_a_won: cubesA,
          cubes_b_won: cubesB,
          current_round_number: Math.min(3, roundNum + 1),
        }).eq('id', matchId);
      }

      return jsonResponse({ ok: true, scoreA, scoreB, seriesComplete: scoreA >= targetWins || scoreB >= targetWins });
    }

    if (action === 'cancel_round_result') {
      const roundNum = match.current_round_number || 1;
      const { data: pending } = await supabase.from('game_rounds').select('id, proof_storage_path').eq('match_id', matchId).eq('round_number', roundNum).eq('status', 'pending').maybeSingle();
      if (pending?.proof_storage_path) await supabase.storage.from('deck-images').remove([pending.proof_storage_path]);
      await supabase.from('game_rounds').delete().eq('match_id', matchId).eq('round_number', roundNum).eq('status', 'pending');
      return jsonResponse({ ok: true });
    }

    if (action === 'resolve_self_match') {
      if (!isSelfMatch) return jsonResponse({ error: 'Esta partida não é entre duas vagas do mesmo jogador.' }, 400);
      if (!isPlayerA && !isAdmin) return jsonResponse({ error: 'Sem permissão.' }, 403);
      const winnerSlot = body.winnerSlot as 'A' | 'B';
      if (winnerSlot !== 'A' && winnerSlot !== 'B') return jsonResponse({ error: 'Escolha qual vaga avança.' }, 400);

      const targetWins = tournament?.best_of === 1 ? 1 : 2;
      await supabase.from('matches').update({
        status: 'finished',
        winner_slot: winnerSlot,
        score_a: winnerSlot === 'A' ? targetWins : 0,
        score_b: winnerSlot === 'B' ? targetWins : 0,
        finalized_at: new Date().toISOString(),
      }).eq('id', matchId);

      if (match.stage !== 'swiss') {
        await advanceKnockoutWinner(supabase, match, winnerSlot);
      }
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Ação inválida.' }, 400);
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Erro interno.' }, 500);
  }
});
