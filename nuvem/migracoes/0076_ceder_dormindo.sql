-- Reveza AI · 0076 · computador fora do ar cede a conta com folga (0.32.0, desligado de fábrica).
-- reaplicável: sim (colunas com "if not exists", gatilho recriado e funções com create or replace).
--
-- O caso (12 e 13/12/2026): um notebook que dormia segurou por dois dias uma conta com folga, enquanto outro computador
-- batia no limite sem conta livre. A cessão da 0047 pede o doador ligado, e quem dorme não prova nada.
--
-- O perigo: o token de renovação gira a cada uso. O computador que acorda tem sessões abertas que renovam o login
-- em menos de um segundo, antes de qualquer conversa com a nuvem, e derrubariam o login de quem recebeu a conta.
--
-- A regra: a nuvem só passa adiante o login que o agente do dono renovou sozinho, que nenhuma sessão viu, e só se ele
-- avisou, antes de sumir, que estava assim (a marca `guardado_versao`, na linha da atribuição). A marca vale enquanto
-- a versão dela for a do cofre. O agente a baixa, com a nuvem confirmando, antes de girar ou devolver o token.
--
-- 1. Desligado de fábrica (`ceder_dormindo`, falso): sem a chave, nenhuma marca sobe e a decisão é a de antes.
-- 2. Quem recebe: o mesmo da 0047 (trabalhando, na conta cheia ou acima do gatilho, sem outra livre), e só depois de
--    nenhum computador ligado e parado poder ceder.
-- 3. Quem cede: sem notícia há mais de 15 min, com a marca de pé e na versão do cofre, sem atividade nem limite em
--    60 min, sem login próprio, sem sessão de projeto segurando a conta quando foi visto pela última vez, sem escolha à
--    mão nas últimas 24 h. Entre vários, a conta com mais folga na semana.
-- 4. O uso da conta de quem dorme é o da última leitura dele: ninguém mais lê nem gasta uma conta atribuída, e a regra
--    comum (leitura de menos de 15 min) a deixaria de fora para sempre. A janela que já renovou vale zero.
-- 5. O dono fica com a linha sem conta e não ganha outra dormindo. Quando volta, recebe uma livre como "computador sem
--    conta"; sem nenhuma e com alguém trabalhando nele, o painel avisa.
-- 6. Sem a marca, não cede e avisa no painel, uma vez por hora.
-- 7. Desligar a chave apaga todas as marcas na mesma transação, e o computador que voltou a uma versão que não conhece o
--    login guardado não cede, com marca ou sem.

alter table public.config drop constraint if exists config_chave_check;
alter table public.config add constraint config_chave_check check (chave in ('auto', 'modo', 'aviso', 'troca',
  'rodizio_minutos', 'rodizio_ordem', 'intervalo_s', 'retomar_terminal', 'espera_entre_trocas_s', 'proximo_rodizio_em',
  'fuso', 'alertas_ate', 'exigir_duas_etapas', 'cofre_impressao', 'atualizar_sozinho', 'atualizacao_vez',
  'nuvem_versao', 'nuvem_atualizacao', 'publicado', 'impressoes', 'painel_publicacao', 'atualizacao_completa',
  'publicacao_vez', 'idioma', 'assistente_atualizar', 'criticas', 'criticas_gatilho', 'aproveitar_vencer',
  'aproveitar_horas', 'prioridade_gatilho', 'atualizacao_etapa',
  'atualizacao_observar_min', 'ceder_dormindo'));

-- guardado_versao: a versão do cofre que o agente deixou fora do alcance das sessões; vazia, sem a marca.
-- guardado_ordem: o número do último pedido do agente. Um pedido atrasado na rede não levanta a marca que ele já baixou.
alter table public.atribuicao add column if not exists guardado_versao bigint;
alter table public.atribuicao add column if not exists guardado_em timestamptz;
alter table public.atribuicao add column if not exists guardado_ordem bigint;

-- A marca é da conta de agora: a que chega nunca herda a da que saiu.
create or replace function public.rvz_limpar_guardado() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.guardado_versao := null;
  new.guardado_em := null;
  return new;
end $$;
revoke all on function public.rvz_limpar_guardado() from public, anon, authenticated;

drop trigger if exists atribuicao_limpar_guardado on public.atribuicao;
create trigger atribuicao_limpar_guardado before insert or update of conta_id on public.atribuicao
for each row execute function public.rvz_limpar_guardado();

