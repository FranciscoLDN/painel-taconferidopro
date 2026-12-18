# Ligar a nuvem do Painel Tá ConferidoPro — passo a passo

Um passo de cada vez. Usa o **mesmo projeto Supabase do ContemplaPro** — não precisa
criar conta nem projeto novo. Tempo estimado: 10 minutos.

> Nunca mande senha, chave `service_role` ou código pelo chat. A única chave que vai
> para o arquivo `config.js` é a **anon public**, que é pública por design.

## 1. Criar as tabelas do painel

1. Abra o Supabase e entre no projeto do ContemplaPro.
2. Menu da esquerda → **SQL Editor** → **New query**.
3. Abra o arquivo **`supabase-painel.sql`** deste pacote, copie tudo e cole na tela.
4. Clique em **Run**. Tem que aparecer sucesso (sem erro vermelho).
   Pode rodar de novo se precisar — não duplica nada.

Isso cria `painel_vendas`, `painel_liberacoes` e `painel_config`, com regra de
segurança (RLS): só o seu usuário enxerga e mexe nos seus dados.

## 2. Conferir o login por email

1. Menu da esquerda → **Authentication** → **Providers** (ou **Sign In / Providers**).
2. **Email** precisa estar **ativado** (Enabled). Se não estiver, ative e salve.
3. Ainda em Authentication → **URL Configuration**:
   - **Site URL**: `https://painel-taconferidopro.vercel.app`
   - **Redirect URLs**: adicione `https://painel-taconferidopro.vercel.app`
   - Salve. É para esse endereço que o link de recuperação de senha volta.

## 3. Criar o seu usuário

1. **Authentication** → **Users** → **Add user** → **Create new user**.
2. Email: o seu email. Senha: crie uma senha só do painel (anote em lugar seguro).
3. Marque **Auto Confirm User** (para não precisar confirmar por email) e crie.

> Se você já tiver usuário nesse projeto com o mesmo email, use ele — não crie outro.

## 4. Copiar URL e anon key para o config.js

1. Menu da esquerda → **Settings** (engrenagem) → **API**.
2. Copie a **Project URL** (algo como `https://xxxx.supabase.co`).
3. Copie a chave **anon public**.
4. Abra o arquivo **`config.js`** deste pacote e preencha:

```js
window.PAINEL_SUPABASE_CONFIG = {
  url: "https://xxxx.supabase.co",
  anonKey: "cole-a-anon-public-aqui",
  painelUrl: "https://painel-taconferidopro.vercel.app"
};
```

Não cole a chave `service_role` em lugar nenhum do painel.

## 5. Publicar e testar

1. Publique o pacote como sempre: conteúdo do zip por cima do clone
   `painel-taconferidopro`, commit `Painel fase 2 nuvem`, **Push origin**.
2. Abra https://painel-taconferidopro.vercel.app — a tela inicial vira
   **Entrar com email**. Entre com o email e a senha do passo 3.
3. Na primeira entrada, o que estiver neste aparelho (sem os exemplos) sobe para a
   nuvem. Depois, abra no celular e no computador: os dados são os mesmos.
4. Teste a recuperação: saia, toque em **Esqueci a senha**, peça o link e abra o
   email. O link volta para o painel pedindo a senha nova.

Se algo travar, me mande o print da tela — sem mostrar senha nem chave.

> **Erro "permission denied for table painel_liberacoes"?** Faltavam permissões
> (GRANT) nas tabelas. Cole o arquivo **`supabase-correcao-permissoes.sql`** no
> SQL Editor e clique em Run (não apaga nada). Depois volte ao painel e toque em
> **Ajustes → Sincronizar agora**. A senha nova que você tentou salvar já pode ter
> salvado — entre com ela; se não entrar, peça um link novo em Esqueci a senha.
> Ao atualizar o pacote, **não sobrescreva o `config.js` já preenchido**.

## O que fica para depois (não ativar agora)

- **Telefone/SMS**: recuperação por SMS exige provedor pago (ex.: Twilio), com custo
  por mensagem. Só vale se o email não bastar.
- **Checkout Mercado Pago** (Pix/cartão/parcelado/recorrência liberando sozinho):
  próximo passo, com teste de valor simbólico antes de produção.
- **Tráfego Umami**: criar a conta grátis e instalar o código no site; a aba
  Tráfego do painel já está pronta para receber o ID.

## Reserva local

O modo local continua existindo: na tela de entrada, **Usar modo local (reserva)**.
Ele guarda dados só naquele aparelho, com a senha e o código de recuperação antigos.
Use só se a nuvem estiver fora do ar — o normal é entrar com email.
