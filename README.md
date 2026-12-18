# Painel Tá ConferidoPro — fase 1

Painel separado de vendas da Tá ConferidoPro (aprovado em 18/12/2026).
Proposta original: `workspace/proactivity/painel-vendas-taconferidopro-2026-12-18/proposta.md`.

## O que tem

- **Acesso só do Francisco**: senha criada no primeiro acesso, código de recuperação
  mostrado uma vez, dados **só neste aparelho** (localStorage), backup JSON em Ajustes.
  Sem nuvem nesta fase — deixar claro na tela, como está.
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
- **Ajustes**: backup/exportar/importar JSON (sem senha), tolerância de bloqueio,
  trocar senha (gera código novo), apagar exemplos, apagar tudo.
- Dados de exemplo marcados com etiqueta "exemplo", apagáveis em Ajustes.
- PWA instalável, menu lateral no computador e inferior no celular, padrão limpo
  navy/verde check dos sistemas.

## Limites honestos da fase 1

- Dados só neste aparelho/navegador; sem backup, trocar de aparelho perde os dados.
- Pagamento é confirmado manualmente (Pix/cartão por fora). Checkout automático
  (Mercado Pago: Pix, cartão, parcelado, assinatura + webhook liberando) é a fase 2.
- Liberação registra e gera credencial; não cria conta automaticamente nos sistemas.
- Tráfego só conta depois de instalar o código do Umami no site; sem histórico anterior.

## Publicação (quando Francisco aprovar)

Mesmo fluxo dos outros sistemas: repositório novo no GitHub (sugerido
`painel-taconferidopro` — conferir disponibilidade antes), conteúdo do zip por cima
do clone, commit, Push origin, importar na Vercel. Como é painel interno com dados
locais, o link público não expõe dados de ninguém: cada aparelho tem os seus, atrás
da senha criada no primeiro acesso.
