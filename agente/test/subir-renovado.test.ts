// O login que o agente renova e põe em uso sobe ao cofre (22/12/2026). Num computador parado, o login vence, o agente o
// repõe renovado e, antes, a cópia da nuvem ficava com o login de antes, que já não renova: outro computador que pegasse
// a conta receberia um login morto. A regra vale em todo caminho que renova: reposição, troca, Corrigir, conta que chega
// do cofre, projeto separado, login próprio e o agente que religa.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { aadConta, aadProprio, cifrarLogin, decifrarLogin } from "../src/cofre/cifra.js";
import { lerChave } from "../src/ligar.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, type Montado } from "./falsos.js";

const E1 = "11111111-1111-4111-8111-111111111111";
const SO_MCP = { mcpOAuth: { servidor: { accessToken: "mcp-da-maquina" } } };
let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());
const e = () => m.agente.estado;
const subidas = (contaId: string) => banco.chamadas.filter((c) => c.fn === "devolverCofre" && c.args[0] === contaId).length;

async function preparar() {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem });
  banco.agora = () => m.relogio.agora();
  const a = await ativaEm(m, "A", 10);
  await m.agente.esperar();
  await m.agente.busca();
  return { a, aId: e().contas[a]!.contaId! };
}

/** Grava no cofre da nuvem um login desta conta, como outro computador faria. */
async function gravarNoCofre(contaId: string, tok: string, versao: number, validadeS: number) {
  const k = (await lerChave(m.guarda))!;
  const { cifrado, nonce } = cifrarLogin(k, aadConta(contaId, versao), blob(tok, true, validadeS, m.relogio.agora()));
  banco.contas.get(contaId)!.cofre = { cifrado, nonce, versao, expira_em: new Date((m.relogio.agora() + validadeS) * 1000).toISOString() };
}

async function noCofre(contaId: string) {
  const c = banco.contas.get(contaId)!.cofre!;
  return decifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, c.versao), c.cifrado, c.nonce).claudeAiOauth?.accessToken;
}

const renovaPara = (tok: string, validadeS = 28_800) => (p: string) => m.cred.d.set(p, blob(tok, true, validadeS, m.relogio.agora()));

async function voltas(n: number, passoMs = 61_000) {
  for (let i = 0; i < n; i++) {
    await m.relogio.avancar(passoMs);
    await m.agente.busca();
  }
}

/** Projeto separado com a conta desta letra, e uma sessão aberta na pasta dele: a trilha só existe depois de pedida. */
async function comProjeto(contaId: string) {
  banco.empresas = [{ id: E1, nome: "Empresa Um" }];
  banco.regras = [{ tipo: "pasta", padrao: "~/proj-e1", empresa: E1 }];
  banco.trilhas.set("pc-1", new Map([[E1, { conta: contaId, versao: 1, motivo: "conta marcada para a empresa" }]]));
  await m.agente.busca();
  const cwd = path.join(m.c.home, "proj-e1");
  fs.mkdirSync(cwd, { recursive: true });
  await m.agente.alvoPonte().trilha!({ cwd, pid: process.pid });
  await m.agente.busca();
  return e().trilhas![E1]!;
}

/** O computador ficou 2 h parado: o login venceu e o assistente saiu da conta. */
async function parado() {
  const r = await preparar();
  await m.relogio.avancar(7_200_000);
  m.cred.d.set("principal", SO_MCP);
  await m.agente.ciclo();
  m.cli.aoRenovar = renovaPara("A2");
  return r;
}

