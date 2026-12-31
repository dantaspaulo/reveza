// A mesma conta em dois computadores (0.28.0): o login próprio de cada computador (o Entrar naquele computador) fica
// nele e, cifrado, no cofre próprio (conta, computador). Nunca vai ao cofre comum, nunca usa a posse do login comum, e
// o login comum que outro computador usa segue intocado. Linhas G1 a G6 do mapa da mudança.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { aadConta, aadProprio, cifrarLogin, decifrarLogin } from "../src/cofre/cifra.js";
import { LER_ESTACIONADA_S } from "../src/config.js";
import { lerChave } from "../src/ligar.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, uuidDaOrg, type Montado } from "./falsos.js";

let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());
const e = () => m.agente.estado;
const fns = (fn: string) => banco.chamadas.filter((c) => c.fn === fn);

async function preparar() {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem });
  banco.agora = () => m.relogio.agora();
  await ativaEm(m, "A", 10);
  await m.agente.esperar();
  await m.agente.busca();
}

/** Conta X na nuvem com o login COMUM no cofre (o de outro computador), versão 5. */
async function semearComum(letra: string, tok: string) {
  const c = banco.conta(`${letra.toLowerCase()}@exemplo.com`);
  const k = (await lerChave(m.guarda))!;
  const { cifrado, nonce } = cifrarLogin(k, aadConta(c.id, 5), blob(tok, true, 7200, m.relogio.agora()));
  c.cofre = { cifrado, nonce, versao: 5, expira_em: null };
  return c.id;
}

/** X estacionada aqui como login próprio, já gravada no cofre próprio. */
async function proprioAqui(letra = "X") {
  const xId = await semearComum(letra, `${letra}9`);
  const x = contaEstacionada(m, letra, 10, { contaId: xId });
  Object.assign(e().contas[x]!, { proprio: true, versaoProprio: null });
  assert.equal(await m.agente.posse!.devolverProprio(x), true);
  return { x, xId };
}

async function abrirProprio(xId: string, pc = "pc-1") {
  const p = banco.proprios.get(`${xId}|${pc}`)!;
  const k = (await lerChave(m.guarda))!;
  return decifrarLogin(k, aadProprio(xId, pc, p.versao), p.cifrado, p.nonce);
}

async function comando(acao: string, corpo: Record<string, unknown>, id: number) {
  banco.comandos.push({ id, acao, corpo, pc: "pc-1", estado: "pendente" });
  await m.agente.busca();
  await m.agente.emEspera;
  return banco.comandos.find((c) => c.id === id)!;
}

/** Termina o login que o comando abriu, entrando como `letra`. */
async function terminarLogin(letra: string) {
  const l = [...m.agente.logins.mapa.values()].at(-1)!;
  const proc = m.cli.logins[m.cli.logins.length - 1]!.proc;
  m.cred.d.set(l.pasta, blob(`${letra}7`, true, 3600, m.relogio.agora()));
  proc.fim(0);
  await l.concluido;
  await m.agente.esperar();
  return l;
}

describe("login próprio: cofre e posse (G1 a G3)", () => {
  test("G1: o cofre comum mais novo nunca entra na pasta da conta própria", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    const cofre = { ...banco.contas.get(xId)!.cofre! };
    assert.equal(await m.agente.posse!.sincronizar(x, cofre), false);
    assert.equal(m.cred.token(e().contas[x]!.pasta), "X1", "a pasta segue com o login próprio");
  });

  test("G2: devolver a conta própria grava no cofre próprio, com o dado associado dela, e nunca no comum", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    m.cred.d.set(e().contas[x]!.pasta, blob("X2", true, 3600, m.relogio.agora()));
    assert.equal(await m.agente.posse!.devolver(x), true);
    assert.equal(fns("devolverCofre").filter((c) => c.args[0] === xId).length, 0);
    assert.equal(banco.proprios.get(`${xId}|pc-1`)!.versao, 2);
    assert.equal((await abrirProprio(xId)).claudeAiOauth?.accessToken, "X2");
    assert.equal(banco.contas.get(xId)!.cofre!.versao, 5, "o cofre comum segue na versão do outro computador");
  });

  test("G2b: a versão do cofre próprio perdida aqui (estado restaurado) se refaz uma vez pela da nuvem", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    e().contas[x]!.versaoProprio = null;
    assert.equal(await m.agente.posse!.devolverProprio(x), true);
    assert.equal(banco.proprios.get(`${xId}|pc-1`)!.versao, 2);
  });

  test("G3: a posse curta da conta própria roda sem pedir posse; login renovado vai ao cofre próprio", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    const antes = fns("pegarPosse").length;
    const r = await m.agente.posse!.com(x, "renovacao", async () => {
      m.cred.d.set(e().contas[x]!.pasta, blob("X3", true, 3600, m.relogio.agora()));
      return 42;
    });
    assert.equal(r, 42);
    assert.equal(fns("pegarPosse").length, antes, "nenhuma posse do login comum");
    assert.equal((await abrirProprio(xId)).claudeAiOauth?.accessToken, "X3");
    assert.equal(await m.agente.posse!.pegar(x, "uso").then((p) => p.ok), false, "pegar a posse da conta própria é recusado aqui mesmo");
  });
});

