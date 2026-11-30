-- Reveza AI · 0055 · conectar conta do agy pelo painel: as ações do login dele na fila de comandos.
-- reaplicável: sim (restrição recriada e função com create or replace).
--
-- Até aqui a tela de conectar era só do Claude: o login do agy nascia no terminal (rodar o agy uma vez) e a
-- conta entrava pela importação da pasta de tokens. A v4 do provedor agy (docs/AGY.md) traz o mesmo fluxo do
-- Claude para ele, com ações próprias na mesma fila — o login do agy é outro programa, com outro arquivo de
-- token e outro endereço (o do Google), e misturar as ações faria o agente do Claude tentar abrir o login
-- errado (e um agente de antes da v4 aceitaria um pedido que não sabe cumprir):
--
--   conectar_agy        abre o login do agy no computador (corpo: {email})
--   entrar_de_novo_agy  o mesmo, para uma conta do agy que já existe (corpo: {email} ou {conta_id})
--   codigo_login_agy    o código que a página do login mostrou (corpo: {login_id, codigo})
--   cancelar_login_agy  desiste do login aberto (corpo: {login_id})
--
-- As validações do painel_comando são as mesmas das ações do Claude, ação por ação: e-mail válido para abrir,
-- login_id no formato para responder, código de uma linha só e com tamanho. O corpo da função é o vigente
-- (0019) com essas validações estendidas às ações novas — nada muda para as de sempre.

alter table public.comandos drop constraint if exists comandos_acao_check;
alter table public.comandos add constraint comandos_acao_check check (acao in ('conectar', 'entrar_de_novo',
  'cancelar_login', 'codigo_login', 'atualizar', 'diagnostico', 'retomar_sessao', 'ligar',
  'conectar_agy', 'entrar_de_novo_agy', 'cancelar_login_agy', 'codigo_login_agy'));

-- Pedido do painel a um computador (o da 0019), com as ações do login do agy validadas como as do Claude.
create or replace function public.painel_comando(p_computador uuid, p_acao text, p_corpo jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id bigint;
begin
  perform public.rvz_exigir_admin();
  if p_acao = 'ligar' then
    raise exception 'o pedido de ligação pelo painel saiu: o código aparece no computador novo e é digitado no que já usa o Reveza';
  end if;
  if not exists (select 1 from public.computadores where id = p_computador and not revogado) then
    raise exception 'computador desconhecido ou revogado';
  end if;
  if jsonb_typeof(coalesce(p_corpo, '{}')) <> 'object' then raise exception 'pedido inválido'; end if;
  if p_acao in ('conectar', 'entrar_de_novo', 'conectar_agy', 'entrar_de_novo_agy') and coalesce(p_corpo ->> 'email', '')
       !~ '^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$' then
    raise exception 'e-mail inválido';
  end if;
  if p_acao in ('codigo_login', 'cancelar_login', 'codigo_login_agy', 'cancelar_login_agy') and coalesce(p_corpo ->> 'login_id', '') !~ '^[0-9a-f]{6,32}$' then
    raise exception 'login desconhecido';
  end if;
  if p_acao in ('codigo_login', 'codigo_login_agy') and (coalesce(p_corpo ->> 'codigo', '') = '' or length(p_corpo ->> 'codigo') > 4000
                                  or p_corpo ->> 'codigo' ~ '[\r\n]') then
    raise exception 'código inválido';
  end if;
  if p_acao = 'retomar_sessao' and coalesce(p_corpo ->> 'sessao', '') !~ '^[A-Za-z0-9_-]{1,80}$' then
    raise exception 'sessão inválida';
  end if;
  insert into public.comandos (criado_por, computador_id, acao, corpo)
  values (auth.uid(), p_computador, p_acao, coalesce(p_corpo, '{}')) returning id into v_id;
  perform public.rvz_auditar('comando', p_acao, jsonb_build_object('computador', p_computador, 'id', v_id));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
