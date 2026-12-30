import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  Clock,
  Lock,
  MessageSquare,
  Send,
  Shield,
  Bell,
  BellOff,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { callFn, formatCountdown } from '../lib/supabase';
import { optimizeDeckImage } from '../lib/imageOptimizer';
import { BanReveal, DeckRow, GameRound, MatchMessage, MatchRow, Tournament } from '../lib/types';

interface RoomState {
  mySlot: 'A' | 'B' | 'ADMIN';
  isAdmin?: boolean;
  isSelfMatch?: boolean;
  tournament: Tournament;
  match: MatchRow;
  decksA: DeckRow[];
  decksB: DeckRow[];
  myLockedDecks: { deck_number: number; storage_path: string | null; unlocked_by_admin: boolean }[];
  commits: { player_slot: 'A' | 'B'; commit_hash: string }[];
  reveals: BanReveal[];
  rounds: GameRound[];
  messages: MatchMessage[];
}

interface Props {
  matchId: string;
  onBack: () => void;
  onOpenProfile: (userId: string, nickname: string) => void;
  onRefreshParent: () => void;
}

const SCORE_PRESETS = [
  { label: '2-0', a: 2, b: 0 },
  { label: '2-1', a: 2, b: 1 },
  { label: '1-0', a: 1, b: 0 },
  { label: '0-2', a: 0, b: 2 },
  { label: '1-2', a: 1, b: 2 },
  { label: '0-1', a: 0, b: 1 },
  { label: 'Empate', a: 1, b: 1, draw: true },
];

