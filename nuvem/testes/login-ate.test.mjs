// Até quando vale o login de cada conta (0078, 0.34.0). O login do Claude acaba de 27 a 30 dias depois de a pessoa entrar, e pode
// parar até 3 dias antes; ninguém o estende. O agente manda a data (nunca o login), e a vigia avisa em dois prazos: 7 e 2 dias antes
// de ele poder parar. O relógio dos testes é o do banco: em vez de esperar, a data da conta chega mais perto (`andar`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { banco } from "./apoio.mjs";

const DIA = 86_400_000;
const daqui = (dias) => new Date(Date.now() + dias * DIA).toISOString();

async function versao(b, conta) {
  const [l] = await b.sql("select versao from public.cofre where conta_id = $1", [conta]);
  return Number(l.versao);
}
// o que o agente manda depois de ler o login guardado
async function mandar(b, pc, conta, dias, v = null) {
  return lista(b, pc, [{ conta_id: conta, versao: String(v ?? await versao(b, conta)), ate: daqui(dias) }]);
}
const lista = (b, pc, linhas) => b.rpc(pc, "agente_login_ate", { p_lista: linhas });
async function linha(b, conta) {
  const [l] = await b.sql("select login_ate, login_ate_versao, login_aviso from public.contas where id = $1", [conta]);
  return { ate: l.login_ate ? new Date(l.login_ate) : null, versao: l.login_ate_versao === null ? null : Number(l.login_ate_versao), aviso: l.login_aviso };
}
async function avisos(b) {
  return b.sql("select texto, dados from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'login_vence' order by id");
}
const vigiar = (b) => b.sql("select public.vigiar()");
const andar = (b, dias) => b.sql("update public.contas set login_ate = login_ate - $1::interval where login_ate is not null", [`${dias * 24} hours`]);

test("os dois avisos saem uma vez cada, na hora certa: 7 e 2 dias antes de o login poder parar", async () => {
  const b = await banco();
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  assert.deepEqual(await mandar(b, pc, a, 10.1), { ok: true, aceitas: 1 });
  await vigiar(b);
  assert.equal((await avisos(b)).length, 0, "faltam 7,1 dias para poder parar");
  await andar(b, 0.2); // 9,9: já passou dos 7 dias antes da janela de 3
  for (let i = 0; i < 4; i++) await vigiar(b);
  assert.equal((await avisos(b)).length, 1, "o primeiro, uma vez só");
  await andar(b, 4.8); // 5,1
  await vigiar(b);
  assert.equal((await avisos(b)).length, 1);
  await andar(b, 0.2); // 4,9
  for (let i = 0; i < 4; i++) await vigiar(b);
  assert.equal((await avisos(b)).length, 2, "o segundo, uma vez só");
  await andar(b, 6); // a data passou, e a conta segue sem pedir login
  for (let i = 0; i < 4; i++) await vigiar(b);
  assert.equal((await avisos(b)).length, 2);
  assert.equal((await b.sql("select 1 from public.eventos where tipo = 'erro'")).length, 0);
});

test("o texto diz de que conta é, desde quando pode parar e quando acaba, no fuso da instalação, e nada além da data", async () => {
  const b = await banco();
  await b.config("fuso", "America/Sao_Paulo");
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  await mandar(b, pc, a, 4);
  await vigiar(b);
  const [e] = await avisos(b);
  const { ate } = await linha(b, a);
  const br = (d) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(d).replace(",", "");
  assert.equal(e.texto, `O login de a@exemplo.com está perto de acabar: pode parar a partir de ${br(new Date(ate - 3 * DIA))} e acaba em ${br(ate)}. Entre de novo nela, em Contas.`);
  const { ate_em, ...conta } = e.dados.contas[0];
  assert.equal(new Date(ate_em).getTime(), ate.getTime());
  assert.deepEqual({ ...e.dados, contas: [conta] }, { motivo: "login_vence", total: 1,
    contas: [{ conta: a, email: "a@exemplo.com", prazo: 2, situacao: "antes", desde_txt: br(new Date(ate - 3 * DIA)), ate_txt: br(ate) }] });
  assert.equal("conta" in e.dados, false, "o campo `conta` calaria outros avisos dela");
});

