-- Reveza AI · 0067 · a mesma conta em dois computadores, cada um com o próprio login dela (as funções são da 0068).
-- reaplicável: sim (if not exists, índice e restrição recriados, create or replace e o gatilho recriado; rodar de novo
-- não muda nenhuma linha).
-- Só acrescenta: uma tabela vazia, uma coluna que nasce falsa em toda linha, o índice de sempre com o mesmo nome (vale
-- igual enquanto ninguém tem login próprio), uma ação nova na fila de comandos e um gatilho.
--
-- Login comum: o de sempre, que viaja cifrado pelo cofre (tabela cofre) e só quem tem a posse usa e renova.
-- Login próprio: o "Entrar neste computador" de uma conta num computador. Nasce e fica naquele computador; a cópia
-- cifrada dele mora em cofre_proprio, na linha (conta, computador), que só o próprio computador grava. Nunca vai ao
-- cofre comum e nenhum outro computador o lê.
create table if not exists public.cofre_proprio (
  conta_id uuid not null references public.contas on delete cascade,
  computador_id uuid not null references public.computadores on delete cascade,
  cifrado bytea not null check (length(cifrado) between 17 and 65536),
  nonce bytea not null check (length(nonce) = 12),
  versao bigint not null check (versao > 0),
  expira_em timestamptz,
  precisa_login boolean not null default false,
  gravado_em timestamptz not null default now(),
  primary key (conta_id, computador_id)
);
alter table public.cofre_proprio enable row level security;
revoke all on public.cofre_proprio from anon, authenticated;

-- login_proprio: este computador usa a conta pelo login próprio dele, não pelo comum. A coluna é derivada (gatilho
-- abaixo): vale verdadeiro só quando o computador tem o login próprio válido da conta.
alter table public.atribuicao add column if not exists login_proprio boolean not null default false;

-- No máximo UM computador com o login comum de cada conta (a regra de sempre); os de login próprio ficam fora do
-- índice. Mesmo nome da 0007, para o "if not exists" dela não recriar o antigo numa reaplicação.
drop index if exists public.atribuicao_conta_unica;
create unique index atribuicao_conta_unica on public.atribuicao (conta_id)
  where conta_id is not null and not login_proprio;

alter table public.comandos drop constraint if exists comandos_acao_check;
alter table public.comandos add constraint comandos_acao_check check (acao in ('conectar', 'entrar_de_novo',
  'cancelar_login', 'codigo_login', 'atualizar', 'diagnostico', 'retomar_sessao', 'ligar',
  'conectar_agy', 'entrar_de_novo_agy', 'cancelar_login_agy', 'codigo_login_agy', 'entrar_proprio'));

-- O computador tem o login próprio da conta e ele vale (não caiu, computador não revogado).
create or replace function public.rvz_tem_login_proprio(p_conta uuid, p_pc uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.cofre_proprio cp join public.computadores q on q.id = cp.computador_id
                  where cp.conta_id = p_conta and cp.computador_id = p_pc and not cp.precisa_login and not q.revogado)
$$;
revoke all on function public.rvz_tem_login_proprio(uuid, uuid) from public, anon, authenticated;

-- A regra de qual login vale: a EXISTÊNCIA da linha em cofre_proprio diz que o computador usa a conta pelo login
-- próprio dele (computador não revogado), valendo ou caído; o precisa_login dela só diz se dá para usar agora. Assim o
-- próprio caído nunca vira comum (o login dele subiria ao cofre comum).
create or replace function public.rvz_usa_login_proprio(p_conta uuid, p_pc uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.cofre_proprio cp join public.computadores q on q.id = cp.computador_id
                  where cp.conta_id = p_conta and cp.computador_id = p_pc and not q.revogado)
$$;
revoke all on function public.rvz_usa_login_proprio(uuid, uuid) from public, anon, authenticated;

-- Sem login para ESTE computador: o do login próprio dele, quando ele usa a conta assim; senão, o da conta (o comum).
-- Quem decide, escolhe à mão ou pela API pergunta por aqui, e não por contas.precisa_login: o comum que cai não tira
-- quem usa o próprio válido, e o próprio que cai não deixa a conta voltar a ele pelo comum.
create or replace function public.rvz_sem_login_para(p_conta uuid, p_pc uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.rvz_usa_login_proprio(p_conta, p_pc)
              then coalesce((select cp.precisa_login from public.cofre_proprio cp
                              where cp.conta_id = p_conta and cp.computador_id = p_pc), true)
              else coalesce((select c.precisa_login from public.contas c where c.id = p_conta), true) end
$$;
revoke all on function public.rvz_sem_login_para(uuid, uuid) from public, anon, authenticated;

-- A marca segue o cofre próprio, por qualquer caminho que grave a linha (automático, escolha à mão, API, olá):
-- ninguém a põe à mão e ela não fica numa conta para a qual o computador não tem a linha do login próprio.
create or replace function public.rvz_derivar_login_proprio() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.login_proprio := new.conta_id is not null and public.rvz_usa_login_proprio(new.conta_id, new.computador_id);
  return new;
end $$;
revoke all on function public.rvz_derivar_login_proprio() from public, anon, authenticated;

drop trigger if exists atribuicao_derivar_login_proprio on public.atribuicao;
create trigger atribuicao_derivar_login_proprio
before insert or update of conta_id, computador_id, login_proprio on public.atribuicao
for each row execute function public.rvz_derivar_login_proprio();
