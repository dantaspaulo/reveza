-- Reveza AI · 0078 · até quando vale o login de cada conta, e o aviso antes de ele acabar (0.34.0).
-- reaplicável: colunas com "if not exists" e funções (create or replace).
--
-- O login do Claude tem uma data para acabar, de 27 a 30 dias depois de a pessoa entrar. O acesso das sessões, que vence em horas
-- (cofre.expira_em), o agente renova sozinho; esta data, ninguém: só entrando de novo. O provedor diz que o login pode parar até 3 dias
-- antes dela. A nuvem não a sabia, e a conta caía sem aviso.
--
-- 1. `contas.login_ate`: a data, e nada além dela. Quem a lê é o agente, no login que ele guarda.
-- 2. Só vale a data do login de agora: o agente manda a versão do cofre de onde a leu, e a manda de novo a cada versão nova. A cópia
--    velha que ficou noutro computador tem outra versão e não entra. `login_ate_versao` guarda a versão em que a data foi vista; o
--    login que mudou sem ninguém dizer a data dele (quem o gravou está numa versão antiga) fica sem data e sem aviso.
-- 3. Dois avisos por login (`login_vence`, que os canais já aceitam desde a 0001): 7 dias antes de o prazo começar a correr (a data
--    menos 3 dias) e 2 dias antes. Uma mensagem só para todas as contas da mesma hora. Quem já chega no segundo não ganha o primeiro.

alter table public.contas add column if not exists login_ate timestamptz;
-- a versão do cofre em que a data foi vista; null: não se sabe até quando vale o login de agora
alter table public.contas add column if not exists login_ate_versao bigint;
-- o último aviso que saiu para esta data: 0, nenhum; 1, o de 7 dias; 2, o de 2 dias
alter table public.contas add column if not exists login_aviso smallint not null default 0;

