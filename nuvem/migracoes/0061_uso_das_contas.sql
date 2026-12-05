-- Reveza AI · 0061 · a leitura de uso das contas que estão com outro computador, para o status de cada computador.
-- reaplicável: sim (só uma função de leitura, create or replace; nada muda em tabela nem na configuração).
--
-- Quem lê o uso de uma conta é o computador que tem a posse dela; os outros guardam a última leitura que eles mesmos
-- fizeram, que envelhece enquanto a conta está fora. O painel já lê da nuvem, mas o status de cada computador (e quem
-- soma a folga das contas por ele) via a conta "sem leitura". Aqui o computador pede o número que a nuvem já tem. Só
-- para mostrar: a decisão de troca da nuvem já usa estes números, e o agente não os usa para decidir.
--
-- Por conta do Claude: as janelas da leitura mais recente (as de até 5 min antes da mais nova; uma janela de modelo que parou de
-- vir fica fora) e `com`, o nome do outro computador ativo com a posse de uso válida (nulo: ninguém, ou o próprio).
-- Sem e-mail, cofre nem token.

create or replace function public.agente_uso_contas() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_pc uuid := public.rvz_exigir_computador();
begin
  return jsonb_build_object('contas', coalesce((
    select jsonb_agg(jsonb_build_object(
             'conta_id', c.id,
             'janelas', (select jsonb_agg(jsonb_build_object('tipo', j.tipo, 'pct', j.pct, 'reset_em', j.reset_em,
                                                             'lido_em', j.lido_em, 'fonte', j.fonte) order by j.tipo)
                           from public.uso_janelas j
                          where j.conta_id = c.id
                            and j.lido_em >= (select max(k.lido_em) from public.uso_janelas k where k.conta_id = c.id)
                                             - interval '5 minutes'),
             'com', (select left(pc.nome, 80)
                       from public.posse p join public.computadores pc on pc.id = p.computador_id
                      where p.conta_id = c.id and p.motivo = 'uso' and p.expira_em > now()
                        and p.computador_id <> v_pc and not pc.revogado))
           order by c.id)
      from public.contas c
     where c.provedor = 'claude'  -- o agente só mostra a leitura da nuvem nas contas do Claude
       and exists (select 1 from public.uso_janelas j where j.conta_id = c.id)), '[]'::jsonb));
end $$;
