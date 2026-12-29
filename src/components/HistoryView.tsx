import React, { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';

export const HistoryView: React.FC = () => {
  const [archived, setArchived] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [standings, setStandings] = useState<any[]>([]);

  useEffect(() => {
    supabase
      .from('tournaments')
      .select('*')
      .eq('status', 'archived')
      .order('finished_at', { ascending: false })
      .then(({ data }) => {
        const list = data || [];
        setArchived(list);
        if (list.length) setSelectedId(list[0].id);
      });
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    supabase
      .from('public_bracket_matches')
      .select('*')
      .eq('tournament_id', selectedId)
      .then(({ data }) => {
        const stats: Record<string, { name: string; w: number; l: number; mw: number; ml: number }> = {};
        const ensure = (n: string) => {
          if (!n || n === 'BYE') return null;
          if (!stats[n]) stats[n] = { name: n, w: 0, l: 0, mw: 0, ml: 0 };
          return stats[n];
        };
        for (const m of data || []) {
          if (!m.winner_slot || m.player_a_name === 'BYE' || m.player_b_name === 'BYE') continue;
          const a = ensure(m.player_a_name);
          const b = ensure(m.player_b_name);
          if (!a || !b) continue;
          a.mw += m.score_a || 0; a.ml += m.score_b || 0;
          b.mw += m.score_b || 0; b.ml += m.score_a || 0;
          if (m.winner_slot === 'A') { a.w++; b.l++; } else { b.w++; a.l++; }
        }
        setStandings(Object.values(stats).sort((x, y) => y.w - x.w || x.l - y.l));
      });
  }, [selectedId]);

  const sel = archived.find((a) => a.id === selectedId);

  return (
    <div className="space-y-4">
      <div className="rune-card rounded-2xl p-4">
        <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
          <Trophy className="w-5 h-5 text-rune-gold" /> Histórico de Torneios
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">Consulte edições anteriores, campeões e desempenho dos jogadores.</p>
      </div>

      {archived.length === 0 ? (
        <div className="rune-card rounded-2xl p-8 text-center text-sm text-zinc-400">
          Nenhum torneio finalizado ainda. Assim que o primeiro encerrar, ele aparecerá aqui automaticamente.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            {archived.map((t) => (
              <button
                key={t.id}
                onClick={() => setSelectedId(t.id)}
                className={`w-full text-left rounded-xl border p-3.5 transition ${sel?.id === t.id ? 'bg-loki-500/15 border-loki-400' : 'rune-card'}`}
              >
                <p className="font-bold text-sm text-white">{t.name} — <span className="text-loki-400">{t.edition}</span></p>
                <p className="text-xs text-rune-gold mt-1">🏆 {t.champion_name || '—'}</p>
              </button>
            ))}
          </div>
          <div className="md:col-span-2 rune-card rounded-2xl p-4 space-y-3">
            {sel && (
              <>
                <div className="border-b border-obsidian-700 pb-2">
                  <h3 className="font-display text-base font-bold text-white">{sel.name} — {sel.edition}</h3>
                  <p className="text-xs text-zinc-400">Campeão: <strong className="text-rune-gold">{sel.champion_name || '—'}</strong> • Vice: {sel.runner_up_name || '—'}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-zinc-400 border-b border-obsidian-700">
                      <tr><th className="py-2">Jogador</th><th className="py-2 text-center">V</th><th className="py-2 text-center">D</th><th className="py-2 text-center">G-P</th><th className="py-2 text-right">%</th></tr>
                    </thead>
                    <tbody className="divide-y divide-obsidian-800">
                      {standings.map((s) => {
                        const tot = s.w + s.l;
                        return (
                          <tr key={s.name}>
                            <td className="py-2.5 font-semibold text-white">{s.name}</td>
                            <td className="py-2.5 text-center text-loki-400 font-bold">{s.w}</td>
                            <td className="py-2.5 text-center text-red-400">{s.l}</td>
                            <td className="py-2.5 text-center text-zinc-300">{s.mw}-{s.ml}</td>
                            <td className="py-2.5 text-right">{tot ? Math.round((s.w / tot) * 100) : 0}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
