-- Reveza AI · 0075 · a ordem da escolha garantida e apagar projeto sem perder sessão que abre na hora (0.31.0).
-- reaplicável: sim (só funções, com create or replace; nenhuma tabela nem configuração muda).
--
-- rvz_escolher: o corpo da 0066. As duas consultas que juntam a lista (já em ordem) com a contas liam a primeira linha
-- da junção sem dizer a ordem. O Postgres não promete a ordem da lista depois de uma junção: com outro plano, sairia
-- uma conta livre que não é a melhor. Agora a posição na lista vai junto (with ordinality) e a escolha é por ela. Quem
-- fica com qual conta não muda: é a regra de sempre, garantida. A rvz_escolher_trilha e a rvz_escolher_sombra leem uma
-- lista só, sem junção, e seguem como estão.
--
-- painel_empresa_apagar: o corpo da 0041, com as frases que a 0046 trocou. Agora ela tranca o projeto (e os de dentro)
-- antes de olhar se há sessão na trilha dele. Sem a tranca, uma sessão que abrisse entre a conferência e o apagar perdia
-- a trilha pela cascata. Quem abre a trilha guarda uma linha que aponta para o projeto, e para isso o Postgres pede a
-- linha do projeto: ou ela entra antes e o apagar recusa, ou espera e já não acha o projeto.

create or replace function public.rvz_escolher(p_pc uuid, p_atual numeric, p_ate numeric,
                                               p_provedor text default 'claude') returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_gatilho numeric := least(p_ate, case when public.rvz_cfg('modo', '"limiar"') #>> '{}' = 'limite' then 100
                                         else (public.rvz_cfg('troca', '95') #>> '{}')::numeric end);
  -- 0.27.0: o socorro (passo 4) só aceita conta com 5 pontos de folga (a FOLGA_DO_SOCORRO do agente)
  v_socorro numeric := least(p_ate, 95);
  v uuid;
begin
  -- 1. a livre de sempre (abaixo do aviso), sem as de reserva
  select k.conta_id into v
    from public.rvz_candidatas(p_pc, 'preferencia', p_provedor) with ordinality as k(conta_id, efetivo, ordem)
    join public.contas c on c.id = k.conta_id
   where not c.reserva order by k.ordem limit 1;
  if v is not null then return v; end if;
  -- 2. abaixo do gatilho, sem as de reserva: a com mais folga
  select s.conta_id into v
    from public.rvz_socorro(p_pc, v_gatilho, p_provedor) with ordinality as s(conta_id, efetivo, ordem)
    join public.contas c on c.id = s.conta_id
   where not c.reserva and (p_atual is null or s.efetivo < p_atual) order by s.ordem limit 1;
  if v is not null then return v; end if;
  -- 3. as de reserva, na mesma ordem
  select k.conta_id into v from public.rvz_candidatas(p_pc, 'preferencia', p_provedor) k limit 1;
  if v is not null then return v; end if;
  select s.conta_id into v from public.rvz_socorro(p_pc, v_gatilho, p_provedor) s
   where p_atual is null or s.efetivo < p_atual limit 1;
  if v is not null then return v; end if;
  -- 4. a em uso não serve mais (cheia, pausada, sem login): a com mais folga, com 5 pontos até 100% (0.27.0)
  if v_socorro > v_gatilho then
    select s.conta_id into v from public.rvz_socorro(p_pc, v_socorro, p_provedor) s
     where p_atual is null or s.efetivo < p_atual limit 1;
  end if;
  return v;
end $$;

create or replace function public.painel_empresa_apagar(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome text;
  v_pai uuid;
begin
  perform public.rvz_exigir_admin();
  -- antes de conferir: a linha tranca quem estiver abrindo uma trilha neste projeto ou num de dentro (0.31.0)
  perform 1 from public.empresas e where e.id = p_id or e.pai = p_id order by e.id for update;
  if exists (select 1 from public.atribuicao_trilhas t join public.empresas e on e.id = t.empresa_id
              where e.id = p_id or e.pai = p_id) then
    return jsonb_build_object('ok', false, 'erro',
      'há sessões abertas na trilha deste projeto ou de um subprojeto dele: desligue e espere as sessões terminarem');
  end if;
  delete from public.empresas where id = p_id returning nome, pai into v_nome, v_pai;
  if v_nome is null then raise exception 'projeto desconhecido'; end if;
  perform public.rvz_auditar(case when v_pai is null then 'empresa_apagar' else 'projeto_apagar' end, p_id::text,
                             jsonb_build_object('nome', v_nome));
  return jsonb_build_object('ok', true);
end $$;
