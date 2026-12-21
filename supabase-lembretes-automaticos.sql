-- Tá ConferidoPro — lembretes automáticos (ContemplaPro v84 + Painel v22)
-- Rode este arquivo inteiro, uma vez, no SQL Editor do Supabase.
-- É idempotente: pode rodar de novo sem duplicar tabela nem agendamento.
--
-- O que ele faz:
-- 1. Cria lembretes_automaticos: a fila dos lembretes que o gerente/
--    vendedor (ContemplaPro) ou o dono (Painel) pediu para receber por
--    email (Resend já existente) e, opcionalmente, WhatsApp oficial.
--    Só o servidor (Edge Function lembretes-automaticos, chave secreta)
--    lê/escreve: RLS ligado e sem policy = navegador não acessa direto.
-- 2. Cria lembretes_whatsapp_optouts: quem pediu para não receber mais
--    WhatsApp automático nunca é enviado de novo.
-- 3. Agenda no banco (pg_cron + pg_net) a chamada da Edge Function a
--    cada 5 minutos para enviar o que venceu. O segredo do cron fica no
--    Vault (nome: lembretes_cron_secret) e precisa ser o MESMO valor do
--    Secret LEMBRETES_CRON_SECRET da Edge Function — veja o passo a passo
--    LEMBRETES-PASSO-A-PASSO.md. Sem o segredo no Vault, o agendamento
--    roda mas a chamada falha sem enviar nada (seguro por padrão).

create table if not exists public.lembretes_automaticos (
  id uuid primary key default gen_random_uuid(),
  origem text not null check (origem in ('contemplapro', 'painel')),
  owner_id uuid not null,
  company_id uuid,
  titulo text not null check (char_length(titulo) between 1 and 200),
  detalhe text not null default '' check (char_length(detalhe) <= 500),
  cliente_nome text not null default '' check (char_length(cliente_nome) <= 80),
  enviar_em timestamptz not null,
  -- Email: destino sempre o email de login de quem criou (servidor decide).
  canal_email boolean not null default true,
  email_destino text not null default '',
  email_status text not null default 'pendente'
    check (email_status in ('nao_solicitado', 'pendente', 'enviando', 'enviado', 'erro', 'cancelado')),
  email_tentativas integer not null default 0 check (email_tentativas >= 0),
  email_proxima_tentativa timestamptz,
  email_resend_id text not null default '',
  email_enviado_em timestamptz,
  -- WhatsApp oficial (Meta Cloud API): só com opt-in registrado e
  -- template aprovado; sem configuração fica aguardando_configuracao.
  canal_whatsapp boolean not null default false,
  whatsapp_destino text not null default '',
  whatsapp_optin_em timestamptz,
  whatsapp_status text not null default 'nao_solicitado'
    check (whatsapp_status in ('nao_solicitado', 'aguardando_configuracao', 'pendente', 'enviando', 'enviado', 'erro', 'cancelado', 'optout')),
  whatsapp_tentativas integer not null default 0 check (whatsapp_tentativas >= 0),
  whatsapp_proxima_tentativa timestamptz,
  whatsapp_message_id text not null default '',
  whatsapp_enviado_em timestamptz,
  ultimo_erro text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists lembretes_automaticos_email_devidos_idx
  on public.lembretes_automaticos (enviar_em)
  where email_status = 'pendente';
create index if not exists lembretes_automaticos_whatsapp_devidos_idx
  on public.lembretes_automaticos (enviar_em)
  where whatsapp_status in ('pendente', 'aguardando_configuracao');
create index if not exists lembretes_automaticos_owner_idx
  on public.lembretes_automaticos (owner_id, criado_em desc);

alter table public.lembretes_automaticos enable row level security;
revoke all on public.lembretes_automaticos from anon, authenticated;

create table if not exists public.lembretes_whatsapp_optouts (
  telefone text primary key,
  motivo text not null default '',
  criado_em timestamptz not null default now()
);
alter table public.lembretes_whatsapp_optouts enable row level security;
revoke all on public.lembretes_whatsapp_optouts from anon, authenticated;

-- Agendador: a cada 5 minutos chama a Edge Function para processar a fila.
-- O segredo NÃO fica escrito no comando (visível em cron.job): ele é lido
-- do Vault na hora da chamada.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'lembretes-automaticos-5min') then
    perform cron.unschedule('lembretes-automaticos-5min');
  end if;
end
$$;

select cron.schedule(
  'lembretes-automaticos-5min',
  '*/5 * * * *',
  $cron$
  select net.http_post(
    url := 'https://pnxwleoonrshbcarrdkr.supabase.co/functions/v1/lembretes-automaticos',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-lembretes-cron-secret', coalesce(
        (select decrypted_secret from vault.decrypted_secrets
          where name = 'lembretes_cron_secret'), '')
    ),
    body := '{"acao":"processar"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $cron$
);

-- Conferência: deve listar as duas tabelas e o agendamento.
select table_name
  from information_schema.tables
 where table_schema = 'public'
   and table_name in ('lembretes_automaticos', 'lembretes_whatsapp_optouts');
select jobname, schedule, active from cron.job
 where jobname = 'lembretes-automaticos-5min';