test("a versão chega com várias contas já no prazo: uma mensagem só, e quem já estava no segundo não ganha o primeiro depois", async () => {
  const b = await banco();
  const pc = await b.computador();
  const contas = [];
  for (const [i, dias] of [2, 4, 7, 8, 9.5].entries()) {
    const c = await b.conta(pc, `c${i}@exemplo.com`);
    contas.push({ conta_id: c, versao: String(await versao(b, c)), ate: daqui(dias) });
  }
  const longe = await b.conta(pc, "longe@exemplo.com");
  contas.push({ conta_id: longe, versao: String(await versao(b, longe)), ate: daqui(20) });
  assert.deepEqual(await lista(b, pc, contas), { ok: true, aceitas: 6 });
  await vigiar(b);
  await vigiar(b);
  const saiu = await avisos(b);
  assert.equal(saiu.length, 1);
  assert.match(saiu[0].texto, /^O login de 5 contas está perto de acabar\. Entre de novo nelas, em Contas\. Quando cada uma pode parar:\nc0@exemplo\.com: já pode parar \(acaba em \d\d\/\d\d \d\d:\d\d\)\nc1@exemplo\.com: a partir de \d\d\/\d\d \d\d:\d\d\nc2@/);
  assert.deepEqual(saiu[0].dados.contas.map((c) => [c.email, c.prazo]), [["c0@exemplo.com", 2], ["c1@exemplo.com", 2],
    ["c2@exemplo.com", 1], ["c3@exemplo.com", 1], ["c4@exemplo.com", 1]]);
  assert.doesNotMatch(saiu[0].texto, /longe@/);
});

test("muitas contas de uma vez: cabe no evento, vão as que param primeiro e o aviso diz quantas faltaram", async () => {
  const ja = "já pode parar (acaba em ";
  for (const [n, email, mostra, dias, quando] of [[15, (i) => `uma-conta-de-nome-bem-comprido-${i}@empresa-de-testes.exemplo`, 3, 1, ja],
    [12, (i) => `c${i}@x.exemplo`, 8, 4, "a partir de "], [3, (i) => `${"e".repeat(230)}${i}@exemplo.com`, 1, 1, ja]]) {
    const b = await banco();
    const pc = await b.computador();
    const contas = [];
    for (let i = 0; i < n; i++) {
      const c = await b.conta(pc, email(i));
      contas.push({ conta_id: c, versao: String(await versao(b, c)), ate: daqui(dias + i / 20) });
    }
    assert.equal((await lista(b, pc, contas)).aceitas, n);
    for (let i = 0; i < 3; i++) await vigiar(b);
    const [e, ...mais] = await avisos(b);
    assert.equal(mais.length, 0);
    assert.equal((await b.sql("select 1 from public.eventos where tipo = 'erro'")).length, 0);
    assert.ok(e.texto.length <= 500);
    assert.equal(e.dados.total, n);
    assert.deepEqual(e.dados.contas.map((c) => c.email), Array.from({ length: mostra }, (_, i) => email(i)));
    for (const c of e.dados.contas) assert.ok(e.texto.includes(`\n${c.email}: ${quando}`));
    assert.ok(e.texto.endsWith(`\ne mais ${n - mostra}`), e.texto.slice(-60));
  }
});

test("a data que já passou numa conta que ainda funciona: um aviso, que diz isso", async () => {
  const b = await banco();
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  await mandar(b, pc, a, -1);
  await vigiar(b);
  await vigiar(b);
  const saiu = await avisos(b);
  assert.equal(saiu.length, 1);
  assert.match(saiu[0].texto, /o prazo dele acabou em \d\d\/\d\d \d\d:\d\d, e ele pode parar a qualquer hora\. Entre de novo nela/);
  const [l] = await b.sql("select precisa_login from public.contas where id = $1", [a]);
  assert.equal(l.precisa_login, false);
});

test("os três computadores mandam a mesma conta, e de novo depois de religar: um aviso", async () => {
  const b = await banco();
  const pcs = [await b.computador("mini"), await b.computador("air"), await b.computador("vps")];
  const a = await b.conta(pcs[0], "a@exemplo.com");
  const ate = daqui(4);
  for (let volta = 0; volta < 3; volta++) {
    for (const pc of pcs) {
      const r = await b.rpc(pc, "agente_login_ate", { p_lista: [{ conta_id: a, versao: String(await versao(b, a)), ate }] });
      assert.equal(r.ok, true);
      await vigiar(b);
    }
  }
  assert.equal((await avisos(b)).length, 1);
});

test("a cópia velha de outro computador não vale, com data menor ou maior; no mesmo login, vale a data maior", async () => {
  const b = await banco();
  const mini = await b.computador("mini");
  const air = await b.computador("air");
  const a = await b.conta(mini, "a@exemplo.com");
  await b.sql("update public.cofre set versao = 7 where conta_id = $1", [a]);
  assert.deepEqual(await mandar(b, air, a, 3, 6), { ok: true, aceitas: 0 }, "antes de alguém mandar a certa");
  assert.equal((await linha(b, a)).ate, null);
  assert.deepEqual(await mandar(b, mini, a, 28, 7), { ok: true, aceitas: 1 });
  const { ate } = await linha(b, a);
  for (const [dias, v, aceitas] of [[3, 6, 0], [60, 6, 0], [60, 8, 0], [3, 7, 1]]) {
    assert.deepEqual(await mandar(b, air, a, dias, v), { ok: true, aceitas }, `${dias} dias, versão ${v}`);
    assert.deepEqual(await linha(b, a), { ate, versao: 7, aviso: 0 });
  }
  await vigiar(b);
  assert.equal((await avisos(b)).length, 0);
});

