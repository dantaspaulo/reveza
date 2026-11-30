-- Reveza AI · 0055 · atualização por etapas: a versão nova roda bem num computador antes de chegar aos outros.
-- reaplicável: a restrição da configuração é recriada com a lista completa e as funções são create or replace; nada muda
-- em tabela.
--
-- (docs/ARQUITETURA.md, seção 9, item 11.) Vale só para a atualização sozinha (a vez da 0018, 0020 e 0021); o Atualizar
-- do painel segue indo direto. O primeiro computador que volta na versão nova (pela vez, ou visto nela sem a vez) é o
-- primeiro da etapa: a chave `atualizacao_etapa` guarda a versão, o computador, desde quando e quanto tempo ele já rodou
-- nela dando notícia. Os outros só pegam a vez quando o primeiro somou `atualizacao_observar_min` minutos (60 de
-- fábrica; 0 desliga) dando notícia na versão nova, sem troca de conta que não firmou desde que chegou. O tempo com o
-- computador parado não conta: medido em 30/11/2026 numa instalação real, um notebook teve 44 avisos de computador
-- parado em 18 de 28 dias (a tampa fechada). Enquanto isso, a vez responde `observando` (o agente de antes só registra o
-- motivo e pede de novo em 5 min). Problema no primeiro (troca que não firmou, ou de volta numa versão anterior): a vez
-- para para todos, como quando um volta para a anterior, e sai o alerta `atualizacao_falhou` (parte `etapa`). O Retomar
-- do painel recomeça a observação do zero. O primeiro revogado não segura ninguém: o próximo que voltar vira o primeiro.
-- O primeiro parado há mais de 6 h (desligado, a tampa fechada por dias) também não: quem pedir a vez ganha e vira o
-- primeiro quando voltar na versão nova, com um aviso no painel (revisão da 0.24.0; antes ele segurava os outros sem
-- prazo e sem aviso, o mesmo tipo de parada calada que a 0.22.2 corrigiu).

alter table public.config drop constraint if exists config_chave_check;
alter table public.config add constraint config_chave_check check (chave in ('auto', 'modo', 'aviso', 'troca',
  'rodizio_minutos', 'rodizio_ordem', 'intervalo_s', 'retomar_terminal', 'espera_entre_trocas_s', 'proximo_rodizio_em',
  'fuso', 'alertas_ate', 'exigir_duas_etapas', 'cofre_impressao', 'atualizar_sozinho', 'atualizacao_vez',
  'nuvem_versao', 'nuvem_atualizacao', 'publicado', 'impressoes', 'painel_publicacao', 'atualizacao_completa',
  'publicacao_vez', 'idioma', 'assistente_atualizar', 'criticas', 'criticas_gatilho', 'aproveitar_vencer',
  'aproveitar_horas', 'prioridade_gatilho', 'atualizacao_etapa',
  'atualizacao_observar_min'));

