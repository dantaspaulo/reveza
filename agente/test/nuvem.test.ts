// O agente com a nuvem (falsa, com as regras das funções agente_*): atribuição, posse, cofre, leitura com posse,
// comandos, sombra e sem internet.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { aadConta, aadRegistro, cifrarLogin, decifrarLogin } from "../src/cofre/cifra.js";
import { lerChave } from "../src/ligar.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, OpenBotFalso, type Montado } from "./falsos.js";

let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());
const e = () => m.agente.estado;
const pasta = (id: string) => e().contas[id]!.pasta;

async function preparar(opcoes: { sombra?: boolean; chave?: Buffer | null; exec?: import("../src/util/executor.js").Executor; openbot?: OpenBotFalso } = {}) {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem, ...opcoes });
  banco.agora = () => m.relogio.agora();
}

/** Conta que existe na nuvem com o login no cofre (cifrado com a chave deste computador). */
async function semear(letra: string, versao = 2, tok = letra + "1") {
  const c = banco.conta(`${letra.toLowerCase()}@exemplo.com`);
  const k = (await lerChave(m.guarda))!;
  const { cifrado, nonce } = cifrarLogin(k, aadConta(c.id, versao), blob(tok, true, 3600, m.relogio.agora()));
  c.cofre = { cifrado, nonce, versao, expira_em: null };
  return c.id;
}

async function abrir(contaId: string) {
  const c = banco.contas.get(contaId)!;
  const k = (await lerChave(m.guarda))!;
  return decifrarLogin(k, aadConta(contaId, c.cofre!.versao), c.cofre!.cifrado, c.cofre!.nonce);
}

const fns = (fn: string) => banco.chamadas.filter((c) => c.fn === fn);

describe("partida com nuvem", () => {
  test("registra o computador, a nuvem atribui a conta que já estava nele e o agente pega a posse de uso", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar(); // a conta adotada entra na nuvem
    const contaId = e().contas[a]!.contaId!;
    assert.ok(contaId);
    await m.agente.busca();
    assert.equal(fns("registrar").length, 1);
    assert.equal(fns("ola")[0]!.args[2], "a@exemplo.com", "p_conta_local leva o e-mail da conta em uso");
    assert.equal(banco.atribuicao.get("pc-1")!.conta, contaId);
    assert.equal(banco.posse.get(contaId)!.pc, "pc-1");
    assert.equal(banco.posse.get(contaId)!.motivo, "uso");
  });

  test("conta adotada vai ao cofre com o dado associado definitivo (conta_id|versão), não o de registro", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const contaId = e().contas[a]!.contaId!;
    assert.equal(banco.contas.get(contaId)!.cofre!.versao, 2);
    assert.equal((await abrir(contaId)).claudeAiOauth?.accessToken, "A1");
  });

  test("chave que não é a da instalação (impressão diferente na nuvem): nenhum login vai ao cofre, e o agente avisa uma vez", async () => {
    await preparar();
    banco.cofreImpressao = "f".repeat(32);
    banco.config = { ...banco.config, cofre_impressao: "f".repeat(32) };
    await m.agente.busca();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    assert.equal(fns("registrarConta").length, 0, "nada cifrado com a chave que não é a da instalação");
    assert.equal(fns("devolverCofre").length, 0);
    assert.equal(e().eventos.filter((x) => (x.dados as { motivo?: string } | undefined)?.motivo === "impressao_diferente").length, 1);
  });

  test("sem a chave do cofre, a conta fica só neste computador e o agente avisa", async () => {
    await preparar({ chave: null });
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    assert.equal(fns("registrarConta").length, 0);
    assert.ok(e().eventos.some((x) => /falta a chave do cofre/.test(x.texto)));
  });
});

describe("atribuição", () => {
  async function comAeB() {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    return { a, b, aId: e().contas[a]!.contaId!, bId };
  }

  test("a nuvem atribui outra conta: pega a posse, troca, e a que saiu volta ao cofre antes de soltar", async () => {
    const { a, b, aId, bId } = await comAeB();
    m.cred.d.set("principal", blob("A5")); // as sessões renovaram A (o agente só vê na hora da troca)
    banco.atribuir("pc-1", bId, "chegou a 95%");
    await m.agente.busca();
    assert.equal(e().ativa, b);
    assert.equal(m.cred.token("principal"), "B1");
    assert.equal(banco.posse.get(bId)!.motivo, "uso");
    assert.ok(banco.posse.get(aId), "a que saiu fica com a posse até a conferência da troca passar");
    m.relogio.t += 25;
    await m.agente.busca();
    assert.equal(banco.posse.get(aId), undefined, "depois solta");
    assert.equal((await abrir(aId)).claudeAiOauth?.accessToken, "A5", "o cofre ficou com o login mais novo de A");
    const ordem = banco.chamadas.filter((c) => c.args[0] === aId && (c.fn === "devolverCofre" || c.fn === "soltarPosse")).map((c) => c.fn);
    assert.deepEqual(ordem.slice(-2), ["devolverCofre", "soltarPosse"], "devolve antes de soltar");
    assert.equal(m.cred.token(pasta(a)), "A5");
    // 0.17.0: a troca vai à nuvem com os ids de lá, para o painel contar as trocas de cada empresa
    const troca = banco.eventos.find((x) => x.tipo === "troca")!;
    assert.deepEqual(
      { de: (troca.dados as Record<string, unknown>).de_nuvem, para: (troca.dados as Record<string, unknown>).para_nuvem },
      { de: aId, para: bId },
    );
    assert.equal((troca.dados as Record<string, unknown>).para, b, "o id deste computador continua no evento");
  });

  test("posse recusada (outro computador tem a conta): não troca", async () => {
    const { b, bId } = await comAeB();
    banco.atribuir("pc-1", bId);
    banco.posse.set(bId, { pc: "pc-2", motivo: "leitura", expira: m.relogio.agora() + 60 });
    await m.agente.busca();
    assert.notEqual(e().ativa, b);
    assert.equal(m.cred.token("principal"), "A1");
  });

  test("cofre mais novo que a cópia local entra no lugar dela antes da troca", async () => {
    const { bId } = await comAeB();
    await semear("B", 5, "B9");
    banco.atribuir("pc-1", bId);
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "B9");
  });

  test("gravação de registro antiga com versão nova não troca a cópia local mais nova", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const c = banco.conta("b@exemplo.com");
    const id = contaEstacionada(m, "B", 3, { contaId: c.id });
    e().contas[id]!.versaoCofre = 1;
    m.cred.d.set(pasta(id), blob("B-local", true, 7200, m.relogio.agora()));
    const k = (await lerChave(m.guarda))!;
    const velho = cifrarLogin(k, aadRegistro("b@exemplo.com"), blob("B-velho", true, 600, m.relogio.agora()));
    c.cofre = { ...velho, versao: 9, expira_em: null };
    await m.agente.posse!.sincronizar(id, c.cofre);
    assert.equal(m.cred.token(pasta(id)), "B-local");
  });

  test("cópia do cofre nunca entra por cima da conta em uso", async () => {
    const { a, aId } = await comAeB();
    m.cred.d.set("principal", blob("A7"));
    await m.agente.trocador.conferirPrincipal();
    const k = (await lerChave(m.guarda))!;
    const velho = cifrarLogin(k, aadConta(aId, 9), blob("A0"));
    banco.contas.get(aId)!.cofre = { ...velho, versao: 9, expira_em: null };
    const copia = m.cred.token(pasta(a));
    const versao = e().contas[a]!.versaoCofre;
    await m.agente.posse!.sincronizar(a, banco.contas.get(aId)!.cofre!);
    assert.equal(m.cred.token("principal"), "A7");
    assert.equal(m.cred.token(pasta(a)), copia, "nem a cópia guardada da conta em uso é trocada");
    assert.equal(e().contas[a]!.versaoCofre, versao);
  });

  test("conta que só a nuvem conhece chega do cofre e entra em uso", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const cId = await semear("C", 3);
    banco.atribuir("pc-1", cId);
    await m.agente.busca();
    const c = Object.values(e().contas).find((x) => x.email === "c@exemplo.com")!;
    assert.ok(c);
    assert.equal(c.contaId, cId);
    assert.equal(e().ativa, c.id);
    assert.equal(m.cred.token("principal"), "C1");
    assert.ok(fs.existsSync(c.pasta));
  });

  test("conta sem login guardado: não troca e não martela a cada busca", async () => {
    const { b, bId } = await comAeB();
    m.cred.d.set(pasta(b), blob("B1", false));
    banco.contas.get(bId)!.cofre = null;
    banco.atribuir("pc-1", bId);
    await m.agente.busca();
    await m.agente.busca();
    assert.notEqual(e().ativa, b);
    assert.equal(fns("pegarPosse").filter((x) => x.args[0] === bId && x.args[1] === "uso").length, 1);
  });
});

