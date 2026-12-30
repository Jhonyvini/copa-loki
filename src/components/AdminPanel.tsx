import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Edit3,
  KeyRound,
  Play,
  PlusCircle,
  Shield,
  Trash2,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import { callFn, formatBRL, formatDateTime } from '../lib/supabase';
import { recommendedSwissRounds } from '../lib/stats';
import { MatchRow, Profile, Tournament, TournamentRegistration } from '../lib/types';

interface Props {
  activeTournament: Tournament | null;
  activeMatches: MatchRow[];
  allTournaments: Tournament[];
  onOpenRoom: (matchId: string) => void;
  onRefresh: () => void;
}

type AdminTab = 'new' | 'registrations' | 'rounds' | 'players' | 'tournaments';

export default function AdminPanel({
  activeTournament,
  activeMatches,
  allTournaments,
  onOpenRoom,
  onRefresh,
}: Props) {
  const [tab, setTab] = useState<AdminTab>(activeTournament ? 'registrations' : 'new');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Form Novo Torneio (SEM digitar nomes de jogadores!)
  const [name, setName] = useState('Copa Loki');
  const [edition, setEdition] = useState('');
  const [description, setDescription] = useState('');
  const [maxEntriesPerPlayer, setMaxEntriesPerPlayer] = useState(1);
  const [prize1Cash, setPrize1Cash] = useState(0);
  const [prize1Extra, setPrize1Extra] = useState('');
  const [prize2Cash, setPrize2Cash] = useState(0);
  const [prize2Extra, setPrize2Extra] = useState('');
  const [prize3Cash, setPrize3Cash] = useState(0);
  const [prize3Extra, setPrize3Extra] = useState('');
  const [hasThirdPlace, setHasThirdPlace] = useState(false);
  const [startsAt, setStartsAt] = useState('');
  const [entryFee, setEntryFee] = useState(10);
  const [maxPlayers, setMaxPlayers] = useState(16);
  const [format, setFormat] = useState<'single_elim' | 'swiss'>('swiss');
  const [bestOf, setBestOf] = useState<1 | 3>(3);
  const [deckCount, setDeckCount] = useState<1 | 2 | 3>(3);
  const [banEnabled, setBanEnabled] = useState(true);
  const [deckRule, setDeckRule] = useState<'locked' | 'free'>('locked');
  const [swissRounds, setSwissRounds] = useState(recommendedSwissRounds(16));
  const [swissPlayoffCut, setSwissPlayoffCut] = useState<'none' | 'top4' | 'top8'>('top4');

  // Dados admin
  const [regs, setRegs] = useState<TournamentRegistration[]>([]);
  const [players, setPlayers] = useState<Profile[]>([]);
  const [resetTarget, setResetTarget] = useState<Profile | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [editTarget, setEditTarget] = useState<Profile | null>(null);
  const [editNick, setEditNick] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editLegacyTitles, setEditLegacyTitles] = useState(0);
  const [editTournament, setEditTournament] = useState<Tournament | null>(null);
  const [etName, setEtName] = useState('');
  const [etEdition, setEtEdition] = useState('');
  const [etStartsAt, setEtStartsAt] = useState('');
  const [etFee, setEtFee] = useState(0);
  const [etMaxPlayers, setEtMaxPlayers] = useState(16);
  const [etMaxEntries, setEtMaxEntries] = useState(1);
  const [etDesc, setEtDesc] = useState('');
  const [etP1C, setEtP1C] = useState(0); const [etP1E, setEtP1E] = useState('');
  const [etP2C, setEtP2C] = useState(0); const [etP2E, setEtP2E] = useState('');
  const [etP3C, setEtP3C] = useState(0); const [etP3E, setEtP3E] = useState('');
  const [etThird, setEtThird] = useState(false);

  const loadRegs = useCallback(async () => {
    if (!activeTournament) { setRegs([]); return; }
    try {
      const res = await callFn<{ registrations: TournamentRegistration[] }>('admin-action', {
        action: 'list_registrations_admin',
        tournamentId: activeTournament.id,
      });
      setRegs(res.registrations || []);
    } catch {
      // ignora silenciosamente se não for tab ativa
    }
  }, [activeTournament]);

  const loadPlayers = useCallback(async () => {
    try {
      const res = await callFn<{ players: Profile[] }>('admin-action', { action: 'list_players_admin' });
      setPlayers(res.players || []);
    } catch {
      // ignora
    }
  }, []);

  useEffect(() => {
    if (tab === 'registrations') loadRegs();
    if (tab === 'players') loadPlayers();
  }, [tab, loadRegs, loadPlayers]);

  const flash = (okText: string) => { setMsg(okText); setErr(''); };

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', {
        action: 'create_tournament',
        name,
        edition,
        description,
        maxEntriesPerPlayer: format === 'single_elim' ? maxEntriesPerPlayer : 1,
        prize1Cash, prize1Extra, prize2Cash, prize2Extra, prize3Cash, prize3Extra, hasThirdPlace,
        startsAt: startsAt || null,
        entryFee,
        maxPlayers,
        format,
        bestOf,
        deckCount,
        banEnabled: deckCount >= 2 ? banEnabled : false,
        deckRule,
        swissRounds: format === 'swiss' ? swissRounds : 3,
        swissPlayoffCut: format === 'swiss' ? swissPlayoffCut : 'none',
      });
      flash('Torneio criado! Os jogadores já podem se inscrever na página inicial.');
      onRefresh();
      setTab('registrations');
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleReviewReg = async (registrationId: string, decision: 'approved' | 'rejected' | 'removed') => {
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', { action: 'review_registration', registrationId, decision });
      flash(decision === 'approved' ? 'Inscrição aprovada!' : decision === 'rejected' ? 'Inscrição recusada.' : 'Jogador removido.');
      await loadRegs();
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleStartTournament = async () => {
    if (!activeTournament) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', {
        action: 'start_tournament',
        tournamentId: activeTournament.id,
        swissRoundsOverride: activeTournament.format === 'swiss' ? swissRounds : undefined,
      });
      flash('Torneio iniciado com sucesso!');
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleNextSwissRound = async () => {
    if (!activeTournament) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await callFn<{ round: number }>('admin-action', {
        action: 'generate_next_swiss_round',
        tournamentId: activeTournament.id,
      });
      flash(`Rodada ${res.round} (Suíço) gerada!`);
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePlayoffs = async () => {
    if (!activeTournament) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', { action: 'generate_playoffs', tournamentId: activeTournament.id });
      flash('Mata-mata dos Playoffs gerado!');
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openEditPlayer = (p: Profile) => {
    setEditTarget(p);
    setEditNick(p.nickname);
    setEditFullName(p.full_name || '');
    setEditLegacyTitles(Number(p.legacy_titles || 0));
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', {
        action: 'update_player_admin',
        userId: editTarget.user_id,
        nickname: editNick,
        fullName: editFullName,
        legacyTitles: editLegacyTitles,
      });
      flash(`Dados de ${editNick} atualizados!`);
      setEditTarget(null);
      await loadPlayers();
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlayer = async (p: Profile) => {
    if (!confirm(`Excluir definitivamente a conta de "${p.nickname}"? Esta ação não pode ser desfeita.`)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', { action: 'delete_player_admin', userId: p.user_id });
      flash(`Conta de ${p.nickname} excluída.`);
      await loadPlayers();
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', {
        action: 'reset_player_password',
        userId: resetTarget.user_id,
        newPassword,
      });
      flash(`Senha de ${resetTarget.nickname} redefinida com sucesso!`);
      setResetTarget(null);
      setNewPassword('');
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async (id: string) => {
    if (!confirm('Encerrar este torneio e registrar o campeão no Ranking Geral?')) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await callFn<{ champion: string }>('admin-action', { action: 'archive_tournament', tournamentId: id });
      flash(`Torneio encerrado! Campeão: ${res.champion || '—'}`);
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    if (!confirm('Cancelar este torneio?')) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', { action: 'cancel_tournament', tournamentId: id });
      flash('Torneio cancelado.');
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openEditTournament = (t: Tournament) => {
    setEditTournament(t);
    setEtName(t.name);
    setEtEdition(t.edition || '');
    setEtStartsAt(t.starts_at ? new Date(t.starts_at).toISOString().slice(0, 16) : '');
    setEtFee(Number(t.entry_fee || 0));
    setEtMaxPlayers(Number(t.max_players || 16));
    setEtMaxEntries(Number(t.max_entries_per_player || 1));
    setEtDesc(t.description || '');
    setEtP1C(Number(t.prize_1_cash || 0)); setEtP1E(t.prize_1_extra || '');
    setEtP2C(Number(t.prize_2_cash || 0)); setEtP2E(t.prize_2_extra || '');
    setEtP3C(Number(t.prize_3_cash || 0)); setEtP3E(t.prize_3_extra || '');
    setEtThird(Boolean(t.has_third_place));
  };

  const handleSaveTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTournament) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', {
        action: 'update_tournament',
        tournamentId: editTournament.id,
        name: etName,
        edition: etEdition,
        startsAt: etStartsAt || null,
        entryFee: etFee,
        maxPlayers: etMaxPlayers,
        maxEntriesPerPlayer: editTournament.format === 'single_elim' ? etMaxEntries : 1,
        description: etDesc,
        prize1Cash: etP1C, prize1Extra: etP1E,
        prize2Cash: etP2C, prize2Extra: etP2E,
        prize3Cash: etP3C, prize3Extra: etP3E,
        hasThirdPlace: etThird,
      });
      flash('Torneio atualizado!');
      setEditTournament(null);
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Apagar definitivamente este torneio? Esta ação não pode ser desfeita.')) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      await callFn('admin-action', { action: 'delete_tournament', tournamentId: id });
      flash('Torneio apagado.');
      onRefresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 font-display text-xl font-bold text-white">
          <Shield className="h-5 w-5 text-rune-gold" /> Painel ADM
        </h1>
        {activeTournament && (
          <span className="rounded-full border border-loki-500/40 bg-loki-500/15 px-3 py-1 text-xs font-semibold text-loki-400">
            Ativo: {activeTournament.name} {activeTournament.edition}
          </span>
        )}
      </div>

      {msg && <div className="rounded-xl border border-loki-500/40 bg-loki-500/15 px-4 py-2.5 text-xs text-loki-300">{msg}</div>}
      {err && <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">{err}</div>}

      <div className="flex flex-wrap gap-2">
        {([
          ['new', 'Novo Torneio'],
          ['registrations', `Inscrições (${regs.length})`],
          ['rounds', `Salas / Rodadas (${activeMatches.length})`],
          ['players', 'Jogadores'],
          ['tournaments', 'Torneios'],
        ] as [AdminTab, string][]).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === k ? 'bg-loki-500 text-obsidian-950' : 'border border-obsidian-600 bg-obsidian-900 text-zinc-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* NOVO TORNEIO */}
      {tab === 'new' && (
        <form onSubmit={handleCreateTournament} className="rune-card space-y-4 rounded-2xl p-5">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
            <PlusCircle className="h-4 w-4 text-loki-400" /> Criar Novo Torneio
          </h2>
          {allTournaments.filter((t) => t.is_active).length >= 3 && (
            <p className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
              Limite de 3 torneios ativos simultâneos atingido. Encerre ou cancele um na aba <strong>Torneios</strong> antes de criar outro.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Nome do torneio</label>
              <input value={name} onChange={(e) => setName(e.target.value)} required className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Edição (opcional)</label>
              <input value={edition} onChange={(e) => setEdition(e.target.value)} placeholder="Ex: #12" className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Data e hora</label>
              <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Valor (R$)</label>
                <input type="number" min={0} step="0.01" value={entryFee} onChange={(e) => setEntryFee(Number(e.target.value))} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Limite vagas</label>
                <input
                  type="number"
                  min={2}
                  max={64}
                  value={maxPlayers}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setMaxPlayers(v);
                    setSwissRounds(recommendedSwissRounds(v));
                  }}
                  className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Formato</label>
              <select value={format} onChange={(e) => setFormat(e.target.value as any)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white">
                <option value="single_elim">Mata-Mata (Atual)</option>
                <option value="swiss">Modo Suíço</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Partidas</label>
              <select value={bestOf} onChange={(e) => setBestOf(Number(e.target.value) as 1 | 3)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white">
                <option value={1}>Melhor de 1 (MD1)</option>
                <option value={3}>Melhor de 3 (MD3)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Baralhos por jogador</label>
              <select value={deckCount} onChange={(e) => setDeckCount(Number(e.target.value) as 1 | 2 | 3)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white">
                <option value={1}>1 deck</option>
                <option value={2}>2 decks</option>
                <option value={3}>3 decks</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Regra de deck</label>
              <select value={deckRule} onChange={(e) => setDeckRule(e.target.value as any)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white">
                <option value="locked">Mesmos baralhos o torneio todo</option>
                <option value="free">Troca livre a qualquer momento</option>
              </select>
            </div>
            {deckCount >= 2 && (
              <label className="flex cursor-pointer items-center gap-2.5 self-end rounded-xl border border-obsidian-600 bg-obsidian-950 px-3.5 py-2.5 text-xs text-white">
                <input type="checkbox" checked={banEnabled} onChange={(e) => setBanEnabled(e.target.checked)} className="h-4 w-4 accent-loki-500" />
                Banimento ligado (cada jogador bane 1 deck do adversário)
              </label>
            )}
          </div>

          {format === 'single_elim' && (
            <div className="rounded-xl border border-loki-500/25 bg-obsidian-950/70 p-4">
              <label className="mb-1 block text-xs text-zinc-300">
                Máximo de inscrições por jogador <span className="text-zinc-500">(só no Mata-Mata)</span>
              </label>
              <select
                value={maxEntriesPerPlayer}
                onChange={(e) => setMaxEntriesPerPlayer(Number(e.target.value))}
                className="w-full rounded-xl border border-obsidian-600 bg-obsidian-900 px-3 py-2 text-sm text-white sm:w-64"
              >
                <option value={1}>1 vaga por jogador</option>
                <option value={2}>Até 2 vagas por jogador</option>
                <option value={3}>Até 3 vagas por jogador</option>
                <option value={4}>Até 4 vagas por jogador</option>
              </select>
              <p className="mt-1 text-[11px] text-zinc-400">
                O sistema evita colocar duas inscrições do mesmo jogador frente a frente nas primeiras rodadas.
              </p>
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-rune-gold/30 bg-obsidian-950/70 p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-rune-gold">Premiação (dinheiro + extra)</div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-rune-gold">1º Lugar</span>
                <input type="number" min={0} step="0.01" value={prize1Cash} onChange={(e) => setPrize1Cash(Number(e.target.value))} placeholder="R$ (ex: 50)" className="w-full rounded-lg border border-obsidian-600 bg-obsidian-900 px-2.5 py-1.5 text-xs text-white" />
                <input type="text" value={prize1Extra} onChange={(e) => setPrize1Extra(e.target.value)} placeholder="Extra (ex: Troféu)" className="w-full rounded-lg border border-obsidian-600 bg-obsidian-900 px-2.5 py-1.5 text-xs text-white" />
              </div>
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-zinc-200">2º Lugar</span>
                <input type="number" min={0} step="0.01" value={prize2Cash} onChange={(e) => setPrize2Cash(Number(e.target.value))} placeholder="R$ (ex: 25)" className="w-full rounded-lg border border-obsidian-600 bg-obsidian-900 px-2.5 py-1.5 text-xs text-white" />
                <input type="text" value={prize2Extra} onChange={(e) => setPrize2Extra(e.target.value)} placeholder="Extra (ex: Medalha)" className="w-full rounded-lg border border-obsidian-600 bg-obsidian-900 px-2.5 py-1.5 text-xs text-white" />
              </div>
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-amber-300">3º Lugar</span>
                <input type="number" min={0} step="0.01" value={prize3Cash} onChange={(e) => setPrize3Cash(Number(e.target.value))} placeholder="R$ (ex: 10)" className="w-full rounded-lg border border-obsidian-600 bg-obsidian-900 px-2.5 py-1.5 text-xs text-white" />
                <input type="text" value={prize3Extra} onChange={(e) => setPrize3Extra(e.target.value)} placeholder="Extra (opcional)" className="w-full rounded-lg border border-obsidian-600 bg-obsidian-900 px-2.5 py-1.5 text-xs text-white" />
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-zinc-200">
              <input type="checkbox" checked={hasThirdPlace} onChange={(e) => setHasThirdPlace(e.target.checked)} className="h-4 w-4 accent-loki-500" />
              Disputar 3º lugar (os perdedores das semifinais se enfrentam)
            </label>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-300">
              Descrição do torneio <span className="text-zinc-500">(regras e links)</span>
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Premiação R$ 100 para o campeão! Grupo do WhatsApp: https://chat.whatsapp.com/..."
              className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white outline-none focus:border-loki-500"
            />
          </div>

          {format === 'swiss' && (
            <div className="grid gap-3 rounded-xl border border-loki-500/25 bg-obsidian-950/70 p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Rodadas suíças (padrão recomendado)</label>
                <input type="number" min={1} max={10} value={swissRounds} onChange={(e) => setSwissRounds(Number(e.target.value))} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-900 px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Definição do campeão</label>
                <select value={swissPlayoffCut} onChange={(e) => setSwissPlayoffCut(e.target.value as any)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-900 px-3 py-2 text-sm text-white">
                  <option value="none">Classificação final direta</option>
                  <option value="top4">Mata-mata com Top 4</option>
                  <option value="top8">Mata-mata com Top 8</option>
                </select>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || allTournaments.filter((t) => t.is_active).length >= 3}
            className="w-full rounded-xl bg-loki-500 py-3 text-sm font-bold text-obsidian-950 hover:bg-loki-400 disabled:opacity-50"
          >
            Criar Torneio (Inscrições Abertas)
          </button>
        </form>
      )}

      {/* INSCRIÇÕES & COMPROVANTES PIX */}
      {tab === 'registrations' && (
        <section className="rune-card space-y-4 rounded-2xl p-5">
          {!activeTournament ? (
            <p className="text-xs text-zinc-400">Nenhum torneio ativo no momento.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-white">Inscrições • {activeTournament.name}</h2>
                  <p className="text-xs text-zinc-400">
                    Taxa: {formatBRL(activeTournament.entry_fee)} • Só jogadores aprovados entram no torneio.
                  </p>
                </div>
                {activeTournament.phase === 'registration' && (
                  <button
                    onClick={handleStartTournament}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-loki-500 px-4 py-2 text-xs font-bold text-obsidian-950 hover:bg-loki-400 disabled:opacity-50"
                  >
                    <Play className="h-4 w-4" /> Iniciar Torneio
                  </button>
                )}
              </div>

              {regs.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-400">Nenhuma inscrição recebida ainda.</p>
              ) : (
                <div className="space-y-2.5">
                  {regs.map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-obsidian-600 bg-obsidian-950 p-3.5 text-xs">
                      <div>
                        <div className="font-bold text-white">
                          {r.nickname}{' '}
                          <span className="font-normal text-rune-gold">({r.full_name || 'Sem nome'})</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">
                          Status:{' '}
                          <strong className={r.status === 'approved' ? 'text-loki-400' : r.status === 'pending' ? 'text-rune-gold' : 'text-red-300'}>
                            {r.status === 'approved' ? 'Aprovado' : r.status === 'pending' ? 'Pendente' : r.status === 'rejected' ? 'Recusado' : 'Removido'}
                          </strong>
                          {r.receipt_signed_url && (
                            <>
                              {' • '}
                              <a href={r.receipt_signed_url} target="_blank" rel="noreferrer" className="text-loki-400 underline">
                                Ver comprovante
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {r.status !== 'approved' && (
                          <button onClick={() => handleReviewReg(r.id, 'approved')} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-loki-500 px-3 py-1.5 font-bold text-obsidian-950 hover:bg-loki-400">
                            <Check className="h-3.5 w-3.5" /> Aprovar
                          </button>
                        )}
                        {r.status === 'pending' && (
                          <button onClick={() => handleReviewReg(r.id, 'rejected')} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-red-950/70 px-3 py-1.5 font-bold text-red-200 hover:bg-red-900">
                            <X className="h-3.5 w-3.5" /> Recusar
                          </button>
                        )}
                        {r.status === 'approved' && (
                          <button onClick={() => handleReviewReg(r.id, 'removed')} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-obsidian-800 px-3 py-1.5 font-semibold text-red-300 hover:bg-red-950">
                            <UserX className="h-3.5 w-3.5" /> Remover
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* SALAS / RODADAS */}
      {tab === 'rounds' && (
        <section className="rune-card space-y-4 rounded-2xl p-5">
          {!activeTournament ? (
            <p className="text-xs text-zinc-400">Nenhum torneio ativo.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {activeTournament.format === 'swiss' && activeTournament.phase === 'swiss' && (
                  <>
                    <button onClick={handleNextSwissRound} disabled={busy} className="rounded-xl bg-loki-500 px-4 py-2 text-xs font-bold text-obsidian-950 hover:bg-loki-400">
                      Gerar Próxima Rodada Suíça
                    </button>
                    {activeTournament.swiss_playoff_cut !== 'none' && (
                      <button onClick={handleGeneratePlayoffs} disabled={busy} className="rounded-xl bg-rune-gold px-4 py-2 text-xs font-bold text-obsidian-950 hover:opacity-90">
                        Gerar Playoffs ({activeTournament.swiss_playoff_cut.toUpperCase()})
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="space-y-2">
                {activeMatches.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-obsidian-600 bg-obsidian-950 px-3.5 py-2.5 text-xs">
                    <div>
                      <span className="text-[10px] text-zinc-500">#{m.match_number} • {m.round_label}</span>
                      <div className="font-semibold text-white">
                        {m.player_a_name} <span className="text-loki-400">{m.score_a} x {m.score_b}</span> {m.player_b_name}
                      </div>
                    </div>
                    {!m.is_bye && m.player_a_user_id && m.player_b_user_id && (
                      <button onClick={() => onOpenRoom(m.id)} className="rounded-lg bg-obsidian-800 px-3 py-1.5 text-[11px] font-bold text-loki-400 hover:bg-loki-500 hover:text-obsidian-950">
                        Entrar / Editar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* JOGADORES (COM NOME REAL E RESET DE SENHA) */}
      {tab === 'players' && (
        <section className="rune-card space-y-3 rounded-2xl p-5">
          <h2 className="font-display text-base font-bold text-white">Jogadores Cadastrados ({players.length})</h2>
          <div className="space-y-2">
            {players.map((p) => (
              <div key={p.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-obsidian-600 bg-obsidian-950 px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-bold text-white">{p.nickname}</span>
                  <span className="ml-2 text-rune-gold">{p.full_name}</span>
                  {Number(p.legacy_titles || 0) > 0 && (
                    <span className="ml-2 rounded bg-loki-500/20 px-1.5 py-0.5 text-[10px] font-bold text-loki-400">
                      {p.legacy_titles} {Number(p.legacy_titles) === 1 ? 'título' : 'títulos'} ant.
                    </span>
                  )}
                  {p.role === 'admin' && <span className="ml-2 rounded bg-rune-gold/20 px-1.5 py-0.5 text-[10px] font-bold text-rune-gold">ADM</span>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => openEditPlayer(p)}
                    className="inline-flex items-center gap-1 rounded-lg bg-obsidian-800 px-2.5 py-1.5 font-semibold text-loki-400 hover:bg-obsidian-700"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Editar
                  </button>
                  <button
                    onClick={() => { setResetTarget(p); setNewPassword(''); }}
                    className="inline-flex items-center gap-1 rounded-lg bg-obsidian-800 px-2.5 py-1.5 font-semibold text-zinc-200 hover:bg-obsidian-700"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Senha
                  </button>
                  {p.role !== 'admin' && (
                    <button
                      onClick={() => handleDeletePlayer(p)}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-950/70 px-2.5 py-1.5 font-semibold text-red-200 hover:bg-red-900"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Excluir
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* GERENCIAR TORNEIOS */}
      {tab === 'tournaments' && (
        <section className="rune-card space-y-2.5 rounded-2xl p-5">
          <h2 className="font-display text-base font-bold text-white">Gerenciar Torneios</h2>
          {allTournaments.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-obsidian-600 bg-obsidian-950 px-3.5 py-3 text-xs">
              <div>
                <div className="font-bold text-white">
                  {t.name} {t.edition}
                  {t.is_active && <span className="ml-2 rounded bg-loki-500/20 px-1.5 py-0.5 text-[10px] text-loki-400">ATIVO</span>}
                </div>
                <div className="text-[11px] text-zinc-400">
                  {formatDateTime(t.starts_at || t.created_at)} • {t.status}
                  {t.champion_nickname && ` • Campeão: ${t.champion_nickname}`}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => openEditTournament(t)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-obsidian-800 px-3 py-1.5 font-semibold text-loki-400 hover:bg-obsidian-700">
                  <Edit3 className="h-3.5 w-3.5" /> Editar
                </button>
                {t.is_active && (
                  <>
                    <button onClick={() => handleArchive(t.id)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-loki-500 px-3 py-1.5 font-bold text-obsidian-950">
                      <Archive className="h-3.5 w-3.5" /> Encerrar
                    </button>
                    <button onClick={() => handleCancel(t.id)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-amber-950/60 px-3 py-1.5 font-semibold text-amber-200">
                      <XCircle className="h-3.5 w-3.5" /> Cancelar
                    </button>
                  </>
                )}
                <button onClick={() => handleDelete(t.id)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-red-950/70 px-3 py-1.5 font-semibold text-red-200">
                  <Trash2 className="h-3.5 w-3.5" /> Apagar
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* MODAL EDITAR TORNEIO */}
      {editTournament && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="rune-card relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl p-6">
            <button onClick={() => setEditTournament(null)} className="absolute right-4 top-4 text-zinc-400 hover:text-white">
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-base font-bold text-white">Editar Torneio</h3>
            <form onSubmit={handleSaveTournament} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Nome</label>
                  <input value={etName} onChange={(e) => setEtName(e.target.value)} required className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Edição</label>
                  <input value={etEdition} onChange={(e) => setEtEdition(e.target.value)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Data e hora</label>
                <input type="datetime-local" value={etStartsAt} onChange={(e) => setEtStartsAt(e.target.value)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Valor (R$)</label>
                  <input type="number" min={0} step="0.01" value={etFee} onChange={(e) => setEtFee(Number(e.target.value))} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Limite vagas</label>
                  <input type="number" min={2} max={64} value={etMaxPlayers} onChange={(e) => setEtMaxPlayers(Number(e.target.value))} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
                </div>
              </div>
              {editTournament.format === 'single_elim' && (
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Máx. inscrições por jogador</label>
                  <select value={etMaxEntries} onChange={(e) => setEtMaxEntries(Number(e.target.value))} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white">
                    <option value={1}>1 vaga</option>
                    <option value={2}>Até 2 vagas</option>
                    <option value={3}>Até 3 vagas</option>
                    <option value={4}>Até 4 vagas</option>
                  </select>
                </div>
              )}
              <div className="space-y-2 rounded-xl border border-rune-gold/30 bg-obsidian-950 p-3">
                <div className="text-[11px] font-bold text-rune-gold">Premiação (R$ + Extra)</div>
                {[
                  { label: '1º Lugar', c: etP1C, sc: setEtP1C, e: etP1E, se: setEtP1E },
                  { label: '2º Lugar', c: etP2C, sc: setEtP2C, e: etP2E, se: setEtP2E },
                  { label: '3º Lugar', c: etP3C, sc: setEtP3C, e: etP3E, se: setEtP3E },
                ].map((row) => (
                  <div key={row.label} className="grid grid-cols-3 gap-2 items-center">
                    <span className="text-[11px] text-zinc-300">{row.label}</span>
                    <input type="number" min={0} step="0.01" value={row.c} onChange={(ev) => row.sc(Number(ev.target.value))} placeholder="R$" className="rounded-lg border border-obsidian-600 bg-obsidian-900 px-2 py-1 text-xs text-white" />
                    <input type="text" value={row.e} onChange={(ev) => row.se(ev.target.value)} placeholder="Extra" className="rounded-lg border border-obsidian-600 bg-obsidian-900 px-2 py-1 text-xs text-white" />
                  </div>
                ))}
                <label className="flex cursor-pointer items-center gap-2 pt-1 text-[11px] text-zinc-200">
                  <input type="checkbox" checked={etThird} onChange={(ev) => setEtThird(ev.target.checked)} className="h-3.5 w-3.5 accent-loki-500" />
                  Disputar 3º lugar
                </label>
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Descrição (regras e links)</label>
                <textarea rows={3} value={etDesc} onChange={(e) => setEtDesc(e.target.value)} className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white" />
              </div>
              <button type="submit" disabled={busy} className="w-full rounded-xl bg-loki-500 py-2.5 text-sm font-bold text-obsidian-950">
                Salvar alterações
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDITAR JOGADOR / TÍTULOS HISTÓRICOS */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="rune-card relative w-full max-w-sm rounded-2xl p-6">
            <button onClick={() => setEditTarget(null)} className="absolute right-4 top-4 text-zinc-400 hover:text-white">
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-base font-bold text-white">Editar jogador</h3>
            <form onSubmit={handleSavePlayer} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Nickname no jogo</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={24}
                  value={editNick}
                  onChange={(e) => setEditNick(e.target.value)}
                  className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Nome completo (só ADM vê)</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">
                  Títulos anteriores (histórico Copa Loki)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editLegacyTitles}
                  onChange={(e) => setEditLegacyTitles(Number(e.target.value))}
                  className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white"
                />
                <p className="mt-1 text-[10px] text-zinc-400">
                  Soma automaticamente com os títulos conquistados nos torneios do site.
                </p>
              </div>
              <button type="submit" disabled={busy} className="w-full rounded-xl bg-loki-500 py-2.5 text-sm font-bold text-obsidian-950">
                Salvar alterações
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL REDEFINIR SENHA */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="rune-card relative w-full max-w-sm rounded-2xl p-6">
            <button onClick={() => setResetTarget(null)} className="absolute right-4 top-4 text-zinc-400 hover:text-white">
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-base font-bold text-white">Redefinir senha • {resetTarget.nickname}</h3>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-3">
              <input
                type="text"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Nova senha (mín. 6 caracteres)"
                className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3 py-2 text-sm text-white"
              />
              <button type="submit" disabled={busy} className="w-full rounded-xl bg-loki-500 py-2.5 text-sm font-bold text-obsidian-950">
                Salvar nova senha
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
