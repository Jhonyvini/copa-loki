import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isConfigured = Boolean(url && anon);
export const supabase = createClient(url || 'https://placeholder.supabase.co', anon || 'placeholder');

export async function callFn<T = any>(
  fn: 'player-auth' | 'match-action' | 'admin-action',
  body: Record<string, unknown>,
  opts?: { playerToken?: string; adminToken?: string }
): Promise<T> {
  if (!isConfigured) throw new Error('Supabase não configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.');
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: anon! };
  if (opts?.playerToken) headers['x-player-token'] = opts.playerToken;
  if (opts?.adminToken) headers['Authorization'] = `Bearer ${opts.adminToken}`;
  const res = await fetch(`${url}/functions/v1/${fn}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro HTTP ${res.status}`);
  return data as T;
}

export function getBaseName(raw: string | null | undefined): string {
  if (!raw || raw === 'BYE') return '';
  return raw.trim().replace(/\s*(?:[#\-]?\(?2\)?)$/i, '').trim().toLowerCase();
}
