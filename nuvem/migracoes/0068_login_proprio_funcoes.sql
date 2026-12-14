-- Reveza AI · 0068 · as funções da mesma conta em dois computadores (a tabela e a marca são da 0067).
-- reaplicável: sim (só funções, com create or replace; rodar de novo não muda nada).
--
-- Regra: um login nunca sai do computador em que nasceu, e nada que um computador faça com o login próprio dele tira a
-- conta de outro. Só a escolha à mão (painel_trocar_agora) põe uma conta em dois computadores; o rodízio (rvz_atribuir,
-- candidatas, socorro, cessão, API, olá) segue nunca compartilhando: a conta com qualquer linha em outro computador
-- fica fora dele, como antes.
--
-- Os corpos de antes, com o que muda marcado "0.28.0":
--   agente_pegar_posse (0039)     quem tem o login próprio nunca pega a posse do comum; a linha própria não dá a de uso
--   agente_registrar_conta (0057) quem tem o login próprio não grava no cofre comum; a linha própria de outro não barra
--   agente_relatar_uso (0010)     aceita a leitura de quem tem o login próprio válido (o uso é da conta: soma na cota)
--   agente_marcar_login (0010)    chamada por quem só tem o login próprio, marca só o próprio
--   rvz_pode_doar (0047)          a conta em dois computadores não é cedida
--   painel_trocar_agora (0065)    com o login próprio do destino, a conta em uso em outro computador passa
--   painel_comando (0058)         a ação entrar_proprio ({conta_id, email} da conta)

