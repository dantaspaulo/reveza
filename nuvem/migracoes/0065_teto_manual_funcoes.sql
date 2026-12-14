-- Reveza AI · 0065 · as funções da escolha à mão acima do limite da semana (as colunas e o gatilho são da 0064).
-- reaplicável: sim (só funções, create or replace; nada muda em tabela nem na configuração).
--
-- O limite da semana de uma conta (`contas.teto_semana`) organiza a escolha automática: a conta que passou dele não é
-- escolhida e, desde a 0.26.0 (0062), sai de uso quando há outra livre. Quem escolhe a conta no painel (Usar agora, em
-- Contas, ou Trocar, em Computadores) agora passa por cima dele, sem mudar o limite: a escolha marca a atribuição
-- (teto_manual) e a decisão não tira a conta por causa do limite até a semana dela renovar. A agenda, a janela real
-- esgotada, a pausa, o login, o projeto, o administrador e a conta em uso em outro computador continuam valendo. A API
-- não ganha a exceção.
-- Os corpos são os vivos depois da 0062, mais os trechos marcados "0.27.0".

-- Os projetos que seguram a conta fora da principal, para a recusa dizer qual (nomes em ordem, separados por vírgula;
-- o subprojeto com o projeto de cima: "Projeto / Subprojeto"). Os mesmos casos da rvz_principal_pode (0044): a trilha
-- de um projeto em uso, a conta só de projetos ligados e o projeto ligado que usa só as contas dele.
create or replace function public.rvz_projetos_da_conta(p_conta uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select string_agg(x.nome, ', ' order by x.nome) from (
    select distinct case when p.id is null then e.nome else p.nome || ' / ' || e.nome end as nome
      from public.empresas e left join public.empresas p on p.id = e.pai
     where e.id in (select t.empresa_id from public.atribuicao_trilhas t where t.conta_id = p_conta)
        or (public.rvz_so_de_separadas(p_conta)
            and e.id in (select ce.empresa_id from public.conta_empresas ce where ce.conta_id = p_conta))
        or (e.so_contas_dela and public.rvz_unidade_de(e.id) = e.id and public.rvz_unidade_ligada(e.id)
            and public.rvz_marcada(p_conta, e.id))
  ) x
$$;
revoke all on function public.rvz_projetos_da_conta(uuid) from public, anon, authenticated;

-- O passe de um provedor (corpo vivo da 0062), mais a exceção da escolha à mão no ramo da regra da própria conta.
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
    end if;
    return v_trocas;
  end if;

  -- A conta em uso foi pausada, perdeu o login ou ficou só de projetos separados: sai de uso na hora, para a melhor
  -- que houver, mesmo com a troca automática desligada (pausar é dizer "não use esta"). Sem outra, fica onde está.
  select c.pausada, c.precisa_login into v_pausada, v_sem_login from public.contas c where c.id = v_atual;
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
      if v_cedeu then
        v_trocas := v_trocas + 2;
      -- 0.25.0: a espera de 1 h entre alertas é por provedor (a falta do agy não cala a do Claude), e o do agy diz o
      -- provedor (o conselheiro de contas conta só as faltas do Claude). O do Claude segue igual ao de sempre.
      elsif v_cedeu is not null and not exists (select 1 from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'sem_livre'
                     and coalesce(dados ->> 'provedor', 'claude') = p_provedor
                     and em > now() - interval '1 hour') then
        if p_provedor = 'claude' then
          perform public.rvz_evento('alerta', 'Nenhuma conta livre para trocar.',
                                    jsonb_build_object('motivo', 'sem_livre', 'computador', p_pc));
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

-- A troca à mão pelo painel (corpo da 0062), com três mudanças da 0.27.0: o limite da semana da conta não recusa mais
-- (a agenda, sim); a recusa por projeto traz o nome dele no campo `projeto` (o texto da recusa fica igual, para o painel
-- de antes reconhecer); e a escolha que o rvz_atribuir não fez (disputa) volta como recusa, não como sucesso.
create or replace function public.painel_trocar_agora(p_computador uuid, p_conta uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$

declare
  v_prov text := (select provedor from public.contas where id = p_conta);
  v_acima boolean;
begin
  perform public.rvz_exigir_admin();
  if not exists (select 1 from public.computadores where id = p_computador and not revogado) then
    raise exception 'computador desconhecido';
  end if;
  -- 0.25.0: conta do agy só em computador que roda o agy (o passe tiraria dela na volta seguinte)
  if v_prov <> 'claude' and not exists (select 1 from public.computadores where id = p_computador and v_prov = any(provedores)) then
    return jsonb_build_object('ok', false, 'erro', 'este computador não tem o AGY');
  end if;
  if exists (select 1 from public.contas where id = p_conta and (pausada or precisa_login)) then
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
  if exists (select 1 from public.atribuicao where conta_id = p_conta and computador_id <> p_computador) then
    return jsonb_build_object('ok', false, 'erro', 'a conta está em uso em outro computador');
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
  if not exists (select 1 from public.cofre where conta_id = p_conta) then
    return jsonb_build_object('ok', false, 'erro', 'conta sem login guardado');
  end if;
  perform public.rvz_atribuir(p_computador, p_conta, 'pedido pelo painel');
  -- o rvz_atribuir não atribui, calado, a conta que outro pegou ou que entrou numa trilha depois das conferências acima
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
    jsonb_build_object('computador', p_computador, 'acima_do_teto', coalesce(v_acima, false)));
  return jsonb_build_object('ok', true);
end
$$;
