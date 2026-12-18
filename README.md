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
- **Liberações**: gerar liberação com credencial provisória e mensagem pronta para o
  cliente (copiar ou WhatsApp), validade, bloqueio suave registrado com motivo e
  tolerância configurável, reativação, editar/excluir. Nesta fase registra e gera a
  credencial — a criação automática da conta nos sistemas é fase 2.
- **Relatório**: por produto e período, recebido × a receber, recebido por forma,
  receita recorrente mensal, clientes ativos, PDF (imprimir) e Excel (CSV `;`).
- **Tráfego**: estado vazio honesto, passo a passo do Umami grátis, campo para o
  Website ID e link do painel Umami, código de instalação montado para colar no site.
  Sem dado inventado.
- **Ajustes**: backup/exportar/importar JSON (sem senha e sem contatos de recuperação),
  email/telefone de recuperação, tolerância de bloqueio, trocar senha (gera código novo
  e mantém os contatos), apagar exemplos, apagar tudo.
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

## Limites honestos

- A nuvem só liga depois que Francisco rodar o SQL, criar o usuário e preencher o
  `config.js` (passo a passo no pacote). Até lá, o painel abre no modo local.
- Sem internet, a sincronização espera: os dados ficam salvos no aparelho e sobem
  na próxima alteração/sincronização manual em Ajustes.
- Pagamento continua confirmado manualmente. Checkout automático (Mercado Pago:
  Pix, cartão, parcelado, assinatura + webhook liberando) é o próximo passo,
  fora desta entrega.
- Liberação registra e gera credencial; não cria conta automaticamente nos sistemas.
- Tráfego (Umami) fora desta entrega: aba pronta, falta criar a conta grátis e
  instalar o código no site; sem histórico anterior.

## Publicação (quando Francisco aprovar)

Repositório `painel-taconferidopro` já existe e o painel está no ar em
https://painel-taconferidopro.vercel.app. Atualizar: conteúdo do zip por cima do
clone, commit, Push origin. O link público não expõe dados: na nuvem, login + RLS;
no modo local, cada aparelho tem os seus atrás da senha.
