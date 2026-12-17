-- Reveza AI · 0070 · o aviso de falta de conta diz quando a folga existe e está reservada a um projeto.
-- reaplicável: sim (só funções, com create or replace; nada muda em tabela, na configuração nem na escolha da conta).
--
-- A conta de um projeto separado não vai para a conta principal de um computador (rvz_principal_pode). Quando as contas
-- gerais acabam, a decisão fica certa e parada, e o aviso dizia só "Nenhuma conta livre para trocar": com contas com
-- folga dentro do projeto, e o projeto sem sessão, parecia falha da troca automática, e as sessões ficavam paradas até
-- alguém descobrir. Agora o aviso conta as reservadas com folga (5 pontos ou mais, a régua do socorro, 0066), diz de
-- qual projeto são e o que fazer. Sem nenhuma, o texto e os dados são os de antes, byte a byte.
--
-- Quando as conversas do próprio projeto é que estão na conta do computador (o programa abriu sem o lançador, e elas não
-- entram na trilha), tirar a conta do projeto não é o conserto: o aviso diz para fechar e abrir de novo esse programa.
--
-- A decisão não muda: nenhuma conta de projeto vai para a principal sozinha. O corpo da rvz_decidir_passe é o da 0069,
-- com a troca só nesse aviso. A consulta nova roda só quando o aviso sai (no máximo uma vez por hora).
-- Para desfazer: reaplicar o corpo da 0069 numa migração nova (migração lançada não muda).

-- As contas que serviriam à principal deste computador se não fossem de projeto: os filtros da rvz_socorro (0069) sem o
-- rvz_principal_pode, e fora a que já roda numa trilha. Uma linha por conta e projeto que a segura (os casos da
-- rvz_projetos_da_conta, 0065, menos a trilha em uso).
create or replace function public.rvz_reservadas_com_folga(p_pc uuid, p_teto numeric)
returns table (conta_id uuid, projeto text)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, case when p.id is null then e.nome else p.nome || ' / ' || e.nome end
    from public.contas c
    join public.empresas e
      on (public.rvz_so_de_separadas(c.id)
          and exists (select 1 from public.conta_empresas ce where ce.conta_id = c.id and ce.empresa_id = e.id))
      or (e.so_contas_dela and public.rvz_unidade_de(e.id) = e.id and public.rvz_unidade_ligada(e.id)
          and public.rvz_marcada(c.id, e.id))
    left join public.empresas p on p.id = e.pai
   where c.provedor = 'claude'
     and not c.pausada and not public.rvz_sem_login_para(c.id, p_pc)
     and not public.rvz_em_trilha(c.id)
     and not exists (select 1 from public.atribuicao a where a.conta_id = c.id)
     and not exists (select 1 from public.posse q where q.conta_id = c.id and q.computador_id <> p_pc and q.expira_em > now())
     and not exists (select 1 from public.contas_sem_modelo s where s.conta_id = c.id and s.computador_id = p_pc and s.ate > now())
     and exists (select 1 from public.cofre k where k.conta_id = c.id)
     and public.rvz_agenda_permite(c.agenda)
     and public.rvz_pct_efetivo(c.id) < p_teto
     and (c.teto_semana is null or coalesce((select j.pct from public.uso_janelas j
                                              where j.conta_id = c.id and j.tipo = 'seven_day'), 0) < c.teto_semana)
$$;
revoke all on function public.rvz_reservadas_com_folga(uuid, numeric) from public, anon, authenticated;

-- Os projetos ligados cujas conversas rodam agora neste computador fora da trilha, na conta principal dele, com conta do
-- projeto livre (5 pontos de folga, fora o transbordo). A trilha só sai 10 minutos depois do último pedido do agente e
-- sem processo vivo: conversa que respondeu há menos de 10 minutos, na conta em uso e depois de ela virar a do
-- computador, sem trilha do projeto, não passou pelo lançador. Ficam de fora: a principal que já é do projeto (a conversa
-- está na conta certa); o projeto que não usa só as contas dele (sem conta livre, o próprio lançador abre a conversa na
-- conta do computador); e o Windows, que ainda não tem lançador. Com outra conversa do mesmo projeto na trilha, as de
-- fora não aparecem aqui.
create or replace function public.rvz_fora_da_trilha(p_pc uuid)
returns table (empresa_id uuid, nome text, conversas integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_conta uuid;
  v_desde timestamptz;
begin
  select a.conta_id, greatest(a.decidido_em, now() - interval '10 minutes') into v_conta, v_desde
    from public.atribuicao a join public.computadores q on q.id = a.computador_id
   where a.computador_id = p_pc and a.provedor = 'claude' and not q.revogado and q.sistema <> 'windows';
  if v_conta is null
     or not exists (select 1 from public.empresas e
                     where e.so_contas_dela and public.rvz_unidade_de(e.id) = e.id and public.rvz_unidade_ligada(e.id)
                       and public.rvz_roda_em(e.id, p_pc)) then
    return;
  end if;
  return query
    select u.id, public.rvz_nome_unidade(u.id), sum(p.n)::integer
      from (select s.pasta, count(*) as n
              from public.sessoes s
             where s.computador_id = p_pc and s.pasta <> '' and v_conta = any (s.contas)
               and s.fim > v_desde and s.fim <= now() + interval '2 minutes'
             group by s.pasta) p
     cross join lateral (select public.rvz_unidade_de(public.rvz_classificar(p_pc, p.pasta)) as id) u
     where u.id is not null and public.rvz_estrita(u.id) and public.rvz_unidade_ligada(u.id) and public.rvz_roda_em(u.id, p_pc)
       and not public.rvz_marcada(v_conta, u.id)
       and not exists (select 1 from public.atribuicao_trilhas t
                        where t.computador_id = p_pc and t.empresa_id = public.rvz_trilha_de(p_pc, u.id))
     group by u.id
    having exists (select 1 from public.rvz_candidatas_trilha(p_pc, u.id, 95, false))
     order by 2, 1;
end $$;
revoke all on function public.rvz_fora_da_trilha(uuid) from public, anon, authenticated;

-- rvz_decidir_passe: o corpo da 0069; 0.28.1: o aviso de falta de conta com as reservadas.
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
