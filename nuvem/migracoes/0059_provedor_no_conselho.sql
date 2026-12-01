-- Reveza AI · 0059 · o conselheiro de contas (0053) com o segundo provedor: só contas e faltas do Claude.
-- reaplicável: só uma função de leitura (create or replace); nada muda em tabela nem na configuração.
--
-- O conselho é por plano do Claude: a conta do agy (0056) não tem plano nem nível, e a falta de conta do agy (o alerta
-- `sem_livre` com `provedor` = 'agy', 0057) não é falta de conta do Claude. O corpo é o da 0053 (lançada, não muda)
-- com dois filtros: as contas lidas são as do Claude, e o alerta sem provedor é do Claude (o de sempre).

create or replace function public.painel_conselho_contas(p_desde timestamptz) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with janela as (
    select now() as agora,
           greatest(coalesce(p_desde, now() - interval '28 days'), now() - interval '42 days') as desde,
           public.rvz_eh_membro() as membro
  ),
  pontos as (
    select x.*
      from janela j
      join public.contas c on j.membro and c.provedor = 'claude'
     cross join lateral (
       select h.conta_id, h.em, h.p5, h.p7,
              lag(h.p7) over w as p7_antes, lead(h.p7) over w as p7_depois,
              lag(h.p5) over w as p5_antes, lead(h.p5) over w as p5_depois
         from public.uso_historico h
        where h.conta_id = c.id and h.em >= j.desde and h.em <= j.agora and h.p7 is not null
       window w as (order by h.em)) x
  ),
  marcados as (
    select p.conta_id, p.em, p.p5, p.p7,
           not (p.p7 > coalesce(greatest(p.p7_antes, p.p7_depois), p.p7) + 5
                or p.p7 < coalesce(least(p.p7_antes, p.p7_depois), p.p7) - 5) as limpo,
           p.p5 is not null
             and not (p.p5 > coalesce(greatest(p.p5_antes, p.p5_depois), p.p5) + 5
                      or p.p5 < coalesce(least(p.p5_antes, p.p5_depois), p.p5) - 5) as p5_limpo
      from pontos p
  ),
  limpos as (
    select m.conta_id, m.em, m.p7,
           lag(m.em) over w as em_antes,
           lag(m.p7) over w as p7_antes,
           max(m.p7) over (w rows between 6 preceding and 1 preceding) as antes6,
           max(m.p7) over (w rows between current row and 6 following) as depois7
      from marcados m
     where m.limpo
    window w as (partition by m.conta_id order by m.em)
  ),
  caidas as (
    select l.*, coalesce(l.antes6 - l.depois7 >= greatest(3, l.antes6 / 2), false) as cai
      from limpos l
  ),
  quedas as (
    select c.*, c.cai and not coalesce(lag(c.cai) over (partition by c.conta_id order by c.em), false) as queda
      from caidas c
  ),
  so_quedas as materialized (
    select q.conta_id, q.em from quedas q where q.queda
  ),
  ancoras as (
    select u.conta_id, u.reset_em + make_interval(days => 7 * k) as em
      from janela j
      join public.uso_janelas u on j.membro and u.tipo = 'seven_day' and u.reset_em is not null
     cross join lateral generate_series(ceil(extract(epoch from j.desde - u.reset_em) / 604800)::int,
                                        floor(extract(epoch from j.agora - u.reset_em) / 604800)::int) k
  ),
  cortes_ancora as materialized (
    select distinct q.conta_id, q.em
      from ancoras a
      join quedas q on q.conta_id = a.conta_id and q.em_antes < a.em and q.em >= a.em
     where not (q.p7_antes >= 3 and q.p7 > q.p7_antes / 2)
       and not exists (select 1 from so_quedas z
                        where z.conta_id = a.conta_id
                          and z.em between a.em - interval '12 hours' and a.em + interval '12 hours')
  ),
  viradas as (
    select q.conta_id, q.em,
           case when q.em_antes is null then 'inicio'
                when q.queda then 'queda'
                when x.em is not null then 'ancora'
                when q.em - q.em_antes > interval '24 hours' then 'buraco'
           end as corte
      from quedas q
      left join cortes_ancora x on x.conta_id = q.conta_id and x.em = q.em
  ),
  numerados as (
    select m.*, v.corte,
           greatest(count(v.corte) over (partition by m.conta_id order by m.em), 1) as ciclo
      from marcados m
      left join viradas v on v.conta_id = m.conta_id and v.em = m.em
  ),
  ciclos as (
    select n.conta_id, n.ciclo,
           coalesce(min(n.em) filter (where n.limpo), min(n.em)) as inicio,
           coalesce(max(n.em) filter (where n.limpo), max(n.em)) as fim,
           max(n.p7) filter (where n.limpo) as pico,
           count(*) filter (where n.limpo) as pontos,
           count(*) filter (where not n.limpo) as ruido,
           count(distinct date_trunc('hour', n.em at time zone 'UTC'))
             filter (where n.limpo and n.p7 >= coalesce(c.teto_semana, 100) - 5) as horas_no_limite,
           count(distinct date_trunc('hour', n.em at time zone 'UTC'))
             filter (where n.limpo and n.p5_limpo and n.p5 >= 95) as horas_5h_no_limite,
           max(n.corte) as corte
      from numerados n
      join public.contas c on c.id = n.conta_id
     group by n.conta_id, n.ciclo
  ),
  finais as (
    select c.*, c.ciclo = max(c.ciclo) over (partition by c.conta_id) as aberto
      from ciclos c
  ),
  faltas as (
    select date_trunc('hour', e.em at time zone 'UTC') at time zone 'UTC' as hora,
           count(*) filter (where e.dados ->> 'motivo' = 'sem_livre') as sem_livre,
           count(*) filter (where e.dados ->> 'motivo' = 'trilha_sem_conta') as trilha_sem_conta
      from public.eventos e, janela j
     where j.membro and e.tipo = 'alerta' and e.dados ->> 'motivo' in ('sem_livre', 'trilha_sem_conta')
       and coalesce(e.dados ->> 'provedor', 'claude') = 'claude'
       and e.em >= j.desde and e.em <= j.agora
     group by 1
  )
  select jsonb_build_object(
    'desde', j.desde,
    'agora', j.agora,
    'ciclos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'conta_id', c.conta_id, 'inicio', c.inicio, 'fim', c.fim, 'pico', c.pico, 'pontos', c.pontos,
               'ruido', c.ruido, 'horas_no_limite', c.horas_no_limite, 'horas_5h_no_limite', c.horas_5h_no_limite,
               'corte', c.corte, 'aberto', c.aberto)
             order by c.conta_id, c.ciclo)
        from finais c), '[]'::jsonb),
    'faltas', coalesce((
      select jsonb_agg(jsonb_build_object('hora', f.hora, 'sem_livre', f.sem_livre,
                                          'trilha_sem_conta', f.trilha_sem_conta) order by f.hora)
        from faltas f), '[]'::jsonb),
    'remocoes', coalesce((
      select jsonb_agg(r.removida_em order by r.removida_em)
        from public.contas_removidas r
       where j.membro and r.removida_em >= j.desde and r.removida_em <= j.agora), '[]'::jsonb)
  )
  from janela j
$$;
