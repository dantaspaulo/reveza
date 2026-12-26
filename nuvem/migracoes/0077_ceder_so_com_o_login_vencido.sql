-- Reveza AI · 0077 · a conta de um computador fora do ar só sai depois que o login dele venceu (0.33.9).
-- reaplicável: sim (só uma função, com create or replace).
--
-- O defeito da 0076: sem notícia há 15 min, sem sessão nova há 60 e com a marca de pé, a nuvem lia "dorme". Um computador em
-- uso cujo serviço parou, ou que só perdeu o caminho até a nuvem, mostra a mesma coisa, e a conta saía da mão de quem trabalhava.
--
-- A prova de que ninguém a usa ali: com a marca de pé, as sessões do dono só têm o acesso do login que está no cofre, e o agente
-- dele não o renova sem a nuvem confirmar. Depois de `cofre.expira_em`, nem elas nem ele conseguem usá-la.
--
-- 1. Os 15 min depois do vencimento são da diferença entre os relógios: a hora é a do computador que renovou o login.
-- 2. Sem saber quando vence, não cede.
-- 3. A condição vale também sem a marca (`p_com_marca` falso): o aviso de que faltou a marca só sai quando faltou só ela.
-- 4. O preço: a conta de quem dorme sai, em geral, de 2 a 8 h depois da última notícia, e não mais de 15 a 60 min.
--
-- O resto é o corpo da 0076.

create or replace function public.rvz_pode_ceder_dormindo(p_doador uuid, p_conta_doador uuid, p_pc uuid, p_conta uuid,
                                                          p_com_marca boolean default true) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.rvz_ceder_dormindo_ligado() and exists (
    select 1 from public.atribuicao a
      join public.computadores q on q.id = a.computador_id
      join public.cofre k on k.conta_id = a.conta_id
     where a.computador_id = p_doador and a.provedor = 'claude' and a.conta_id = p_conta_doador
       and p_doador <> p_pc and p_conta_doador is distinct from p_conta
       and not q.revogado and q.visto_em < now() - interval '15 minutes'
       -- o login que as sessões dele têm: até vencer, ele pode estar em uso sem falar com a nuvem
       and k.expira_em < now() - interval '15 minutes'
       and not a.login_proprio
       and not (coalesce(a.motivo, '') = any(array['pedido pelo painel', 'pedido pela API'])
                and a.decidido_em > now() - interval '24 hours')
       -- a trava de projeto vence sozinha enquanto ele dorme: vale a que estava de pé na última notícia
       and not (cardinality(coalesce(a.segura_unidades, '{}')) > 0 and a.segura_ate > q.visto_em)
       -- a versão: quem voltou para uma de antes não baixa a marca que deixou de pé
       and (not p_com_marca or (public.rvz_versao_agente(q.versao) >= public.rvz_versao_agente('0.32.0')
                                and a.guardado_versao = k.versao))
       and not exists (select 1 from public.atribuicao o where o.conta_id = a.conta_id and o.computador_id <> p_doador)
       and not exists (select 1 from public.posse p where p.conta_id = a.conta_id and p.expira_em > now()
                        and p.computador_id <> p_pc)
       and not public.rvz_computador_ativo(p_doador, 60)
       and public.rvz_serve_dormindo(a.conta_id, p_pc, q.visto_em))
$$;
