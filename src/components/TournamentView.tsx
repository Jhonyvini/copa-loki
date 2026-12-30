import { useState } from 'react';
import { Check, Clock, Copy, Shield, Trophy } from 'lucide-react';
import { computeSwissStandingsClient } from '../lib/stats';
import { formatCountdown } from '../lib/supabase';
import { RichText } from './RichText';
import { MatchRow, Profile, Tournament } from '../lib/types';

interface Props {
  tournament: Tournament | null;
  matches: MatchRow[];
  approvedPlayers?: { user_id: string; nickname: string; entry_number: number }[];
  currentUser: Profile | null;
  onOpenProfile: (userId: string, nickname: string) => void;
  onOpenRoom: (matchId: string) => void;
}

function MatchCard({
  m,
  currentUser,
  onOpenProfile,
  onOpenRoom,
}: {
  m: MatchRow;
  currentUser: Profile | null;
  onOpenProfile: (userId: string, nickname: string) => void;
  onOpenRoom: (matchId: string) => void;
}) {
  const [copiedZap, setCopiedZap] = useState(false);
  const isAdmin = currentUser?.role === 'admin';
  const isParticipant =
    currentUser && (m.player_a_user_id === currentUser.user_id || m.player_b_user_id === currentUser.user_id);
  const readyMatch = Boolean(!m.is_bye && m.player_a_user_id && m.player_b_user_id);
  const canOpen = Boolean((isAdmin || isParticipant) && readyMatch);
  const finished = ['finished', 'walkover', 'bye'].includes(m.status);
  const cd = !finished && m.deadline_at ? formatCountdown(m.deadline_at) : null;

  const handleCopyZap = async () => {
    const label = m.round_label ? ` (${m.round_label})` : '';
    const msg = `*Mesa ${m.match_number}*${label}\n${m.player_a_name} x ${m.player_b_name}\nSala liberada em https://copaloki.com.br`;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedZap(true);
      setTimeout(() => setCopiedZap(false), 2000);
    } catch {
      window.prompt('Copie o aviso para o grupo do WhatsApp:', msg);
    }
  };

  return (
    <div className="w-60 shrink-0 rounded-xl border border-obsidian-600 bg-obsidian-950/95 p-3 shadow-lg">
      <div className="mb-2 flex items-center justify-between text-[10px] text-zinc-500">
        <span>#{m.match_number}</span>
        {cd ? (
          <span className={`inline-flex items-center gap-1 ${cd.expired ? 'text-red-400' : 'text-loki-400'}`}>
            <Clock className="h-3 w-3" /> {cd.label}
          </span>
        ) : (
          <span className="uppercase">{finished ? 'Encerrada' : 'Aguardando'}</span>
        )}
      </div>

      <div className="space-y-1.5">
        <div
          className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
            m.winner_slot === 'A' ? 'bg-loki-500/15 font-bold text-white' : 'bg-obsidian-900/70 text-zinc-300'
          }`}
        >
          <button
            disabled={!m.player_a_user_id}
            onClick={() => m.player_a_user_id && onOpenProfile(m.player_a_user_id, m.player_a_name)}
            className="truncate text-left hover:text-loki-400 disabled:hover:text-inherit"
          >
            {m.player_a_name}
          </button>
          <span className="ml-2 font-mono">{m.score_a}</span>
        </div>

        <div
          className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
            m.winner_slot === 'B' ? 'bg-loki-500/15 font-bold text-white' : 'bg-obsidian-900/70 text-zinc-300'
          }`}
        >
          <button
            disabled={!m.player_b_user_id}
            onClick={() => m.player_b_user_id && onOpenProfile(m.player_b_user_id, m.player_b_name)}
            className="truncate text-left hover:text-loki-400 disabled:hover:text-inherit"
          >
            {m.player_b_name}
          </button>
          <span className="ml-2 font-mono">{m.score_b}</span>
        </div>
      </div>

      {canOpen && (
        <button
          onClick={() => onOpenRoom(m.id)}
          className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-lg bg-obsidian-800 py-1.5 text-[11px] font-semibold text-loki-400 transition hover:bg-loki-500 hover:text-obsidian-950"
        >
          {isAdmin && !isParticipant && <Shield className="h-3 w-3" />}
          {isAdmin && !isParticipant ? 'Acompanhar Sala' : 'Abrir Sala'}
        </button>
      )}

      {isAdmin && readyMatch && !finished && (
        <button
          type="button"
          onClick={handleCopyZap}
          className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-lg border border-loki-500/40 bg-loki-500/10 py-1.5 text-[11px] font-semibold text-loki-300 transition hover:bg-loki-500/20"
        >
          {copiedZap ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copiedZap ? 'Aviso copiado!' : 'Avisar no Zap'}
        </button>
      )}
    </div>
  );
}

