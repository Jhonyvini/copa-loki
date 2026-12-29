import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse, sha256Hex, signEntryToken } from '../_shared/crypto.ts';

// Login único pelo PIN fixo do campeonato!
// O servidor descobre automaticamente qual inscrição pertence ao PIN
// e leva o jogador direto para a sala do confronto atual dele.
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const tokenSecret = Deno.env.get('PLAYER_TOKEN_SECRET') || serviceKey;

    const supabase = createClient(supabaseUrl, serviceKey);
    const { pin } = await req.json();
    const cleanPin = String(pin || '').trim();

    if (!cleanPin || cleanPin.length < 4) {
      return jsonResponse({ error: 'Digite seu PIN individual de 6 dígitos.' }, 400);
    }

    const { data: activeT } = await supabase
      .from('tournaments')
      .select('id, name, edition')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!activeT) {
      return jsonResponse({ error: 'Nenhum campeonato ativo no momento.' }, 404);
    }

    const expectedHash = await sha256Hex(`${activeT.id}:${cleanPin}`);
    const { data: entry } = await supabase
      .from('tournament_entries')
      .select('id, display_name, pin_version, revoked, locked_until, failed_attempts')
      .eq('tournament_id', activeT.id)
      .eq('pin_hash', expectedHash)
      .maybeSingle();

    if (!entry) {
      return jsonResponse({ error: 'PIN não encontrado neste campeonato. Confira com o administrador.' }, 401);
    }
    if (entry.revoked) {
      return jsonResponse({ error: 'Seu PIN foi revogado. Solicite um novo ao administrador.' }, 403);
    }
    if (entry.locked_until && new Date(entry.locked_until).getTime() > Date.now()) {
      return jsonResponse({ error: 'Acesso temporariamente bloqueado. Aguarde alguns minutos.' }, 429);
    }

    await supabase
      .from('tournament_entries')
      .update({ failed_attempts: 0, locked_until: null })
      .eq('id', entry.id);

    const token = await signEntryToken(
      {
        entryId: entry.id,
        tournamentId: activeT.id,
        pinVersion: entry.pin_version,
        exp: Date.now() + 14 * 24 * 60 * 60 * 1000, // 14 dias (dura o torneio inteiro!)
      },
      tokenSecret
    );

    return jsonResponse({
      token,
      entryId: entry.id,
      displayName: entry.display_name,
      tournamentName: `${activeT.name} — ${activeT.edition}`,
    });
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Erro interno.' }, 500);
  }
});
