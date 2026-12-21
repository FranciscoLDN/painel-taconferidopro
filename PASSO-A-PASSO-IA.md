# Painel Tá ConferidoPro — Assistente IA (v21)

Mesmo padrão do ContemplaPro: botão flutuante **✨ IA** (verde do Pro) em
todas as telas, focos **Resumo do dia / Vendas e liberações / Financeiro /
Cobrança sugerida** + pergunta livre, e **agentes de acompanhamento**
(lembrete por texto, alertas de vencimento e WhatsApp pronto um a um).

A boa notícia: **a chave e o crédito já existem**. Painel e ContemplaPro
usam o mesmo projeto Supabase, então a `IA_API_KEY` que já está nos Secrets
vale para os dois. Não precisa criar outra chave nem comprar mais crédito.

## Para publicar (3 passos, uma vez só)

### 1. Publicar o pacote v21 no GitHub
Extrair o zip, copiar o **conteúdo** por cima do clone
`painel-taconferidopro`, commit `Painel v21 assistente IA`, Push origin,
fechar/reabrir uma vez. Link o mesmo.

> ⚠️ O pacote **não tem `config.js`** de propósito: o seu `config.js`
> preenchido no clone fica como está. Nunca sobrescreva ele.

### 2. Rodar o SQL do contador/limite
Supabase → **SQL Editor** → colar o conteúdo inteiro de
`supabase-painel-ia.sql` → **Run**. É idempotente (pode rodar de novo).
Ele cria só o contador mensal da IA do painel (limite padrão:
**500 análises/mês**), separado do contador das empresas do ContemplaPro.

### 3. Criar a Edge Function `painel-ia`
Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**:

- Function name: `painel-ia` — exatamente assim, **sem hífen no fim**
  (foi o hífen final que quebrou a primeira função do ContemplaPro).
- Apagar o código de exemplo e colar o conteúdo inteiro de
  `supabase/funcoes-para-colar/painel-ia.ts`.
- **Verify JWT: ligado**.
- **Deploy function**.

Não precisa mexer em Secrets: `IA_API_KEY`, `PAINEL_OWNER_EMAIL` e os
demais já existem. Só se quiser mudar o limite mensal, crie o Secret
`IA_PAINEL_LIMITE_MENSAL` com o número desejado (ex.: `300`).

## Como funciona

- **Só você**: a função confere sua sessão e só responde para o dono do
  painel (mesma trava das Empresas/Tráfego). Sem login na nuvem, o painel
  mostra análise de **exemplo** por regras, rotulada, sem custo.
- **Limite e custo**: cada análise conta 1 no mês; a tela mostra
  "X de 500 análises". Falha do provedor não conta. O custo sai do mesmo
  crédito pré-pago da IA (fração de centavo por análise no modelo
  econômico).
- **Privacidade**: para a IA vai só um retrato resumido — totais, valores,
  datas e primeiros nomes. Telefone, email, senha provisória e documento
  nunca são enviados.
- **Agentes**: escreva "me lembra amanhã às 9h de ligar para Maria" e
  toque em **Criar lembrete**. Entende hoje, amanhã, depois de amanhã,
  daqui a X dias, data dd/mm, dia da semana e hora. O lembrete sincroniza
  na nuvem e vira alerta no botão IA. Alertas de venda vencida, liberação
  vencendo e conta vencida aparecem sozinhos, com **WhatsApp pronto**
  (abre a conversa com a mensagem escrita para você conferir e enviar,
  um a um — nada é disparado sozinho).

## Se der erro

- "A função painel-ia ainda não foi publicada" → passo 3 (confira o nome,
  sem hífen no fim).
- "Falta rodar o supabase-painel-ia.sql" → passo 2.
- "Limite de 500 análises atingido" → esperar o mês virar ou aumentar o
  Secret `IA_PAINEL_LIMITE_MENSAL`.
- Outro erro → Edge Functions → `painel-ia` → **Logs**, print do erro
  (sem chave) que a causa aparece lá.
