# Ligar os números do Umami dentro do Painel Tá ConferidoPro

Tempo estimado: 10 minutos. Não precisa pagar nada agora.

> **Já configurou Share + Secrets + função e a aba diz “Não consegui abrir o
> Share URL”?** A causa era o caminho regional do Umami Cloud. Não mexa nos
> Secrets: só republicar a Edge Function com o código novo — Supabase →
> Edge Functions → `painel-umami` → substituir o código pelo arquivo
> `supabase/functions/painel-umami/index.ts` deste pacote → Deploy. Depois,
> aba Tráfego → **Atualizar**. Publicar o zip do painel é opcional nesta
> correção (só muda a versão do cache).

## O caminho escolhido

O site já está medindo no Umami. Para os números aparecerem dentro da aba
**Tráfego** sem expor segredo:

1. Uma **Edge Function** chamada `painel-umami` roda no Supabase.
2. Ela só responde para o seu usuário logado no painel.
3. Ela lê o Umami no servidor e devolve visitantes, páginas vistas e cliques
   em demonstração, WhatsApp, ferramentas gratuitas e Instagram.

Existem duas formas de a função ler o Umami:

- **Plano Hobby grátis (recomendado agora):** criar um **Share URL** do site e
  guardar só o slug dele nos Secrets do Supabase.
- **Plano Pro:** criar uma **API key** oficial do Umami e guardar nos Secrets.
  Conferido em 18/12/2026: o acesso à API começa no Pro, US$ 20/mês. Não vale
  pagar só para ver os mesmos números dentro do painel neste momento.

> Nunca mande API key, Share URL ou slug pelo chat. Cole direto no Supabase
> Secrets. Também não coloque nenhum dos dois no `config.js` nem no GitHub.

### Atenção sobre o Share URL

Quem tiver o Share URL consegue ver os números compartilhados sem login.
Por isso:

- compartilhe somente **Traffic → Overview** e **Traffic → Events**;
- não compartilhe Sessions, Behavior nem Growth;
- não envie o link para ninguém;
- guarde só o slug nos Secrets do Supabase;
- se um dia desconfiar que vazou, apague esse Share URL no Umami e crie outro.

## 1. Criar o Share URL no Umami (plano grátis)

1. Entre no Umami.
2. Clique em **Websites**.
3. No site **Tá ConferidoPro**, clique no ícone de editar.
4. Procure a seção **Share URL**.
5. Clique em **Add Share URL** (ou **Add**).
6. Marque somente **Traffic → Overview** e **Traffic → Events**.
7. Clique em **Save**.
8. Copie o endereço gerado. Ele tem este formato:
   `https://cloud.umami.is/share/SLUG/...`
9. Guarde somente a parte **SLUG**, logo depois de `/share/`.

Não cole esse endereço no painel nem mande no chat.

### Se um dia assinar o Pro

Em vez do Share URL: perfil → **Settings → API keys → Create key**. A chave
aparece uma vez. Cole direto no Secret `UMAMI_API_KEY` do passo 2 e apague o
Share URL se não quiser mais ele ativo.

## 2. Cadastrar os Secrets no Supabase

1. Abra o Supabase e entre no mesmo projeto do ContemplaPro/Painel.
2. No menu, clique em **Edge Functions**.
3. Abra **Secrets** (em algumas telas: **Manage secrets**).
4. Adicione um secret de cada vez e clique em **Save**:

| Nome | Valor |
|---|---|
| `PAINEL_OWNER_EMAIL` | o email que você usa para entrar no painel |
| `UMAMI_SHARE_SLUG` | o slug copiado no passo 1 **ou a URL completa do Share** — a função extrai o slug sozinha |

Se usar a API key do Pro, cadastre `UMAMI_API_KEY` no lugar de
`UMAMI_SHARE_SLUG`. Não precisa cadastrar os dois; se os dois existirem, a
função usa a API key oficial primeiro.

O Website ID já está no código da função. Só cadastre `UMAMI_WEBSITE_ID` se um
dia trocar o site medido.

## 3. Publicar a Edge Function

1. Ainda em **Edge Functions**, clique em **Deploy a new function**.
2. Escolha **Via Editor**.
3. Nome da função: `painel-umami` — exatamente assim.
4. Apague o código de exemplo do editor.
5. Abra o arquivo `supabase/functions/painel-umami/index.ts` deste pacote,
   copie tudo e cole no editor.
6. Deixe a verificação de JWT ligada (**Verify JWT: on**), se essa opção
   aparecer. Não desligue: é ela que exige login antes de a função rodar.
7. Clique em **Deploy function** e espere terminar sem erro.

Não precisa rodar SQL novo para o tráfego.

## 4. Publicar o painel atualizado

1. Extraia o zip do painel.
2. Copie o conteúdo por cima do clone `painel-taconferidopro`.
3. **Não sobrescreva o `config.js` já preenchido no clone.** O `config.js` do
   pacote é o modelo em branco; sobrescrever desliga a nuvem até preencher de
   novo.
4. Commit: `Tráfego do Umami no painel`
5. **Push origin** e espere a Vercel ficar Ready.

## 5. Testar

1. Abra https://painel-taconferidopro.vercel.app e entre com email.
2. Abra a aba **Tráfego**.
3. Confira visitantes, páginas vistas, demonstrações e WhatsApp.
4. Troque entre **24 horas**, **7 dias**, **30 dias** e **90 dias**.
5. Se acabou de clicar no site, espere alguns minutos e toque em **Atualizar**.

## Se der erro

- **“A Edge Function ainda não foi publicada”**: confira se o nome ficou
  exatamente `painel-umami` e se o deploy terminou.
- **“Falta cadastrar PAINEL_OWNER_EMAIL”**: volte ao passo 2 e confira o nome
  do secret, sem espaço.
- **“Este usuário não tem permissão”**: o email do secret precisa ser o mesmo
  email usado para entrar no painel.
- **“Não consegui abrir o Share URL”** (versões antigas da função): o Umami
  Cloud lê os dados por caminho regional (`/analytics/eu|us/api/...`); a
  função atual já descobre a região sozinha. Se aparecer, republicar a Edge
  Function com o código novo deste pacote resolve — os Secrets não mudam.
- **“O Umami não encontrou esse Share URL (404)”**: o valor do Secret não
  corresponde a um compartilhamento ativo. Confira `UMAMI_SHARE_SLUG` (slug
  puro ou URL completa, sem texto junto) e se o Share continua ativo.
- **“O Share URL está sem Overview ou sem Events”**: edite o
  compartilhamento no Umami e marque Traffic → Overview e Traffic → Events.
- **“é de outro site do Umami”**: o Share cadastrado é de outro website;
  crie o Share no site Tá ConferidoPro e atualize o Secret.
- **Números zerados**: confira no Umami se o site recebeu visitas no período.
  A medição só conta a partir da instalação no site; não há histórico anterior.
- **Painel público embutido em branco**: é opcional e pode ser bloqueado pelo
  Umami. Os cartões da aba não dependem dele; use **Abrir no Umami**.

## Segurança resumida

- API key/share slug: somente Supabase Secrets.
- Navegador: só envia a sessão do seu login no painel.
- Edge Function: confere o email dono antes de ler o Umami.
- Outros usuários do mesmo projeto Supabase não recebem os números.
- Share URL continua sendo um link público se vazar; por isso ele fica
  escondido no servidor e com poucas telas compartilhadas.
