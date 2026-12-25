// Nada que não termina para o agente (0.33.1). Em 24/12/2026 uma leitura de uso não terminou: o ciclo local, que espera
// uma conta por vez, ficou parado por horas, e a conta lida ficou marcada como em uso por uma posse curta. Quando ela saiu
// de uso, a saída voltava calada a cada busca, e a atualização sozinha esperou por ela sem fim, porque os guardiões dos
// dois assistentes apagavam, um do outro, a hora em que cada conta entrou na saída.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Perfil } from "../src/anthropic.js";
import { aadConta, cifrarLogin, decifrarLogin } from "../src/cofre/cifra.js";
import { ARQUIVO_TOKEN_AGY, CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { EntradaIlegivel, hashToken, type Blob } from "../src/credenciais/blob.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { lerChave } from "../src/ligar.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, ProcessoFalso, T0, type Montado } from "./falsos.js";

/** O login de mentira do agy, como no agy-v3.test. */
function blobAgy(tok: string, expiraEmS = 3600, agora = T0): Blob {
  const token: Record<string, unknown> = {};
  token["access" + "_token"] = tok;
  token["refresh" + "_token"] = `r${tok}`;
  token["token" + "_type"] = "Bearer";
  token["expiry"] = new Date((agora + expiraEmS) * 1000).toISOString();
  return { auth_method: "oauth", token } as Blob;
}
const perfilDe = (email: string): Perfil => ({ accountUuid: null, email, orgUuid: null, org: null, orgTipo: null, tier: null });

let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());

const e = () => m.agente.estado;
const posse = () => m.agente.posse!;
const posseAgy = () => m.agente.posseAgy!;
const pasta = (id: string) => e().contas[id]!.pasta;
const chamadas = (fn: string, contaId: string) => banco.chamadas.filter((c) => c.pc === "pc-1" && c.fn === fn && c.args[0] === contaId).length;
const renovacaoDe = (b: Blob | null | undefined) => (b?.claudeAiOauth?.refreshToken as string | undefined) ?? null;
const nunca = () => new Promise<never>(() => undefined);
const MIN = 60_000;

async function gravarNoCofre(contaId: string, b: Blob, versao: number) {
  const { cifrado, nonce } = cifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, versao), b);
  banco.contas.get(contaId)!.cofre = { cifrado, nonce, versao, expira_em: new Date(b.claudeAiOauth!.expiresAt as number).toISOString() };
}

async function noCofre(contaId: string): Promise<Blob> {
  const c = banco.contas.get(contaId)!.cofre!;
  return decifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, c.versao), c.cifrado, c.nonce);
}

async function preparar() {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem });
  banco.agora = () => m.relogio.agora();
  const a = await ativaEm(m, "A", 10);
  m.cred.d.set("principal", blob("A1", true, 48 * 3600, m.relogio.agora()));
  await m.agente.esperar();
  await m.agente.busca();
  await m.agente.esperar();
  e().trocadaEm = 0;
  return { a, aId: e().contas[a]!.contaId! };
}

/** Uma conta parada do Claude, com o mesmo login no cofre. */
async function parada(letra: string) {
  const contaId = banco.conta(`${letra.toLowerCase()}@exemplo.com`).id;
  const login = blob(`${letra}1`, true, 40 * 3600, m.relogio.agora());
  await gravarNoCofre(contaId, login, 3);
  const id = contaEstacionada(m, letra, 5, { contaId });
  e().contas[id]!.versaoCofre = 3;
  m.cred.d.set(pasta(id), login);
  return { id, contaId };
}

/** Uma conta parada do agy, já na nuvem. */
async function paradaAgy(letra: string) {
  const tr = m.agente.trocadorAgy;
  const email = `${letra.toLowerCase()}@agy.exemplo`;
  const onde = tr.novaPasta();
  const login = blobAgy(`${letra}1`, 40 * 3600, m.relogio.agora());
  const id = tr.registrar(perfilDe(email), onde, login);
  await new CredenciaisAgyArquivo(m.c.principalAgyDir).gravar(onde, login);
  const contaId = banco.conta(email, null, "agy").id;
  Object.assign(e().contas[id]!, { contaId, lidoEm: m.relogio.agora(), fonte: "api", janelas: [{ tipo: "five_hour", pct: 5, resetEm: m.relogio.agora() + 3600 }] });
  return { id, contaId };
}

