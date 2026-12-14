-- Reveza AI · 0066 · a troca de socorro só vai para conta com 5 pontos de folga.
-- reaplicável: sim (só funções, create or replace; nada muda em tabela nem na configuração).
--
-- A escolha de destino tem três opções: a livre de sempre (abaixo do aviso), a com mais folga abaixo do gatilho e,
-- quando a conta em uso não serve mais (cheia, pausada ou sem login), a com mais folga abaixo de 100%. Na terceira,
-- uma conta com 1 ponto de folga passava: com o gatilho em 99, um computador trocou a conta cheia por uma em 99%, que
-- encheu em 1 minuto, e de novo por outra em 99%; cada troca cortou sessões (registro de 14/12/2026). Agora a terceira
-- opção só aceita conta abaixo de 95% (5 pontos de folga, o mesmo número do agente, `FOLGA_DO_SOCORRO`); sem nenhuma,
-- a conta fica e a nuvem avisa que não há conta livre, como já acontecia sem candidata. A primeira e a segunda opções
-- não mudam (com o gatilho em 95 ou mais, a terceira deixa de acrescentar conta).
--
-- Os corpos são os mais novos de cada função, com só o teto do socorro trocado: rvz_escolher (0057), a escolha da
-- trilha de projeto, rvz_escolher_trilha (0039), e a da sombra dela, rvz_escolher_sombra (0041), que repete a da trilha
-- no modo de teste. As três têm a mesma assinatura: create or replace mantém as permissões.
-- Para desfazer: reaplicar os corpos da 0057, 0039 e 0041 numa migração nova (migração lançada não muda).

-- O corpo da 0057, com o socorro até 95%.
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
  -- 4. a em uso não serve mais (cheia, pausada, sem login): a com mais folga, com 5 pontos até 100% (0.27.0)
  if v_socorro > v_gatilho then
    select s.conta_id into v from public.rvz_socorro(p_pc, v_socorro, p_provedor) s
     where p_atual is null or s.efetivo < p_atual limit 1;
  end if;
  return v;
end $$;

-- O corpo da 0039, com o socorro até 95%.
create or replace function public.rvz_escolher_trilha(p_pc uuid, p_emp uuid, p_atual numeric, p_ate numeric,
                                                      p_nova boolean default false) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_aviso numeric := (public.rvz_cfg('aviso', '90') #>> '{}')::numeric;
  v_gatilho numeric := least(p_ate, case when public.rvz_cfg('modo', '"limiar"') #>> '{}' = 'limite' then 100
                                         else (public.rvz_cfg('troca', '95') #>> '{}')::numeric end);
  -- 0.27.0: o socorro só aceita conta com 5 pontos de folga (a FOLGA_DO_SOCORRO do agente)
  v_socorro numeric := least(p_ate, 95);
  v uuid;
  v_t boolean;
begin
  -- 1. as da empresa e depois o transbordo: a livre (abaixo do aviso) e, sem ela, abaixo do gatilho com menos uso
  foreach v_t in array array[false, true] loop
    select k.conta_id into v from public.rvz_candidatas_trilha(p_pc, p_emp, v_aviso, v_t) k limit 1;
    if v is not null then return v; end if;
    select k.conta_id into v from public.rvz_candidatas_trilha(p_pc, p_emp, v_gatilho, v_t) k
     where p_atual is null or k.efetivo < p_atual limit 1;
    if v is not null then return v; end if;
  end loop;
  -- 2. a em uso não serve mais: a com 5 pontos de folga até 100% (0.27.0), da empresa antes
  if v_socorro > v_gatilho then
    foreach v_t in array array[false, true] loop
      select k.conta_id into v from public.rvz_candidatas_trilha(p_pc, p_emp, v_socorro, v_t) k
       where p_atual is null or k.efetivo < p_atual limit 1;
      if v is not null then return v; end if;
    end loop;
  end if;
  -- 3. trilha sem conta: a da empresa menos usada, mesmo cheia
  if p_nova then
    select k.conta_id into v from public.rvz_candidatas_trilha(p_pc, p_emp, null, false) k limit 1;
  end if;
  return v;
end $$;

-- O corpo da 0041, com o socorro até 95%.
create or replace function public.rvz_escolher_sombra(p_pc uuid, p_emp uuid, p_atual numeric, p_ate numeric,
                                                      p_nova boolean default false) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_aviso numeric := (public.rvz_cfg('aviso', '90') #>> '{}')::numeric;
  v_gatilho numeric := least(p_ate, case when public.rvz_cfg('modo', '"limiar"') #>> '{}' = 'limite' then 100
                                         else (public.rvz_cfg('troca', '95') #>> '{}')::numeric end);
  -- 0.27.0: o socorro só aceita conta com 5 pontos de folga (a FOLGA_DO_SOCORRO do agente)
  v_socorro numeric := least(p_ate, 95);
  v uuid;
  v_t boolean;
begin
  foreach v_t in array array[false, true] loop
    select k.conta_id into v from public.rvz_candidatas_sombra(p_pc, p_emp, v_aviso, v_t) k limit 1;
    if v is not null then return v; end if;
    select k.conta_id into v from public.rvz_candidatas_sombra(p_pc, p_emp, v_gatilho, v_t) k
     where p_atual is null or k.efetivo < p_atual limit 1;
    if v is not null then return v; end if;
  end loop;
  if v_socorro > v_gatilho then
    foreach v_t in array array[false, true] loop
      select k.conta_id into v from public.rvz_candidatas_sombra(p_pc, p_emp, v_socorro, v_t) k
       where p_atual is null or k.efetivo < p_atual limit 1;
      if v is not null then return v; end if;
    end loop;
  end if;
  if p_nova then
    select k.conta_id into v from public.rvz_candidatas_sombra(p_pc, p_emp, null, false) k limit 1;
  end if;
  return v;
end $$;