create or replace function public.rvz_ceder_dormindo_ligado() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(case when jsonb_typeof(v) = 'boolean' then (v #>> '{}')::boolean end, false)
    from (select public.rvz_cfg('ceder_dormindo', 'false') as v) c
$$;

-- O agente levanta ou baixa a marca da conta em uso. `ok` ao baixar é a licença dele para girar ou devolver o token às
-- sessões: a conta ainda é deste computador, e daqui em diante ninguém a cede. A resposta leva a versão do cofre, para
-- ele saber se a cópia dele é a de lá. Levantar e ser recusado também baixa: com resposta, os dois lados sabem.
create or replace function public.agente_login_guardado(p_conta uuid, p_versao bigint, p_guardado boolean, p_ordem bigint)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  a record;
  v_versao bigint;
  v_erro text;
begin
  if p_conta is null or p_guardado is null or p_ordem is null then raise exception 'pedido inválido'; end if;
  -- a linha presa: uma cessão em andamento termina antes, e aqui já não há linha
  select conta_id, login_proprio, guardado_ordem into a
    from public.atribuicao where computador_id = v_pc and provedor = 'claude' for update;
  if a.conta_id is distinct from p_conta then
    return jsonb_build_object('ok', false, 'erro', 'a conta não é mais deste computador');
  end if;
  if a.guardado_ordem is not null and p_ordem <= a.guardado_ordem then
    return jsonb_build_object('ok', false, 'erro', 'pedido antigo', 'ordem', a.guardado_ordem);
  end if;
  select versao into v_versao from public.cofre where conta_id = p_conta;
  if p_guardado then
    v_erro := case
      when not public.rvz_ceder_dormindo_ligado() then 'desligado'
      when a.login_proprio then 'este computador usa o login próprio desta conta'
      when v_versao is null or p_versao is distinct from v_versao then 'versão do cofre mudou'
      when not exists (select 1 from public.posse p where p.conta_id = p_conta and p.computador_id = v_pc and p.expira_em > now())
        then 'sem posse' end;
  end if;
  update public.atribuicao
     set guardado_versao = case when p_guardado and v_erro is null then v_versao end,
         guardado_em = case when p_guardado and v_erro is null then now() end,
         guardado_ordem = p_ordem
   where computador_id = v_pc and provedor = 'claude';
  return jsonb_build_object('ok', v_erro is null, 'erro', v_erro, 'versao', v_versao, 'ordem', p_ordem);
end $$;

-- O uso da conta quando o computador p_visto foi visto pela última vez, com zero na janela que renovou de lá para cá. Nulo
-- quando a das 5 h ou a da semana não é daquela hora: conta que ele já não lia não se sabe como está.
create or replace function public.rvz_pct_dormindo(p_conta uuid, p_visto timestamptz) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select case when bool_and(j.lido_em > p_visto - interval '15 minutes' or j.reset_em <= now())
                     filter (where j.tipo in ('five_hour', 'seven_day'))
              then max(case when j.reset_em <= now() then 0 else j.pct end) end
    from public.uso_janelas j
   where j.conta_id = p_conta and j.pct is not null
     and j.tipo in ('five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet')
$$;

-- As condições da rvz_serve_principal (0069), com o uso da rvz_pct_dormindo. Um teste compara as duas, caso a caso.
create or replace function public.rvz_serve_dormindo(p_conta uuid, p_pc uuid, p_visto timestamptz) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.contas c
     where c.id = p_conta and not c.pausada and not public.rvz_sem_login_para(c.id, p_pc)
       and not exists (select 1 from public.contas_sem_modelo s
                        where s.conta_id = c.id and s.computador_id = p_pc and s.ate > now())
       and exists (select 1 from public.cofre k where k.conta_id = c.id)
       and public.rvz_principal_pode(c.id)
       and not public.rvz_de_outro_computador(c.id, p_pc)
       and public.rvz_agenda_permite(c.agenda)
       and coalesce(public.rvz_pct_dormindo(c.id, p_visto) < (public.rvz_cfg('aviso', '90') #>> '{}')::numeric, false)
       and (c.teto_semana is null or coalesce((select case when j.reset_em <= now() then 0 else j.pct end
                                                 from public.uso_janelas j
                                                where j.conta_id = c.id and j.tipo = 'seven_day'), 0) < c.teto_semana))
$$;

-- O computador p_doador, fora do ar, pode ceder a conta dele a p_pc: o item 3 do topo. `p_com_marca` falso responde só
-- pelo resto (é o aviso de que faltou a marca).
create or replace function public.rvz_pode_ceder_dormindo(p_doador uuid, p_conta_doador uuid, p_pc uuid, p_conta uuid,
                                                          p_com_marca boolean default true) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.rvz_ceder_dormindo_ligado() and exists (
    select 1 from public.atribuicao a
      join public.computadores q on q.id = a.computador_id
     where a.computador_id = p_doador and a.provedor = 'claude' and a.conta_id = p_conta_doador
       and p_doador <> p_pc and p_conta_doador is distinct from p_conta
       and not q.revogado and q.visto_em < now() - interval '15 minutes'
       and not a.login_proprio
       and not (coalesce(a.motivo, '') = any(array['pedido pelo painel', 'pedido pela API'])
                and a.decidido_em > now() - interval '24 hours')
       -- a trava de projeto vence sozinha enquanto ele dorme: vale a que estava de pé na última notícia
       and not (cardinality(coalesce(a.segura_unidades, '{}')) > 0 and a.segura_ate > q.visto_em)
       -- a versão: quem voltou para uma de antes não baixa a marca que deixou de pé
       and (not p_com_marca or (public.rvz_versao_agente(q.versao) >= public.rvz_versao_agente('0.32.0')
                                and a.guardado_versao = (select k.versao from public.cofre k where k.conta_id = a.conta_id)))
       and not exists (select 1 from public.atribuicao o where o.conta_id = a.conta_id and o.computador_id <> p_doador)
       and not exists (select 1 from public.posse p where p.conta_id = a.conta_id and p.expira_em > now()
                        and p.computador_id <> p_pc)
       and not public.rvz_computador_ativo(p_doador, 60)
       and public.rvz_serve_dormindo(a.conta_id, p_pc, q.visto_em))
$$;

-- Sem candidata para quem encheu, e sem computador ligado que ceda: a conta de um computador fora do ar. true = cedeu;
-- false = não há doador; nulo = uma trava estava com outra decisão (o cron tenta no minuto seguinte, sem alerta).
create or replace function public.rvz_ceder_dormindo(p_pc uuid, p_conta uuid, p_desde timestamptz, p_limite boolean)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d record;
  v_doadores int;
  v_vistos int := 0;
begin
  if not public.rvz_ceder_dormindo_ligado() then return false; end if;
  if p_conta is null or not public.rvz_pede_conta(p_pc, p_conta, p_desde, p_limite) then return false; end if;
  select count(*) into v_doadores from public.atribuicao a
   where a.provedor = 'claude' and public.rvz_pode_ceder_dormindo(a.computador_id, a.conta_id, p_pc, p_conta);
  if v_doadores = 0 then
    -- havia uma, e só faltou a marca: o painel fica sabendo por que ela não veio
    for d in
      select a.computador_id as pc, a.conta_id as conta, q.nome from public.atribuicao a
        join public.computadores q on q.id = a.computador_id
       where a.provedor = 'claude' and public.rvz_pode_ceder_dormindo(a.computador_id, a.conta_id, p_pc, p_conta, false)
         and not exists (select 1 from public.eventos e where e.tipo = 'aviso' and e.dados ->> 'motivo' = 'dormindo_sem_guarda'
                          and e.dados ->> 'computador' = a.computador_id::text and e.em > now() - interval '1 hour')
    loop
      perform public.rvz_evento('aviso',
        format('O computador %s está fora do ar com uma conta que tem folga, e ela não foi cedida: o login não estava guardado quando ele saiu do ar.', d.nome),
        -- `conta_parada`, e não `conta`: com ela, este aviso calaria o de 90% da mesma conta por 5 h
        jsonb_build_object('motivo', 'dormindo_sem_guarda', 'computador', d.pc, 'conta_parada', d.conta));
    end loop;
    return false;
  end if;
  -- a mesma ordem de travas da rvz_ceder_parada: as linhas, sem esperar, e depois a trava das trocas, também sem esperar
  for d in
    select a.computador_id as pc, a.conta_id as conta
      from public.atribuicao a
      join public.computadores q on q.id = a.computador_id
     where a.provedor = 'claude' and public.rvz_pode_ceder_dormindo(a.computador_id, a.conta_id, p_pc, p_conta)
     order by (select case when j.reset_em <= now() then 0 else j.pct end from public.uso_janelas j
                where j.conta_id = a.conta_id and j.tipo = 'seven_day') nulls last,
              public.rvz_pct_dormindo(a.conta_id, q.visto_em), a.computador_id
       for update of a, q skip locked
  loop
    v_vistos := v_vistos + 1;
    if not pg_try_advisory_xact_lock(778801) then return null; end if;
    -- com as linhas presas, de novo: ele pode ter acordado (o olá) ou baixado a marca entre a lista e a trava
    continue when not public.rvz_pode_ceder_dormindo(d.pc, d.conta, p_pc, p_conta);
    perform public.rvz_atribuir(d.pc, null, 'fora do ar: cedeu a conta a um computador no limite');
    perform public.rvz_atribuir(p_pc, d.conta, 'recebeu a conta de um computador fora do ar');
    return true;
  end loop;
  if v_vistos < v_doadores then return null; end if;
  return false;
end $$;

-- painel_config: o corpo da 0055, com a chave nova. Desligá-la apaga as marcas: o agente que a vê desligada devolve o
-- login às sessões sem perguntar, porque nenhuma cessão é possível dali em diante.
create or replace function public.painel_config(p_chave text, p_valor jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_aviso numeric; v_troca numeric;
begin
  perform public.rvz_exigir_admin();
  case p_chave
    when 'auto', 'retomar_terminal' then
      if jsonb_typeof(p_valor) <> 'boolean' then raise exception 'precisa ser verdadeiro ou falso'; end if;
    when 'exigir_duas_etapas' then
      if jsonb_typeof(p_valor) <> 'boolean' then raise exception 'precisa ser verdadeiro ou falso'; end if;
      -- exigir sem ter as próprias duas etapas trancaria quem ligou do lado de fora
      if (p_valor #>> '{}')::boolean and not public.rvz_tem_duas_etapas(auth.uid()) then
        raise exception 'ative as suas duas etapas antes de exigir dos administradores';
      end if;
    when 'modo' then
      if coalesce(p_valor #>> '{}', '') not in ('limite', 'limiar', 'rodizio') then raise exception 'modo desconhecido'; end if;
    when 'aviso', 'troca' then
      if jsonb_typeof(p_valor) <> 'number' or (p_valor #>> '{}')::numeric not between 1 and 100 then
        raise exception 'limiar entre 1 e 100';
      end if;
      v_aviso := case when p_chave = 'aviso' then (p_valor #>> '{}')::numeric else (public.rvz_cfg('aviso', '90') #>> '{}')::numeric end;
      v_troca := case when p_chave = 'troca' then (p_valor #>> '{}')::numeric else (public.rvz_cfg('troca', '95') #>> '{}')::numeric end;
      if v_aviso >= v_troca then raise exception 'o aviso precisa ser menor que a troca'; end if;
    when 'rodizio_minutos' then
      if jsonb_typeof(p_valor) <> 'number' or (p_valor #>> '{}')::numeric not between 15 and 480 then
        raise exception 'rodízio de 15 a 480 minutos';
      end if;
    when 'rodizio_ordem' then
      if coalesce(p_valor #>> '{}', '') not in ('aleatoria', 'menor_uso') then raise exception 'ordem desconhecida'; end if;
    when 'intervalo_s' then
      -- o tempo de atualização que a pessoa escolhe no painel
      if jsonb_typeof(p_valor) <> 'number' or (p_valor #>> '{}')::numeric not in (5, 10, 15, 30) then
        raise exception 'tempo de atualização: 5, 10, 15 ou 30 segundos';
      end if;
    when 'espera_entre_trocas_s' then
      if jsonb_typeof(p_valor) <> 'number' or (p_valor #>> '{}')::numeric not between 30 and 3600 then
        raise exception 'espera de 30 a 3600 segundos';
      end if;
    when 'fuso' then
      if not exists (select 1 from pg_timezone_names where name = p_valor #>> '{}') then raise exception 'fuso desconhecido'; end if;
    when 'assistente_atualizar' then
      -- o assistente de código (0.8.0): o jeito dele, sempre a mais nova (o agente atualiza) ou só pelo painel
      if jsonb_typeof(p_valor) <> 'string' or p_valor #>> '{}' not in ('padrao', 'sozinho', 'manual') then
        raise exception 'assistente: padrao, sozinho ou manual';
      end if;
    when 'criticas' then
      -- sessões críticas (0.15.0): sem conta com folga abaixo do gatilho, só as sessões marcadas seguem
      if jsonb_typeof(p_valor) <> 'boolean' then raise exception 'precisa ser verdadeiro ou falso'; end if;
    when 'criticas_gatilho' then
      if jsonb_typeof(p_valor) <> 'number' or (p_valor #>> '{}')::numeric not between 50 and 95 then
        raise exception 'gatilho das sessões críticas de 50 a 95';
      end if;
    when 'aproveitar_vencer' then
      -- usar primeiro a conta cuja semana vai renovar com sobra (0.22.3)
      if jsonb_typeof(p_valor) <> 'boolean' then raise exception 'precisa ser verdadeiro ou falso'; end if;
    when 'ceder_dormindo' then
      -- o computador fora do ar cede a conta com folga a quem bateu o limite (0.32.0)
      if jsonb_typeof(p_valor) <> 'boolean' then raise exception 'precisa ser verdadeiro ou falso'; end if;
    when 'aproveitar_horas' then
      if jsonb_typeof(p_valor) <> 'number' or (p_valor #>> '{}')::numeric not between 12 and 168
         or (p_valor #>> '{}')::numeric <> trunc((p_valor #>> '{}')::numeric) then
        raise exception 'a semana que renova em até 12 a 168 horas (número inteiro)';
      end if;
      p_valor := to_jsonb(trunc((p_valor #>> '{}')::numeric)::int);
    when 'prioridade_gatilho' then
      -- prioridade por projeto (0.22.4): a sessão baixa espera quando nenhuma conta está abaixo deste número
      if jsonb_typeof(p_valor) is distinct from 'number' or (p_valor #>> '{}')::numeric not between 30 and 95
         or (p_valor #>> '{}')::numeric <> trunc((p_valor #>> '{}')::numeric) then
        raise exception 'gatilho da prioridade baixa de 30 a 95 (número inteiro)';
      end if;
      p_valor := to_jsonb(trunc((p_valor #>> '{}')::numeric)::int);
    when 'atualizacao_observar_min' then
      -- atualização por etapas (0.24.0): os minutos de uso do primeiro computador na versão nova antes dos outros
      if jsonb_typeof(p_valor) is distinct from 'number' then
        raise exception 'observar o primeiro computador: 0 (desligado) ou de 15 a 1440 minutos (número inteiro)';
      end if;
      if (p_valor #>> '{}')::numeric <> trunc((p_valor #>> '{}')::numeric)
         or not ((p_valor #>> '{}')::numeric = 0 or (p_valor #>> '{}')::numeric between 15 and 1440) then
        raise exception 'observar o primeiro computador: 0 (desligado) ou de 15 a 1440 minutos (número inteiro)';
      end if;
      p_valor := to_jsonb(trunc((p_valor #>> '{}')::numeric)::int);
    when 'atualizar_sozinho' then
      if jsonb_typeof(p_valor) = 'boolean' then
        null;
      elsif jsonb_typeof(p_valor) = 'string' and p_valor #>> '{}' in ('desligada', 'madrugada', 'assim_que_sair') then
        -- os dois jeitos de antes ficam como eram (false e true): todo agente entende
        if p_valor #>> '{}' = 'desligada' then p_valor := 'false'::jsonb;
        elsif p_valor #>> '{}' = 'madrugada' then p_valor := 'true'::jsonb;
        end if;
      else
        raise exception 'atualizar sozinho: desligada, madrugada ou assim_que_sair';
      end if;
    else
      raise exception 'configuração desconhecida';
  end case;
  insert into public.config (chave, valor, mudado_por, mudado_em) values (p_chave, p_valor, auth.uid(), now())
  on conflict (chave) do update set valor = excluded.valor, mudado_por = excluded.mudado_por, mudado_em = now();
  if p_chave in ('modo', 'rodizio_minutos') then delete from public.config where chave = 'proximo_rodizio_em'; end if;
  -- gravar a escolha (mesmo a mesma: é o Retomar do painel) destrava a vez parada, depois de uma atualização sozinha que
  -- voltou para a anterior. A que está em andamento fica: apagá-la daria a vez a outro computador com este ainda no meio,
  -- e o resultado dele (inclusive a volta para a anterior) não acharia a vez para parar os outros.
  if p_chave = 'atualizar_sozinho' then
    -- a mesma trava da vez e da vigia: sem ela, o Retomar no mesmo instante em que o portão para a vez se perdia
    -- (revisão 2 da 0.24.0; o apagar sem trava já era assim antes)
    perform pg_advisory_xact_lock(778802);
    delete from public.config where chave = 'atualizacao_vez' and valor ->> 'estado' is distinct from 'em_andamento';
    -- a etapa que falhou com outro no meio da vez: se a vez dele parou por outro motivo (45 min, volta para a anterior)
    -- e acabou de ser destravada aqui, o Retomar vale já (revisão da 0.24.0: sem isto, a pergunta seguinte parava a vez
    -- de novo, sem aviso, e pedia um segundo Retomar)
    if not exists (select 1 from public.config where chave = 'atualizacao_vez') then
      update public.config set valor = valor || jsonb_build_object('parou_vez', true), mudado_em = now()
       where chave = 'atualizacao_etapa' and valor ->> 'estado' = 'falhou' and (valor ->> 'parou_vez')::boolean is not true;
    end if;
  end if;
  if p_chave = 'ceder_dormindo' and not (p_valor #>> '{}')::boolean then
    -- todas as linhas, e não só as marcadas: a de um agente que está levantando a marca neste instante está presa, e
    -- esta espera por ela (com o filtro, a marca de quem ainda não gravou escaparia). Na ordem da decisão, para as duas
    -- não se travarem
    perform 1 from public.atribuicao where provedor = 'claude' order by computador_id for update;
    update public.atribuicao set guardado_versao = null, guardado_em = null where provedor = 'claude';
  end if;
  perform public.rvz_auditar('config', p_chave, jsonb_build_object('valor', p_valor));
  return jsonb_build_object('ok', true);
end $$;

-- rvz_decidir_passe: o corpo da 0070; 0.32.0: a cessão de quem está fora do ar, depois da de quem está ligado e parado.
create or replace function public.rvz_decidir_passe(p_pc uuid, p_provedor text, p_limite boolean) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$

declare
  v_auto boolean := (public.rvz_cfg('auto', 'false') #>> '{}')::boolean;
  v_modo text := public.rvz_cfg('modo', '"limiar"') #>> '{}';
  v_aviso numeric := (public.rvz_cfg('aviso', '90') #>> '{}')::numeric;
  v_troca numeric := (public.rvz_cfg('troca', '95') #>> '{}')::numeric;
  v_espera int := (public.rvz_cfg('espera_entre_trocas_s', '90') #>> '{}')::int;
  v_rod_ordem text := public.rvz_cfg('rodizio_ordem', '"aleatoria"') #>> '{}';
  v_prox timestamptz := nullif(public.rvz_cfg('proximo_rodizio_em', 'null') #>> '{}', '')::timestamptz;
  v_gatilho numeric := case when v_modo = 'limite' then 100 else v_troca end;
  v_manual text[] := array['pedido pelo painel', 'pedido pela API'];
  v_atual uuid;
  v_quando timestamptz;
  v_motivo text;
  v_pref uuid;
  v_esperou boolean;
  v_ef numeric;
  v_cheia boolean;
  v_cedeu boolean;
  v_pausada boolean;
  v_sem_login boolean;
  v_so_empresa boolean;
  v_de_outro boolean;
  v_segura boolean;
  v_cand uuid;
  v_regra text;
  v_teto_manual boolean;
  v_teto_manual_ate timestamptz;
  v_trocas int := 0;
  v_reservadas int;
  v_projetos text;
  v_fora text;
  v_outras int;
  v_outros text;
begin
  select conta_id, decidido_em, motivo, teto_manual, teto_manual_ate into v_atual, v_quando, v_motivo, v_teto_manual, v_teto_manual_ate
    from public.atribuicao where computador_id = p_pc and provedor = p_provedor for update;
  -- a preferida é a do Claude; a do agy se resolve pela prioridade das contas (a ordem da rvz_candidatas)
  v_pref := case when p_provedor = 'claude'
                 then (select q.conta_preferida from public.computadores q where q.id = p_pc) end;

  -- Computador sem conta neste provedor: recebe a melhor livre dele (mesmo com a troca automática desligada,
  -- para começar a trabalhar). A preferida dele vem primeiro na lista.
  if v_atual is null then
    select conta_id into v_cand from public.rvz_candidatas(p_pc, 'preferencia', p_provedor) limit 1;
    if v_cand is not null then
      perform public.rvz_atribuir(p_pc, v_cand, 'computador sem conta');
      v_trocas := v_trocas + 1;
    -- 0.32.0: cedeu a conta fora do ar, voltou, alguém trabalha nele e não há outra livre: o painel avisa
    elsif v_motivo = 'fora do ar: cedeu a conta a um computador no limite' and public.rvz_computador_ativo(p_pc, 15)
       and not exists (select 1 from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'sem_livre'
                        and dados ->> 'computador' = p_pc::text and em > now() - interval '1 hour') then
      perform public.rvz_evento('alerta', 'Nenhuma conta livre para trocar.',
                                jsonb_build_object('motivo', 'sem_livre', 'computador', p_pc, 'voltou', true));
    end if;
    return v_trocas;
  end if;

  -- A conta em uso foi pausada, perdeu o login ou ficou só de projetos separados: sai de uso na hora, para a melhor
  -- que houver, mesmo com a troca automática desligada (pausar é dizer "não use esta"). Sem outra, fica onde está.
  select c.pausada, public.rvz_sem_login_para(c.id, p_pc) into v_pausada, v_sem_login
    from public.contas c where c.id = v_atual;
  v_so_empresa := p_provedor = 'claude' and not public.rvz_principal_pode(v_atual);
  v_segura := p_provedor = 'claude' and public.rvz_principal_segura(p_pc);

  -- Uma sessão do projeto roda neste login e só pode rodar nas contas dele: a conta fica, mesmo cheia, pausada ou sem
  -- login (trocar levaria a sessão junto para uma conta que não é dele). O alerta diz o que fazer.
  if v_segura then
    v_ef := public.rvz_pct_efetivo(v_atual);
    if (coalesce(v_pausada, false) or coalesce(v_sem_login, false) or p_limite or coalesce(v_ef, 0) >= v_gatilho)
       and not exists (select 1 from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'principal_segura'
                       and dados ->> 'computador' = p_pc::text and em > now() - interval '1 hour') then
      perform public.rvz_evento('alerta',
        case when coalesce(v_pausada, false) or coalesce(v_sem_login, false)
             then 'A conta em uso foi pausada ou perdeu o login e fica neste computador porque uma sessão de projeto só pode rodar nela. Feche essa sessão para trocar de conta.'
             else 'A conta em uso encheu e fica neste computador porque uma sessão de projeto só pode rodar nela. Feche essa sessão para as outras trocarem de conta.' end,
        jsonb_build_object('motivo', 'principal_segura', 'computador', p_pc, 'conta', v_atual));
    end if;
    return v_trocas;
  end if;

  if coalesce(v_pausada, false) or coalesce(v_sem_login, false) or v_so_empresa then
    v_cand := public.rvz_escolher(p_pc, null, 100, p_provedor);
    v_de_outro := p_provedor = 'claude' and public.rvz_de_outro_computador(v_atual, p_pc);
    -- Só sobraram contas de projeto e a em uso é de um projeto de outro computador: vai para uma conta de projeto
    -- daqui, para soltar a outra. Sem nenhuma, fica e avisa uma vez por hora (veja o item 3 no topo da 0047).
    if v_cand is null and v_de_outro then
      select k.conta_id into v_cand
        from public.empresas u
       cross join lateral public.rvz_candidatas_trilha(p_pc, u.id, 100, false) k
       where u.so_contas_dela and public.rvz_unidade_de(u.id) = u.id and public.rvz_unidade_ligada(u.id)
         and public.rvz_roda_em(u.id, p_pc)
         and not public.rvz_de_outro_computador(k.conta_id, p_pc)
       order by k.efetivo limit 1;
      if v_cand is null
         and not exists (select 1 from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'principal_de_outro'
                         and dados ->> 'computador' = p_pc::text and em > now() - interval '1 hour') then
        perform public.rvz_evento('alerta',
          format('O computador %s está numa conta de um projeto de outro computador e não há conta livre para trocar. Deixe uma conta sem projeto, ou que seja de um projeto dele.',
                 (select q.nome from public.computadores q where q.id = p_pc)),
          jsonb_build_object('motivo', 'principal_de_outro', 'computador', p_pc, 'conta', v_atual));
      end if;
    end if;
    if v_cand is not null then
      perform public.rvz_atribuir(p_pc, v_cand,
        case when v_pausada then 'a conta em uso foi pausada' when v_sem_login then 'a conta em uso precisa entrar de novo'
             when v_de_outro then 'a conta em uso é de um projeto de outro computador'
             else 'a conta em uso agora é só de projetos separados' end);
      v_trocas := v_trocas + 1;
    end if;
    return v_trocas;
  end if;

  if not v_auto then return v_trocas; end if;
  v_ef := public.rvz_pct_efetivo(v_atual);
  v_esperou := v_quando is null or v_quando < now() - make_interval(secs => v_espera);
  -- cheia pelo uso (o agente_limite grava 100% na janela de 5 h antes de decidir); a conta sem o modelo da sessão
  -- (agente_sem_modelo) não está cheia: sem outra abaixo do gatilho, a sessão segue no modelo padrão nela
  v_cheia := v_ef is not null and v_ef >= 100;

  -- O computador que cedeu a conta fica na do meio enquanto não pede conta, sem troca pela regra (limiar, preferida,
  -- devolução, rodízio) nem aviso de 90%: trocar pegaria a próxima conta boa, e ele viraria doador de novo. Quando
  -- volta a trabalhar e bate o limite, troca pelo caminho normal (o limite nessa conta depois de recebê-la vale por
  -- 5 h, e não só os 15 min da sessão).
  if not p_limite and v_motivo = 'parado: cedeu a conta a um computador no limite'
     and not public.rvz_pede_conta(p_pc, v_atual, v_quando, false) then
    return v_trocas;
  end if;

  if p_limite or (v_ef is not null and v_ef >= v_gatilho) then
    -- a livre de sempre; sem ela, a com mais folga (a em uso cheia aceita até 100%)
    v_cand := public.rvz_escolher(p_pc, case when p_limite then null else v_ef end,
                                  case when v_cheia then 100 else v_gatilho end, p_provedor);
    if v_cand is null then
      -- sem conta livre: a de um computador parado, pela conta do meio (veja o topo da 0047). Só com a conta em uso
      -- cheia ou acima do gatilho (a falta do modelo da sessão, agente_sem_modelo, chega aqui com limite e a conta
      -- com folga) e com a mesma espera entre trocas da troca de sempre.
      v_cedeu := case when v_cheia or (v_ef is not null and v_ef >= v_gatilho and (p_limite or v_esperou))
                      then public.rvz_ceder_parada(p_pc, v_atual, v_quando, p_limite, p_provedor) else false end;
      -- 0.32.0: nenhum computador ligado e parado cedeu: a de um computador fora do ar (desligado de fábrica)
      if v_cedeu = false and p_provedor = 'claude' and (v_cheia or (v_ef >= v_gatilho and (p_limite or v_esperou))) then
        v_cedeu := public.rvz_ceder_dormindo(p_pc, v_atual, v_quando, p_limite);
      end if;
      if v_cedeu then
        v_trocas := v_trocas + 2;
      -- 0.25.0: a espera de 1 h entre alertas é por provedor (a falta do agy não cala a do Claude), e o do agy diz o
      -- provedor (o conselheiro de contas conta só as faltas do Claude). O do Claude segue igual ao de sempre.
      elsif v_cedeu is not null and not exists (select 1 from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'sem_livre'
                     and coalesce(dados ->> 'provedor', 'claude') = p_provedor and not (dados ? 'voltou')
                     and em > now() - interval '1 hour') then
        if p_provedor = 'claude' then
          -- a folga que existe e está reservada a um projeto: o aviso diz quantas e de qual, para a pessoa poder liberar.
          -- Só a que a troca pegaria (rvz_escolher, 0066): abaixo do gatilho e da conta em uso, e até 95 com ela cheia
          select count(distinct r.conta_id), left(string_agg(distinct r.projeto, ', '), 160) into v_reservadas, v_projetos
            from public.rvz_reservadas_com_folga(p_pc, least(95, case when v_cheia then 95 else v_gatilho end,
                                                             case when p_limite then 95 else coalesce(v_ef, 95) end)) r;
          -- e se quem devia usá-las está aqui, fora da trilha (só o texto do aviso depende disto: um erro não para a
          -- decisão). Com conta de outro projeto parada, o aviso fica nela, que dá para liberar; o das conversas fora da
          -- trilha sai à parte (0072)
          if v_reservadas > 0 then
            begin
              select left(string_agg(f.nome, ', '), 160) into v_fora from public.rvz_fora_da_trilha(p_pc) f;
              if v_fora is not null then
                select count(distinct r.conta_id), left(string_agg(distinct r.projeto, ', '), 160) into v_outras, v_outros
                  from public.rvz_reservadas_com_folga(p_pc, least(95, case when v_cheia then 95 else v_gatilho end,
                                                                   case when p_limite then 95 else coalesce(v_ef, 95) end)) r
                 where not exists (select 1 from public.rvz_fora_da_trilha(p_pc) f
                                    where r.conta_id = any (public.rvz_contas_efetivas(f.empresa_id)));
                if v_outras > 0 then
                  v_reservadas := v_outras;
                  v_projetos := v_outros;
                  v_fora := null;
                end if;
              end if;
            exception when others then
              raise warning 'conversas fora da trilha: % (%)', sqlerrm, sqlstate;
            end;
          end if;
          perform public.rvz_evento('alerta',
            'Nenhuma conta livre para trocar.' || case
              when v_reservadas > 0 and v_fora is not null then format(' Há conta com folga no projeto (%s), mas as conversas de %s estão na conta deste computador, e não na do projeto: feche e abra de novo o programa em que elas rodam.', v_projetos, v_fora)
              when v_reservadas = 1 then format(' 1 conta com folga está reservada para projeto (%s): tire-a do projeto no painel para este computador usar.', v_projetos)
              when v_reservadas > 1 then format(' %s contas com folga estão reservadas para projeto (%s): tire uma delas do projeto no painel para este computador usar.', v_reservadas, v_projetos)
              else '' end,
            jsonb_build_object('motivo', 'sem_livre', 'computador', p_pc)
              || case when v_reservadas > 0 then jsonb_build_object('reservadas', v_reservadas, 'projetos', v_projetos)
                      else '{}'::jsonb end
              || case when v_fora is not null then jsonb_build_object('fora', v_fora) else '{}'::jsonb end);
        else
          perform public.rvz_evento('alerta', 'Nenhuma conta livre do AGY para trocar.',
                                    jsonb_build_object('motivo', 'sem_livre', 'computador', p_pc, 'provedor', p_provedor));
        end if;
      end if;
    elsif p_limite or v_cheia or v_esperou then
      perform public.rvz_atribuir(p_pc, v_cand,
        case when p_limite then 'a sessão bateu o limite' when v_cheia or v_modo = 'limite' then 'chegou a 100%'
             else format('chegou a %s%%', v_troca) end);
      v_trocas := v_trocas + 1;
    end if;
    return v_trocas;
  end if;

  -- 0.26.0: a regra da própria conta vale também em uso (antes só filtrava a escolha, e a conta com limite da semana
  -- em 50% seguia em uso até o gatilho). Passou do limite da semana dela ou está fora da agenda dela: depois da espera
  -- entre trocas, vai para a melhor livre abaixo do gatilho (a conta fora da regra dela não é candidata). Sem outra,
  -- fica e avisa uma vez a cada 5 h por conta, só no painel (aviso com `regra`, sem `pct`).
  v_regra := public.rvz_fora_da_regra(v_atual);
  -- 0.27.0: a conta escolhida no painel (teto_manual, da 0064) passa por cima do limite da semana dela até a semana
  -- renovar; a agenda continua valendo, também quando os dois pegam juntos.
  if v_regra = 'teto' and coalesce(v_teto_manual, false) and v_teto_manual_ate > now() then
    v_regra := case when not public.rvz_agenda_permite((select agenda from public.contas where id = v_atual))
                    then 'agenda' else null end;
  end if;
  if v_regra is not null then
    if v_esperou then
      v_cand := public.rvz_escolher(p_pc, null, v_gatilho, p_provedor);
      if v_cand is not null then
        perform public.rvz_atribuir(p_pc, v_cand,
          case when v_regra = 'teto' then 'a conta em uso passou do limite da semana dela'
             else 'a conta em uso está fora da agenda dela' end);
        return v_trocas + 1;
      end if;
      if not exists (select 1 from public.eventos where tipo = 'aviso' and dados ->> 'regra' = v_regra
                     and dados ->> 'conta' = v_atual::text and em > now() - interval '5 hours') then
        perform public.rvz_evento('aviso',
          case when v_regra = 'teto'
               then 'A conta em uso passou do limite da semana dela e fica nela porque não há outra livre.'
               else 'A conta em uso está fora da agenda dela e fica nela porque não há outra livre.' end,
          jsonb_build_object('conta', v_atual, 'computador', p_pc, 'regra', v_regra));
      end if;
    end if;
    return v_trocas;
  end if;

  -- Volta para a preferida quando ela está livre de novo. Troca pedida à mão fica até a próxima troca da regra.
  if v_pref is not null and v_pref <> v_atual and not (coalesce(v_motivo, '') = any(v_manual)) and v_esperou
     and exists (select 1 from public.rvz_candidatas(p_pc, 'preferencia', p_provedor) k where k.conta_id = v_pref) then
    perform public.rvz_atribuir(p_pc, v_pref, 'conta preferida deste computador');
    v_trocas := v_trocas + 1;
    return v_trocas;
  end if;

  -- Devolve a preferida de outro computador ligado que está sem ela, se houver outra conta boa para pegar.
  if not (coalesce(v_motivo, '') = any(v_manual)) and v_esperou
     and exists (select 1 from public.computadores q
                  where q.conta_preferida = v_atual and q.id <> p_pc and not q.revogado
                    and q.visto_em > now() - interval '2 minutes'
                    and not exists (select 1 from public.atribuicao qa
                                     where qa.computador_id = q.id and qa.motivo = any(v_manual))) then
    select k.conta_id into v_cand from public.rvz_candidatas(p_pc, 'preferencia', p_provedor) k
      join public.contas c on c.id = k.conta_id
     where not c.reserva and not public.rvz_preferida_de_outro(k.conta_id, p_pc) limit 1;
    if v_cand is not null then
      perform public.rvz_atribuir(p_pc, v_cand, 'devolvendo a conta preferida de outro computador');
      v_trocas := v_trocas + 1;
      return v_trocas;
    end if;
  end if;

  -- No rodízio, o computador que está na preferida fica nela.
  if v_modo = 'rodizio' and v_prox is not null and now() >= v_prox and v_esperou
     and v_atual is distinct from v_pref then
    select conta_id into v_cand from public.rvz_candidatas(p_pc, v_rod_ordem, p_provedor) limit 1;
    if v_cand is not null then
      perform public.rvz_atribuir(p_pc, v_cand, 'rodízio do dia');
      v_trocas := v_trocas + 1;
    end if;
    return v_trocas;
  end if;

  if v_ef is not null and v_ef >= v_aviso
     and not exists (select 1 from public.eventos where tipo = 'aviso' and origem = 'nuvem' and dados ->> 'conta' = v_atual::text
                     and not (dados ? 'regra') and em > now() - interval '5 hours') then
    perform public.rvz_evento('aviso', format('Conta em uso chegou a %s%%.', round(v_ef)),
                              jsonb_build_object('conta', v_atual, 'computador', p_pc, 'pct', v_ef));
  end if;
  return v_trocas;
end
$$;