describe("login próprio: atribuição e queda (G4, G5)", () => {
  test("G4: a nuvem atribui a conta própria: troca pela pasta dela, sem posse, e a que saiu volta ao cofre comum", async () => {
    await preparar();
    const aId = e().contas[e().ativa!]!.contaId!;
    const { x, xId } = await proprioAqui();
    banco.posse.set(xId, { pc: "pc-2", motivo: "uso", expira: m.relogio.agora() + 120 }); // o outro computador usa o comum
    banco.atribuir("pc-1", xId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(e().ativa, x);
    assert.equal(m.cred.token("principal"), "X1", "o login próprio, não o do cofre comum");
    assert.equal(banco.posse.get(xId)!.pc, "pc-2", "a posse do comum segue com o outro computador");
    m.relogio.t += 25;
    await m.agente.busca();
    assert.equal(banco.posse.get(aId), undefined, "a que saiu foi solta");
    assert.ok(fns("devolverCofre").some((c) => c.args[0] === aId), "e voltou ao cofre comum");
  });

  test("G4b: a nuvem recusa a posse porque este computador tem o login próprio que o estado daqui esqueceu: dá por caído", async () => {
    await preparar();
    const xId = await semearComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    banco.proprios.set(`${xId}|pc-1`, { cifrado: Buffer.alloc(40), nonce: Buffer.alloc(12), versao: 3, expira_em: null, precisa: false });
    banco.atribuir("pc-1", xId, "pedido pelo painel");
    const comumAntes = banco.contas.get(xId)!.precisaLogin;
    await m.agente.busca();
    assert.notEqual(e().contas[e().ativa!]!.contaId, xId);
    assert.equal(banco.proprios.get(`${xId}|pc-1`)!.precisa, true);
    // o agente pode ter contado o login da cópia local antes de saber do próprio: a nuvem desvia ao próprio (0068)
    assert.equal(banco.contas.get(xId)!.precisaLogin, comumAntes, "o login comum nunca é marcado");
    // a cópia local não se sabe de qual login é: fica como o próprio caído, que não vai ao cofre comum, não pede posse
    // e não se renova até o Entrar neste computador (renovar uma cópia do comum derrubaria o outro computador)
    assert.equal(e().contas[x]!.proprio, true);
    assert.equal(e().contas[x]!.precisaLogin, true);
    const posses = fns("pegarPosse").filter((c) => c.args[0] === xId).length;
    await m.agente.busca();
    assert.equal(fns("pegarPosse").filter((c) => c.args[0] === xId).length, posses, "não pede de novo a posse do comum");
    assert.equal(fns("gravarLoginProprio").filter((c) => c.args[0] === xId).length, 0);
  });

  test("G4d: a cópia de origem incerta nunca é lida, renovada nem subida até o Entrar neste computador", async () => {
    await preparar();
    const xId = await semearComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    banco.proprios.set(`${xId}|pc-1`, { cifrado: Buffer.alloc(40), nonce: Buffer.alloc(12), versao: 3, expira_em: null, precisa: false });
    banco.atribuir("pc-1", xId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(e().contas[x]!.proprio, true);
    const leituras = m.api.usosPedidos.filter((tk) => tk.startsWith("X")).length;
    for (let i = 0; i < 3; i++) {
      await m.relogio.avancar(LER_ESTACIONADA_S * 2 * 1000);
      await m.agente.ciclo();
      await m.agente.busca();
    }
    // uma leitura que desse certo a daria por viva, e a renovação giraria o login comum de outro computador
    assert.equal(m.api.usosPedidos.filter((tk) => tk.startsWith("X")).length, leituras, "não lê o uso com a cópia incerta");
    assert.equal(e().contas[x]!.precisaLogin, true, "segue caída até o Entrar");
    assert.ok(!m.cli.renovacoes.includes(e().contas[x]!.pasta), "não renova");
    assert.equal(fns("gravarLoginProprio").filter((c) => c.args[0] === xId).length, 0, "nada sobe ao cofre próprio");
    assert.equal(banco.proprios.get(`${xId}|pc-1`)!.precisa, true);
  });

  test("G4c: o login do cofre comum de outra conta da nuvem que abre como a conta própria daqui não entra nela", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    const antes = m.cred.token(e().contas[x]!.pasta);
    const y = banco.conta("y@exemplo.com");
    const k = (await lerChave(m.guarda))!;
    const { cifrado, nonce } = cifrarLogin(k, aadConta(y.id, 2), blob("X5", true, 7200, m.relogio.agora()));
    y.cofre = { cifrado, nonce, versao: 2, expira_em: null };
    banco.atribuir("pc-1", y.id, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(e().contas[x]!.contaId, xId, "a conta própria segue com o id dela");
    assert.equal(m.cred.token(e().contas[x]!.pasta), antes, "a pasta do login próprio não recebeu o comum");
    assert.equal(e().contas[x]!.proprio, true);
  });

  test("G5: o login próprio que cai avisa só o cofre próprio, e a conta segue própria aqui", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    e().contas[x]!.precisaLogin = true;
    await m.agente.busca();
    assert.equal(banco.proprios.get(`${xId}|pc-1`)!.precisa, true);
    assert.equal(fns("marcarLogin").filter((c) => c.args[0] === xId).length, 0);
    assert.equal(banco.contas.get(xId)!.precisaLogin ?? false, false, "o login comum segue valendo");
    assert.equal(e().contas[x]!.proprio, true);
  });

  test("G5c: o login próprio caído nunca sobe ao cofre próprio (a gravação o daria por válido)", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    e().contas[x]!.precisaLogin = true;
    await m.agente.busca();
    const versao = banco.proprios.get(`${xId}|pc-1`)!.versao;
    const gravacoes = fns("gravarLoginProprio").length;
    assert.equal(await m.agente.posse!.devolverProprio(x), false);
    m.agente.posse!.marcarParaSair(x, m.relogio.agora());
    await m.agente.busca();
    assert.equal(fns("gravarLoginProprio").length, gravacoes);
    assert.equal(banco.proprios.get(`${xId}|pc-1`)!.versao, versao);
    assert.equal(banco.proprios.get(`${xId}|pc-1`)!.precisa, true, "segue caído na nuvem");
  });

  test("G5b: o uso lido pelo login próprio vivo vai à nuvem; o do caído não", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    Object.assign(e().contas[x]!, { lidoEm: m.relogio.agora(), janelas: [{ tipo: "five_hour", pct: 33, resetEm: m.relogio.agora() + 3600 }] });
    await m.agente.relatarUso(true);
    assert.ok(banco.janelas.some((j) => j.conta_id === xId && j.pct === 33));
    banco.janelas.length = 0;
    e().contas[x]!.precisaLogin = true;
    await m.agente.relatarUso(true);
    assert.equal(banco.janelas.filter((j) => j.conta_id === xId).length, 0);
  });
});

