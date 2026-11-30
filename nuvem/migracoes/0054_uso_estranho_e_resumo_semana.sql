-- Reveza AI · 0054 · o aviso de uso estranho (a conta gasta sem resposta do Reveza) e o resumo da semana.
-- reaplicável: a restrição dos eventos é recriada com a lista completa e as funções são create or replace; nada muda em
-- tabela, em canal ou na configuração.
--
-- Os dois só avisam: nada troca conta, segura sessão ou apaga dado. Canal e webhook antigos não ganham os eventos novos
-- sozinhos; quem quiser marca no painel (Alertas e Integrações).
--
-- Uso estranho (docs/ARQUITETURA.md, seção 9, item 13): a vigia (de 2 em 2 min) olha a hora H que terminou há mais de
-- 1 h (H = a hora cheia de agora menos 2 h). Por conta que não está saindo, avisa quando a mediana das leituras limpas
-- da janela de 5 h em H passou 10 pontos ou mais da mediana em H-1, sem nenhuma resposta do Reveza nessa conta em H-1,
-- H e H+1. Leitura limpa é a da 0053: não destoa 5 pontos dos dois vizinhos; a leitura velha alternando com a
-- verdadeira (0 e 100 se revezando) não move a mediana. Cada hora precisa de 3 leituras limpas ou mais.
-- O uso de um computador que ainda não deu notícia pode chegar depois: enquanto algum computador (não revogado, já
-- registrado) que deu notícia dentro da janela (de H-1 em diante) não deu notícia depois do fim de H+1, a hora não é
-- julgada. O que parou antes de H-1 não tem uso da janela a mandar: um notebook fechado por dias não desliga o aviso
-- das outras contas (revisão da 0.24.0). Um aviso por conta a cada 24 h. Medido em 30/11/2026 numa instalação real: 5 avisos em 28 dias, 4 contas.
--
-- Resumo da semana (item 10): custo dos últimos 7 dias e dos 7 anteriores, trocas, os 5 projetos que mais custaram e
-- os avisos da semana por motivo. Só o serviço lê (a Edge Function de alertas, às segundas, para os canais que marcaram
-- `resumo_semana`).

alter table public.alertas drop constraint if exists alertas_eventos_check;
alter table public.alertas add constraint alertas_eventos_check check (eventos <@ array['sem_livre', 'precisa_login',
  'computador_parado', 'login_vence', 'resumo_dia', 'troca', 'limite', 'atualizacao_falhou', 'troca_falhou',
  'folga_acabando', 'uso_estranho', 'resumo_semana']);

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
     where c.sai_em is null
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

-- O corpo da 0034, mais o passo do uso estranho (à parte, como os outros).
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
  return n;
end $$;

create or replace function public.resumo_semana() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with lim as (select now() - interval '7 days' as ini, now() - interval '14 days' as ini_antes)
  select jsonb_build_object(
    'de', (select ini from lim),
    'ate', now(),
    'usd', coalesce((select round(sum(usd), 2) from public.uso_tokens where hora >= (select ini from lim)), 0),
    'usd_antes', coalesce((select round(sum(usd), 2) from public.uso_tokens
                            where hora >= (select ini_antes from lim) and hora < (select ini from lim)), 0),
    'trocas', (select count(*) from public.eventos where tipo = 'troca' and em >= (select ini from lim)),
    'projetos', (select coalesce(jsonb_agg(jsonb_build_object('projeto', p.projeto, 'usd', p.usd) order by p.usd desc, p.projeto), '[]')
                   from (select coalesce(projeto, '') as projeto, round(sum(usd), 2) as usd
                           from public.uso_tokens where hora >= (select ini from lim)
                          group by 1 order by 2 desc, 1 limit 5) p),
    'avisos', (select coalesce(jsonb_object_agg(a.motivo, a.n), '{}')
                 from (select dados ->> 'motivo' as motivo, count(*) as n
                         from public.eventos
                        where tipo = 'alerta' and em >= (select ini from lim) and dados ->> 'motivo' is not null
                        group by 1) a))
$$;
