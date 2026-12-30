# Copa Loki — Torneios Marvel Snap (v3)

Plataforma completa para gestão de torneios Marvel Snap com **contas por nickname e senha**, **inscrição Pix com envio de comprovante**, **Modo Suíço + Playoffs (Top 4/8)**, **Mata-Mata**, **salas autenticadas sem PIN**, **banimento secreto (Commit-Reveal SHA-256)**, **Ranking Geral** e **Perfil do Jogador**.

## Passo a passo para atualizar seu site (Supabase + Vercel)

### 1. Banco de dados (Supabase)
1. Acesse seu projeto **`copa-loki`** no Supabase → **SQL Editor** → **New query**.
2. Cole todo o conteúdo de **`supabase/schema.sql`** e clique em **Run**.
3. Garanta que seu usuário de ADM esteja na tabela `public.profiles` com `role = 'admin'`:
   ```sql
   INSERT INTO public.profiles (user_id, nickname, nickname_normalized, full_name, role)
   VALUES ('SEU_USER_ID_DO_AUTH', 'AdminLoki', 'adminloki', 'Seu Nome', 'admin')
   ON CONFLICT (user_id) DO UPDATE SET role = 'admin';
   ```
   *(Substitua `SEU_USER_ID_DO_AUTH` pelo UID da sua conta em Authentication → Users.)*

### 2. Publicar as 3 Edge Functions (pelo `cmd` do Windows)
Abra o **Prompt de Comando (`cmd`)** dentro da pasta do projeto extraído e rode:

```cmd
npx supabase login
npx supabase link --project-ref veujlcqttlgilzdzxwhk
npx supabase functions deploy auth-api --no-verify-jwt --yes
npx supabase functions deploy tournament-action --yes
npx supabase functions deploy admin-action --yes
```

> Use **`--no-verify-jwt`** apenas em `auth-api` (para permitir cadastro e login).

### 3. Subir os arquivos para o GitHub
Substitua os arquivos do seu repositório `copa-loki` pelos arquivos desta pasta (sem apagar o `.env` da Vercel — as variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` continuam exatamente iguais).
Assim que o push for feito, a **Vercel** faz o deploy automático!
