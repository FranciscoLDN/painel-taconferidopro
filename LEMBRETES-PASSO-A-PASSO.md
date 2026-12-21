# Lembrete automático por email (+ WhatsApp oficial preparado)

ContemplaPro **v87** e Painel **v24** (campos data/horário/email/WhatsApp; base v84/v22), mesmo backend (mesmo projeto Supabase).

Como ficou:

- **Email automático — funciona com o que já existe.** Ao criar um lembrete
  no Assistente IA (gerente/vendedor no ContemplaPro; você no Painel), com
  "Avisar por email automaticamente" marcado, o aviso sai sozinho na data e
  hora pedidas (sem hora = 09:00 de Brasília), pelo Resend já configurado,
  remetente `Tá ConferidoPro <acesso@taconferidopro.com.br>`. O destino é
  sempre o **email de login de quem criou** — ninguém agenda email para
  terceiros por aqui. Concluir/excluir o lembrete cancela o aviso.
- **WhatsApp oficial — preparado, ainda não envia.** A tela já pede seu
  telefone e a autorização (opt-in) e o servidor já sabe enviar pela API
  oficial da Meta com template aprovado. Enquanto a Meta não estiver
  configurada, fica `aguardando_configuracao` e **nada é disparado**.
  Nada de disparo irregular/massa: cada lembrete é individual e pedido
  pela própria pessoa. O "WhatsApp pronto" para cliente continua manual,
  um a um, como antes.

## Ativação (uma vez só, nesta ordem)

### 1. Publicar os dois pacotes
- ContemplaPro v84: extrair, copiar o **conteúdo** por cima do clone
  `contemplapro`, commit `ContemplaPro v84 lembrete automatico`, Push origin.
- Painel v22: extrair, copiar o **conteúdo** por cima do clone
  `painel-taconferidopro`, commit `Painel v22 lembrete automatico`, Push
  origin. ⚠️ O pacote do painel **não tem `config.js`** de propósito —
  nunca sobrescreva o seu preenchido.
- Fechar/reabrir cada um uma vez. Links os mesmos.

### 2. Rodar o SQL da fila + agendador
Supabase → **SQL Editor** → colar inteiro o
`supabase/adicionar-lembretes-automaticos.sql` → **Run**.
Ele cria a fila, a lista de opt-out do WhatsApp e o agendamento no banco
(pg_cron + pg_net) que chama a função a cada 5 minutos. Idempotente.

### 3. Criar o segredo do agendador (o mesmo em dois lugares)
Invente um valor longo e aleatório (ex.: 40 letras/números misturados).
Não mande esse valor no chat nem em print.

a) No **SQL Editor**, guarde no Vault (troque o texto entre aspas):

```sql
select vault.create_secret(
  'COLE-AQUI-O-VALOR-LONGO-QUE-VOCE-INVENTOU',
  'lembretes_cron_secret',
  'segredo do agendador de lembretes automaticos'
);
```

Se der erro dizendo que já existe, atualize assim:

```sql
select vault.update_secret(id, 'COLE-AQUI-O-VALOR-LONGO-QUE-VOCE-INVENTOU')
  from vault.secrets where name = 'lembretes_cron_secret';
```

b) Em **Edge Functions → Secrets**, crie `LEMBRETES_CRON_SECRET` com
**exatamente o mesmo valor**.

A chave do Resend (`RESEND_API_KEY`) já existe — não precisa mexer.

### 4. Criar a Edge Function `lembretes-automaticos`
Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**:

- Function name: `lembretes-automaticos` — exatamente assim, **sem hífen
  no fim**.
- Apagar o código de exemplo e colar o conteúdo inteiro de
  `supabase/funcoes-para-colar/lembretes-automaticos.ts`.
- **Verify JWT: DESLIGADO** nesta função (diferente das outras). É de
  propósito: o agendador não tem login; a função confere por dentro o
  login de quem cria o lembrete ou o segredo do agendador.
- **Deploy function**.

### 5. Testar o email (10 minutos)
1. No ContemplaPro ou no Painel (logado na nuvem), botão ✨ **IA** →
   Agentes de acompanhamento.
2. "Avisar por email automaticamente" marcado.
3. Escreva um lembrete para daqui a uns 10 minutos, ex.:
   `me lembra hoje às 21h15 de testar o email automático` (ajuste a hora).
4. Deve confirmar "aviso por email agendado". O agendador roda a cada
   5 minutos, então o email chega no horário ou até ~5 min depois,
   no email do seu login. Confira também a caixa de spam na primeira vez.

## WhatsApp oficial (depois, quando quiser ativar)

Pré-requisitos da Meta (não é só ligar uma chave):

1. App no Meta for Developers + produto WhatsApp + conta WhatsApp Business
   (WABA) + número na Cloud API. ⚠️ O número comercial hoje está no
   WhatsApp Business do celular: antes de migrar/conectar o mesmo número
   na API, confira a coexistência/migração com calma para não derrubar o
   atendimento atual. Um número separado só para avisos também serve.
2. Usuário do sistema com token permanente (`whatsapp_business_messaging`).
3. Template **utilidade** aprovado, nome `lembrete_taconferidopro`,
   idioma `pt_BR`, corpo com 3 variáveis, por exemplo:
   "Olá, {{1}}! Lembrete da Tá ConferidoPro: {{2}} — marcado para {{3}}.
   Se não quiser mais receber, responda PARAR."
4. Secrets na Edge Function: `WHATSAPP_CLOUD_ATIVO=true`,
   `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` (e, se o template
   tiver outro nome/idioma, `WHATSAPP_TEMPLATE_LEMBRETE` /
   `WHATSAPP_TEMPLATE_IDIOMA`; confira `WHATSAPP_GRAPH_VERSION` no app).
5. Só envia para quem marcou a autorização (opt-in) na tela e não está na
   lista de opt-out. Template tem custo por mensagem entregue na Meta —
   confira a tabela vigente antes de ativar.

## Se der erro

- "ainda não foi ativado no servidor (falta rodar o SQL)" → passo 2.
- Lembrete criado mas email não chegou → Edge Functions →
  `lembretes-automaticos` → **Logs**, print do erro (sem chave/segredo).
  Causas comuns: segredo do Vault diferente do Secret (passo 3),
  Verify JWT ligado por engano (passo 4), spam.
- WhatsApp não chegou → esperado até a seção acima ser concluída.

## Campos do lembrete (v87/v24)

Na tela: **O que lembrar**, **Data**, **Horário**, **Email do aviso** e
**WhatsApp do aviso**. Data/horário preenchidos valem mais que o texto;
em branco, vale o texto ("amanhã às 9h"; sem hora = 09:00). Email em
branco = email de login; preenchido, o aviso vai para ele (servidor
valida o formato). Data/hora já passada é recusada na tela.

⚠️ Diagnóstico 2026-12-20 21:33: o erro "Failed to send a request to
the Edge Function" era porque a função `lembretes-automaticos` **ainda
não existe** no Supabase (conferido: 404; `painel-ia` e
`analisar-simulacao-ia` existem). Criar com nome exato
`lembretes-automaticos` (sem hífen no começo/fim), colar
`supabase/funcoes-para-colar/lembretes-automaticos.ts`, **Verify JWT
DESLIGADO**, Deploy — além do SQL (passo 2) e do segredo (passo 3).
