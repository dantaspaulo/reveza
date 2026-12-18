-- Reveza AI · 0073 · o uso dos outros assistentes (OpenAI pelo Codex, Gemini pelo Antigravity), por hora.
-- reaplicável: não (cria a tabela). Só acrescenta: nenhuma linha do uso do Claude muda ou sai.
--
-- O uso do Claude Code segue na uso_tokens, com a conta de cada linha. O dos outros vem numa tabela própria, sem conta
-- (o Reveza não sabe qual conta deles estava em uso a cada hora), para que nada do que soma a uso_tokens (alertas,
-- resumo da semana, saída de conta, uso estranho) mude de sentido. As funções ficam na 0074 (reaplicável).
--
-- A regra de leitura de membro passa a rodar uma vez por consulta (com select, um initplan) na tabela nova, na
-- uso_tokens e na sessoes: escrita como chamada direta, ela rodava em cada linha lida, também nas puladas pelo OFFSET da
-- paginação, e a leitura de 90 dias do painel encostava no limite de 8 s do papel dele. O resultado é o mesmo.

create table if not exists public.uso_provedores (
  hora timestamptz not null,
  computador_id uuid not null references public.computadores on delete cascade,
  -- o claude não entra aqui: ele vai pela uso_tokens, com a conta
  provedor text not null check (provedor ~ '^[a-z][a-z0-9]{1,19}$' and provedor <> 'claude'),
  projeto text not null default '' check (length(projeto) <= 120 and position('/' in projeto) = 0),
  pasta text not null default '' check (length(pasta) <= 300),
  modelo text not null check (length(modelo) between 1 and 80),
  respostas integer not null default 0 check (respostas >= 0),
  entrada bigint not null default 0 check (entrada >= 0),
  saida bigint not null default 0 check (saida >= 0),
  cache_escrita bigint not null default 0 check (cache_escrita >= 0),
  cache_leitura bigint not null default 0 check (cache_leitura >= 0),
  usd numeric(14, 4) not null default 0 check (usd >= 0),
  primary key (hora, computador_id, provedor, projeto, pasta, modelo)
);

alter table public.uso_provedores enable row level security;
revoke all on public.uso_provedores from anon, authenticated;
grant select on public.uso_provedores to authenticated;
drop policy if exists membro_le on public.uso_provedores;
create policy membro_le on public.uso_provedores for select to authenticated using ((select public.rvz_eh_membro()));

alter policy membro_le on public.uso_tokens using ((select public.rvz_eh_membro()));
alter policy membro_le on public.sessoes using ((select public.rvz_eh_membro()));