describe("login renovado pelo agente sobe ao cofre", () => {
  test("reposição da conta no computador parado: a cópia da nuvem passa a ser a renovada, uma vez só", async () => {
    const { aId } = await parado();
    await m.agente.busca();
    const antes = subidas(aId);
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "A2", "a reposição de sempre");
    await voltas(1);
    assert.equal(await noCofre(aId), "A2");
    assert.equal(subidas(aId) - antes, 1);
    await voltas(4);
    assert.equal(subidas(aId) - antes, 1, "sem renovação nova, nada sobe de novo");
  });

  test("Corrigir com o login vencido que ainda renova: sobe também", async () => {
    const { aId } = await parado();
    const r = await m.agente.consertarCredencial();
    assert.equal(r.ok, true);
    await voltas(1);
    assert.equal(await noCofre(aId), "A2");
  });

  test("troca comum: a conta que entra renovada, porque estava perto de vencer, sobe; a que entra sem renovar não", async () => {
    await preparar();
    const cId = banco.conta("c@exemplo.com").id;
    await gravarNoCofre(cId, "C1", 3, 28_800);
    const c = contaEstacionada(m, "C", 5, { contaId: cId });
    e().contas[c]!.versaoCofre = 3;
    m.cred.d.set(e().contas[c]!.pasta, blob("C1", true, 28_800, m.relogio.agora()));
    banco.atribuir("pc-1", cId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "C1");
    await voltas(2);
    assert.equal(subidas(cId), 0, "o login é o mesmo do cofre");

    const bId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(bId, "B1", 3, 60);
    const b = contaEstacionada(m, "B", 5, { contaId: bId });
    e().contas[b]!.versaoCofre = 3;
    m.cred.d.set(e().contas[b]!.pasta, blob("B1", true, 60, m.relogio.agora()));
    m.cli.aoRenovar = renovaPara("B2");
    banco.atribuir("pc-1", bId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "B2");
    await voltas(1);
    assert.equal(await noCofre(bId), "B2");
  });

  test("a cópia daqui já era mais nova que a do cofre quando a conta entrou em uso: sobe", async () => {
    await preparar();
    const bId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(bId, "B0", 3, 600);
    const b = contaEstacionada(m, "B", 5, { contaId: bId });
    e().contas[b]!.versaoCofre = 3; // a renovação de antes não chegou à nuvem: a versão é a mesma, o login não
    m.cred.d.set(e().contas[b]!.pasta, blob("B5", true, 20_000, m.relogio.agora()));
    banco.atribuir("pc-1", bId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "B5");
    await voltas(1);
    assert.equal(await noCofre(bId), "B5");
  });

  test("conta que chega do cofre com o login vencido e é renovada aqui: sobe", async () => {
    await preparar();
    const bId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(bId, "B1", 3, 3600);
    const perfil = m.api.perfil.bind(m.api);
    m.api.perfil = async (tok: string) => (tok === "B1" ? { status: 401 } : perfil(tok));
    m.cli.aoRenovar = renovaPara("B2");
    banco.atribuir("pc-1", bId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "B2");
    await voltas(1);
    assert.equal(await noCofre(bId), "B2");
  });

  test("chegou do cofre, renovou e a Anthropic não disse de quem é: o login novo volta ao cofre antes de sair daqui", async () => {
    const { a } = await preparar();
    const bId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(bId, "B1", 3, 3600);
    const perfil = m.api.perfil.bind(m.api);
    let fora = true;
    m.api.perfil = async (tok: string) => (tok === "B1" ? { status: 401 } : tok === "B2" && fora ? { status: 503 } : perfil(tok));
    m.cli.aoRenovar = renovaPara("B2");
    banco.atribuir("pc-1", bId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(e().ativa, a, "a troca espera");
    assert.equal(await noCofre(bId), "B2", "o B1 já não renova: sem isto, a conta pediria login em todos os computadores");
    fora = false;
    m.cli.aoRenovar = renovaPara("B3");
    await voltas(2);
    assert.equal(m.cred.token("principal"), "B2");
  });

  test("o agente religa com a cópia da nuvem atrasada: ao retomar a posse, sobe a do computador", async () => {
    const { a, aId } = await preparar();
    await gravarNoCofre(aId, "A0", e().contas[a]!.versaoCofre!, 60);
    m.cred.d.set("principal", blob("A1", true, 20_000, m.relogio.agora()));
    const posse = m.agente.posse!;
    posse.posses.clear();
    posse.versaoServidor.clear();
    await voltas(2);
    assert.equal(await noCofre(aId), "A1");
  });
});