-- Os minutos de uso do primeiro antes dos outros: 60 de fábrica; 0 desliga a etapa (o jeito de antes).
create or replace function public.rvz_observar_min() returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select case when jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric between 0 and 1440
              then trunc((v #>> '{}')::numeric)::int else 60 end
    from (select public.rvz_cfg('atualizacao_observar_min', '60') as v) c
$$;

-- Começa a etapa de uma versão com este computador como o primeiro (do zero) e conta no painel.
create or replace function public.rvz_etapa_comecar(p_pc uuid, p_para text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome text;
  v_min int := public.rvz_observar_min();
begin
  select nome into v_nome from public.computadores where id = p_pc;
  insert into public.config (chave, valor, mudado_em)
  values ('atualizacao_etapa', jsonb_build_object('para', p_para, 'computador', p_pc, 'desde', now(), 'contado_em', now(),
          'presente_s', 0, 'estado', 'observando'), now())
  on conflict (chave) do update set valor = excluded.valor, mudado_em = now();
  perform public.rvz_evento('info',
    format('A %s chegou primeiro em %s: os outros computadores se atualizam sozinhos depois de %s min de uso dele na versão nova, se tudo correr bem.',
           p_para, coalesce(v_nome, 'um computador'), v_min),
    jsonb_build_object('etapa', 'observando', 'computador', p_pc, 'para', p_para, 'minutos', v_min));
end $$;

-- Quem estava com a vez voltou na versão nova: ele é o primeiro, se nenhuma etapa já cobre essa versão (a aprovada
-- deixa os seguintes irem um por vez, sem etapa nova). Chamada com a trava da vez (778802).
create or replace function public.rvz_etapa_registrar() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_vez jsonb := public.rvz_cfg('atualizacao_vez', 'null');
  v_e jsonb := public.rvz_cfg('atualizacao_etapa', 'null');
  v_pc uuid;
begin
  if v_vez is null or coalesce(v_vez ->> 'estado', '') not in ('em_andamento', 'concluida') then return; end if;
  if public.rvz_versao_num(v_vez ->> 'para') is null then return; end if;
  v_pc := (v_vez ->> 'computador')::uuid;
  if not exists (select 1 from public.computadores where id = v_pc and not revogado and versao = v_vez ->> 'para') then
    return;
  end if;
  if v_e is not null and public.rvz_versao_num(v_e ->> 'para') >= public.rvz_versao_num(v_vez ->> 'para') then return; end if;
  perform public.rvz_etapa_comecar(v_pc, v_vez ->> 'para');
end $$;

-- O primeiro teve problema: a vez para para todos e sai o alerta. A vez de outro computador no meio da atualização
-- (dada antes de a etapa existir) não se corta: `parou_vez` fica falso e o portão para a vez quando a dele acabar, com o
-- `detalhe` guardado aqui. Com `parou_vez` verdadeiro, o Retomar do painel recomeça a observação.
create or replace function public.rvz_etapa_falhar(p_razao text, p_detalhe text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_e jsonb := public.rvz_cfg('atualizacao_etapa', 'null');
  v_vez jsonb := public.rvz_cfg('atualizacao_vez', 'null');
  v_pc uuid;
  v_nome text;
  v_parou boolean := false;
begin
  if v_e is null then return; end if;
  v_pc := (v_e ->> 'computador')::uuid;
  select nome into v_nome from public.computadores where id = v_pc;
  if v_vez is null or v_vez ->> 'estado' is distinct from 'em_andamento' or (v_vez ->> 'computador')::uuid = v_pc then
    insert into public.config (chave, valor, mudado_em)
    values ('atualizacao_vez', jsonb_build_object('computador', v_pc, 'de', coalesce(v_vez ->> 'de', ''), 'para', v_e ->> 'para',
            'desde', v_e -> 'desde', 'estado', 'falhou', 'motivo', p_detalhe), now())
    on conflict (chave) do update set valor = excluded.valor, mudado_em = now();
    v_parou := true;
  end if;
  update public.config
     set valor = v_e || jsonb_build_object('estado', 'falhou', 'razao', p_razao, 'detalhe', p_detalhe, 'fim', now(),
                                           'parou_vez', v_parou),
         mudado_em = now()
   where chave = 'atualizacao_etapa';
  perform public.rvz_evento('alerta',
    format('A %s rodou primeiro em %s e teve problema: %s. Os outros computadores não vão se atualizar sozinhos até alguém conferir e escolher Retomar (Computadores, Atualizar).',
           v_e ->> 'para', coalesce(v_nome, 'um computador'), p_detalhe),
    jsonb_build_object('motivo', 'atualizacao_falhou', 'parte', 'etapa', 'computador', v_pc, 'para', v_e ->> 'para',
                       'razao', p_razao, 'erro', p_detalhe));
end $$;

-- O passo da vigia (de 2 em 2 minutos): começa a etapa de quem voltou, soma o tempo do primeiro dando notícia (no
-- máximo 3 min por conta, o mesmo prazo do computador parado), aprova quando chega aos minutos escolhidos e para tudo
-- quando o primeiro tem problema.
create or replace function public.rvz_vigiar_etapa() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_min int := public.rvz_observar_min();
  v_e jsonb;
  v_pc record;
  v_falha timestamptz;
  v_fuso text;
  v_pres numeric;
begin
  if v_min = 0 then return 0; end if;
  perform pg_advisory_xact_lock(778802);
  perform public.rvz_etapa_registrar();
  v_e := public.rvz_cfg('atualizacao_etapa', 'null');
  if v_e is null or v_e ->> 'estado' is distinct from 'observando' then return 0; end if;
  select id, nome, versao, visto_em, revogado into v_pc from public.computadores where id = (v_e ->> 'computador')::uuid;
  if not found or v_pc.revogado then
    delete from public.config where chave = 'atualizacao_etapa';
    return 0;
  end if;
  if public.rvz_versao_num(v_pc.versao) is null
     or public.rvz_versao_num(v_pc.versao) < public.rvz_versao_num(v_e ->> 'para') then
    perform public.rvz_etapa_falhar('voltou', format('ele voltou para a %s', coalesce(nullif(v_pc.versao, ''), 'versão anterior')));
    return 1;
  end if;
  if public.rvz_versao_num(v_pc.versao) > public.rvz_versao_num(v_e ->> 'para') then
    perform public.rvz_etapa_comecar(v_pc.id, v_pc.versao);
    return 0;
  end if;
  -- o erro que o computador manda (não o alerta, que se junta de hora em hora)
  select min(em) into v_falha from public.eventos
   where tipo = 'erro' and origem = 'computador' and dados ->> 'motivo' = 'troca_falhou'
     and dados ->> 'computador' = v_pc.id::text and em >= (v_e ->> 'desde')::timestamptz;
  if v_falha is not null then
    v_fuso := coalesce(public.rvz_cfg('fuso', '"America/Sao_Paulo"') #>> '{}', 'UTC');
    perform public.rvz_etapa_falhar('troca_falhou',
      format('uma troca de conta não firmou nele em %s', to_char(v_falha at time zone v_fuso, 'DD/MM HH24:MI')));
    return 1;
  end if;
  v_pres := coalesce((v_e ->> 'presente_s')::numeric, 0);
  if v_pc.visto_em > now() - interval '3 minutes' then
    v_pres := v_pres + least(greatest(extract(epoch from now() - coalesce((v_e ->> 'contado_em')::timestamptz, now())), 0), 180);
  end if;
  if v_pres >= v_min * 60 then
    update public.config
       set valor = v_e || jsonb_build_object('estado', 'aprovada', 'presente_s', round(v_pres), 'contado_em', now(), 'fim', now()),
           mudado_em = now()
     where chave = 'atualizacao_etapa';
    perform public.rvz_evento('info',
      format('A %s rodou %s min em %s sem problema: os outros computadores seguem, um por vez.', v_e ->> 'para', v_min, v_pc.nome),
      jsonb_build_object('etapa', 'aprovada', 'computador', v_pc.id, 'para', v_e ->> 'para', 'minutos', v_min));
    return 1;
  end if;
  -- o primeiro que quase não fica ligado (acorda de vez em quando, aberto poucos minutos por dia) dá notícia em menos de
  -- 6 h e não cede: passadas 48 h mais o tempo de observação sem aprovar, um aviso, uma vez só, que diz como não esperar.
  -- Não muda nada sozinho: ceder ao próximo voltaria para ele, que segue na versão nova (revisão 2 da 0.24.0).
  if (v_e ->> 'avisou_demora')::boolean is not true
     and (v_e ->> 'desde')::timestamptz < now() - interval '48 hours' - make_interval(mins => v_min) then
    v_e := v_e || jsonb_build_object('avisou_demora', true);
    perform public.rvz_evento('info',
      format('A %s espera %s há mais de %s h: ele ficou ligado só %s dos %s min de uso que os outros esperam. Para os outros seguirem sem esperar, escolha "Não esperar" em Computadores, Atualizar, Antes dos outros.',
             v_e ->> 'para', coalesce(v_pc.nome, 'um computador'), 48 + v_min / 60, floor(v_pres / 60)::int, v_min),
      jsonb_build_object('etapa', 'demorada', 'computador', v_pc.id, 'para', v_e ->> 'para', 'minutos', v_min,
                         'presente', floor(v_pres / 60)::int));
  end if;
  update public.config set valor = v_e || jsonb_build_object('presente_s', round(v_pres), 'contado_em', now()), mudado_em = now()
   where chave = 'atualizacao_etapa';
  return 0;
end $$;

-- A vez de atualizar sozinho (a da 0021) com o portão da etapa antes de dar a vez.
create or replace function public.agente_vez_de_atualizar(p_de text, p_para text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_vez jsonb;
  v_dono uuid;
  v_versao text;
  v_nome text;
  v_pend jsonb;
  v_pub jsonb;
  v_e jsonb;
  v_pio record;
  v_pri record;
begin
  if coalesce(p_de, '') !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' or coalesce(p_para, '') !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then
    raise exception 'versão inválida';
  end if;
  if public.rvz_modo_atualizar(public.rvz_cfg('atualizar_sozinho', 'false')) = 'desligada' then
    return jsonb_build_object('pode', false, 'motivo', 'desligado');
  end if;
  if public.rvz_completa_ligada() then
    v_pend := public.rvz_publicacao_pendente();
    if v_pend ->> 'versao' = p_para then
      v_pub := public.rvz_cfg('publicacao_vez', 'null');
      if v_pub is not null and v_pub ->> 'para' = p_para and v_pub ->> 'estado' = 'falhou' then
        return jsonb_build_object('pode', false, 'motivo', 'publicacao_falhou');
      end if;
      if (v_pend ->> 'funcoes')::boolean or (v_pend ->> 'painel')::boolean then
        return jsonb_build_object('pode', false, 'motivo', 'publicacao');
      end if;
    end if;
  end if;
  perform pg_advisory_xact_lock(778802);
  select valor into v_vez from public.config where chave = 'atualizacao_vez';
  if v_vez is not null and v_vez ->> 'estado' = 'falhou' then
    return jsonb_build_object('pode', false, 'motivo', 'falhou');
  end if;
  if v_vez is not null and v_vez ->> 'estado' = 'em_andamento' then
    v_dono := (v_vez ->> 'computador')::uuid;
    select versao, nome into v_versao, v_nome from public.computadores where id = v_dono and not revogado;
    if v_dono = v_pc then
      return jsonb_build_object('pode', false, 'motivo', 'em_andamento');
    elsif v_versao is not distinct from (v_vez ->> 'para') then
      null; -- o anterior voltou na versão nova: a vez está livre
    elsif v_versao is not null and (v_vez ->> 'desde')::timestamptz > now() - interval '45 minutes' then
      return jsonb_build_object('pode', false, 'motivo', 'outro');
    else
      update public.config set valor = v_vez || jsonb_build_object('estado', 'falhou', 'motivo', 'não voltou na versão nova em 45 minutos'),
                               mudado_em = now()
       where chave = 'atualizacao_vez';
      perform public.rvz_evento('alerta',
        format('A atualização sozinha de %s para a %s não terminou: os outros computadores não vão se atualizar sozinhos até alguém conferir e escolher de novo como atualizar.',
               coalesce(v_nome, 'um computador'), v_vez ->> 'para'),
        jsonb_build_object('motivo', 'atualizacao_falhou', 'computador', v_dono, 'para', v_vez ->> 'para'));
      return jsonb_build_object('pode', false, 'motivo', 'falhou');
    end if;
  end if;
  -- a etapa (0055): a versão nova roda bem no primeiro antes de chegar aos outros
  if public.rvz_observar_min() > 0 then
    perform public.rvz_etapa_registrar();
    v_e := public.rvz_cfg('atualizacao_etapa', 'null');
    -- um computador já na versão pedida (ou mais nova) sem etapa que a cubra: ele é o primeiro (o Atualizar do painel)
    if v_e is null or public.rvz_versao_num(v_e ->> 'para') is null
       or public.rvz_versao_num(v_e ->> 'para') < public.rvz_versao_num(p_para) then
      select id, versao into v_pio from public.computadores
       where not revogado and sistema <> 'pendente' and id <> v_pc
         and public.rvz_versao_num(versao) >= public.rvz_versao_num(p_para)
         and visto_em > now() - interval '6 hours' -- parado não começa etapa (não daria notícia para contar o tempo)
       order by public.rvz_versao_num(versao) desc, visto_em desc
       limit 1;
      if found then
        perform public.rvz_etapa_comecar(v_pio.id, v_pio.versao);
        v_e := public.rvz_cfg('atualizacao_etapa', 'null');
      end if;
    end if;
    if v_e is not null and public.rvz_versao_num(p_para) <= public.rvz_versao_num(v_e ->> 'para') then
      if v_e ->> 'estado' = 'observando' then
        select id, nome, visto_em into v_pri from public.computadores
         where id = (v_e ->> 'computador')::uuid and not revogado;
        if found and v_pri.visto_em > now() - interval '6 hours' then
          return jsonb_build_object('pode', false, 'motivo', 'observando');
        end if;
        if found then
          -- parado há mais de 6 h: quem pede agora ganha a vez e vira o primeiro quando voltar na versão nova
          perform public.rvz_evento('info',
            format('A %s esperava %s, que não dá notícia desde %s: o próximo computador que pedir a vez vira o primeiro.',
                   v_e ->> 'para', coalesce(v_pri.nome, 'um computador'),
                   coalesce(to_char(v_pri.visto_em at time zone coalesce(public.rvz_cfg('fuso', '"America/Sao_Paulo"') #>> '{}', 'UTC'),
                                    'DD/MM HH24:MI'), '?')),
            jsonb_build_object('etapa', 'cedida', 'computador', v_pri.id, 'para', v_e ->> 'para'));
        end if;
        delete from public.config where chave = 'atualizacao_etapa'; -- revogado ou parado não segura ninguém
      elsif v_e ->> 'estado' = 'falhou' then
        if (v_e ->> 'parou_vez')::boolean is not true then
          -- a falha chegou com outro no meio da vez, que ela não cortou; a dele acabou (senão a resposta lá em cima
          -- seria "outro"): agora a vez para, e o painel mostra o Retomar. Sem novo alerta (já saiu na falha).
          insert into public.config (chave, valor, mudado_em)
          values ('atualizacao_vez', jsonb_build_object('computador', (v_e ->> 'computador')::uuid, 'de', p_de,
                  'para', v_e ->> 'para', 'desde', v_e -> 'desde', 'estado', 'falhou',
                  'motivo', coalesce(v_e ->> 'detalhe', 'a versão nova teve problema no primeiro computador')), now())
          on conflict (chave) do update set valor = excluded.valor, mudado_em = now();
          update public.config set valor = v_e || jsonb_build_object('parou_vez', true), mudado_em = now()
           where chave = 'atualizacao_etapa';
          return jsonb_build_object('pode', false, 'motivo', 'falhou');
        end if;
        -- a vez parada já respondeu "falhou" lá em cima; chegar aqui é o Retomar do painel (a vez parada saiu)
        -- parado há mais de 6 h não recomeça (cederia a vez 5 min depois, com dois avisos contraditórios)
        if exists (select 1 from public.computadores where id = (v_e ->> 'computador')::uuid and not revogado
                     and visto_em > now() - interval '6 hours'
                     and public.rvz_versao_num(versao) >= public.rvz_versao_num(v_e ->> 'para')) then
          perform public.rvz_etapa_comecar((v_e ->> 'computador')::uuid, v_e ->> 'para');
          return jsonb_build_object('pode', false, 'motivo', 'observando');
        end if;
        delete from public.config where chave = 'atualizacao_etapa'; -- o primeiro saiu da versão: o próximo vira o primeiro
      end if;
    end if;
  end if;
  insert into public.config (chave, valor, mudado_em)
  values ('atualizacao_vez', jsonb_build_object('computador', v_pc, 'de', p_de, 'para', p_para, 'desde', now(), 'estado', 'em_andamento'), now())
  on conflict (chave) do update set valor = excluded.valor, mudado_em = now();
  return jsonb_build_object('pode', true);
end $$;

-- A gravação da configuração (a da 0052) com a opção nova `atualizacao_observar_min`.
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
  perform public.rvz_auditar('config', p_chave, jsonb_build_object('valor', p_valor));
  return jsonb_build_object('ok', true);
end $$;

-- O corpo da 0054, mais o passo da etapa (à parte, como os outros).
create or replace function public.vigiar() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare pc record; ct record; n int := 0;
begin
  begin
    for pc in select id, nome, visto_em from public.computadores
               where not revogado and visto_em < now() - interval '3 minutes' and visto_em > now() - interval '7 days' loop
      if not exists (select 1 from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'computador_parado'
                     and dados ->> 'computador' = pc.id::text and em > now() - interval '6 hours') then
        perform public.rvz_evento('alerta', format('O computador %s não dá notícia desde %s.', pc.nome,
                                  to_char(pc.visto_em at time zone coalesce(public.rvz_cfg('fuso', '"America/Sao_Paulo"') #>> '{}', 'UTC'), 'DD/MM HH24:MI')),
                                  jsonb_build_object('motivo', 'computador_parado', 'computador', pc.id));
        n := n + 1;
      end if;
    end loop;
  exception when others then
    perform public.rvz_erro_da_vigia('computador parado', sqlerrm);
  end;
  begin
    for ct in select id, email from public.contas where precisa_login and sai_em is null loop
      if not exists (select 1 from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'precisa_login'
                     and dados ->> 'conta' = ct.id::text and em > now() - interval '24 hours') then
        perform public.rvz_evento('alerta', format('%s precisa entrar de novo.', ct.email),
                                  jsonb_build_object('motivo', 'precisa_login', 'conta', ct.id));
        n := n + 1;
      end if;
    end loop;
  exception when others then
    perform public.rvz_erro_da_vigia('conta sem login', sqlerrm);
  end;
  begin
    n := n + public.rvz_purgar_contas_saindo();
  exception when others then
    perform public.rvz_erro_da_vigia('remover contas', sqlerrm);
  end;
  begin
    n := n + public.rvz_vigiar_folga();
  exception when others then
    perform public.rvz_erro_da_vigia('folga', sqlerrm);
  end;
  begin
    n := n + public.rvz_vigiar_uso_estranho();
  exception when others then
    perform public.rvz_erro_da_vigia('uso estranho', sqlerrm);
  end;
  begin
    n := n + public.rvz_vigiar_etapa();
  exception when others then
    perform public.rvz_erro_da_vigia('etapa da atualização', sqlerrm);
  end;
  return n;
end $$;
