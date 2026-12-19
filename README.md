# Painel Tá ConferidoPro — fase 2 (nuvem preparada)

Painel separado de vendas da Tá ConferidoPro (aprovado em 18/12/2026).
Proposta original: `workspace/proactivity/painel-vendas-taconferidopro-2026-12-18/proposta.md`.

## O que tem

- **Nuvem (fase 2, aprovada em 18/12/2026)**: código pronto para Supabase Auth —
  login por email/senha, recuperação por link no email, vendas/liberações/config nas
  tabelas `painel_vendas`, `painel_liberacoes`, `painel_config` com RLS só do usuário
  dele, sincronização automática a cada alteração. Liga ao preencher `config.js`
  (URL + anon key, públicas por design; nunca service_role). SQL pronto em
  `supabase-painel.sql` (idempotente) e passo a passo em `PASSO-A-PASSO-NUVEM.md`,
  usando o projeto Supabase que já existe (ContemplaPro). Primeira entrada na nuvem
  sobe os dados locais sem os exemplos; reserva local fica guardada no aparelho.
- **Modo local (reserva)**: senha criada no primeiro acesso, cadastro de email e/ou
  telefone de recuperação, código de recuperação mostrado uma vez, dados só neste
  aparelho, backup JSON em Ajustes. Continua funcionando sem config.js preenchido.
- **Resumo**: recebido no mês, a receber, receita recorrente, clientes ativos,
  cobranças vencidas e vencendo em 7 dias, últimas vendas.
- **Vendas / financeiro**: cadastrar venda (ContemplaPro R$ 297 único, Gestão Essencial
  R$ 79/mês, Gestão Pro R$ 197–297/mês, ImobPro Imobiliária R$ 149/249/mês, serviço
  personalizado), cliente/empresa, WhatsApp, valor, forma Pix/cartão/parcelado/
  recorrência/outro, parcelas, dia de vencimento, status pendente/pago/vencido/
  cancelado. Confirmar recebimento (recorrência avança o vencimento e reativa acesso
  bloqueado; parcelado conta parcelas), cobrar no WhatsApp um a um, editar/excluir,
  cancelar sem apagar histórico.
- **Liberações**: só acesso — gerar liberação (card "Nova liberação de acesso", a
  partir de venda já cadastrada em Vendas) com credencial provisória e mensagem
  pronta para o cliente (copiar ou WhatsApp), validade, bloqueio suave registrado
  com motivo e tolerância configurável, reativação, editar/excluir. Nesta fase
  registra e gera a credencial — a criação automática da conta nos sistemas é fase 2.
- **Vendas × Liberações sem duplicação** (19/12/2026, cache
  `painel-taconferidopro-v12-vendas-liberacoes-sem-duplicacao`): Vendas é só
  dinheiro (1 · gerar link de pagamento, 2 · cadastrar venda manual, 3 · vendas
  cadastradas, confirmar recebimento, cobrar no WhatsApp, status); Liberações é
  só acesso (nova liberação, credencial, validade, bloqueio/reativação, mensagem).
  Entre elas, só atalhos: na venda, "Liberar acesso em Liberações" / "Ver
  liberação"; na liberação, "Ver venda". Sincronização e exclusão v11 intactas.
- **Troca de abas corrigida** (19/12/2026, cache
  `painel-taconferidopro-v13-troca-de-abas`): clicar em Liberações destacava
  o menu mas mantinha a tela de Vendas. Causa: a liberação criada pelo
  webhook do Mercado Pago não tem `criadoEm`/`bloqueios`, e ordenar a aba
  Liberações quebrava com 2+ liberações (`localeCompare` de undefined) —
  o menu já tinha mudado e o conteúdo antigo ficava. Correção: dados são
  normalizados antes de montar qualquer aba e antes de salvar/sincronizar
  (`criadoEm` cai para a data do histórico/venda; o registro corrigido sobe
  para a nuvem na próxima sincronização), ordenações defensivas em todas as
  abas, conteúdo montado antes de destacar o menu (erro numa aba abre aviso
  honesto nela, nunca dessincroniza) e botão voltar/avançar troca a aba.
  Publicar só o painel; nenhuma função/webhook precisa ser republicada.