describe("a subida que não deu certo", () => {
  test("a rede cai na hora: tenta de novo um minuto depois", async () => {
    const { aId } = await parado();
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    const devolver = nuvem.devolverCofre.bind(nuvem);
    let falhas = 0;
    nuvem.devolverCofre = async () => {
      falhas++;
      throw new Error("502");
    };
    await voltas(1);
    assert.equal(falhas, 1);
    nuvem.devolverCofre = devolver;
    await voltas(1);
    assert.equal(await noCofre(aId), "A2");
  });

  test("a posse venceu enquanto o computador dormia: retoma a posse e sobe", async () => {
    const { aId } = await parado();
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    const devolver = nuvem.devolverCofre.bind(nuvem);
    let recusas = 0;
    nuvem.devolverCofre = async () => {
      recusas++;
      banco.posse.delete(aId);
      return { ok: false, versao: null, erro: "sem posse da conta" };
    };
    await voltas(1);
    assert.equal(recusas, 1);
    nuvem.devolverCofre = devolver;
    await voltas(2);
    assert.equal(await noCofre(aId), "A2");
  });

  test("as sessões renovam de novo durante a subida: a segunda renovação também sobe", async () => {
    const { aId } = await parado();
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    const devolver = nuvem.devolverCofre.bind(nuvem);
    let vezes = 0;
    nuvem.devolverCofre = async (...args: Parameters<typeof devolver>) => {
      const r = await devolver(...args);
      if (++vezes === 1) {
        m.cred.d.set("principal", blob("A3", true, 40_000, m.relogio.agora()));
        await m.agente.trocador.conferirPrincipal();
      }
      return r;
    };
    await voltas(1);
    assert.equal(await noCofre(aId), "A2");
    await voltas(1);
    assert.equal(await noCofre(aId), "A3");
  });

  test("a nuvem tem outra versão, com um login que vence antes: o daqui sobe", async () => {
    const { a, aId } = await parado();
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    await gravarNoCofre(aId, "A0", e().contas[a]!.versaoCofre! + 3, 60);
    await voltas(3);
    assert.equal(await noCofre(aId), "A2");
  });

  test("a nuvem tem outra versão, com um login que vence depois: o de lá fica", async () => {
    const { a, aId } = await parado();
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    await gravarNoCofre(aId, "A9", e().contas[a]!.versaoCofre! + 3, 40_000);
    await voltas(4);
    assert.equal(await noCofre(aId), "A9");
  });

  test("outro computador gravou um login mais novo nesse meio tempo: o dele fica", async () => {
    const { a, aId } = await parado();
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    const devolver = nuvem.devolverCofre.bind(nuvem);
    nuvem.devolverCofre = async () => {
      banco.posse.delete(aId);
      return { ok: false, versao: null, erro: "sem posse da conta" };
    };
    await voltas(1);
    nuvem.devolverCofre = devolver;
    await gravarNoCofre(aId, "A9", e().contas[a]!.versaoCofre! + 3, 40_000);
    await voltas(3);
    assert.equal(await noCofre(aId), "A9");
  });
});

describe("outro computador renovou a conta enquanto este dormia", () => {
  /** O cofre com o A9, mais novo que o A2 em uso aqui, e a posse retomada. */
  async function outroRenovou() {
    const { a, aId } = await parado();
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "A2");
    banco.posse.delete(aId);
    m.agente.posse!.posses.clear();
    await gravarNoCofre(aId, "A9", e().contas[a]!.versaoCofre! + 3, 40_000);
    await voltas(1);
    assert.equal(m.agente.posse!.posses.get(a), "uso");
    return aId;
  }

  test("a conta sai de uso aqui: o login velho não sobe por cima, e a posse é solta", async () => {
    const aId = await outroRenovou();
    const bId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(bId, "B1", 3, 28_800);
    const b = contaEstacionada(m, "B", 5, { contaId: bId });
    e().contas[b]!.versaoCofre = 3;
    m.cred.d.set(e().contas[b]!.pasta, blob("B1", true, 28_800, m.relogio.agora()));
    const a = e().ativa!;
    banco.atribuir("pc-1", bId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(e().ativa, b);
    assert.equal(m.agente.posse!.posses.has(a), true, "a que saiu segue na mão até a hora da saída");
    const daTroca = banco.chamadas.length; // o cadastro da conta também solta a posse: só vale o que vier depois daqui
    await voltas(2);
    assert.equal(await noCofre(aId), "A9");
    const depois = banco.chamadas.slice(daTroca).filter((c) => c.args[0] === aId).map((c) => c.fn);
    assert.ok(depois.includes("soltarPosse"), "solta na hora, sem esperar a posse vencer");
    assert.equal(m.agente.posse!.temPosse(a), false, "a conta não fica presa na lista de saída");
  });

  test("o serviço desliga: o login velho não sobe por cima", async () => {
    const aId = await outroRenovou();
    await m.agente.desligar();
    assert.equal(await noCofre(aId), "A9");
  });
});