describe("troca que não firmou vira alerta", () => {
  async function semLogin(opcoes: { sombra?: boolean } = {}) {
    await preparar(opcoes);
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    m.cred.d.set(pasta(b), blob("B1", false)); // B não tem login: a troca para ela não entra
    banco.contas.get(bId)!.cofre = null;
    banco.atribuir("pc-1", bId, "chegou a 95%");
    return { a, b, aId: e().contas[a]!.contaId!, bId };
  }
  const atrib = (bId: string, versao = 1) => ({ conta_id: bId, email: "b@exemplo.com", versao, motivo: "chegou a 95%" });
  const alertas = () => e().eventos.filter((x) => (x.dados as { motivo?: string } | undefined)?.motivo === "troca_falhou");

  test("3 tentativas em 5 min: um erro com o motivo e os ids da nuvem, que sobe; um só por sequência", async () => {
    const { aId, bId } = await semLogin();
    for (let i = 0; i < 5; i++) {
      assert.equal((await m.agente.aplicarAtribuicao(atrib(bId))).ok, false);
      m.relogio.t += 61;
    }
    assert.equal(alertas().length, 0, "4 min ainda não é alerta");
    await m.agente.aplicarAtribuicao(atrib(bId));
    assert.equal(alertas().length, 1);
    assert.equal(alertas()[0]!.tipo, "erro");
    assert.deepEqual(alertas()[0]!.dados, { motivo: "troca_falhou", de: aId, para: bId });
    assert.match(alertas()[0]!.texto, /b@exemplo\.com não firmou em 5 min \(6 tentativas\)/);
    assert.doesNotMatch(alertas()[0]!.texto, /não entregou/, "a posse veio; quem falhou foi a troca");
    await m.agente.esperar();
    assert.ok(banco.eventos.some((x) => x.tipo === "erro" && (x.dados as { motivo?: string }).motivo === "troca_falhou"), "vai à nuvem");
    for (let i = 0; i < 5; i++) {
      m.relogio.t += 61;
      await m.agente.aplicarAtribuicao(atrib(bId, 2)); // versão nova da mesma conta: a mesma sequência
    }
    assert.equal(alertas().length, 1, "não repete na mesma sequência");
  });

  test("a troca que firma zera a sequência; a próxima falha volta a contar do começo", async () => {
    const { a, b, bId } = await semLogin();
    for (let i = 0; i < 4; i++) {
      await m.agente.aplicarAtribuicao(atrib(bId));
      m.relogio.t += 61;
    }
    m.cred.d.set(pasta(b), blob("B1", true, 3600, m.relogio.agora())); // B ganhou login
    const r = await m.agente.aplicarAtribuicao(atrib(bId));
    assert.equal(r.ok, true, r.erro);
    assert.equal(e().ativa, b);
    assert.ok((await m.agente.trocador.trocar(a, "teste")).ok); // A volta (pela mão de alguém) e B perde o login
    m.cred.d.set(pasta(b), blob("B1", false));
    m.relogio.t += 61;
    await m.agente.aplicarAtribuicao(atrib(bId, 2));
    assert.equal(alertas().length, 0, "sem a sequência zerada, esta já seria a 5ª tentativa em 5 min");
    for (let i = 0; i < 5; i++) {
      m.relogio.t += 61;
      await m.agente.aplicarAtribuicao(atrib(bId, 2));
    }
    assert.equal(alertas().length, 1, "a sequência nova chega a 5 min e avisa");
  });

  test("a nuvem manda outra conta: começa sequência nova", async () => {
    const { bId } = await semLogin();
    const cId = banco.conta("c@exemplo.com").id; // C sem cofre: nunca entra
    for (let i = 0; i < 3; i++) {
      await m.agente.aplicarAtribuicao(atrib(bId));
      m.relogio.t += 120;
    }
    banco.atribuir("pc-1", cId);
    await m.agente.aplicarAtribuicao({ conta_id: cId, email: "c@exemplo.com", versao: 2, motivo: "x" });
    assert.equal(alertas().length, 0, "a contagem de B não vale para C");
    for (let i = 0; i < 3; i++) {
      m.relogio.t += 120;
      await m.agente.aplicarAtribuicao({ conta_id: cId, email: "c@exemplo.com", versao: 2, motivo: "x" });
    }
    assert.equal(alertas().length, 1);
    assert.match(alertas()[0]!.texto, /c@exemplo\.com/);
  });

  test("o conserto da credencial e o modo sombra não viram alerta", async () => {
    const { bId } = await semLogin();
    for (let i = 0; i < 6; i++) {
      await m.agente.aplicarAtribuicao(atrib(bId), true);
      m.relogio.t += 120;
    }
    assert.equal(alertas().length, 0, "conserto: quem pediu já vê o erro no painel");
    m.limpar();
    const s = await semLogin({ sombra: true });
    for (let i = 0; i < 6; i++) {
      await m.agente.aplicarAtribuicao(atrib(s.bId));
      m.relogio.t += 120;
    }
    assert.equal(alertas().length, 0);
  });
});

describe("leitura e renovação com posse", () => {
  test("conta parada é lida com posse curta, o número vai à nuvem e a posse é solta", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    m.agente.online = true;
    const bId = await semear("B");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.api.usos.B = 44;
    await m.agente.lerUsoConta(b);
    assert.equal(e().contas[b]!.janelas[0]!.pct, 44);
    assert.ok(banco.janelas.some((j) => j.conta_id === bId && j.pct === 44), "a nuvem aceitou o número (havia posse)");
    assert.equal(banco.posse.get(bId), undefined);
    assert.equal(fns("pegarPosse").find((x) => x.args[0] === bId)!.args[1], "leitura");
  });

  test("sem posse (a conta é de outro computador) não lê nem renova", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    m.agente.online = true;
    const bId = await semear("B");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    m.cred.d.set(pasta(b), blob("B1", true, 30));
    banco.atribuicao.set("pc-2", { conta: bId, versao: 1, motivo: "x" });
    await m.agente.lerUsoConta(b);
    assert.equal(m.cli.renovacoes.length, 0);
    assert.ok(!m.api.usosPedidos.includes("B1"));
  });

  test("conta parada vencida: posse de renovação, renova, devolve o login novo ao cofre e solta", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    m.agente.online = true;
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    const k = (await lerChave(m.guarda))!;
    const vencido = cifrarLogin(k, aadConta(bId, 2), blob("B1", true, 30, m.relogio.agora()));
    banco.contas.get(bId)!.cofre = { ...vencido, versao: 2, expira_em: null };
    m.cred.d.set(pasta(b), blob("B1", true, 30, m.relogio.agora()));
    m.cli.aoRenovar = (p) => m.cred.d.set(p, blob("B2", true, 7200, m.relogio.agora()));
    await m.agente.lerUsoConta(b);
    const posse = fns("pegarPosse").find((x) => x.args[0] === bId)!;
    assert.equal(posse.args[1], "renovacao");
    assert.ok((posse.args[2] as number) >= 2 * 120, "a posse cobre os dois passos da renovação");
    assert.equal(m.cli.renovacoes.length, 1);
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B2");
    assert.equal(banco.contas.get(bId)!.cofre!.versao, 3);
    assert.equal(banco.posse.get(bId), undefined);
  });

  test("as sessões renovaram a conta em uso: a cópia nova sobe ao cofre", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const aId = e().contas[a]!.contaId!;
    m.cred.d.set("principal", blob("A2"));
    await m.agente.trocador.conferirPrincipal();
    m.relogio.t += 61;
    await m.agente.busca();
    assert.equal((await abrir(aId)).claudeAiOauth?.accessToken, "A2");
  });
});

describe("sem internet e modo sombra", () => {
  test("sem internet: mantém a conta atual e segue tentando", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    banco.foraDoAr = true;
    await m.agente.busca();
    assert.equal(m.agente.online, false);
    assert.equal(e().ativa, a);
    assert.equal(m.cred.token("principal"), "A1");
    assert.ok(m.log.linhas.some((l) => /mantenho a conta atual/.test(l)));
    banco.foraDoAr = false;
    await m.agente.busca();
    assert.equal(m.agente.online, true);
  });

  test("sombra: lê e decide, mas não pega posse, não troca, não responde comando e registra o que faria", async () => {
    await preparar({ sombra: true });
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const bId = await semear("B");
    contaEstacionada(m, "B", 3, { contaId: bId });
    banco.atribuir("pc-1", bId, "chegou a 95%");
    banco.comandos.push({ id: 7, acao: "atualizar", corpo: {}, pc: "pc-1", estado: "pendente" });
    const gravacoes = m.cred.gravacoes.length;
    await m.agente.busca();
    assert.equal(e().ativa, a);
    assert.equal(m.cred.gravacoes.length, gravacoes);
    assert.equal(fns("pegarPosse").length, 0);
    assert.equal(fns("registrarConta").length, 0);
    assert.equal(fns("reservarComando").length, 0);
    assert.equal(banco.comandos[0]!.estado, "pendente");
    assert.ok(m.log.linhas.some((l) => l.includes("faria: pegar a posse e trocar para b@exemplo.com")));
    assert.ok(m.log.linhas.some((l) => l.includes("faria: reservar e responder o comando 7")));
  });
});

