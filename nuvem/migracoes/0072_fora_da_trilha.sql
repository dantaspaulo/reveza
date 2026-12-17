-- Reveza AI · 0072 · avisa quando as conversas de um projeto rodam na conta do computador, fora da trilha dele.
-- reaplicável: sim (só funções, com create or replace).
--
-- O projeto separado só vale para o programa que abre o assistente pelo lançador. Quando o computador reinicia e esse
-- programa abre antes da configuração dele, ou quando ele já estava aberto antes de o projeto ser ligado, as conversas
-- do projeto rodam na conta do computador, calado: as contas do projeto ficam paradas e as gerais acabam antes. Agora a
-- nuvem percebe isso pelo que as conversas gastam (rvz_fora_da_trilha, 0070) e avisa, com o que fazer.
--
-- Um aviso por projeto e computador a cada 6 horas, e nenhum nos 30 minutos depois de uma mudança no cadastro dos
-- projetos (as conversas abertas antes dela ainda estão na conta de antes, e a pessoa está mexendo nele). Nada muda na escolha da
-- conta. O aviso chega aos canais de quem assina a falta de conta (`sem_livre`), porque é uma causa dela: a função de
-- alertas faz isso, sem evento novo na lista dos canais. Para desfazer: o corpo da vigiar da 0055 numa migração nova.

create or replace function public.rvz_vigiar_fora_da_trilha() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pc record;
  f record;
  n int := 0;
begin
  if exists (select 1 from public.auditoria a
              where a.em > now() - interval '30 minutes'
                and a.acao in ('unidade', 'empresa', 'projeto', 'empresa_apagar', 'projeto_apagar', 'pasta_empresa',
                               'pasta_empresa_apagar', 'conta_empresas')) then
    return 0;
  end if;
  for pc in select q.id, q.nome from public.computadores q
             where not q.revogado and q.visto_em > now() - interval '3 minutes' order by q.nome loop
    for f in select * from public.rvz_fora_da_trilha(pc.id) loop
      continue when exists (select 1 from public.eventos e
                             where e.tipo = 'alerta' and e.dados ->> 'motivo' = 'fora_da_trilha'
                               and e.dados ->> 'computador' = pc.id::text and e.dados ->> 'empresa' = f.empresa_id::text
                               and e.em > now() - interval '6 hours');
      perform public.rvz_evento('alerta',
        format('As conversas de %s no computador %s estão na conta do computador, e não na do projeto: o programa em que elas rodam abriu sem o lançador do Reveza. Feche e abra de novo esse programa.',
               f.nome, pc.nome),
        jsonb_build_object('motivo', 'fora_da_trilha', 'computador', pc.id, 'empresa', f.empresa_id, 'projeto', f.nome,
                           'conversas', f.conversas));
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.rvz_vigiar_fora_da_trilha() from public, anon, authenticated;

-- O corpo da 0055, com mais um passo no fim.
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
  return n;
end $$;
