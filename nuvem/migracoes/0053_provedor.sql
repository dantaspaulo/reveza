-- Reveza AI · 0053 · o provedor da conta: Claude ou agy.
-- reaplicável: não (mexe em tabela). As funções por provedor vêm na 0054.
--
-- Até aqui toda conta era do Claude Code, e a nuvem nem precisava dizer isso. O agy (o assistente do Google, que o
-- agente já reveza localmente desde a v2 dele) entra como segundo provedor: a conta ganha a coluna `provedor`, e
-- quase nada mais muda — cofre, posse, janelas de uso e eventos são por conta e herdam o provedor dela.
--
-- 1. A identidade da conta (0035) ganha o provedor: (e-mail, provedor, organização). Sem ele, a conta do agy de
--    uma pessoa tomaria o lugar da conta do Claude dela, porque as duas têm o mesmo e-mail e nenhuma organização.
-- 2. A atribuição deixa de ser uma por computador e passa a ser uma por (computador, provedor): a mesma máquina
--    roda o Claude Code e o agy ao mesmo tempo, cada um na sua conta. As linhas de hoje são todas do Claude.
--    Precedente no próprio projeto: atribuicao_trilhas (0038) já é uma atribuição paralela por (computador, empresa).

alter table public.contas add column if not exists provedor text not null default 'claude'
  check (provedor in ('claude', 'agy'));

-- A unicidade por (e-mail, organização) sai; no lugar, (e-mail, provedor, organização).
drop index if exists public.contas_email_organizacao;
create unique index if not exists contas_email_provedor_organizacao
  on public.contas (email, provedor, (coalesce(organizacao_id, '')));

alter table public.atribuicao add column if not exists provedor text not null default 'claude'
  check (provedor in ('claude', 'agy'));

-- A chave da atribuição passa a ser o par (computador, provedor). O nome da chave é o de sempre: tirar e repor com
-- o mesmo nome deixa esta migração rodar de novo sem estragar nada se ela parar no meio.
alter table public.atribuicao drop constraint if exists atribuicao_pkey;
alter table public.atribuicao add primary key (computador_id, provedor);