describe("ciclo de vida", () => {
  test("a nuvem estava fora quando a conta apareceu: o registro é tentado de novo depois", async () => {
    await preparar();
    banco.foraDoAr = true;
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    assert.equal(e().contas[a]!.contaId, null);
    banco.foraDoAr = false;
    await m.agente.busca();
    assert.ok(e().contas[a]!.contaId, "registrada na volta da nuvem");
    await m.agente.busca(); // na busca seguinte a nuvem atribui a conta local e o agente pega a posse de uso
    assert.equal(banco.posse.get(e().contas[a]!.contaId!)!.motivo, "uso");
  });

  test("a chave do cofre chega depois (reveza ligar em outro processo): o agente relê e a conta entra na nuvem", async () => {
    await preparar({ chave: null });
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    assert.equal(e().contas[a]!.contaId, null);
    const { novaChave } = await import("../src/cofre/cifra.js");
    await m.guarda.gravar("chave-cofre", novaChave().toString("base64"));
    m.relogio.t += 400;
    await m.agente.busca();
    assert.ok(e().contas[a]!.contaId);
  });

  test("posse que ficou de antes de o agente cair volta ao cofre e é solta na primeira busca", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const bId = await semear("B");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B4"));
    banco.posse.set(bId, { pc: "pc-1", motivo: "uso", expira: m.relogio.agora() + 120 }); // de antes de cair
    await m.agente.busca();
    assert.equal(banco.posse.get(bId), undefined);
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B4");
  });

  test("partida sem posse de antes: a faxina não registra erro de cofre", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const b = await semear("B");
    contaEstacionada(m, "B", 3, { contaId: b });
    await m.agente.busca();
    assert.ok(!m.log.linhas.some((l) => l.includes("recusou a versão nova")), m.log.linhas.join("\n"));
  });

  test("desligar: a conta em uso sobe ao cofre e fica com a posse; as paradas na mão são soltas", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const aId = e().contas[a]!.contaId!;
    const bId = await semear("B");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    await m.agente.posse!.pegar(b, "leitura", 90);
    m.cred.d.set("principal", blob("A6"));
    await m.agente.desligar();
    assert.equal((await abrir(aId)).claudeAiOauth?.accessToken, "A6");
    assert.ok(banco.posse.get(aId), "a posse de uso fica (vence sozinha)");
    assert.equal(banco.posse.get(bId), undefined);
  });

  test("sombra com nuvem: a decisão local roda e o log diz uma vez que trocaria", async () => {
    await preparar({ sombra: true });
    await ativaEm(m, "A", 97);
    contaEstacionada(m, "B", 3);
    await m.agente.esperar();
    await m.agente.agir();
    await m.agente.agir();
    const linhas = m.log.linhas.filter((l) => l.includes("faria: trocar para b@exemplo.com"));
    assert.equal(linhas.length, 1);
    assert.equal(m.cred.token("principal"), "A1");
  });

  test("sombra não aplica a configuração da nuvem (segue a local, importada do roteador)", async () => {
    await preparar({ sombra: true });
    e().config.auto = true;
    banco.config.auto = false;
    await m.agente.busca();
    assert.equal(e().config.auto, true);
  });
});

