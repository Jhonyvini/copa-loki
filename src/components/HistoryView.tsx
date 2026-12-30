import { useState } from 'react';
import { ChevronDown, ChevronUp, Edit3, Trophy, X } from 'lucide-react';
import { callFn, formatDateTime } from '../lib/supabase';
import { MatchRow, OverallRankingRow, Profile, Tournament } from '../lib/types';

interface Props {
  initialTab?: 'tournaments' | 'ranking';
  tournaments: Tournament[];
  allMatches: MatchRow[];
  ranking: OverallRankingRow[];
  currentUser: Profile | null;
  onOpenProfile: (userId: string, nickname: string, avatarPath?: string | null) => void;
  onRefresh: () => void;
}

const SCORE_PRESETS: { label: string; a: number; b: number; draw?: boolean }[] = [
  { label: '2 - 0', a: 2, b: 0 },
  { label: '2 - 1', a: 2, b: 1 },
  { label: '1 - 0', a: 1, b: 0 },
  { label: '0 - 2', a: 0, b: 2 },
  { label: '1 - 2', a: 1, b: 2 },
  { label: '0 - 1', a: 0, b: 1 },
  { label: 'Empate', a: 1, b: 1, draw: true },
];

export default function HistoryView({
  initialTab = 'tournaments',
  tournaments,
  allMatches,
  ranking,
  currentUser,
  onOpenProfile,
  onRefresh,
}: Props) {
  const [tab, setTab] = useState<'tournaments' | 'ranking'>(initialTab);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<MatchRow | null>(null);
  const [scoreA, setScoreA] = useState(2);
  const [scoreB, setScoreB] = useState(0);
  const [cubesA, setCubesA] = useState(0);
  const [cubesB, setCubesB] = useState(0);
  const [isDraw, setIsDraw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const isAdmin = currentUser?.role === 'admin';
  const past = tournaments.filter((t) => t.status === 'archived' || t.status === 'cancelled');

  const openEdit = (m: MatchRow) => {
    setEditing(m);
    setScoreA(m.score_a);
    setScoreB(m.score_b);
    setCubesA(m.cubes_a_won);
    setCubesB(m.cubes_b_won);
    setIsDraw(Boolean(m.is_draw));
    setMsg('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setMsg('');
    try {
      await callFn('admin-action', {
        action: 'edit_match_result',
        matchId: editing.id,
        scoreA,
        scoreB,
        cubesA,
        cubesB,
        isDraw,
      });
      setEditing(null);
      onRefresh();
    } catch (err) {
      setMsg((err as Error).message || 'Erro ao salvar placar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex gap-2 rounded-2xl border border-obsidian-600 bg-obsidian-900 p-1.5">
        <button
          onClick={() => setTab('tournaments')}
          className={`flex-1 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
            tab === 'tournaments' ? 'bg-loki-500 text-obsidian-950' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Torneios Anteriores
        </button>
        <button
          onClick={() => setTab('ranking')}
          className={`flex-1 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
            tab === 'ranking' ? 'bg-loki-500 text-obsidian-950' : 'text-zinc-400 hover:text-white'
          }`}
        >
          Ranking Geral
        </button>
      </div>

      {tab === 'tournaments' ? (
        <div className="space-y-3">
          {past.length === 0 ? (
            <div className="rune-card rounded-2xl p-8 text-center text-xs text-zinc-400">
              Nenhum torneio encerrado ainda.
            </div>
          ) : (
            past.map((t) => {
              const tMatches = allMatches.filter((m) => m.tournament_id === t.id && !m.is_bye);
              const isOpen = expandedId === t.id;
              return (
                <div key={t.id} className="rune-card rounded-2xl p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-base font-bold text-white">
                          {t.name} {t.edition && <span className="text-loki-400">{t.edition}</span>}
                        </h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            t.status === 'cancelled'
                              ? 'bg-red-950/60 text-red-300'
                              : 'bg-loki-500/15 text-loki-400'
                          }`}
                        >
                          {t.status === 'cancelled' ? 'Cancelado' : 'Encerrado'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {formatDateTime(t.finished_at || t.starts_at)} •{' '}
                        {t.format === 'swiss' ? 'Suíço' : 'Mata-Mata'}
                        {t.champion_nickname && (
                          <>
                            {' • '}
                            <span className="inline-flex items-center gap-1 font-semibold text-rune-gold">
                              <Trophy className="h-3 w-3" /> {t.champion_nickname}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <button
                      onClick={() => setExpandedId(isOpen ? null : t.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:border-loki-500/50 hover:text-white"
                    >
                      {isOpen ? 'Ocultar' : `Partidas (${tMatches.length})`}
                      {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="mt-4 space-y-2 border-t border-obsidian-700 pt-3">
                      {tMatches.map((m) => (
                        <div
                          key={m.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-obsidian-950/90 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="text-[10px] text-zinc-500">{m.round_label}</span>
                            <div className="font-semibold text-white">
                              <button
                                onClick={() => m.player_a_user_id && onOpenProfile(m.player_a_user_id, m.player_a_name)}
                                className="hover:text-loki-400"
                              >
                                {m.player_a_name}
                              </button>{' '}
                              <span className="text-loki-400">
                                {m.score_a} x {m.score_b}
                              </span>{' '}
                              <button
                                onClick={() => m.player_b_user_id && onOpenProfile(m.player_b_user_id, m.player_b_name)}
                                className="hover:text-loki-400"
                              >
                                {m.player_b_name}
                              </button>
                              <span className="ml-2 text-[10px] font-normal text-zinc-400">
                                (Cubos: {m.cubes_a_won} – {m.cubes_b_won})
                              </span>
                            </div>
                          </div>
                          {isAdmin && (
                            <button
                              onClick={() => openEdit(m)}
                              className="inline-flex items-center gap-1 rounded-lg bg-obsidian-800 px-2.5 py-1 text-[11px] font-semibold text-rune-gold hover:bg-rune-gold/20"
                            >
                              <Edit3 className="h-3 w-3" /> Editar
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <section className="rune-card rounded-2xl p-4 sm:p-5">
          <div className="mb-3">
            <h2 className="font-display text-lg font-bold text-white">Ranking Geral • Copa Loki</h2>
            <p className="text-[11px] text-zinc-400">
              Ordenado por títulos e depois por aproveitamento em partidas.
            </p>
          </div>
          {ranking.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-400">Nenhum resultado registrado ainda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-obsidian-600 text-[10px] uppercase text-zinc-400">
                  <tr>
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-3">Jogador</th>
                    <th className="py-2 px-2 text-center">Títulos</th>
                    <th className="py-2 px-2 text-center">Torn.</th>
                    <th className="py-2 px-2 text-center">V</th>
                    <th className="py-2 px-2 text-center">D</th>
                    <th className="py-2 px-2 text-center">% Aprov.</th>
                    <th className="py-2 px-2 text-center">Cubos +</th>
                    <th className="py-2 px-2 text-center">Cubos -</th>
                    <th className="py-2 px-2 text-center">Saldo</th>
                    <th className="py-2 pl-2 text-center">% Cubos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-obsidian-700/70">
                  {ranking.map((r, i) => (
                    <tr key={r.user_id} className="hover:bg-obsidian-900/50">
                      <td className="py-2.5 pr-2 font-bold text-zinc-400">{i + 1}</td>
                      <td className="py-2.5 pr-3">
                        <button
                          onClick={() => onOpenProfile(r.user_id, r.nickname, r.avatar_path)}
                          className="font-semibold text-white hover:text-loki-400"
                        >
                          {r.nickname}
                        </button>
                      </td>
                      <td className="py-2.5 px-2 text-center font-bold text-rune-gold">{r.titles}</td>
                      <td className="py-2.5 px-2 text-center text-zinc-300">{r.tournamentsPlayed}</td>
                      <td className="py-2.5 px-2 text-center text-loki-400">{r.wins}</td>
                      <td className="py-2.5 px-2 text-center text-red-300">{r.losses}</td>
                      <td className="py-2.5 px-2 text-center font-semibold text-white">
                        {r.winRate.toFixed(1).replace('.', ',')}%
                      </td>
                      <td className="py-2.5 px-2 text-center text-loki-300">{r.cubesWon}</td>
                      <td className="py-2.5 px-2 text-center text-red-300">{r.cubesLost}</td>
                      <td className="py-2.5 px-2 text-center font-semibold text-white">
                        {r.cubeDiff > 0 ? `+${r.cubeDiff}` : r.cubeDiff}
                      </td>
                      <td className="py-2.5 pl-2 text-center text-zinc-300">
                        {r.cubeRate.toFixed(1).replace('.', ',')}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="rune-card relative w-full max-w-md rounded-2xl p-6">
            <button
              onClick={() => setEditing(null)}
              className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-400 hover:bg-obsidian-700 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-lg font-bold text-white">Editar Placar</h3>
            <p className="mt-1 text-xs text-zinc-400">
              {editing.player_a_name} vs {editing.player_b_name}
            </p>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {SCORE_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setScoreA(p.a);
                    setScoreB(p.b);
                    setIsDraw(Boolean(p.draw));
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    scoreA === p.a && scoreB === p.b && isDraw === Boolean(p.draw)
                      ? 'bg-loki-500 text-obsidian-950'
                      : 'bg-obsidian-950 text-zinc-300 border border-obsidian-600'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Cubos ganhos ({editing.player_a_name})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={cubesA}
                    onChange={(e) => setCubesA(Number(e.target.value))}
                    className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Cubos ganhos ({editing.player_b_name})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={cubesB}
                    onChange={(e) => setCubesB(Number(e.target.value))}
                    className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              {msg && <p className="text-xs text-red-300">{msg}</p>}

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl bg-loki-500 py-2.5 text-sm font-bold text-obsidian-950 hover:bg-loki-400 disabled:opacity-50"
              >
                {saving ? 'Salvando...' : 'Salvar e Recalcular Ranking'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
