-- Reveza AI · 0074 · o computador manda o uso dos outros assistentes, e o painel lê o uso do período numa chamada só.
-- reaplicável: sim (só funções, com create or replace).
--
-- agente_relatar_uso_provedores: como a agente_relatar_tokens (0037), com o valor absoluto de cada hora (reenviar não
-- soma) e as linhas de mesma chave do lote somadas. Linha do claude, provedor estranho, número negativo ou hora fora da
-- janela fica de fora sem derrubar o lote.
--
-- painel_uso: o uso do período (uso_tokens, como "claude", e uso_provedores) numa resposta só, em listas de valores na
-- ordem de `colunas` (a metade do tamanho de objetos com nome). Antes o painel lia a uso_tokens de 1.000 em 1.000 linhas;
-- em 90 dias eram 32 pedidos, um depois do outro, e um que passasse de 8 s derrubava a leitura inteira. O painel de
-- antes segue lendo as tabelas direto (nada mudou nelas). Para desfazer: o painel volta a ler as tabelas sozinho quando
-- a função não existe.

create or replace function public.agente_relatar_uso_provedores(p_linhas jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
begin
  if jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) > 1000 then raise exception 'linhas inválidas'; end if;
  insert into public.uso_provedores (hora, computador_id, provedor, projeto, pasta, modelo, respostas, entrada, saida,
                                     cache_escrita, cache_leitura, usd)
  select x.hora, v_pc, x.provedor, x.projeto, x.pasta, x.modelo, sum(x.respostas)::int, sum(x.entrada)::bigint,
         sum(x.saida)::bigint, sum(x.cache_escrita)::bigint, sum(x.cache_leitura)::bigint, sum(x.usd)
    from (select date_trunc('hour', (l ->> 'hora')::timestamptz) as hora,
                 coalesce(l ->> 'provedor', '') as provedor,
                 left(replace(coalesce(l ->> 'projeto', ''), '/', ''), 120) as projeto,
                 public.rvz_pasta(l ->> 'pasta') as pasta,
                 left(nullif(btrim(coalesce(l ->> 'modelo', '')), ''), 80) as modelo,
                 coalesce((l ->> 'respostas')::int, 0) as respostas, coalesce((l ->> 'entrada')::bigint, 0) as entrada,
                 coalesce((l ->> 'saida')::bigint, 0) as saida, coalesce((l ->> 'cache_escrita')::bigint, 0) as cache_escrita,
                 coalesce((l ->> 'cache_leitura')::bigint, 0) as cache_leitura, coalesce((l ->> 'usd')::numeric, 0) as usd
            from jsonb_array_elements(p_linhas) l
           where jsonb_typeof(l) = 'object'
             and (l ->> 'hora')::timestamptz between now() - interval '400 days' and now() + interval '1 hour') x
   where x.provedor ~ '^[a-z][a-z0-9]{1,19}$' and x.provedor <> 'claude' and x.modelo is not null
     and x.respostas >= 0 and x.entrada >= 0 and x.saida >= 0 and x.cache_escrita >= 0 and x.cache_leitura >= 0
     and x.usd >= 0
   group by x.hora, x.provedor, x.projeto, x.pasta, x.modelo
  on conflict (hora, computador_id, provedor, projeto, pasta, modelo)
  do update set respostas = excluded.respostas, entrada = excluded.entrada, saida = excluded.saida,
                cache_escrita = excluded.cache_escrita, cache_leitura = excluded.cache_leitura, usd = excluded.usd;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.painel_uso(p_de timestamptz, p_ate timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.rvz_eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > interval '400 days' then
    raise exception 'período inválido' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'versao', 1,
    'colunas', jsonb_build_array('hora', 'conta_id', 'computador_id', 'projeto', 'pasta', 'modelo', 'respostas', 'entrada',
                                 'saida', 'cache_escrita', 'cache_leitura', 'usd', 'agentes', 'provedor'),
    'linhas', coalesce((
      select jsonb_agg(l)
        from (select jsonb_build_array(t.hora, t.conta_id, t.computador_id, t.projeto, t.pasta, t.modelo, t.respostas,
                                       t.entrada, t.saida, t.cache_escrita, t.cache_leitura, t.usd, t.agentes, 'claude') l
                from public.uso_tokens t
               where t.hora >= p_de and t.hora < p_ate
              union all
              select jsonb_build_array(o.hora, null, o.computador_id, o.projeto, o.pasta, o.modelo, o.respostas, o.entrada,
                                       o.saida, o.cache_escrita, o.cache_leitura, o.usd, 0, o.provedor)
                from public.uso_provedores o
               where o.hora >= p_de and o.hora < p_ate) x), '[]'::jsonb));
end $$;