describe("comandos do painel", () => {
  async function comComando(acao: string, corpo: Record<string, unknown> = {}, id = 1) {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    banco.comandos.push({ id, acao, corpo, pc: "pc-1", estado: "pendente" });
    await m.agente.busca();
    await m.agente.emEspera;
    return banco.comandos.find((c) => c.id === id)!;
  }

  test("atualizar: reserva, roda e responde 200", async () => {
    const c = await comComando("atualizar");
    assert.equal(c.estado, "feito");
    assert.equal(c.http, 200);
  });

  test("retomar_sessao: só sessão que ainda espera, e na pasta da transcrição", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const sessao = "77777777-0000-4000-8000-000000000007";
    const dir = path.join(m.c.projetos, "-p");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${sessao}.jsonl`), JSON.stringify({ sessionId: sessao, cwd: m.c.base }) + "\n");
    e().fila.unshift({ sessao, cwd: "/tmp/outra", tipo: "headless", em: m.relogio.agora(), estado: "aguardando", conta: null });
    const comTela = "00000000-0000-4000-8000-0000000000aa";
    e().fila.unshift({ sessao: comTela, cwd: "/tmp/outra", tipo: "interativa", em: m.relogio.agora(), estado: "aguardando", conta: null });
    banco.comandos.push({ id: 1, acao: "retomar_sessao", corpo: { sessao }, pc: "pc-1", estado: "pendente" });
    banco.comandos.push({ id: 2, acao: "retomar_sessao", corpo: { sessao }, pc: "pc-1", estado: "pendente" });
    banco.comandos.push({ id: 3, acao: "retomar_sessao", corpo: { sessao: comTela }, pc: "pc-1", estado: "pendente" });
    await m.agente.busca();
    assert.deepEqual(m.cli.retomadas, [{ sessao, cwd: m.c.base }]);
    assert.equal(banco.comandos.find((c) => c.id === 1)!.http, 200);
    assert.equal(banco.comandos.find((c) => c.id === 2)!.http, 409, "a segunda vez é recusada");
    assert.equal(banco.comandos.find((c) => c.id === 3)!.http, 409, "sessão com tela não é retomada no terminal por cima");
  });

  test("retomar_sessao: conversa de agente do OpenBot é recusada (ele a reabre sozinho; seria uma segunda cópia)", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const sessao = "66666666-0000-4000-8000-000000000006";
    const pasta = path.join(m.c.home, "OpenBot", "Agents", "agent-2222");
    fs.mkdirSync(pasta, { recursive: true });
    const dir = path.join(m.c.projetos, "-ob");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${sessao}.jsonl`), JSON.stringify({ sessionId: sessao, cwd: pasta, entrypoint: "openbot" }) + "\n");
    e().fila.unshift({ sessao, cwd: pasta, tipo: "headless", em: m.relogio.agora(), estado: "aguardando", conta: null });
    banco.comandos.push({ id: 1, acao: "retomar_sessao", corpo: { sessao }, pc: "pc-1", estado: "pendente" });
    await m.agente.busca();
    assert.deepEqual(m.cli.retomadas, []);
    const c = banco.comandos.find((x) => x.id === 1)!;
    assert.equal(c.http, 409);
    assert.match(JSON.stringify(c.resposta), /openbot/);
    assert.equal(e().fila.find((f) => f.sessao === sessao)!.estado, "descartada");
  });

  test("retomar_sessao: conversa que ainda tem processo vivo neste computador é recusada e segue esperando", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const sessao = "55555555-0000-4000-8000-000000000005";
    const dir = path.join(m.c.projetos, "-viva");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${sessao}.jsonl`), JSON.stringify({ sessionId: sessao, cwd: m.c.base, entrypoint: "sdk-cli" }) + "\n");
    e().fila.unshift({ sessao, cwd: m.c.base, tipo: "headless", em: m.relogio.agora(), estado: "aguardando", conta: null });
    m.cli.vivas.set(sessao, 4343);
    banco.comandos.push({ id: 1, acao: "retomar_sessao", corpo: { sessao }, pc: "pc-1", estado: "pendente" });
    await m.agente.busca();
    assert.deepEqual(m.cli.retomadas, [], "nenhuma segunda cópia");
    const c = banco.comandos.find((x) => x.id === 1)!;
    assert.equal(c.http, 409);
    assert.match(JSON.stringify(c.resposta), /ainda roda neste computador/);
    assert.equal(e().fila.find((f) => f.sessao === sessao)!.estado, "aguardando", "segue na fila para quando o processo sair");
  });

  test("o pedido \"ligar\" do painel antigo (a frase cifrada para o navegador) é recusado: saiu na 0.2.0", async () => {
    const c = await comComando("ligar", { publica: { kty: "EC", crv: "P-256", x: "a".repeat(43), y: "b".repeat(43) }, idioma: "pt-BR" });
    assert.equal(c.http, 410);
    assert.match(String((c.resposta as { erro?: string }).erro), /saiu na 0\.2\.0/);
    assert.equal(banco.ligacoes.length, 0, "nenhuma frase publicada");
  });

  test("ação desconhecida é recusada sem rodar", async () => {
    const c = await comComando("apagar_tudo");
    assert.equal(c.estado, "recusado");
    assert.equal(c.http, 403);
  });

  test("conectar: inicia o login oficial com o e-mail pedido", async () => {
    const c = await comComando("conectar", { email: "b@exemplo.com" });
    assert.equal(c.http, 200);
    assert.equal(m.cli.logins[0]!.email, "b@exemplo.com");
    assert.ok((c.resposta as Record<string, unknown>).login_id);
  });

  test("conectar e-mail fora da lista do computador (quando ela existe) é recusado", async () => {
    await preparar();
    fs.mkdirSync(m.c.base, { recursive: true });
    fs.writeFileSync(m.c.permitidas, "# só estas\nb@exemplo.com\n");
    banco.comandos.push({ id: 3, acao: "conectar", corpo: { email: "invasor@exemplo.com" }, pc: "pc-1", estado: "pendente" });
    banco.comandos.push({ id: 4, acao: "conectar", corpo: { email: "nao-e-email" }, pc: "pc-1", estado: "pendente" });
    await m.agente.busca();
    assert.equal(banco.comandos[0]!.http, 403);
    assert.equal(banco.comandos[1]!.http, 400);
    assert.equal(m.cli.logins.length, 0);
  });

  test("o mesmo comando nunca roda duas vezes", async () => {
    await comComando("atualizar", {}, 9);
    const reservas = fns("reservarComando").length;
    banco.comandos[0]!.estado = "pendente"; // a nuvem mandou de novo (a resposta se perdeu, por exemplo)
    await m.agente.busca();
    assert.equal(fns("reservarComando").length, reservas);
  });

  test("comando grande demais é recusado", async () => {
    const c = await comComando("codigo_login", { codigo: "x".repeat(5000) });
    assert.equal(c.http, 413);
  });
  test("reserva que falha (outro já pegou o comando): não roda", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    banco.comandos.push({ id: 11, acao: "conectar", corpo: { email: "b@exemplo.com" }, pc: "pc-1", estado: "pendente" });
    nuvem.reservarComando = async () => ({ ok: false, comando: null });
    await m.agente.busca();
    assert.equal(m.cli.logins.length, 0);
    assert.equal(fns("responderComando").length, 0);
  });

  test("configuração da nuvem fora da faixa é ignorada", async () => {
    await preparar();
    m.agente.aplicarConfig({ aviso: 150, troca: "95", intervalo_s: 0, modo: "turbo", auto: "sim", rodizio_minutos: 5 });
    const k = e().config;
    assert.deepEqual([k.aviso, k.troca, k.intervaloS, k.modo, k.auto, k.rodizio.minutos], [90, 95, 5, "limiar", true, 90]);
    m.agente.aplicarConfig({ aviso: 80, troca: 92, intervalo_s: 10, modo: "rodizio", auto: false, rodizio_minutos: 60, retomar_terminal: true });
    assert.deepEqual([k.aviso, k.troca, k.intervaloS, k.modo, k.auto, k.rodizio.minutos, k.retomarHeadless], [80, 92, 10, "rodizio", false, 60, true]);
  });

});

describe("relatos", () => {
  test("limite da sessão vai à nuvem na hora (agente_limite) e a busca roda em seguida", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 50);
    await m.agente.esperar();
    await m.agente.busca();
    const olas = fns("ola").length;
    await m.agente.alvoPonte().limite({ sessao: "s1", cwd: "/tmp", tipo: "interativa" });
    await m.agente.esperar();
    const lim = fns("limite")[0]!;
    assert.deepEqual(lim.args, [e().contas[a]!.contaId, "s1"]);
    assert.ok(fns("ola").length > olas);
  });

  test("tokens das transcrições vão com a conta da nuvem", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 50);
    await m.agente.esperar();
    await m.agente.busca();
    const dir = `${m.c.projetos}/-x-proj`;
    fs.mkdirSync(dir, { recursive: true });
    const linha = {
      type: "assistant",
      sessionId: "s1",
      cwd: "/x/proj",
      timestamp: new Date((m.relogio.agora() + 10) * 1000).toISOString(),
      message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 5, output_tokens: 7 } },
    };
    fs.writeFileSync(`${dir}/s1.jsonl`, JSON.stringify(linha) + "\n");
    await m.agente.registro();
    const enviadas = [...banco.tokens.values()];
    assert.equal(enviadas.length, 1);
    assert.equal(enviadas[0]!.conta_id, e().contas[a]!.contaId);
    assert.equal(enviadas[0]!.projeto, "proj");
    assert.equal(banco.sessoes.get("s1")!.respostas, 1);
  });

  test("0.20.1: antes da primeira varredura inteira desde que ligou, o uso não vai (o registro do disco pode estar atrás)", async () => {
    await preparar();
    await ativaEm(m, "A", 50);
    await m.agente.esperar();
    await m.agente.busca();
    const dir = `${m.c.projetos}/-x-proj`;
    fs.mkdirSync(dir, { recursive: true });
    const linha = {
      type: "assistant",
      sessionId: "s1",
      cwd: "/x/proj",
      timestamp: new Date((m.relogio.agora() + 10) * 1000).toISOString(),
      message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 5, output_tokens: 7 } },
    };
    fs.writeFileSync(`${dir}/s1.jsonl`, JSON.stringify(linha) + "\n");
    // a nuvem fora: a hora fica pendente, como no registro do disco de antes de uma queda
    m.agente.online = false;
    await m.agente.registro();
    assert.equal(banco.tokens.size, 0);
    // reiniciou: a nuvem voltou e há conversa nova, mas a primeira varredura ainda não terminou (orçamento estourado)
    fs.appendFileSync(`${dir}/s1.jsonl`, JSON.stringify({ ...linha, message: { ...linha.message, id: "m2" } }) + "\n");
    m.agente.online = true;
    m.agente.contador.completo = false;
    await m.agente.registro(-1);
    assert.equal(banco.tokens.size, 0, "a hora pela metade passaria por cima do valor maior que a nuvem já tinha");
    await m.agente.registro();
    assert.equal(banco.tokens.size, 1);
    assert.equal(banco.sessoes.get("s1")!.respostas, 2);
  });

  test("0.17.0: a pasta vai inteira (a raiz do git, relativa à pessoal) e os agentes do OpenBot vão quando mudam ou a cada hora", async () => {
    const ob = new OpenBotFalso();
    await preparar({ openbot: ob });
    const a = await ativaEm(m, "A", 50);
    await m.agente.esperar();
    await m.agente.busca();
    const home = m.c.home;
    // o mesmo nome curto em dois repositórios: duas pastas; dentro de uma subpasta, a raiz do git
    for (const r of ["Code/um/app", "Code/dois/app"]) fs.mkdirSync(path.join(home, r, ".git", "objects"), { recursive: true });
    fs.mkdirSync(path.join(home, "Code/um/app/sub"), { recursive: true });
    const dir = `${m.c.projetos}/-x-app`;
    fs.mkdirSync(dir, { recursive: true });
    const linha = (id: string, cwd: string, sessao: string) => JSON.stringify({
      type: "assistant",
      sessionId: sessao,
      cwd,
      timestamp: new Date((m.relogio.agora() + 10) * 1000).toISOString(),
      message: { id, model: "claude-opus-5-5", usage: { input_tokens: 5, output_tokens: 7 } },
    });
    fs.writeFileSync(`${dir}/s1.jsonl`, linha("m1", path.join(home, "Code/um/app/sub"), "s1") + "\n");
    fs.writeFileSync(`${dir}/s2.jsonl`, linha("m2", path.join(home, "Code/dois/app"), "s2") + "\n");
    ob.lista = [
      { pasta: path.join(home, "OpenBot/Agents/agent-1"), nome: "Um", titulo: "Título um" },
      { pasta: "relativa/nao", nome: "x", titulo: "x" },
    ];
    await m.agente.registro();
    const pastas = [...banco.tokens.values()].map((l) => `${l.projeto}@${l.pasta}`).sort();
    assert.deepEqual(pastas, ["app@~/Code/dois/app", "sub@~/Code/um/app"]);
    assert.equal(banco.sessoes.get("s1")!.pasta, "~/Code/um/app");
    assert.ok(![...banco.tokens.values()].some((l) => l.pasta.includes(home)), "o caminho da pasta pessoal não sai do computador");
    assert.deepEqual([...banco.agentesOpenBot.values()], [{ pasta: "~/OpenBot/Agents/agent-1", nome: "Um", titulo: "Título um" }]);
    assert.equal(fns("relatarAgentes").length, 1);
    void a;

    await m.agente.registro();
    assert.equal(ob.leituras, 1, "o banco do OpenBot é lido no máximo a cada 5 min");
    m.relogio.t += 301;
    await m.agente.registro();
    assert.equal(ob.leituras, 2);
    assert.equal(fns("relatarAgentes").length, 1, "lista igual não vai de novo antes de uma hora");
    ob.lista.push({ pasta: path.join(home, "OpenBot/Agents/agent-2"), nome: "Dois", titulo: "" });
    m.relogio.t += 301;
    await m.agente.registro();
    assert.equal(fns("relatarAgentes").length, 2, "lista mudou: vai");
    m.relogio.t += 3601;
    await m.agente.registro();
    assert.equal(fns("relatarAgentes").length, 3, "a cada hora vai de novo (o painel vê quem ainda existe)");
  });

  test("0.17.0: sem OpenBot, ou com a lista vazia, nada vai", async () => {
    const ob = new OpenBotFalso();
    await preparar({ openbot: ob });
    await m.agente.registro();
    assert.equal(fns("relatarAgentes").length, 0);
    m.limpar();
    await preparar();
    await m.agente.registro();
    assert.equal(fns("relatarAgentes").length, 0);
  });

  test("0.22.0: os agentes vão com a cadeia de pastas da barra e as pastas vão só com leitura boa", async () => {
    const ob = new OpenBotFalso();
    ob.barraEstado = () => "ok";
    ob.pastas = () => [{ id: "clientes", nome: "Clientes", pai: null }, { id: "loja", nome: "Loja", pai: "clientes" }];
    await preparar({ openbot: ob });
    const home = m.c.home;
    const um = path.join(home, "OpenBot/Agents/agent-1");
    const dois = path.join(home, "OpenBot/Agents/agent-2");
    ob.lista = [{ pasta: um, nome: "Um", titulo: "T1", secoes: ["clientes", "loja"] }, { pasta: dois, nome: "Dois", titulo: "T2" }];
    const ag = (p: string) => [...banco.agentesOpenBot.values()].find((a) => a.pasta === p) as unknown as Record<string, unknown>;
    const pastasNaNuvem = () => [...banco.secoesOpenBot.values()][0];
    await m.agente.registro();
    assert.deepEqual(ag("~/OpenBot/Agents/agent-1"), { pasta: "~/OpenBot/Agents/agent-1", nome: "Um", titulo: "T1", secoes: ["clientes", "loja"] });
    assert.deepEqual(ag("~/OpenBot/Agents/agent-2").secoes, [], "sem pasta na barra: lista vazia");
    assert.deepEqual(pastasNaNuvem(), [{ id: "clientes", nome: "Clientes", pai: null }, { id: "loja", nome: "Loja", pai: "clientes" }]);
    assert.equal(fns("relatarSecoes").length, 1);

    m.relogio.t += 301;
    await m.agente.registro();
    assert.equal(fns("relatarSecoes").length, 1, "as mesmas pastas não vão de novo antes de uma hora");
    ob.pastas = () => [{ id: "clientes", nome: "Clientes novos", pai: null }];
    m.relogio.t += 301;
    await m.agente.registro();
    assert.equal(fns("relatarSecoes").length, 2, "mudaram: vão");
    assert.equal(pastasNaNuvem()!.length, 1);

    // velha (a leitura falhou e vale a última boa): a cadeia vai como está; a lista das pastas não vai (ela troca a lista inteira)
    ob.barraEstado = () => "velha";
    ob.pastas = () => [];
    // (revisão 2) o agente que não estava na última leitura boa vai null: a nuvem mantém a cadeia que tinha
    ob.lista = [{ pasta: um, nome: "Um", titulo: "T1", secoes: ["clientes"] }, { pasta: dois, nome: "Dois", titulo: "T2", secoes: null }];
    m.relogio.t += 3601;
    await m.agente.registro();
    assert.deepEqual(ag("~/OpenBot/Agents/agent-1").secoes, ["clientes"]);
    assert.equal(ag("~/OpenBot/Agents/agent-2").secoes, null, "pasta que não se sabe: null, não lista vazia");
    assert.equal(fns("relatarSecoes").length, 2);
    assert.equal(pastasNaNuvem()!.length, 1, "a nuvem segue com as pastas da última leitura boa");

    // sem leitura nenhuma: a cadeia vai null (a nuvem mantém a que estava) e as pastas não vão
    ob.barraEstado = () => "sem_leitura";
    ob.lista = [{ pasta: um, nome: "Um", titulo: "T1" }, { pasta: dois, nome: "Dois", titulo: "T2" }];
    m.relogio.t += 301;
    await m.agente.registro();
    assert.equal(ag("~/OpenBot/Agents/agent-1").secoes, null);
    assert.equal(ag("~/OpenBot/Agents/agent-2").secoes, null);
    assert.equal(fns("relatarSecoes").length, 2);
  });

  test("0.22.0: nuvem antes da 0050 (sem a função das pastas): os agentes vão assim mesmo e as pastas tentam de novo depois", async () => {
    const ob = new OpenBotFalso();
    ob.barraEstado = () => "ok";
    ob.pastas = () => [{ id: "clientes", nome: "Clientes", pai: null }];
    await preparar({ openbot: ob });
    banco.semSecoes = true;
    ob.lista = [{ pasta: path.join(m.c.home, "OpenBot/Agents/agent-1"), nome: "Um", titulo: "T1", secoes: ["clientes"] }];
    await m.agente.registro();
    assert.equal(fns("relatarAgentes").length, 1);
    assert.equal(fns("relatarSecoes").length, 1);
    m.relogio.t += 60;
    await m.agente.registro();
    assert.equal(fns("relatarSecoes").length, 1, "a recusa não vira uma chamada a cada ciclo");
    banco.semSecoes = false;
    m.relogio.t += 301;
    await m.agente.registro();
    assert.equal(fns("relatarSecoes").length, 2);
    assert.equal([...banco.secoesOpenBot.values()][0]!.length, 1);
  });

  test("conta em uso que perdeu o login avisa a nuvem uma vez; voltando, avisa de novo", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    const contaId = e().contas[a]!.contaId!;
    await m.agente.busca();
    e().contas[a]!.precisaLogin = true;
    await m.agente.busca();
    await m.agente.busca();
    const avisos = fns("marcarLogin").filter((c) => c.args[1] === true);
    assert.equal(avisos.length, 1, "não repete a cada busca");
    assert.equal(banco.contas.get(contaId)!.precisaLogin, true);
    e().contas[a]!.precisaLogin = false;
    await m.agente.busca();
    assert.equal(banco.contas.get(contaId)!.precisaLogin, false);
  });

  test("conta fora da mão não marca login na nuvem e tenta de novo só depois de 5 min", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const b = await semear("B");
    banco.posse.set(b, { pc: "pc-2", motivo: "uso", expira: m.relogio.agora() + 3600 });
    const idLocal = contaEstacionada(m, "B", 10, { contaId: b });
    e().contas[idLocal]!.precisaLogin = true;
    await m.agente.busca();
    await m.agente.busca();
    assert.equal(fns("marcarLogin").filter((c) => c.args[0] === b).length, 1);
    assert.notEqual(banco.contas.get(b)!.precisaLogin, true);
    await m.relogio.avancar(301_000);
    await m.agente.busca();
    assert.equal(fns("marcarLogin").filter((c) => c.args[0] === b).length, 2);
  });

  test("evento local vai à nuvem só com os tipos que ela aceita", async () => {
    await preparar();
    await ativaEm(m, "A", 50);
    m.agente.trocador.evento("alerta", "teste de alerta");
    await new Promise((r) => setImmediate(r));
    assert.ok(banco.eventos.some((x) => x.tipo === "aviso" && x.texto === "teste de alerta"));
  });
});

// 09/11/2026: o AIR ficou pedindo login. A VPS pegou com --local a conta dele e, ao renovar o login, invalidou a cópia
// do AIR e a do cofre; o assistente do AIR apagou o login que não renovava, o Corrigir repunha o mesmo login morto e
// dizia "corrigido", e a nuvem seguia mandando a conta, porque ninguém contava a ela que o login tinha morrido.
describe("login morto da conta em uso", () => {
  const SO_MCP = { mcpOAuth: { servidor: { accessToken: "mcp-da-maquina" } } };
  const MORREU = () => ({ codigo: 1, saida: "", erro: "OAuth token refresh failed: invalid_grant" });

  /** A em uso e atribuída; o computador dormiu 2 h (o login de A venceu) e o assistente apagou o login. */
  async function airDepoisDeDormir() {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const aId = e().contas[a]!.contaId!;
    await m.relogio.avancar(7_200_000);
    m.cred.d.set("principal", SO_MCP);
    await m.agente.ciclo();
    return { a, aId };
  }

  test("login morto: não volta à principal, a conta fica pedindo login, a nuvem sabe na hora e a outra conta entra", async () => {
    const { a, aId } = await airDepoisDeDormir();
    m.cli.aoRenovar = MORREU;
    await m.agente.busca();
    assert.equal(m.cli.renovacoes.length, 0, "nos 2 primeiros minutos a conta pode estar a caminho: nada se mexe");
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    assert.equal(m.cli.renovacoes.length, 2, "a conta em uso renova, porque o assistente saiu dela");
    assert.equal(m.cred.token("principal"), undefined, "o login morto não volta à principal");
    assert.equal(e().contas[a]!.precisaLogin, true);
    assert.ok(e().eventos.some((x) => x.tipo === "erro" && /a@exemplo\.com: o login venceu e não renova mais/.test(x.texto)));
    assert.ok(fns("marcarLogin").some((x) => x.args[0] === aId && x.args[1] === true), "avisada com a conta na mão");
    assert.equal(banco.contas.get(aId)!.precisaLogin, true);
    // a nuvem escolhe outra (o decidir de verdade roda no agente_marcar_login): ela entra na busca seguinte
    const bId = await semear("B");
    banco.atribuir("pc-1", bId, "a conta em uso precisa entrar de novo");
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "B1");
  });

  test("login que ainda renova: a busca o repõe renovado depois de 2 minutos, e repõe de novo só depois de 10", async () => {
    const { a } = await airDepoisDeDormir();
    m.cli.aoRenovar = (p) => m.cred.d.set(p, blob("A2", true, 7200, m.relogio.agora()));
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "A2");
    assert.deepEqual(m.cred.agora("principal")!.mcpOAuth, SO_MCP.mcpOAuth, "os logins MCP da máquina ficam");
    assert.equal(e().ativa, a);
    assert.ok(e().eventos.some((x) => x.tipo === "troca" && /Pus a@exemplo\.com.*estava sem login\. Motivo: o assistente estava sem login/.test(x.texto)));
    m.cred.d.set("principal", SO_MCP);
    await m.agente.ciclo();
    await m.relogio.avancar(121_000);
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), undefined, "dentro dos 10 minutos não repõe de novo");
    await m.relogio.avancar(480_000);
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "A2");
  });

  test("conta na mão com o login morto não apaga a marca de precisar de login que outro computador pôs", async () => {
    const { a, aId } = await airDepoisDeDormir();
    // na preparação, com o login de pé, o aviso de que ela tem login era certo: conta só o que vem depois
    const antes = fns("marcarLogin").length;
    banco.contas.get(aId)!.precisaLogin = true;
    // como depois de um aviso que falhou sem rede: a nuvem não sabe o que este computador acha da conta
    (m.agente as unknown as { loginInformado: Map<string, boolean> }).loginInformado.delete(a);
    await m.agente.busca();
    assert.ok(!fns("marcarLogin").slice(antes).some((x) => x.args[0] === aId && x.args[1] === false), "sem prova de que o login funciona");
    assert.equal(banco.contas.get(aId)!.precisaLogin, true);
  });

  test("Corrigir com o login morto: diz que não deu e por quê, e a nuvem já fica sabendo", async () => {
    const { aId } = await airDepoisDeDormir();
    m.cli.aoRenovar = MORREU;
    const r = await m.agente.consertarCredencial();
    assert.equal(r.ok, false);
    assert.match(r.texto, /a@exemplo\.com venceu e não renova mais.*Entrar de novo.*a nuvem manda outra conta/);
    assert.equal(m.cred.token("principal"), undefined);
    assert.equal(banco.contas.get(aId)!.precisaLogin, true);
  });

  test("conta parada com o login morto: a nuvem sabe enquanto a posse curta está na mão", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    m.agente.online = true;
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    const k = (await lerChave(m.guarda))!;
    const vencido = cifrarLogin(k, aadConta(bId, 2), blob("B1", true, 30, m.relogio.agora()));
    banco.contas.get(bId)!.cofre = { ...vencido, versao: 2, expira_em: null };
    m.cred.d.set(pasta(b), blob("B1", true, 30, m.relogio.agora()));
    m.cli.aoRenovar = MORREU;
    await m.agente.lerUsoConta(b);
    assert.equal(e().contas[b]!.precisaLogin, true);
    const ordem = banco.chamadas.filter((c) => c.args[0] === bId && ["pegarPosse", "marcarLogin", "soltarPosse"].includes(c.fn)).map((c) => c.fn);
    assert.deepEqual(ordem, ["pegarPosse", "marcarLogin", "soltarPosse"], "avisa antes de soltar a posse");
    assert.equal(banco.contas.get(bId)!.precisaLogin, true);
  });

  test("Corrigir das contas: a reconectada em outro computador volta com o login do cofre; a morta segue pedindo login", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const k = (await lerChave(m.guarda))!;
    // B: a cópia daqui morreu e alguém entrou de novo nela em outro computador (o cofre tem a nova)
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    e().contas[b]!.precisaLogin = true;
    await semear("B", 3, "B7");
    // C: vencida aqui e no cofre, e o assistente diz que o login morreu
    const cId = await semear("C", 2, "C1");
    const c = contaEstacionada(m, "C", 3, { contaId: cId });
    e().contas[c]!.versaoCofre = 2;
    e().contas[c]!.precisaLogin = true;
    banco.contas.get(cId)!.cofre = { ...cifrarLogin(k, aadConta(cId, 2), blob("C1", true, 30, m.relogio.agora())), versao: 2, expira_em: null };
    m.cred.d.set(pasta(c), blob("C1", true, 30, m.relogio.agora()));
    m.cli.aoRenovar = MORREU;
    // D: com outro computador agora
    const dId = await semear("D");
    const d = contaEstacionada(m, "D", 3, { contaId: dId });
    e().contas[d]!.precisaLogin = true;
    banco.atribuir("pc-2", dId, "chegou a 95%");
    const r = await m.agente.consertarContas();
    assert.equal(r.ok, false, "sobrou conta pedindo login");
    assert.match(r.texto, /voltaram com o login do cofre: b@exemplo\.com/);
    assert.match(r.texto, /com outro computador agora [^;]*: d@exemplo\.com/);
    assert.match(r.texto, /precisam entrar de novo pelo painel [^;]*: c@exemplo\.com$/);
    assert.equal(e().contas[b]!.precisaLogin, false);
    assert.equal(m.cred.token(pasta(b)), "B7");
    assert.equal(banco.contas.get(cId)!.precisaLogin, true, "a morta: a nuvem fica sabendo");
    assert.equal(m.cred.token("principal"), "A1", "a conta em uso não se mexe");
  });

  test("reveza trocar --local não pega a conta que está com outro computador; livre, troca", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B");
    contaEstacionada(m, "B", 3, { contaId: bId });
    banco.atribuir("pc-2", bId, "chegou a 95%");
    const r = await m.agente.alvoPonte().trocar({ email: "b@exemplo.com", local: true });
    assert.equal(r.status, 409);
    assert.match(String((r.corpo as { erro?: unknown }).erro), /b@exemplo\.com está com outro computador/);
    assert.equal(m.cred.token("principal"), "A1", "a troca não aconteceu");
    banco.atribuicao.delete("pc-2");
    const ok = await m.agente.alvoPonte().trocar({ email: "b@exemplo.com", local: true });
    assert.equal(ok.status, 200);
    assert.equal(m.cred.token("principal"), "B1");
    assert.equal(banco.posse.get(bId), undefined, "a posse curta da conferência foi solta");
  });
});

// 16/11/2026: um computador ficou o dia sem trocar sozinho. A nuvem via a conta dele em 57% (o número de horas antes,
// reenviado a cada minuto como se fosse novo) quando ela estava em 100%; o login da conta em uso tinha morrido e o
// agente esperava "as sessões renovarem"; e o login novo de uma conta, feito em outro computador, nunca chegou ao cofre,
// porque o agente achava ter uma posse que a nuvem já tinha vencido e repetia a devolução recusada a cada 15 s.
describe("0.16.4: leitura velha, login cancelado e posse vencida", () => {
  test("leitura velha da conta em mãos não vai à nuvem como se fosse nova", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 50);
    await m.agente.esperar();
    await m.agente.busca();
    const contaId = e().contas[a]!.contaId!;
    const antes = banco.janelas.filter((j) => j.conta_id === contaId).length;
    assert.ok(antes > 0, "a leitura recente foi");
    e().contas[a]!.lidoEm = m.relogio.agora() - 901;
    await m.agente.relatarUso(true);
    assert.equal(banco.janelas.filter((j) => j.conta_id === contaId).length, antes, "a velha não foi");
    e().contas[a]!.lidoEm = m.relogio.agora();
    await m.agente.relatarUso(true);
    assert.ok(banco.janelas.filter((j) => j.conta_id === contaId).length > antes, "a nova vai");
  });

  test("conta em uso sem leitura há mais de 15 min vira alerta, uma vez, com o motivo", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 50);
    await m.agente.esperar();
    await m.agente.busca();
    m.api.statusUso["A"] = 500;
    m.relogio.t += 1000;
    e().contas[a]!.lidoEm = m.relogio.agora() - 1000;
    e().contas[a]!.erro = "leitura falhou (500)";
    await m.agente.busca();
    await m.agente.busca();
    const alertas = e().eventos.filter((x) => /Não leio o uso de a@exemplo\.com, a conta em uso/.test(x.texto));
    assert.equal(alertas.length, 1, "uma vez por episódio");
    assert.match(alertas[0]!.texto, /leitura falhou \(500\)/);
    e().contas[a]!.lidoEm = m.relogio.agora();
    await m.agente.busca();
    assert.ok(m.log.linhas.some((l) => /voltei a ler o uso de a@exemplo\.com/.test(l)));
  });

  test("cópia local emitida depois da do cofre fica, mesmo com o cofre em versão maior, e sobe na posse curta", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 5, "B-morto");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    await m.agente.posse!.com(b, "leitura", async () => true);
    assert.equal(m.cred.token(pasta(b)), "B-novo", "o login vivo não foi trocado pelo do cofre");
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B-novo", "e subiu ao cofre");
    assert.equal(banco.posse.get(bId), undefined, "a posse curta foi solta");
  });

  test("posse vencida na nuvem: sai da lista, a próxima volta pede outra, o login sobe e o erro sai uma vez só", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    const posse = m.agente.posse!;
    posse.naMao(b, "login", m.relogio.agora()); // o agente acha que tem; a nuvem não tem posse nenhuma
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    await posse.processarSaidas();
    assert.equal(m.log.linhas.filter((l) => /o cofre recusou a versão nova de b@exemplo\.com/.test(l)).length, 1);
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B-novo", "com a posse nova, o login subiu");
    assert.equal(posse.soltarDepois.has(b), false);
    assert.equal(banco.posse.get(bId), undefined);
  });

  test("saída presa (outro computador usa a conta): tenta de novo a cada 5 min, não desiste, e não troca o vivo pelo morto", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 4, "B-morto");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    banco.atribuir("pc-2", bId);
    const posse = m.agente.posse!;
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    assert.equal(posse.soltarDepois.get(b), m.relogio.agora() + 300, "fica na lista, para daqui a 5 min");
    await posse.processarSaidas();
    assert.equal(fns("pegarPosse").filter((c) => c.args[0] === bId).length, 1, "antes da hora não insiste");
    banco.atribuir("pc-2", null);
    m.relogio.t += 301;
    await posse.processarSaidas();
    assert.equal(m.cred.token(pasta(b)), "B-novo");
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B-novo");
    assert.equal(m.log.linhas.filter((l) => /saiu de uso sem posse/.test(l)).length, 1, "o aviso saiu uma vez");
  });

  test("saída presa segura a calma só por 30 min: depois segue tentando, mas a atualização não espera mais por ela", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 4, "B-morto");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    banco.atribuir("pc-2", bId);
    e().trocadaEm = 0;
    const posse = m.agente.posse!;
    posse.soltarDepois.set(b, m.relogio.agora() + 20); // a troca de agora: ainda nem chegou a hora
    assert.match(m.agente.motivoSemCalma() ?? "", /devolvida ao cofre/, "recém-marcada segura");
    await posse.processarSaidas();
    m.relogio.t += 21;
    await posse.processarSaidas();
    assert.equal(posse.soltarDepois.has(b), true, "presa: o outro computador está com ela");
    assert.equal(m.agente.momentoCalmo(), false);
    m.relogio.t += 1790;
    assert.equal(m.agente.momentoCalmo(), true, "30 min depois de entrar na lista, não segura mais");
    assert.equal(m.agente.motivoSemCalma(), null);
    assert.equal(posse.soltarDepois.has(b), true, "e segue na lista, tentando");
    banco.atribuir("pc-2", null);
    await posse.processarSaidas();
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B-novo", "o login subiu quando a conta ficou livre");
    assert.equal(posse.soltarDepois.size, 0);
  });

  test("reinício com uma saída presa: a lista volta do estado, a faxina não mexe nela e o login sobe quando a conta fica livre", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 4, "B-morto");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    banco.atribuir("pc-2", bId);
    const posse = m.agente.posse!;
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    const entrou = e().saidasPendentes?.[b];
    assert.equal(entrou, m.relogio.agora(), "o estado guarda a saída");
    // o reinício: a lista da memória some; o estado fica
    posse.soltarDepois.clear();
    (m.agente as unknown as { possesLimpas: boolean }).possesLimpas = false;
    banco.atribuir("pc-2", null);
    assert.match(m.agente.motivoSemCalma() ?? "", /devolvida ao cofre/, "logo depois do reinício, a saída do estado já segura a calma");
    const antes = fns("devolverCofre").length;
    await m.agente.busca();
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B-novo", "o login daqui subiu depois do reinício");
    assert.equal(fns("devolverCofre").length - antes, 1, "uma devolução só: a faxina da partida não tentou sem posse");
    assert.equal(posse.soltarDepois.has(b), false);
    assert.equal(e().saidasPendentes?.[b], undefined, "e saiu do estado");
  });

  test("a saída de uma conta que dá erro não segura as outras; a que não conseguiu soltar a posse fica na lista", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const xId = await semear("X", 4, "X-cofre");
    const x = contaEstacionada(m, "X", 3, { contaId: xId });
    m.cred.d.set(pasta(x), blob("", false, -60, m.relogio.agora()));
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    const posse = m.agente.posse!;
    assert.ok((await posse.pegar(x, "renovacao", 60)).ok);
    const soltar = posse.soltar.bind(posse);
    posse.soltar = async (id: string) => {
      if (id === x) throw new Error("a nuvem não respondeu");
      return soltar(id);
    };
    posse.soltarDepois.set(x, m.relogio.agora());
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    await posse.processarSaidas();
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B-novo", "a outra conta subiu");
    assert.equal(posse.soltarDepois.has(x), true, "a que não soltou fica, para tentar de novo");
    assert.equal(posse.temPosse(x), true);
    assert.equal(m.log.linhas.filter((l) => /a saída de x@exemplo\.com falhou/.test(l)).length, 1, "o erro sai uma vez");
    posse.soltar = soltar;
    await posse.processarSaidas();
    assert.equal(posse.soltarDepois.has(x), false);
    assert.equal(banco.posse.get(xId), undefined, "com a nuvem de volta, soltou");
  });

  test("conta na lista que o ciclo de saída nunca alcançou também deixa de segurar a calma em 30 min", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    e().trocadaEm = 0;
    const posse = m.agente.posse!;
    posse.soltarDepois.set("nunca-vista", m.relogio.agora() + 10 * 3600);
    assert.match(m.agente.motivoSemCalma() ?? "", /devolvida ao cofre/);
    m.relogio.t += 1801;
    assert.equal(m.agente.motivoSemCalma(), null);
    posse.marcarParaSair("nunca-vista", m.relogio.agora() + 10 * 3600);
    assert.match(m.agente.motivoSemCalma() ?? "", /devolvida ao cofre/, "uma saída nova da mesma conta segura de novo");
    posse.esquecer("nunca-vista");
    assert.equal(posse.soltarDepois.size, 0);
    assert.deepEqual(e().saidasPendentes, {}, "a conta removida sai também do estado");
    assert.equal(m.agente.motivoSemCalma(), null);
  });

  test("posse curta que não devolve não zera o prazo de 30 min de uma saída que já estava na lista", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    e().trocadaEm = 0;
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    const posse = m.agente.posse!;
    posse.marcarParaSair(b, m.relogio.agora() + 3600); // a troca: saída nova
    m.relogio.t += 1801;
    assert.equal(m.agente.motivoSemCalma(), null);
    posse.semEscrita = () => "a chave deste computador não é a da instalação"; // a devolução não passa
    await posse.com(b, "leitura", async () => true, { devolverSempre: true });
    assert.equal(posse.soltarDepois.has(b), true, "segue na lista");
    assert.equal(m.agente.motivoSemCalma(), null, "e não volta a segurar a calma");
  });

  test("posse curta da mesma conta rodando durante a saída: a saída não solta a posse dela", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 4, "B-vivo-no-cofre");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    m.cred.d.set(pasta(b), blob("", false, -60, m.relogio.agora()));
    const posse = m.agente.posse!;
    let liberar: () => void = () => undefined;
    const portao = new Promise<void>((r) => (liberar = r));
    let comRodando: Promise<unknown> | null = null;
    let posseNoMeio: unknown = "não leu";
    const cred = m.cred as unknown as { lerEstrito?: (entrada: string) => Promise<unknown> };
    cred.lerEstrito = async () => {
      if (!comRodando) {
        // o ciclo pega a posse curta de B enquanto a saída lê o chaveiro
        comRodando = posse.com(b, "renovacao", async () => {
          await portao;
          posseNoMeio = banco.posse.get(bId);
          return true;
        });
        for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      }
      return blob("", false, -60, m.relogio.agora());
    };
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    assert.ok(posse.temPosse(b), "a posse curta já estava na mão quando a leitura voltou");
    liberar();
    await comRodando;
    assert.notEqual(posseNoMeio, undefined, "a saída não soltou a posse que a posse curta usava");
    delete cred.lerEstrito;
  });

  test("login esvaziado pela renovação recusada: nada a devolver, solta a posse e sai da lista (não segura a calma)", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 4, "B-vivo-no-cofre");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 4;
    // o assistente regravou o login com o refreshToken vazio (caso de 27/11/2026)
    m.cred.d.set(pasta(b), blob("", false, -60, m.relogio.agora()));
    const posse = m.agente.posse!;
    const p = await posse.pegar(b, "renovacao", 60);
    assert.ok(p.ok);
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    assert.equal(posse.soltarDepois.has(b), false, "saiu da lista");
    assert.equal(posse.temPosse(b), false, "a posse saiu da memória");
    assert.equal(banco.posse.get(bId), undefined, "e foi solta na nuvem");
    assert.equal(fns("devolverCofre").filter((c) => c.args[0] === bId).length, 0, "nada foi ao cofre");
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B-vivo-no-cofre", "o cofre segue com a cópia dele");
    // a renovação seguinte põe a conta de novo na lista: sai de novo, sem repetir a linha no registro
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    assert.equal(posse.soltarDepois.size, 0);
    assert.equal(m.log.linhas.filter((l) => /b@exemplo\.com.*nada a devolver/.test(l)).length, 1, "o registro diz uma vez");
  });

  test("login esvaziado sem posse na memória: sai da lista sem pegar posse nenhuma", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 4, "B-vivo-no-cofre");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    m.cred.d.set(pasta(b), blob("", false, -60, m.relogio.agora()));
    const posse = m.agente.posse!;
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    assert.equal(posse.soltarDepois.has(b), false);
    assert.equal(fns("pegarPosse").filter((c) => c.args[0] === bId).length, 0, "não pediu posse para não devolver nada");
  });

  test("chaveiro sem resposta na saída: a conta fica na lista e nada sai do cofre", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    const cred = m.cred as unknown as { lerEstrito?: (entrada: string) => Promise<unknown> };
    cred.lerEstrito = async () => {
      throw new Error("o chaveiro não respondeu");
    };
    const posse = m.agente.posse!;
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    assert.equal(posse.soltarDepois.has(b), true, "segue tentando");
    assert.equal(m.cred.token(pasta(b)), "B-novo", "a cópia daqui ficou");
    delete cred.lerEstrito;
    m.relogio.t += 301;
    await posse.processarSaidas();
    assert.equal(posse.soltarDepois.has(b), false);
    assert.equal((await abrir(bId)).claudeAiOauth?.accessToken, "B-novo", "com o chaveiro de volta, o login subiu");
  });

  test("conta parada que sobe ao cofre com o login provado tira a marca de precisar de login, ainda com a posse", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    Object.assign(e().contas[b]!, { versaoCofre: 2, lidoEm: m.relogio.agora(), erro: null, fonte: "api" });
    m.cred.d.set(pasta(b), blob("B-novo", true, 7200, m.relogio.agora()));
    banco.contas.get(bId)!.precisaLogin = true;
    const posse = m.agente.posse!;
    posse.soltarDepois.set(b, m.relogio.agora());
    await posse.processarSaidas();
    assert.equal(banco.contas.get(bId)!.precisaLogin, false);
    const ordem = banco.chamadas.filter((c) => c.args[0] === bId && ["devolverCofre", "marcarLogin", "soltarPosse"].includes(c.fn)).map((c) => c.fn);
    assert.deepEqual(ordem, ["devolverCofre", "marcarLogin", "soltarPosse"]);
  });

  test("login cancelado dentro da validade: o perfil confere, ele não vai ao assistente e a nuvem sabe", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    Object.assign(e().contas[b]!, { versaoCofre: 2, lidoEm: null });
    m.api.recusados.add("B1");
    m.cli.aoRenovar = () => ({ codigo: 1, saida: "", erro: "OAuth token refresh failed: invalid_grant" });
    banco.atribuir("pc-1", bId, "pedido pelo painel");
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "A1", "o login cancelado não entrou");
    assert.equal(e().contas[b]!.precisaLogin, true);
    assert.ok(e().eventos.some((x) => x.tipo === "erro" && /b@exemplo\.com: o login foi recusado e não renova mais/.test(x.texto)));
    assert.ok(fns("marcarLogin").some((x) => x.args[0] === bId && x.args[1] === true));
  });

  test("login vivo lido há pouco entra sem conferir o perfil de novo", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const bId = await semear("B", 2, "B1");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    Object.assign(e().contas[b]!, { versaoCofre: 2, lidoEm: m.relogio.agora(), erro: null, fonte: "api" });
    m.api.recusados.add("B1"); // se conferisse, recusaria: prova de que não conferiu
    banco.atribuir("pc-1", bId);
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "B1");
  });

  test("login da conta em uso vencido e recusado, sem renovação das sessões por 15 min: a busca repõe pela cópia viva do cofre", async () => {
    await preparar();
    const a = await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    const aId = e().contas[a]!.contaId!;
    m.cred.d.set("principal", blob("A1", true, -10, m.relogio.agora()));
    m.api.recusados.add("A1");
    await m.agente.lerUsoConta(a, true);
    assert.equal(m.agente.trocador.principalMorta, null, "nos primeiros 15 min pode ser só a sessão demorando");
    // outro computador entrou de novo nela: o cofre tem o login vivo
    const k = (await lerChave(m.guarda))!;
    m.relogio.t += 16 * 60;
    const vivo = cifrarLogin(k, aadConta(aId, 9), blob("A9", true, 7200, m.relogio.agora()));
    banco.contas.get(aId)!.cofre = { ...vivo, versao: 9, expira_em: null };
    m.cred.d.set("principal", blob("A1", true, -10, m.relogio.agora()));
    await m.agente.lerUsoConta(a, true);
    assert.ok(m.agente.trocador.principalMorta, "virou login morto");
    assert.ok(e().eventos.some((x) => x.tipo === "erro" && /O assistente está com um login que não abre mais em a@exemplo\.com/.test(x.texto)));
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "A9", "a conta voltou com o login vivo do cofre");
    assert.equal(e().ativa, a);
    assert.equal(m.agente.trocador.principalMorta, null);
  });
});

// 0.26.1: a conta parada que pede login (sem login guardado, ou com o login morto) não marcava a hora da leitura. Cada
// ciclo, de 15 em 15 s, pegava a posse curta, relatava e soltava de novo, em cada computador ligado: numa instalação
// com 2 contas assim e 3 computadores, mais da metade das chamadas à nuvem, e no plano grátis do Supabase cada chamada
// pesa no disco do banco. Com o login morto, o assistente ainda rodava duas vezes a cada ciclo para tentar renovar.
// Agora ela volta a ser lida no prazo das contas paradas (5 min), e o login que volta pelo cofre chega nesse prazo.
describe("conta parada que pede login: leitura no prazo das paradas", () => {
  const MORREU = () => ({ codigo: 1, saida: "", erro: "OAuth token refresh failed: invalid_grant" });
  const posses = (id: string) => fns("pegarPosse").filter((x) => x.args[0] === id).length;

  async function comParada(): Promise<{ b: string; bId: string }> {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    m.agente.online = true;
    const bId = await semear("B");
    const b = contaEstacionada(m, "B", 3, { contaId: bId });
    e().contas[b]!.versaoCofre = 2;
    return { b, bId };
  }

  async function ciclosDe15s(n: number) {
    for (let i = 0; i < n; i++) {
      await m.relogio.avancar(15_000);
      await m.agente.ciclo();
    }
  }

  test("sem login aqui nem no cofre: uma posse curta a cada 5 min, não a cada ciclo", async () => {
    const { b, bId } = await comParada();
    m.cred.d.delete(pasta(b));
    banco.contas.get(bId)!.cofre = null;
    await m.agente.ciclo();
    assert.equal(posses(bId), 1);
    assert.equal(e().contas[b]!.precisaLogin, true);
    await ciclosDe15s(4);
    assert.equal(posses(bId), 1, "dentro dos 5 min, nenhuma posse a mais");
    await m.relogio.avancar(241_000);
    await m.agente.ciclo();
    assert.equal(posses(bId), 2, "passados os 5 min, lê de novo");
  });

  test("login morto: o assistente tenta renovar uma vez a cada 5 min, não a cada ciclo", async () => {
    const { b, bId } = await comParada();
    const k = (await lerChave(m.guarda))!;
    const vencido = cifrarLogin(k, aadConta(bId, 2), blob("B1", true, 30, m.relogio.agora()));
    banco.contas.get(bId)!.cofre = { ...vencido, versao: 2, expira_em: null };
    m.cred.d.set(pasta(b), blob("B1", true, 30, m.relogio.agora()));
    m.cli.aoRenovar = MORREU;
    await m.relogio.avancar(60_000);
    await m.agente.ciclo();
    assert.equal(e().contas[b]!.precisaLogin, true);
    const renovacoes = m.cli.renovacoes.length;
    assert.ok(renovacoes > 0);
    assert.equal(posses(bId), 1);
    await ciclosDe15s(4);
    assert.equal(m.cli.renovacoes.length, renovacoes, "dentro dos 5 min, o assistente não roda de novo");
    assert.equal(posses(bId), 1);
    await m.relogio.avancar(241_000);
    await m.agente.ciclo();
    assert.equal(posses(bId), 2, "passados os 5 min, tenta de novo");
  });

  test("o login que volta pelo cofre (alguém entrou de novo em outro computador) chega na leitura seguinte", async () => {
    const { b, bId } = await comParada();
    m.cred.d.delete(pasta(b));
    banco.contas.get(bId)!.cofre = null;
    await m.agente.ciclo();
    assert.equal(e().contas[b]!.precisaLogin, true);
    const k = (await lerChave(m.guarda))!;
    const novo = cifrarLogin(k, aadConta(bId, 3), blob("B5", true, 3600, m.relogio.agora()));
    banco.contas.get(bId)!.cofre = { ...novo, versao: 3, expira_em: null };
    await m.relogio.avancar(301_000);
    await m.agente.ciclo();
    assert.equal(e().contas[b]!.precisaLogin, false);
    assert.equal(m.cred.token(pasta(b)), "B5");
  });

  test("a conta parada com login bom segue lida a cada 5 min (como antes)", async () => {
    const { bId } = await comParada();
    m.api.usos.B = 30;
    await m.agente.ciclo();
    assert.equal(posses(bId), 1);
    await ciclosDe15s(4);
    assert.equal(posses(bId), 1);
    await m.relogio.avancar(241_000);
    await m.agente.ciclo();
    assert.equal(posses(bId), 2);
  });
});
