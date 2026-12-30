import { useEffect, useState } from 'react';
import { Calendar, Check, Copy, FileText, Layers, ShieldCheck, Swords, Trophy, Upload, Users, X } from 'lucide-react';
import { callFn, formatBRL, formatDateTime, PIX_CPF } from '../lib/supabase';
import { computeSwissStandingsClient } from '../lib/stats';
import { RichText } from './RichText';
import { MatchRow, OverallRankingRow, Profile, Tournament, TournamentRegistration } from '../lib/types';

interface Props {
  activeTournament: Tournament | null;
  activeMatches: MatchRow[];
  myRegistrations: TournamentRegistration[];
  approvedCount: number;
  pendingCount: number;
  approvedPlayers: { user_id: string; nickname: string; entry_number: number }[];
  onOpenRules: () => void;
  lastArchived: Tournament | null;
  ranking: OverallRankingRow[];
  currentUser: Profile | null;
  onRequireLogin: () => void;
  onOpenProfile: (userId: string, nickname: string, avatarPath?: string | null) => void;
  onOpenRoom: (matchId: string) => void;
  onGoTournament: () => void;
  onGoRanking: () => void;
  onRefresh: () => void;
}

export default function HomeView({
  activeTournament,
  activeMatches,
  myRegistrations,
  approvedCount,
  pendingCount,
  approvedPlayers,
  onOpenRules,
  lastArchived,
  ranking,
  currentUser,
  onRequireLogin,
  onOpenProfile,
  onOpenRoom,
  onGoTournament,
  onGoRanking,
  onRefresh,
}: Props) {
  const [showPixModal, setShowPixModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleCopyPix = async () => {
    try {
      await navigator.clipboard.writeText(PIX_CPF);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleRegisterClick = () => {
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    setError('');
    setSuccessMsg('');
    setFile(null);
    setQuantity(1);
    setShowPixModal(true);
  };

  const handleSubmitReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTournament || !file) {
      setError('Anexe o comprovante (imagem ou PDF) para concluir a inscrição.');
      return;
    }
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setError('Formato inválido. Envie JPG, PNG, WEBP ou PDF.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Arquivo muito grande. Máximo permitido: 5 MB.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const { signedUrl, path } = await callFn<{ signedUrl: string; path: string }>('tournament-action', {
        action: 'get_receipt_upload_url',
        tournamentId: activeTournament.id,
        mimeType: file.type,
        fileSize: file.size,
      });

      const putRes = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!putRes.ok) throw new Error('Falha ao enviar o comprovante.');

      await callFn('tournament-action', {
        action: 'submit_registration',
        tournamentId: activeTournament.id,
        receiptPath: path,
        mimeType: file.type,
        fileSize: file.size,
        quantity,
      });

      setSuccessMsg('Inscrição enviada! Aguarde a aprovação do ADM.');
      onRefresh();
      setTimeout(() => setShowPixModal(false), 1200);
    } catch (err) {
      setError((err as Error).message || 'Erro ao enviar inscrição.');
    } finally {
      setSubmitting(false);
    }
  };

  const swissStandings =
    activeTournament?.format === 'swiss' ? computeSwissStandingsClient(activeMatches).slice(0, 6) : [];
  const liveMatches = activeMatches
    .filter((m) => ['waiting_decks', 'waiting_bans', 'bans_revealed', 'in_progress'].includes(m.status))
    .slice(0, 6);

  const canEnterMatch = (m: MatchRow) =>
    currentUser &&
    (currentUser.role === 'admin' ||
      m.player_a_user_id === currentUser.user_id ||
      m.player_b_user_id === currentUser.user_id);

  return (
    <div className="space-y-6">
      {activeTournament ? (
        <>
          {/* HERO DO TORNEIO ATIVO */}
          <section className="rune-card relative overflow-hidden rounded-3xl p-6 sm:p-8">
            <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-loki-500/15 blur-3xl" />

            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-loki-500/40 bg-loki-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-loki-400">
                Torneio Ativo
              </span>
              <span className="rounded-full border border-obsidian-600 bg-obsidian-950 px-3 py-1 text-[11px] font-semibold text-zinc-300">
                {activeTournament.phase === 'registration'
                  ? 'Inscrições Abertas'
                  : activeTournament.phase === 'swiss'
                    ? `Suíço • Rodada ${activeTournament.current_swiss_round}/${activeTournament.swiss_rounds}`
                    : 'Mata-Mata em Andamento'}
              </span>
            </div>

            <h1 className="mt-4 font-display text-2xl font-bold tracking-wide text-white sm:text-4xl">
              {activeTournament.name}
              {activeTournament.edition && (
                <span className="ml-2 text-loki-400">{activeTournament.edition}</span>
              )}
            </h1>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-obsidian-600 bg-obsidian-950/80 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Calendar className="h-3.5 w-3.5 text-loki-400" /> Data e hora
                </div>
                <div className="mt-1 text-xs font-bold text-white sm:text-sm">
                  {formatDateTime(activeTournament.starts_at)}
                </div>
              </div>

              <div className="rounded-2xl border border-obsidian-600 bg-obsidian-950/80 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Trophy className="h-3.5 w-3.5 text-rune-gold" /> Inscrição
                </div>
                <div className="mt-1 text-xs font-bold text-rune-gold sm:text-sm">
                  {activeTournament.entry_fee > 0 ? formatBRL(activeTournament.entry_fee) : 'Grátis'}
                </div>
              </div>

              <div className="rounded-2xl border border-obsidian-600 bg-obsidian-950/80 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Users className="h-3.5 w-3.5 text-loki-400" /> Vagas
                </div>
                <div className="mt-1 text-xs font-bold text-white sm:text-sm">
                  {approvedCount} / {activeTournament.max_players}
                  {pendingCount > 0 && (
                    <span className="ml-1 text-[10px] font-normal text-zinc-400">({pendingCount} pend.)</span>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-obsidian-600 bg-obsidian-950/80 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Layers className="h-3.5 w-3.5 text-loki-400" /> Formato
                </div>
                <div className="mt-1 text-xs font-bold text-white sm:text-sm">
                  {activeTournament.format === 'swiss' ? 'Modo Suíço' : 'Mata-Mata'} • MD{activeTournament.best_of}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-obsidian-950/80 px-2.5 py-1 border border-obsidian-700">
                <ShieldCheck className="h-3.5 w-3.5 text-loki-400" />
                {activeTournament.deck_count} {activeTournament.deck_count === 1 ? 'deck' : 'decks'}
                {activeTournament.deck_count >= 2 && (activeTournament.ban_enabled ? ' • Com banimento' : ' • Sem banimento')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-obsidian-950/80 px-2.5 py-1 border border-obsidian-700">
                {activeTournament.deck_rule === 'locked'
                  ? 'Mesmos decks o torneio todo'
                  : 'Troca livre de decks'}
              </span>
              {activeTournament.format === 'swiss' && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-obsidian-950/80 px-2.5 py-1 border border-obsidian-700">
                  {activeTournament.swiss_rounds} rodadas
                  {activeTournament.swiss_playoff_cut === 'none'
                    ? ' • Campeão pela tabela'
                    : ` • Cut ${activeTournament.swiss_playoff_cut.toUpperCase()}`}
                </span>
              )}
              {activeTournament.format === 'single_elim' && (activeTournament.max_entries_per_player || 1) > 1 && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-obsidian-950/80 px-2.5 py-1 border border-loki-500/30 text-loki-300">
                  Até {activeTournament.max_entries_per_player} vagas por jogador
                </span>
              )}
            </div>

            {(() => {
              const prizes = [
                { place: '1º Lugar', cash: Number(activeTournament.prize_1_cash || 0), extra: activeTournament.prize_1_extra || '', color: 'border-rune-gold/50 bg-rune-gold/10 text-rune-gold' },
                { place: '2º Lugar', cash: Number(activeTournament.prize_2_cash || 0), extra: activeTournament.prize_2_extra || '', color: 'border-zinc-400/40 bg-zinc-400/10 text-zinc-200' },
                { place: '3º Lugar', cash: Number(activeTournament.prize_3_cash || 0), extra: activeTournament.prize_3_extra || '', color: 'border-amber-600/40 bg-amber-700/15 text-amber-300' },
              ].filter((p) => p.cash > 0 || p.extra.trim().length > 0);
              return prizes.length > 0 ? (
                <div className="mt-5">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rune-gold">
                    <Trophy className="h-3.5 w-3.5" /> Premiação
                  </div>
                  <div className={`grid gap-2.5 ${prizes.length === 1 ? 'grid-cols-1' : prizes.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
                    {prizes.map((p) => (
                      <div key={p.place} className={`rounded-2xl border p-3.5 ${p.color}`}>
                        <div className="text-[11px] font-bold uppercase tracking-wider opacity-90">{p.place}</div>
                        <div className="mt-1 font-display text-base font-bold text-white">
                          {p.cash > 0 && <span>{formatBRL(p.cash)}</span>}
                          {p.cash > 0 && p.extra.trim() && <span className="mx-1 text-zinc-400">+</span>}
                          {p.extra.trim() && <span className="text-sm font-semibold">{p.extra.trim()}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null;
            })()}

            {activeTournament.has_third_place && (
              <div className="mt-3 text-xs font-semibold text-loki-300">
                • Com disputa de 3º lugar entre os perdedores das semifinais.
              </div>
            )}

            {activeTournament.description && (
              <div className="mt-4 rounded-2xl border border-obsidian-700 bg-obsidian-950/75 p-4">
                <RichText text={activeTournament.description} />
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {activeTournament.phase === 'registration' && (() => {
                const maxPerPlayer = activeTournament.format === 'single_elim' ? Math.max(1, Number(activeTournament.max_entries_per_player || 1)) : 1;
                const myApproved = myRegistrations.filter((r) => r.status === 'approved').length;
                const myPending = myRegistrations.filter((r) => r.status === 'pending').length;
                const myRejected = myRegistrations.some((r) => r.status === 'rejected');
                const usedCount = myApproved + myPending;
                const canBuyMore = usedCount < maxPerPlayer && (approvedCount + pendingCount) < activeTournament.max_players;
                return (
                  <>
                    {myApproved > 0 && (
                      <div className="inline-flex items-center gap-2 rounded-xl border border-loki-500/50 bg-loki-500/15 px-4 py-2.5 text-sm font-bold text-loki-400">
                        <Check className="h-4 w-4" /> {myApproved === 1 ? '1 vaga aprovada' : `${myApproved} vagas aprovadas`}
                      </div>
                    )}
                    {myPending > 0 && (
                      <div className="inline-flex items-center gap-2 rounded-xl border border-rune-gold/50 bg-rune-gold/10 px-4 py-2.5 text-sm font-bold text-rune-gold">
                        {myPending === 1 ? '1 vaga pendente' : `${myPending} vagas pendentes`}
                      </div>
                    )}
                    {canBuyMore && (
                      <button
                        onClick={handleRegisterClick}
                        className="rounded-xl bg-loki-500 px-6 py-3 text-sm font-bold text-obsidian-950 transition hover:bg-loki-400"
                      >
                        {usedCount > 0 ? 'Comprar outra vaga' : myRejected ? 'Reenviar Comprovante' : 'Registrar-se'}
                      </button>
                    )}
                  </>
                );
              })()}
              <button
                onClick={onGoTournament}
                className="rounded-xl border border-obsidian-600 bg-obsidian-900 px-5 py-3 text-sm font-semibold text-white transition hover:border-loki-500/50"
              >
                Ver Torneio
              </button>
              <button
                onClick={onOpenRules}
                className="rounded-xl border border-obsidian-600 bg-obsidian-950 px-4 py-3 text-sm font-semibold text-zinc-300 transition hover:border-loki-500/50 hover:text-white"
              >
                Regras
              </button>
            </div>
          </section>

          {activeTournament.phase === 'registration' && approvedPlayers.length > 0 && (
            <section className="rune-card rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                  <Users className="h-4 w-4 text-loki-400" /> Inscritos Confirmados ({approvedPlayers.length})
                </h2>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {approvedPlayers.map((p, idx) => (
                  <button
                    key={`${p.user_id}-${p.entry_number}-${idx}`}
                    onClick={() => onOpenProfile(p.user_id, p.nickname)}
                    className="rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-1.5 text-xs font-semibold text-white transition hover:border-loki-500/60 hover:text-loki-400"
                  >
                    {p.nickname}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* PARTIDAS ATUAIS & CLASSIFICAÇÃO DURANTE O TORNEIO */}
          {activeTournament.phase !== 'registration' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="rune-card rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                    <Swords className="h-4 w-4 text-loki-400" /> Partidas Atuais
                  </h2>
                  <button onClick={onGoTournament} className="text-xs font-semibold text-loki-400 hover:underline">
                    Ver todas
                  </button>
                </div>

                {liveMatches.length === 0 ? (
                  <p className="mt-4 text-xs text-zinc-400">Nenhuma partida em aberto no momento.</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {liveMatches.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-obsidian-600 bg-obsidian-950/90 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1 text-xs">
                          <span className="text-[10px] uppercase tracking-wider text-zinc-500">{m.round_label}</span>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold text-white">
                            <button
                              onClick={() => m.player_a_user_id && onOpenProfile(m.player_a_user_id, m.player_a_name)}
                              className="hover:text-loki-400"
                            >
                              {m.player_a_name}
                            </button>
                            <span className="text-zinc-500">
                              {m.score_a} x {m.score_b}
                            </span>
                            <button
                              onClick={() => m.player_b_user_id && onOpenProfile(m.player_b_user_id, m.player_b_name)}
                              className="hover:text-loki-400"
                            >
                              {m.player_b_name}
                            </button>
                          </div>
                        </div>
                        {canEnterMatch(m) && (
                          <button
                            onClick={() => onOpenRoom(m.id)}
                            className="shrink-0 rounded-lg bg-loki-500 px-3 py-1.5 text-[11px] font-bold text-obsidian-950 hover:bg-loki-400"
                          >
                            Entrar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {activeTournament.format === 'swiss' && (
                <section className="rune-card rounded-2xl p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                      <Trophy className="h-4 w-4 text-rune-gold" /> Classificação (Suíço)
                    </h2>
                    <button onClick={onGoTournament} className="text-xs font-semibold text-loki-400 hover:underline">
                      Tabela completa
                    </button>
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-obsidian-600 text-[10px] uppercase text-zinc-400">
                        <tr>
                          <th className="py-2 pr-2">#</th>
                          <th className="py-2 pr-2">Jogador</th>
                          <th className="py-2 px-1 text-center">Pts</th>
                          <th className="py-2 px-1 text-center">BH</th>
                          <th className="py-2 pl-1 text-center">Saldo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-obsidian-700/70">
                        {swissStandings.map((s, i) => (
                          <tr key={s.user_id}>
                            <td className="py-2 pr-2 font-bold text-zinc-400">{i + 1}</td>
                            <td className="py-2 pr-2">
                              <button
                                onClick={() => onOpenProfile(s.user_id, s.nickname)}
                                className="font-semibold text-white hover:text-loki-400"
                              >
                                {s.nickname}
                              </button>
                            </td>
                            <td className="py-2 px-1 text-center font-bold text-loki-400">{s.points}</td>
                            <td className="py-2 px-1 text-center text-zinc-300">{s.buchholz}</td>
                            <td className="py-2 pl-1 text-center text-zinc-300">
                              {s.cubeDiff > 0 ? `+${s.cubeDiff}` : s.cubeDiff}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      ) : (
        /* SEM TORNEIO ATIVO: ÚLTIMO CAMPEÃO + TOP 3 RANKING GERAL */
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rune-card rounded-3xl p-6 sm:p-8">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rune-gold/40 bg-rune-gold/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-rune-gold">
              Último Campeão
            </span>
            {lastArchived?.champion_nickname ? (
              <>
                <div className="mt-4 flex items-center gap-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-rune-gold/40 bg-obsidian-950">
                    <Trophy className="h-8 w-8 text-rune-gold" />
                  </div>
                  <div>
                    <button
                      onClick={() =>
                        lastArchived.champion_user_id &&
                        onOpenProfile(lastArchived.champion_user_id, lastArchived.champion_nickname!)
                      }
                      className="font-display text-2xl font-bold text-white hover:text-rune-gold sm:text-3xl"
                    >
                      {lastArchived.champion_nickname}
                    </button>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {lastArchived.name} {lastArchived.edition}
                    </p>
                  </div>
                </div>
                {lastArchived.runner_up_nickname && (
                  <p className="mt-4 text-xs text-zinc-400">
                    Vice-campeão: <span className="font-semibold text-zinc-200">{lastArchived.runner_up_nickname}</span>
                  </p>
                )}
              </>
            ) : (
              <div className="mt-4">
                <h2 className="font-display text-xl font-bold text-white">Nenhum torneio encerrado ainda</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Assim que o próximo torneio for aberto, ele aparecerá em destaque aqui.
                </p>
              </div>
            )}
          </section>

          <section className="rune-card rounded-3xl p-6 sm:p-8">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">Top 3 • Ranking Geral</h2>
              <button onClick={onGoRanking} className="text-xs font-semibold text-loki-400 hover:underline">
                Ver completo
              </button>
            </div>
            {ranking.length === 0 ? (
              <p className="mt-4 text-xs text-zinc-400">Sem partidas concluídas ainda.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {ranking.slice(0, 3).map((r, i) => (
                  <div
                    key={r.user_id}
                    className="flex items-center justify-between rounded-2xl border border-obsidian-600 bg-obsidian-950/90 px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-full font-display text-sm font-bold ${
                          i === 0
                            ? 'bg-rune-gold/20 text-rune-gold'
                            : i === 1
                              ? 'bg-zinc-300/15 text-zinc-200'
                              : 'bg-amber-700/20 text-amber-400'
                        }`}
                      >
                        {i + 1}º
                      </span>
                      <div>
                        <button
                          onClick={() => onOpenProfile(r.user_id, r.nickname, r.avatar_path)}
                          className="font-semibold text-white hover:text-loki-400"
                        >
                          {r.nickname}
                        </button>
                        <p className="text-[11px] text-zinc-400">
                          {r.titles} {r.titles === 1 ? 'título' : 'títulos'} • {r.wins}V – {r.losses}D
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-display text-sm font-bold text-loki-400">
                        {r.winRate.toFixed(1).replace('.', ',')}%
                      </div>
                      <div className="text-[10px] text-zinc-500">aprov.</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODAL DE INSCRIÇÃO PIX */}
      {showPixModal && activeTournament && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="rune-card relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl p-6">
            <button
              onClick={() => setShowPixModal(false)}
              className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-400 hover:bg-obsidian-700 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="font-display text-lg font-bold text-white">Inscrição • {activeTournament.name}</h3>
            <p className="mt-1 text-xs text-zinc-400">
              Faça o pagamento fora do site via Pix e anexe o comprovante abaixo.
            </p>

            {(() => {
              const maxPerPlayer = activeTournament.format === 'single_elim' ? Math.max(1, Number(activeTournament.max_entries_per_player || 1)) : 1;
              const usedByMe = myRegistrations.filter((r) => r.status === 'pending' || r.status === 'approved').length;
              const slotsLeft = Math.max(1, activeTournament.max_players - (approvedCount + pendingCount));
              const maxBuyNow = Math.max(1, Math.min(maxPerPlayer - usedByMe, slotsLeft));
              return maxBuyNow > 1 ? (
                <div className="mt-4">
                  <label className="mb-1.5 block text-xs font-semibold text-zinc-300">Quantas inscrições deseja comprar?</label>
                  <div className="grid grid-cols-4 gap-2">
                    {Array.from({ length: maxBuyNow }, (_, i) => i + 1).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setQuantity(q)}
                        className={`rounded-xl border py-2 text-xs font-bold transition ${
                          quantity === q
                            ? 'border-loki-400 bg-loki-500 text-obsidian-950'
                            : 'border-obsidian-600 bg-obsidian-950 text-zinc-300 hover:border-loki-500/60'
                        }`}
                      >
                        {q} {q === 1 ? 'vaga' : 'vagas'}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null;
            })()}

            <div className="mt-4 rounded-2xl border border-loki-500/30 bg-obsidian-950 p-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>{quantity > 1 ? `Total (${quantity} inscrições)` : 'Valor da inscrição'}</span>
                <span className="font-display text-base font-bold text-rune-gold">
                  {activeTournament.entry_fee > 0 ? formatBRL(activeTournament.entry_fee * quantity) : 'Grátis'}
                </span>
              </div>
              <div className="mt-3 border-t border-obsidian-700 pt-3">
                <span className="text-[11px] text-zinc-400">Chave Pix (CPF)</span>
                <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-obsidian-600 bg-obsidian-900 px-3 py-2">
                  <span className="font-mono text-sm font-bold text-white">{PIX_CPF}</span>
                  <button
                    type="button"
                    onClick={handleCopyPix}
                    className="inline-flex items-center gap-1 rounded-lg bg-loki-500 px-3 py-1.5 text-xs font-bold text-obsidian-950 hover:bg-loki-400"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copiado!' : 'Copiar'}
                  </button>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmitReceipt} className="mt-4 space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                  Comprovante de pagamento (imagem ou PDF)
                </label>
                <label
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-4 text-center transition ${
                    file
                      ? 'border-loki-500 bg-loki-500/10'
                      : 'border-obsidian-600 bg-obsidian-950/70 hover:border-loki-500/60'
                  }`}
                >
                  {file ? (
                    <div className="w-full space-y-2.5">
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-loki-500/20 px-3 py-1 text-[11px] font-bold text-loki-400">
                        <Check className="h-3.5 w-3.5" /> Comprovante anexado!
                      </div>
                      {previewUrl ? (
                        <div className="flex justify-center overflow-hidden rounded-xl border border-loki-500/40 bg-black/50 p-1.5">
                          <img
                            src={previewUrl}
                            alt="Prévia do comprovante"
                            className="max-h-56 w-auto rounded-lg object-contain"
                          />
                        </div>
                      ) : (
                        <div className="flex items-center justify-center gap-2 rounded-xl border border-loki-500/30 bg-obsidian-950 px-3 py-3 text-xs text-zinc-200">
                          <FileText className="h-5 w-5 text-loki-400" />
                          <span className="truncate font-semibold">{file.name}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-300">
                        <span className="truncate">
                          {file.name} ({(file.size / 1024).toFixed(0)} KB)
                        </span>
                        <span className="shrink-0 font-bold text-loki-400 underline">Trocar</span>
                      </div>
                    </div>
                  ) : (
                    <>
                      <Upload className="h-6 w-6 text-loki-400" />
                      <span className="mt-2 text-xs text-zinc-300">
                        Toque para selecionar o comprovante (máx. 5 MB)
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              {error && (
                <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                  {error}
                </div>
              )}
              {successMsg && (
                <div className="rounded-xl border border-loki-500/40 bg-loki-500/15 px-3 py-2 text-xs text-loki-300">
                  {successMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !file}
                className="w-full rounded-xl bg-loki-500 py-2.5 text-sm font-bold text-obsidian-950 transition hover:bg-loki-400 disabled:opacity-50"
              >
                {submitting ? 'Enviando comprovante...' : 'Concluir Inscrição'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