/** Outro computador está com a conta: a saída daqui não termina enquanto ele não soltar. */
async function comOutro(contaId: string) {
  const r = await new NuvemFalsa(banco, "pc-2").pegarPosse(contaId, "leitura", 48 * 3600);
  assert.equal(r.ok, true, "preparo: a conta está com o outro computador");
}

async function voltas(n: number, passoS = 15) {
  for (let i = 0; i < n; i++) {
    m.relogio.t += passoS;
    await m.agente.busca();
  }
}

/** Minutos com o computador acordado: o relógio anda de um em um, e a busca roda em cada um. */
async function minutos(n: number, comBusca = false) {
  for (let i = 0; i < n; i++) {
    await m.relogio.avancar(MIN);
    if (comBusca) await m.agente.busca();
  }
}

async function ate(pronto: () => unknown) {
  for (let i = 0; i < 100 && !pronto(); i++) await new Promise((r) => setImmediate(r));
}
const respirar = () => new Promise<void>((r) => setTimeout(r, 20));

const devolvida = /devolvidas? ao cofre/;

describe("a conta presa na saída segura a calma por 30 minutos, e não para sempre", () => {
  test("conta do Claude presa, com a busca de sempre: a calma volta, e a saída segue tentando", async () => {
    await preparar();
    const b = await parada("B");
    await comOutro(b.contaId);
    posse().marcarParaSair(b.id);
    await voltas(8);
    assert.match(m.agente.motivoSemCalma() ?? "", /^1 conta .*devolvida ao cofre/, "a saída de agora segura");
    await voltas(108);
    assert.match(m.agente.motivoSemCalma() ?? "", devolvida, "com 29 minutos ainda segura");
    await voltas(8);
    assert.equal(m.agente.motivoSemCalma(), null, "com 31, a atualização pode seguir");
    assert.equal(posse().soltarDepois.has(b.id), true, "e a conta segue na lista, tentando");
    posse().marcarParaSair(b.id);
    await voltas(2);
    assert.match(m.agente.motivoSemCalma() ?? "", devolvida, "uma saída nova da mesma conta segura de novo");
  });

  test("conta do agy presa: vale o mesmo, e as duas contam uma vez cada", async () => {
    await preparar();
    const b = await parada("B");
    const x = await paradaAgy("X");
    await comOutro(b.contaId);
    await comOutro(x.contaId);
    posseAgy().marcarParaSair(x.id);
    await voltas(60);
    posse().marcarParaSair(b.id);
    await voltas(4);
    assert.match(m.agente.motivoSemCalma() ?? "", /^2 contas .*devolvidas ao cofre/);
    await voltas(60);
    assert.match(m.agente.motivoSemCalma() ?? "", /^1 conta .*devolvida ao cofre/, "a do agy já passou dos 30 minutos; a do Claude não");
    await voltas(60);
    assert.equal(m.agente.motivoSemCalma(), null);
    assert.equal(posseAgy().soltarDepois.has(x.id), true);
  });

  test("reinício: cada conta volta à lista do guardião do assistente dela, com a hora em que saiu", async () => {
    await preparar();
    const b = await parada("B");
    const x = await paradaAgy("X");
    await comOutro(b.contaId);
    await comOutro(x.contaId);
    const saiu = m.relogio.agora() - 3600;
    e().saidasPendentes = { [b.id]: saiu, [x.id]: saiu };
    (m.agente as unknown as { possesLimpas: boolean }).possesLimpas = false;
    await voltas(3);
    assert.deepEqual([...posse().soltarDepois.keys()], [b.id]);
    assert.deepEqual([...posseAgy().soltarDepois.keys()], [x.id]);
    assert.deepEqual(e().saidasPendentes, { [b.id]: saiu, [x.id]: saiu });
    assert.equal(m.agente.motivoSemCalma(), null, "presas há 1 hora, já não seguram");
    assert.equal(m.log.linhas.filter((l) => /sem login renovável/.test(l)).length, 0, "nenhum guardião leu a conta do outro");
  });

  test("no estado, o que não está na lista de ninguém sai", async () => {
    await preparar();
    const b = await parada("B");
    const x = await paradaAgy("X");
    const t = m.relogio.agora();
    e().saidasPendentes = { "conta-removida": t };
    assert.equal(m.agente.motivoSemCalma(), null, "a removida não segura nada, nem antes da primeira busca");
    e().saidasPendentes = { [b.id]: t, [x.id]: t, "conta-removida": t };
    await voltas(1);
    assert.deepEqual(e().saidasPendentes, {});
    assert.equal(m.agente.motivoSemCalma(), null);
  });
});

