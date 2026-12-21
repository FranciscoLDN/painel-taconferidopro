-- Painel Tá ConferidoPro — contador e limite mensal da IA do painel (v21)
-- Rode este arquivo inteiro, uma vez, no SQL Editor do Supabase.
-- É idempotente: pode rodar de novo sem problema.
--
-- O que ele faz:
-- 1. Cria painel_ia_uso_mensal: contador de análises e tokens da IA do
--    PAINEL por mês (separado do contador das empresas do ContemplaPro),
--    para controlar custo. Só o servidor (chave secreta) lê/escreve.
-- 2. Cria painel_ia_consumir_analise(): consome 1 análise do mês de forma
--    atômica e devolve usadas/limite/restantes. Só a Edge Function
--    painel-ia pode chamar.
-- 3. Cria painel_ia_devolver_analise() (falha do provedor não conta) e
--    painel_ia_registrar_tokens() (custo aproximado).
--
-- O limite padrão é 500 análises/mês, ajustável no Secret
-- IA_PAINEL_LIMITE_MENSAL da Edge Function (sem rodar SQL de novo).
-- A chave da IA (IA_API_KEY) é a mesma que já existe para o ContemplaPro:
-- mesmo projeto Supabase, mesmo crédito pré-pago.

create table if not exists public.painel_ia_uso_mensal (
  ano_mes text primary key check (ano_mes ~ '^\d{4}-\d{2}$'),
  quantidade integer not null default 0 check (quantidade >= 0),
  tokens_entrada bigint not null default 0 check (tokens_entrada >= 0),
  tokens_saida bigint not null default 0 check (tokens_saida >= 0),
  atualizado_em timestamptz not null default now()
);

-- Sem policy nenhuma: com RLS ligado e sem policy, anon/authenticated
-- não leem nem escrevem. Só a chave secreta do servidor (service_role,
-- que ignora RLS) acessa, pela Edge Function painel-ia.
alter table public.painel_ia_uso_mensal enable row level security;
revoke all on public.painel_ia_uso_mensal from anon, authenticated;

-- Consome 1 análise do mês corrente (fuso America/Sao_Paulo) se ainda
-- houver limite. Atômico: o INSERT ... ON CONFLICT ... WHERE só
-- incrementa abaixo do limite, mesmo com cliques simultâneos.
create or replace function public.painel_ia_consumir_analise(p_limite integer)
returns table (permitido boolean, usadas integer, limite integer, restantes integer)
language plpgsql security definer set search_path = public
as $$
declare
  v_ano_mes text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
  v_usadas integer;
begin
  if p_limite is null or p_limite <= 0 then
    return query select false, 0, coalesce(p_limite, 0), 0;
    return;
  end if;

  insert into public.painel_ia_uso_mensal (ano_mes, quantidade)
  values (v_ano_mes, 1)
  on conflict (ano_mes) do update
    set quantidade = public.painel_ia_uso_mensal.quantidade + 1,
        atualizado_em = now()
    where public.painel_ia_uso_mensal.quantidade < p_limite
  returning quantidade into v_usadas;

  if v_usadas is null then
    select quantidade into v_usadas
      from public.painel_ia_uso_mensal
     where ano_mes = v_ano_mes;
    return query select false, coalesce(v_usadas, 0), p_limite, 0;
    return;
  end if;

  return query select true, v_usadas, p_limite, greatest(p_limite - v_usadas, 0);
end;
$$;

create or replace function public.painel_ia_devolver_analise()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_ano_mes text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
begin
  update public.painel_ia_uso_mensal
     set quantidade = greatest(quantidade - 1, 0),
         atualizado_em = now()
   where ano_mes = v_ano_mes;
end;
$$;

create or replace function public.painel_ia_registrar_tokens(
  p_tokens_entrada bigint,
  p_tokens_saida bigint
)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_ano_mes text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
begin
  insert into public.painel_ia_uso_mensal (ano_mes, quantidade, tokens_entrada, tokens_saida)
  values (v_ano_mes, 0, greatest(coalesce(p_tokens_entrada, 0), 0),
          greatest(coalesce(p_tokens_saida, 0), 0))
  on conflict (ano_mes) do update
    set tokens_entrada = public.painel_ia_uso_mensal.tokens_entrada
          + greatest(coalesce(p_tokens_entrada, 0), 0),
        tokens_saida = public.painel_ia_uso_mensal.tokens_saida
          + greatest(coalesce(p_tokens_saida, 0), 0),
        atualizado_em = now();
end;
$$;

-- Só o servidor chama: navegador (anon/authenticated) não executa.
revoke all on function public.painel_ia_consumir_analise(integer) from public, anon, authenticated;
revoke all on function public.painel_ia_devolver_analise() from public, anon, authenticated;
revoke all on function public.painel_ia_registrar_tokens(bigint, bigint) from public, anon, authenticated;
grant execute on function public.painel_ia_consumir_analise(integer) to service_role;
grant execute on function public.painel_ia_devolver_analise() to service_role;
grant execute on function public.painel_ia_registrar_tokens(bigint, bigint) to service_role;

-- Conferência: deve listar a tabela criada.
select table_name
  from information_schema.tables
 where table_schema = 'public'
   and table_name = 'painel_ia_uso_mensal';