- **Empresas**: empresas compradoras do ContemplaPro (mesmo Supabase) com
  status ativa/bloqueada, gerente, vendedores e bloquear/reativar acesso com
  as mesmas regras da matriz (status + bloqueio de login + histórico), sem
  entrar no outro acesso. Lê e muda pela Edge Function `painel-empresas`
  (`supabase/functions/painel-empresas/index.ts`, Verify JWT ligado) só para
  o dono logado (`PAINEL_OWNER_EMAIL`/`PAINEL_OWNER_ID`, já cadastrados);
  passo a passo em `PASSO-A-PASSO-EMPRESAS.md`. Sem publicar a função, a aba
  mostra aviso honesto. **Nome real conferido ao vivo em 19/12/2026:** a
  função foi publicada como `painel-empresa` (sem o "s" final) e o painel
  chamava `painel-empresas` — gateway 404 sem `content-type` no CORS virava
  "Failed to fetch" com Logs vazios. Desde o cache
  `painel-taconferidopro-v15-empresas-nome-funcao` o painel tenta os dois
  nomes (só cai para o outro quando a requisição comprovadamente não
  executou: preflight barrado ou 404 `NOT_FOUND` do gateway) e lembra o
  nome que respondeu. Publicar só o painel resolve; criar depois a função
  com o nome certo e apagar a singular é opcional.
- **Financeiro** (19/12/2026, cache `painel-taconferidopro-v14-financeiro-conciliacao`):
  aba única com tudo dentro — **Lançamento Bancário** e **Cadastro de bancos**
  sempre abertos com título em negrito, **Contas a pagar e receber** (vencimento,
  baixa total/parcial, reabrir, editar, excluir, filtros), **Conciliação bancária**
  (extrato x lançamentos do sistema, só botão **Conferido**, ver conferidos/desfazer,
  editar/excluir os dois lados, importar **OFX** com prévia e anti-duplicado,
  item sem par cria o lançamento e confere) e **Relatório financeiro** PDF/Excel.
  Regra das vendas: **só venda efetivamente paga entra na conciliação**, como
  lançamento de entrada com cliente/empresa, produto, forma de pagamento e data
  (cada recebimento do histórico vira um lançamento: único, parcela e mensalidade);
  venda pendente não aparece lá. Excluir/cancelar a venda tira o lançamento e o
  item do extrato conferido com ela volta a pendente. Não lançar a mesma venda
  como conta manual. Sincroniza na nova tabela `painel_financeiro`
  (`supabase-financeiro.sql`, idempotente, RLS só do dono; passo a passo em
  `PASSO-A-PASSO-FINANCEIRO.md`). Sem rodar o SQL, o painel não quebra: vendas
  sincronizam e o financeiro fica só no aparelho, com aviso na aba. Saldo do
  banco é informado manualmente e não muda sozinho ao conferir.
- **Auditoria completa** (19/12/2026, mesma v14): painel rodado local com dados
  fictícios no formato real (inclusive webhook sem campos) em desktop e celular
  390/360px — todas as abas, gerar link (mock), venda manual/editar/excluir,
  confirmar recebimento (Pix/parcelado/recorrência), liberar/bloquear/reativar,
  empresas, relatório PDF/CSV, tráfego (mock), ajustes/backup, sincronização e
  exclusão, console. Correções: dado estranho/nulo não quebra aba (antes quebrava
  o Resumo); push não apaga venda criada pelo webhook durante a sincronização
  (antes apagava linha ausente no aparelho) e agenda rodada para puxá-la;
  edição mais nova vence no merge entre aparelhos; sincronização de fundo não
  apaga formulário sendo digitado; modal de confirmar/cancelar/bloquear relê o
  registro atual; tráfego não mistura período lento com o novo; Empresas/Tráfego
  em falha de rede mostram mensagem honesta (não "falta publicar"), tentam de
  novo uma vez (listar) e ao reabrir a aba, sem loop de retry; Ajustes na nuvem
  não mostra mais troca de senha local; gerar link exige entrada por email;
  CSV com proteção contra fórmula; copiar mensagem com reserva. A função
  `painel-empresas` ganhou CORS para prévias Vercel do painel e domínio da
  empresa — republicar só ela (Verify JWT ligado, Secrets iguais) é opcional
  e recomendado; sem republicar, o painel novo já trata o erro honestamente.
