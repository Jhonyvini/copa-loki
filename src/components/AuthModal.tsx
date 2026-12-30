import { useState } from 'react';
import { LogIn, UserPlus, X } from 'lucide-react';
import { callFn, supabase } from '../lib/supabase';
import { Profile } from '../lib/types';

interface Props {
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onSuccess: (profile: Profile) => void;
}

export default function AuthModal({ initialMode = 'login', onClose, onSuccess }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [nickname, setNickname] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await callFn<{ session: any; profile: Profile }>('auth-api', {
          action: 'register',
          nickname,
          fullName,
          password,
          confirmPassword,
        });
        if (res.session) {
          await supabase.auth.setSession({
            access_token: res.session.access_token,
            refresh_token: res.session.refresh_token,
          });
        }
        onSuccess(res.profile);
      } else {
        const res = await callFn<{ session: any; profile: Profile }>('auth-api', {
          action: 'login',
          nickname,
          password,
        });
        if (res.session) {
          await supabase.auth.setSession({
            access_token: res.session.access_token,
            refresh_token: res.session.refresh_token,
          });
        }
        onSuccess(res.profile);
      }
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Erro ao autenticar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="rune-card relative w-full max-w-md rounded-2xl p-6">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-400 hover:bg-obsidian-700 hover:text-white"
          aria-label="Fechar"
        >
          <X className="h-5 w-5" />
        </button>

        <h2 className="font-display text-xl font-bold text-white">
          {mode === 'login' ? 'Entrar na Copa Loki' : 'Criar Conta'}
        </h2>
        <p className="mt-1 text-xs text-zinc-400">
          {mode === 'login'
            ? 'Use seu nickname no jogo e sua senha.'
            : 'Seu nome real fica privado e visível apenas para o ADM.'}
        </p>

        <div className="mt-4 flex gap-2 rounded-xl bg-obsidian-950 p-1">
          <button
            type="button"
            onClick={() => { setMode('login'); setError(''); }}
            className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'login' ? 'bg-loki-500 text-obsidian-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Entrar
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(''); }}
            className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'register' ? 'bg-loki-500 text-obsidian-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Cadastrar
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              {mode === 'login' ? 'Nickname no jogo' : 'Nickname no jogo (único)'}
            </label>
            <input
              type="text"
              required
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Ex: LokiBR"
              className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-loki-500"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Nome completo <span className="text-zinc-500">(só o ADM vê)</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Seu nome real"
                className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-loki-500"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">Senha</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-loki-500"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Confirmar senha</label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a senha"
                className="w-full rounded-xl border border-obsidian-600 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-loki-500"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-loki-500 py-2.5 text-sm font-bold text-obsidian-950 transition hover:bg-loki-400 disabled:opacity-60"
          >
            {mode === 'login' ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {loading ? 'Aguarde...' : mode === 'login' ? 'Entrar' : 'Criar conta'}
          </button>
        </form>
      </div>
    </div>
  );
}
