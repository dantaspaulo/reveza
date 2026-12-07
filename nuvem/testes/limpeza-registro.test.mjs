// 0.26.1: a limpeza do registro das tarefas agendadas (cron.job_run_details). O pg_cron grava uma linha por execução e
// nunca apaga; no plano grátis do Supabase cada gravação pesa no orçamento de disco. Os testes locais não têm pg_cron
// (pulam os .supabase.sql), então aqui se confere o texto da migração e o corpo da tarefa num Postgres de teste: o
// que ela apaga, de onde e o que não toca.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { migracoes, reaplicavel } from "../provisionar.mjs";

const achar = () => migracoes().find((m) => /^0063_.*\.supabase\.sql$/.test(m.nome));
const comandos = (sql) => sql.replace(/^--.*$/gm, "").replace(/\s+/g, " ").trim();

test("a 0063 existe, é só do Supabase e pode rodar de novo (só agenda)", () => {
  const m = achar();
  assert.ok(m, "falta a migração 0063 (.supabase.sql) da limpeza do registro");
  assert.ok(reaplicavel(m), "a 0063 só mexe na agenda: precisa do cabeçalho reaplicável");
  assert.doesNotMatch(comandos(m.sql), /create table|alter table|drop /i);
});

test("agenda uma tarefa própria, uma vez por dia, separada da reveza-limpeza", () => {
  const sql = comandos(achar().sql);
  assert.match(sql, /cron\.schedule\('reveza-limpeza-registro', '\d{1,2} \d{1,2} \* \* \*'/);
  // reagendar é tirar só a dela: nunca outra tarefa do Reveza
  const tiradas = [...sql.matchAll(/jobname\s*(?:=|in)\s*\(?([^)]*?)\)?\s*;/gi)].map((x) => x[1]);
  assert.deepEqual(tiradas, ["'reveza-limpeza-registro'"]);
  assert.doesNotMatch(sql, /cron\.schedule\('reveza-limpeza',/);
});

test("apaga só no registro do cron, sem truncate", () => {
  const sql = comandos(achar().sql);
  const apagas = [...sql.matchAll(/delete from ([\w.]+)/gi)].map((x) => x[1]);
  assert.deepEqual(apagas, ["cron.job_run_details"]);
  assert.doesNotMatch(sql, /truncate/i);
});

// O corpo da tarefa rodado de verdade num Postgres de teste, com um cron de mentira (o PGlite não tem pg_cron): o banco
// pode ter tarefas de outros sistemas, e o registro delas fica.
test("na prática: sai só o registro velho do Reveza e das tarefas que já não existem; o recente, o em andamento e o de outros sistemas ficam", async () => {
  const corpo = achar().sql.match(/\$\$([\s\S]*?)\$\$/)[1];
  const db = new PGlite();
  try {
    await db.exec(`
      create schema cron;
      create table cron.job (jobid bigint primary key, jobname text);
      create table cron.job_run_details (runid bigserial primary key, jobid bigint, end_time timestamptz, nome text);
      insert into cron.job values (1, 'reveza-decidir'), (2, 'outro-sistema'), (3, null), (4, 'reveza-limpeza-registro');
      insert into cron.job_run_details (jobid, end_time, nome) values
        (1, now() - interval '4 days', 'reveza velha'),
        (1, now() - interval '2 days', 'reveza recente'),
        (1, null, 'reveza em andamento'),
        (4, now() - interval '5 days', 'a própria limpeza velha'),
        (2, now() - interval '10 days', 'outro sistema velha'),
        (3, now() - interval '10 days', 'sem nome velha'),
        (99, now() - interval '10 days', 'tarefa apagada velha'),
        (99, now() - interval '1 day', 'tarefa apagada recente');`);
    await db.exec(corpo);
    const { rows } = await db.query("select nome from cron.job_run_details order by runid");
    assert.deepEqual(
      rows.map((r) => r.nome),
      ["reveza recente", "reveza em andamento", "outro sistema velha", "sem nome velha", "tarefa apagada recente"],
    );
  } finally {
    await db.close();
  }
});
