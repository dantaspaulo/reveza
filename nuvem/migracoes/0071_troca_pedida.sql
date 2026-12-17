-- Reveza AI · 0071 · a troca à mão pedida enquanto a conta ainda está na trilha de um projeto.
-- reaplicável: sim (if not exists e create or replace; rodar de novo não muda nenhuma linha).
--
-- O caso: a conta saiu do projeto (ou o projeto foi desligado), mas a trilha dele neste computador ainda está com ela,
-- porque o agente a pede por mais 10 minutos e a nuvem só solta 10 minutos depois do último pedido. Nesse meio tempo o
-- "Trocar agora" recusava, o pedido se perdia e a tela mandava tirar do projeto a conta que já tinha saído dele.
--
-- O que muda:
--   1. a recusa que se resolve sozinha vira pedido: quando só a trilha deste computador segura a conta, o painel grava
--      a troca pedida (vale 30 minutos) e a nuvem a faz assim que a trilha soltar, antes de qualquer escolha automática;
--   2. a trilha que não serve mais solta antes: projeto desligado, fora deste computador ou sem essa conta, e o próprio
--      agente dizendo que não há sessão dela, há 2 minutos ou mais. A regra dos 10 minutos de silêncio fica igual.
--
-- O que não muda: a conta reservada a um projeto ligado segue recusada, com o mesmo texto; nenhuma conta troca sem
-- alguém ter pedido; a troca pela API recusa como antes (quem chama repete). O painel de antes, que não conhece o campo
-- `pendente`, mostra a recusa de sempre. Para desfazer: os corpos de antes (0039, 0044, 0068) numa migração nova; a
-- tabela pode ficar, vazia ela não faz nada.

-- ------------------------------------------------------------------------------------------------- os pedidos
-- Um por computador (o novo substitui o anterior), só da conta do Claude, que é a que entra em trilha. Ninguém lê nem
-- grava por fora: só as funções daqui.
create table if not exists public.trocas_pedidas (
  computador_id uuid primary key references public.computadores on delete cascade,
  conta_id uuid not null references public.contas on delete cascade,
  user_id uuid not null,
  pedida_em timestamptz not null default now(),
  ate timestamptz not null default now() + interval '30 minutes'
);
alter table public.trocas_pedidas enable row level security;
revoke all on public.trocas_pedidas from anon, authenticated;

