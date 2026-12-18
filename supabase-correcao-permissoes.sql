-- Correção do erro "permission denied for table painel_liberacoes"
-- Cole tudo no SQL Editor do Supabase (projeto do ContemplaPro) e clique em Run.
-- Pode rodar de novo sem problema. Não apaga nenhum dado.
-- Faltavam as permissões (GRANT) para o usuário logado; as policies de RLS
-- continuam valendo: cada um só enxerga e mexe nos próprios dados.

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.painel_vendas to authenticated;
grant select, insert, update, delete on public.painel_liberacoes to authenticated;
grant select, insert, update, delete on public.painel_config to authenticated;
grant all on public.painel_vendas, public.painel_liberacoes, public.painel_config to service_role;
revoke all on public.painel_vendas, public.painel_liberacoes, public.painel_config from anon;

alter table public.painel_vendas enable row level security;
alter table public.painel_liberacoes enable row level security;
alter table public.painel_config enable row level security;

notify pgrst, 'reload schema';
