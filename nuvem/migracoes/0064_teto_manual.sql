-- Reveza AI · 0064 · a marca da escolha à mão que passa por cima do limite da semana da conta (as funções são da 0065).
-- reaplicável: sim (if not exists, create or replace e o gatilho recriado; rodar de novo não muda nada).
-- Só acrescenta: duas colunas que nascem falsa e vazia em toda linha e um gatilho.
--
-- teto_manual: a conta em uso neste computador foi escolhida no painel e o limite da semana dela não a tira de uso.
-- teto_manual_ate: até quando (a renovação da semana da conta lida na escolha). A marca é da atribuição de agora: o
-- gatilho a apaga quando a conta do computador MUDA, por qualquer caminho (decisão automática, outra escolha, API,
-- remoção). Regravar a mesma conta (o upsert do rvz_atribuir faz isso) não apaga.
alter table public.atribuicao add column if not exists teto_manual boolean not null default false;
alter table public.atribuicao add column if not exists teto_manual_ate timestamptz;

create or replace function public.rvz_limpar_teto_manual() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' or new.conta_id is distinct from old.conta_id then
    new.teto_manual := false;
    new.teto_manual_ate := null;
  end if;
  return new;
end $$;
revoke all on function public.rvz_limpar_teto_manual() from public, anon, authenticated;

drop trigger if exists atribuicao_limpar_teto_manual on public.atribuicao;
create trigger atribuicao_limpar_teto_manual before insert or update of conta_id on public.atribuicao
for each row execute function public.rvz_limpar_teto_manual();