describe("a posse curta que não termina", () => {
  test("em 15 minutos a conta é largada: o login daqui sobe, a posse é solta e a conta fica livre", async () => {
    await preparar();
    const b = await parada("B");
    let erro = "";
    void posse()
      .com(b.id, "leitura", async () => {
        m.cred.d.set(pasta(b.id), blob("B2", true, 60 * 3600, m.relogio.agora())); // a renovação pegou, e a leitura parou depois
        await nunca();
      })
      .catch((x: Error) => (erro = x.message));
    await minutos(14);
    assert.equal(erro, "");
    assert.equal(posse().ocupada(b.id), true);
    await minutos(2);
    assert.match(erro, /não terminou em 15 min/);
    await voltas(4);
    assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2", "o login que ficou aqui não se perde");
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(posse().ocupada(b.id), false);
  });

  test("o computador dorme no meio: só o tempo acordado conta, e a leitura termina como sempre", async () => {
    await preparar();
    const b = await parada("B");
    let segue!: () => void;
    const curta = posse().com(b.id, "leitura", () => new Promise<string>((r) => (segue = () => r("leu"))));
    await minutos(5);
    await m.relogio.avancar(8 * 60 * MIN);
    await minutos(5);
    segue();
    assert.equal(await curta, "leu");
    assert.equal(posse().ocupada(b.id), false);
    assert.equal(banco.donoDaPosse(b.contaId), null);
  });

  test("a leitura largada termina com outra da mesma conta no meio: não solta a posse dela, e o login renovado sobe", async () => {
    await preparar();
    const b = await parada("B");
    let segue!: () => void;
    void posse()
      .com(b.id, "leitura", () => new Promise<void>((r) => (segue = r)))
      .catch(() => null);
    await minutos(16);
    await voltas(4);
    assert.equal(posse().ocupada(b.id), false, "preparo: largada e devolvida");
    let segueNova: (() => void) | undefined;
    const nova = posse().com(b.id, "leitura", () => new Promise<string>((r) => (segueNova = () => r("leu"))));
    await ate(() => segueNova);
    const soltas = chamadas("soltarPosse", b.contaId);
    m.cred.d.set(pasta(b.id), blob("B2", true, 60 * 3600, m.relogio.agora()));
    segue();
    await respirar();
    assert.equal(chamadas("soltarPosse", b.contaId), soltas);
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1", "a posse da leitura nova segue dela");
    segueNova!();
    assert.equal(await nova, "leu");
    await voltas(4);
    assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2");
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(posse().ocupada(b.id), false);
  });

  test("a leitura largada renova o login depois de a conta já ter sido devolvida: o login novo ainda sobe", async () => {
    await preparar();
    const b = await parada("B");
    let segue!: () => void;
    void posse()
      .com(b.id, "leitura", () => new Promise<void>((r) => (segue = r)))
      .catch(() => null);
    await minutos(16);
    await voltas(4);
    assert.equal(posse().ocupada(b.id), false, "preparo: largada e devolvida");
    m.cred.d.set(pasta(b.id), blob("B2", true, 60 * 3600, m.relogio.agora()));
    segue();
    await respirar();
    await voltas(4);
    assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2");
    assert.equal(banco.donoDaPosse(b.contaId), null);
  });

  test("na conta em uso, a posse de uso fica: só a leitura é largada", async () => {
    const { a, aId } = await preparar();
    let erro = "";
    void posse()
      .com(a, "leitura", nunca)
      .catch((x: Error) => (erro = x.message));
    await minutos(16, true);
    assert.match(erro, /não terminou/);
    assert.equal(posse().temPosseDeUso(a), true);
    assert.equal(banco.donoDaPosse(aId), "pc-1");
    assert.equal(e().saidasPendentes?.[a], undefined);
  });

  test("o pedido da posse é que não volta: a que chega tarde é solta, e o trabalho não roda", async () => {
    await preparar();
    const b = await parada("B");
    const pegar = nuvem.pegarPosse.bind(nuvem);
    let abre!: () => void;
    const porta = new Promise<void>((r) => (abre = r));
    nuvem.pegarPosse = async (...args) => {
      await porta;
      return pegar(...args);
    };
    let rodou = false;
    void posse()
      .com(b.id, "leitura", async () => (rodou = true))
      .catch(() => null);
    await minutos(16);
    assert.equal(posse().ocupada(b.id), false);
    nuvem.pegarPosse = pegar;
    abre();
    await respirar();
    await voltas(4);
    assert.equal(rodou, false);
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(posse().ocupada(b.id), false);
  });

  test("a cópia do cofre é que não termina de entrar: o trabalho não roda depois, e a posse não fica na mão", async () => {
    await preparar();
    const b = await parada("B");
    await gravarNoCofre(b.contaId, blob("B2", true, 60 * 3600, m.relogio.agora()), 4); // outro computador a renovou
    const gravar = m.cred.gravar.bind(m.cred);
    let abre!: () => void;
    const porta = new Promise<void>((r) => (abre = r));
    let presas = 0;
    m.cred.gravar = async (entrada, b2) => {
      if (entrada === pasta(b.id) && !presas++) await porta;
      return gravar(entrada, b2);
    };
    let rodou = false;
    let erro = "";
    void posse()
      .com(b.id, "leitura", async () => (rodou = true))
      .catch((x: Error) => (erro = x.message));
    await minutos(16);
    assert.equal(presas, 1, "preparo: a gravação ficou presa");
    assert.match(erro, /parou em: a cópia do cofre/);
    await voltas(4);
    assert.equal(banco.donoDaPosse(b.contaId), null);
    abre();
    await respirar();
    await voltas(4);
    assert.equal(rodou, false);
    assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2", "o login mais novo segue no cofre");
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(posse().ocupada(b.id), false);
  });
});

