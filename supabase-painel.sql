-- Painel Tá ConferidoPro — fase 2 (nuvem)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em Run.
-- Pode rodar de novo sem duplicar nada (idempotente).
-- Cada linha pertence a um usuário (owner_id) e o RLS só deixa o dono ver/mexer.

create extension if not exists pgcrypto;

create table if not exists public.painel_vendas (
  id text primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.painel_liberacoes (
  id text primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.painel_config (
  id text primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now(),
  unique (owner_id, id)
);

create index if not exists painel_vendas_owner_idx on public.painel_vendas (owner_id);
create index if not exists painel_liberacoes_owner_idx on public.painel_liberacoes (owner_id);
create index if not exists painel_config_owner_idx on public.painel_config (owner_id);

create or replace function public.painel_touch_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em = now();
  return new;
end;
$$;

drop trigger if exists painel_vendas_touch on public.painel_vendas;
create trigger painel_vendas_touch before update on public.painel_vendas
  for each row execute function public.painel_touch_atualizado_em();

drop trigger if exists painel_liberacoes_touch on public.painel_liberacoes;
create trigger painel_liberacoes_touch before update on public.painel_liberacoes
  for each row execute function public.painel_touch_atualizado_em();

drop trigger if exists painel_config_touch on public.painel_config;
create trigger painel_config_touch before update on public.painel_config
  for each row execute function public.painel_touch_atualizado_em();

alter table public.painel_vendas enable row level security;
alter table public.painel_liberacoes enable row level security;
alter table public.painel_config enable row level security;

-- Permissões da API (GRANT) — sem isto dá "permission denied for table ...",
-- mesmo com RLS e policies certas: policy não substitui GRANT.
-- Quem protege os dados continua sendo o RLS (só o dono, abaixo).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.painel_vendas to authenticated;
grant select, insert, update, delete on public.painel_liberacoes to authenticated;
grant select, insert, update, delete on public.painel_config to authenticated;
grant all on public.painel_vendas, public.painel_liberacoes, public.painel_config to service_role;
revoke all on public.painel_vendas, public.painel_liberacoes, public.painel_config from anon;

-- Vendas: só o dono
drop policy if exists painel_vendas_select on public.painel_vendas;
create policy painel_vendas_select on public.painel_vendas
  for select to authenticated using (auth.uid() = owner_id);
drop policy if exists painel_vendas_insert on public.painel_vendas;
create policy painel_vendas_insert on public.painel_vendas
  for insert to authenticated with check (auth.uid() = owner_id);
drop policy if exists painel_vendas_update on public.painel_vendas;
create policy painel_vendas_update on public.painel_vendas
  for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists painel_vendas_delete on public.painel_vendas;
create policy painel_vendas_delete on public.painel_vendas
  for delete to authenticated using (auth.uid() = owner_id);

-- Liberações: só o dono
drop policy if exists painel_liberacoes_select on public.painel_liberacoes;
create policy painel_liberacoes_select on public.painel_liberacoes
  for select to authenticated using (auth.uid() = owner_id);
drop policy if exists painel_liberacoes_insert on public.painel_liberacoes;
create policy painel_liberacoes_insert on public.painel_liberacoes
  for insert to authenticated with check (auth.uid() = owner_id);
drop policy if exists painel_liberacoes_update on public.painel_liberacoes;
create policy painel_liberacoes_update on public.painel_liberacoes
  for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists painel_liberacoes_delete on public.painel_liberacoes;
create policy painel_liberacoes_delete on public.painel_liberacoes
  for delete to authenticated using (auth.uid() = owner_id);

-- Configuração: só o dono
drop policy if exists painel_config_select on public.painel_config;
create policy painel_config_select on public.painel_config
  for select to authenticated using (auth.uid() = owner_id);
drop policy if exists painel_config_insert on public.painel_config;
create policy painel_config_insert on public.painel_config
  for insert to authenticated with check (auth.uid() = owner_id);
drop policy if exists painel_config_update on public.painel_config;
create policy painel_config_update on public.painel_config
  for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists painel_config_delete on public.painel_config;
create policy painel_config_delete on public.painel_config
  for delete to authenticated using (auth.uid() = owner_id);

-- Faz a API enxergar as permissões novas sem esperar o cache renovar.
notify pgrst, 'reload schema';
