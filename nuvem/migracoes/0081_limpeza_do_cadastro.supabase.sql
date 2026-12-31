-- Reveza AI · 0081 · a tarefa diária que tira as gravações velhas do cadastro (0.34.7). Só no Supabase (pg_cron).
-- reaplicável: só agenda (tira e põe de novo a própria tarefa; nada muda em tabela nem na configuração).
--
-- Chama a rvz_limpar_cadastro_operacoes (0080). Tarefa própria, para uma falha aqui não parar as outras limpezas.
select cron.unschedule(jobid) from cron.job where jobname = 'reveza-limpeza-cadastro';
select cron.schedule('reveza-limpeza-cadastro', '47 4 * * *', 'select public.rvz_limpar_cadastro_operacoes()');
