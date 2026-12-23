// 0075 (0.31.0): a escolha segue a ordem da lista com qualquer plano do Postgres, e apagar um projeto tranca a linha dele
// antes de conferir se há sessão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

// Um plano que o Postgres pode escolher sozinho quando as tabelas crescem: a junção por ordenação do id.
const OUTRO_PLANO = "set enable_nestloop = off; set enable_hashjoin = off; set enable_material = off";
const PLANO_NORMAL = "reset enable_nestloop; reset enable_hashjoin; reset enable_material";

async function seisContas(b, pc, pctDaMelhor, pctDasOutras) {
  const ids = [];
  for (let i = 0; i < 6; i++) ids.push(await b.conta(pc, `c${i}@exemplo.com`, pctDasOutras + i / 10));
  // a melhor é a de maior id: um plano que ordena pelo id devolveria outra
  const melhor = [...ids].sort().at(-1);
  await b.sql("update public.uso_janelas set pct = $2 where conta_id = $1", [melhor, pctDaMelhor]);
  return { ids, melhor };
}

const escolher = async (b, pc, atual, ate) =>
  (await b.sql("select public.rvz_escolher($1, $2, $3) as c", [pc.pc, atual, ate]))[0].c;

test("a livre escolhida é a primeira da lista, com qualquer plano da junção", async () => {
  const b = await banco();
  const pc = await b.computador("mini");
  const { melhor } = await seisContas(b, pc, 5, 40);
  const [primeira] = await b.sql("select conta_id from public.rvz_candidatas($1, 'preferencia', 'claude')", [pc.pc]);
  assert.equal(primeira.conta_id, melhor);
  assert.equal(await escolher(b, pc, null, 100), melhor);
  await b.db.exec(OUTRO_PLANO);
  assert.equal(await escolher(b, pc, null, 100), melhor, "o plano mudou e a escolha saiu da ordem");
  await b.db.exec(PLANO_NORMAL);
});

test("abaixo do gatilho, sai a com mais folga, com qualquer plano da junção", async () => {
  const b = await banco();
  await b.config("aviso", 80);
  await b.config("troca", 95);
  const pc = await b.computador("mini");
  const { melhor } = await seisContas(b, pc, 82, 90);
  assert.equal((await b.sql("select 1 from public.rvz_candidatas($1, 'preferencia', 'claude')", [pc.pc])).length, 0,
    "nenhuma abaixo do aviso: a escolha é a 2ª opção");
  assert.equal(await escolher(b, pc, 99, 100), melhor);
  await b.db.exec(OUTRO_PLANO);
  assert.equal(await escolher(b, pc, 99, 100), melhor, "o plano mudou e a escolha saiu da ordem");
  await b.db.exec(PLANO_NORMAL);
});

test("conta de reserva continua no fim", async () => {
  const b = await banco();
  const pc = await b.computador("mini");
  const { ids, melhor } = await seisContas(b, pc, 5, 40);
  await b.sql("update public.contas set reserva = true where id = $1", [melhor]);
  const escolhida = await escolher(b, pc, null, 100);
  assert.notEqual(escolhida, melhor);
  await b.sql("update public.contas set reserva = true where id = any($1)", [ids]);
  assert.equal(await escolher(b, pc, null, 100), melhor, "só há de reserva: a melhor delas");
});

async function comProjeto() {
  const b = await banco();
  const admin = { id: await b.usuario("admin"), aal: "aal2" };
  const pc = await b.computador("mini");
  const [{ id: pai }] = await b.sql("insert into public.empresas (nome) values ('Alfa') returning id");
  const [{ id: dentro }] = await b.sql("insert into public.empresas (nome, pai) values ('Alfa um', $1) returning id", [pai]);
  const [{ id: outra }] = await b.sql("insert into public.empresas (nome) values ('Beta') returning id");
  return { b, admin, pc, pai, dentro, outra };
}

// Numa transação só, como o PostgREST chama, e quem ficou com a linha trancada (o xmax é o número desta transação).
async function apagar({ b, admin }, id) {
  return b.db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: admin.id, aal: "aal2", role: "authenticated" })]);
    await tx.query("set local role authenticated");
    const r = (await tx.query("select public.painel_empresa_apagar($1) as r", [id])).rows[0].r;
    await tx.query("reset role");
    const { rows } = await tx.query("select id, xmax::text = pg_current_xact_id()::text as trancada from public.empresas");
    return { r, trancadas: rows.filter((l) => l.trancada).map((l) => l.id).sort() };
  });
}

test("apagar um projeto com sessão aberta recusa, com a linha dele e a dos de dentro trancadas antes de conferir", async () => {
  const c = await comProjeto();
  const conta = await c.b.conta(c.pc, "uma@exemplo.com");
  await c.b.sql("insert into public.atribuicao_trilhas (computador_id, empresa_id, conta_id) values ($1, $2, $3)", [c.pc.pc, c.dentro, conta]);
  const { r, trancadas } = await apagar(c, c.pai);
  assert.equal(r.ok, false);
  assert.match(r.erro, /há sessões abertas/);
  assert.deepEqual(trancadas, [c.pai, c.dentro].sort(), "quem abre uma trilha agora espera este apagar terminar");
  assert.equal((await c.b.sql("select count(*)::int n from public.empresas"))[0].n, 3);
});

test("a trilha que chega depois do apagar não entra num projeto que sumiu, e o vizinho fica livre", async () => {
  const c = await comProjeto();
  const { r, trancadas } = await apagar(c, c.pai);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(trancadas, [], "o projeto vizinho não é trancado");
  const conta = await c.b.conta(c.pc, "uma@exemplo.com");
  await assert.rejects(c.b.sql("insert into public.atribuicao_trilhas (computador_id, empresa_id, conta_id) values ($1, $2, $3)",
    [c.pc.pc, c.pai, conta]), /foreign key/);
  assert.deepEqual((await c.b.sql("select nome from public.empresas")).map((l) => l.nome), ["Beta"]);
});
