-- Reveza AI · 0080 · a limpeza das gravações velhas do cadastro (0.34.7).
-- reaplicável: só uma função (create or replace) e a permissão dela.
--
-- A cadastro_operacoes (0048) guarda uma linha por gravação de projetos e pastas feita no painel, para a mesma gravação
-- repetida (a resposta que se perdeu) devolver o mesmo resultado. Isso serve por minutos; as linhas ficavam para sempre.
-- Sai só a gravação terminada há mais de 90 dias, e só desta tabela: contas, projetos, computadores e uso não são tocados.
-- Quem a chama é a tarefa diária da 0081.

create or replace function public.rvz_limpar_cadastro_operacoes() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_n integer;
begin
  delete from public.cadastro_operacoes
   where resultado is not null and criado_em < now() - interval '90 days';
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.rvz_limpar_cadastro_operacoes() from public, anon, authenticated;
