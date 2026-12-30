import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, History, Home, LogIn, LogOut, Shield, Swords, User } from 'lucide-react';
import { LokiLogo } from './components/LokiLogo';
import AuthModal from './components/AuthModal';
import PlayerProfileModal from './components/PlayerProfileModal';
import HomeView from './components/HomeView';
import TournamentView from './components/TournamentView';
import HistoryView from './components/HistoryView';
import PlayerRoom from './components/PlayerRoom';
import AdminPanel from './components/AdminPanel';
import RulesModal from './components/RulesModal';
import { supabase } from './lib/supabase';
import { computeOverallRanking } from './lib/stats';
import { MatchRow, Profile, Tournament, TournamentRegistration } from './lib/types';

type View = 'home' | 'tournament' | 'history' | 'admin' | 'room';

export default function App() {
  const [view, setView] = useState<View>('home');
  const [historyInitialTab, setHistoryInitialTab] = useState<'tournaments' | 'ranking'>('tournaments');
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null);
  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(null);

  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [profileModal, setProfileModal] = useState<{ userId: string; nickname: string; avatarPath?: string | null } | null>(null);

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [allMatches, setAllMatches] = useState<MatchRow[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<Profile[]>([]);
  const [myRegistrations, setMyRegistrations] = useState<TournamentRegistration[]>([]);
  const [approvedCount, setApprovedCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [approvedPlayers, setApprovedPlayers] = useState<{ user_id: string; nickname: string; entry_number: number }[]>([]);

  const loadSessionProfile = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) {
      setCurrentUser(null);
      return;
    }
    const { data } = await supabase
      .from('profiles')
      .select('user_id, nickname, full_name, avatar_path, role, legacy_titles')
      .eq('user_id', session.user.id)
      .maybeSingle();
    setCurrentUser((data as Profile) || null);
  }, []);

  const loadPublicData = useCallback(async () => {
    const [{ data: tData }, { data: mData }, { data: pData }] = await Promise.all([
      supabase.from('tournaments').select('*').order('created_at', { ascending: false }),
      supabase.from('public_matches').select('*').order('match_number', { ascending: true }),
      supabase.from('public_profiles').select('user_id, nickname, avatar_path, role, legacy_titles, created_at'),
    ]);

    const tList = (tData || []) as Tournament[];
    setTournaments(tList);
    setAllMatches((mData || []) as MatchRow[]);
    setPublicProfiles((pData || []) as Profile[]);

    const actives = tList.filter((t) => t.is_active);
    setSelectedTournamentId((prev) =>
      prev && actives.some((t) => t.id === prev) ? prev : actives[0]?.id || null
    );
  }, []);

  const activeTournaments = useMemo(() => tournaments.filter((t) => t.is_active), [tournaments]);
  const activeTournament = useMemo(
    () =>
      activeTournaments.find((t) => t.id === selectedTournamentId) ||
      activeTournaments[0] ||
      null,
    [activeTournaments, selectedTournamentId]
  );

  const loadTournamentMeta = useCallback(async () => {
    if (!activeTournament) {
      setApprovedCount(0);
      setPendingCount(0);
      setApprovedPlayers([]);
      return;
    }
    const [{ data: cnt }, { data: ap }] = await Promise.all([
      supabase
        .from('public_registration_counts')
        .select('approved_count, pending_count')
        .eq('tournament_id', activeTournament.id)
        .maybeSingle(),
      supabase
        .from('public_approved_players')
        .select('user_id, nickname, entry_number')
        .eq('tournament_id', activeTournament.id),
    ]);
    setApprovedCount(Number(cnt?.approved_count || 0));
    setPendingCount(Number(cnt?.pending_count || 0));
    setApprovedPlayers((ap || []) as { user_id: string; nickname: string; entry_number: number }[]);
  }, [activeTournament]);

  const loadMyReg = useCallback(async () => {
    if (!currentUser || !activeTournament) {
      setMyRegistrations([]);
      return;
    }
    const { data } = await supabase
      .from('tournament_registrations')
      .select('*')
      .eq('tournament_id', activeTournament.id)
      .eq('user_id', currentUser.user_id)
      .order('entry_number', { ascending: true });
    setMyRegistrations((data || []) as TournamentRegistration[]);
  }, [currentUser, activeTournament]);

  useEffect(() => {
    loadSessionProfile();
    loadPublicData();
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      loadSessionProfile();
      loadPublicData();
    });
    return () => sub.subscription.unsubscribe();
  }, [loadSessionProfile, loadPublicData]);

  useEffect(() => {
    loadTournamentMeta();
    loadMyReg();
  }, [loadTournamentMeta, loadMyReg]);

  const activeMatches = useMemo(
    () => (activeTournament ? allMatches.filter((m) => m.tournament_id === activeTournament.id) : []),
    [allMatches, activeTournament]
  );

  const lastArchived = useMemo(
    () => tournaments.find((t) => t.status === 'archived') || null,
    [tournaments]
  );

  const ranking = useMemo(
    () => computeOverallRanking(tournaments, allMatches, publicProfiles),
    [tournaments, allMatches, publicProfiles]
  );

  const handleOpenRoom = (matchId: string) => {
    if (!currentUser) {
      setShowAuth(true);
      return;
    }
    setActiveMatchId(matchId);
    setView('room');
  };

  const handleOpenProfile = (userId: string, nickname: string, avatarPath?: string | null) => {
    const found = publicProfiles.find((p) => p.user_id === userId);
    setProfileModal({
      userId,
      nickname: found?.nickname || nickname,
      avatarPath: avatarPath ?? found?.avatar_path ?? null,
    });
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setCurrentUser(null);
    if (view === 'admin' || view === 'room') setView('home');
  };

  const modalStats = profileModal ? ranking.find((r) => r.user_id === profileModal.userId) || null : null;

  return (
    <div className="min-h-screen pb-24 text-zinc-100 md:pb-12">
      {/* HEADER */}
      <header className="sticky top-0 z-40 border-b border-obsidian-700/80 bg-obsidian-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <button onClick={() => setView('home')} className="flex items-center gap-2.5">
            <LokiLogo size="sm" />
            <div className="text-left">
              <div className="font-display text-base font-bold tracking-wider text-white">COPA LOKI</div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-loki-400">
                Torneios Marvel Snap
              </div>
            </div>
          </button>

          <nav className="hidden items-center gap-1 md:flex">
            <button onClick={() => setView('home')} className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${view === 'home' ? 'bg-obsidian-800 text-loki-400' : 'text-zinc-300 hover:text-white'}`}>
              Início
            </button>
            <button onClick={() => setView('tournament')} className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${view === 'tournament' ? 'bg-obsidian-800 text-loki-400' : 'text-zinc-300 hover:text-white'}`}>
              Torneio
            </button>
            <button onClick={() => { setHistoryInitialTab('tournaments'); setView('history'); }} className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${view === 'history' ? 'bg-obsidian-800 text-loki-400' : 'text-zinc-300 hover:text-white'}`}>
              Histórico
            </button>
            <button onClick={() => setShowRules(true)} className="inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold text-zinc-300 hover:text-white">
              <BookOpen className="h-3.5 w-3.5 text-loki-400" /> Regras
            </button>
            {currentUser?.role === 'admin' && (
              <button onClick={() => setView('admin')} className={`rounded-xl border px-3.5 py-2 text-xs font-bold ${view === 'admin' ? 'border-rune-gold bg-rune-gold/20 text-rune-gold' : 'border-loki-500/40 text-loki-400 hover:bg-loki-500/10'}`}>
                Admin
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2">
            {currentUser ? (
              <>
                <button
                  onClick={() => handleOpenProfile(currentUser.user_id, currentUser.nickname, currentUser.avatar_path)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-obsidian-600 bg-obsidian-900 px-3 py-1.5 text-xs font-semibold text-white hover:border-loki-500/50"
                >
                  <User className="h-3.5 w-3.5 text-loki-400" /> {currentUser.nickname}
                </button>
                <button
                  onClick={handleLogout}
                  className="rounded-xl p-2 text-zinc-400 hover:bg-obsidian-800 hover:text-white"
                  title="Sair"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <button
                onClick={() => setShowAuth(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-loki-500 px-3.5 py-2 text-xs font-bold text-obsidian-950 hover:bg-loki-400"
              >
                <LogIn className="h-3.5 w-3.5" /> Entrar
              </button>
            )}
          </div>
        </div>
      </header>

      {/* SELETOR DE TORNEIOS ATIVOS (aparece quando houver 2+ ativos) */}
      {activeTournaments.length > 1 && view !== 'room' && view !== 'history' && (
        <div className="mx-auto max-w-6xl px-4 pt-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-obsidian-700 bg-obsidian-900/90 p-2">
            <span className="px-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Torneios Ativos:
            </span>
            {activeTournaments.map((t) => {
              const selected = activeTournament?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTournamentId(t.id)}
                  className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                    selected
                      ? 'bg-loki-500 text-obsidian-950'
                      : 'border border-obsidian-600 bg-obsidian-950 text-zinc-300 hover:border-loki-500/50 hover:text-white'
                  }`}
                >
                  {t.name} {t.edition}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* CONTEÚDO PRINCIPAL */}
      <main className="mx-auto max-w-6xl px-4 py-6">
        {view === 'home' && (
          <HomeView
            activeTournament={activeTournament}
            activeMatches={activeMatches}
            myRegistrations={myRegistrations}
            approvedCount={approvedCount}
            pendingCount={pendingCount}
            approvedPlayers={approvedPlayers}
            onOpenRules={() => setShowRules(true)}
            lastArchived={lastArchived}
            ranking={ranking}
            currentUser={currentUser}
            onRequireLogin={() => setShowAuth(true)}
            onOpenProfile={handleOpenProfile}
            onOpenRoom={handleOpenRoom}
            onGoTournament={() => setView('tournament')}
            onGoRanking={() => { setHistoryInitialTab('ranking'); setView('history'); }}
            onRefresh={() => { loadPublicData(); loadTournamentMeta(); loadMyReg(); }}
          />
        )}

        {view === 'tournament' && (
          <TournamentView
            tournament={activeTournament}
            matches={activeMatches}
            approvedPlayers={approvedPlayers}
            currentUser={currentUser}
            onOpenProfile={handleOpenProfile}
            onOpenRoom={handleOpenRoom}
          />
        )}

        {view === 'history' && (
          <HistoryView
            initialTab={historyInitialTab}
            tournaments={tournaments}
            allMatches={allMatches}
            ranking={ranking}
            currentUser={currentUser}
            onOpenProfile={handleOpenProfile}
            onRefresh={loadPublicData}
          />
        )}

        {view === 'admin' && currentUser?.role === 'admin' && (
          <AdminPanel
            activeTournament={activeTournament}
            activeMatches={activeMatches}
            allTournaments={tournaments}
            onOpenRoom={handleOpenRoom}
            onRefresh={loadPublicData}
          />
        )}

        {view === 'room' && activeMatchId && (
          <PlayerRoom
            matchId={activeMatchId}
            onBack={() => setView('tournament')}
            onOpenProfile={handleOpenProfile}
            onRefreshParent={loadPublicData}
          />
        )}
      </main>

      {/* NAVEGAÇÃO INFERIOR MOBILE */}
      <nav className="safe-pb fixed bottom-0 left-0 right-0 z-40 border-t border-obsidian-700 bg-obsidian-950/95 backdrop-blur-md md:hidden">
        <div className="flex items-center justify-around px-2 pt-2">
          <button onClick={() => setView('home')} className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${view === 'home' ? 'text-loki-400' : 'text-zinc-400'}`}>
            <Home className="h-5 w-5" /> Início
          </button>
          <button onClick={() => setView('tournament')} className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${view === 'tournament' ? 'text-loki-400' : 'text-zinc-400'}`}>
            <Swords className="h-5 w-5" /> Torneio
          </button>
          <button onClick={() => { setHistoryInitialTab('tournaments'); setView('history'); }} className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${view === 'history' ? 'text-loki-400' : 'text-zinc-400'}`}>
            <History className="h-5 w-5" /> Histórico
          </button>
          {currentUser?.role === 'admin' ? (
            <button onClick={() => setView('admin')} className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${view === 'admin' ? 'text-rune-gold' : 'text-zinc-400'}`}>
              <Shield className="h-5 w-5" /> Admin
            </button>
          ) : (
            <button
              onClick={() =>
                currentUser
                  ? handleOpenProfile(currentUser.user_id, currentUser.nickname, currentUser.avatar_path)
                  : setShowAuth(true)
              }
              className="flex flex-col items-center gap-0.5 text-[10px] font-semibold text-zinc-400"
            >
              <User className="h-5 w-5" /> {currentUser ? 'Perfil' : 'Entrar'}
            </button>
          )}
        </div>
      </nav>

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={(prof) => {
            setCurrentUser(prof);
            loadPublicData();
          }}
        />
      )}

      {profileModal && (
        <PlayerProfileModal
          userId={profileModal.userId}
          nickname={profileModal.nickname}
          avatarPath={profileModal.avatarPath}
          stats={modalStats}
          currentUser={currentUser}
          onClose={() => setProfileModal(null)}
          onAvatarUpdated={(newPath) => {
            if (currentUser && currentUser.user_id === profileModal.userId) {
              setCurrentUser({ ...currentUser, avatar_path: newPath });
            }
            loadPublicData();
          }}
        />
      )}
    </div>
  );
}