- **Documentos** (19/12/2026, cache `painel-taconferidopro-v18-documentos`):
  aba com proposta comercial e contrato de prestação de serviço editáveis.
  Formulário cliente/responsável/CPF-CNPJ/contato/cidade/produto/valor/
  implantação/prazo/início/vencimento/escopo/observações; **tipo de venda**
  para qualquer produto: mensalidade, **venda única (pagamento uma vez)** ou
  valor total do projeto. Gera o texto preenchido (preços de lançamento,
  Pix/cartão até 6x, LGPD, atraso/bloqueio, cancelamento, assinaturas),
  texto livremente editável com prévia na identidade Tá ConferidoPro✓,
  imprimir/PDF (só o documento), copiar texto e lista de salvos com
  abrir/editar, imprimir e excluir. Documentos salvos ficam em
  `settings.documentos`: salvam no aparelho, sincronizam pela tabela
  `painel_config` que já existe (sem SQL novo; merge por id, exclusão com
  lápide) e entram no backup JSON. Modelo de referência, não aconselhamento
  jurídico. **Correção junto**: a v17 tinha um erro de sintaxe na linha do
  subtítulo do Resumo (aspas sem escapar) que quebrava o script inteiro do
  painel; corrigido nesta v18.
- **Relatório**: por produto e período, recebido × a receber, recebido por forma,
  receita recorrente mensal, clientes ativos, PDF (imprimir) e Excel (CSV `;`).
- **Tráfego**: medição Umami já instalada no site (Website ID
  `edcd4a9d-54f7-4445-bad4-718b1d083bc0`). A aba mostra visitantes, páginas
  vistas e cliques demo/WhatsApp/grátis/Instagram por 24h/7/30/90 dias, com
  demonstrações e gratuitas por produto, lendo pela Edge Function
  `painel-umami` (`supabase/functions/painel-umami/index.ts`) só para o usuário
  dono logado. A função usa o caminho regional do Umami Cloud
  (`/analytics/eu|us/api/...`, região descoberta pelo redirecionamento do
  Share; o caminho sem região devolve HTML, não JSON). Segredo fica nos
  Supabase Secrets: `UMAMI_SHARE_SLUG` (slug puro ou URL completa) no Hobby
  grátis ou `UMAMI_API_KEY` no Pro (API não incluída no Hobby, conferido em
  18/12/2026), mais `PAINEL_OWNER_EMAIL`. Sem configurar, fallback honesto com
  link para o Umami e passo a passo em `PASSO-A-PASSO-TRAFEGO.md`. Share URL
  embutido é opcional e público para quem tiver o link.
- **Ajustes**: backup/exportar/importar JSON (sem senha e sem contatos de recuperação),
  email/telefone de recuperação, tolerância de bloqueio, trocar senha (gera código novo
  e mantém os contatos), apagar exemplos, apagar tudo.
- **Exclusão que fica excluída** (corrigido em 18/12/2026 à noite, cache
  `painel-taconferidopro-v11-exclusao-vendas`): excluir venda/liberação grava o id
  num registro de exclusões dentro dos ajustes (`settings.excluidos`), que
  sincroniza pela `painel_config`. O merge nuvem × aparelho ignora ids excluídos
  dos dois lados e o push apaga a linha da nuvem — antes, a venda excluída
  ressuscitava na sincronização seguinte. Vale também para apagar exemplos,
  apagar tudo e importar backup (substituir); importar um backup que contém o
  item restaura e limpa o registro dele. Exclusão feita durante uma
  sincronização entra na fila e roda outra rodada. Sem SQL novo e sem mexer em
  Edge Function: publicar só o painel (não sobrescrever o `config.js`
  preenchido do clone; não republicar o webhook a partir deste pacote, cuja
  cópia é anterior à versão com email de boas-vindas).