test("entrou de novo: a data anda, os avisos zeram e voltam a sair no ciclo seguinte; a chave curta renovada não muda nada", async () => {
  const b = await banco();
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  await mandar(b, pc, a, 4);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 1);
  const antes = await linha(b, a);
  // a renovação de todo dia: a versão do cofre anda e a data é a mesma
  await b.sql("update public.cofre set versao = versao + 1, expira_em = now() + interval '8 hours', gravado_em = now() where conta_id = $1", [a]);
  await vigiar(b);
  await lista(b, pc, [{ conta_id: a, versao: String(await versao(b, a)), ate: antes.ate.toISOString() }]);
  assert.deepEqual(await linha(b, a), { ...antes, versao: await versao(b, a) });
  await vigiar(b);
  assert.equal((await avisos(b)).length, 1);
  // o Entrar de novo
  await b.sql("update public.cofre set versao = versao + 1, gravado_em = now() where conta_id = $1", [a]);
  await mandar(b, pc, a, 29);
  assert.equal((await linha(b, a)).aviso, 0);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 1, "renovada: não avisa mais");
  await andar(b, 20);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 2, "o primeiro aviso do ciclo novo");
  await andar(b, 5);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 3, "e o segundo");
});

test("o login mudou e ninguém disse a data dele (um computador em versão antiga): sem aviso já, e sem data em 10 minutos", async () => {
  const b = await banco();
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  await b.sql("update public.contas set precisa_login = true where id = $1", [a]); // caiu antes da data, sem ter avisado
  await mandar(b, pc, a, 4);
  const antes = await linha(b, a);
  // a pessoa entra de novo num computador que não manda a data
  await b.sql("update public.cofre set versao = versao + 1, gravado_em = now() where conta_id = $1", [a]);
  await b.sql("update public.contas set precisa_login = false where id = $1", [a]);
  await vigiar(b);
  assert.deepEqual(await linha(b, a), antes, "a data nova pode estar a caminho");
  assert.equal((await avisos(b)).length, 0, "a data velha não avisa por um login novo");
  await b.sql("update public.cofre set gravado_em = now() - interval '11 minutes' where conta_id = $1", [a]);
  await vigiar(b);
  assert.equal((await linha(b, a)).versao, null);
  await andar(b, 3);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 0);
  // a conta volta a um computador que a diz, mesmo com menos prazo do que o login de antes tinha
  await mandar(b, pc, a, 0.5);
  assert.deepEqual([(await linha(b, a)).versao, (await linha(b, a)).ate < antes.ate], [await versao(b, a), true]);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 1);
});

test("um acerto de minutos na mesma data não repete o aviso", async () => {
  const b = await banco();
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  await mandar(b, pc, a, 4);
  await vigiar(b);
  assert.deepEqual(await mandar(b, pc, a, 4 + 5 / 1440), { ok: true, aceitas: 1 });
  assert.equal((await linha(b, a)).aviso, 2);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 1);
});

test("pausada, de saída, que já pede login, sem data ou do Antigravity: sem aviso; voltou a valer, avisa", async () => {
  const b = await banco();
  const pc = await b.computador();
  const casos = {
    "pausada@exemplo.com": "pausada = true", "sai@exemplo.com": "sai_em = now() + interval '1 day'", "caida@exemplo.com": "precisa_login = true",
    "agy@exemplo.com": "provedor = 'agy'",
  };
  for (const [email, campo] of Object.entries(casos)) {
    const c = await b.conta(pc, email);
    await mandar(b, pc, c, 4);
    await b.sql(`update public.contas set ${campo} where id = $1`, [c]);
  }
  await b.conta(pc, "sem-data@exemplo.com");
  await vigiar(b);
  assert.equal((await avisos(b)).length, 0);
  await b.sql("update public.contas set pausada = false where email = 'pausada@exemplo.com'");
  await vigiar(b);
  const saiu = await avisos(b);
  assert.equal(saiu.length, 1);
  assert.match(saiu[0].texto, /pausada@exemplo\.com/);
});

