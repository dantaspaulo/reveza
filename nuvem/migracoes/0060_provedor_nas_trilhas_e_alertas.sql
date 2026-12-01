-- Reveza AI · 0060 · o segundo provedor nas trilhas, na sombra, nos avisos de folga e de uso estranho e no estado
-- pela API.
-- reaplicável: sim (só funções; nada muda em tabela nem na configuração).
--
-- Na revisão do PR do agy (0.25.0), cinco funções que leem a tabela de contas para o Claude não olhavam o
-- provedor. O corpo de cada uma é o da migração citada (lançada, não muda), com o provedor no lugar certo.

-- rvz_candidatas_trilha (corpo da 0051): a trilha é das sessões do Claude de um projeto; a conta do agy marcada no projeto ou
-- livre no transbordo era escolhida para elas.
create or replace function public.rvz_candidatas_trilha(p_pc uuid, p_emp uuid, p_teto numeric, p_transbordo boolean)
returns table (conta_id uuid, efetivo numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, public.rvz_pct_efetivo(c.id)
    from public.contas c
   where c.provedor = 'claude'
     and not c.pausada and not c.precisa_login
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

-- rvz_candidatas_sombra (corpo da 0051): o ensaio do projeto em sombra mostra o que a trilha escolheria: o mesmo filtro dela.
create or replace function public.rvz_candidatas_sombra(p_pc uuid, p_emp uuid, p_teto numeric, p_transbordo boolean)
returns table (conta_id uuid, efetivo numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, public.rvz_pct_efetivo(c.id)
    from public.contas c
   where c.provedor = 'claude'
     and not c.pausada and not c.precisa_login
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

-- rvz_folga_contas (corpo da 0032): a folga (e o aviso "folga acabando") é das contas do Claude: a do agy com folga escondia a falta delas.
create or replace function public.rvz_folga_contas()
returns table (conta_id uuid, email text, efetivo numeric, com_folga boolean, libera_em timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  with aviso as (select (public.rvz_cfg('aviso', '90') #>> '{}')::numeric as v),
  base as (
    select c.id, c.email, c.teto_semana, c.agenda, public.rvz_pct_efetivo(c.id) as ef,
           (select j.pct from public.uso_janelas j
             where j.conta_id = c.id and j.tipo = 'seven_day' and (j.reset_em is null or j.reset_em > now())) as semana
      from public.contas c
     where c.provedor = 'claude' and not c.pausada and not c.precisa_login and c.sai_em is null
       and exists (select 1 from public.cofre k where k.conta_id = c.id)
  )
  select b.id, b.email, b.ef,
         (b.ef is null or b.ef < a.v) and public.rvz_agenda_permite(b.agenda)
           and (b.teto_semana is null or coalesce(b.semana, 0) < b.teto_semana),
         (select max(j.reset_em) from public.uso_janelas j
           where j.conta_id = b.id and j.reset_em > now() and j.pct is not null
             and ((j.tipo in ('five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet') and j.pct >= a.v)
                  or (j.tipo = 'seven_day' and b.teto_semana is not null and j.pct >= b.teto_semana)))
    from base b cross join aviso a
$$;

-- rvz_vigiar_uso_estranho (corpo da 0054): a conta do agy não tem resposta pelo Reveza (o agente só conta as do Claude): toda subida dela virava aviso.
create or replace function public.rvz_vigiar_uso_estranho() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_h timestamptz := date_trunc('hour', now()) - interval '2 hours';
  v_fuso text := coalesce(public.rvz_cfg('fuso', '"America/Sao_Paulo"') #>> '{}', 'UTC');
  v_de text;
  v_ate text;
  r record;
  n int := 0;
begin
  if exists (select 1 from public.computadores
              where not revogado and sistema <> 'pendente' and visto_em >= v_h - interval '1 hour'
                and visto_em < v_h + interval '2 hours') then
    return 0;
  end if;
  v_de := to_char((v_h - interval '1 hour') at time zone v_fuso, 'DD/MM HH24:MI');
  v_ate := to_char((v_h + interval '1 hour') at time zone v_fuso, 'DD/MM HH24:MI');
  for r in
    with pontos as (
      select h.conta_id, h.em, h.p5,
             lag(h.p5) over w as antes, lead(h.p5) over w as depois
        from public.uso_historico h
       where h.em >= v_h - interval '2 hours' and h.em < v_h + interval '2 hours' and h.p5 is not null
      window w as (partition by h.conta_id order by h.em)
    ),
    limpos as (
      select p.conta_id, p.p5, p.em >= v_h as em_h
        from pontos p
       where p.em >= v_h - interval '1 hour' and p.em < v_h + interval '1 hour'
         and not (p.p5 > coalesce(greatest(p.antes, p.depois), p.p5) + 5
                  or p.p5 < coalesce(least(p.antes, p.depois), p.p5) - 5)
    ),
    por_hora as (
      select l.conta_id,
             percentile_cont(0.5) within group (order by l.p5) filter (where not l.em_h) as m_antes,
             count(*) filter (where not l.em_h) as n_antes,
             percentile_cont(0.5) within group (order by l.p5) filter (where l.em_h) as m_h,
             count(*) filter (where l.em_h) as n_h
        from limpos l
       group by l.conta_id
    )
    select c.id, c.email, round((ph.m_h - ph.m_antes)::numeric)::int as pontos
      from por_hora ph
      join public.contas c on c.id = ph.conta_id
     where c.sai_em is null and c.provedor = 'claude'
       and ph.n_antes >= 3 and ph.n_h >= 3
       and ph.m_h - ph.m_antes >= 10
       and not exists (select 1 from public.uso_tokens t
                        where t.conta_id = c.id and t.respostas > 0
                          and t.hora >= v_h - interval '1 hour' and t.hora < v_h + interval '2 hours')
       and not exists (select 1 from public.eventos e
                        where e.tipo = 'alerta' and e.dados ->> 'motivo' = 'uso_estranho'
                          and e.dados ->> 'conta' = c.id::text and e.em > now() - interval '24 hours')
     order by c.email
  loop
    perform public.rvz_evento('alerta',
      format('A conta %s subiu %s pontos na janela de 5 h entre %s e %s sem nenhuma resposta pelo Reveza. Pode ser uso fora do Reveza (site, aplicativo ou outro computador sem ele).',
             r.email, r.pontos, v_de, v_ate),
      jsonb_build_object('motivo', 'uso_estranho', 'conta', r.id, 'email', r.email, 'pontos', r.pontos,
                         'de', v_h - interval '1 hour', 'ate', v_h + interval '1 hour', 'de_txt', v_de, 'ate_txt', v_ate));
    n := n + 1;
  end loop;
  return n;
end $$;

-- api_estado (corpo da 0006): com o agy, o computador pode ter uma conta de cada provedor, e a busca da conta
-- dele (que esperava uma linha só) dava erro e derrubava o estado inteiro pela API. Agora `conta` é a do Claude, como
-- antes, `conta_agy` é a do agy, e cada conta diz o provedor.
create or replace function public.api_estado(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if coalesce((select papel::text from public.membros where user_id = p_user), '') not in ('admin', 'leitura') then
    raise exception 'sem acesso';
  end if;
  return jsonb_build_object(
    'config', (select jsonb_object_agg(chave, valor) from public.config where chave not in ('alertas_ate')),
    'computadores', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'visto_em', c.visto_em,
                       'conta', (select co.email from public.atribuicao a join public.contas co on co.id = a.conta_id where a.computador_id = c.id and a.provedor = 'claude'),
                       'conta_agy', (select co.email from public.atribuicao a join public.contas co on co.id = a.conta_id
                                      where a.computador_id = c.id and a.provedor = 'agy'))), '[]')
                       from public.computadores c where not c.revogado),
    'contas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'email', c.email, 'provedor', c.provedor, 'pausada', c.pausada,
                 'pct', public.rvz_pct_efetivo(c.id),
                 'janelas', (select coalesce(jsonb_agg(jsonb_build_object('tipo', j.tipo, 'pct', j.pct, 'reset_em', j.reset_em)), '[]')
                               from public.uso_janelas j where j.conta_id = c.id)) order by c.email), '[]')
               from public.contas c),
    'resumo_dia', public.resumo_dia());
end $$;
