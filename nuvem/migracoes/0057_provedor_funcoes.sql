-- Reveza AI · 0057 · as funções por provedor: a nuvem decide pelo Claude e pelo agy, sem um tocar no outro.
-- reaplicável: sim (só funções; a coluna e a chave são da 0056).
--
-- O desenho: cada função que escolhia conta ganha o provedor da vez, com 'claude' de fábrica — quem chama como
-- chamava (a preferida do painel, a remoção de conta, as trilhas) segue falando do Claude sem saber. A decidir
-- roda o mesmo corpo de regras (o da 0047) um passe por provedor para cada computador: a atribuição, as
-- candidatas e a conta cedida por um computador parado são sempre do provedor do passe. Os limiares seguem os
-- globais da configuração, os mesmos para os dois. A preferida de um computador (computadores.conta_preferida)
-- continua sendo a do Claude: a do agy se resolve pela prioridade das contas dele, sem coluna nova.
--
-- Correções que a chave nova (0056) pede em funções fora da decisão, anotadas aqui porque sem elas duas linhas
-- de atribuição por computador quebrariam o que lia "a" linha do computador:
-- - agente_sem_modelo e agente_segurar_principal (só do Claude) leem e gravam a linha do provedor 'claude';
-- - rvz_rodar_sombra lia a conta principal por uma subconsulta escalar: com duas linhas ela estouraria;
-- - painel_remover_conta escolhia a conta de destino sem provedor: remover uma conta do agy mandaria o
--   computador para uma conta do Claude (e a recusa da sessão que segura a principal só vale para a do Claude);
-- - rvz_mesma_org lia a organização da conta em uso por uma subconsulta escalar sobre a atribuição: com duas
--   linhas ela estouraria dentro da ordenação da rvz_candidatas.
-- Os corpos de painel_trocar_agora, painel_remover_conta e rvz_rodar_sombra são os da 0044 COM as trocas de
-- frase da 0046 já aplicadas ('sessão de empresa ou projeto' virou 'sessão de projeto', e as demais da lista
-- dela): a 0046 não copiou corpo, trocou as frases dentro das definições que já existiam — copiar o texto cru
-- da 0044 traria as frases velhas de volta.

-- ------------------------------------------------------------------------------------------------ candidatas
-- O corpo da 0051, mais o filtro do provedor: candidata é conta do provedor da vez. As travas de atribuição e
-- posse são por conta (a linha de atribuição de uma conta é sempre a do provedor dela), e não mudam.
drop function if exists public.rvz_candidatas(uuid, text);
create or replace function public.rvz_candidatas(p_pc uuid, p_ordem text default 'preferencia',
                                                 p_provedor text default 'claude')