export default function PlayerRoom({ matchId, onBack, onOpenProfile, onRefreshParent }: Props) {
  const [state, setState] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Registro de jogo (MD1/MD3)
  const [winnerSlot, setWinnerSlot] = useState<'A' | 'B'>('A');
  const [cubes, setCubes] = useState(2);
  const [selectedBanDeck, setSelectedBanDeck] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundRef = useRef(true);
  useEffect(() => { soundRef.current = soundEnabled; }, [soundEnabled]);
  const [alertBanner, setAlertBanner] = useState('');
  const prevMsgCount = useRef<number | null>(null);
  const prevPendingId = useRef<string | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);

  // Chat
  const [chatText, setChatText] = useState('');

  // Edição rápida ADM
  const [adminScoreA, setAdminScoreA] = useState(2);
  const [adminScoreB, setAdminScoreB] = useState(0);
  const [adminCubesA, setAdminCubesA] = useState(0);
  const [adminCubesB, setAdminCubesB] = useState(0);
  const [adminDraw, setAdminDraw] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const res = await callFn<RoomState>('tournament-action', {
        action: 'get_room_state',
        matchId,
      });
      // Alerta leve se chegou mensagem nova ou resultado pendente enquanto a sala está aberta
      const newMsgCount = (res.messages || []).length;
      const newPending = (res.rounds || []).find((r) => r.status === 'pending') || null;
      const playChime = () => {
        if (!soundRef.current) return;
        try {
          const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
          if (!AC) return;
          const ctx = new AC();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine'; osc.frequency.value = 660;
          gain.gain.value = 0.06;
          osc.connect(gain); gain.connect(ctx.destination);
          osc.start(); osc.stop(ctx.currentTime + 0.14);
        } catch { /* silêncio */ }
      };
      if (prevMsgCount.current !== null && newMsgCount > prevMsgCount.current) {
        const last = res.messages[newMsgCount - 1];
        if (last && last.sender_slot !== res.mySlot) {
          setAlertBanner(`Nova mensagem de ${last.sender_name}!`);
          playChime();
          setTimeout(() => setAlertBanner(''), 4500);
        }
      }
      if (newPending && newPending.id !== prevPendingId.current && newPending.recorded_by_slot !== res.mySlot) {
        setAlertBanner('Resultado enviado — aguardando sua confirmação!');
        playChime();
        setTimeout(() => setAlertBanner(''), 6000);
      }
      prevMsgCount.current = newMsgCount;
      prevPendingId.current = newPending?.id || null;

      setState(res);
      setAdminScoreA(res.match.score_a);
      setAdminScoreB(res.match.score_b);
      setAdminCubesA(res.match.cubes_a_won);
      setAdminCubesB(res.match.cubes_b_won);
      setAdminDraw(Boolean(res.match.is_draw));
      setError('');
    } catch (err) {
      setError((err as Error).message || 'Erro ao carregar sala.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    loadState();
    const t = setInterval(loadState, 12000);
    return () => clearInterval(t);
  }, [loadState]);

  const handleUploadDeck = async (deckNum: number, file: File) => {
    setBusy(true); setError(''); setInfo('');
    try {
      const opt = await optimizeDeckImage(file);
      const { signedUrl } = await callFn<{ signedUrl: string }>('tournament-action', {
        action: 'get_deck_upload_url',
        matchId,
        deckNumber: deckNum,
        mimeType: opt.mimeType,
        fileSize: opt.blob.size,
      });
      const put = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': opt.mimeType },
        body: opt.blob,
      });
      if (!put.ok) throw new Error('Falha ao enviar imagem do deck.');
      setInfo(`Deck ${deckNum} enviado!`);
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro no envio.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDecks = async () => {
    setBusy(true); setError(''); setInfo('');
    try {
      await callFn('tournament-action', { action: 'confirm_decks', matchId });
      setInfo('Decks confirmados!');
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro ao confirmar decks.');
    } finally {
      setBusy(false);
    }
  };

  const handleUseLockedDecks = async () => {
    setBusy(true); setError(''); setInfo('');
    try {
      await callFn('tournament-action', { action: 'use_locked_decks', matchId });
      setInfo('Decks travados carregados e confirmados!');
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro ao carregar decks travados.');
    } finally {
      setBusy(false);
    }
  };

  const handleBan = async (bannedDeckNumber: number) => {
    setBusy(true); setError(''); setInfo('');
    try {
      const res = await callFn<{ revealed: boolean }>('tournament-action', {
        action: 'submit_ban',
        matchId,
        bannedDeckNumber,
      });
      setSelectedBanDeck(null);
      setInfo(res.revealed ? 'Banimentos revelados!' : 'Banimento travado! Aguardando adversário.');
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro ao banir deck.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitRound = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setInfo('');
    try {
      let proofPath: string | null = null;
      if (proofFile) {
        const opt = await optimizeDeckImage(proofFile);
        const { signedUrl, path } = await callFn<{ signedUrl: string; path: string }>('tournament-action', {
          action: 'get_round_proof_upload_url',
          matchId,
          mimeType: opt.mimeType,
        });
        const put = await fetch(signedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': opt.mimeType },
          body: opt.blob,
        });
        if (put.ok) proofPath = path;
      }
      await callFn('tournament-action', {
        action: 'submit_round_result',
        matchId,
        winnerSlot,
        cubes,
        proofPath,
      });
      setProofFile(null);
      setInfo('Resultado enviado! Aguardando confirmação do adversário.');
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro ao registrar jogo.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRound = async () => {
    setBusy(true); setError(''); setInfo('');
    try {
      await callFn('tournament-action', { action: 'confirm_round_result', matchId });
      setInfo('Resultado confirmado!');
      await loadState();
      onRefreshParent();
    } catch (err) {
      setError((err as Error).message || 'Erro ao confirmar.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRound = async () => {
    setBusy(true); setError(''); setInfo('');
    try {
      await callFn('tournament-action', { action: 'cancel_round_result', matchId });
      setInfo('Registro cancelado. Você pode lançar novamente.');
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro ao cancelar.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    setBusy(true);
    try {
      await callFn('tournament-action', { action: 'send_message', matchId, body: chatText.trim() });
      setChatText('');
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro ao enviar mensagem.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminEditResult = async () => {
    setBusy(true); setError(''); setInfo('');
    try {
      await callFn('admin-action', {
        action: 'edit_match_result',
        matchId,
        scoreA: adminScoreA,
        scoreB: adminScoreB,
        cubesA: adminCubesA,
        cubesB: adminCubesB,
        isDraw: adminDraw,
      });
      setInfo('Placar atualizado pelo ADM!');
      await loadState();
      onRefreshParent();
    } catch (err) {
      setError((err as Error).message || 'Erro ao editar placar.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminDeadline = async (deltaHours: number) => {
    setBusy(true);
    try {
      await callFn('admin-action', { action: 'adjust_match_deadline', matchId, deltaHours });
      setInfo(`Prazo ajustado em ${deltaHours > 0 ? '+' : ''}${deltaHours}h.`);
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro ao ajustar prazo.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminUnlock = async (userId: string | null) => {
    if (!userId || !state) return;
    setBusy(true);
    try {
      await callFn('admin-action', {
        action: 'unlock_player_decks',
        tournamentId: state.tournament.id,
        userId,
        matchId,
      });
      setInfo('Troca de deck liberada para o jogador!');
      await loadState();
    } catch (err) {
      setError((err as Error).message || 'Erro ao liberar deck.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminWO = async (winnerSlot: 'A' | 'B') => {
    if (!state) return;
    const wName = winnerSlot === 'A' ? state.match.player_a_name : state.match.player_b_name;
    if (!confirm(`Aplicar W.O. dando vitória para "${wName}"?`)) return;
    setBusy(true); setError(''); setInfo('');
    try {
      await callFn('admin-action', { action: 'award_walkover', matchId, winnerSlot });
      setInfo(`W.O. aplicado! Vitória de ${wName}.`);
      await loadState();
      onRefreshParent();
    } catch (err) {
      setError((err as Error).message || 'Erro ao aplicar W.O.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveSelf = async (winnerSlot: 'A' | 'B') => {
    setBusy(true); setError(''); setInfo('');
    try {
      await callFn('tournament-action', { action: 'resolve_self_match', matchId, winnerSlot });
      setInfo('Vaga vencedora definida e avançada!');
      await loadState();
      onRefreshParent();
    } catch (err) {
      setError((err as Error).message || 'Erro ao definir vaga.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="rune-card rounded-2xl p-8 text-center text-sm text-zinc-400">Carregando sala...</div>;
  }

  if (!state) {
    return (
      <div className="rune-card rounded-2xl p-8 text-center">
        <p className="text-sm text-red-300">{error || 'Sala indisponível.'}</p>
        <button onClick={onBack} className="mt-4 rounded-xl bg-obsidian-800 px-4 py-2 text-xs font-bold text-white">
          Voltar
        </button>
      </div>
    );
  }

  const { mySlot, tournament, match, decksA, decksB, myLockedDecks, commits, reveals, rounds, messages } = state;
  const isAdmin = Boolean(state.isAdmin || mySlot === 'ADMIN');
  const isSelfMatch = Boolean(state.isSelfMatch || (match.player_a_user_id && match.player_b_user_id && match.player_a_user_id === match.player_b_user_id));
  const deckCount = tournament.deck_count || 3;
  const banEnabled = Boolean(tournament.ban_enabled) && deckCount >= 2;
  const myConfirmed = mySlot === 'A' ? Boolean(match.player_a_decks_confirmed_at) : mySlot === 'B' ? Boolean(match.player_b_decks_confirmed_at) : false;
  const bothConfirmed = Boolean(match.player_a_decks_confirmed_at && match.player_b_decks_confirmed_at);
  const myDecks = mySlot === 'A' ? decksA : decksB;
  const oppDecks = mySlot === 'A' ? decksB : decksA;
  const hasLockedReady =
    tournament.deck_rule === 'locked' &&
    mySlot !== 'ADMIN' &&
    myLockedDecks.length >= deckCount &&
    myLockedDecks.every((d) => Boolean(d.storage_path) && !d.unlocked_by_admin);

  const myCommit = commits.find((c) => c.player_slot === mySlot);
  const bannedOnA = reveals.find((r) => r.player_slot === 'B')?.banned_opponent_deck || null;
  const bannedOnB = reveals.find((r) => r.player_slot === 'A')?.banned_opponent_deck || null;
  const pendingRound = rounds.find((r) => r.status === 'pending');
  const cd = formatCountdown(match.deadline_at);
  const isFinished = ['finished', 'walkover', 'bye'].includes(match.status);
  const readyToPlay = (bothConfirmed && (!banEnabled || reveals.length === 2)) || match.status === 'bans_revealed' || match.status === 'in_progress';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-obsidian-600 bg-obsidian-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-loki-500/50"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className="rounded-xl border border-obsidian-600 bg-obsidian-900 p-2 text-zinc-300 hover:border-loki-500/50"
            title={soundEnabled ? 'Silenciar alertas' : 'Ativar alertas'}
          >
            {soundEnabled ? <Bell className="h-3.5 w-3.5 text-loki-400" /> : <BellOff className="h-3.5 w-3.5 text-zinc-500" />}
          </button>
          <div className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
          isFinished ? 'bg-obsidian-800 text-zinc-300' : cd.expired ? 'bg-red-950/60 text-red-300' : 'bg-loki-500/15 text-loki-400'
        }`}>
          <Clock className="h-3.5 w-3.5" /> {isFinished ? 'Partida encerrada' : cd.label}
          </div>
        </div>
      </div>

      {alertBanner && (
        <div className="flex items-center justify-between rounded-xl border border-loki-400/60 bg-loki-500/20 px-4 py-2.5 text-xs font-bold text-loki-200">
          <span>{alertBanner}</span>
          <button onClick={() => setAlertBanner('')} className="text-loki-300 hover:text-white"><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* PLACAR */}
      <section className="rune-card rounded-2xl p-5">
        <div className="text-center text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          {match.round_label} • MD{tournament.best_of} • {deckCount} deck(s)
          {banEnabled ? ' • Com Ban' : ' • Sem Ban'}
        </div>
        <div className="mt-3 flex items-center justify-center gap-4 sm:gap-8">
          <div className="flex-1 text-right">
            <button
              onClick={() => match.player_a_user_id && onOpenProfile(match.player_a_user_id, match.player_a_name)}
              className="font-display text-lg font-bold text-white hover:text-loki-400 sm:text-2xl"
            >
              {match.player_a_name}
            </button>
            <div className="text-[11px] text-zinc-400">Cubos: {match.cubes_a_won}</div>
          </div>
          <div className="rounded-2xl border border-loki-500/30 bg-obsidian-950 px-5 py-2 font-display text-2xl font-bold text-loki-400 sm:text-3xl">
            {match.score_a} – {match.score_b}
          </div>
          <div className="flex-1 text-left">
            <button
              onClick={() => match.player_b_user_id && onOpenProfile(match.player_b_user_id, match.player_b_name)}
              className="font-display text-lg font-bold text-white hover:text-loki-400 sm:text-2xl"
            >
              {match.player_b_name}
            </button>
            <div className="text-[11px] text-zinc-400">Cubos: {match.cubes_b_won}</div>
          </div>
        </div>

        {error && <div className="mt-3 rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">{error}</div>}
        {info && <div className="mt-3 rounded-xl border border-loki-500/40 bg-loki-500/15 px-3 py-2 text-xs text-loki-300">{info}</div>}
      </section>

      {/* CONFRONTO ENTRE DUAS VAGAS DO MESMO JOGADOR */}
      {isSelfMatch && !isFinished && (
        <section className="rune-card rounded-2xl border-loki-500/40 p-5 text-center">
          <h3 className="font-display text-base font-bold text-loki-400">
            Confronto entre suas próprias vagas
          </h3>
          <p className="mt-1 text-xs text-zinc-300">
            Não precisa enviar deck nem banimento. Escolha diretamente qual das suas duas inscrições avança:
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <button
              onClick={() => handleResolveSelf('A')}
              disabled={busy}
              className="rounded-xl bg-loki-500 py-3 text-sm font-bold text-obsidian-950 transition hover:bg-loki-400 disabled:opacity-50"
            >
              Avançar {match.player_a_name}
            </button>
            <button
              onClick={() => handleResolveSelf('B')}
              disabled={busy}
              className="rounded-xl bg-loki-500 py-3 text-sm font-bold text-obsidian-950 transition hover:bg-loki-400 disabled:opacity-50"
            >
              Avançar {match.player_b_name}
            </button>
          </div>
        </section>
      )}

      {/* PAINEL RÁPIDO ADM DENTRO DA SALA */}
      {isAdmin && (
        <section className="rune-card rounded-2xl border-rune-gold/40 p-5">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-rune-gold">
            <Shield className="h-4 w-4" /> Controles do ADM
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => handleAdminDeadline(-12)} disabled={busy} className="rounded-lg bg-obsidian-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-obsidian-700">-12h</button>
            <button onClick={() => handleAdminDeadline(12)} disabled={busy} className="rounded-lg bg-obsidian-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-obsidian-700">+12h</button>
            <button onClick={() => handleAdminDeadline(24)} disabled={busy} className="rounded-lg bg-obsidian-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-obsidian-700">+24h</button>
            {!isFinished && (
              <>
                <button onClick={() => handleAdminWO('A')} disabled={busy} className="rounded-lg bg-red-950/70 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-900">
                  W.O. → {match.player_a_name}
                </button>
                <button onClick={() => handleAdminWO('B')} disabled={busy} className="rounded-lg bg-red-950/70 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-900">
                  W.O. → {match.player_b_name}
                </button>
              </>
            )}
            {tournament.deck_rule === 'locked' && (
              <>
                <button onClick={() => handleAdminUnlock(match.player_a_user_id)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-amber-950/60 px-3 py-1.5 text-xs text-amber-200 hover:bg-amber-900/60">
                  <Unlock className="h-3.5 w-3.5" /> Liberar deck ({match.player_a_name})
                </button>
                <button onClick={() => handleAdminUnlock(match.player_b_user_id)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-amber-950/60 px-3 py-1.5 text-xs text-amber-200 hover:bg-amber-900/60">
                  <Unlock className="h-3.5 w-3.5" /> Liberar deck ({match.player_b_name})
                </button>
              </>
            )}
          </div>

          <div className="mt-4 border-t border-obsidian-700 pt-3">
            <div className="flex flex-wrap gap-1.5">
              {SCORE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => { setAdminScoreA(p.a); setAdminScoreB(p.b); setAdminDraw(Boolean(p.draw)); }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    adminScoreA === p.a && adminScoreB === p.b && adminDraw === Boolean(p.draw)
                      ? 'bg-rune-gold text-obsidian-950'
                      : 'border border-obsidian-600 bg-obsidian-950 text-zinc-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label className="text-[10px] text-zinc-400">Cubos ({match.player_a_name})</label>
                <input type="number" min={0} value={adminCubesA} onChange={(e) => setAdminCubesA(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-obsidian-600 bg-obsidian-950 px-2.5 py-1.5 text-xs text-white" />
              </div>
              <div>
                <label className="text-[10px] text-zinc-400">Cubos ({match.player_b_name})</label>
                <input type="number" min={0} value={adminCubesB} onChange={(e) => setAdminCubesB(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-obsidian-600 bg-obsidian-950 px-2.5 py-1.5 text-xs text-white" />
              </div>
              <button onClick={handleAdminEditResult} disabled={busy} className="col-span-2 self-end rounded-xl bg-rune-gold py-2 text-xs font-bold text-obsidian-950 hover:opacity-90 sm:col-span-1">
                Salvar Placar
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ENVIO DE DECKS (JOGADORES) */}
      {!isSelfMatch && mySlot !== 'ADMIN' && !myConfirmed && !isFinished && (
        <section className="rune-card rounded-2xl p-5">
          <h3 className="flex items-center gap-2 font-display text-base font-bold text-white">
            <Lock className="h-4 w-4 text-loki-400" /> Seus Baralhos ({deckCount})
          </h3>
          {tournament.deck_rule === 'locked' && (
            <p className="mt-1 text-xs text-amber-300">
              Regra de decks travados: os baralhos enviados na 1ª partida ficam valendo o torneio todo.
            </p>
          )}

          {hasLockedReady ? (
            <div className="mt-4">
              <button
                onClick={handleUseLockedDecks}
                disabled={busy}
                className="w-full rounded-xl bg-loki-500 py-3 text-sm font-bold text-obsidian-950 hover:bg-loki-400 disabled:opacity-50"
              >
                Usar meus baralhos registrados e confirmar
              </button>
            </div>
          ) : (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {Array.from({ length: deckCount }, (_, i) => i + 1).map((num) => {
                  const found = myDecks.find((d) => d.deck_number === num);
                  return (
                    <div key={num} className="rounded-xl border border-obsidian-600 bg-obsidian-950 p-3">
                      <div className="mb-2 flex items-center justify-between text-xs font-bold text-zinc-300">
                        <span>Deck {num}</span>
                        {found?.has_image && <span className="text-loki-400">Enviado</span>}
                      </div>
                      {found?.signed_url && (
                        <img src={found.signed_url} alt={`Deck ${num}`} onClick={() => setLightbox({ url: found.signed_url!, title: `Meu Deck ${num}` })} className="mb-2 h-32 w-full cursor-zoom-in rounded-lg object-cover transition hover:opacity-90" />
                      )}
                      <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-obsidian-800 py-2 text-xs font-semibold text-white hover:bg-obsidian-700">
                        <Upload className="h-3.5 w-3.5" /> {found?.has_image ? 'Trocar' : 'Enviar print'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadDeck(num, f);
                          }}
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
              <button
                onClick={handleConfirmDecks}
                disabled={busy || myDecks.filter((d) => d.has_image).length < deckCount}
                className="mt-4 w-full rounded-xl bg-loki-500 py-3 text-sm font-bold text-obsidian-950 hover:bg-loki-400 disabled:opacity-50"
              >
                Confirmar meus decks
              </button>
            </>
          )}
        </section>
      )}

      {/* BANIMENTO & DECKS DO ADVERSÁRIO */}
      {(bothConfirmed || isAdmin) && (decksA.length > 0 || decksB.length > 0) && (
        <section className="rune-card rounded-2xl p-5 space-y-5">
          {banEnabled && !isAdmin && !myCommit && bothConfirmed && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
              Escolha <strong>1 baralho do adversário</strong> abaixo para banir em segredo. Os dois bans serão revelados ao mesmo tempo!
            </div>
          )}

          {isAdmin ? (
            <div className="grid gap-5 lg:grid-cols-2">
              {[{ label: match.player_a_name, list: decksA, banned: bannedOnA }, { label: match.player_b_name, list: decksB, banned: bannedOnB }].map((side) => (
                <div key={side.label}>
                  <h4 className="mb-2 text-xs font-bold uppercase text-loki-400">Decks de {side.label}</h4>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {side.list.map((d) => (
                      <div key={d.id} className={`relative rounded-xl border p-1.5 ${side.banned === d.deck_number ? 'border-red-500 bg-red-950/40' : 'border-obsidian-600 bg-obsidian-950'}`}>
                        {d.signed_url ? (
                          <img src={d.signed_url} alt={`Deck ${d.deck_number}`} onClick={() => setLightbox({ url: d.signed_url!, title: `${side.label} — Deck ${d.deck_number}` })} className="h-28 w-full cursor-zoom-in rounded-lg object-cover transition hover:opacity-90" />
                        ) : (
                          <div className="flex h-28 items-center justify-center text-[10px] text-zinc-500">Sem imagem</div>
                        )}
                        <div className="mt-1 text-center text-[10px] font-bold text-zinc-300">
                          Deck {d.deck_number} {side.banned === d.deck_number && <span className="text-red-400">(BANIDO)</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase text-zinc-300">Decks do Adversário</h4>
                <div className="grid gap-3 sm:grid-cols-3">
                  {oppDecks.map((d) => {
                    const isBanned = (mySlot === 'A' ? bannedOnB : bannedOnA) === d.deck_number;
                    const isSelected = selectedBanDeck === d.deck_number;
                    return (
                      <div
                        key={d.id}
                        className={`rounded-xl border p-2 transition ${
                          isBanned
                            ? 'border-red-500 bg-red-950/40'
                            : isSelected
                              ? 'border-amber-400 bg-amber-950/30 ring-2 ring-amber-400/50'
                              : 'border-obsidian-600 bg-obsidian-950'
                        }`}
                      >
                        {d.signed_url && <img src={d.signed_url} alt={`Deck ${d.deck_number}`} onClick={() => setLightbox({ url: d.signed_url!, title: `Adversário — Deck ${d.deck_number}` })} className="h-36 w-full cursor-zoom-in rounded-lg object-cover transition hover:opacity-90" />}
                        <div className="mt-2 flex items-center justify-between">
                          <span className="text-xs font-bold text-white">Deck {d.deck_number}</span>
                          {isBanned && <span className="text-[10px] font-bold text-red-400">BANIDO POR VOCÊ</span>}
                        </div>
                        {banEnabled && !myCommit && bothConfirmed && (
                          <button
                            onClick={() => setSelectedBanDeck(d.deck_number)}
                            disabled={busy}
                            className={`mt-2 flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-bold transition ${
                              isSelected
                                ? 'bg-amber-400 text-obsidian-950'
                                : 'bg-red-600 text-white hover:bg-red-500'
                            }`}
                          >
                            <Ban className="h-3.5 w-3.5" /> {isSelected ? 'Selecionado' : 'Banir este'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {banEnabled && !myCommit && bothConfirmed && selectedBanDeck !== null && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/50 bg-red-950/40 p-3.5">
                    <p className="text-xs font-semibold text-red-100">
                      Confirmar banimento do <strong>Deck {selectedBanDeck}</strong> do adversário? Depois de confirmar não dá para trocar.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedBanDeck(null)}
                        disabled={busy}
                        className="rounded-lg bg-obsidian-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-obsidian-700"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBan(selectedBanDeck)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Confirmar Banimento
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* MEUS DECKS — mostra qual o adversário baniu! */}
              {myDecks.length > 0 && (
                <div className="border-t border-obsidian-700 pt-5">
                  <h4 className="mb-2 text-xs font-bold uppercase text-loki-400">Meus Decks</h4>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {myDecks.map((d) => {
                      const bannedByOpp = (mySlot === 'A' ? bannedOnA : bannedOnB) === d.deck_number;
                      return (
                        <div
                          key={d.id}
                          className={`rounded-xl border p-2 ${
                            bannedByOpp ? 'border-red-500 bg-red-950/45' : 'border-loki-500/35 bg-obsidian-950'
                          }`}
                        >
                          {d.signed_url && (
                            <img
                              src={d.signed_url}
                              alt={`Meu Deck ${d.deck_number}`}
                              onClick={() => setLightbox({ url: d.signed_url!, title: `Meu Deck ${d.deck_number}` })}
                              className={`h-36 w-full cursor-zoom-in rounded-lg object-cover transition hover:opacity-90 ${bannedByOpp ? 'opacity-55 grayscale' : ''}`}
                            />
                          )}
                          <div className="mt-2 flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-white">Deck {d.deck_number}</span>
                            {bannedByOpp ? (
                              <span className="rounded bg-red-600/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                BANIDO
                              </span>
                            ) : reveals.length === 2 ? (
                              <span className="rounded bg-loki-500/20 px-1.5 py-0.5 text-[10px] font-bold text-loki-400">
                                LIBERADO
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {banEnabled && myCommit && reveals.length < 2 && (
                <p className="text-xs text-amber-300">Seu banimento está travado! Aguardando o adversário banir.</p>
              )}
              {reveals.length === 2 && (
                <div className="rounded-xl border border-loki-500/30 bg-obsidian-950 p-3 text-xs text-zinc-300">
                  Banimentos revelados! Você pode escolher livremente qualquer um dos seus baralhos marcados como <strong>LIBERADO</strong> a cada jogo.
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* REGISTRO DE JOGOS (MD1/MD3, CUBOS 1-10, CONFIRMAÇÃO DUPLA) */}
      {readyToPlay && !isFinished && !isAdmin && (
        <section className="rune-card rounded-2xl p-5">
          <h3 className="font-display text-base font-bold text-white">
            Registrar Jogo {match.current_round_number || 1}
          </h3>

          {pendingRound ? (
            <div className="mt-3 rounded-xl border border-rune-gold/40 bg-obsidian-950 p-4 text-xs">
              <p className="font-bold text-white">
                Resultado pendente:{' '}
                <span className="text-loki-400">
                  {pendingRound.winner_slot === 'A' ? match.player_a_name : match.player_b_name}
                </span>{' '}
                venceu com <span className="text-rune-gold">{pendingRound.cubes} cubo(s)</span>.
              </p>
              {pendingRound.proof_signed_url && (
                <button type="button" onClick={() => setLightbox({ url: pendingRound.proof_signed_url!, title: `Print do Jogo ${pendingRound.round_number}` })} className="mt-2 inline-block text-loki-400 underline">
                  Ver print do resultado
                </button>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {pendingRound.recorded_by_slot !== mySlot && (
                  <button onClick={handleConfirmRound} disabled={busy} className="inline-flex items-center gap-1 rounded-xl bg-loki-500 px-4 py-2 font-bold text-obsidian-950 hover:bg-loki-400">
                    <Check className="h-4 w-4" /> Confirmar resultado
                  </button>
                )}
                <button onClick={handleCancelRound} disabled={busy} className="inline-flex items-center gap-1 rounded-xl bg-red-950/60 px-4 py-2 font-bold text-red-200 hover:bg-red-900/60">
                  <X className="h-4 w-4" /> Cancelar / Corrigir
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitRound} className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setWinnerSlot('A')}
                  className={`rounded-xl border py-2.5 text-xs font-bold ${
                    winnerSlot === 'A' ? 'border-loki-500 bg-loki-500/20 text-white' : 'border-obsidian-600 bg-obsidian-950 text-zinc-400'
                  }`}
                >
                  {match.player_a_name} venceu
                </button>
                <button
                  type="button"
                  onClick={() => setWinnerSlot('B')}
                  className={`rounded-xl border py-2.5 text-xs font-bold ${
                    winnerSlot === 'B' ? 'border-loki-500 bg-loki-500/20 text-white' : 'border-obsidian-600 bg-obsidian-950 text-zinc-400'
                  }`}
                >
                  {match.player_b_name} venceu
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-200">Quantidade de cubos</label>
                    <span className="rounded-full bg-loki-500/20 px-2.5 py-0.5 text-xs font-bold text-loki-400">
                      {cubes} {cubes === 1 ? 'cubo' : 'cubos'}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
                      const active = n === cubes;
                      return (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setCubes(n)}
                          className={`flex h-11 flex-col items-center justify-center rounded-xl border text-sm font-bold transition ${
                            active
                              ? 'border-loki-400 bg-loki-500 text-obsidian-950 shadow-lg shadow-loki-500/25 scale-[1.03]'
                              : 'border-obsidian-600 bg-obsidian-950 text-zinc-300 hover:border-loki-500/60 hover:text-white'
                          }`}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Print opcional</label>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                    className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-[11px] text-zinc-400"
                  />
                </div>
              </div>

              <button type="submit" disabled={busy} className="w-full rounded-xl bg-loki-500 py-2.5 text-sm font-bold text-obsidian-950 hover:bg-loki-400 disabled:opacity-50">
                Enviar resultado para confirmação
              </button>
            </form>
          )}
        </section>
      )}

      {/* HISTÓRICO DE JOGOS DA SÉRIE */}
      {rounds.filter((r) => r.status === 'confirmed').length > 0 && (
        <section className="rune-card rounded-2xl p-5">
          <h3 className="text-xs font-bold uppercase text-zinc-400">Jogos Confirmados</h3>
          <div className="mt-2 space-y-2">
            {rounds.filter((r) => r.status === 'confirmed').map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl bg-obsidian-950 px-3 py-2 text-xs">
                <span>
                  Jogo {r.round_number}: <strong className="text-loki-400">{r.winner_slot === 'A' ? match.player_a_name : match.player_b_name}</strong> ({r.cubes} cubos)
                </span>
                {r.proof_signed_url && (
                  <button type="button" onClick={() => setLightbox({ url: r.proof_signed_url!, title: `Print do Jogo ${r.round_number}` })} className="text-loki-400 underline">
                    Ver print
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* CHAT PRIVADO DA SALA */}
      <section className="rune-card rounded-2xl p-5">
        <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
          <MessageSquare className="h-4 w-4 text-loki-400" /> Chat Privado da Sala
        </h3>
        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto rounded-xl bg-obsidian-950 p-3">
          {messages.length === 0 ? (
            <p className="text-center text-xs text-zinc-500">Nenhuma mensagem ainda. Combine o horário aqui!</p>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-xl px-3 py-2 text-xs ${
                  msg.sender_slot === 'ADMIN'
                    ? 'border border-rune-gold/30 bg-rune-gold/10 text-amber-100'
                    : msg.sender_slot === mySlot
                      ? 'ml-6 bg-loki-500/20 text-white'
                      : 'mr-6 bg-obsidian-800 text-zinc-200'
                }`}
              >
                <div className="text-[10px] font-bold text-zinc-400">{msg.sender_name}</div>
                <div className="mt-0.5 break-words">{msg.body}</div>
              </div>
            ))
          )}
        </div>
        <form onSubmit={handleSendChat} className="mt-2.5 flex gap-2">
          <input
            type="text"
            maxLength={500}
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            placeholder="Escreva uma mensagem..."
            className="flex-1 rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-xs text-white outline-none focus:border-loki-500"
          />
          <button
            type="submit"
            disabled={busy || !chatText.trim()}
            className="inline-flex items-center gap-1 rounded-xl bg-loki-500 px-4 py-2 text-xs font-bold text-obsidian-950 hover:bg-loki-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </section>

      {/* VISUALIZADOR DE IMAGEM (LIGHTBOX) DENTRO DO SITE */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setLightbox(null)}
        >
          <div
            className="relative flex max-h-[92vh] w-full max-w-4xl flex-col items-center rounded-2xl border border-obsidian-600 bg-obsidian-950 p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex w-full items-center justify-between gap-2 px-1">
              <span className="truncate text-xs font-bold text-white sm:text-sm">{lightbox.title}</span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="rounded-lg bg-obsidian-800 p-1.5 text-zinc-200 hover:bg-obsidian-700"
                aria-label="Fechar imagem"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={lightbox.url}
              alt={lightbox.title}
              className="max-h-[80vh] w-auto max-w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
