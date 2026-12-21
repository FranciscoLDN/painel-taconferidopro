# Painel Tá ConferidoPro — Lembrete automático (v22)

Lembrete criado nos **Agentes de acompanhamento** (botão ✨ IA) agora pode
avisar sozinho, na data e hora pedidas:

- **Email automático** (ligado por padrão na nuvem): vai para o **email do
  seu login** — o destino é descoberto no servidor a partir da sessão.
  O painel nunca manda email de cliente para essa função.
- **WhatsApp oficial** (opcional): só com seu telefone com DDD **e** a
  autorização marcada na tela ("Autorizo receber este lembrete no meu
  WhatsApp pela Tá ConferidoPro"). ⚠️ Ele ainda está **aguardando
  configuração** da Meta Cloud API e template aprovado: fica registrado
  como `aguardando_configuracao` e **não é enviado** por enquanto.
  Nada de disparo irregular — o WhatsApp dos alertas continua abrindo
  pronto para você conferir e enviar, um a um.

Sem hora no pedido ("me lembra amanhã de ligar para Maria"), o aviso
automático sai às **09:00, horário de Brasília**. Com hora ("às 14h30"),
sai na hora pedida.

Concluir ou excluir um lembrete que tem aviso automático **cancela** o
aviso agendado (melhor esforço: se a rede falhar, o lembrete do painel
vale do mesmo jeito).

No **modo local** o aviso automático fica desligado e desabilitado, com
aviso na tela: ele precisa da nuvem (login com email). O lembrete local
continua funcionando como antes.

## Para publicar

### 1. Publicar o pacote v22 no GitHub
Extrair o zip, copiar o **conteúdo** por cima do clone
`painel-taconferidopro`, commit `Painel v22 lembrete automatico`,
Push origin, fechar/reabrir uma vez. Link o mesmo.

> ⚠️ O pacote **não tem `config.js`** de propósito: o seu `config.js`
> preenchido no clone fica como está. Nunca sobrescreva ele.

### 2. Backend (função `lembretes-automaticos`)
O agendamento roda na Edge Function **`lembretes-automaticos`** do mesmo
projeto Supabase do painel/ContemplaPro, com **Verify JWT desligado**
(ela valida por dentro o seu login ou o segredo do cron — é assim de
propósito, não ligue o Verify JWT nela). SQL, segredos do cron e a
ativação seguem o passo a passo do pacote do backend.

Enquanto a função não estiver publicada, criar lembrete continua
funcionando: o painel avisa que o lembrete foi criado e o aviso
automático ficou **pendente de ativação** — nada se perde, só o aviso
automático daquele lembrete não é agendado.

## Como testar

1. Entre no painel **com email na nuvem** (modo local não agenda).
2. Botão ✨ **IA** → **Agentes de acompanhamento**.
3. Confira **"Avisar por email automaticamente"** marcado.
4. Escreva `me lembra amanhã às 9h de testar o lembrete automático` →
   **Criar lembrete**.
5. Deve aparecer "email automático agendado ✓" e, em **Próximos
   lembretes**, a linha "📧 Email automático: agendado ✓".
6. Para testar o WhatsApp: marque **"Avisar também no WhatsApp
   oficial"**, informe seu telefone com DDD, marque a autorização e
   crie outro lembrete. O status esperado hoje é **"WhatsApp oficial:
   aguardando configuração oficial (ainda não envia)"** — é o
   comportamento certo até a Meta/template serem aprovados.
7. **Concluir** ou **Excluir** um lembrete agendado cancela o aviso.

Sua preferência (email ligado/desligado, WhatsApp, telefone e
autorização) fica salva e sincroniza entre celular e computador.

## Se der erro

- "O aviso automático ainda está pendente de ativação (função não
  publicada)" → falta o passo 2 (confira o nome exato
  `lembretes-automaticos`, sem hífen no fim).
- "Sessão expirada" → saia e entre no painel de novo com email e senha.
- Email não chegou na hora → confira a caixa de spam do email do login
  e, no Supabase → Edge Functions → `lembretes-automaticos` → **Logs**,
  print do erro (sem chave) que a causa aparece lá.
- WhatsApp não chegou → esperado por enquanto: ele só envia depois da
  Meta Cloud API configurada e do template aprovado.
