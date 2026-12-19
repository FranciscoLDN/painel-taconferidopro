-- Painel Tá ConferidoPro — aba Financeiro (conciliação, contas e bancos)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em Run.
-- Pode rodar de novo sem duplicar nada (idempotente).
-- Cria a tabela painel_financeiro: uma linha (id = 'principal') com os
-- bancos, contas a pagar/receber e itens do extrato em JSON, no mesmo
-- padrão de painel_vendas/painel_liberacoes. RLS: só o dono vê e mexe.
-- Enquanto este SQL não roda, o painel não quebra: o financeiro fica só
-- no aparelho e o aviso aparece na aba Financeiro.

create extension if not exists pgcrypto;

create table if not exists public.painel_financeiro (
  id text primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (owner_id, id)
);

create index if not exists painel_financeiro_owner_idx
  on public.painel_financeiro (owner_id);

-- Reaproveita a função de "tocar" atualizado_em criada no supabase-painel.sql;
-- recria aqui para este arquivo funcionar sozinho também.
create or replace function public.painel_touch_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em = now();
  return new;
end;
$$;

drop trigger if exists painel_financeiro_touch on public.painel_financeiro;
create trigger painel_financeiro_touch before update on public.painel_financeiro
  for each row execute function public.painel_touch_atualizado_em();

alter table public.painel_financeiro enable row level security;

-- Permissões da API (GRANT) — sem isto dá "permission denied for table ...",
-- mesmo com RLS e policies certas: policy não substitui GRANT.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.painel_financeiro to authenticated;
grant all on public.painel_financeiro to service_role;
revoke all on public.painel_financeiro from anon;

-- Financeiro: só o dono
drop policy if exists painel_financeiro_select on public.painel_financeiro;
create policy painel_financeiro_select on public.painel_financeiro
  for select to authenticated using (auth.uid() = owner_id);
drop policy if exists painel_financeiro_insert on public.painel_financeiro;
create policy painel_financeiro_insert on public.painel_financeiro
  for insert to authenticated with check (auth.uid() = owner_id);
drop policy if exists painel_financeiro_update on public.painel_financeiro;
create policy painel_financeiro_update on public.painel_financeiro
  for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists painel_financeiro_delete on public.painel_financeiro;
create policy painel_financeiro_delete on public.painel_financeiro
  for delete to authenticated using (auth.uid() = owner_id);

-- Faz a API enxergar as permissões novas sem esperar o cache renovar.
notify pgrst, 'reload schema';