function BracketSection({
  title,
  matches,
  currentUser,
  onOpenProfile,
  onOpenRoom,
}: {
  title: string;
  matches: MatchRow[];
  approvedPlayers?: { user_id: string; nickname: string; entry_number: number }[];
  currentUser: Profile | null;
  onOpenProfile: (userId: string, nickname: string) => void;
  onOpenRoom: (matchId: string) => void;
}) {
  const byRound: Record<number, MatchRow[]> = {};
  for (const m of matches) {
    if (!byRound[m.round_idx]) byRound[m.round_idx] = [];
    byRound[m.round_idx].push(m);
  }
  const roundKeys = Object.keys(byRound)
    .map(Number)
    .sort((a, b) => a - b);

  if (roundKeys.length === 0) return null;

  return (
    <section className="rune-card rounded-2xl p-5">
      <h2 className="font-display text-lg font-bold text-white">{title}</h2>
      <div className="bracket-scroll mt-4 flex gap-6 overflow-x-auto pb-3">
        {roundKeys.map((rk) => {
          const list = byRound[rk].sort((a, b) => a.bracket_pos - b.bracket_pos);
          return (
            <div key={rk} className="flex shrink-0 flex-col justify-around gap-4">
              <div className="rounded-lg bg-obsidian-800 px-3 py-1 text-center text-[11px] font-bold uppercase tracking-wider text-loki-400">
                {list[0]?.round_label || `Rodada ${rk + 1}`}
              </div>
              <div className="flex flex-1 flex-col justify-around gap-4">
                {list.map((m) => (
                  <MatchCard
                    key={m.id}
                    m={m}
                    currentUser={currentUser}
                    onOpenProfile={onOpenProfile}
                    onOpenRoom={onOpenRoom}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function TournamentView({ tournament, matches, approvedPlayers = [], currentUser, onOpenProfile, onOpenRoom }: Props) {
  if (!tournament) {
    return (
      <div className="rune-card rounded-2xl p-8 text-center">
        <Trophy className="mx-auto h-10 w-10 text-zinc-600" />
        <h2 className="mt-3 font-display text-lg font-bold text-white">Nenhum torneio ativo no momento</h2>
        <p className="mt-1 text-xs text-zinc-400">Confira os torneios anteriores e o Ranking Geral na aba Histórico.</p>
      </div>
    );
  }

  const swissMatches = matches.filter((m) => m.stage === 'swiss');
  const koMatches = matches.filter((m) => m.stage === 'knockout');
  const playoffMatches = matches.filter((m) => m.stage === 'playoff');
  const swissStandings = computeSwissStandingsClient(swissMatches);

  const swissByRound: Record<number, MatchRow[]> = {};
  for (const m of swissMatches) {
    if (!swissByRound[m.round_idx]) swissByRound[m.round_idx] = [];
    swissByRound[m.round_idx].push(m);
  }
  const swissRoundKeys = Object.keys(swissByRound)
    .map(Number)
    .sort((a, b) => b - a);

  return (
    <div className="space-y-6">
      <div className="rune-card rounded-2xl p-5">
        <h1 className="font-display text-xl font-bold text-white sm:text-2xl">
          {tournament.name} {tournament.edition && <span className="text-loki-400">{tournament.edition}</span>}
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          {tournament.format === 'swiss'
            ? `Modo Suíço (${tournament.swiss_rounds} rodadas) • MD${tournament.best_of} • ${tournament.deck_count} deck(s)`
            : `Eliminação Simples • MD${tournament.best_of} • ${tournament.deck_count} deck(s)`}
          {' • '}Toque no nickname de qualquer jogador para ver o perfil.
        </p>
        {tournament.description && (
          <div className="mt-3 border-t border-obsidian-700 pt-3">
            <RichText text={tournament.description} />
          </div>
        )}
      </div>

      {tournament.phase === 'registration' && (
        <div className="rune-card space-y-4 rounded-2xl p-6">
          <p className="text-center text-sm text-zinc-300">
            As inscrições ainda estão abertas. O chaveamento/rodadas aparecerá aqui assim que o ADM iniciar o torneio.
          </p>
          {approvedPlayers.length > 0 && (
            <div className="border-t border-obsidian-700 pt-4">
              <h3 className="mb-2.5 text-center text-xs font-bold uppercase tracking-wider text-loki-400">
                Confirmados ({approvedPlayers.length})
              </h3>
              <div className="flex flex-wrap justify-center gap-2">
                {approvedPlayers.map((p, idx) => (
                  <button
                    key={`${p.user_id}-${p.entry_number}-${idx}`}
                    onClick={() => onOpenProfile(p.user_id, p.nickname)}
                    className="rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-1.5 text-xs font-semibold text-white hover:border-loki-500/60 hover:text-loki-400"
                  >
                    {p.nickname}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tournament.format === 'swiss' && swissMatches.length > 0 && (
        <>
          <section className="rune-card rounded-2xl p-5">
            <h2 className="font-display text-lg font-bold text-white">Classificação — Modo Suíço</h2>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Vitória 3 pts • Desempate: 1º Buchholz, 2º Saldo de Cubos, 3º Confronto Direto
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-obsidian-600 text-[10px] uppercase text-zinc-400">
                  <tr>
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-3">Jogador</th>
                    <th className="py-2 px-2 text-center">Pts</th>
                    <th className="py-2 px-2 text-center">V-E-D</th>
                    <th className="py-2 px-2 text-center">Buchholz</th>
                    <th className="py-2 px-2 text-center">Cubos</th>
                    <th className="py-2 pl-2 text-center">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-obsidian-700/70">
                  {swissStandings.map((s, i) => (
                    <tr key={s.user_id} className="hover:bg-obsidian-900/50">
                      <td className="py-2.5 pr-2 font-bold text-zinc-400">{i + 1}</td>
                      <td className="py-2.5 pr-3">
                        <button
                          onClick={() => onOpenProfile(s.user_id, s.nickname)}
                          className="font-semibold text-white hover:text-loki-400"
                        >
                          {s.nickname}
                        </button>
                      </td>
                      <td className="py-2.5 px-2 text-center font-bold text-loki-400">{s.points}</td>
                      <td className="py-2.5 px-2 text-center text-zinc-300">
                        {s.wins}-{s.draws}-{s.losses}
                      </td>
                      <td className="py-2.5 px-2 text-center text-zinc-300">{s.buchholz}</td>
                      <td className="py-2.5 px-2 text-center text-zinc-400">
                        {s.cubesWon}/{s.cubesLost}
                      </td>
                      <td className="py-2.5 pl-2 text-center font-semibold text-white">
                        {s.cubeDiff > 0 ? `+${s.cubeDiff}` : s.cubeDiff}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {playoffMatches.length > 0 && (
            <BracketSection
              title="Mata-Mata (Playoffs)"
              matches={playoffMatches}
              currentUser={currentUser}
              onOpenProfile={onOpenProfile}
              onOpenRoom={onOpenRoom}
            />
          )}

          <div className="space-y-4">
            {swissRoundKeys.map((rk) => (
              <section key={rk} className="rune-card rounded-2xl p-5">
                <h3 className="font-display text-base font-bold text-loki-400">
                  {swissByRound[rk][0]?.round_label || `Rodada ${rk + 1}`}
                </h3>
                <div className="mt-3 flex flex-wrap gap-3">
                  {swissByRound[rk]
                    .sort((a, b) => a.bracket_pos - b.bracket_pos)
                    .map((m) => (
                      <MatchCard
                        key={m.id}
                        m={m}
                        currentUser={currentUser}
                        onOpenProfile={onOpenProfile}
                        onOpenRoom={onOpenRoom}
                      />
                    ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      {koMatches.length > 0 && (
        <BracketSection
          title="Chaveamento"
          matches={koMatches}
          currentUser={currentUser}
          onOpenProfile={onOpenProfile}
          onOpenRoom={onOpenRoom}
        />
      )}
    </div>
  );
}
