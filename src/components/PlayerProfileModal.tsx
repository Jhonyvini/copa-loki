import { useEffect, useState } from 'react';
import { Award, Camera, Percent, Shield, Swords, Trophy, X } from 'lucide-react';
import { callFn, getAvatarUrl, supabase } from '../lib/supabase';
import { optimizeDeckImage } from '../lib/imageOptimizer';
import { OverallRankingRow, Profile } from '../lib/types';

interface Props {
  userId: string;
  nickname: string;
  avatarPath?: string | null;
  stats: OverallRankingRow | null;
  currentUser: Profile | null;
  onClose: () => void;
  onAvatarUpdated: (newPath: string) => void;
}

export default function PlayerProfileModal({
  userId,
  nickname,
  avatarPath,
  stats,
  currentUser,
  onClose,
  onAvatarUpdated,
}: Props) {
  const isSelf = currentUser?.user_id === userId;
  const isAdmin = currentUser?.role === 'admin';
  const [privateFullName, setPrivateFullName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState('');
  const [localAvatar, setLocalAvatar] = useState<string | null | undefined>(avatarPath);

  useEffect(() => {
    setLocalAvatar(avatarPath);
  }, [avatarPath]);

  useEffect(() => {
    if (!isAdmin && !isSelf) return;
    supabase
      .from('profiles')
      .select('full_name')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.full_name) setPrivateFullName(data.full_name);
      });
  }, [userId, isAdmin, isSelf]);

  const handleAvatarUpload = async (file: File) => {
    setMsg('');
    setUploading(true);
    try {
      const opt = await optimizeDeckImage(file);
      const { signedUrl, path } = await callFn<{ signedUrl: string; path: string }>('auth-api', {
        action: 'get_avatar_upload_url',
        mimeType: opt.mimeType,
      });
      const putRes = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': opt.mimeType },
        body: opt.blob,
      });
      if (!putRes.ok) throw new Error('Falha ao enviar a foto.');
      setLocalAvatar(path);
      onAvatarUpdated(path);
      setMsg('Foto atualizada!');
    } catch (err) {
      setMsg((err as Error).message || 'Erro ao atualizar foto.');
    } finally {
      setUploading(false);
    }
  };

  const url = getAvatarUrl(localAvatar);
  const wins = stats?.wins || 0;
  const losses = stats?.losses || 0;
  const winRateStr = `${(stats?.winRate || 0).toFixed(1).replace('.', ',')}%`;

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

        <div className="flex items-center gap-4">
          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-loki-500/60 bg-obsidian-950">
            {url ? (
              <img src={url} alt={nickname} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center font-display text-2xl font-bold text-loki-400">
                {nickname.slice(0, 1).toUpperCase()}
              </div>
            )}
            {isSelf && (
              <label className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/55 opacity-0 transition hover:opacity-100">
                <Camera className="h-5 w-5 text-white" />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleAvatarUpload(f);
                  }}
                />
              </label>
            )}
          </div>

          <div className="min-w-0">
            <h2 className="truncate font-display text-xl font-bold text-white">{nickname}</h2>
            {(isAdmin || isSelf) && privateFullName && (
              <p className="mt-0.5 flex items-center gap-1 text-xs text-rune-gold">
                <Shield className="h-3.5 w-3.5" /> {privateFullName}
                {isAdmin && !isSelf && <span className="text-[10px] text-zinc-400">(visível só ao ADM)</span>}
              </p>
            )}
            {isSelf && (
              <p className="mt-1 text-[11px] text-zinc-400">
                {uploading ? 'Enviando foto...' : 'Toque na foto para alterar'}
              </p>
            )}
          </div>
        </div>

        {msg && <p className="mt-2 text-xs text-loki-400">{msg}</p>}

        <h3 className="mt-6 text-xs font-bold uppercase tracking-wider text-zinc-400">
          Torneios · Estatísticas
        </h3>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Swords className="h-3.5 w-3.5 text-loki-400" /> Histórico
            </div>
            <div className="mt-1 font-display text-lg font-bold text-white">
              {wins}V – {losses}D
            </div>
          </div>

          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Percent className="h-3.5 w-3.5 text-loki-400" /> Taxa de Vitória
            </div>
            <div className="mt-1 font-display text-lg font-bold text-loki-400">{winRateStr}</div>
          </div>

          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Trophy className="h-3.5 w-3.5 text-rune-gold" /> Títulos
            </div>
            <div className="mt-1 font-display text-lg font-bold text-rune-gold">{stats?.titles || 0}</div>
          </div>

          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <Award className="h-3.5 w-3.5 text-loki-400" /> Top 8
            </div>
            <div className="mt-1 font-display text-lg font-bold text-white">{stats?.top8Count || 0}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