- Dados de exemplo marcados com etiqueta "exemplo", apagáveis em Ajustes.
- PWA instalável, menu lateral no computador e inferior no celular, padrão limpo
  navy/verde check dos sistemas.

## Recuperação de senha

- **Na nuvem**: link enviado para o email (Supabase Auth), volta para o painel
  pedindo a senha nova. É o caminho principal.
- **Telefone/SMS**: opção paga (provedor de SMS contratado, custo por mensagem).
  Documentado, não ativado — só se o email não bastar.
- **Modo local (reserva)**: código de recuperação guardado; email/telefone
  cadastrados aparecem mascarados, sem envio.

## Correção 18/12/2026 — "permission denied for table painel_liberacoes"

Erro real ao salvar senha nova pelo link de recuperação. Causa dupla:

1. **Faltavam GRANTs** para `authenticated` nas tabelas `painel_*` no
   `supabase-painel.sql` (RLS + policy não substituem GRANT; sem GRANT a API
   responde `permission denied`). Corrigido no SQL principal e em
   `supabase-correcao-permissoes.sql` (curto, idempotente, não apaga dados) —
   colar no SQL Editor do Supabase e Run.
2. **A senha já tinha salvado**: o código salvava a senha e depois sincronizava
   no mesmo bloco; o erro de sincronização aparecia como "Não salvou". Agora
   salvar senha e sincronizar são etapas separadas: senha salva primeiro, entra
   no painel mesmo se a sincronização falhar, com aviso de pendência. Se a
   leitura inicial da nuvem falhar, nada é empurrado até reler (para não apagar
   dado da nuvem); ao sincronizar de novo, junta nuvem + aparelho.

Ao publicar esta atualização, **manter o `config.js` já preenchido** no clone
(o do pacote é o modelo em branco; sobrescrever desliga a nuvem até preencher
de novo).

## Limites honestos

- A nuvem só liga depois que Francisco rodar o SQL, criar o usuário e preencher o
  `config.js` (passo a passo no pacote). Até lá, o painel abre no modo local.
- Sem internet, a sincronização espera: os dados ficam salvos no aparelho e sobem
  na próxima alteração/sincronização manual em Ajustes.
- Pagamento continua confirmado manualmente. Checkout automático (Mercado Pago:
  Pix, cartão, parcelado, assinatura + webhook liberando) é o próximo passo,
  fora desta entrega.
- Liberação registra e gera credencial; não cria conta automaticamente nos sistemas.
- Tráfego: código instalado e contando desde 18/12/2026, sem histórico
  anterior. Números dentro do painel só depois de Francisco criar o Share URL
  (Hobby) ou API key (Pro), cadastrar os Secrets e publicar a Edge Function
  seguindo `PASSO-A-PASSO-TRAFEGO.md`; até lá a aba mostra o fallback com link
  para o Umami, sem número inventado.

## Publicação (quando Francisco aprovar)

Repositório `painel-taconferidopro` já existe e o painel está no ar em
https://painel-taconferidopro.vercel.app. Atualizar: conteúdo do zip por cima do
clone, commit, Push origin. O link público não expõe dados: na nuvem, login + RLS;
no modo local, cada aparelho tem os seus atrás da senha.

## Checkout de teste (18/12/2026)

Aba Vendas ganhou o cartão **Checkout Mercado Pago — teste**: escolher produto/plano,
empresa e email do comprador de teste, aceitar os termos e tocar em
**Gerar link de pagamento (teste)**. Chama a Edge Function `criar-pagamento`,
mostra o link para abrir/copiar e traz a venda pendente criada no servidor para o
painel (para a sincronização não apagá-la). Valor cobrado é o simbólico dos
Secrets (`CHECKOUT_VALOR_TESTE=1`); nenhum dinheiro real.

⚠️ A função `criar-pagamento` precisou de CORS para a origem do painel
(`painel-taconferidopro.vercel.app`), além do site. A versão corrigida está em
`supabase/functions/criar-pagamento/index.ts` neste pacote: **republicar essa
função** no Supabase (substituir o código, Deploy, Verify JWT OFF como antes)
antes de testar o botão. Ao publicar o painel, **não sobrescrever o
`config.js` já preenchido**.
