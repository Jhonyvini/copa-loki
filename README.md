# Copa Loki - Torneios Marvel Snap (Guia Rápido para Subir Hoje)

Este pacote contém a versão **final e mobile-first** pronta para testar com outras pessoas em **Supabase (grátis) + GitHub + Vercel (grátis)**.

## O que já vem pronto
- **Mobile-first** (barra inferior fixa no celular + abas por rodada no chaveamento + upload direto da câmera/galeria).
- **1 PIN fixo por inscrição para o campeonato inteiro** (envie só 1 vez no WhatsApp; o site abre automaticamente a sala atual do jogador a cada fase).
- **Até 32 inscrições** com chaveamento estilo Challonge e **troca manual de confrontos** na 1ª fase.
- **Sistema automático de 2 inscrições (`Mano` / `Mano 2`)**: evita colocar a mesma pessoa contra ela mesma na 1ª fase e prioriza **BYE** para quem tem apenas 1 inscrição.
- **Banimento Secreto Criptográfico (`SHA-256` Commit-Reveal)** com tabela `ban_secrets` bloqueada no banco.
- **Regra Principal MD3**: Ganhou mantém, perdeu troca, banido nunca é utilizado.
- **Aba pública `Histórico`** + **Admin protegido por login/senha (Supabase Auth)** com nome/edição livres, criação de novo torneio e histórico geral de jogadores.
- **Limpeza silenciosa das imagens** no Storage privado ao finalizar cada confronto (sem expor textos técnicos no site).

---

## Passo 1 — Configurar o Supabase (5 minutos)
1. Acesse [supabase.com](https://supabase.com), crie uma conta e clique em **New Project** (plano Free).
2. Vá em **SQL Editor** → **New query**, cole todo o arquivo `supabase/schema.sql` e clique em **Run**.
3. Crie seu login de **Admin**:
   - Vá em **Authentication** → **Users** → **Add user** (e-mail e senha fortes).
   - Copie o **UID** gerado e rode no **SQL Editor**:
     ```sql
     INSERT INTO public.admins (user_id, name, email, role)
     VALUES ('COLE-O-UID-AQUI', 'Admin Copa Loki', 'seu@email.com', 'superadmin');
     ```
4. No seu computador (com Node.js instalado), publique as 3 Edge Functions:
   ```bash
   npm install -g supabase
   supabase login
   supabase link --project-ref SEU_PROJECT_REF
   supabase secrets set PLAYER_TOKEN_SECRET="coloque-uma-frase-secreta-bem-grande-e-aleatoria"
   supabase functions deploy player-auth --no-verify-jwt
   supabase functions deploy match-action --no-verify-jwt
   supabase functions deploy admin-action
   ```

## Passo 2 — Subir no GitHub e Publicar na Vercel (3 minutos)
1. Crie um repositório no [github.com](https://github.com) e suba esta pasta:
   ```bash
   git init
   git add .
   git commit -m "Copa Loki v2 final"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/copa-loki.git
   git push -u origin main
   ```
2. Acesse [vercel.com](https://vercel.com) → **Add New Project** → importe `copa-loki`.
3. Adicione apenas estas 2 variáveis (**Settings → API** do Supabase):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Clique em **Deploy**. Pronto! Você recebe o link gratuito `https://seu-projeto.vercel.app` para mandar no WhatsApp e começar a testar!

> **Importante:** Nunca coloque a chave `SERVICE_ROLE_KEY` na Vercel ou no arquivo `.env`. Ela é usada apenas dentro das Edge Functions do Supabase.
