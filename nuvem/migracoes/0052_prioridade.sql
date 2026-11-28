-- Reveza AI · 0052 · prioridade por projeto: com as contas curtas, a sessão de prioridade baixa espera antes.
-- reaplicável: coluna com "if not exists", restrição da configuração recriada e funções (create or replace).
--
-- Cada projeto tem prioridade alta, normal ou baixa. Nula é normal no projeto e, no subprojeto, segue o projeto. Todo
-- projeto nasce sem prioridade: nada muda para quem não escolher. Quem espera decide o agente de cada computador (a
-- conta vale para o computador inteiro: o único jeito de guardar folga para quem importa é a sessão de menos
-- importância esperar antes). A nuvem só guarda a escolha e entrega ao computador os projetos dele com a prioridade
-- já herdada e as regras de pasta de TODOS esses projetos: a precedência das regras (a mais específica vence) precisa
-- das regras dos projetos normais também, senão uma pasta de projeto normal cairia no baixa por uma regra mais larga.
--
-- `prioridade_gatilho` (30 a 95, 75 de fábrica): a sessão baixa espera quando nenhuma conta está abaixo dele. A lista
-- completa das chaves fica só aqui (migração lançada não muda; ver docs/ARQUITETURA.md 7c).
--
-- Fora daqui, de propósito: a escolha de conta da nuvem e as trilhas não olham a prioridade nesta versão.

alter table public.empresas add column if not exists prioridade text
  check (prioridade in ('alta', 'normal', 'baixa'));

alter table public.config drop constraint if exists config_chave_check;
alter table public.config add constraint config_chave_check check (chave in ('auto', 'modo', 'aviso', 'troca',
  'rodizio_minutos', 'rodizio_ordem', 'intervalo_s', 'retomar_terminal', 'espera_entre_trocas_s', 'proximo_rodizio_em',
  'fuso', 'alertas_ate', 'exigir_duas_etapas', 'cofre_impressao', 'atualizar_sozinho', 'atualizacao_vez',
  'nuvem_versao', 'nuvem_atualizacao', 'publicado', 'impressoes', 'painel_publicacao', 'atualizacao_completa',
  'publicacao_vez', 'idioma', 'assistente_atualizar', 'criticas', 'criticas_gatilho', 'aproveitar_vencer',
  'aproveitar_horas', 'prioridade_gatilho'));

-- A prioridade que vale para o projeto ou subprojeto: a dele, senão a do projeto de cima, senão normal.
create or replace function public.rvz_prioridade_de(p_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(e.prioridade, r.prioridade, 'normal')
    from public.empresas e
    join public.empresas r on r.id = coalesce(e.pai, e.id)
   where e.id = p_id
$$;

-- O que o computador recebe: os projetos e subprojetos que rodam nele, com a prioridade que vale, e todas as regras de
-- pasta deles (as presas a outro computador ficam de fora). Sem nenhum diferente de normal, tudo vazio: o agente
-- responde como antes. Não depende do modo do projeto (separar as contas é outra escolha).
create or replace function public.agente_prioridades() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_projetos jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nome', public.rvz_nome_unidade(e.id),
                                               'prioridade', public.rvz_prioridade_de(e.id)) order by e.id), '[]'::jsonb)
    into v_projetos
    from public.empresas e
   where public.rvz_roda_em(e.id, v_pc);
  if not exists (select 1 from jsonb_array_elements(v_projetos) p where p ->> 'prioridade' <> 'normal') then
    return jsonb_build_object('projetos', '[]'::jsonb, 'regras', '[]'::jsonb, 'computador_id', v_pc);
  end if;
  return jsonb_build_object(
    'projetos', v_projetos,
    'regras', coalesce((select jsonb_agg(jsonb_build_object('tipo', r.tipo, 'padrao', r.padrao, 'empresa', r.empresa_id)
                                         order by r.computador_id is null, r.tipo, r.padrao, r.id)
                          from public.pastas_empresa r
                         where (r.computador_id is null or r.computador_id = v_pc)
                           and public.rvz_roda_em(r.empresa_id, v_pc)), '[]'::jsonb),
    'computador_id', v_pc);
end $$;

-- O painel muda a prioridade de um projeto (só administrador com as duas etapas, como o resto do cadastro). Nula só no
-- subprojeto (volta a seguir o projeto). A mesma de antes não registra nada. Função própria, em vez de um campo novo no
-- painel_unidade: o painel antigo segue mandando os campos de sempre, e a gravação é idempotente (repetir dá o mesmo).
create or replace function public.painel_prioridade(p_empresa uuid, p_prioridade text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_e public.empresas%rowtype;
begin
  perform public.rvz_exigir_admin();
  if p_prioridade is not null and p_prioridade not in ('alta', 'normal', 'baixa') then
    raise exception 'prioridade: alta, normal ou baixa';
  end if;
  select * into v_e from public.empresas where id = p_empresa for update;
  if not found then raise exception 'projeto desconhecido'; end if;
  if p_prioridade is null and v_e.pai is null then
    raise exception 'só o subprojeto pode seguir a prioridade do projeto';
  end if;
  if v_e.prioridade is not distinct from p_prioridade then
    return jsonb_build_object('ok', true, 'mudou', false);
  end if;
  update public.empresas set prioridade = p_prioridade where id = p_empresa;
  perform public.rvz_auditar('prioridade', p_empresa::text, jsonb_build_object('de', v_e.prioridade, 'para', p_prioridade));
  perform public.rvz_evento('info',
    case when p_prioridade is null
         then format('O projeto %s passou a seguir a prioridade do projeto de cima.', public.rvz_nome_unidade(p_empresa))
         else format('O projeto %s passou para a prioridade %s.', public.rvz_nome_unidade(p_empresa), p_prioridade) end,
    -- sem "de" e "para": no painel essas chaves são contas. O nome vai junto, como o e-mail da conta que saiu: o
    -- projeto pode ser apagado depois.
    jsonb_build_object('prioridade_mudou', true, 'empresa', p_empresa, 'nome', public.rvz_nome_unidade(p_empresa),
                       'antes', v_e.prioridade, 'depois', p_prioridade));
  return jsonb_build_object('ok', true, 'mudou', true);
end $$;

-- O corpo da 0051, mais o gatilho da prioridade baixa.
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
    delete from public.config where chave = 'atualizacao_vez' and valor ->> 'estado' is distinct from 'em_andamento';
  end if;
  perform public.rvz_auditar('config', p_chave, jsonb_build_object('valor', p_valor));
  return jsonb_build_object('ok', true);
end $$;
