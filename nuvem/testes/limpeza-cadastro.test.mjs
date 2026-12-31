// 0.34.7: a limpeza diária das gravações velhas do cadastro (0080 e 0081). Apaga dado, então o que se prova é o que fica: a
// linha de menos de 90 dias, a gravação sem fim e todas as outras tabelas. Os testes locais não têm pg_cron: a tarefa roda
// num cron de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migracoes, reaplicavel } from "../provisionar.mjs";
import { banco } from "./apoio.mjs";

const achar = (n) => migracoes().find((m) => m.nome.startsWith(`${n}_`));
const comandos = (sql) => sql.replace(/^--.*$/gm, "").replace(/\s+/g, " ").trim();

/** Quantas linhas cada tabela do Reveza tem. */
async function contar(b) {
  const tabelas = await b.sql("select tablename as t from pg_tables where schemaname = 'public' order by 1");
  const r = {};
  for (const { t } of tabelas) r[t] = (await b.sql(`select count(*)::int as n from public."${t}"`))[0].n;
  return r;
}

test("sai só a gravação terminada há mais de 90 dias; a de 89, a sem fim e as outras tabelas ficam", async () => {
  const b = await banco();
  const admin = { id: await b.usuario("admin"), aal: "aal2" };
  const pc = await b.computador("um");
  await b.conta(pc, "a@empresa.exemplo", 10);
  const guardar = async (quando, resultado) => {
    const id = randomUUID();
    await b.sql(`insert into public.cadastro_operacoes (id, autor, pedido, resultado, criado_em)
      values ($1, $2, '\\x00', $3::jsonb, now() - $4::interval)`, [id, admin.id, resultado, quando]);
    return id;
  };
  await guardar("91 days", '{"ok": true}');
  await guardar("90 days 1 minute", '{"ok": true}');
  await guardar("200 days", '{"ok": false}');
  const ficam = [
    await guardar("89 days 23 hours 59 minutes", '{"ok": true}'),
    await guardar("89 days", '{"ok": true}'),
    await guardar("0 days", '{"ok": true}'),
    await guardar("200 days", null),
  ];
  const antes = await contar(b);
  assert.equal(antes.cadastro_operacoes, 7);
  assert.ok(antes.contas > 0 && antes.computadores > 0, "há o que não pode sumir");
  assert.equal((await b.sql("select public.rvz_limpar_cadastro_operacoes() as n"))[0].n, 3);
  assert.deepEqual((await b.sql("select id from public.cadastro_operacoes")).map((l) => l.id).sort(), ficam.sort());
  assert.deepEqual(await contar(b), { ...antes, cadastro_operacoes: 4 }, "nenhuma outra tabela mudou");
  assert.equal((await b.sql("select public.rvz_limpar_cadastro_operacoes() as n"))[0].n, 0);
});

test("ninguém de fora chama a limpeza, nem o administrador", async () => {
  const b = await banco();
  const admin = { id: await b.usuario("admin"), aal: "aal2" };
  const pc = await b.computador("um");
  for (const quem of ["anon", admin, pc]) {
    await assert.rejects(b.como(quem, "select public.rvz_limpar_cadastro_operacoes()"), /permission denied/);
  }
});

test("a 0080 já nasce fechada, sem esperar a migração final de permissões", async () => {
  const b = await banco({ ate: "0080" });
  for (const papel of ["anon", "authenticated"]) {
    const [{ pode }] = await b.sql("select has_function_privilege($1, 'public.rvz_limpar_cadastro_operacoes()', 'execute') as pode", [papel]);
    assert.equal(pode, false, `${papel} não pode chamar a limpeza`);
  }
});

test("a 0080 só cria a função e apaga numa tabela só; a 0081 só agenda, e só a própria tarefa", () => {
  const funcao = achar("0080");
  const agenda = achar("0081");
  assert.ok(funcao && reaplicavel(funcao));
  assert.ok(agenda && /\.supabase\.sql$/.test(agenda.nome) && reaplicavel(agenda));
  const f = comandos(funcao.sql);
  assert.deepEqual([...f.matchAll(/delete from ([\w.]+)/gi)].map((x) => x[1]), ["public.cadastro_operacoes"]);
  assert.doesNotMatch(f, /truncate|drop |alter table|update /i);
  const a = comandos(agenda.sql);
  assert.match(a, /cron\.schedule\('reveza-limpeza-cadastro', '\d{1,2} \d{1,2} \* \* \*', 'select public\.rvz_limpar_cadastro_operacoes\(\)'\)/);
  assert.doesNotMatch(a, /delete|drop|truncate|alter/i);
});

test("reaplicar deixa uma tarefa só, e as outras tarefas ficam", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema cron;
      create table cron.job (jobid bigserial primary key, jobname text, quando text, comando text);
      create function cron.schedule(n text, q text, c text) returns bigint language sql as
        'insert into cron.job (jobname, quando, comando) values (n, q, c) returning jobid';
      create function cron.unschedule(j bigint) returns boolean language sql as 'delete from cron.job where jobid = j returning true';
      insert into cron.job (jobname) values ('reveza-limpeza'), ('reveza-limpeza-registro'), ('outro-sistema');`);
    for (let i = 0; i < 3; i++) await db.exec(achar("0081").sql);
    const { rows } = await db.query("select jobname from cron.job order by jobname");
    assert.deepEqual(rows.map((r) => r.jobname), ["outro-sistema", "reveza-limpeza", "reveza-limpeza-cadastro", "reveza-limpeza-registro"]);
  } finally {
    await db.close();
  }
});
