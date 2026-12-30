import { createClient } from '@supabase/supabase-js';

export const PIX_CPF = '022.629.106-50';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isConfigured = Boolean(url && anonKey);

export const supabase = createClient(
  url || 'https://placeholder.supabase.co',
  anonKey || 'placeholder-key'
);

export function getAvatarUrl(avatarPath?: string | null): string | null {
  if (!avatarPath || !isConfigured) return null;
  const { data } = supabase.storage.from('avatars').getPublicUrl(avatarPath);
  return data?.publicUrl || null;
}

export async function callFn<T = any>(
  fnName: 'auth-api' | 'tournament-action' | 'admin-action',
  body: Record<string, any>
): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;

  const { data, error } = await supabase.functions.invoke(fnName, {
    body,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });

  if (error) {
    let msg = error.message || 'Erro ao comunicar com o servidor.';
    try {
      const ctx = (error as any).context;
      if (ctx && typeof ctx.json === 'function') {
        const j = await ctx.json();
        if (j?.error) msg = j.error;
      }
    } catch {
      // ignora
    }
    throw new Error(msg);
  }
  if (data && typeof data === 'object' && 'error' in data && (data as any).error) {
    throw new Error(String((data as any).error));
  }
  return data as T;
}

export function formatBRL(val: number): string {
  return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'A definir';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'A definir';
  }
}

export function formatCountdown(deadlineIso: string | null | undefined): { label: string; expired: boolean } {
  if (!deadlineIso) return { label: '—', expired: false };
  const diff = new Date(deadlineIso).getTime() - Date.now();
  if (diff <= 0) return { label: 'Prazo encerrado', expired: true };
  const totalMin = Math.floor(diff / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return { label: `${d}d ${rh}h`, expired: false };
  }
  return { label: `${h}h ${m}min`, expired: false };
}
