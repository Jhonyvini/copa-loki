import React, { useCallback, useEffect, useState } from 'react';
import { Camera, CheckCircle2, Lock, LogOut, RefreshCw, ShieldAlert, Swords, X } from 'lucide-react';
import { callFn } from '../lib/supabase';
import { optimizeDeckImage } from '../lib/imageOptimizer';

interface PlayerRoomProps {
  token: string;
  onLogout: () => void;
}

export const PlayerRoom: React.FC<PlayerRoomProps> = ({ token, onLogout }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState<{ url: string; label: string } | null>(null);
  const [banChoice, setBanChoice] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await callFn('match-action', { action: 'get_state' }, { playerToken: token });
      setData(res);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, [load]);

  const upload = async (deckNum: number, file: File) => {
    setErr(null); setBusy(`u${deckNum}`);
    try {
      const { blob, mimeType } = await optimizeDeckImage(file);
      const { signedUrl } = await callFn('match-action', { action: 'get_upload_url', deckNumber: deckNum, mimeType, fileSize: blob.size }, { playerToken: token });
      const put = await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: blob });
      if (!put.ok) throw new Error('Falha ao enviar imagem.');
      setMsg(`Deck ${deckNum} enviado!`);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const confirmDecks = async () => {
    setErr(null); setBusy('confirm');
    try {
      const r = await callFn('match-action', { action: 'confirm_decks' }, { playerToken: token });
      setMsg(r.bothReady ? 'Os dois confirmaram! Escolha seu banimento secreto.' : 'Seus 3 decks foram travados! Aguardando adversário.');
      await load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };

  const submitBan = async () => {
    if (!banChoice) return;
    setErr(null); setBusy('ban');
    try {
      const r = await callFn('match-action', { action: 'submit_ban', bannedDeckNumber: banChoice }, { playerToken: token });
      setBanChoice(null);
      setMsg(r.revealed ? 'Banimentos revelados simultaneamente!' : 'Seu banimento secreto está travado! Aguardando o adversário.');
      await load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };

  const recordRound = async (winnerSlot: 'A' | 'B') => {
    setErr(null); setBusy('round');
    try {
      const r = await callFn('match-action', { action: 'submit_round_result', winnerSlot }, { playerToken: token });
      setMsg(r.seriesComplete ? 'Série finalizada! Avanço atualizado no chaveamento.' : `Placar ${r.scoreA}x${r.scoreB} — Vencedor mantém, perdedor troca!`);
      await load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };

  if (loading) return <div className="py-16 text-center text-sm text-zinc-400">Carregando sua partida...</div>;
  if (!data || data.noMatch) {
    return (
      <div className="rune-card rounded-2xl p-6 text-center space-y-3">
        <p className="text-sm text-zinc-200">{err || `Olá, ${data?.displayName || 'jogador'}! Você não possui confronto aberto no momento.`}</p>
        <button onClick={onLogout} className="px-4 py-2.5 rounded-xl border border-obsidian-600 text-xs text-zinc-200">Trocar PIN</button>
      </div>
    );
  }

  const { match, mySlot, myDecks, opponentDecks, commits, reveals, rounds } = data;
  const oppSlot: 'A' | 'B' = mySlot === 'A' ? 'B' : 'A';
  const myName = mySlot === 'A' ? match.player_a_name : match.player_b_name;
  const oppName = mySlot === 'A' ? match.player_b_name : match.player_a_name;
  const myConf = Boolean(mySlot === 'A' ? match.player_a_decks_confirmed_at : match.player_b_decks_confirmed_at);
  const oppConf = Boolean(mySlot === 'A' ? match.player_b_decks_confirmed_at : match.player_a_decks_confirmed_at);
  const bothConf = myConf && oppConf;
  const myCommit = (commits || []).find((c: any) => c.player_slot === mySlot);
  const myReveal = (reveals || []).find((r: any) => r.player_slot === mySlot);
  const oppReveal = (reveals || []).find((r: any) => r.player_slot === oppSlot);
  const revealed = Boolean(myReveal && oppReveal);
  const over = match.status === 'finished' || match.status === 'walkover' || match.score_a >= 2 || match.score_b >= 2;
  const uploadedCount = [1, 2, 3].filter((n) => (myDecks || []).some((d: any) => d.deck_number === n && d.has_image)).length;
  const myActive = mySlot === 'A' ? match.player_a_active_deck : match.player_b_active_deck;
  const oppActive = mySlot === 'A' ? match.player_b_active_deck : match.player_a_active_deck;

  return (
    <div className="space-y-4">
      <div className="rune-card rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold text-loki-400">{match.room_code}</span>
            <span className="text-[11px] text-zinc-400 truncate">{match.round_label}</span>
          </div>
          <p className="text-sm font-bold text-white truncate">{myName} ({mySlot === 'A' ? match.score_a : match.score_b}) vs ({mySlot === 'A' ? match.score_b : match.score_a}) {oppName}</p>
        </div>
        <div className="flex gap-1.5 shrink-0">
          <button onClick={load} className="p-2.5 rounded-xl bg-obsidian-900 border border-obsidian-700 text-zinc-300"><RefreshCw className="w-4 h-4" /></button>
          <button onClick={onLogout} className="p-2.5 rounded-xl bg-obsidian-900 border border-obsidian-700 text-zinc-300"><LogOut className="w-4 h-4" /></button>
        </div>
      </div>

      {err && <div className="rounded-xl bg-red-950/50 border border-red-500/40 p-3 text-xs text-red-200">{err}</div>}
      {msg && <div className="rounded-xl bg-loki-500/10 border border-loki-500/40 p-3 text-xs text-loki-300 flex gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /><span>{msg}</span></div>}

      {/* SEUS 3 DECKS */}
      <section className="rune-card rounded-2xl p-4 space-y-3">
        <h3 className="font-display text-base font-bold text-white">1. Seus 3 Decks</h3>
        <p className="text-xs text-zinc-400">Sem cartas repetidas • Arishem proibido</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[1, 2, 3].map((n) => {
            const d = (myDecks || []).find((x: any) => x.deck_number === n);
            const banned = oppReveal?.banned_opponent_deck === n;
            return (
              <div key={n} className={`rounded-xl border p-3 ${banned ? 'border-red-500/60 bg-red-950/20' : 'border-obsidian-600 bg-obsidian-950/70'}`}>
                <div className="flex justify-between mb-2">
                  <span className="text-xs font-bold">DECK {n}</span>
                  {banned && <span className="text-[10px] font-bold bg-red-600 text-white px-1.5 py-0.5 rounded">Banido</span>}
                </div>
                {d?.signed_url ? (
                  <img src={d.signed_url} alt={`Deck ${n}`} onClick={() => setZoom({ url: d.signed_url, label: `Deck ${n}` })} className={`w-full aspect-[4/3] object-cover rounded-lg mb-2 cursor-pointer ${banned ? 'grayscale opacity-45' : ''}`} />
                ) : (
                  <div className="w-full aspect-[4/3] rounded-lg border border-dashed border-obsidian-600 flex flex-col items-center justify-center text-xs text-zinc-500 mb-2">
                    <Camera className="w-5 h-5 mb-1 opacity-60" />{over ? 'Encerrado' : 'Sem imagem'}
                  </div>
                )}
                {!myConf && !over && (
                  <label className="block w-full text-center py-2.5 rounded-xl bg-loki-500/15 border border-loki-500/40 text-xs font-bold text-loki-300 cursor-pointer">
                    {busy === `u${n}` ? 'Enviando...' : d?.has_image ? 'Trocar imagem' : 'Foto ou Galeria'}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(n, f); e.target.value = ''; }} />
                  </label>
                )}
              </div>
            );
          })}
        </div>
        {!myConf && !over && (
          <button disabled={uploadedCount < 3 || Boolean(busy)} onClick={confirmDecks} className="w-full py-3.5 rounded-xl bg-loki-600 disabled:opacity-40 text-obsidian-950 font-bold text-sm">
            Confirmar e Travar 3 Decks ({uploadedCount}/3)
          </button>
        )}
      </section>

      {/* DECKS DO ADVERSÁRIO + BANIMENTO SECRETO */}
      {!bothConf ? (
        <section className="rune-card rounded-2xl p-5 text-center text-xs text-zinc-400">
          <Lock className="w-6 h-6 mx-auto mb-2 text-zinc-500" />
          Aguardando os dois jogadores confirmarem os 3 decks para liberar os banimentos.
        </section>
      ) : (
        <section className="rune-card rounded-2xl p-4 space-y-3">
          <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-loki-400" /> Decks de {oppName} {revealed ? '' : '— Banimento Secreto'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[1, 2, 3].map((n) => {
              const d = (opponentDecks || []).find((x: any) => x.deck_number === n);
              const banned = myReveal?.banned_opponent_deck === n;
              return (
                <div key={n} className={`rounded-xl border p-3 ${banned ? 'border-red-500/60 bg-red-950/20' : 'border-obsidian-600 bg-obsidian-950/70'}`}>
                  <div className="flex justify-between mb-2">
                    <span className="text-xs font-bold">DECK {n}</span>
                    {banned && <span className="text-[10px] font-bold bg-red-600 text-white px-1.5 py-0.5 rounded">Banido</span>}
                  </div>
                  {d?.signed_url ? (
                    <img src={d.signed_url} alt={`Rival Deck ${n}`} onClick={() => setZoom({ url: d.signed_url, label: `${oppName} — Deck ${n}` })} className={`w-full aspect-[4/3] object-cover rounded-lg mb-2 cursor-pointer ${banned ? 'grayscale opacity-45' : ''}`} />
                  ) : <div className="w-full aspect-[4/3] rounded-lg bg-zinc-900 mb-2" />}
                  {!myCommit && !over && (
                    <button onClick={() => setBanChoice(n)} className="w-full py-2.5 rounded-xl bg-red-950/40 hover:bg-red-600 border border-red-500/40 text-xs font-bold text-red-200">
                      Banir Deck {n}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {myCommit && !revealed && (
            <p className="text-xs text-amber-300 break-all">🔒 Seu banimento secreto está travado (SHA-256: <code className="text-zinc-300">{myCommit.commit_hash}</code>). Aguardando {oppName}.</p>
          )}
        </section>
      )}

      {/* ROTAÇÃO MD3 */}
      {revealed && (
        <section className="rune-card rounded-2xl p-4 space-y-3">
          <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
            <Swords className="w-4 h-4 text-loki-400" /> Rotação MD3
          </h3>
          <p className="text-xs text-zinc-400"><strong className="text-loki-400">Ganhou:</strong> continua. <strong className="text-amber-300">Perdeu:</strong> troca. Deck banido nunca entra.</p>
          {!over ? (
            <>
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="rounded-xl bg-obsidian-950 border border-loki-500/30 p-3">
                  <p className="text-[11px] text-zinc-400">Seu próximo deck</p>
                  <p className="font-display text-2xl font-bold text-loki-400">DECK {myActive}</p>
                </div>
                <div className="rounded-xl bg-obsidian-950 border border-obsidian-600 p-3">
                  <p className="text-[11px] text-zinc-400">Deck de {oppName}</p>
                  <p className="font-display text-2xl font-bold text-white">DECK {oppActive}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button disabled={Boolean(busy)} onClick={() => recordRound(mySlot)} className="py-3 rounded-xl bg-loki-600 text-obsidian-950 font-bold text-xs">Eu venci P{match.current_round_number}</button>
                <button disabled={Boolean(busy)} onClick={() => recordRound(oppSlot)} className="py-3 rounded-xl bg-obsidian-800 border border-obsidian-600 text-zinc-200 font-bold text-xs">{oppName} venceu</button>
              </div>
            </>
          ) : (
            <p className="text-xs font-bold text-loki-400">Confronto encerrado! Confira a próxima fase no Chaveamento.</p>
          )}
          {(rounds || []).length > 0 && (
            <div className="space-y-1 text-xs">
              {rounds.map((r: any) => (
                <div key={r.id} className="rounded-lg bg-obsidian-950 px-3 py-2 flex justify-between">
                  <span>P{r.round_number}: A (D{r.player_a_deck}) vs B (D{r.player_b_deck})</span>
                  <span className="text-loki-400 font-semibold">Venceu {r.winner_slot}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Modal Confirmação Ban */}
      {banChoice && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="rune-card rounded-2xl max-w-sm w-full p-5 space-y-4">
            <h4 className="font-display text-lg font-bold text-white">Confirmar banimento?</h4>
            <p className="text-xs text-zinc-300">Você vai banir secretamente o <strong className="text-red-400">DECK {banChoice}</strong> de {oppName}. Essa escolha não pode ser alterada.</p>
            <div className="flex gap-2">
              <button onClick={() => setBanChoice(null)} className="flex-1 py-2.5 rounded-xl border border-obsidian-600 text-xs">Voltar</button>
              <button onClick={submitBan} className="flex-1 py-2.5 rounded-xl bg-red-600 text-white font-bold text-xs">Confirmar e Travar</button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox */}
      {zoom && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4" onClick={() => setZoom(null)}>
          <div className="w-full max-w-3xl flex justify-between mb-2">
            <span className="text-sm font-semibold text-white">{zoom.label}</span>
            <button className="p-2 rounded-lg bg-zinc-800"><X className="w-4 h-4" /></button>
          </div>
          <img src={zoom.url} alt={zoom.label} className="max-h-[82vh] max-w-full rounded-xl object-contain" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
};
