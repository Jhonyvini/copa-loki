import React, { useState } from 'react';
import { getBaseName } from '../lib/supabase';

interface BracketViewProps {
  tournament: any;
  matches: any[];
  isAdmin?: boolean;
  onSwapPlayers?: (matchId: string, slot: 'A' | 'B') => void;
  onQuickFinalize?: (matchId: string, winnerSlot: 'A' | 'B') => void;
}

export const BracketView: React.FC<BracketViewProps> = ({
  tournament,
  matches,
  isAdmin,
  onSwapPlayers,
  onQuickFinalize,
}) => {
  const totalRounds = tournament?.total_rounds || 1;
  const [mobileRound, setMobileRound] = useState(0);

  if (!tournament) {
    return (
      <div className="rune-card rounded-2xl p-8 text-center text-sm text-zinc-400">
        Nenhum campeonato ativo no momento.
      </div>
    );
  }

  const rounds: any[][] = [];
  for (let r = 0; r < totalRounds; r++) {
    rounds.push(matches.filter((m) => m.round_idx === r).sort((a, b) => a.bracket_pos - b.bracket_pos));
  }

  const renderCard = (m: any) => {
    const aWin = m.winner_slot === 'A';
    const bWin = m.winner_slot === 'B';
    const dupWarn = m.player_a_name && m.player_b_name && m.player_a_name !== 'BYE' && m.player_b_name !== 'BYE' &&
      getBaseName(m.player_a_name) === getBaseName(m.player_b_name);
    const canSwap = isAdmin && m.round_idx === 0 && !m.winner_slot && onSwapPlayers;

    return (
      <div key={m.id} className={`rounded-xl border overflow-hidden ${m.room_code && !m.winner_slot ? 'border-loki-500/35 bg-obsidian-900' : 'border-obsidian-700 bg-obsidian-950/90'}`}>
        <div className="flex items-center justify-between px-3 py-1.5 bg-obsidian-950 border-b border-obsidian-800 text-[11px]">
          <span className="text-zinc-400">#{m.match_number}{dupWarn && <span className="ml-1.5 text-amber-300 font-bold">⚠ 2x</span>}</span>
          <span className="font-mono font-bold text-loki-400">{m.room_code || 'Aguardando'}</span>
        </div>
        <div className={`flex items-center border-b border-obsidian-800 ${aWin ? 'bg-loki-500/15' : ''}`}>
          <button
            type="button"
            disabled={!canSwap}
            onClick={() => canSwap && onSwapPlayers!(m.id, 'A')}
            className={`flex-1 px-3 py-3 text-left text-sm sm:text-xs truncate ${aWin ? 'text-loki-300 font-bold' : m.player_a_name ? 'text-zinc-100' : 'text-zinc-600 italic'}`}
          >
            {m.player_a_name || 'A definir'}
          </button>
          <span className={`w-10 py-3 text-center text-sm sm:text-xs font-bold border-l border-obsidian-800 ${aWin ? 'text-loki-400' : 'text-zinc-400'}`}>
            {m.winner_slot || m.score_a || m.score_b ? m.score_a : '-'}
          </span>
        </div>
        <div className={`flex items-center ${bWin ? 'bg-loki-500/15' : ''}`}>
          <button
            type="button"
            disabled={!canSwap}
            onClick={() => canSwap && onSwapPlayers!(m.id, 'B')}
            className={`flex-1 px-3 py-3 text-left text-sm sm:text-xs truncate ${bWin ? 'text-loki-300 font-bold' : m.player_b_name ? 'text-zinc-100' : 'text-zinc-600 italic'}`}
          >
            {m.player_b_name || 'A definir'}
          </button>
          <span className={`w-10 py-3 text-center text-sm sm:text-xs font-bold border-l border-obsidian-800 ${bWin ? 'text-loki-400' : 'text-zinc-400'}`}>
            {m.winner_slot || m.score_a || m.score_b ? m.score_b : '-'}
          </span>
        </div>
        {isAdmin && m.player_a_name && m.player_b_name && m.player_a_name !== 'BYE' && m.player_b_name !== 'BYE' && !m.winner_slot && onQuickFinalize && (
          <div className="flex gap-1.5 p-2 bg-obsidian-950 border-t border-obsidian-800">
            <button onClick={() => onQuickFinalize(m.id, 'A')} className="flex-1 py-2 rounded-lg bg-emerald-950 text-emerald-300 text-xs font-bold">
              Vitória A (2x0)
            </button>
            <button onClick={() => onQuickFinalize(m.id, 'B')} className="flex-1 py-2 rounded-lg bg-emerald-950 text-emerald-300 text-xs font-bold">
              Vitória B (2x0)
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="rune-card rounded-2xl p-4">
        <h2 className="font-display text-lg font-bold text-white">
          {tournament.name} <span className="text-loki-400">— {tournament.edition}</span>
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          {tournament.bracket_size} vagas • {isAdmin ? 'Toque no nome de um jogador da 1ª fase para trocar' : 'Acompanhe os confrontos em tempo real'}
        </p>
      </div>

      {/* MOBILE: abas por rodada (perfeito no celular, sem zoom!) */}
      <div className="md:hidden space-y-3">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {rounds.map((rm, idx) => (
            <button
              key={idx}
              onClick={() => setMobileRound(idx)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition ${
                mobileRound === idx ? 'bg-loki-500 text-obsidian-950 border-loki-400' : 'bg-obsidian-900 text-zinc-300 border-obsidian-700'
              }`}
            >
              {rm[0]?.round_label || `Rodada ${idx + 1}`}
            </button>
          ))}
        </div>
        <div className="space-y-3">{(rounds[mobileRound] || []).map(renderCard)}</div>
      </div>

      {/* DESKTOP: chave horizontal estilo Challonge */}
      <div className="hidden md:block bracket-scroll overflow-x-auto pb-4">
        <div className="inline-flex gap-6 min-w-max items-stretch py-2">
          {rounds.map((rm, idx) => (
            <div key={idx} className="w-64 flex flex-col">
              <div className="text-center mb-3 px-2 py-2 rounded-lg bg-obsidian-800 border border-obsidian-600">
                <span className="font-display text-xs font-bold uppercase text-loki-400">
                  {rm[0]?.round_label || `Rodada ${idx + 1}`}
                </span>
              </div>
              <div className="flex-1 flex flex-col justify-around gap-3">{rm.map(renderCard)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