-- ------------------------------------------------------------------------------------------- escolha à mão
-- O rvz_atribuir (0057) com a regra da escolha à mão: a conta pode estar em outro computador, desde que o destino a use
-- pelo login próprio dele (o índice segura no máximo um com o login comum). Mesma trava; a trilha segue barrando.
create or replace function public.rvz_atribuir_a_mao(p_pc uuid, p_conta uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_de uuid;
  v_provedor text := coalesce((select provedor from public.contas where id = p_conta), 'claude');
begin
  perform pg_advisory_xact_lock(778801);
  if p_conta is not null and not public.rvz_usa_login_proprio(p_conta, p_pc)
     and exists (select 1 from public.atribuicao where conta_id = p_conta and computador_id <> p_pc and not login_proprio) then
    return;
  end if;
  if p_conta is not null and public.rvz_em_trilha(p_conta) then
    return;
  end if;
  select conta_id into v_de from public.atribuicao where computador_id = p_pc and provedor = v_provedor;
  insert into public.atribuicao (computador_id, provedor, conta_id, motivo, versao, decidido_em)
  values (p_pc, v_provedor, p_conta, p_motivo, 1, now())
  on conflict (computador_id, provedor) do update set conta_id = excluded.conta_id, motivo = excluded.motivo,
                                            versao = atribuicao.versao + 1, decidido_em = now();
  perform public.rvz_evento('troca',
    format('Troca: %s → %s (%s).',
           coalesce((select email from public.contas where id = v_de), 'nenhuma'),
           coalesce((select email from public.contas where id = p_conta), 'nenhuma'), p_motivo),
    jsonb_build_object('computador', p_pc, 'de', v_de, 'para', p_conta, 'motivo', p_motivo,
                       'login_proprio', p_conta is not null and public.rvz_usa_login_proprio(p_conta, p_pc)));
end $$;

create or replace function public.painel_trocar_agora(p_computador uuid, p_conta uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$

declare
  v_prov text := (select provedor from public.contas where id = p_conta);
  v_acima boolean;
  v_proprio boolean;
begin
  perform public.rvz_exigir_admin();
  if not exists (select 1 from public.computadores where id = p_computador and not revogado) then
    raise exception 'computador desconhecido';
  end if;
  -- 0.25.0: conta do agy só em computador que roda o agy (o passe tiraria dela na volta seguinte)
  if v_prov <> 'claude' and not exists (select 1 from public.computadores where id = p_computador and v_prov = any(provedores)) then
    return jsonb_build_object('ok', false, 'erro', 'este computador não tem o AGY');
  end if;
  -- 0.28.0: o login que vale é o deste computador (rvz_sem_login_para): o próprio, quando ele usa a conta assim;
  -- senão, o comum. O próprio caído pede o Entrar de novo aqui, e o comum caído não barra quem tem o próprio válido.
  if exists (select 1 from public.contas where id = p_conta and pausada) then
    return jsonb_build_object('ok', false, 'erro', 'conta pausada ou sem login');
  end if;
  if public.rvz_sem_login_para(p_conta, p_computador) then
    if public.rvz_usa_login_proprio(p_conta, p_computador) then
      return jsonb_build_object('ok', false, 'erro', 'o login próprio deste computador caiu: entre de novo nele',
                                'entrar_aqui', true);
    end if;
    return jsonb_build_object('ok', false, 'erro', 'conta pausada ou sem login');
  end if;
  if exists (select 1 from public.uso_janelas j where j.conta_id = p_conta and j.pct >= 100
             and j.tipo in ('five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet')
             and (j.reset_em is null or j.reset_em > now())) then
    return jsonb_build_object('ok', false, 'erro', 'conta esgotada: espere a janela renovar');
  end if;
  -- 0.27.0: o limite da semana (teto) organiza a escolha automática; quem escolhe aqui passa por cima dele, sem mudá-lo
  -- (a marca teto_manual, abaixo, faz a decisão respeitar a escolha). A agenda continua valendo: fora dela, recusa.
  v_acima := public.rvz_fora_da_regra(p_conta) = 'teto';
  if not public.rvz_agenda_permite((select agenda from public.contas where id = p_conta)) then
    return jsonb_build_object('ok', false, 'erro', 'a conta está fora da agenda dela agora');
  end if;
  -- 0.28.0: com o login próprio deste computador, a conta pode estar também em outro (cada um com o seu login). Sem
  -- ele, a conta que outro computador usa pelo login comum segue recusada, com o texto de antes; entrar_aqui diz ao
  -- painel que dá para fazer o "Entrar neste computador".
  v_proprio := coalesce(v_prov, 'claude') = 'claude' and public.rvz_tem_login_proprio(p_conta, p_computador);
  if not v_proprio and exists (select 1 from public.atribuicao
                                where conta_id = p_conta and computador_id <> p_computador and not login_proprio) then
    return jsonb_build_object('ok', false, 'erro', 'a conta está em uso em outro computador',
                              'entrar_aqui', coalesce(v_prov, 'claude') = 'claude');
  end if;
  if v_prov = 'claude' and public.rvz_principal_segura(p_computador)
     and not exists (select 1 from public.atribuicao
                      where computador_id = p_computador and conta_id = p_conta and provedor = 'claude') then
    return jsonb_build_object('ok', false, 'erro',
      'uma sessão de projeto está rodando na conta em uso: feche essa sessão antes de trocar');
  end if;
  if v_prov = 'claude' and not public.rvz_principal_pode(p_conta) then
    return jsonb_build_object('ok', false, 'erro', 'a conta é só de projetos separados ou está na trilha de um projeto',
                              'projeto', public.rvz_projetos_da_conta(p_conta));
  end if;
  if not v_proprio and not exists (select 1 from public.cofre where conta_id = p_conta) then
    return jsonb_build_object('ok', false, 'erro', 'conta sem login guardado');
  end if;
  perform public.rvz_atribuir_a_mao(p_computador, p_conta, 'pedido pelo painel');
  -- o rvz_atribuir_a_mao não atribui, calado, a conta que outro pegou ou que entrou numa trilha depois das conferências
  if not exists (select 1 from public.atribuicao
                  where computador_id = p_computador and provedor = v_prov and conta_id = p_conta) then
    return jsonb_build_object('ok', false, 'erro', 'a conta não pôde ser atribuída');
  end if;
  -- a exceção ao teto vale para esta escolha até a semana da conta renovar (sem leitura da semana, 7 dias); o gatilho
  -- da 0064 a apaga quando a conta deste computador muda
  update public.atribuicao
     set teto_manual = true,
         teto_manual_ate = coalesce((select j.reset_em from public.uso_janelas j
                                      where j.conta_id = p_conta and j.tipo = 'seven_day' and j.reset_em > now()),
                                    now() + interval '7 days')
   where computador_id = p_computador and provedor = v_prov and conta_id = p_conta;
  perform public.rvz_auditar('trocar', p_conta::text,
    jsonb_build_object('computador', p_computador, 'acima_do_teto', coalesce(v_acima, false), 'login_proprio', v_proprio));
  return jsonb_build_object('ok', true, 'login_proprio', v_proprio);
end
$$;

-- ------------------------------------------------------------------------------------------- login próprio
-- O computador grava a cópia cifrada do login próprio dele (a primeira, a renovada, a do Entrar de novo), com a versão
-- anterior, como o cofre comum. Só a linha de quem chama. A conta que este computador usa agora pelo login comum (posse
-- viva) não vira própria por baixo: o agente sai dela antes. A linha comum sem posse (a escolha à mão chegou antes da
-- primeira gravação) passa a ser do login próprio. O login de outra organização com o mesmo e-mail é recusado.
create or replace function public.agente_gravar_login_proprio(p_conta uuid, p_cifrado text, p_nonce text,
                                                              p_versao_anterior bigint, p_expira_em timestamptz default null,
                                                              p_organizacao_id text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_atual bigint;
  v_valia boolean;
begin
  if not exists (select 1 from public.contas where id = p_conta and provedor = 'claude') then
    return jsonb_build_object('ok', false, 'erro', 'conta desconhecida');
  end if;
  perform 1 from public.contas where id = p_conta for update;
  if exists (select 1 from public.contas where id = p_conta and organizacao_id is not null
               and nullif(p_organizacao_id, '') is not null and organizacao_id <> p_organizacao_id) then
    return jsonb_build_object('ok', false, 'erro', 'o login é de outra organização');
  end if;
  if exists (select 1 from public.posse where conta_id = p_conta and computador_id = v_pc and expira_em > now()) then
    return jsonb_build_object('ok', false, 'erro', 'a conta está em uso aqui pelo login comum');
  end if;
  select versao, not precisa_login into v_atual, v_valia from public.cofre_proprio
   where conta_id = p_conta and computador_id = v_pc for update;
  if coalesce(v_atual, 0) <> p_versao_anterior then
    return jsonb_build_object('ok', false, 'erro', 'versão do login próprio mudou', 'versao', coalesce(v_atual, 0));
  end if;
  insert into public.cofre_proprio (conta_id, computador_id, cifrado, nonce, versao, expira_em, precisa_login, gravado_em)
  values (p_conta, v_pc, decode(p_cifrado, 'base64'), decode(p_nonce, 'base64'), p_versao_anterior + 1, p_expira_em,
          false, now())
  on conflict (conta_id, computador_id) do update set cifrado = excluded.cifrado, nonce = excluded.nonce,
                                                      versao = excluded.versao, expira_em = excluded.expira_em,
                                                      precisa_login = false, gravado_em = excluded.gravado_em;
  -- a linha deste computador na conta, se houver, passa a ser do login próprio (o gatilho deriva a marca)
  update public.atribuicao set login_proprio = true where computador_id = v_pc and conta_id = p_conta and not login_proprio;
  if not coalesce(v_valia, false) then
    perform public.rvz_evento('conexao',
      format('%s entrou também em %s, com o login próprio deste computador.',
             (select email from public.contas where id = p_conta), (select nome from public.computadores where id = v_pc)),
      jsonb_build_object('conta', p_conta, 'computador', v_pc, 'login_proprio', true));
  end if;
  return jsonb_build_object('ok', true, 'versao', p_versao_anterior + 1);
end $$;

-- O login próprio deste computador caiu (ou voltou). Marca só a linha dele; se ele usava a conta, sai dela e decide
-- na hora. Nunca toca em contas.precisa_login (o login comum e os outros computadores seguem).
create or replace function public.agente_marcar_login_proprio(p_conta uuid, p_precisa boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_pc uuid := public.rvz_exigir_computador();
begin
  update public.cofre_proprio set precisa_login = coalesce(p_precisa, false)
   where conta_id = p_conta and computador_id = v_pc;
  if not found then
    return jsonb_build_object('ok', false, 'erro', 'sem login próprio desta conta neste computador');
  end if;
  if coalesce(p_precisa, false)
     and exists (select 1 from public.atribuicao where computador_id = v_pc and conta_id = p_conta) then
    perform public.rvz_atribuir(v_pc, null, 'o login próprio desta conta caiu');
    perform public.decidir(v_pc, true);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.painel_logins_proprios() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.rvz_eh_membro() then raise exception 'só membro' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('conta_id', conta_id, 'computador_id', computador_id,
                                                       'expira_em', expira_em, 'versao', versao,
                                                       'precisa_login', precisa_login, 'gravado_em', gravado_em)
                                    order by conta_id, computador_id)
                     from public.cofre_proprio), '[]'::jsonb);
end $$;

-- --------------------------------------------------------------------------------------- corpos de antes
-- 0039, mais (0.28.0): quem tem o login próprio da conta nunca pega a posse do login comum dela; a posse de uso exige
-- a linha do login comum; a linha própria de outro computador não barra a leitura do comum.
create or replace function public.agente_pegar_posse(p_conta uuid, p_motivo text, p_segundos integer default 120) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_dono uuid;
  v_cofre record;
begin
  if coalesce(p_motivo, '') not in ('uso', 'leitura', 'renovacao', 'login') then raise exception 'motivo inválido'; end if;
  -- trava a conta: dois computadores pedindo ao mesmo tempo esperam um pelo outro (sem posse viva, o "for update" da
  -- posse não trava nada)
  perform 1 from public.contas where id = p_conta for update;
  -- a linha do login próprio deste computador, valendo ou caída: o comum nunca é dele (o próprio caído pede o Entrar)
  if public.rvz_usa_login_proprio(p_conta, v_pc) then
    return jsonb_build_object('ok', false, 'erro', 'este computador usa o login próprio desta conta');
  end if;
  if p_motivo = 'uso' and not exists (select 1 from public.atribuicao
                                       where computador_id = v_pc and conta_id = p_conta and not login_proprio)
     and not exists (select 1 from public.atribuicao_trilhas where computador_id = v_pc and conta_id = p_conta) then
    return jsonb_build_object('ok', false, 'erro', 'a nuvem não atribuiu esta conta a este computador');
  end if;
  if p_motivo <> 'uso' and (exists (select 1 from public.atribuicao
                                     where conta_id = p_conta and computador_id <> v_pc and not login_proprio)
                            or exists (select 1 from public.atribuicao_trilhas where conta_id = p_conta and computador_id <> v_pc)) then
    return jsonb_build_object('ok', false, 'erro', 'conta em uso por outro computador');
  end if;
  select computador_id into v_dono from public.posse where conta_id = p_conta and expira_em > now() for update;
  if v_dono is not null and v_dono <> v_pc then
    return jsonb_build_object('ok', false, 'erro', 'conta com outro computador');
  end if;
  insert into public.posse (conta_id, computador_id, motivo, expira_em)
  values (p_conta, v_pc, p_motivo, now() + make_interval(secs => least(greatest(p_segundos, 10), 600)))
  on conflict (conta_id) do update set computador_id = excluded.computador_id, motivo = excluded.motivo,
                                       desde = case when posse.computador_id = excluded.computador_id then posse.desde else now() end,
                                       expira_em = excluded.expira_em;
  select cifrado, nonce, versao, expira_em into v_cofre from public.cofre where conta_id = p_conta;
  return jsonb_build_object('ok', true, 'cofre', case when v_cofre.versao is null then null else jsonb_build_object(
    'cifrado', public.rvz_b64(v_cofre.cifrado), 'nonce', public.rvz_b64(v_cofre.nonce), 'versao', v_cofre.versao,
    'expira_em', v_cofre.expira_em) end);
end $$;

-- 0010, mais (0.28.0): a leitura de quem tem o login próprio válido da conta também conta.
create or replace function public.agente_relatar_uso(p_janelas jsonb, p_historico jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  j jsonb;
  n integer := 0;
begin
  if jsonb_typeof(p_janelas) <> 'array' or jsonb_array_length(p_janelas) > 100 then raise exception 'janelas inválidas'; end if;
  for j in select * from jsonb_array_elements(p_janelas) loop
    if not exists (select 1 from public.posse where conta_id = (j ->> 'conta_id')::uuid and computador_id = v_pc
                   and expira_em > now() - interval '1 minute')
       and not public.rvz_tem_login_proprio((j ->> 'conta_id')::uuid, v_pc) then
      continue;  -- só relata quem tem a conta em mãos (a posse do comum ou o login próprio)
    end if;
    insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
    values ((j ->> 'conta_id')::uuid, j ->> 'tipo', (j ->> 'pct')::numeric, (j ->> 'reset_em')::timestamptz, now(),
            coalesce(j ->> 'fonte', 'api'))
    on conflict (conta_id, tipo) do update set pct = excluded.pct, reset_em = excluded.reset_em,
                                               lido_em = excluded.lido_em, fonte = excluded.fonte;
    n := n + 1;
  end loop;
  if jsonb_typeof(p_historico) = 'array' and jsonb_array_length(p_historico) <= 500 then
    insert into public.uso_historico (conta_id, em, p5, p7)
    select (h ->> 'conta_id')::uuid, (h ->> 'em')::timestamptz, (h ->> 'p5')::numeric, (h ->> 'p7')::numeric
      from jsonb_array_elements(p_historico) h
     where exists (select 1 from public.posse p where p.conta_id = (h ->> 'conta_id')::uuid and p.computador_id = v_pc
                     and p.expira_em > now() - interval '1 minute')
        or public.rvz_tem_login_proprio((h ->> 'conta_id')::uuid, v_pc)
    on conflict do nothing;
  end if;
  perform public.decidir(v_pc, false);
  return jsonb_build_object('ok', true, 'gravadas', n);
end $$;

-- 0010, mais (0.28.0): quem chama sem a posse e com o login próprio da conta só marca o próprio (o agente de antes
-- da 0.28.0 nunca tem login próprio; esta é a guarda para um caminho que esqueça de escolher).
create or replace function public.agente_marcar_login(p_conta uuid, p_precisa boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_pc uuid := public.rvz_exigir_computador();
begin
  if not exists (select 1 from public.posse where conta_id = p_conta and computador_id = v_pc and expira_em > now())
     and exists (select 1 from public.cofre_proprio where conta_id = p_conta and computador_id = v_pc) then
    return public.agente_marcar_login_proprio(p_conta, p_precisa);
  end if;
  if not exists (select 1 from public.posse where conta_id = p_conta and computador_id = v_pc and expira_em > now())
     and not exists (select 1 from public.atribuicao where conta_id = p_conta and computador_id = v_pc) then
    return jsonb_build_object('ok', false, 'erro', 'conta não está com este computador');
  end if;
  update public.contas set precisa_login = coalesce(p_precisa, false) where id = p_conta;
  if p_precisa and exists (select 1 from public.atribuicao where conta_id = p_conta and computador_id = v_pc) then
    perform public.decidir(v_pc, true);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 0057, mais (0.28.0): quem tem o login próprio da conta não grava no cofre comum dela (o login dele nunca sai dele);
-- a linha própria de outro computador não barra o Entrar de novo do comum.
create or replace function public.agente_registrar_conta(p_email text, p_organizacao text, p_plano text, p_nivel text,
                                              p_cifrado text, p_nonce text, p_expira_em timestamptz default null,
                                              p_organizacao_id text default null, p_account_uuid text default null,
                                              p_provedor text default 'claude')
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_id uuid;
  v_versao bigint;
  v_cor smallint;
  v_prov text := coalesce(nullif(left(coalesce(p_provedor, ''), 20), ''), 'claude');
  v_org text := nullif(left(coalesce(p_organizacao_id, ''), 80), '');
  v_org_nome text := nullif(left(coalesce(p_organizacao, ''), 200), '');
  v_contas bigint;
begin
  if v_prov not in ('claude', 'agy') then raise exception 'provedor inválido'; end if;
  if length(coalesce(p_email, '')) > 254 or lower(coalesce(p_email, '')) !~
     '^[a-z0-9][a-z0-9._%+-]*@[a-z0-9]([a-z0-9-]*[a-z0-9])?([.][a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then
    raise exception 'e-mail inválido';
  end if;
  if v_org is not null and v_org !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'organização inválida';
  end if;
  -- Agente de antes da 0035 não manda a organização: com duas contas do mesmo e-mail NESTE provedor, ele não tem
  -- como escolher. Recusar é melhor do que sobrescrever uma das duas.
  if v_org is null then
    select count(*) into v_contas from public.contas where email = lower(p_email) and provedor = v_prov;
    if v_contas > 1 then
      return jsonb_build_object('ok', false, 'erro', 'há mais de uma conta com este e-mail; atualize o agente para distinguir a organização');
    end if;
  end if;
  select id into v_id from public.contas
    where email = lower(p_email) and provedor = v_prov and organizacao_id is not distinct from v_org;
  if v_id is null and v_org is not null then
    -- linha de antes da 0035: mesma organização textual e sem o uuid
    select id into v_id from public.contas
      where email = lower(p_email) and provedor = v_prov and organizacao_id is null
        and organizacao is not distinct from v_org_nome
      order by criado_em limit 1
      for update;
  end if;
  -- 0.28.0: o login próprio deste computador nunca vai ao cofre comum, nem com ele caído
  if v_id is not null and public.rvz_usa_login_proprio(v_id, v_pc) then
    return jsonb_build_object('ok', false, 'erro', 'este computador usa o login próprio desta conta');
  end if;
  -- Antes de qualquer gravação: conta que outro computador tem (atribuída a ele pelo login comum ou com posse viva)
  -- não muda daqui.
  if v_id is not null and (
       exists (select 1 from public.atribuicao where conta_id = v_id and computador_id <> v_pc and not login_proprio)
    or exists (select 1 from public.posse where conta_id = v_id and computador_id <> v_pc and expira_em > now())) then
    return jsonb_build_object('ok', false, 'erro', 'conta com outro computador agora; tente de novo em instantes');
  end if;
  select coalesce(max(cor) + 1, 0) % 32 into v_cor from public.contas;
  if v_id is not null then
    update public.contas
       set organizacao = coalesce(v_org_nome, organizacao), plano = left(p_plano, 40), nivel = left(p_nivel, 40),
           organizacao_id = coalesce(v_org, organizacao_id),
           account_uuid = coalesce(nullif(left(coalesce(p_account_uuid, ''), 80), ''), account_uuid),
           precisa_login = false
     where id = v_id;
  else
    insert into public.contas (email, provedor, organizacao, plano, nivel, organizacao_id, account_uuid, cor)
    values (lower(p_email), v_prov, v_org_nome, left(p_plano, 40), left(p_nivel, 40), v_org,
            nullif(left(coalesce(p_account_uuid, ''), 80), ''), v_cor)
    on conflict (email, provedor, (coalesce(organizacao_id, ''))) do update set
      organizacao = excluded.organizacao, plano = excluded.plano, nivel = excluded.nivel,
      account_uuid = coalesce(excluded.account_uuid, contas.account_uuid), precisa_login = false
    returning id into v_id;
  end if;
  select coalesce(versao, 0) + 1 into v_versao from public.cofre where conta_id = v_id;
  v_versao := coalesce(v_versao, 1);
  insert into public.cofre (conta_id, cifrado, nonce, versao, expira_em, gravado_por)
  values (v_id, decode(p_cifrado, 'base64'), decode(p_nonce, 'base64'), v_versao, p_expira_em, v_pc)
  on conflict (conta_id) do update set cifrado = excluded.cifrado, nonce = excluded.nonce, versao = excluded.versao,
                                       expira_em = excluded.expira_em, gravado_por = excluded.gravado_por,
                                       gravado_em = now();
  perform public.rvz_evento('conexao', format('%s (%s) conectada.', lower(p_email), coalesce(v_org_nome, 'sem organização')),
                            jsonb_build_object('conta', v_id, 'computador', v_pc, 'organizacao_id', v_org));
  return jsonb_build_object('ok', true, 'conta_id', v_id, 'versao', v_versao);
end $$;

-- 0047, mais (0.28.0): a conta do doador que também está em outro computador não é cedida (a cessão a daria pelo
-- rvz_atribuir, que a recusa calado, e o doador teria saído à toa).
create or replace function public.rvz_pode_doar(p_doador uuid, p_conta_doador uuid, p_decidido timestamptz, p_motivo text,
                                                p_pc uuid, p_conta uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
       p_doador <> p_pc and p_conta_doador is not null and p_conta_doador <> p_conta
       and p_decidido < now() - interval '30 minutes'
       and not (coalesce(p_motivo, '') = any(array['pedido pelo painel', 'pedido pela API']))
       and not exists (select 1 from public.atribuicao a where a.conta_id = p_conta_doador and a.computador_id <> p_doador)
       and exists (select 1 from public.computadores q
                    where q.id = p_doador and not q.revogado and q.visto_em > now() - interval '2 minutes'
                      and coalesce(q.ligado_desde, '-infinity'::timestamptz) < now() - interval '60 minutes')
       and not public.rvz_principal_segura(p_doador)
       and not public.rvz_computador_ativo(p_doador, 60)
       -- quem bateu o limite nessa conta (nas últimas 5 h) também espera por ela: não é doador, nem logo depois que
       -- ela renova (as leituras do histórico ainda não mudaram)
       and not public.rvz_pede_conta(p_doador, p_conta_doador, p_decidido, false)
       and public.rvz_uso_parado(p_conta_doador, 60)
       and public.rvz_serve_principal(p_conta_doador, p_pc), false)
$$;

-- 0058, mais (0.28.0): entrar_proprio abre, no computador escolhido, o login próprio de uma conta que já existe
-- (corpo {conta_id, email}; o e-mail tem de ser o da conta, do Claude).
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
  if p_acao in ('conectar', 'entrar_de_novo', 'conectar_agy', 'entrar_de_novo_agy', 'entrar_proprio') and coalesce(p_corpo ->> 'email', '')
       !~ '^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$' then
    raise exception 'e-mail inválido';
  end if;
  if p_acao = 'entrar_proprio' and (
       coalesce(p_corpo ->> 'conta_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.contas where id = (p_corpo ->> 'conta_id')::uuid and provedor = 'claude'
                                                    and email = lower(p_corpo ->> 'email'))) then
    raise exception 'conta desconhecida';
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
  -- o agente confere a organização do login que voltar com a da conta: a nuvem a escreve, o painel não escolhe
  if p_acao = 'entrar_proprio' then
    p_corpo := coalesce(p_corpo, '{}') || jsonb_build_object('organizacao_id',
                 (select organizacao_id from public.contas where id = (p_corpo ->> 'conta_id')::uuid));
  end if;
  insert into public.comandos (criado_por, computador_id, acao, corpo)
  values (auth.uid(), p_computador, p_acao, coalesce(p_corpo, '{}')) returning id into v_id;
  perform public.rvz_auditar('comando', p_acao, jsonb_build_object('computador', p_computador, 'id', v_id));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