returns table (conta_id uuid, efetivo numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, public.rvz_pct_efetivo(c.id)
    from public.contas c
   where c.provedor = p_provedor
     and not c.pausada and not c.precisa_login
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

-- O corpo da 0039, mais o filtro do provedor (como na rvz_candidatas).
drop function if exists public.rvz_socorro(uuid, numeric);
create or replace function public.rvz_socorro(p_pc uuid, p_teto numeric, p_provedor text default 'claude')
returns table (conta_id uuid, efetivo numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, public.rvz_pct_efetivo(c.id)
    from public.contas c
   where c.provedor = p_provedor
     and not c.pausada and not c.precisa_login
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

-- O corpo da 0031, repassando o provedor às candidatas e ao socorro.
drop function if exists public.rvz_escolher(uuid, numeric, numeric);
create or replace function public.rvz_escolher(p_pc uuid, p_atual numeric, p_ate numeric,
                                               p_provedor text default 'claude') returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_gatilho numeric := least(p_ate, case when public.rvz_cfg('modo', '"limiar"') #>> '{}' = 'limite' then 100
                                         else (public.rvz_cfg('troca', '95') #>> '{}')::numeric end);
  v uuid;
begin
  -- 1. a livre de sempre (abaixo do aviso), sem as de reserva
  select k.conta_id into v from public.rvz_candidatas(p_pc, 'preferencia', p_provedor) k
    join public.contas c on c.id = k.conta_id
   where not c.reserva limit 1;
  if v is not null then return v; end if;
  -- 2. abaixo do gatilho, sem as de reserva: a com mais folga
  select s.conta_id into v from public.rvz_socorro(p_pc, v_gatilho, p_provedor) s join public.contas c on c.id = s.conta_id
   where not c.reserva and (p_atual is null or s.efetivo < p_atual) limit 1;
  if v is not null then return v; end if;
  -- 3. as de reserva, na mesma ordem
  select k.conta_id into v from public.rvz_candidatas(p_pc, 'preferencia', p_provedor) k limit 1;
  if v is not null then return v; end if;
  select s.conta_id into v from public.rvz_socorro(p_pc, v_gatilho, p_provedor) s
   where p_atual is null or s.efetivo < p_atual limit 1;
  if v is not null then return v; end if;
  -- 4. a em uso não serve mais (cheia, pausada, sem login): qualquer uma abaixo de 100%, a com mais folga
  if p_ate > v_gatilho then
    select s.conta_id into v from public.rvz_socorro(p_pc, p_ate, p_provedor) s
     where p_atual is null or s.efetivo < p_atual limit 1;
  end if;
  return v;
end $$;

-- O corpo da 0033, mais: a organização de comparação é a da conta do Claude em uso (a "mesma organização" é a
-- organização da Anthropic; conta do agy não tem uma e nunca casa). Sem o filtro, a subconsulta escalar
-- estouraria com as duas linhas de atribuição do mesmo computador.
create or replace function public.rvz_mesma_org(p_conta uuid, p_pc uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select c.organizacao is not null and c.organizacao = atual.organizacao
           and public.rvz_pct_efetivo(c.id) <= (case when public.rvz_cfg('modo', '"limiar"') #>> '{}' = 'limite' then 100
                                                     else (public.rvz_cfg('troca', '95') #>> '{}')::numeric end) - 30
      from public.contas c,
           (select k.organizacao from public.atribuicao a join public.contas k on k.id = a.conta_id
             where a.computador_id = p_pc and a.provedor = 'claude') atual
     where c.id = p_conta), false)
$$;

-- ------------------------------------------------------------------------------------------------ atribuir
-- O corpo da 0039, mais: a linha gravada é a do provedor da conta (a chave nova da 0056), e a conta que sai é a
-- dessa linha. Atribuir a conta do agy nunca toca a linha do Claude do mesmo computador, e vice-versa.
create or replace function public.rvz_atribuir(p_pc uuid, p_conta uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_de uuid;
  v_provedor text := coalesce((select provedor from public.contas where id = p_conta), 'claude');
begin
  -- uma atribuição de cada vez no projeto inteiro: duas decisões simultâneas não dão a mesma conta a dois computadores
  perform pg_advisory_xact_lock(778801);
  if p_conta is not null and exists (select 1 from public.atribuicao where conta_id = p_conta and computador_id <> p_pc) then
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
    jsonb_build_object('computador', p_pc, 'de', v_de, 'para', p_conta, 'motivo', p_motivo));
end $$;

-- ------------------------------------------------------------------------------------- conta parada cede (0047)
-- Os corpos da 0047, mais o provedor: quem cede é um computador parado NO MESMO provedor (a conta dele nesse
-- provedor), e a conta do meio para onde ele vai também é do mesmo provedor.
drop function if exists public.rvz_conta_do_meio(uuid, uuid);
create or replace function public.rvz_conta_do_meio(p_doador uuid, p_evitar uuid, p_provedor text default 'claude')
returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id from public.contas c
   where c.id <> p_evitar and c.provedor = p_provedor and not c.pausada and not c.precisa_login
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

drop function if exists public.rvz_ceder_parada(uuid, uuid, timestamptz, boolean);
create or replace function public.rvz_ceder_parada(p_pc uuid, p_conta uuid, p_desde timestamptz, p_limite boolean,
                                                   p_provedor text default 'claude')
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d record;
  v_meio uuid;
  v_doadores int;
  v_vistos int := 0;
begin
  if p_conta is null or not public.rvz_pede_conta(p_pc, p_conta, p_desde, p_limite) then return false; end if;
  select count(*) into v_doadores from public.atribuicao a
   where a.provedor = p_provedor
     and public.rvz_pode_doar(a.computador_id, a.conta_id, a.decidido_em, a.motivo, p_pc, p_conta);
  -- sem doador, nenhuma trava: o caso comum não segura nada até o fim da decisão
  if v_doadores = 0 then return false; end if;
  -- A ordem das travas é a da decidir: primeiro as linhas (a do computador doador e a da atribuição dele, sem esperar:
  -- presas por outra decisão, ficam de fora), depois a trava das trocas, também sem esperar. Esta decisão nunca espera
  -- outra, e a decidir do doador, que começa pela linha do computador dele, espera esta terminar.
  for d in
    select a.computador_id as pc, a.conta_id as conta
      from public.atribuicao a
      join public.computadores q on q.id = a.computador_id
     where a.provedor = p_provedor
       and public.rvz_pode_doar(a.computador_id, a.conta_id, a.decidido_em, a.motivo, p_pc, p_conta)
     order by public.rvz_pct_efetivo(a.conta_id), a.computador_id
       for update of a, q skip locked
  loop
    v_vistos := v_vistos + 1;
    continue when public.rvz_conta_do_meio(d.pc, d.conta, p_provedor) is null;
    -- a trava da rvz_atribuir só agora, com doador e conta do meio: ocupada, o cron tenta no minuto seguinte
    if not pg_try_advisory_xact_lock(778801) then return null; end if;
    -- com a trava, a conta do meio de novo: outra decisão pode tê-la dado a alguém antes
    v_meio := public.rvz_conta_do_meio(d.pc, d.conta, p_provedor);
    if v_meio is null then return null; end if;
    perform public.rvz_atribuir(d.pc, v_meio, 'parado: cedeu a conta a um computador no limite');
    perform public.rvz_atribuir(p_pc, d.conta, 'recebeu a conta de um computador parado');
    return true;
  end loop;
  -- um doador ficou de fora porque outra decisão segurava a linha dele: sem alerta, o cron tenta de novo
  if v_vistos < v_doadores then return null; end if;
  return false;
end $$;

-- ------------------------------------------------------------------------------------------------ a decidir
-- O passe de UM provedor para UM computador: o corpo do laço da 0047, com as diferenças do provedor marcadas.
-- A decidir (abaixo) chama este passe duas vezes por computador, 'claude' e 'agy'. O que é só do Claude fica
-- fora do passe do agy: a preferida do computador, a sessão de empresa ou projeto que segura a principal
-- (rvz_principal_segura lê a linha do Claude) e a conta que ficou só de projetos separados.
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
  v_trocas int := 0;
begin
  select conta_id, decidido_em, motivo into v_atual, v_quando, v_motivo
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
                     and em > now() - interval '5 hours') then
    perform public.rvz_evento('aviso', format('Conta em uso chegou a %s%%.', round(v_ef)),
                              jsonb_build_object('conta', v_atual, 'computador', p_pc, 'pct', v_ef));
  end if;
  return v_trocas;
end $$;

-- O corpo da 0047, agora um laço fino: para cada computador, um passe por provedor (o rvz_decidir_passe, com o
-- corpo de regras da 0047). A agenda do rodízio segue uma só, no fim, como era.
-- `p_limite_prov`: o provedor cuja sessão bateu o limite (o agente_limite diz qual, pela conta) — o limite de um
-- provedor nunca força a troca do outro. A decidir pública traduz o p_limite de sempre como o limite do Claude,
-- que é quem chamava com ele (agente_limite da principal e a chamada manual).
create or replace function public.rvz_decidir_interno(p_pc uuid, p_limite_prov text default null) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_modo text := public.rvz_cfg('modo', '"limiar"') #>> '{}';
  v_rod_min int := (public.rvz_cfg('rodizio_minutos', '90') #>> '{}')::int;
  v_prox timestamptz := nullif(public.rvz_cfg('proximo_rodizio_em', 'null') #>> '{}', '')::timestamptz;
  pc record;
  v_prov text;
  v_trocas int := 0;
begin
  if p_pc is null then perform public.rvz_soltar_trilhas_paradas(); end if;
  for pc in select c.id, c.provedores from public.computadores c
             where not c.revogado and c.visto_em > now() - interval '2 minutes' and (p_pc is null or c.id = p_pc)
             order by c.id
             for update loop
    foreach v_prov in array array['claude', 'agy'] loop
      -- 0.25.0: o passe de um provedor que o computador não roda não dá conta; a que ele tinha sai (a posse de uso
      -- vence sozinha: a busca só renova a das atribuídas), e fica livre para quem roda. O Claude roda sempre.
      if v_prov <> 'claude' and not (v_prov = any(pc.provedores)) then
        delete from public.atribuicao where computador_id = pc.id and provedor = v_prov;
        continue;
      end if;
      v_trocas := v_trocas + public.rvz_decidir_passe(pc.id, v_prov, p_limite_prov is not null and v_prov = p_limite_prov);
    end loop;
  end loop;

  -- Agenda o próximo rodízio quando o modo é rodízio e o horário passou (ou nunca foi marcado).
  if v_modo = 'rodizio' and (v_prox is null or now() >= v_prox) then
    insert into public.config (chave, valor) values ('proximo_rodizio_em',
      to_jsonb(now() + make_interval(secs => (v_rod_min * 60 * (0.75 + random() * 0.5))::int)))
    on conflict (chave) do update set valor = excluded.valor, mudado_em = now();
  end if;
  return v_trocas;
end $$;

create or replace function public.decidir(p_pc uuid default null, p_limite boolean default false) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return public.rvz_decidir_interno(p_pc, case when p_limite then 'claude' end);
end $$;

-- O corpo da 0039, mais: a conta diz o provedor — a linha lida é a do provedor dela, e o limite roda o passe
-- desse provedor (rvz_decidir_interno), não a decisão inteira com o limite do Claude.
create or replace function public.agente_limite(p_conta uuid, p_sessao text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_atr uuid;
  v_versao bigint;
  v_emp uuid;
  v_prov text := coalesce((select provedor from public.contas where id = p_conta), 'claude');
begin
  select empresa_id into v_emp from public.atribuicao_trilhas where computador_id = v_pc and conta_id = p_conta;
  if v_emp is not null then
    insert into public.uso_janelas (conta_id, tipo, pct, lido_em, fonte) values (p_conta, 'five_hour', 100, now(), 'sessao')
    on conflict (conta_id, tipo) do update set pct = 100, lido_em = now(), fonte = 'sessao';
    if p_sessao is not null then
      update public.sessoes set parada_no_limite = true where id = p_sessao and computador_id = v_pc;
    end if;
    perform public.rvz_evento('limite', 'Uma sessão bateu o limite.',
                              jsonb_build_object('conta', p_conta, 'computador', v_pc, 'empresa', v_emp));
    perform public.rvz_decidir_trilha(v_pc, v_emp, true);
    select versao into v_versao from public.atribuicao_trilhas where computador_id = v_pc and empresa_id = v_emp;
    return jsonb_build_object('ok', true, 'versao', v_versao, 'empresa', v_emp);
  end if;
  select conta_id, versao into v_atr, v_versao from public.atribuicao
   where computador_id = v_pc and provedor = v_prov;
  if v_atr is distinct from p_conta then
    -- O limite foi da conta de antes da troca: nada a fazer, a troca já aconteceu.
    return jsonb_build_object('ok', true, 'trocou', true, 'versao', v_versao);
  end if;
  insert into public.uso_janelas (conta_id, tipo, pct, lido_em, fonte) values (p_conta, 'five_hour', 100, now(), 'sessao')
  on conflict (conta_id, tipo) do update set pct = 100, lido_em = now(), fonte = 'sessao';
  if p_sessao is not null then
    update public.sessoes set parada_no_limite = true where id = p_sessao and computador_id = v_pc;
  end if;
  perform public.rvz_evento('limite', 'Uma sessão bateu o limite.', jsonb_build_object('conta', p_conta, 'computador', v_pc));
  perform public.rvz_decidir_interno(v_pc, v_prov);
  select versao into v_versao from public.atribuicao where computador_id = v_pc and provedor = v_prov;
  return jsonb_build_object('ok', true, 'versao', v_versao);
end $$;

-- --------------------------------------------------------------------------------------------------- painel
-- O corpo da 0044, mais o provedor da conta: a ocupação é a da linha do provedor dela (a rvz_atribuir grava só
-- essa linha, então o "usar agora" do agy não expulsa o Claude do mesmo computador, nem o contrário), e as
-- recusas de empresa/projeto (principal segura, conta só de separadas) só valem para conta do Claude.
create or replace function public.painel_trocar_agora(p_computador uuid, p_conta uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prov text := (select provedor from public.contas where id = p_conta);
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
  perform public.rvz_atribuir(p_computador, p_conta, 'pedido pelo painel');
  perform public.rvz_auditar('trocar', p_conta::text, jsonb_build_object('computador', p_computador));
  return jsonb_build_object('ok', true);
end $$;

-- O corpo da 0044, mais: a conta de destino é do provedor da conta removida (a rvz_escolher ganha o provedor
-- dela), e a recusa da sessão que segura a principal só vale removendo a conta do Claude.
create or replace function public.painel_remover_conta(p_conta uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_email text;
  v_pausada boolean;
  v_sai timestamptz;
  v_prov text;
  v_pc uuid;
  v_nome text;
  v_cand uuid;
  v_min int := greatest(1, least(1440, coalesce((public.rvz_cfg('remover_espera_min', '10') #>> '{}')::int, 10)));
begin
  perform public.rvz_exigir_admin();
  select email, pausada, sai_em, provedor into v_email, v_pausada, v_sai, v_prov from public.contas where id = p_conta for update;
  if v_email is null then return jsonb_build_object('ok', false, 'erro', 'conta desconhecida'); end if;
  if v_sai is not null then return jsonb_build_object('ok', true, 'sai_em', v_sai); end if;
  -- uma conta está atribuída a um computador no máximo, na linha do provedor dela
  select a.computador_id, q.nome into v_pc, v_nome
    from public.atribuicao a join public.computadores q on q.id = a.computador_id
   where a.conta_id = p_conta for update of a;
  if v_pc is not null then
    if v_prov = 'claude' and public.rvz_principal_segura(v_pc) then
      return jsonb_build_object('ok', false, 'erro',
        format('uma sessão de projeto está rodando nesta conta no computador %s: feche essa sessão antes de remover', v_nome));
    end if;
    v_cand := public.rvz_escolher(v_pc, null, 100, v_prov);
    if v_cand is null then
      return jsonb_build_object('ok', false, 'erro',
        format('o computador %s usa esta conta agora e não tem outra para ir: conecte ou libere outra conta antes', v_nome));
    end if;
    perform public.rvz_atribuir(v_pc, v_cand, 'a conta em uso foi removida');
  end if;
  v_sai := now() + make_interval(mins => v_min);
  update public.contas set sai_em = v_sai, pausada_antes = v_pausada, pausada = true, saida_por = auth.uid()
   where id = p_conta;
  perform public.rvz_auditar('remover_conta', p_conta::text, jsonb_build_object('email', v_email, 'sai_em', v_sai));
  perform public.rvz_evento('info', format('A conta %s sai do Reveza em %s minutos; até lá dá para desfazer no painel.', v_email, v_min),
                            jsonb_build_object('conta', p_conta, 'email', v_email, 'saindo', true, 'sai_em', v_sai, 'minutos', v_min));
  return jsonb_build_object('ok', true, 'computador', v_pc, 'para', v_cand, 'sai_em', v_sai);
end $$;

-- ---------------------------------------------------------- as linhas do Claude com duas atribuições no mesmo pc
-- O corpo da 0028, mais: as leituras da atribuição são da linha do Claude (a função é do modelo do Claude Code;
-- sem o filtro, com duas linhas a linha lida seria qualquer uma das duas).
create or replace function public.agente_sem_modelo(p_conta uuid, p_modelo text, p_sessao text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_atr uuid;
  v_antes bigint;
  v_versao bigint;
  v_modelo text := left(btrim(coalesce(p_modelo, '')), 60);
begin
  if v_modelo = '' or v_modelo ~ '[[:cntrl:]]' then raise exception 'modelo inválido'; end if;
  select conta_id, versao into v_atr, v_antes from public.atribuicao
   where computador_id = v_pc and provedor = 'claude';
  if v_atr is distinct from p_conta then
    -- foi a conta de antes da troca: a troca já aconteceu
    return jsonb_build_object('ok', true, 'trocou', true, 'versao', v_antes);
  end if;
  insert into public.contas_sem_modelo (conta_id, computador_id, modelo, ate)
  values (p_conta, v_pc, v_modelo, now() + interval '6 hours')
  on conflict (conta_id, computador_id) do update set modelo = excluded.modelo, ate = excluded.ate, criado_em = now();
  if p_sessao is not null then
    update public.sessoes set parada_no_limite = true where id = p_sessao and computador_id = v_pc;
  end if;
  perform public.rvz_evento('limite', 'Uma sessão parou porque a conta não roda o modelo dela sem créditos de uso.',
    jsonb_build_object('conta', p_conta, 'computador', v_pc, 'modelo', v_modelo, 'motivo', 'sem_modelo'));
  perform public.decidir(v_pc, true);
  select versao into v_versao from public.atribuicao where computador_id = v_pc and provedor = 'claude';
  return jsonb_build_object('ok', true, 'versao', v_versao, 'trocou', v_versao is distinct from v_antes);
end $$;

-- O corpo da 0044, mais: a linha lida e a gravada são as do Claude (a principal que a sessão segura é a dele).
create or replace function public.agente_segurar_principal(p_empresas uuid[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_conta uuid;
  v_unidades uuid[];
begin
  if p_empresas is null or cardinality(p_empresas) > 50 then raise exception 'lista inválida'; end if;
  -- com a linha presa: uma troca em andamento termina antes, e a trava é calculada sobre a conta que ficou
  select conta_id into v_conta from public.atribuicao
   where computador_id = v_pc and provedor = 'claude' for update;
  if v_conta is null then return jsonb_build_object('ok', true, 'segura', false, 'unidades', '[]'::jsonb); end if;
  select coalesce(array_agg(x), '{}') into v_unidades from unnest(p_empresas) as x
   where public.rvz_estrita(x) and public.rvz_unidade_ligada(x) and v_conta = any(public.rvz_contas_efetivas(x));
  update public.atribuicao
     set segura_unidades = v_unidades,
         segura_ate = case when cardinality(v_unidades) > 0 then now() + interval '3 minutes' end
   where computador_id = v_pc and provedor = 'claude';
  -- quem não voltou na lista está com a conta errada aqui: a sessão dela não abre
  return jsonb_build_object('ok', true, 'segura', cardinality(v_unidades) > 0, 'unidades', to_jsonb(v_unidades),
                            'conta', v_conta);
end $$;

-- O corpo da 0041, mais: a conta principal que a sombra anota é a do Claude (a subconsulta escalar estouraria
-- com as duas linhas da atribuição por computador).
create or replace function public.rvz_rodar_sombra() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_auto boolean := (public.rvz_cfg('auto', 'false') #>> '{}')::boolean;
  v_aviso numeric := (public.rvz_cfg('aviso', '90') #>> '{}')::numeric;
  v_modo text := public.rvz_cfg('modo', '"limiar"') #>> '{}';
  v_troca numeric := (public.rvz_cfg('troca', '95') #>> '{}')::numeric;
  v_espera int := (public.rvz_cfg('espera_entre_trocas_s', '90') #>> '{}')::int;
  v_gatilho numeric := case when v_modo = 'limite' then 100 else v_troca end;
  u record;
  v_atual uuid;
  v_quando timestamptz;
  v_cand uuid;
  v_ef numeric;
  v_motivo text;
  v_pausada boolean;
  v_sem_login boolean;
  n int := 0;
begin
  -- chave só da sombra (778801 a 778804 já têm dono: decisão, vez de atualizar e ligação, nuvem): duas passadas da
  -- agenda nunca rodam juntas, e nada mais espera por ela
  perform pg_advisory_xact_lock(778805);
  if exists (select 1 from public.empresas where modo = 'sombra') then
    for u in
      select x.pc, x.emp, count(*)::int as sessoes
        from (select s.computador_id as pc,
                     public.rvz_unidade_teste(public.rvz_classificar(s.computador_id, s.pasta)) as emp
                from public.sessoes s join public.computadores q on q.id = s.computador_id
               where s.fim > now() - interval '10 minutes' and s.pasta <> '' and not q.revogado) x
       -- a unidade em teste que já está ligada de verdade (projeto em teste com contas próprias numa empresa ligada)
       -- não tem o que testar: a trilha dela é a de verdade
       where x.emp is not null and public.rvz_modo_de(x.emp) = 'sombra' and not public.rvz_unidade_ligada(x.emp)
       group by x.pc, x.emp
       order by x.pc, x.emp
    loop
      select t.conta_id, t.decidido_em into v_atual, v_quando
        from public.trilhas_sombra t where t.computador_id = u.pc and t.empresa_id = u.emp;
      v_cand := null;
      v_motivo := null;
      if v_atual is null then
        v_cand := public.rvz_escolher_sombra(u.pc, u.emp, null, 100, true);
        v_motivo := 'começaria aqui';
      else
        select c.pausada, c.precisa_login into v_pausada, v_sem_login from public.contas c where c.id = v_atual;
        v_ef := public.rvz_pct_efetivo(v_atual);
        if coalesce(v_pausada, true) or coalesce(v_sem_login, false)
           or not (public.rvz_serve_trilha(v_atual, u.emp, false) or public.rvz_serve_trilha(v_atual, u.emp, true)) then
          v_cand := public.rvz_escolher_sombra(u.pc, u.emp, null, 100);
          v_motivo := case when v_pausada then 'a conta foi pausada' when v_sem_login then 'a conta precisa entrar de novo'
                           else 'a conta não é mais deste projeto' end;
        elsif v_ef is not null and (v_ef >= 100 or (v_auto and v_ef >= v_gatilho
                                                     and v_quando < now() - make_interval(secs => v_espera))) then
          v_cand := public.rvz_escolher_sombra(u.pc, u.emp, case when v_ef >= 100 then null else v_ef end,
                                               case when v_ef >= 100 then 100 else v_gatilho end);
          v_motivo := case when v_ef >= 100 then 'chegou a 100%' else format('chegou a %s%%', v_troca) end;
        elsif v_auto and not public.rvz_serve_trilha(v_atual, u.emp, false)
              and v_quando < now() - make_interval(secs => v_espera) then
          select k.conta_id into v_cand from public.rvz_candidatas_sombra(u.pc, u.emp, v_aviso, false) k limit 1;
          v_motivo := 'voltaria para uma conta do projeto';
        end if;
        v_cand := coalesce(v_cand, v_atual);
      end if;
      insert into public.trilhas_sombra (computador_id, empresa_id, conta_id, em_uso, motivo, sessoes, trocas, versao,
                                         decidido_em, visto_em)
      values (u.pc, u.emp, v_cand, (select a.conta_id from public.atribuicao a
                                     where a.computador_id = u.pc and a.provedor = 'claude'),
              coalesce(v_motivo, ''), u.sessoes, 0, 1, now(), now())
      on conflict (computador_id, empresa_id) do update set
        em_uso = excluded.em_uso,
        sessoes = excluded.sessoes,
        visto_em = now(),
        conta_id = excluded.conta_id,
        motivo = case when trilhas_sombra.conta_id is distinct from excluded.conta_id then excluded.motivo
                      else trilhas_sombra.motivo end,
        trocas = trilhas_sombra.trocas + case when trilhas_sombra.conta_id is not null
                                               and trilhas_sombra.conta_id is distinct from excluded.conta_id then 1 else 0 end,
        versao = trilhas_sombra.versao + case when trilhas_sombra.conta_id is distinct from excluded.conta_id then 1 else 0 end,
        decidido_em = case when trilhas_sombra.conta_id is distinct from excluded.conta_id then now()
                           else trilhas_sombra.decidido_em end;
      if v_cand is distinct from v_atual then
        perform public.rvz_evento('info',
          format('Em teste, %s %s: %s → %s (%s). Nada foi trocado.', public.rvz_nome_unidade(u.emp),
                 case when v_atual is null then 'começaria' else 'trocaria' end,
                 coalesce((select email from public.contas where id = v_atual), 'nenhuma'),
                 coalesce((select email from public.contas where id = v_cand), 'nenhuma'), v_motivo),
          jsonb_build_object('motivo', 'sombra', 'computador', u.pc, 'empresa', u.emp, 'de', v_atual, 'para', v_cand,
                             'razao', v_motivo));
      end if;
      n := n + 1;
    end loop;
  end if;
  delete from public.trilhas_sombra where visto_em < now() - interval '10 minutes';
  return n;
end $$;

-- --------------------------------------------------------------------------------------------------- agente
-- O corpo da 0039, mais: a busca renova a posse de uso das DUAS contas atribuídas (a do Claude e a do agy) e
-- devolve as duas atribuições — `atribuicao` segue sendo a do Claude, e a do agy vai em `atribuicao_agy`
-- (agente de antes da v3 nem vê o campo novo; nuvem de antes da v3 não o manda, e o agente segue no ciclo local
-- do agy). A adoção da conta que já estava no computador é a do Claude, como era: a do agy nasce pela decisão.
-- 0.25.0: `p_provedores`, o que o computador roda (o agente novo manda; o de antes não, e nada muda). O Claude fica
-- sempre; o agy só entra se vier; o que não se conhece não entra. A assinatura muda: a de 4 sai antes (sem isso as
-- duas ficariam e a chamada de 4 nomes não saberia qual).
drop function if exists public.agente_ola(text, jsonb, text, text);
create or replace function public.agente_ola(p_versao text, p_diagnostico jsonb default null, p_conta_local text default null,
                                             p_organizacao_id text default null, p_provedores text[] default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_local uuid;
  v_atr record;
  v_atr_agy record;
  v_cfg jsonb;
  v_cmds jsonb;
  v_org text := nullif(left(coalesce(p_organizacao_id, ''), 80), '');
begin
  update public.computadores
     set visto_em = now(), versao = left(p_versao, 40), diagnostico = coalesce(p_diagnostico, diagnostico),
         provedores = case when p_provedores is null then provedores
                           when 'agy' = any(p_provedores) then array['claude', 'agy']
                           else array['claude'] end
   where id = v_pc;
  -- Renova só a posse de uso das contas atribuídas (a do Claude e a do agy); a de uma conta que saiu vence sozinha.
  update public.posse set expira_em = now() + interval '2 minutes'
   where computador_id = v_pc and motivo = 'uso'
     and conta_id in (select conta_id from public.atribuicao where computador_id = v_pc);
  -- Primeira vez: a conta que já está no computador vira a atribuição dele (se ninguém mais a usa nem a tem em mãos),
  -- com a mesma trava do rvz_atribuir. É a conta do Claude: a linha conferida e a criada são as do provedor dele.
  if not exists (select 1 from public.atribuicao where computador_id = v_pc and provedor = 'claude')
     and p_conta_local is not null then
    perform pg_advisory_xact_lock(778801);
    select id into v_local from public.contas
      where email = lower(p_conta_local) and provedor = 'claude' and not pausada and not precisa_login
        and (v_org is null or organizacao_id is not distinct from v_org or organizacao_id is null)
      order by (organizacao_id is not distinct from v_org) desc, criado_em
      limit 1;
    if v_local is not null
       and public.rvz_principal_pode(v_local)
       and not exists (select 1 from public.atribuicao where conta_id = v_local)
       and not exists (select 1 from public.atribuicao where computador_id = v_pc and provedor = 'claude')
       and not exists (select 1 from public.posse where conta_id = v_local and computador_id <> v_pc and expira_em > now()) then
      insert into public.atribuicao (computador_id, provedor, conta_id, motivo)
      values (v_pc, 'claude', v_local, 'conta que já estava no computador');
    end if;
  end if;
  update public.comandos set estado = 'expirado'
   where computador_id = v_pc and estado = 'pendente' and criado_em < now() - interval '2 minutes';
  select a.conta_id, a.versao, a.motivo, c.email, c.modelo into v_atr
    from public.atribuicao a left join public.contas c on c.id = a.conta_id
   where a.computador_id = v_pc and a.provedor = 'claude';
  select a.conta_id, a.versao, a.motivo, c.email into v_atr_agy
    from public.atribuicao a left join public.contas c on c.id = a.conta_id
   where a.computador_id = v_pc and a.provedor = 'agy';
  select jsonb_object_agg(chave, valor) into v_cfg from public.config;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'acao', acao, 'corpo', corpo, 'criado_em', criado_em) order by id), '[]')
    into v_cmds
    from (select id, acao, corpo, criado_em from public.comandos
           where computador_id = v_pc and estado = 'pendente' order by id limit 10) q;
  return jsonb_build_object(
    'computador_id', v_pc,
    'atribuicao', case when v_atr.conta_id is null then null else
      jsonb_build_object('conta_id', v_atr.conta_id, 'email', v_atr.email, 'versao', v_atr.versao, 'motivo', v_atr.motivo,
                         'modelo', v_atr.modelo) end,
    'atribuicao_agy', case when v_atr_agy.conta_id is null then null else
      jsonb_build_object('conta_id', v_atr_agy.conta_id, 'email', v_atr_agy.email, 'versao', v_atr_agy.versao,
                         'motivo', v_atr_agy.motivo) end,
    'config', v_cfg,
    'comandos', v_cmds,
    'enxugar', coalesce((select enxugar from public.computadores where id = v_pc), false),
    'ligacao_pendente', exists (select 1 from public.ligacoes where usado_em is null and expira_em > now()),
    'ligacoes', public.rvz_ligacoes_abertas(v_pc),
    'trilhas', exists (select 1 from public.empresas where separar));
end $$;

-- O corpo da 0035, mais o provedor (o último parâmetro, 'claude' de fábrica: agente de antes da v3 registra como
-- sempre registrou). A identidade passa a ser (e-mail, provedor, organização): a conta do agy de uma pessoa não
-- acha nem sobrescreve a do Claude dela, que tem o mesmo e-mail. Para o agy, organização, plano e nível vêm
-- vazios e ficam vazios — o e-mail dele vem do próprio token (id_token_email, na importação do agente).
drop function if exists public.agente_registrar_conta(text, text, text, text, text, text, timestamptz, text, text);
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
  -- Antes de qualquer gravação: conta que outro computador tem (atribuída a ele ou com posse viva) não muda daqui.
  if v_id is not null and (
       exists (select 1 from public.atribuicao where conta_id = v_id and computador_id <> v_pc)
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