create or replace function public.agente_login_ate(p_lista jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
  d record;
  v_ate timestamptz;
  n int := 0;
begin
  if jsonb_typeof(p_lista) is distinct from 'array' or jsonb_array_length(p_lista) > 200 then
    raise exception 'lista de datas inválida';
  end if;
  for d in select x ->> 'conta_id' as conta, x ->> 'versao' as versao, x ->> 'ate' as ate
             from jsonb_array_elements(p_lista) x where jsonb_typeof(x) = 'object' order by 1 loop
    -- uma linha ruim não derruba as outras
    continue when coalesce(d.conta, '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
               or coalesce(d.versao, '') !~ '^[0-9]{1,15}$'
               or coalesce(d.ate, '') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z$';
    begin
      v_ate := d.ate::timestamptz;
    exception when others then
      continue;
    end;
    continue when v_ate not between now() - interval '60 days' and now() + interval '400 days';
    continue when not exists (select 1 from public.contas c join public.cofre k on k.conta_id = c.id
                               where c.id = d.conta::uuid and c.provedor = 'claude' and k.versao = d.versao::bigint);
    n := n + 1;
    -- do mesmo login, a data maior; a de um login novo vale como veio. A que anda mais de 1 h é de um login novo, e os avisos
    -- recomeçam; o acerto de minutos não os repete
    update public.contas c
       set login_ate = v_ate, login_ate_versao = d.versao::bigint,
           login_aviso = case when c.login_ate is null or v_ate > c.login_ate + interval '1 hour' then 0 else c.login_aviso end
     where c.id = d.conta::uuid and (c.login_ate_versao is distinct from d.versao::bigint or v_ate > c.login_ate);
  end loop;
  return jsonb_build_object('ok', true, 'aceitas', n);
end $$;

-- As contas que entraram num prazo novo desde a última volta, numa mensagem só. O evento guarda até 500 letras de texto e 4 KB de
-- dados: com contas demais, vão as que param primeiro, e o aviso diz quantas faltaram. Sem isso a gravação falharia, e nenhuma sairia.
create or replace function public.rvz_vigiar_login_vence() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_fuso text := coalesce(public.rvz_cfg('fuso', '"America/Sao_Paulo"') #>> '{}', 'UTC');
  v_todas jsonb;
  v_n int;
  v_texto text;
  v_linha text;
  v_contas jsonb := '[]';
  c jsonb;
begin
  -- o login mudou, e em 10 minutos ninguém disse a data dele: a que está aqui é do login de antes
  update public.contas c set login_ate_versao = null from public.cofre k
   where k.conta_id = c.id and c.login_ate_versao <> k.versao and k.gravado_em < now() - interval '10 minutes';
  with agora as (
    select c.id, case when now() >= c.login_ate - interval '5 days' then 2
                      when now() >= c.login_ate - interval '10 days' then 1 else 0 end as fase
      from public.contas c join public.cofre k on k.conta_id = c.id and k.versao = c.login_ate_versao
     where c.provedor = 'claude' and c.login_ate is not null and not c.pausada and not c.precisa_login and c.sai_em is null
  ), entrou as (
    update public.contas c set login_aviso = a.fase from agora a
     where c.id = a.id and a.fase > c.login_aviso
    returning c.id, c.email, c.login_ate, a.fase
  )
  select jsonb_agg(jsonb_build_object('conta', id, 'email', email, 'prazo', fase,
                                      'situacao', case when login_ate <= now() then 'passou' when login_ate - interval '3 days' <= now() then 'ja' else 'antes' end,
                                      'desde_txt', to_char((login_ate - interval '3 days') at time zone v_fuso, 'DD/MM HH24:MI'),
                                      'ate_txt', to_char(login_ate at time zone v_fuso, 'DD/MM HH24:MI'), 'ate_em', login_ate) order by login_ate, email),
         count(*)
    into v_todas, v_n
    from entrou;
  if v_n = 0 then return 0; end if;
  if v_n = 1 then
    c := v_todas -> 0;
    v_contas := v_todas;
    v_texto := format('O login de %s está perto de acabar: %s. Entre de novo nela, em Contas.', c ->> 'email',
      case c ->> 'situacao' when 'antes' then format('pode parar a partir de %s e acaba em %s', c ->> 'desde_txt', c ->> 'ate_txt')
                            when 'ja' then format('já pode parar, e acaba em %s', c ->> 'ate_txt')
                            else format('o prazo dele acabou em %s, e ele pode parar a qualquer hora', c ->> 'ate_txt') end);
  else
    v_texto := format('O login de %s contas está perto de acabar. Entre de novo nelas, em Contas. Quando cada uma pode parar:', v_n);
    for c in select value from jsonb_array_elements(v_todas) loop
      v_linha := E'\n' || (c ->> 'email') || ': ' ||
        case c ->> 'situacao' when 'antes' then format('a partir de %s', c ->> 'desde_txt')
                              when 'ja' then format('já pode parar (acaba em %s)', c ->> 'ate_txt')
                              else format('a qualquer hora (o prazo acabou em %s)', c ->> 'ate_txt') end;
      exit when jsonb_array_length(v_contas) >= 8 or length(v_texto) + length(v_linha) > 480;
      v_texto := v_texto || v_linha;
      v_contas := v_contas || c;
    end loop;
    if jsonb_array_length(v_contas) < v_n then
      v_texto := v_texto || format(E'\ne mais %s', v_n - jsonb_array_length(v_contas));
    end if;
  end if;
  -- `contas`, e não `conta`: há avisos que contam os eventos de uma conta por esse campo
  perform public.rvz_evento('alerta', v_texto, jsonb_build_object('motivo', 'login_vence', 'total', v_n, 'contas', v_contas));
  return 1;
end $$;
revoke all on function public.rvz_vigiar_login_vence() from public, anon, authenticated;

-- O corpo da 0072, com mais um passo no fim.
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
  begin
    n := n + public.rvz_vigiar_fora_da_trilha();
  exception when others then
    perform public.rvz_erro_da_vigia('conversas fora da trilha', sqlerrm);
  end;
  begin
    n := n + public.rvz_vigiar_login_vence();
  exception when others then
    perform public.rvz_erro_da_vigia('login perto de vencer', sqlerrm);
  end;
  return n;
end $$;
