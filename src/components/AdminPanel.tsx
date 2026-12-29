import React, { useCallback, useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { Copy, KeyRound, LogOut, Shield, Trash2, Trophy } from 'lucide-react';
import { callFn, supabase } from '../lib/supabase';
import { BracketView } from './BracketView';

interface AdminPanelProps {
  onTournamentChanged: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ onTournamentChanged }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState<'create' | 'bracket' | 'pins' | 'players'>('create');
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

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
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
    </div>
  );
};
