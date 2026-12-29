import React, { useCallback, useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { Clock, Copy, Image as ImageIcon, KeyRound, LogOut, MessageSquare, Send, Shield, Trash2, Trophy, X } from 'lucide-react';
import { callFn, supabase } from '../lib/supabase';
import { BracketView } from './BracketView';

interface AdminPanelProps {
  onTournamentChanged: () => void;
}

function formatRemaining(deadlineIso: string | null | undefined, nowMs: number): { text: string; expired: boolean } | null {
  if (!deadlineIso) return null;
  const diff = new Date(deadlineIso).getTime() - nowMs;
  if (diff <= 0) return { text: 'Prazo encerrado', expired: true };
  const totalMin = Math.floor(diff / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return { text: `${hours}h ${String(mins).padStart(2, '0')}m`, expired: false };
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ onTournamentChanged }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState<'create' | 'bracket' | 'rooms' | 'pins' | 'players'>('create');
  const [tName, setTName] = useState('Copa Loki');
  const [tEdition, setTEdition] = useState('');
  const [playersText, setPlayersText] = useState('');
  const [activeT, setActiveT] = useState<any>(null);
  const [allTournaments, setAllTournaments] = useState<any[]>([]);
  const [matches, setMatches] = useState<any[]>([]);
  const [entries, setEntries] = useState<any[]>([]);
  const [allPlayersStats, setAllPlayersStats] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [swapPick, setSwapPick] = useState<{ matchId: string; slot: 'A' | 'B' } | null>(null);
  const [openRoom, setOpenRoom] = useState<any | null>(null);
  const [roomMessages, setRoomMessages] = useState<any[]>([]);
  const [roomRounds, setRoomRounds] = useState<any[]>([]);
  const [adminChat, setAdminChat] = useState('');
  const [zoom, setZoom] = useState<{ url: string; label: string } | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    const clk = setInterval(() => setNowMs(Date.now()), 30000);
    return () => { sub.subscription.unsubscribe(); clearInterval(clk); };
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    const { data: allTs } = await supabase.from('tournaments').select('*').order('created_at', { ascending: false });
    setAllTournaments(allTs || []);
    const cur = (allTs || []).find((t) => t.is_active) || null;
    setActiveT(cur);
    if (cur) {
      const [{ data: ms }, { data: es }] = await Promise.all([
        supabase.from('matches').select('*').eq('tournament_id', cur.id).order('match_number'),
        supabase.from('tournament_entries').select('*').eq('tournament_id', cur.id).order('display_name'),
      ]);
      setMatches(ms || []);
      setEntries(es || []);
    } else {
      setMatches([]);
      setEntries([]);
    }

    const arch = (allTs || []).filter((t) => t.status === 'archived');
    const archIds = arch.map((a) => a.id);
    if (archIds.length) {
      const { data: oldMs } = await supabase.from('public_bracket_matches').select('*').in('tournament_id', archIds);
      const map: Record<string, { name: string; w: number; l: number; titles: number }> = {};
      const ensure = (n: string) => {
        if (!n || n === 'BYE') return null;
        if (!map[n]) map[n] = { name: n, w: 0, l: 0, titles: 0 };
        return map[n];
      };
      for (const m of oldMs || []) {
        if (!m.winner_slot || m.player_a_name === 'BYE' || m.player_b_name === 'BYE') continue;
        const a = ensure(m.player_a_name), b = ensure(m.player_b_name);
        if (!a || !b) continue;
        if (m.winner_slot === 'A') { a.w++; b.l++; } else { b.w++; a.l++; }
      }
      for (const a of arch) if (a.champion_name && map[a.champion_name]) map[a.champion_name].titles++;
      setAllPlayersStats(Object.values(map).sort((x, y) => y.titles - x.titles || y.w - x.w));
    } else {
      setAllPlayersStats([]);
    }
  }, [session]);

  useEffect(() => { load(); }, [load]);

  const loadRoomDetails = useCallback(async (match: any) => {
    if (!session) return;
    const res = await callFn('admin-action', { action: 'get_match_admin_details', matchId: match.id }, { adminToken: session.access_token });
    setOpenRoom(match);
    setRoomMessages(res.messages || []);
    setRoomRounds(res.rounds || []);
  }, [session]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setErr(error.message);
  };

  const createBracket = async (shuffle: boolean) => {
    if (!session) return;
    setErr(null); setMsg(null); setBusy(true);
    try {
      const players = playersText.split('\n').map((s) => s.trim()).filter(Boolean);
      const res = await callFn('admin-action', { action: 'create_tournament_bracket', name: tName, edition: tEdition || 'Nova Edição', players, shuffle }, { adminToken: session.access_token });
      setMsg(`Torneio "${res.tournament.name} — ${res.tournament.edition}" criado com ${res.entriesCount} inscrições e PINs fixos gerados!`);
      await load();
      onTournamentChanged();
      setTab('pins');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const handleSwapClick = async (matchId: string, slot: 'A' | 'B') => {
    if (!session) return;
    if (!swapPick) {
      setSwapPick({ matchId, slot });
      setMsg('Agora toque no segundo jogador da 1ª fase para trocar as posições.');
      return;
    }
    try {
      await callFn('admin-action', { action: 'swap_round1_players', matchId1: swapPick.matchId, slot1: swapPick.slot, matchId2: matchId, slot2: slot }, { adminToken: session.access_token });
      setSwapPick(null);
      setMsg('Confronto trocado com sucesso!');
      await load();
      onTournamentChanged();
    } catch (e) { setErr((e as Error).message); }
  };

  const handleQuickFinalize = async (matchId: string, winnerSlot: 'A' | 'B') => {
    if (!session) return;
    try {
      await callFn('admin-action', { action: 'finalize_match', matchId, winnerSlot, scoreA: winnerSlot === 'A' ? 2 : 0, scoreB: winnerSlot === 'B' ? 2 : 0, isWo: false }, { adminToken: session.access_token });
      setMsg('Resultado salvo e vencedor avançado!');
      await load();
      onTournamentChanged();
    } catch (e) { setErr((e as Error).message); }
  };

  const adjustTime = async (matchId: string, deltaHours: number) => {
    if (!session) return;
    setErr(null);
    try {
      await callFn('admin-action', { action: 'adjust_match_deadline', matchId, deltaHours }, { adminToken: session.access_token });
      setMsg(`Prazo ajustado (${deltaHours > 0 ? `+${deltaHours}` : deltaHours}h)!`);
      await load();
    } catch (e) { setErr((e as Error).message); }
  };

  const sendAdminMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !openRoom || !adminChat.trim()) return;
    try {
      await callFn('admin-action', { action: 'admin_send_message', matchId: openRoom.id, body: adminChat.trim() }, { adminToken: session.access_token });
      setAdminChat('');
      await loadRoomDetails(openRoom);
    } catch (err2) { setErr((err2 as Error).message); }
  };

  const handleArchive = async () => {
    if (!session || !activeT) return;
    setBusy(true);
    try {
      await callFn('admin-action', { action: 'archive_tournament', tournamentId: activeT.id }, { adminToken: session.access_token });
      setMsg('Torneio encerrado e arquivado no Histórico!');
      await load();
      onTournamentChanged();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const handleDeleteTournament = async (t: any) => {
    if (!session) return;
    const ok = window.confirm(`Apagar permanentemente "${t.name} — ${t.edition}"? Isso remove também os confrontos e o registro do Histórico.`);
    if (!ok) return;
    setErr(null); setMsg(null); setBusy(true);
    try {
      await callFn('admin-action', { action: 'delete_tournament', tournamentId: t.id }, { adminToken: session.access_token });
      setMsg(`Torneio "${t.name} — ${t.edition}" apagado!`);
      await load();
      onTournamentChanged();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const copyPin = (e: any) => {
    const text = `🏆 *${activeT?.name} — ${activeT?.edition}*\nOlá, *${e.display_name}*!\n🔗 ${window.location.origin}\n🔑 Seu PIN fixo para o campeonato inteiro: *${e.pin_plain_for_admin}*\n\nEntre com este PIN em todas as rodadas — o site abre sua sala automaticamente!`;
    navigator.clipboard.writeText(text);
    setMsg(`PIN de ${e.display_name} copiado!`);
  };

  const regenPin = async (entryId: string) => {
    if (!session) return;
    const r = await callFn('admin-action', { action: 'regenerate_entry_pin', entryId }, { adminToken: session.access_token });
    setMsg(`Novo PIN gerado: ${r.newPin}`);
    await load();
  };

  if (!session) {
    return (
      <div className="max-w-sm mx-auto rune-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-loki-400" />
          <h2 className="font-display text-lg font-bold text-white">Login do Administrador</h2>
        </div>
        <form onSubmit={login} className="space-y-3">
          <input type="email" required placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl bg-obsidian-950 border border-obsidian-600 px-3.5 py-3 text-sm text-white" />
          <input type="password" required placeholder="Senha" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl bg-obsidian-950 border border-obsidian-600 px-3.5 py-3 text-sm text-white" />
          {err && <p className="text-xs text-red-400">{err}</p>}
          <button type="submit" className="w-full py-3 rounded-xl bg-loki-600 text-obsidian-950 font-bold text-sm">Entrar</button>
        </form>
      </div>
    );
  }

  const roomList = matches.filter((m) => m.room_code && m.player_a_name !== 'BYE' && m.player_b_name !== 'BYE');

  return (
    <div className="space-y-4">
      <div className="rune-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-white">Painel Admin</h2>
          <p className="text-xs text-zinc-400">{activeT ? `Ativo: ${activeT.name} — ${activeT.edition}` : 'Nenhum torneio ativo'}</p>
        </div>
        <button onClick={() => supabase.auth.signOut()} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-obsidian-700 text-xs text-zinc-300">
          <LogOut className="w-3.5 h-3.5" /> Sair
        </button>
      </div>

      {msg && <div className="rounded-xl bg-loki-500/10 border border-loki-500/40 p-3 text-xs text-loki-300">{msg}</div>}
      {err && <div className="rounded-xl bg-red-950/50 border border-red-500/40 p-3 text-xs text-red-200">{err}</div>}

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          ['create', 'Novo Torneio'],
          ['bracket', 'Torneio / Trocas'],
          ['rooms', `Salas (${roomList.length})`],
          ['pins', `PINs (${entries.length})`],
          ['players', 'Histórico Geral'],
        ].map(([id, label]) => (
          <button key={id} onClick={() => setTab(id as any)} className={`px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap border ${tab === id ? 'bg-loki-500 text-obsidian-950 border-loki-400' : 'bg-obsidian-900 text-zinc-300 border-obsidian-700'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'create' && (
        <div className="rune-card rounded-2xl p-4 space-y-3">
          <input value={tName} onChange={(e) => setTName(e.target.value)} placeholder="Nome do Torneio (ex: Copa Loki)" className="w-full rounded-xl bg-obsidian-950 border border-obsidian-600 px-3.5 py-2.5 text-sm text-white" />
          <input value={tEdition} onChange={(e) => setTEdition(e.target.value)} placeholder="Edição (ex: 13ª Edição, Especial...)" className="w-full rounded-xl bg-obsidian-950 border border-obsidian-600 px-3.5 py-2.5 text-sm text-white" />
          <textarea rows={9} value={playersText} onChange={(e) => setPlayersText(e.target.value)} placeholder="Cole até 32 nomes (1 por linha). Use 'Nome 2' para 2ª inscrição da mesma pessoa!" className="w-full rounded-xl bg-obsidian-950 border border-obsidian-600 p-3 text-xs font-mono text-white" />
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} onClick={() => createBracket(true)} className="flex-1 py-3 rounded-xl bg-loki-600 text-obsidian-950 font-bold text-xs">Sortear Torneio + Gerar PINs</button>
            <button disabled={busy} onClick={() => createBracket(false)} className="flex-1 py-3 rounded-xl bg-obsidian-800 border border-obsidian-600 text-xs font-bold">Manter Ordem Manual</button>
          </div>
          {activeT && (
            <button disabled={busy} onClick={handleArchive} className="w-full py-3 rounded-xl bg-rune-gold/20 border border-rune-gold/40 text-amber-200 font-bold text-xs flex items-center justify-center gap-1.5">
              <Trophy className="w-4 h-4" /> Encerrar e Salvar Torneio Atual no Histórico
            </button>
          )}
        </div>
      )}

      {tab === 'bracket' && (
        <BracketView tournament={activeT} matches={matches} isAdmin onSwapPlayers={handleSwapClick} onQuickFinalize={handleQuickFinalize} />
      )}

      {tab === 'rooms' && (
        <div className="space-y-3">
          {roomList.length === 0 ? (
            <div className="rune-card rounded-2xl p-6 text-center text-xs text-zinc-400">Nenhuma sala aberta no torneio atual.</div>
          ) : (
            roomList.map((m) => {
              const rem = formatRemaining(m.deadline_at, nowMs);
              const done = m.status === 'finished' || m.status === 'walkover';
              return (
                <div key={m.id} className="rune-card rounded-2xl p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-loki-400 mr-2">{m.room_code}</span>
                      <span className="text-zinc-400">{m.round_label}</span>
                      <p className="text-sm font-bold text-white mt-0.5">{m.player_a_name} ({m.score_a}) vs ({m.score_b}) {m.player_b_name}</p>
                    </div>
                    {!done && rem && (
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border ${rem.expired ? 'bg-red-950/50 border-red-500/40 text-red-300' : 'bg-obsidian-950 border-loki-500/30 text-loki-300'}`}>
                        <Clock className="w-3.5 h-3.5" /> {rem.text}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!done && (
                      <>
                        <button onClick={() => adjustTime(m.id, -12)} className="px-3 py-2 rounded-lg bg-obsidian-900 border border-obsidian-700 text-amber-200 font-semibold">-12h</button>
                        <button onClick={() => adjustTime(m.id, 12)} className="px-3 py-2 rounded-lg bg-obsidian-900 border border-obsidian-700 text-loki-300 font-semibold">+12h</button>
                        <button onClick={() => adjustTime(m.id, 24)} className="px-3 py-2 rounded-lg bg-obsidian-900 border border-obsidian-700 text-loki-300 font-semibold">+24h</button>
                      </>
                    )}
                    <button onClick={() => loadRoomDetails(m)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-loki-500/15 border border-loki-500/40 text-loki-300 font-semibold">
                      <MessageSquare className="w-3.5 h-3.5" /> Chat / Prints
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'pins' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {entries.map((e) => (
            <div key={e.id} className="rune-card rounded-xl p-3 flex items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold text-white">{e.display_name}</p>
                <p className="font-mono text-loki-400">PIN: {e.pin_plain_for_admin}</p>
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => copyPin(e)} className="p-2 rounded-lg bg-loki-500/15 text-loki-300" title="Copiar convite WhatsApp"><Copy className="w-4 h-4" /></button>
                <button onClick={() => regenPin(e.id)} className="p-2 rounded-lg bg-obsidian-800 text-amber-300" title="Regenerar PIN"><KeyRound className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'players' && (
        <div className="space-y-4">
          <div className="rune-card rounded-2xl p-4 space-y-2.5">
            <h3 className="font-display text-sm font-bold text-white">Gerenciar / Apagar Torneios</h3>
            {allTournaments.length === 0 ? (
              <p className="text-xs text-zinc-400">Nenhum torneio cadastrado ainda.</p>
            ) : (
              <div className="space-y-2">
                {allTournaments.map((t) => (
                  <div key={t.id} className="rounded-xl bg-obsidian-950 border border-obsidian-700 px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{t.name} — {t.edition}</p>
                      <p className="text-[11px] text-zinc-400">{t.is_active ? 'Ativo agora' : t.status === 'archived' ? 'Arquivado no Histórico' : 'Encerrado'}</p>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => handleDeleteTournament(t)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-red-950/60 border border-red-500/40 text-red-200 font-semibold shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Apagar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rune-card rounded-2xl p-4 overflow-x-auto">
            <h3 className="font-display text-sm font-bold text-white mb-2">Estatísticas Gerais dos Jogadores</h3>
            <table className="w-full text-xs text-left">
              <thead className="text-zinc-400 border-b border-obsidian-700">
                <tr><th className="py-2">Jogador</th><th className="py-2 text-center">Títulos 🏆</th><th className="py-2 text-center">V</th><th className="py-2 text-center">D</th></tr>
              </thead>
              <tbody className="divide-y divide-obsidian-800">
                {allPlayersStats.map((s) => (
                  <tr key={s.name}>
                    <td className="py-2.5 font-semibold text-white">{s.name}</td>
                    <td className="py-2.5 text-center text-rune-gold font-bold">{s.titles}</td>
                    <td className="py-2.5 text-center text-loki-400">{s.w}</td>
                    <td className="py-2.5 text-center text-red-400">{s.l}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {openRoom && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="rune-card rounded-2xl max-w-lg w-full max-h-[88vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-mono text-xs text-loki-400">{openRoom.room_code}</p>
                <h4 className="font-display text-base font-bold text-white">{openRoom.player_a_name} vs {openRoom.player_b_name}</h4>
              </div>
              <button onClick={() => setOpenRoom(null)} className="p-2 rounded-lg bg-zinc-800"><X className="w-4 h-4" /></button>
            </div>

            {roomRounds.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <p className="font-bold text-zinc-300">Resultados / Prints</p>
                {roomRounds.map((r: any) => (
                  <div key={r.id} className="rounded-lg bg-obsidian-950 border border-obsidian-800 px-3 py-2 flex items-center justify-between gap-2">
                    <span>P{r.round_number} — Venceu {r.winner_slot === 'A' ? openRoom.player_a_name : openRoom.player_b_name} • {r.cubes || 1} {((r.cubes || 1) === 1) ? 'cubo' : 'cubos'} ({r.status === 'pending' ? 'pendente' : 'confirmado'})</span>
                    {r.proof_signed_url && (
                      <button onClick={() => setZoom({ url: r.proof_signed_url, label: `Print P${r.round_number}` })} className="inline-flex items-center gap-1 text-loki-300 underline shrink-0">
                        <ImageIcon className="w-3.5 h-3.5" /> Print
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-bold text-zinc-300">Chat Privado da Sala</p>
              <div className="max-h-56 overflow-y-auto space-y-2 rounded-xl bg-obsidian-950/70 border border-obsidian-800 p-3">
                {roomMessages.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-3">Nenhuma mensagem nesta sala.</p>
                ) : (
                  roomMessages.map((m: any) => (
                    <div key={m.id} className={`flex flex-col ${m.sender_slot === 'ADMIN' ? 'items-end' : 'items-start'}`}>
                      <span className="text-[10px] text-zinc-400 mb-0.5">{m.sender_slot === 'ADMIN' ? `🛡️ ${m.sender_name}` : m.sender_name}</span>
                      <div className={`max-w-[85%] rounded-xl px-3 py-2 text-xs break-words ${m.sender_slot === 'ADMIN' ? 'bg-amber-950/60 border border-amber-500/40 text-amber-100' : 'bg-obsidian-800 text-zinc-100'}`}>
                        {m.body}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={sendAdminMessage} className="flex gap-2">
                <input
                  value={adminChat}
                  onChange={(e) => setAdminChat(e.target.value.slice(0, 500))}
                  placeholder="Responder como Admin..."
                  className="flex-1 rounded-xl bg-obsidian-950 border border-obsidian-600 px-3 py-2 text-xs text-white"
                />
                <button disabled={!adminChat.trim()} className="px-4 py-2 rounded-xl bg-loki-600 text-obsidian-950 font-bold text-xs">
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {zoom && (
        <div className="fixed inset-0 z-[60] bg-black/90 flex flex-col items-center justify-center p-4" onClick={() => setZoom(null)}>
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
