import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse, sha256Hex } from '../_shared/crypto.ts';

function normalizeNick(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

async function syntheticEmail(nickNorm: string): Promise<string> {
  const hash = await sha256Hex(`copaloki:${nickNorm}`);
  return `${hash.slice(0, 24)}@players.copaloki.local`;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const adminClient = createClient(supabaseUrl, serviceKey);
    const body = await req.json();
    const { action } = body;

    if (action === 'register') {
      // Proteção anti-bot 1: limite por IP (hash SHA-256) e limite global
      const rawIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        || req.headers.get('cf-connecting-ip')
        || 'unknown';
      const ipHash = await sha256Hex(`copaloki-ip:${rawIp}`);

      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();

      const [{ count: ipCount }, { count: globalCount }] = await Promise.all([
        adminClient.from('register_attempts').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('attempted_at', oneHourAgo),
        adminClient.from('register_attempts').select('id', { count: 'exact', head: true }).gte('attempted_at', tenMinAgo),
      ]);

      if ((ipCount || 0) >= 5) {
        return jsonResponse({ error: 'Limite de cadastros atingido neste aparelho/rede. Aguarde 1 hora.' }, 429);
      }
      if ((globalCount || 0) >= 20) {
        return jsonResponse({ error: 'Muitos cadastros neste momento. Tente novamente em alguns minutos.' }, 429);
      }

      // Proteção anti-bot 2: Cloudflare Turnstile opcional (ativa automaticamente se TURNSTILE_SECRET_KEY existir)
      const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY');
      if (turnstileSecret) {
        const token = String(body.turnstileToken || '');
        if (!token) return jsonResponse({ error: 'Confirme a verificação de segurança (não sou um robô).' }, 400);
        const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ secret: turnstileSecret, response: token }),
        });
        const verifyJson = await verifyRes.json();
        if (!verifyJson?.success) {
          return jsonResponse({ error: 'Falha na verificação de segurança. Recarregue e tente novamente.' }, 400);
        }
      }

      await adminClient.from('register_attempts').insert({ ip_hash: ipHash });

      const nickname = String(body.nickname || '').trim();
      const fullName = String(body.fullName || '').trim();
      const password = String(body.password || '');
      const confirmPassword = String(body.confirmPassword || '');

      if (nickname.length < 2 || nickname.length > 24) {
        return jsonResponse({ error: 'Nickname deve ter entre 2 e 24 caracteres.' }, 400);
      }
      if (fullName.length < 3 || fullName.length > 80) {
        return jsonResponse({ error: 'Informe seu nome completo (visível apenas ao ADM).' }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: 'A senha precisa ter pelo menos 6 caracteres.' }, 400);
      }
      if (password !== confirmPassword) {
        return jsonResponse({ error: 'A confirmação de senha não confere.' }, 400);
      }

      const nickNorm = normalizeNick(nickname);
      const { data: exists } = await adminClient
        .from('profiles')
        .select('user_id')
        .eq('nickname_normalized', nickNorm)
        .maybeSingle();

      if (exists) {
        return jsonResponse({ error: 'Este nickname já está em uso. Escolha outro.' }, 409);
      }

      const email = await syntheticEmail(nickNorm);
      const { data: created, error: cErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nickname },
      });

      if (cErr || !created.user) {
        return jsonResponse({ error: cErr?.message || 'Erro ao criar conta.' }, 500);
      }

      const { error: pErr } = await adminClient.from('profiles').insert({
        user_id: created.user.id,
        nickname,
        nickname_normalized: nickNorm,
        full_name: fullName,
        role: 'player',
      });

      if (pErr) {
        await adminClient.auth.admin.deleteUser(created.user.id);
        return jsonResponse({ error: 'Erro ao salvar perfil do jogador.' }, 500);
      }

      const pubClient = createClient(supabaseUrl, anonKey);
      const { data: signIn } = await pubClient.auth.signInWithPassword({ email, password });

      return jsonResponse({
        ok: true,
        session: signIn.session,
        profile: { user_id: created.user.id, nickname, full_name: fullName, role: 'player', avatar_path: null },
      });
    }

    if (action === 'login') {
      const nickname = String(body.nickname || '').trim();
      const password = String(body.password || '');
      if (!nickname || !password) {
        return jsonResponse({ error: 'Informe nickname e senha.' }, 400);
      }

      const nickNorm = normalizeNick(nickname);
      const sinceIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { count } = await adminClient
        .from('login_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('nickname_normalized', nickNorm)
        .eq('succeeded', false)
        .gte('attempted_at', sinceIso);

      if ((count || 0) >= 6) {
        return jsonResponse({ error: 'Muitas tentativas seguidas. Aguarde 15 minutos ou peça ao ADM para redefinir sua senha.' }, 429);
      }

      // Permite também login direto por e-mail caso seja conta de ADM criada pelo dashboard
      const isEmail = nickname.includes('@');
      const email = isEmail ? nickname.toLowerCase() : await syntheticEmail(nickNorm);

      const pubClient = createClient(supabaseUrl, anonKey);
      const { data: signIn, error: sErr } = await pubClient.auth.signInWithPassword({ email, password });

      await adminClient.from('login_attempts').insert({
        nickname_normalized: nickNorm,
        succeeded: !sErr && Boolean(signIn.session),
      });

      if (sErr || !signIn.session || !signIn.user) {
        return jsonResponse({ error: 'Nickname ou senha incorretos.' }, 401);
      }

      const { data: profile } = await adminClient
        .from('profiles')
        .select('user_id, nickname, full_name, avatar_path, role')
        .eq('user_id', signIn.user.id)
        .maybeSingle();

      return jsonResponse({ ok: true, session: signIn.session, profile });
    }

    if (action === 'get_avatar_upload_url') {
      const authHeader = req.headers.get('Authorization') || '';
      const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) return jsonResponse({ error: 'Faça login primeiro.' }, 401);

      const mimeType = String(body.mimeType || 'image/webp');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        return jsonResponse({ error: 'Use JPG, PNG ou WEBP.' }, 400);
      }
      const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const path = `${user.id}/avatar_${Date.now()}.${ext}`;

      const { data: up, error: upErr } = await adminClient.storage.from('avatars').createSignedUploadUrl(path);
      if (upErr || !up) return jsonResponse({ error: 'Erro ao preparar envio da foto.' }, 500);

      await adminClient.from('profiles').update({ avatar_path: path, updated_at: new Date().toISOString() }).eq('user_id', user.id);
      return jsonResponse({ ok: true, signedUrl: up.signedUrl, path });
    }

    return jsonResponse({ error: 'Ação inválida.' }, 400);
  } catch (err) {
    return jsonResponse({ error: (err as Error).message || 'Erro interno.' }, 500);
  }
});