-- ---------------------------------------------------------------------------------------- reservada de verdade
-- A conta é de projeto pela regra (só de separadas, ou marcada num projeto ligado que usa só as contas dele), e não só
-- porque uma trilha está com ela agora. É a rvz_principal_pode (0044) partida em duas, com o mesmo resultado.
create or replace function public.rvz_reservada_a_projeto(p_conta uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.rvz_so_de_separadas(p_conta)
      or exists (select 1 from public.empresas u
                  where u.so_contas_dela and public.rvz_unidade_de(u.id) = u.id
                    and public.rvz_unidade_ligada(u.id) and public.rvz_marcada(p_conta, u.id))
$$;
revoke all on function public.rvz_reservada_a_projeto(uuid) from public, anon, authenticated;

create or replace function public.rvz_principal_pode(p_conta uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select not public.rvz_em_trilha(p_conta) and not public.rvz_reservada_a_projeto(p_conta)
$$;

-- -------------------------------------------------------------------------------------- a troca à mão, uma vez só
-- As conferências da painel_trocar_agora (0068), na mesma ordem e com os mesmos textos. Null: a conta pode ir agora.
-- `espera` diz o que se resolve sozinho: 'trilha' (a conta está na trilha deste computador e não é mais de projeto) ou
-- 'principal' (uma sessão de projeto segura a conta em uso). O login guardado é conferido antes da trilha: sem ele,
-- esperar não adiantaria.
create or replace function public.rvz_conferir_troca(p_computador uuid, p_conta uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_prov text := (select provedor from public.contas where id = p_conta);
  v_proprio boolean;
  v_presa boolean;
  v_na_trilha boolean;
begin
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
  -- 0.27.0: o limite da semana (teto) não recusa a escolha à mão; a agenda continua valendo
  if not public.rvz_agenda_permite((select agenda from public.contas where id = p_conta)) then
    return jsonb_build_object('ok', false, 'erro', 'a conta está fora da agenda dela agora');
  end if;
  -- 0.28.0: com o login próprio deste computador, a conta pode estar também em outro (cada um com o seu login). Sem
  -- ele, a conta que outro computador usa pelo login comum segue recusada; entrar_aqui diz ao painel que dá para fazer
  -- o "Entrar neste computador".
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
      'uma sessão de projeto está rodando na conta em uso: feche essa sessão antes de trocar', 'espera', 'principal');
  end if;
  v_presa := coalesce(v_prov = 'claude', false) and not public.rvz_principal_pode(p_conta);
  v_na_trilha := v_presa and not public.rvz_reservada_a_projeto(p_conta)
                 and exists (select 1 from public.atribuicao_trilhas where conta_id = p_conta and computador_id = p_computador);
  if v_presa and not v_na_trilha then
    return jsonb_build_object('ok', false, 'erro', 'a conta é só de projetos separados ou está na trilha de um projeto',
                              'projeto', public.rvz_projetos_da_conta(p_conta));
  end if;
  if not v_proprio and not exists (select 1 from public.cofre where conta_id = p_conta) then
    return jsonb_build_object('ok', false, 'erro', 'conta sem login guardado');
  end if;
  if v_na_trilha then
    return jsonb_build_object('ok', false, 'erro', 'a conta é só de projetos separados ou está na trilha de um projeto',
                              'projeto', public.rvz_projetos_da_conta(p_conta), 'espera', 'trilha');
  end if;
  return null;
end $$;
revoke all on function public.rvz_conferir_troca(uuid, uuid) from public, anon, authenticated;

-- Confere e troca. O painel e o cumprimento de um pedido passam por aqui: a mesma regra nos dois, sempre na hora de
-- trocar. Quem chama audita.
create or replace function public.rvz_trocar_conferido(p_computador uuid, p_conta uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_r jsonb := public.rvz_conferir_troca(p_computador, p_conta);
  v_prov text := (select provedor from public.contas where id = p_conta);
  v_acima boolean;
  v_proprio boolean;
begin
  if v_r is not null then return v_r; end if;
  -- 0.27.0: o limite da semana (teto) organiza a escolha automática; quem escolhe à mão passa por cima dele, sem mudá-lo
  -- (a marca teto_manual, abaixo, faz a decisão respeitar a escolha)
  v_acima := public.rvz_fora_da_regra(p_conta) = 'teto';
  v_proprio := coalesce(v_prov, 'claude') = 'claude' and public.rvz_tem_login_proprio(p_conta, p_computador);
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
  return jsonb_build_object('ok', true, 'login_proprio', v_proprio, 'acima_do_teto', coalesce(v_acima, false));
end $$;
revoke all on function public.rvz_trocar_conferido(uuid, uuid) from public, anon, authenticated;

-- O corpo da 0068, com as conferências e a troca nas duas funções de cima. Novo: quando só a trilha deste computador
-- segura a conta, grava o pedido e devolve `pendente`, com `ok` falso e o texto de antes (o painel que não conhece o
-- campo mostra a recusa de sempre, nunca um "feito" que não aconteceu).
create or replace function public.painel_trocar_agora(p_computador uuid, p_conta uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_r jsonb;
  v_ate timestamptz := now() + interval '30 minutes';
begin
  perform public.rvz_exigir_admin();
  if not exists (select 1 from public.computadores where id = p_computador and not revogado) then
    raise exception 'computador desconhecido';
  end if;
  -- o pedido que esperava é trancado antes da trava da atribuição, para não esperar por ele com ela na mão
  perform 1 from public.trocas_pedidas where computador_id = p_computador for update;
  v_r := public.rvz_trocar_conferido(p_computador, p_conta);
  if (v_r ->> 'ok')::boolean then
    -- a escolha que valeu substitui a que esperava (a conta do agy é outra atribuição e não mexe nela)
    if exists (select 1 from public.contas where id = p_conta and provedor = 'claude') then
      delete from public.trocas_pedidas where computador_id = p_computador;
    end if;
    perform public.rvz_auditar('trocar', p_conta::text,
      jsonb_build_object('computador', p_computador, 'acima_do_teto', v_r -> 'acima_do_teto', 'login_proprio', v_r -> 'login_proprio'));
    return v_r - 'acima_do_teto';
  end if;
  if v_r ->> 'espera' is distinct from 'trilha' then return v_r - 'espera'; end if;
  insert into public.trocas_pedidas (computador_id, conta_id, user_id, pedida_em, ate)
  values (p_computador, p_conta, auth.uid(), now(), v_ate)
  on conflict (computador_id) do update set conta_id = excluded.conta_id, user_id = excluded.user_id,
                                            pedida_em = excluded.pedida_em, ate = excluded.ate;
  perform public.rvz_auditar('trocar_pendente', p_conta::text,
    jsonb_build_object('computador', p_computador, 'projeto', v_r -> 'projeto', 'ate', v_ate));
  return (v_r - 'espera') || jsonb_build_object('pendente', true, 'ate', v_ate);
end $$;

-- ------------------------------------------------------------------------------------------- cumprir os pedidos
-- Roda logo depois de as trilhas soltarem, antes de qualquer escolha automática: senão outro computador, ou a própria
-- troca automática deste, pegaria a conta primeiro. Quantas trocas fez.
--   sai calado: quem pediu não é mais administrador, o computador foi revogado, ou uma escolha à mão mais nova valeu
--   sai com aviso: passou dos 30 minutos, ou a conta não pode mais ir (esgotada, pausada, sem login, em outro lugar)
--   fica: a trilha ainda está com a conta, ou uma sessão de projeto segura a conta em uso
-- Nada aqui espera trava de ninguém (a decisão roda a cada minuto e a busca do agente também): ocupado, fica para a
-- próxima volta. As travas vêm na ordem do resto da nuvem (computadores, atribuição, decisão), e todos os computadores de
-- uma vez: depois daqui a decisão tranca cada um, e quem já tem um deles pode estar esperando a trava da decisão. Faltou
-- uma, o erro RVZ71 desfaz o bloco e solta as outras. Um pedido que dá erro não derruba a decisão dos outros
-- computadores: fica, e vence no prazo.
create or replace function public.rvz_cumprir_trocas_pedidas() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t record;
  v_r jsonb;
  v_n int := 0;
  v_travados int;
begin
  for t in select p.computador_id, p.conta_id, p.user_id, p.pedida_em, p.ate, q.nome, q.revogado, c.email
             from public.trocas_pedidas p
             join public.computadores q on q.id = p.computador_id
             join public.contas c on c.id = p.conta_id
            order by p.pedida_em, p.computador_id
              for update of p skip locked loop
    begin
      if t.revogado
         or not exists (select 1 from public.membros m where m.user_id = t.user_id and m.papel = 'admin')
         or exists (select 1 from public.atribuicao a
                     where a.computador_id = t.computador_id and a.provedor = 'claude' and a.decidido_em > t.pedida_em
                       and a.motivo in ('pedido pelo painel', 'pedido pela API')) then
        delete from public.trocas_pedidas where computador_id = t.computador_id;
        continue;
      end if;
      if t.ate <= now() then
        delete from public.trocas_pedidas where computador_id = t.computador_id;
        perform public.rvz_evento('alerta',
          format('A troca pedida de %s para %s não aconteceu em 30 minutos: a conta não ficou livre a tempo. Confira se o computador está ligado e se ainda há sessão de projeto aberta nele, e peça de novo.',
                 t.nome, t.email),
          jsonb_build_object('motivo', 'troca_pedida_saiu', 'porque', 'venceu', 'computador', t.computador_id, 'conta', t.conta_id));
        continue;
      end if;
      v_r := public.rvz_conferir_troca(t.computador_id, t.conta_id);
      if v_r ? 'espera' then continue; end if;
      if v_r is null then
        select count(*) into v_travados
          from (select 1 from public.computadores where not revogado order by id for update skip locked) q;
        if v_travados < (select count(*) from public.computadores where not revogado) then
          raise exception 'computador ocupado' using errcode = 'RVZ71';
        end if;
        perform 1 from public.atribuicao where computador_id = t.computador_id and provedor = 'claude' for update skip locked;
        if not found and exists (select 1 from public.atribuicao where computador_id = t.computador_id and provedor = 'claude') then
          raise exception 'atribuição ocupada' using errcode = 'RVZ71';
        end if;
        if not pg_try_advisory_xact_lock(778801) then raise exception 'decisão ocupada' using errcode = 'RVZ71'; end if;
        v_r := public.rvz_trocar_conferido(t.computador_id, t.conta_id);
        if v_r ? 'espera' then raise exception 'a conta voltou a ficar presa' using errcode = 'RVZ71'; end if;
      end if;
      delete from public.trocas_pedidas where computador_id = t.computador_id;
      if (v_r ->> 'ok')::boolean then
        -- a auditoria é de quem pediu: aqui quem chama é o relógio da nuvem ou a busca de um computador
        insert into public.auditoria (user_id, acao, alvo, detalhes)
        values (t.user_id, 'trocar', t.conta_id::text,
                jsonb_build_object('computador', t.computador_id, 'acima_do_teto', v_r -> 'acima_do_teto',
                                   'login_proprio', v_r -> 'login_proprio', 'pedida_em', t.pedida_em));
        v_n := v_n + 1;
      else
        perform public.rvz_evento('alerta',
          format('A troca pedida de %s para %s não aconteceu: %s.', t.nome, t.email, v_r ->> 'erro'),
          jsonb_build_object('motivo', 'troca_pedida_saiu', 'porque', 'recusada', 'computador', t.computador_id,
                             'conta', t.conta_id, 'erro', v_r ->> 'erro'));
      end if;
    exception
      when sqlstate 'RVZ71' then null;
      when others then
        raise warning 'troca pedida de %: % (%)', t.computador_id, sqlerrm, sqlstate;
    end;
  end loop;
  return v_n;
end $$;
revoke all on function public.rvz_cumprir_trocas_pedidas() from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------- soltar as trilhas
-- O corpo da 0039, mais os pedidos. Chamada pela decisão de cada minuto (rvz_decidir_interno) e pela busca das trilhas.
create or replace function public.rvz_soltar_trilhas_paradas() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t record;
  n int := 0;
begin
  for t in select a.computador_id, a.empresa_id from public.atribuicao_trilhas a
             join public.computadores q on q.id = a.computador_id
            where a.pedida_em < now() - interval '10 minutes' and q.visto_em > now() - interval '2 minutes'
              and not q.revogado
              for update of a skip locked loop
    perform public.rvz_atribuir_trilha(t.computador_id, t.empresa_id, null, 'trilha sem sessão');
    n := n + 1;
  end loop;
  perform public.rvz_cumprir_trocas_pedidas();
  return n;
end $$;

-- O corpo da 0039, mais: a trilha deste computador que não serve mais solta assim que o agente para de pedi-la (a lista
-- dele traz toda trilha com processo vivo, com sessão na fila ou pedida há menos de 10 minutos), com 2 minutos de folga
-- para o agente que acabou de religar. Não serve mais: projeto desligado, fora deste computador, ou sem essa conta. A
-- trilha que outro projeto divide fica com a regra dos 10 minutos, e a lista cheia (50) não prova que falta alguma.
create or replace function public.agente_trilhas(p_empresas uuid[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  v_e uuid;
begin
  if p_empresas is null or cardinality(p_empresas) > 50 then raise exception 'lista inválida'; end if;
  update public.atribuicao_trilhas set pedida_em = now() where computador_id = v_pc and empresa_id = any(p_empresas);
  if cardinality(p_empresas) < 50 then
    for v_e in select t.empresa_id from public.atribuicao_trilhas t
                where t.computador_id = v_pc and t.pedida_em < now() - interval '2 minutes'
                  and not (public.rvz_unidade_ligada(t.empresa_id) and public.rvz_roda_em(t.empresa_id, v_pc)
                           and (public.rvz_serve_trilha(t.conta_id, t.empresa_id, false)
                                or public.rvz_serve_trilha(t.conta_id, t.empresa_id, true)))
                  and cardinality(public.rvz_dividem_trilha(v_pc, t.empresa_id)) = 0
                  for update of t skip locked loop
      perform public.rvz_atribuir_trilha(v_pc, v_e, null, 'trilha sem sessão');
    end loop;
  end if;
  perform public.rvz_soltar_trilhas_paradas();
  foreach v_e in array p_empresas loop
    perform public.rvz_decidir_trilha(v_pc, v_e);
  end loop;
  -- a trilha que passou para outra conta do projeto acabou de soltar a de antes: se alguém a pediu, vai agora
  perform public.rvz_cumprir_trocas_pedidas();
  update public.posse set expira_em = now() + interval '2 minutes'
   where computador_id = v_pc and motivo = 'uso'
     and conta_id in (select t.conta_id from public.atribuicao_trilhas t where t.computador_id = v_pc);
  return jsonb_build_object('ok', true, 'trilhas', coalesce((
    select jsonb_agg(jsonb_build_object('empresa', t.empresa_id, 'conta_id', t.conta_id, 'email', c.email,
                                        'versao', t.versao, 'motivo', t.motivo, 'modelo', c.modelo) order by t.empresa_id)
      from public.atribuicao_trilhas t join public.contas c on c.id = t.conta_id
     where t.computador_id = v_pc), '[]'));
end $$;
