# Painel v26 — adicional de IA junto com a liberação

Opções: **Sem IA**, **IA Essencial — 200 análises/mês (R$ 29/mês)** e
**IA Completa — 500 análises/mês (R$ 49/mês)**. O limite é por empresa/mês;
gerente e vendedores usam o mesmo limite.

## Como usar
1. Em **Liberações → Nova liberação de acesso**, escolha a venda.
2. Informe o **email da empresa no sistema** e o **Adicional de IA**.
3. Clique **Gerar liberação**: o acesso nasce e, no ContemplaPro, a IA é
   ativada junto (empresa localizada pelo email). Se a empresa ainda não
   existir com esse email, a liberação guarda a escolha como **ativação
   pendente** — aplique depois em **Empresas** ou editando a liberação.
4. Em **Empresas**, cada empresa mostra IA ligada/desligada, limite e uso do
   mês; troque Sem/200/500 e clique **Salvar IA**. Editar a liberação também
   reaplica a escolha.

## Ativação (uma vez)
1. Publique o pacote v26 por cima do clone `painel-taconferidopro`
   (o pacote **não tem config.js**), commit `Painel v26 IA adicional`, Push.
2. Republicque a Edge Function existente de empresas — nome exato como já
   está no seu Supabase (`painel-empresa` ou `painel-empresas`, sem hífen no
   começo/fim) — colando `supabase/funcoes-para-colar/painel-empresas.ts`
   inteiro, **Verify JWT ligado**, Deploy.
3. O SQL da IA (`adicionar-analise-ia.sql`) já foi rodado; nenhum SQL novo,
   nenhum Secret novo.
