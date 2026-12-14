-- Reveza AI · 0069 · o login próprio na decisão (quem decide pergunta pelo login deste computador).
-- reaplicável: sim (só funções, com create or replace e a mesma assinatura; rodar de novo não muda nada).
--
-- Quem decide qual conta um computador usa perguntava por contas.precisa_login (o login comum). Com o login próprio
-- (0067), o que vale para o computador B na conta X é o login de B: o próprio, quando a linha dele existe em
-- cofre_proprio; senão, o comum (public.rvz_sem_login_para). Sem isso, o próprio caído de B deixava X voltar a ser
-- candidata de B (laço: entra, cai, sai), e o comum caído tirava B de X com o próprio valendo. A trilha de projeto usa
-- o login comum pela posse: a conta com o login próprio do computador não serve a ela ali.
--
-- Cada corpo abaixo é a cópia do mais novo (a migração de origem está no comentário), com a troca mínima marcada.
-- Gerado por um roteiro que confere que cada troca acha exatamente um trecho.

-- rvz_candidatas: o corpo da 0057; 0.28.0: o próprio caído deste computador não traz a conta de volta pelo comum; o
-- comum caído não tira quem usa o próprio.
create or replace function public.rvz_candidatas(p_pc uuid, p_ordem text default 'preferencia',
                                                 p_provedor text default 'claude')