describe("o ciclo local não para por causa de uma conta", () => {
  test("a leitura de uma parada não termina: as outras são lidas, o ciclo volta a rodar e a calma volta", async () => {
    await preparar();
    const b = await parada("B");
    const c = await parada("C");
    const uso = m.api.uso.bind(m.api);
    let presa = true;
    m.api.uso = async (token: string) => {
      if (!presa || !token.startsWith("B")) return uso(token);
      pedidas++;
      return nunca();
    };
    let pedidas = 0;
    m.relogio.t += 400;
    let terminou = false;
    void m.agente.ciclo().then(() => (terminou = true));
    await minutos(16);
    assert.equal(terminou, true, "o ciclo não ficou preso na conta");
    assert.ok(m.relogio.agora() - e().contas[c.id]!.lidoEm! < 120, "a conta seguinte foi lida");
    assert.equal(m.log.linhas.filter((l) => /posse curta \(leitura\) de b@exemplo\.com não terminou em 15 min.*parou em: a leitura de uso/.test(l)).length, 1, "a linha diz onde parou");
    m.relogio.t += 600;
    await m.agente.ciclo();
    assert.equal(pedidas, 1, "não volta a ela na volta seguinte");
    await voltas(130);
    assert.equal(posse().ocupada(b.id), false);
    assert.equal(m.agente.motivoSemCalma(), null);
    presa = false;
    m.relogio.t += 400;
    await m.agente.ciclo();
    assert.ok(m.relogio.agora() - e().contas[b.id]!.lidoEm! < 60, "com a leitura de volta, a conta é lida de novo");
  });

  test("a leitura da conta em uso não termina: em 20 minutos o ciclo larga dela e volta a rodar", async () => {
    const { a } = await preparar();
    const uso = m.api.uso.bind(m.api);
    let presa = true;
    let solta: ((r: Awaited<ReturnType<typeof uso>>) => void) | undefined;
    m.api.uso = (token: string) => (presa && token.startsWith("A") ? new Promise((r) => (solta ??= r)) : uso(token));
    e().contas[a]!.fonte = "api";
    m.relogio.t += 400;
    let terminou = false;
    void m.agente.ciclo().then(() => (terminou = true));
    await minutos(19, true);
    assert.equal(terminou, false);
    await minutos(2, true);
    assert.equal(terminou, true);
    assert.equal(m.log.linhas.filter((l) => /a leitura de a@exemplo\.com não terminou em 20 min/.test(l)).length, 1);
    presa = false;
    m.relogio.t += 400;
    m.api.usos.A = 60;
    await m.agente.ciclo();
    assert.ok(m.relogio.agora() - e().contas[a]!.lidoEm! < 60);
    solta!({ status: 200, janelas: [{ tipo: "five_hour", pct: 5, resetEm: m.relogio.agora() + 3600 }] });
    await respirar();
    assert.equal(e().contas[a]!.janelas![0]!.pct, 60, "a que chega tarde não passa por cima da nova");
    assert.ok(m.relogio.agora() - e().contas[a]!.lidoEm! < 60);
  });
});

