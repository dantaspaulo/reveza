// 0070: o aviso de falta de conta diz quando a folga existe e está reservada a um projeto. O caso: a conta em uso enche,
// o aviso dizia só "Nenhuma conta livre para trocar" e as sessões ficavam paradas, com contas com folga marcadas num
// projeto que usa só as contas dele e que está sem sessão.
// A decisão estava certa (a conta do projeto não vai para a principal); o aviso é que não dizia o que fazer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

async function cenario() {
  const b = await banco();
  await b.config("auto", true);
  await b.config("modo", "limiar");
  await b.config("aviso", 95);
  await b.config("troca", 99);
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador("mini");
  return { b, admin, pc };
}

const semana = (b, conta, pct) =>
  b.sql(`insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
         values ($1, 'seven_day', $2, now() + interval '3 days', now(), 'api')
         on conflict (conta_id, tipo) do update set pct = excluded.pct, lido_em = now()`, [conta, pct]);

const usar = (b, pc, conta) =>
  b.sql(`insert into public.atribuicao (computador_id, conta_id, motivo, decidido_em)
         values ($1, $2, 'teste', now() - interval '1 hour')
         on conflict (computador_id, provedor) do update set conta_id = excluded.conta_id, decidido_em = excluded.decidido_em`,
  [pc.pc, conta]);

const projeto = (b, admin, nome, contas, modo = "ligado") =>
  b.rpc(admin, "painel_unidade", { p_id: null, p_campos: { nome, modo, contas } });

const avisos = (b) =>
  b.sql("select texto, dados from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'sem_livre' order by id");

test("sem conta livre para a principal, e o aviso diz as contas com folga do projeto", async () => {
  const { b, admin, pc } = await cenario();
  const atual = await b.conta(pc, "atual@exemplo.com", 99);
  const cincoHoras = await b.conta(pc, "cinco@exemplo.com", 99);
  await semana(b, cincoHoras, 66);
  await b.conta(pc, "cheia@exemplo.com", 100);
  await semana(b, await b.conta(pc, "semana99@exemplo.com", 0), 99);
  await semana(b, await b.conta(pc, "semana100@exemplo.com", 0), 100);
  await b.conta(pc, "semlogin@exemplo.com", 0, { precisa_login: true });
  const doProjeto = [];
  for (const [n, p7, extra] of [["p1", 75, {}], ["p2", 86, {}], ["p3", 79, { teto_semana: 95 }], ["p4", 85, {}]]) {
    const c = await b.conta(pc, `${n}@exemplo.com`, 0, extra);
    await semana(b, c, p7);
    doProjeto.push(c);
  }
  await usar(b, pc, atual);
  assert.equal((await projeto(b, admin, "Alfa", doProjeto)).ok, true);

  await b.sql("select public.decidir($1)", [pc.pc]);
  const r = await b.rpc(pc, "agente_limite", { p_conta: atual, p_sessao: null });
  assert.equal(r.ok, true);
  assert.equal(await b.atribuida(pc), atual, "nenhuma serve à principal: a conta fica, com ou sem sessão no limite");

  const [a, ...resto] = await avisos(b);
  assert.equal(resto.length, 0, "um aviso por hora, como antes");
  assert.equal(a.dados.reservadas, 4);
  assert.equal(a.dados.projetos, "Alfa");
  assert.equal(a.dados.computador, pc.pc);
  assert.equal(
    a.texto,
    "Nenhuma conta livre para trocar. 4 contas com folga estão reservadas para projeto (Alfa): tire uma delas do projeto no painel para este computador usar.",
  );

  // a saída que o aviso manda fazer funciona: a conta fora do projeto vira a da principal
  const [p] = await b.sql("select id from public.empresas where nome = 'Alfa'");
  assert.equal((await b.rpc(admin, "painel_unidade", { p_id: p.id, p_campos: { contas: doProjeto.slice(1) } })).ok, true);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), doProjeto[0]);
});

test("sem conta em projeto: o aviso é o de sempre, sem os campos novos", async () => {
  const { b, pc } = await cenario();
  const atual = await b.conta(pc, "atual@exemplo.com", 100);
  await b.conta(pc, "outra@exemplo.com", 100);
  await usar(b, pc, atual);
  await b.sql("select public.decidir($1)", [pc.pc]);
  const [a] = await avisos(b);
  assert.equal(a.texto, "Nenhuma conta livre para trocar.");
  assert.deepEqual(a.dados, { motivo: "sem_livre", computador: pc.pc });
});