returns table (conta_id uuid, efetivo numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, public.rvz_pct_efetivo(c.id)
    from public.contas c
   where c.provedor = p_provedor
     and not c.pausada and not public.rvz_sem_login_para(c.id, p_pc)
     and not exists (select 1 from public.atribuicao a where a.conta_id = c.id and a.computador_id <> p_pc)
     and not exists (select 1 from public.posse p where p.conta_id = c.id and p.computador_id <> p_pc and p.expira_em > now())
     and not exists (select 1 from public.atribuicao a where a.conta_id = c.id and a.computador_id = p_pc)
     and not exists (select 1 from public.contas_sem_modelo s where s.conta_id = c.id and s.computador_id = p_pc and s.ate > now())
     and exists (select 1 from public.cofre k where k.conta_id = c.id)
     and public.rvz_principal_pode(c.id)
     and public.rvz_agenda_permite(c.agenda)
     and public.rvz_pct_efetivo(c.id) is not null
     and public.rvz_pct_efetivo(c.id) < (public.rvz_cfg('aviso', '90') #>> '{}')::numeric
     and (c.teto_semana is null or coalesce((select j.pct from public.uso_janelas j
                                              where j.conta_id = c.id and j.tipo = 'seven_day'), 0) < c.teto_semana)
   order by c.id is not distinct from (select q.conta_preferida from public.computadores q where q.id = p_pc) desc,
            c.reserva,
            public.rvz_preferida_de_outro(c.id, p_pc),
            public.rvz_vence_logo(c.id) nulls last,
            public.rvz_mesma_org(c.id, p_pc) desc,
            case when p_ordem = 'aleatoria' then random() else 0 end,
            case when p_ordem = 'menor_uso' then public.rvz_pct_efetivo(c.id) else 0 end,
            c.prioridade,
            coalesce(public.rvz_ritmo_semana(c.id), 0) > 0,
            public.rvz_pct_efetivo(c.id),
            c.email
$$;

-- rvz_socorro: o corpo da 0057; 0.28.0: o mesmo filtro da rvz_candidatas.
create or replace function public.rvz_socorro(p_pc uuid, p_teto numeric, p_provedor text default 'claude')
returns table (conta_id uuid, efetivo numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, public.rvz_pct_efetivo(c.id)
    from public.contas c
   where c.provedor = p_provedor
     and not c.pausada and not public.rvz_sem_login_para(c.id, p_pc)
     and not exists (select 1 from public.atribuicao a where a.conta_id = c.id and a.computador_id <> p_pc)
     and not exists (select 1 from public.posse p where p.conta_id = c.id and p.computador_id <> p_pc and p.expira_em > now())
     and not exists (select 1 from public.atribuicao a where a.conta_id = c.id and a.computador_id = p_pc)
     and not exists (select 1 from public.contas_sem_modelo s where s.conta_id = c.id and s.computador_id = p_pc and s.ate > now())
     and exists (select 1 from public.cofre k where k.conta_id = c.id)
     and public.rvz_principal_pode(c.id)
     and public.rvz_agenda_permite(c.agenda)
     and public.rvz_pct_efetivo(c.id) is not null
     and public.rvz_pct_efetivo(c.id) < p_teto
     and (c.teto_semana is null or coalesce((select j.pct from public.uso_janelas j
                                              where j.conta_id = c.id and j.tipo = 'seven_day'), 0) < c.teto_semana)
   order by c.id is not distinct from (select q.conta_preferida from public.computadores q where q.id = p_pc) desc,
            c.reserva,
            public.rvz_preferida_de_outro(c.id, p_pc),
            public.rvz_mesma_org(c.id, p_pc) desc,
            public.rvz_pct_efetivo(c.id),
            c.prioridade,
            c.email
$$;

-- rvz_serve_principal: o corpo da 0047; 0.28.0: o mesmo filtro da rvz_candidatas (mudou lá, muda aqui).
create or replace function public.rvz_serve_principal(p_conta uuid, p_pc uuid) returns boolean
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
       and public.rvz_pct_efetivo(c.id) is not null
       and public.rvz_pct_efetivo(c.id) < (public.rvz_cfg('aviso', '90') #>> '{}')::numeric
       and (c.teto_semana is null or coalesce((select j.pct from public.uso_janelas j
                                                where j.conta_id = c.id and j.tipo = 'seven_day'), 0) < c.teto_semana))
$$;

-- rvz_conta_do_meio: o corpo da 0057; 0.28.0: a conta do meio de quem cede segue o login que ele usaria nela.
create or replace function public.rvz_conta_do_meio(p_doador uuid, p_evitar uuid, p_provedor text default 'claude')
returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id from public.contas c
   where c.id <> p_evitar and c.provedor = p_provedor and not c.pausada and not public.rvz_sem_login_para(c.id, p_doador)
     and not exists (select 1 from public.atribuicao a where a.conta_id = c.id)
     and not exists (select 1 from public.posse p
                      where p.conta_id = c.id and p.computador_id <> p_doador and p.expira_em > now())
     and exists (select 1 from public.cofre k where k.conta_id = c.id)
     and public.rvz_principal_pode(c.id)
     and not public.rvz_de_outro_computador(c.id, p_doador)
     and not exists (select 1 from public.contas_sem_modelo s
                      where s.conta_id = c.id and s.computador_id = p_doador and s.ate > now())
     and public.rvz_agenda_permite(c.agenda)
     and (c.teto_semana is null or coalesce((select j.pct from public.uso_janelas j
                                              where j.conta_id = c.id and j.tipo = 'seven_day'), 0) < c.teto_semana)
     and public.rvz_pct_efetivo(c.id) is not null
   order by public.rvz_preferida_de_outro(c.id, p_doador), public.rvz_pct_efetivo(c.id) desc, c.email
   limit 1
$$;

-- rvz_decidir_passe: o corpo da 0065; 0.28.0: sem login é o login deste computador: o próprio, quando ele usa a
-- conta assim.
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

-- api_trocar: o corpo da 0062; 0.28.0: a API pergunta pelo login deste computador, como a escolha à mão.
create or replace function public.api_trocar(p_user uuid, p_computador uuid, p_conta uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$

declare
  v_prov text := (select provedor from public.contas where id = p_conta);
  v_regra text;
begin
  if not public.rvz_admin_api(p_user) then raise exception 'sem acesso'; end if;
  if not exists (select 1 from public.computadores where id = p_computador and not revogado) then
    return jsonb_build_object('ok', false, 'erro', 'computador desconhecido');
  end if;
  -- 0.25.0: conta do agy só em computador que roda o agy (o passe tiraria dela na volta seguinte)
  if v_prov <> 'claude' and not exists (select 1 from public.computadores where id = p_computador and v_prov = any(provedores)) then
    return jsonb_build_object('ok', false, 'erro', 'este computador não tem o AGY');
  end if;
  if exists (select 1 from public.contas where id = p_conta and pausada)
     or public.rvz_sem_login_para(p_conta, p_computador) then
    return jsonb_build_object('ok', false, 'erro', 'conta pausada ou sem login');
  end if;
  if exists (select 1 from public.uso_janelas j where j.conta_id = p_conta and j.pct >= 100
             and j.tipo in ('five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet')
             and (j.reset_em is null or j.reset_em > now())) then
    return jsonb_build_object('ok', false, 'erro', 'conta esgotada: espere a janela renovar');
  end if;
  -- 0.26.0: a conta fora da regra dela (limite da semana ou agenda) não entra à mão. Com a troca automática ligada, a
  -- decisão a tiraria na volta seguinte; com ela desligada, vale o limite que a pessoa definiu para a conta, como na
  -- conta esgotada. Para usar, sobe o limite ou muda a agenda.
  v_regra := public.rvz_fora_da_regra(p_conta);
  if v_regra = 'teto' then
    return jsonb_build_object('ok', false, 'erro', 'a conta passou do limite da semana dela: suba o limite para usar');
  elsif v_regra = 'agenda' then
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
    return jsonb_build_object('ok', false, 'erro', 'a conta é só de projetos separados ou está na trilha de um projeto');
  end if;
  if not exists (select 1 from public.cofre where conta_id = p_conta) then
    return jsonb_build_object('ok', false, 'erro', 'conta sem login guardado');
  end if;
  perform public.rvz_atribuir(p_computador, p_conta, 'pedido pela API');
  insert into public.auditoria (user_id, acao, alvo, detalhes) values (p_user, 'api_trocar', p_conta::text, jsonb_build_object('computador', p_computador));
  return jsonb_build_object('ok', true);
end
$$;

-- rvz_candidatas_trilha: o corpo da 0060; 0.28.0: a trilha usa o login comum pela posse: a conta com o login próprio
-- deste computador não serve a ela aqui.
create or replace function public.rvz_candidatas_trilha(p_pc uuid, p_emp uuid, p_teto numeric, p_transbordo boolean)
returns table (conta_id uuid, efetivo numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, public.rvz_pct_efetivo(c.id)
    from public.contas c
   where c.provedor = 'claude'
     and not c.pausada and not c.precisa_login
     and not exists (select 1 from public.cofre_proprio cp
                      where cp.conta_id = c.id and cp.computador_id = p_pc)
     and not exists (select 1 from public.atribuicao a where a.conta_id = c.id)
     and not exists (select 1 from public.atribuicao_trilhas t where t.conta_id = c.id)
     and not exists (select 1 from public.posse p where p.conta_id = c.id and p.computador_id <> p_pc and p.expira_em > now())
     and not exists (select 1 from public.contas_sem_modelo s where s.conta_id = c.id and s.computador_id = p_pc and s.ate > now())
     and exists (select 1 from public.cofre k where k.conta_id = c.id)
     and public.rvz_serve_trilha(c.id, p_emp, p_transbordo)
     and not exists (select 1 from unnest(public.rvz_dividem_trilha(p_pc, p_emp)) as m(id)
                      where not (c.id = any (public.rvz_contas_efetivas(m.id))))
     and public.rvz_agenda_permite(c.agenda)
     and public.rvz_pct_efetivo(c.id) is not null
     and (p_teto is null or public.rvz_pct_efetivo(c.id) < p_teto)
     and (c.teto_semana is null or coalesce((select j.pct from public.uso_janelas j
                                              where j.conta_id = c.id and j.tipo = 'seven_day'), 0) < c.teto_semana)
   order by c.reserva,
            (select count(*) from public.empresas u
              where u.id <> p_emp and u.so_contas_dela and public.rvz_unidade_de(u.id) = u.id
                and public.rvz_unidade_ligada(u.id) and c.id = any (public.rvz_contas_efetivas(u.id))
                and public.rvz_contas_efetivas(u.id) <> public.rvz_contas_efetivas(p_emp)),
            case when p_teto <= (public.rvz_cfg('aviso', '90') #>> '{}')::numeric then public.rvz_vence_logo(c.id) end nulls last,
            public.rvz_pct_efetivo(c.id), c.prioridade, c.email
$$;

-- rvz_candidatas_sombra: o corpo da 0060; 0.28.0: o mesmo filtro da rvz_candidatas_trilha.
create or replace function public.rvz_candidatas_sombra(p_pc uuid, p_emp uuid, p_teto numeric, p_transbordo boolean)
returns table (conta_id uuid, efetivo numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, public.rvz_pct_efetivo(c.id)
    from public.contas c
   where c.provedor = 'claude'
     and not c.pausada and not c.precisa_login
     and not exists (select 1 from public.cofre_proprio cp
                      where cp.conta_id = c.id and cp.computador_id = p_pc)
     and not exists (select 1 from public.atribuicao_trilhas t where t.conta_id = c.id)
     and not exists (select 1 from public.trilhas_sombra s where s.conta_id = c.id
                      and (s.computador_id, s.empresa_id) <> (p_pc, p_emp))
     and not exists (select 1 from public.contas_sem_modelo s where s.conta_id = c.id and s.computador_id = p_pc and s.ate > now())
     and exists (select 1 from public.cofre k where k.conta_id = c.id)
     and public.rvz_serve_trilha(c.id, p_emp, p_transbordo)
     and public.rvz_agenda_permite(c.agenda)
     and public.rvz_pct_efetivo(c.id) is not null
     and (p_teto is null or public.rvz_pct_efetivo(c.id) < p_teto)
     and (c.teto_semana is null or coalesce((select j.pct from public.uso_janelas j
                                              where j.conta_id = c.id and j.tipo = 'seven_day'), 0) < c.teto_semana)
   order by c.reserva,
            case when p_teto <= (public.rvz_cfg('aviso', '90') #>> '{}')::numeric then public.rvz_vence_logo(c.id) end nulls last,
            public.rvz_pct_efetivo(c.id), c.prioridade, c.email
$$;

-- rvz_decidir_trilha: o corpo da 0062; 0.28.0: a conta da trilha com o login próprio deste computador conta como sem
-- login (a trilha sai).
create or replace function public.rvz_decidir_trilha(p_pc uuid, p_emp uuid, p_limite boolean default false) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$

declare
  v_auto boolean := (public.rvz_cfg('auto', 'false') #>> '{}')::boolean;
  v_modo text := public.rvz_cfg('modo', '"limiar"') #>> '{}';
  v_troca numeric := (public.rvz_cfg('troca', '95') #>> '{}')::numeric;
  v_espera int := (public.rvz_cfg('espera_entre_trocas_s', '90') #>> '{}')::int;
  v_gatilho numeric := case when v_modo = 'limite' then 100 else v_troca end;
  v_separar boolean := public.rvz_unidade_ligada(p_emp);
  v_atual uuid;
  v_quando timestamptz;
  v_ef numeric;
  v_cheia boolean;
  v_esperou boolean;
  v_pausada boolean;
  v_sem_login boolean;
  v_sem_modelo boolean;
  v_da_empresa boolean;
  v_serve boolean;
  v_cand uuid;
  v_regra text;
begin
  select conta_id, decidido_em into v_atual, v_quando
    from public.atribuicao_trilhas where computador_id = p_pc and empresa_id = p_emp for update;
  if not coalesce(v_separar, false) then return v_atual; end if;

  if v_atual is null then
    if not public.rvz_roda_em(p_emp, p_pc) then return null; end if;
    v_cand := public.rvz_escolher_trilha(p_pc, p_emp, null, 100, true);
    if v_cand is not null then
      perform public.rvz_atribuir_trilha(p_pc, p_emp, v_cand, 'trilha nova');
      perform public.rvz_lembrar_divisao(p_pc);
    elsif not exists (select 1 from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'trilha_sem_conta'
                       and dados ->> 'empresa' = p_emp::text and em > now() - interval '1 hour') then
      perform public.rvz_evento('alerta',
        format(case when public.rvz_estrita(p_emp)
                    then '%s não tem conta livre: as sessões não abrem até a conta dela soltar.'
                    else '%s não tem conta livre: as sessões vão pela conta do computador.' end,
               public.rvz_nome_unidade(p_emp)),
        jsonb_build_object('motivo', 'trilha_sem_conta', 'empresa', p_emp, 'computador', p_pc));
    end if;
    return v_cand;
  end if;

  select c.pausada, c.precisa_login or public.rvz_usa_login_proprio(c.id, p_pc) into v_pausada, v_sem_login
    from public.contas c where c.id = v_atual;
  v_sem_modelo := exists (select 1 from public.contas_sem_modelo s where s.conta_id = v_atual and s.computador_id = p_pc
                           and s.ate > now());
  v_da_empresa := public.rvz_serve_trilha(v_atual, p_emp, false);
  v_serve := v_da_empresa or public.rvz_serve_trilha(v_atual, p_emp, true);
  if coalesce(v_pausada, false) or coalesce(v_sem_login, false) or not v_serve then
    -- a trilha pode estar dividida: enquanto a conta que saiu da lista desta unidade ainda é de outra que foi mandada
    -- para esta trilha, pode haver sessão dela neste login, e trocar a levaria para uma conta que não é dela. Fica até a
    -- trilha soltar. Outra unidade que só tem a mesma conta na lista, sem nunca ter dividido a trilha, não segura nada.
    if not v_serve and exists (select 1 from unnest(public.rvz_dividem_trilha(p_pc, p_emp)) as m(id)
                                where v_atual = any (public.rvz_contas_efetivas(m.id))) then
      return v_atual;
    end if;
    v_cand := public.rvz_escolher_trilha(p_pc, p_emp, null, 100);
    if v_cand is not null then
      perform public.rvz_atribuir_trilha(p_pc, p_emp, v_cand,
        case when v_pausada then 'a conta em uso foi pausada' when v_sem_login then 'a conta em uso precisa entrar de novo'
             else 'a conta em uso não é mais deste projeto' end);
      return v_cand;
    end if;
    -- sem outra para pôr no lugar, a sessão aberta segue nela até fechar (soltar agora a deixaria no login errado); o
    -- agente não deixa sessão nova entrar na conta que saiu da lista
    return v_atual;
  end if;

  v_ef := public.rvz_pct_efetivo(v_atual);
  v_esperou := v_quando is null or v_quando < now() - make_interval(secs => v_espera);
  v_cheia := v_ef is not null and v_ef >= 100;
  if p_limite or v_sem_modelo or (v_auto and v_ef is not null and v_ef >= v_gatilho) then
    v_cand := public.rvz_escolher_trilha(p_pc, p_emp, case when p_limite or v_sem_modelo then null else v_ef end,
                                         case when v_cheia or p_limite or v_sem_modelo then 100 else v_gatilho end);
    if v_cand is not null and (p_limite or v_cheia or v_sem_modelo or v_esperou) then
      perform public.rvz_atribuir_trilha(p_pc, p_emp, v_cand,
        case when p_limite then 'a sessão bateu o limite' when v_sem_modelo then 'a conta em uso não roda o modelo'
             when v_cheia or v_modo = 'limite' then 'chegou a 100%' else format('chegou a %s%%', v_troca) end);
      return v_cand;
    end if;
    return v_atual;
  end if;

  -- 0.26.0: a regra da própria conta também na trilha (como no passe da decidir); sem outra, fica calada, como no gatilho.
  v_regra := public.rvz_fora_da_regra(v_atual);
  if v_auto and v_regra is not null and v_esperou then
    v_cand := public.rvz_escolher_trilha(p_pc, p_emp, null, v_gatilho);
    if v_cand is not null then
      perform public.rvz_atribuir_trilha(p_pc, p_emp, v_cand,
        case when v_regra = 'teto' then 'a conta em uso passou do limite da semana dela'
             else 'a conta em uso está fora da agenda dela' end);
      return v_cand;
    end if;
    return v_atual;
  end if;

  if v_auto and not v_da_empresa and v_esperou then
    select k.conta_id into v_cand
      from public.rvz_candidatas_trilha(p_pc, p_emp, (public.rvz_cfg('aviso', '90') #>> '{}')::numeric, false) k limit 1;
    if v_cand is not null then
      perform public.rvz_atribuir_trilha(p_pc, p_emp, v_cand, 'voltou para uma conta do projeto');
      return v_cand;
    end if;
  end if;
  return v_atual;
end
$$;

-- rvz_atribuir_trilha: o corpo da 0041; 0.28.0: nunca põe na trilha a conta com o login próprio deste computador.
create or replace function public.rvz_atribuir_trilha(p_pc uuid, p_emp uuid, p_conta uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_de uuid;
  v_nome text := public.rvz_nome_unidade(p_emp);
begin
  perform pg_advisory_xact_lock(778801);
  if p_conta is not null and (exists (select 1 from public.atribuicao where conta_id = p_conta)
                              or public.rvz_usa_login_proprio(p_conta, p_pc)
                              or exists (select 1 from public.atribuicao_trilhas where conta_id = p_conta
                                          and (computador_id, empresa_id) <> (p_pc, p_emp))) then
    return;
  end if;
  select conta_id into v_de from public.atribuicao_trilhas where computador_id = p_pc and empresa_id = p_emp;
  if p_conta is null then
    delete from public.atribuicao_trilhas where computador_id = p_pc and empresa_id = p_emp;
  else
    insert into public.atribuicao_trilhas (computador_id, empresa_id, conta_id, motivo, versao, decidido_em, pedida_em)
    values (p_pc, p_emp, p_conta, left(p_motivo, 200), 1, now(), now())
    on conflict (computador_id, empresa_id) do update set conta_id = excluded.conta_id, motivo = excluded.motivo,
                                                          versao = atribuicao_trilhas.versao + 1, decidido_em = now();
  end if;
  if v_de is distinct from p_conta then
    perform public.rvz_evento('troca',
      format('Troca na trilha %s: %s → %s (%s).', coalesce(v_nome, '?'),
             coalesce((select email from public.contas where id = v_de), 'nenhuma'),
             coalesce((select email from public.contas where id = p_conta), 'nenhuma'), p_motivo),
      jsonb_build_object('computador', p_pc, 'empresa', p_emp, 'de', v_de, 'para', p_conta, 'motivo', p_motivo));
  end if;
end $$;
