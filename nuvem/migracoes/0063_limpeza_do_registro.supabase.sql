-- Reveza AI · 0063 · limpeza do registro das tarefas agendadas (0.26.1). Só no Supabase (pg_cron).
-- reaplicável: só agenda (tira e põe de novo a própria tarefa; nada muda em tabela nem na configuração).
--
-- O pg_cron grava uma linha por execução em cron.job_run_details e nunca apaga. Com o decidir, os alertas e a sombra
-- de minuto em minuto, são umas 5 mil linhas por dia, e o registro vira a maior tabela do banco (75 MB numa instalação
-- com dois meses de uso, 93% com mais de 3 dias). No plano grátis do Supabase, cada gravação a mais pesa no
-- orçamento de leitura e escrita do disco. Uma tarefa própria apaga, todo dia, as execuções terminadas há mais de 3
-- dias. A execução em andamento (sem fim) fica. Separada da reveza-limpeza: se uma falhar, a outra segue.
-- O banco pode ter tarefas de outros sistemas: o registro delas fica. Sai só o das tarefas do Reveza e o das que já
-- não existem (o Reveza tira e põe as suas de novo a cada atualização, e o registro antigo fica com o número velho).
select cron.unschedule(jobid) from cron.job where jobname = 'reveza-limpeza-registro';
select cron.schedule('reveza-limpeza-registro', '37 4 * * *', $$
  delete from cron.job_run_details d
   where d.end_time < now() - interval '3 days'
     and not exists (select 1 from cron.job j where j.jobid = d.jobid and coalesce(j.jobname, '') not like 'reveza-%');
$$);