test("só conta o que serviria fora do projeto: cheia, quase cheia, pausada, sem login, no teto, sem leitura e em uso ficam de fora", async () => {
  const { b, admin, pc } = await cenario();
  const atual = await b.conta(pc, "atual@exemplo.com", 100);
  const boa = await b.conta(pc, "boa@exemplo.com", 40);
  const cheia = await b.conta(pc, "cheia@exemplo.com", 99);
  const quase = await b.conta(pc, "quase@exemplo.com", 97); // menos de 5 pontos: não é folga, mesmo com o gatilho em 99
  const pausada = await b.conta(pc, "pausada@exemplo.com", 0, { pausada: true });
  const semLogin = await b.conta(pc, "semlogin@exemplo.com", 0, { precisa_login: true });
  const teto = await b.conta(pc, "teto@exemplo.com", 0, { teto_semana: 50 });
  await semana(b, teto, 60);
  const velha = await b.conta(pc, "velha@exemplo.com", 5);
  await b.sql("update public.uso_janelas set lido_em = now() - interval '1 hour' where conta_id = $1", [velha]);
  const emTrilha = await b.conta(pc, "trilha@exemplo.com", 5);
  await usar(b, pc, atual);
  assert.equal((await projeto(b, admin, "Beta", [boa, cheia, quase, pausada, semLogin, teto, velha, emTrilha])).ok, true);
  const [p] = await b.sql("select id from public.empresas where nome = 'Beta'");
  await b.sql(
    "insert into public.atribuicao_trilhas (computador_id, empresa_id, conta_id, motivo) values ($1, $2, $3, 'teste')",
    [pc.pc, p.id, emTrilha],
  );
  await b.sql("select public.decidir($1)", [pc.pc]);
  const [a] = await avisos(b);
  assert.equal(a.dados.reservadas, 1, "só a boa: a da trilha está rodando o projeto");
  assert.equal(
    a.texto,
    "Nenhuma conta livre para trocar. 1 conta com folga está reservada para projeto (Beta): tire-a do projeto no painel para este computador usar.",
  );
});

test("a conta do projeto que a troca não pegaria não entra: acima do gatilho, ou mais usada que a em uso", async () => {
  const { b, admin, pc } = await cenario();
  await b.config("aviso", 70);
  await b.config("troca", 80);
  const atual = await b.conta(pc, "atual@exemplo.com", 85);
  const doProjeto = await b.conta(pc, "p1@exemplo.com", 90);
  await usar(b, pc, atual);
  assert.equal((await projeto(b, admin, "Alfa", [doProjeto])).ok, true);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.deepEqual((await avisos(b)).map((a) => a.dados), [{ motivo: "sem_livre", computador: pc.pc }], "tirar do projeto não adiantaria");
  await b.sql("delete from public.eventos");
  await b.sql("update public.uso_janelas set pct = 70 where conta_id = $1", [doProjeto]);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal((await avisos(b))[0].dados.reservadas, 1);
  // a em uso cheia aceita até 95, como o socorro
  await b.sql("delete from public.eventos");
  await b.sql("update public.uso_janelas set pct = 90 where conta_id = $1", [doProjeto]);
  await b.rpc(pc, "agente_limite", { p_conta: atual, p_sessao: null });
  assert.equal((await avisos(b))[0].dados.reservadas, 1);
});

test("projeto desligado não reserva a conta: a troca acontece e não há aviso", async () => {
  const { b, admin, pc } = await cenario();
  const atual = await b.conta(pc, "atual@exemplo.com", 100);
  const outra = await b.conta(pc, "outra@exemplo.com", 10);
  await usar(b, pc, atual);
  assert.equal((await projeto(b, admin, "Gama", [outra], "desligado")).ok, true);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), outra);
  assert.equal((await avisos(b)).length, 0);
});

test("a função nova não é chamada por fora", async () => {
  const { b, admin, pc } = await cenario();
  for (const quem of ["anon", admin, pc]) {
    await assert.rejects(b.como(quem, "select * from public.rvz_reservadas_com_folga($1, 99)", [pc.pc]), /permission denied/);
  }
});