describe("o login em uso é mesmo da conta?", () => {
  test("projeto separado: entraram em outra conta dentro da trilha, e o login dela não sobe no nome da conta do projeto", async () => {
    await preparar();
    const bId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(bId, "B1", 3, 28_800);
    const b = contaEstacionada(m, "B", 5, { contaId: bId });
    e().contas[b]!.versaoCofre = 3;
    m.cred.d.set(e().contas[b]!.pasta, blob("B1", true, 28_800, m.relogio.agora()));
    const t = await comProjeto(bId);
    assert.equal(t.conta, b);
    m.cred.d.set(t.pasta, blob("C7", true, 40_000, m.relogio.agora()));
    await voltas(3);
    assert.equal(await noCofre(bId), "B1");
    m.cred.d.set(t.pasta, blob("B2", true, 40_000, m.relogio.agora()));
    await voltas(2);
    assert.equal(await noCofre(bId), "B2", "a renovação da própria conta segue subindo");
  });

  test("entraram em outra conta à mão e a Anthropic não diz de quem é: o login dela não sobe no nome da conta de antes", async () => {
    const { a, aId } = await parado();
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    const reposto = m.cred.d.get("principal")!;
    assert.equal(m.cred.token("principal"), "A2");
    m.api.semRede = true;
    m.cred.d.set("principal", blob("B7", true, 40_000, m.relogio.agora()));
    const antes = subidas(aId);
    await voltas(3);
    assert.equal(e().ativa, a, "sem a resposta, a conta em uso ainda consta como a de antes");
    assert.equal(subidas(aId), antes);
    m.cred.d.set("principal", reposto);
    await voltas(2);
    assert.equal(await noCofre(aId), "A2", "de volta à conta de antes, o login dela sobe");
  });

  test("o serviço desliga com um login renovado há pouco, que a conferência ainda não viu: sobe na saída", async () => {
    const { aId } = await preparar();
    m.cred.d.set("principal", blob("A5", true, 28_800, m.relogio.agora()));
    await m.agente.desligar();
    assert.equal(await noCofre(aId), "A5");
  });

  test("o serviço desliga com o login de outra conta na principal: não sobe no nome da conta de antes", async () => {
    const { aId } = await preparar();
    m.cred.d.set("principal", blob("B7", true, 28_800, m.relogio.agora()));
    await m.agente.desligar();
    assert.notEqual(await noCofre(aId), "B7");
  });
});

describe("os outros lugares onde uma conta entra em uso", () => {
  test("projeto separado: a conta que entra renovada na trilha sobe", async () => {
    await preparar();
    const bId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(bId, "B1", 3, 60);
    const b = contaEstacionada(m, "B", 5, { contaId: bId });
    e().contas[b]!.versaoCofre = 3;
    m.cred.d.set(e().contas[b]!.pasta, blob("B1", true, 60, m.relogio.agora()));
    m.cli.aoRenovar = renovaPara("B2");
    assert.equal((await comProjeto(bId)).conta, b);
    await voltas(2);
    assert.equal(await noCofre(bId), "B2");
    const antes = subidas(bId);
    await voltas(3);
    assert.equal(subidas(bId), antes, "sem renovação nova, nada sobe de novo");
  });

  test("login próprio reposto renovado: vai ao cofre próprio e nunca ao comum", async () => {
    const { a } = await preparar();
    void a;
    const xId = banco.conta("x@exemplo.com").id;
    await gravarNoCofre(xId, "X9", 5, 28_800);
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    Object.assign(e().contas[x]!, { proprio: true, versaoProprio: null });
    assert.equal(await m.agente.posse!.devolverProprio(x), true);
    banco.atribuir("pc-1", xId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(e().ativa, x);
    await m.relogio.avancar(7_200_000);
    m.cred.d.set("principal", SO_MCP);
    await m.agente.ciclo();
    m.cli.aoRenovar = renovaPara("X2");
    await m.agente.busca();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "X2");
    await voltas(1);
    const p = banco.proprios.get(`${xId}|pc-1`)!;
    const login = decifrarLogin((await lerChave(m.guarda))!, aadProprio(xId, "pc-1", p.versao), p.cifrado, p.nonce);
    assert.equal(login.claudeAiOauth?.accessToken, "X2");
    assert.equal(subidas(xId), 0);
    assert.equal(await noCofre(xId), "X9", "o login do outro computador segue como estava");
  });
});