describe("a saída que não anda diz por quê", () => {
  const linhas = () => m.log.linhas.filter((l) => /b@exemplo\.com está saindo de uso há \d+ min/.test(l));

  test("com uma posse curta aberta: uma linha depois de 10 minutos, uma vez só, com a etapa", async () => {
    await preparar();
    const b = await parada("B");
    let segue: (() => void) | undefined;
    void posse()
      .com(b.id, "leitura", () => new Promise<void>((r) => (segue = r)))
      .catch(() => null);
    await ate(() => segue);
    posse().marcarParaSair(b.id);
    await voltas(38);
    assert.equal(linhas().length, 0, "uma leitura de alguns minutos é normal");
    await voltas(10);
    assert.equal(linhas().length, 1);
    assert.match(linhas()[0]!, /em: o trabalho com a conta/);
    await voltas(40);
    assert.equal(linhas().length, 1, "uma vez por episódio");
    segue!();
    await respirar();
    await voltas(4);
    assert.equal(posse().ocupada(b.id), false);
  });

  test("com o chaveiro mudo: a linha diz que o login não se leu, e o episódio seguinte avisa de novo", async () => {
    await preparar();
    const b = await parada("B");
    const cred = m.cred as unknown as { lerEstrito?: (entrada: string) => Promise<Blob | null> };
    for (const vez of [1, 2]) {
      cred.lerEstrito = async (entrada) => {
        if (entrada === pasta(b.id)) throw new Error("o chaveiro não respondeu");
        return m.cred.ler(entrada);
      };
      posse().marcarParaSair(b.id);
      await voltas(50);
      assert.equal(linhas().length, vez);
      assert.match(linhas().at(-1)!, /login.*não se leu/);
      delete cred.lerEstrito;
      await voltas(3);
      assert.equal(posse().ocupada(b.id), false);
    }
  });

  test("a conta presa que volta ao uso e sai de novo é outro episódio: outra linha", async () => {
    await preparar();
    const b = await parada("B");
    void posse()
      .com(b.id, "leitura", nunca)
      .catch(() => null);
    await ate(() => posse().ocupada(b.id));
    posse().marcarParaSair(b.id);
    await voltas(45);
    assert.equal(linhas().length, 1);
    posse().marcarParaSair(b.id);
    await voltas(45);
    assert.equal(linhas().length, 2);
  });
});