test("a data de uma conta do Antigravity não entra", async () => {
  const b = await banco();
  const pc = await b.computador();
  const c = await b.conta(pc, "agy@exemplo.com");
  await b.sql("update public.contas set provedor = 'agy' where id = $1", [c]);
  assert.deepEqual(await mandar(b, pc, c, 4), { ok: true, aceitas: 0 });
  assert.equal((await linha(b, c)).ate, null);
});

test("linha torta não entra nem derruba a boa; lista que não é lista é recusada", async () => {
  const b = await banco();
  const pc = await b.computador();
  const boa = await b.conta(pc, "boa@exemplo.com");
  const outra = await b.conta(pc, "outra@exemplo.com");
  const v = String(await versao(b, outra));
  const tortas = [
    null, "texto", 3, [], {}, { conta_id: outra }, { conta_id: outra, versao: v }, { conta_id: outra, versao: v, ate: null },
    { conta_id: outra, versao: v, ate: "" }, { conta_id: outra, versao: v, ate: 1790000000 }, { conta_id: outra, versao: v, ate: "amanhã" },
    { conta_id: outra, versao: v, ate: "2026-13-45T99:99:99Z" }, { conta_id: outra, versao: v, ate: "infinity" }, { conta_id: outra, versao: v, ate: "now" },
    { conta_id: outra, versao: v, ate: daqui(-61) }, { conta_id: outra, versao: v, ate: daqui(401) }, { conta_id: outra, versao: "1; drop", ate: daqui(5) },
    { conta_id: outra, versao: "", ate: daqui(5) }, { conta_id: "x", versao: v, ate: daqui(5) }, { conta_id: "-".repeat(36), versao: v, ate: daqui(5) },
    { conta_id: randomUUID(), versao: v, ate: daqui(5) },
  ];
  const r = await b.rpc(pc, "agente_login_ate", { p_lista: [...tortas, { conta_id: boa, versao: String(await versao(b, boa)), ate: daqui(20) }] });
  assert.deepEqual(r, { ok: true, aceitas: 1 });
  assert.ok((await linha(b, boa)).ate);
  assert.equal((await linha(b, outra)).ate, null);
  for (const ruim of [{}, null, "x", Array.from({ length: 201 }, () => ({}))]) {
    await assert.rejects(b.rpc(pc, "agente_login_ate", { p_lista: ruim }), /lista de datas inválida/);
  }
});

test("só um computador da instalação manda a data: o painel, quem saiu e quem não entrou não", async () => {
  const b = await banco();
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  const admin = { id: await b.usuario("admin"), aal: "aal2" };
  await assert.rejects(mandar(b, admin, a, 5), /só computador ativo/);
  await assert.rejects(b.como("anon", "select public.agente_login_ate('[]')"), /permission denied/);
  for (const quem of [pc, admin, "anon"]) await assert.rejects(b.como(quem, "select public.rvz_vigiar_login_vence()"), /permission denied/);
  await b.sql("update public.computadores set revogado = true where id = $1", [pc.pc]);
  await assert.rejects(mandar(b, pc, a, 5), /só computador ativo/);
  // quem é da instalação lê a data na tela Contas; o login segue fora do alcance
  const [l] = await b.como(admin, "select login_ate from public.contas where id = $1", [a]);
  assert.equal(l.login_ate, null);
  await assert.rejects(b.como(admin, "select * from public.cofre"), /permission denied/);
});

test("uma nuvem com contas de antes: nada muda nelas, e nenhum aviso sai sem um computador mandar a data", async () => {
  const b = await banco({ ate: "0077" });
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  const [antes] = await b.sql("select * from public.contas where id = $1", [a]);
  await b.migrarDe("0078");
  const [depois] = await b.sql("select * from public.contas where id = $1", [a]);
  assert.deepEqual(depois, { ...antes, login_ate: null, login_ate_versao: null, login_aviso: 0 });
  await vigiar(b);
  assert.equal((await avisos(b)).length, 0);
  await b.migrarDe("0078"); // de novo, por cima
  assert.equal((await linha(b, a)).aviso, 0);
});

test("a vigia de antes segue inteira: computador parado e conta que pede login ainda avisam", async () => {
  const b = await banco();
  const pc = await b.computador("mini");
  const a = await b.conta(pc, "a@exemplo.com");
  await b.sql("update public.contas set precisa_login = true where id = $1", [a]);
  await b.sql("update public.computadores set visto_em = now() - interval '10 minutes' where id = $1", [pc.pc]);
  await vigiar(b);
  const motivos = (await b.sql("select dados ->> 'motivo' m from public.eventos where tipo = 'alerta' order by 1")).map((l) => l.m);
  assert.deepEqual(motivos, ["computador_parado", "precisa_login"]);
});
