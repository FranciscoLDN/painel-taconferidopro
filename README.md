# Painel Tá ConferidoPro — fase 1

Painel separado de vendas da Tá ConferidoPro (aprovado em 18/12/2026).
Proposta original: `workspace/proactivity/painel-vendas-taconferidopro-2026-12-18/proposta.md`.

## O que tem

- **Acesso só do Francisco**: senha criada no primeiro acesso, cadastro de email e/ou
  telefone de recuperação (também editável em Ajustes), código de recuperação mostrado
  uma vez, dados **só neste aparelho** (localStorage), backup JSON em Ajustes. A tela
  **Esqueci a senha** mostra os destinos mascarados e já tem o fluxo de pedir/digitar
  código preparado. Sem nuvem nesta fase — deixar claro na tela, como está.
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

## Recuperação por email/telefone — fase 1 x fase 2

Na fase 1, email e telefone são apenas **cadastrados localmente** no primeiro acesso
ou em Ajustes e aparecem mascarados na tela **Esqueci a senha**. O painel **não envia**
código por email nem SMS: sem servidor/nuvem, não existe quem envie, valide o código
com segurança e autorize a troca. Fingir o envio seria enganar. O caminho que funciona
hoje continua sendo o **código de recuperação guardado**.

Caminho da fase 2:

1. **Email com Supabase Auth** (grátis no plano atual): criar/ativar o projeto e o
   usuário do Francisco, ligar login por email/senha, configurar URL de retorno e
   template de recuperação em português, testar com email real e só então trocar a
   tela local pelo fluxo do Supabase. Confirmar limites do envio embutido e, se o volume
   ou a entregabilidade pedir, ligar SMTP próprio. Nunca pedir senha, chave ou código
   pelo chat.
2. **Telefone/SMS como opção paga**: Supabase Auth por telefone exige provedor de SMS
   contratado (por exemplo Twilio ou equivalente), com custo por mensagem e possíveis
   exigências de cadastro do remetente. Só ligar se o email não bastar.
3. **Verificação dos contatos**: ao migrar, confirmar email/telefone com código ou link
   antes de confiar neles para recuperação; manter limite de tentativas, expiração curta
   do código e mensagens que não revelem se um contato existe.
4. **Migração dos dados**: vendas/liberações saem do localStorage para tabelas com
   acesso restrito ao usuário do Francisco; backup JSON continua como cópia de segurança.

## Limites honestos da fase 1

- Dados só neste aparelho/navegador; sem backup, trocar de aparelho perde os dados.
- Recuperação por email/telefone ainda não envia código; só o código guardado recupera hoje.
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