describe("a conta trocada por fora com o chaveiro mudo", () => {
  /** A leitura comum diz "vazio", como a do macOS quando o chaveiro não responde; a estrita diz que não leu. */
  function calar(id: string, erro = new Error("o chaveiro não respondeu")) {
    const cred = m.cred as unknown as { ler: (entrada: string) => Promise<Blob | null>; lerEstrito?: (entrada: string) => Promise<Blob | null> };
    const ler = m.cred.ler.bind(m.cred);
    cred.ler = async (entrada) => (entrada === pasta(id) ? null : ler(entrada));
    cred.lerEstrito = async (entrada) => {
      if (entrada === pasta(id)) throw erro;
      return ler(entrada);
    };
    return () => {
      cred.ler = ler;
      delete cred.lerEstrito;
    };
  }
  const porFora = () => m.cred.d.set("principal", blob("B1", true, 48 * 3600, m.relogio.agora()));

  test("a pasta já tem um login mais novo que o último visto: ele não é trocado pelo velho", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    await m.agente.ciclo();
    m.cred.d.set(pasta(a), blob("A2", true, 60 * 3600, m.relogio.agora()));
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const falar = calar(a);
    porFora();
    await m.agente.ciclo();
    assert.equal(e().ativa, a, "sem ler a pasta da que saiu, a mudança espera");
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A2");
    falar();
    await m.agente.ciclo();
    assert.equal(e().ativa, b.id);
    await voltas(4);
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A2");
    assert.equal(renovacaoDe(await noCofre(aId)), "r-A2");
    assert.equal(banco.donoDaPosse(aId), null);
  });

  test("o último visto é o mais novo: nada sai daqui antes de ele entrar na pasta, nem com a busca na frente do ciclo", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    m.cred.d.set(pasta(a), blob("A1", true, 48 * 3600, m.relogio.agora()));
    m.cred.d.set("principal", blob("A2", true, 60 * 3600, m.relogio.agora())); // as sessões renovaram
    await m.agente.ciclo();
    m.api.usos.B = 77;
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const falar = calar(a);
    porFora();
    await m.agente.ciclo();
    await voltas(11); // quase 3 minutos
    await m.agente.ciclo();
    await m.agente.trocador.lerUso(a, true); // e a hora de ler a conta em uso cai dentro da espera
    assert.equal(banco.donoDaPosse(aId), "pc-1", "enquanto espera, a conta segue com este computador");
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A1", "sem saber o que está lá, nada é gravado por cima");
    assert.notEqual(e().contas[a]!.janelas?.[0]?.pct, 77, "o uso da que entrou não vai para a que saiu");
    assert.equal(m.log.linhas.filter((l) => /a conta em uso mudou, e o login guardado de a@exemplo\.com não se leu/.test(l)).length, 1);
    falar();
    await voltas(3);
    assert.ok(banco.donoDaPosse(aId) || renovacaoDe(await noCofre(aId)) === "r-A2", "a conta não fica livre com o login que já não renova");
    await m.agente.ciclo();
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A2");
    await voltas(4);
    assert.equal(renovacaoDe(await noCofre(aId)), "r-A2");
    assert.equal(banco.donoDaPosse(aId), null);
  });

  test("o computador dorme na espera, e a posse vence: ao acordar, o login novo ainda sobe e a conta fica livre", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    m.cred.d.set(pasta(a), blob("A1", true, 48 * 3600, m.relogio.agora()));
    m.cred.d.set("principal", blob("A2", true, 60 * 3600, m.relogio.agora()));
    await m.agente.ciclo();
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const falar = calar(a);
    porFora();
    await m.agente.ciclo();
    m.relogio.t += 400;
    assert.equal(banco.donoDaPosse(aId), null, "preparo: a posse venceu no sono");
    falar();
    await voltas(8);
    assert.equal(e().ativa, b.id);
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A2");
    assert.equal(renovacaoDe(await noCofre(aId)), "r-A2");
    assert.equal(banco.donoDaPosse(aId), null);
  });

  test("a que entrou não é uma parada: enquanto a mudança espera, a cópia velha dela não se renova nem vai a um projeto", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    await m.agente.ciclo();
    // uma sessão de antes ainda usava a B, e renovou o login: o da pasta já não vale
    m.cred.d.set(pasta(b.id), blob("B0", true, 60, m.relogio.agora()));
    m.agente.trocador.ultimaLeitura[b.id] = 0;
    m.cli.renovacoes.length = 0;
    const pediu = chamadas("pegarPosse", b.contaId);
    const falar = calar(a);
    porFora();
    m.relogio.t += 70;
    for (let i = 0; i < 3; i++) {
      await m.agente.ciclo();
      await voltas(2);
    }
    assert.equal(e().ativa, a, "preparo: a mudança ainda espera");
    assert.equal(chamadas("pegarPosse", b.contaId), pediu, "o ciclo não a lê como parada");
    const tr = m.agente.trocador;
    await posse().com(b.id, "leitura", () => tr.lerUso(b.id, true));
    assert.equal(await posse().com(b.id, "renovacao", () => tr.geral.com(() => tr.renovarDentro(b.id))), "bloqueado");
    assert.deepEqual(m.cli.renovacoes, []);
    const projeto = { empresa: "x", nome: "X", pasta: pasta(b.id), conta: null } as unknown as Parameters<typeof m.agente.trocador.trocarTrilha>[0];
    assert.equal((await m.agente.trocador.trocarTrilha(projeto, b.id, "teste")).ok, false);
    falar();
    await m.agente.ciclo();
    assert.equal(e().ativa, b.id);
    assert.notEqual(e().contas[b.id]!.precisaLogin, true);
    assert.equal(renovacaoDe(m.cred.agora("principal")), "r-B1", "o login das sessões segue vivo");
  });

  test("o assistente sai da conta no meio da espera: a que tinha entrado volta a ser uma parada, e o chaveiro mudo não conta como saída", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    await m.agente.ciclo();
    calar(a);
    porFora();
    await m.agente.ciclo();
    assert.equal(m.agente.trocador.entrouPorFora(b.id), true, "preparo: a mudança espera");
    const entrou = m.cred.agora("principal")!;
    m.cred.d.set("principal", { mcpOAuth: {} } as Blob);
    await m.agente.ciclo();
    assert.equal(m.agente.trocador.entrouPorFora(b.id), false, "a entrada ficou, e o login não");
    m.cred.d.set("principal", entrou);
    await m.agente.ciclo();
    assert.equal(m.agente.trocador.entrouPorFora(b.id), true, "preparo: entrou de novo");
    const cred = m.cred as unknown as { ler: (entrada: string) => Promise<Blob | null>; lerEstrito: (entrada: string) => Promise<Blob | null> };
    const { ler, lerEstrito } = cred;
    cred.ler = async (entrada) => (entrada === "principal" ? null : ler(entrada));
    cred.lerEstrito = async (entrada) => {
      if (entrada === "principal") throw new Error("o chaveiro não respondeu");
      return lerEstrito(entrada);
    };
    await m.agente.ciclo();
    assert.equal(m.agente.trocador.entrouPorFora(b.id), true, "sem resposta, as sessões ainda podem estar nela");
    Object.assign(cred, { ler, lerEstrito });
    m.cred.d.delete("principal");
    m.api.usos.B = 44;
    m.relogio.t += 400;
    await m.agente.ciclo();
    assert.equal(m.agente.trocador.entrouPorFora(b.id), false);
    assert.equal(e().contas[b.id]!.janelas?.[0]?.pct, 44);
  });

  test("no agy, a que entrou também não é uma parada: o ciclo não pede a posse dela enquanto a mudança espera", async () => {
    banco = new BancoFalso();
    nuvem = new NuvemFalsa(banco, "pc-1");
    let emUso = "x@agy.exemplo";
    const rodar = async () => ({ codigo: 0, saida: JSON.stringify({ email: emUso, groups: [{ name: "gemini", buckets: [{ id: "gemini-5h", remaining_fraction: 0.9 }] }] }), erro: "" });
    m = await montar({ nuvem, exec: { rodar, iniciar: () => new ProcessoFalso() }, temAgy: () => true });
    banco.agora = () => m.relogio.agora();
    m.agente.online = true;
    const x = await paradaAgy("X");
    const y = await paradaAgy("Y");
    const cred = new CredenciaisAgyArquivo(m.c.principalAgyDir);
    e().ativaAgy = x.id;
    await cred.gravar(PRINCIPAL, blobAgy("X1", 40 * 3600, m.relogio.agora()));
    m.agente.trocadorAgy.ultimaLeitura[y.id] = 0;
    await m.agente.cicloAgy();
    const pediu = chamadas("pegarPosse", y.contaId);
    assert.ok(pediu > 0, "preparo: fora da espera, a parada é lida com a posse");
    // o arquivo da conta de antes não se lê (aqui, virou uma pasta), e alguém entrou na outra por fora
    const arquivo = path.join(pasta(x.id), ARQUIVO_TOKEN_AGY);
    fs.rmSync(arquivo);
    fs.mkdirSync(arquivo);
    emUso = "y@agy.exemplo";
    await cred.gravar(PRINCIPAL, blobAgy("Y2", 40 * 3600, m.relogio.agora()));
    m.agente.trocadorAgy.ultimaLeitura[y.id] = 0;
    await m.agente.cicloAgy();
    assert.equal(e().ativaAgy, x.id, "preparo: a mudança espera");
    assert.equal(m.agente.trocadorAgy.entrouPorFora(y.id), true);
    assert.equal(chamadas("pegarPosse", y.contaId), pediu);
  });

  test("com o login em uso morto, a espera também acaba: a troca que tira ele daqui não recomeça do zero", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    await m.agente.ciclo();
    m.agente.trocador.principalMorta = { desde: m.relogio.agora(), hash: hashToken(m.cred.agora("principal"))! };
    calar(a);
    banco.atribuir("pc-1", b.contaId, "o login em uso morreu");
    let em = 0;
    for (let i = 1; i <= 24 && !em; i++) {
      await voltas(1);
      await m.agente.ciclo();
      if (e().ativa === b.id) em = i * 15;
    }
    assert.ok(em >= 180 && em <= 300, `trocou em ${em} s`);
    assert.equal(renovacaoDe(m.cred.agora("principal")), "r-B1");
  });

  test("a de antes volta à principal no meio da espera: nada mudou, e o uso dela volta a ser lido", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    await m.agente.ciclo();
    const dela = m.cred.agora("principal")!;
    calar(a);
    porFora();
    await m.agente.ciclo();
    m.cred.d.set("principal", dela);
    m.api.usos.A = 33;
    m.relogio.t += 400;
    await m.agente.ciclo();
    assert.equal(e().ativa, a);
    assert.equal(e().contas[a]!.janelas?.[0]?.pct, 33);
    m.api.usos.B = 44;
    m.relogio.t += 400;
    await m.agente.ciclo();
    assert.equal(e().contas[b.id]!.janelas?.[0]?.pct, 44, "e a outra volta a ser uma parada");
  });

  test("a troca para a conta que saiu também espera: o login velho da pasta não volta ao uso", async () => {
    const { a } = await preparar();
    await parada("B");
    m.cred.d.set(pasta(a), blob("A1", true, 48 * 3600, m.relogio.agora()));
    m.cred.d.set("principal", blob("A2", true, 60 * 3600, m.relogio.agora()));
    await m.agente.ciclo();
    const falar = calar(a);
    m.cred.d.delete("principal"); // o assistente saiu da conta
    const r = await m.agente.trocador.trocar(a, "teste");
    assert.equal(r.ok, false);
    assert.match(r.erro ?? "", /não se leu; troca adiada/);
    falar();
    assert.equal((await m.agente.trocador.trocar(a, "teste")).ok, true);
    assert.equal(renovacaoDe(m.cred.agora("principal")), "r-A2");
  });

  test("a pasta que não responde nunca não segura a conta em uso: em 3 minutos a mudança segue, com uma cópia à parte", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    m.cred.d.set(pasta(a), blob("A1", true, 48 * 3600, m.relogio.agora()));
    m.cred.d.set("principal", blob("A2", true, 60 * 3600, m.relogio.agora()));
    await m.agente.ciclo();
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    calar(a);
    porFora();
    await m.agente.ciclo();
    const copias = path.join(m.c.base, "copias");
    const guardados = () => fs.readdirSync(copias).filter((n) => n.startsWith("principal-"));
    assert.equal(guardados().length, 1, "já no começo da espera: o agente pode parar no meio dela");
    assert.equal(renovacaoDe(JSON.parse(fs.readFileSync(path.join(copias, guardados()[0]!), "utf8"))), "r-A2", "o mais novo não se perde");
    m.relogio.t += 150;
    await m.agente.ciclo();
    assert.equal(e().ativa, a);
    m.relogio.t += 50;
    m.api.usos.B = 77;
    await m.agente.ciclo();
    assert.equal(e().ativa, b.id);
    assert.equal(e().contas[b.id]!.janelas?.[0]?.pct, 77, "e o uso da que entrou já se lê");
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A1", "nada por cima do que não se leu");
    assert.equal(guardados().length, 1);
  });

  test("o que está na pasta não é um login (arquivo cortado): o último visto entra na hora", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    await m.agente.ciclo();
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const falar = calar(a, new EntradaIlegivel("entrada ilegível"));
    porFora();
    await m.agente.ciclo();
    falar();
    assert.equal(e().ativa, b.id);
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A1");
  });

  test("a pasta não tem login de verdade: o último visto entra na hora", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    await m.agente.ciclo();
    m.cred.d.delete(pasta(a));
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    porFora();
    await m.agente.ciclo();
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A1");
  });
});