describe("Entrar só neste computador (G6)", () => {
  test("G6a: termina certo: a pasta vira o login novo, a conta fica própria e nada vai ao registro nem ao cofre comum", async () => {
    await preparar();
    const xId = await semearComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    const antiga = e().contas[x]!.pasta;
    const c = await comando("entrar_proprio", { conta_id: xId, email: "x@exemplo.com" }, 1);
    assert.equal(c.http, 200);
    const l = await terminarLogin("X");
    assert.equal((c.resposta as { chave_codigo?: string }).chave_codigo, l.codigo.chave, "a chave para o painel cifrar o código (0.34.5)");
    assert.equal(l.estado, "ok");
    const conta = e().contas[x]!;
    assert.equal(conta.proprio, true);
    assert.equal(conta.pasta, l.pasta);
    assert.equal(m.cred.agora(antiga), undefined, "a cópia antiga do login comum saiu da pasta velha");
    assert.equal(fns("registrarConta").filter((c2) => c2.args[0] === "x@exemplo.com").length, 0);
    assert.equal((await abrirProprio(xId)).claudeAiOauth?.accessToken, "X7");
    assert.equal(banco.contas.get(xId)!.cofre!.versao, 5, "o cofre comum intacto");
  });

  test("G6b: conta que este computador ainda não tinha nasce própria, com o id da nuvem", async () => {
    await preparar();
    const xId = await semearComum("X", "X9");
    await comando("entrar_proprio", { conta_id: xId, email: "x@exemplo.com" }, 1);
    await terminarLogin("X");
    const x = m.agente.posse!.porContaId(xId)!;
    assert.ok(x);
    assert.equal(e().contas[x]!.proprio, true);
    assert.equal(banco.proprios.get(`${xId}|pc-1`)!.versao, 1);
    assert.equal(fns("registrarConta").filter((c) => c.args[0] === "x@exemplo.com").length, 0);
  });

  test("G6c: o login que volta de outra conta é descartado e a conta não muda", async () => {
    await preparar();
    const xId = await semearComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    const antiga = e().contas[x]!.pasta;
    await comando("entrar_proprio", { conta_id: xId, email: "x@exemplo.com" }, 1);
    const l = await terminarLogin("C");
    assert.equal(l.estado, "erro");
    assert.equal(e().contas[x]!.proprio, undefined);
    assert.equal(e().contas[x]!.pasta, antiga);
    assert.equal(banco.proprios.size, 0);
  });

  test("G6d: recusa com a conta em uso aqui pelo login comum (a principal ou na mão), sem abrir login", async () => {
    await preparar();
    const a = e().ativa!;
    const aId = e().contas[a]!.contaId!;
    const c = await comando("entrar_proprio", { conta_id: aId, email: "a@exemplo.com" }, 1);
    assert.equal(c.http, 409);
    assert.match(JSON.stringify(c.resposta), /login comum/);
    const xId = await semearComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    m.agente.posse!.naMao(x, "leitura", m.relogio.agora());
    const c2 = await comando("entrar_proprio", { conta_id: xId, email: "x@exemplo.com" }, 2);
    assert.equal(c2.http, 409);
    assert.equal(m.cli.logins.length, 0);
    assert.equal(e().contas[x]!.proprio, undefined);
  });

  test("G6e: a conta que passou a ser usada pelo comum durante o login não vira própria no fim", async () => {
    await preparar();
    const xId = await semearComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    await comando("entrar_proprio", { conta_id: xId, email: "x@exemplo.com" }, 1);
    m.agente.posse!.naMao(x, "uso", m.relogio.agora());
    const l = await terminarLogin("X");
    assert.equal(l.estado, "erro");
    assert.equal(e().contas[x]!.proprio, undefined);
    assert.equal(banco.proprios.size, 0);
  });

  test("G6f: pedido malformado é recusado (conta, e-mail)", async () => {
    await preparar();
    assert.equal((await comando("entrar_proprio", { conta_id: "nao-e-uuid", email: "x@exemplo.com" }, 1)).http, 400);
    assert.equal((await comando("entrar_proprio", { conta_id: "00000000-0000-4000-8000-000000000001", email: "-x@exemplo.com" }, 2)).http, 400);
    assert.equal(m.cli.logins.length, 0);
  });

  test("G6g: o Entrar de novo (comum) numa conta já própria continua próprio e não vai ao registro", async () => {
    await preparar();
    const { x, xId } = await proprioAqui();
    await comando("entrar_de_novo", { conta_id: xId }, 1);
    await terminarLogin("X");
    assert.equal(e().contas[x]!.proprio, true);
    assert.equal(fns("registrarConta").filter((c) => c.args[0] === "x@exemplo.com").length, 0);
    assert.equal((await abrirProprio(xId)).claudeAiOauth?.accessToken, "X7");
  });

  test("G6h: o login que volta de outra organização (a que a nuvem pôs no pedido) é descartado", async () => {
    await preparar();
    const xId = await semearComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    const antiga = e().contas[x]!.pasta;
    await comando("entrar_proprio", { conta_id: xId, email: "x@exemplo.com", organizacao_id: "00000000-0000-4000-8000-0000000000ff" }, 1);
    const l = await terminarLogin("X");
    assert.equal(l.estado, "erro");
    assert.equal(e().contas[x]!.proprio, undefined);
    assert.equal(e().contas[x]!.pasta, antiga);
    assert.equal(banco.proprios.size, 0);
    // a mesma organização passa, e a gravação leva a organização do login à nuvem
    await comando("entrar_proprio", { conta_id: xId, email: "x@exemplo.com", organizacao_id: uuidDaOrg("X") }, 2);
    assert.equal((await terminarLogin("X")).estado, "ok");
    assert.equal(e().contas[x]!.proprio, true);
    assert.equal(fns("gravarLoginProprio").at(-1)!.args[2], uuidDaOrg("X"));
  });

  test("G6w: o mesmo Entrar com o sistema dizendo Windows (nada do caminho novo depende do sistema)", async () => {
    const original = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "win32" });
    try {
      await preparar();
      const xId = await semearComum("X", "X9");
      const x = contaEstacionada(m, "X", 10, { contaId: xId });
      await comando("entrar_proprio", { conta_id: xId, email: "x@exemplo.com" }, 1);
      const l = await terminarLogin("X");
      assert.equal(l.estado, "ok");
      assert.equal(e().contas[x]!.proprio, true);
      assert.equal((await abrirProprio(xId)).claudeAiOauth?.accessToken, "X7");
    } finally {
      Object.defineProperty(process, "platform", original);
    }
  });
});
