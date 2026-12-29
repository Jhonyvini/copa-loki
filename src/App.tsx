import React, { useCallback, useEffect, useState } from 'react';
import { Home, KeyRound, Shield, Swords, Trophy } from 'lucide-react';
import { LokiLogo } from './components/LokiLogo';
import { BracketView } from './components/BracketView';
import { HistoryView } from './components/HistoryView';
import { PlayerRoom } from './components/PlayerRoom';
import { AdminPanel } from './components/AdminPanel';
import { callFn, supabase } from './lib/supabase';

type Tab = 'home' | 'bracket' | 'room' | 'history' | 'admin';
const TOKEN_KEY = 'copa_loki_fixed_pin_token';

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [playerToken, setPlayerToken] = useState<string | null>(() => {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  });
  const [pin, setPin] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [activeT, setActiveT] = useState<any>(null);
  const [bracketMatches, setBracketMatches] = useState<any[]>([]);

  const loadPublic = useCallback(async () => {
    const { data: ts } = await supabase.from('tournaments').select('*').eq('is_active', true).limit(1);
    const cur = ts?.[0] || null;
    setActiveT(cur);
    if (cur) {
      const { data: ms } = await supabase.from('public_bracket_matches').select('*').eq('tournament_id', cur.id).order('match_number');
      setBracketMatches(ms || []);
    } else {
      setBracketMatches([]);
    }
  }, []);

  useEffect(() => { loadPublic(); }, [loadPublic]);

  const handlePinLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr(null); setLoginBusy(true);
    try {
      const res = await callFn('player-auth', { pin: pin.trim() });
      try { localStorage.setItem(TOKEN_KEY, res.token); } catch {}
      setPlayerToken(res.token);
      setPin('');
      setTab('room');
    } catch (err) {
      setLoginErr((err as Error).message);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogoutPlayer = () => {
    try { localStorage.removeItem(TOKEN_KEY); } catch {}
    setPlayerToken(null);
    setTab('home');
  };

  return (
    <div className="min-h-screen flex flex-col pb-20 md:pb-8">
      {/* Header compacto */}
      <header className="sticky top-0 z-30 bg-obsidian-950/90 backdrop-blur border-b border-obsidian-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <button onClick={() => setTab('home')} className="flex items-center gap-2.5 text-left">
            <LokiLogo size="sm" />
            <div>
              <h1 className="font-display text-sm sm:text-base font-bold tracking-wider text-white leading-none">Copa Loki</h1>
              <p className="text-[10px] uppercase tracking-[0.18em] text-loki-400 mt-0.5">Torneios Marvel Snap</p>
            </div>
          </button>

          {/* Navegação Desktop */}
          <nav className="hidden md:flex items-center gap-1.5">
            {([
              ['home', 'Início'],
              ['bracket', 'Chaveamento'],
              ['room', 'Minha Sala'],
              ['history', 'Histórico'],
              ['admin', 'Admin'],
            ] as [Tab, string][]).map(([id, label]) => (
              <button key={id} onClick={() => setTab(id)} className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${tab === id ? 'bg-loki-500/15 border-loki-400 text-loki-300' : 'border-transparent text-zinc-400 hover:text-white'}`}>
                {label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 pt-5">
        {tab === 'home' && (
          <div className="max-w-lg mx-auto space-y-5 pt-2">
            <div className="text-center space-y-2">
              <LokiLogo size="lg" />
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                {activeT ? `${activeT.name} — ${activeT.edition}` : 'Copa Loki - Torneios Marvel Snap'}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400">
                Use seu PIN fixo do campeonato para abrir automaticamente sua sala atual.
              </p>
            </div>

            <form onSubmit={handlePinLogin} className="rune-card rounded-2xl p-5 space-y-3">
              <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-loki-400" /> Seu PIN Individual (6 dígitos)
              </label>
              <input
                type="password"
                inputMode="numeric"
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="••••••"
                className="w-full rounded-xl bg-obsidian-950 border border-obsidian-600 px-4 py-3.5 text-center text-xl font-mono tracking-[0.4em] text-white"
              />
              {loginErr && <p className="text-xs text-red-400">{loginErr}</p>}
              <button disabled={loginBusy} className="w-full py-3.5 rounded-xl bg-loki-600 hover:bg-loki-500 text-obsidian-950 font-bold text-sm">
                {loginBusy ? 'Entrando...' : 'Entrar na Minha Partida'}
              </button>
            </form>

            <div className="rune-card rounded-2xl p-4 text-xs text-zinc-300 space-y-1">
              <p className="font-bold text-loki-400 uppercase tracking-wide">Regra Principal MD3</p>
              <p><strong>Ganhou:</strong> continua com o mesmo deck. <strong>Perdeu:</strong> troca para o outro deck disponível. <strong>Banido:</strong> nunca entra na partida.</p>
            </div>
          </div>
        )}

        {tab === 'bracket' && <BracketView tournament={activeT} matches={bracketMatches} />}
        {tab === 'history' && <HistoryView />}
        {tab === 'room' && (playerToken ? <PlayerRoom token={playerToken} onLogout={handleLogoutPlayer} /> : (
          <div className="max-w-sm mx-auto rune-card rounded-2xl p-6 text-center space-y-3">
            <p className="text-sm text-zinc-300">Entre com seu PIN na aba Início para acessar sua sala.</p>
            <button onClick={() => setTab('home')} className="px-4 py-2.5 rounded-xl bg-loki-600 text-obsidian-950 font-bold text-xs">Digitar meu PIN</button>
          </div>
        ))}
        {tab === 'admin' && <AdminPanel onTournamentChanged={loadPublic} />}
      </main>

      {/* Navegação Inferior Fixa MOBILE (prioridade celular!) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-obsidian-950/95 backdrop-blur border-t border-obsidian-800 safe-pb">
        <div className="grid grid-cols-5">
          {([
            ['home', 'Início', Home],
            ['bracket', 'Chave', Swords],
            ['room', 'Sala', KeyRound],
            ['history', 'Histórico', Trophy],
            ['admin', 'Admin', Shield],
          ] as [Tab, string, any][]).map(([id, label, Icon]) => (
            <button key={id} onClick={() => setTab(id)} className={`flex flex-col items-center justify-center py-2.5 text-[10px] font-semibold transition ${tab === id ? 'text-loki-400' : 'text-zinc-500'}`}>
              <Icon className="w-5 h-5 mb-0.5" />
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
