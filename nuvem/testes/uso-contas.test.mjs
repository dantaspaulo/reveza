// 0061: a leitura de uso das contas que estão com outro computador. Quem lê uma conta é quem tem a posse dela; os outros
// computadores ficavam com a última leitura deles, velha, e o status mostrava a conta "sem leitura". Aqui fica o lado da
// nuvem: o que o computador recebe de `agente_uso_contas` e quem pode chamar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

async function cenario() {
  const b = await banco();
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const mini = await b.computador("mini");
  const air = await b.computador("air");
  const conta = await b.conta(air, "a@exemplo.com", 80);
  await b.sql("delete from public.posse where conta_id = $1", [conta]);
  return { b, admin, mini, air, conta };
}

const posse = (b, conta, pc, motivo = "uso", expira = "now() + interval '5 minutes'") =>
  b.sql(`insert into public.posse (conta_id, computador_id, motivo, expira_em) values ($1, $2, $3, ${expira})
         on conflict (conta_id) do update set computador_id = excluded.computador_id, motivo = excluded.motivo,
         expira_em = excluded.expira_em`, [conta, pc.pc, motivo]);
const janela = (b, conta, tipo, pct, lido = "now()") =>
  b.sql(`insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
         values ($1, $2, $3, now() + interval '2 days', ${lido}, 'api')
         on conflict (conta_id, tipo) do update set pct = excluded.pct, lido_em = excluded.lido_em`, [conta, tipo, pct]);
const uso = (b, pc) => b.rpc(pc, "agente_uso_contas");
const daConta = (r, conta) => r.contas.find((c) => c.conta_id === conta);

test("conta em uso noutro computador: vêm as janelas da nuvem e o nome de quem a tem", async () => {
  const { b, mini, air, conta } = await cenario();
  await posse(b, conta, air);
  await janela(b, conta, "seven_day", 65);
  const c = daConta(await uso(b, mini), conta);
  assert.equal(c.com, "air");
  assert.deepEqual(c.janelas.map((j) => [j.tipo, Number(j.pct), j.fonte]), [["five_hour", 80, "api"], ["seven_day", 65, "api"]]);
  for (const j of c.janelas) {
    assert.ok(!Number.isNaN(Date.parse(j.lido_em)), "lido_em é data");
    assert.ok(!Number.isNaN(Date.parse(j.reset_em)), "reset_em é data");
  }
});

test("só os campos da lista: nada de e-mail, cofre ou token", async () => {
  const { b, mini, air, conta } = await cenario();
  await posse(b, conta, air);
  const r = await uso(b, mini);
  assert.deepEqual(Object.keys(r), ["contas"]);
  const c = daConta(r, conta);
  assert.deepEqual(Object.keys(c).sort(), ["com", "conta_id", "janelas"]);
  assert.deepEqual(Object.keys(c.janelas[0]).sort(), ["fonte", "lido_em", "pct", "reset_em", "tipo"]);
  assert.ok(!JSON.stringify(r).includes("@exemplo.com"), "sem e-mail");
});

test("posse do próprio computador, de leitura ou vencida: com fica nulo", async () => {
  const { b, mini, air, conta } = await cenario();
  await posse(b, conta, mini);
  assert.equal(daConta(await uso(b, mini), conta).com, null, "a própria");
  await posse(b, conta, air, "leitura");
  assert.equal(daConta(await uso(b, mini), conta).com, null, "de leitura");
  await posse(b, conta, air, "uso", "now() - interval '1 second'");
  assert.equal(daConta(await uso(b, mini), conta).com, null, "vencida");
  // e quem tem a posse vê com nulo
  await posse(b, conta, air);
  assert.equal(daConta(await uso(b, air), conta).com, null, "quem tem");
});

test("computador revogado com a posse: com fica nulo", async () => {
  const { b, mini, air, conta } = await cenario();
  await posse(b, conta, air);
  await b.sql("update public.computadores set revogado = true where id = $1", [air.pc]);
  assert.equal(daConta(await uso(b, mini), conta).com, null);
});

test("só a leitura mais recente: a janela que parou de vir fica fora", async () => {
  const { b, mini, conta } = await cenario();
  await janela(b, conta, "seven_day_opus", 99, "now() - interval '2 days'");
  await janela(b, conta, "seven_day", 40, "now() - interval '1 minute'");
  const c = daConta(await uso(b, mini), conta);
  assert.deepEqual(c.janelas.map((j) => j.tipo), ["five_hour", "seven_day"]);
});

test("conta sem nenhuma leitura não vem", async () => {
  const { b, mini, conta } = await cenario();
  await b.sql("delete from public.uso_janelas where conta_id = $1", [conta]);
  assert.equal(daConta(await uso(b, mini), conta), undefined);
});

test("conta do agy não vem (o agente só mostra a leitura da nuvem nas do Claude)", async () => {
  const { b, mini, conta } = await cenario();
  assert.ok(daConta(await uso(b, mini), conta));
  await b.sql("update public.contas set provedor = 'agy' where id = $1", [conta]);
  assert.equal(daConta(await uso(b, mini), conta), undefined);
});

test("só computador ativo chama: membro, revogado e anônimo recusados", async () => {
  const { b, admin, air } = await cenario();
  await assert.rejects(() => uso(b, admin), /só computador ativo/);
  await assert.rejects(() => b.rpc("anon", "agente_uso_contas"), /permission denied/);
  await b.sql("update public.computadores set revogado = true where id = $1", [air.pc]);
  await assert.rejects(() => uso(b, air), /só computador ativo/);
});

test("rodar a migração de novo dá o mesmo resultado", async () => {
  const { b, mini, air, conta } = await cenario();
  await posse(b, conta, air);
  const antes = await uso(b, mini);
  await b.migrarDe("0061");
  assert.deepEqual(await uso(b, mini), antes);
});