describe("o que já existia e a revisão achou no caminho (0.33.1)", () => {
  test("a troca pedida à mão com --local: a conferência que não termina não vira licença para trocar", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    const pegar = nuvem.pegarPosse.bind(nuvem);
    nuvem.pegarPosse = (...args) => (args[0] === b.contaId ? nunca() : pegar(...args));
    const pedido = m.agente.alvoPonte().trocar!({ email: "b@exemplo.com", local: true });
    await minutos(16, true);
    const r = await pedido;
    assert.equal(r.status, 409);
    assert.match(JSON.stringify(r.corpo), /não terminou; tente de novo/);
    assert.equal(e().ativa, a);
  });

  test("o computador dorme no meio da renovação e a posse vence: a segunda tentativa não roda", async () => {
    await preparar();
    const b = await parada("B");
    m.cred.d.set(pasta(b.id), blob("B1", true, 60, m.relogio.agora()));
    const tentativas: number[] = [];
    m.cli.aoRenovar = (_pasta: string, tentativa: number) => {
      tentativas.push(tentativa);
      m.relogio.t += 8 * 3600; // e outro computador pode ter renovado a conta nesse tempo
    };
    await posse().com(b.id, "renovacao", async () => m.agente.trocador.lerUso(b.id, true));
    assert.deepEqual(tentativas, [0]);
    assert.notEqual(e().contas[b.id]!.precisaLogin, true);
  });
});
