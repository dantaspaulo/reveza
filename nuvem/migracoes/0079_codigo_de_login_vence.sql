-- Reveza AI · 0079 · o pedido com código de login vence na nuvem (0.34.5).
-- reaplicável: só funções (create or replace), e o que vence de novo já estava vencido.
--
-- O pedido que o computador não pega em 2 minutos já não vale (agente_reservar_comando). A vigia, que roda de 2 em 2 minutos sem
-- depender de computador nenhum, passa a marcar como vencidos os que levam código, e o gatilho da 0011 tira o código da linha. Desde a
-- 0.34.5 ele já vem cifrado para o computador que abriu o login (docs/ARQUITETURA.md, seção 8); isto vale também com um painel ou um
-- computador de antes. Os outros pedidos seguem como estavam: quem os vence é a busca do computador.

create or replace function public.rvz_vencer_codigos() returns void
language sql security definer set search_path = public, pg_temp as $$
  -- a linha que o computador está pegando agora fica com ele: a vigia não espera
  update public.comandos set estado = 'expirado'
   where id in (select id from public.comandos
                 where estado = 'pendente' and corpo ? 'codigo' and criado_em < now() - interval '2 minutes'
                   for update skip locked)
$$;
revoke all on function public.rvz_vencer_codigos() from public, anon, authenticated;
select public.rvz_vencer_codigos();

-- O corpo da 0078, com um passo depois dos outros.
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
  -- por último: o que ele marca fica preso até a função acabar, e a busca do computador (agente_ola) espera por essas linhas
  begin
    perform public.rvz_vencer_codigos();
  exception when others then
    perform public.rvz_erro_da_vigia('código de login vencido', sqlerrm);
  end;
  return n;
end $$;
