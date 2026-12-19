# Empresas do ContemplaPro dentro do Painel Tá ConferidoPro

Tempo estimado: 5 minutos. Não precisa pagar nada e não precisa de SQL novo.

## O que muda

Nova aba **Empresas** no painel: lista as empresas compradoras do
ContemplaPro (mesmo Supabase), com status ativa/bloqueada, gerente,
vendedores e os botões **Bloquear acesso** / **Reativar acesso** — as
mesmas regras da matriz, sem precisar entrar no outro acesso.

Bloquear aqui faz o mesmo que bloquear na matriz: a empresa sai do ar e o
gerente e os vendedores não conseguem entrar (bloqueio também no login).
Reativar libera de novo, menos quem estiver bloqueado individualmente.
Cada bloqueio/reativação entra no histórico da empresa.

## Por que uma Edge Function

No ContemplaPro, listar todas as empresas é papel da matriz e o status
nunca muda direto do navegador. A função `painel-empresas` roda no
servidor, confere que quem chamou é você (dono do painel) e só então lê
ou muda. Nenhuma chave secreta vai para o navegador, para o GitHub ou
para o chat. A aba mostra só o necessário: empresa, contato, status,
gerente e vendedores — nada de simulações ou clientes das empresas.

Os Secrets do dono **já existem** (foram cadastrados para o tráfego e o
checkout): `PAINEL_OWNER_EMAIL` e `PAINEL_OWNER_ID`. Não precisa cadastrar
nada novo.

## 1. Publicar a Edge Function

1. Abra o Supabase, no mesmo projeto do ContemplaPro/Painel.
2. Menu **Edge Functions → Deploy a new function → Via Editor**.
3. Nome da função: `painel-empresas` — exatamente assim.
4. Apague o código de exemplo do editor.
5. Abra o arquivo `supabase/functions/painel-empresas/index.ts` deste
   pacote, copie tudo e cole no editor.
6. Deixe a verificação de JWT **ligada** (**Verify JWT: on**), igual à
   `painel-umami`. Não desligue.
7. Clique em **Deploy function** e espere terminar sem erro.

## 2. Publicar o painel atualizado

1. Extraia o zip do painel.
2. Copie o conteúdo por cima do clone `painel-taconferidopro`.
3. **Não sobrescreva o `config.js` já preenchido no clone.** O `config.js`
   do pacote é o modelo em branco; sobrescrever desliga a nuvem até
   preencher de novo.
4. Commit: `Empresas do ContemplaPro no painel`
5. **Push origin** e espere a Vercel ficar Ready.
6. Se a aba Empresas não aparecer de primeira, feche e reabra o painel
   uma vez (cache da versão antiga).

## 3. Testar

1. Abra https://painel-taconferidopro.vercel.app e entre com email.
2. Abra a aba **Empresas**.
3. Confira a lista: empresa, ativa/bloqueada, gerente e vendedores.
4. Se quiser provar o bloqueio, use uma empresa de teste: **Bloquear
   acesso**, confirme, tente entrar com o acesso dela no ContemplaPro
   (não deve entrar), depois **Reativar acesso** no painel.

## Se der erro

- **“Failed to fetch” / falha de conexão com Logs vazios**: confira o nome
  da função em Edge Functions. Em 19/12/2026 a função estava publicada
  como `painel-empresa` (sem o "s" final) e o painel chamava
  `painel-empresas`: o Supabase respondia 404 e o navegador mostrava só
  "Failed to fetch". Desde o cache v15 o painel aceita os dois nomes,
  então basta publicar o painel atualizado. Se um dia criar a função com
  o nome certo `painel-empresas`, pode apagar a `painel-empresa` depois
  de testar — o painel continua funcionando.
- **“Falta cadastrar PAINEL_OWNER_EMAIL…”**: volte em Edge Functions →
  Secrets e confira o nome do secret, sem espaço.
- **“Este usuário não tem permissão…”**: o email/UID dos Secrets precisa
  ser o mesmo usado para entrar no painel.
- **Lista vazia**: ainda não há empresa compradora criada no
  ContemplaPro; quando uma venda for liberada, ela aparece aqui.
- **Bloqueio parcial**: a empresa bloqueou no sistema, mas o bloqueio de
  login falhou para alguém; repita o bloqueio como a mensagem pede.

## Segurança resumida

- Só o dono logado (email/UID dos Secrets) lista e muda status.
- Chave secreta só no servidor; navegador só envia a sessão do login.
- Mesmas regras da matriz: status + bloqueio de login + histórico.
- Outros usuários do mesmo projeto Supabase não veem a lista.
