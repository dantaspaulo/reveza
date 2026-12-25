// O login guardado aqui que não se leu na hora de comparar com o do cofre (0.33.2). A leitura comum diz "vazio" também quando
// o chaveiro não respondeu: a cópia do cofre, às vezes a que já não renova, entrava por cima da única que valia. E um erro
// nessa hora deixava a conta na mão deste computador, de onde a devolução seguinte mandava ao cofre a cópia não conferida.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Perfil } from "../src/anthropic.js";
import { aadConta, cifrarLogin, cifrarLoginDe, decifrarLogin } from "../src/cofre/cifra.js";
import { ARQUIVO_TOKEN_AGY, CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { EntradaIlegivel, oauthDe, type Blob } from "../src/credenciais/blob.js";
import { CONFERIR_TROCA_MS } from "../src/config.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { lerChave } from "../src/ligar.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, ProcessoFalso, T0, type Montado } from "./falsos.js";

const H = 3600;
let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());

const e = () => m.agente.estado;
const posse = () => m.agente.posse!;
const pasta = (id: string) => e().contas[id]!.pasta;
const chamadas = (fn: string, contaId: string) => banco.chamadas.filter((c) => c.pc === "pc-1" && c.fn === fn && c.args[0] === contaId).length;
const renovacaoDe = (b: Blob | null | undefined) => (b?.claudeAiOauth?.refreshToken as string | undefined) ?? null;
const naPasta = (id: string) => renovacaoDe(m.cred.agora(pasta(id)));
/** Um login que vence tantas horas depois do começo da cena. */
const login = (tok: string, horas: number) => blob(tok, true, horas * H, T0);
const respirar = () => new Promise<void>((r) => setTimeout(r, 20));

async function gravarNoCofre(contaId: string, b: Blob, versao: number, { semVencimento = false } = {}) {
  const { cifrado, nonce } = cifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, versao), b);
  const vence = semVencimento ? null : new Date(b.claudeAiOauth!.expiresAt as number).toISOString();
  banco.contas.get(contaId)!.cofre = { cifrado, nonce, versao, expira_em: vence };
}

async function noCofre(contaId: string): Promise<string | null> {
  const c = banco.contas.get(contaId)!.cofre!;
  return renovacaoDe(decifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, c.versao), c.cifrado, c.nonce));
}

/** A conta A em uso, com a nuvem no ar. */
async function preparar() {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem });
  banco.agora = () => m.relogio.agora();
  const a = await ativaEm(m, "A", 10);
  m.cred.d.set(PRINCIPAL, login("A1", 48));
  await m.agente.esperar();
  await m.agente.busca();
  await m.agente.esperar();
  e().trocadaEm = 0;
  return { a, aId: e().contas[a]!.contaId! };
}

/** A conta B parada, com o login `daqui` na pasta (na versão 3) e o `doCofre` na nuvem. */
async function parada(daqui: Blob | null, doCofre: Blob, versao = 4, opcoes: { semVencimento?: boolean } = {}) {
  const contaId = banco.conta("b@exemplo.com").id;
  await gravarNoCofre(contaId, doCofre, versao, opcoes);
  const id = contaEstacionada(m, "B", 5, { contaId });
  e().contas[id]!.versaoCofre = 3;
  if (daqui) m.cred.d.set(pasta(id), daqui);
  else m.cred.d.delete(pasta(id));
  return { id, contaId };
}

/** O caso do defeito: o login daqui é o único que renova, e o cofre ficou com o de antes numa versão maior. */
const paradaComOVivo = () => parada(login("B2", 60), login("B1", 40));

/**
 * A leitura desta entrada não tem resposta: a comum diz "vazio", como a do macOS, e a estrita diz que não leu. `quando`: em
 * quais leituras estritas (contadas de 1); sem ele, em todas.
 */
function calar(entrada: string, { quando, erro = new Error("o chaveiro não respondeu") }: { quando?: (n: number) => boolean; erro?: Error } = {}) {
  const cred = m.cred as unknown as { ler: (x: string) => Promise<Blob | null>; lerEstrito?: (x: string) => Promise<Blob | null> };
  const ler = m.cred.ler.bind(m.cred);
  let n = 0;
  cred.ler = async (x) => (x === entrada && !quando ? null : ler(x));
  cred.lerEstrito = async (x) => {
    if (x === entrada && (!quando || quando(++n))) throw erro;
    return ler(x);
  };
  return () => {
    cred.ler = ler;
    delete cred.lerEstrito;
  };
}

/** O chaveiro lê e não grava nesta entrada. */
function semGravar(entrada: string) {
  const gravar = m.cred.gravar.bind(m.cred);
  m.cred.gravar = async (x, b) => {
    if (x === entrada) throw new Error("não consegui gravar no chaveiro");
    return gravar(x, b);
  };
  return () => void (m.cred.gravar = gravar);
}

async function voltas(n: number, passoS = 15) {
  for (let i = 0; i < n; i++) {
    m.relogio.t += passoS;
    await m.agente.busca();
  }
}

/** A conta não ficou com este computador, nem lá nem aqui. */
function livre(x: { id: string; contaId: string }, quando = "") {
  assert.equal(banco.donoDaPosse(x.contaId), null, `a conta está livre na nuvem ${quando}`);
  assert.equal(posse().posses.has(x.id), false, `e fora da memória ${quando}`);
}

describe("a leitura de uma conta parada", () => {
  test("o chaveiro não responde uma vez: o login daqui não é trocado pelo velho, a conta é solta, e na leitura seguinte ele sobe", async () => {
    await preparar();
    const b = await paradaComOVivo();
    const falar = calar(pasta(b.id));
    await m.agente.lerUsoConta(b.id, true);
    assert.equal(naPasta(b.id), "r-B2", "o único login que renova segue na pasta");
    assert.equal(await noCofre(b.contaId), "r-B1");
    livre(b);
    assert.equal(posse().ocupada(b.id), false);
    assert.ok(m.log.linhas.some((l) => /leitura de b@exemplo\.com com posse: o login guardado neste computador não se conferiu com o do cofre \(o chaveiro não respondeu\)/.test(l)));
    falar();
    await m.agente.lerUsoConta(b.id, true);
    assert.equal(await noCofre(b.contaId), "r-B2");
    assert.equal(naPasta(b.id), "r-B2");
    livre(b);
  });

  test("o chaveiro não responde nunca: nada muda aqui nem no cofre, e a conta nunca fica presa", async () => {
    await preparar();
    const b = await paradaComOVivo();
    calar(pasta(b.id));
    for (let i = 0; i < 10; i++) {
      await m.agente.lerUsoConta(b.id, true);
      livre(b, `na volta ${i}`);
      await voltas(1, 300);
      livre(b, `depois da busca ${i}`);
    }
    assert.equal(naPasta(b.id), "r-B2");
    assert.equal(await noCofre(b.contaId), "r-B1");
    assert.equal(banco.contas.get(b.contaId)!.cofre!.versao, 4);
    assert.equal(m.agente.motivoSemCalma(), null, "e não segura a atualização");
  });

  test("sem login nenhum na pasta, ou com um arquivo cortado, a cópia do cofre entra", async () => {
    await preparar();
    const b = await parada(null, login("B1", 40));
    assert.equal(await posse().com(b.id, "leitura", async () => true), true);
    assert.equal(naPasta(b.id), "r-B1");
    livre(b);
    m.cred.d.delete(pasta(b.id));
    const falar = calar(pasta(b.id), { erro: new EntradaIlegivel("entrada ilegível") });
    const r = await posse().com(b.id, "leitura", async () => true);
    falar();
    assert.equal(r, true);
    assert.equal(naPasta(b.id), "r-B1");
    livre(b);
  });

  test("com o chaveiro bom, vale o login que vence depois: o daqui sobe, o do cofre entra, e o mesmo fica como está", async () => {
    for (const [daqui, doCofre, versao, fica, versaoDepois] of [
      [login("B2", 60), login("B1", 40), 4, "r-B2", 5],
      [login("B1", 40), login("B2", 60), 4, "r-B2", 4],
      [login("B1", 40), login("B1", 40), 3, "r-B1", 3],
    ] as const) {
      await preparar();
      calar("nenhuma"); // as duas leituras respondem
      const b = await parada(daqui, doCofre, versao);
      assert.equal(await posse().com(b.id, "leitura", async () => true), true);
      assert.equal(naPasta(b.id), fica);
      assert.equal(await noCofre(b.contaId), fica);
      assert.equal(banco.contas.get(b.contaId)!.cofre!.versao, versaoDepois);
      livre(b);
      m.limpar();
    }
  });

  test("o chaveiro não grava a cópia do cofre: a conta é solta, e nada sobe", async () => {
    await preparar();
    const b = await parada(login("B1", 40), login("B2", 60), 4, { semVencimento: true });
    semGravar(pasta(b.id));
    let rodou = false;
    await assert.rejects(posse().com(b.id, "leitura", async () => (rodou = true)), /não se conferiu com o do cofre \(não consegui gravar/);
    assert.equal(rodou, false);
    livre(b);
    assert.equal(posse().ocupada(b.id), false);
    await voltas(4);
    assert.equal(await noCofre(b.contaId), "r-B2", "a cópia velha não foi por cima");
  });

  test("a nuvem cai na hora de soltar: a saída confere de novo antes de subir, e a conta não fica presa", async () => {
    await preparar();
    const b = await paradaComOVivo();
    const falar = calar(pasta(b.id));
    const soltar = nuvem.soltarPosse.bind(nuvem);
    let caiu = 0;
    nuvem.soltarPosse = async (id) => {
      if (id === b.contaId && !caiu++) throw new ErroNuvem("fetch failed", true);
      return soltar(id);
    };
    await assert.rejects(posse().com(b.id, "leitura", async () => true));
    assert.equal(caiu, 1, "preparo: a nuvem caiu na hora de soltar");
    assert.equal(posse().posses.has(b.id), false, "a posse que ninguém conferiu não vale aqui");
    assert.equal(posse().soltarDepois.has(b.id), true);
    await voltas(3);
    assert.equal(await noCofre(b.contaId), "r-B1", "sem ler a pasta, nada sobe");
    falar();
    await voltas(2);
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b);
    assert.equal(posse().ocupada(b.id), false);
  });

  test("a leitura foi largada no prazo e o erro chega depois: não solta a posse de quem está com a conta agora", async () => {
    await preparar();
    const b = await paradaComOVivo();
    const cred = m.cred as unknown as { lerEstrito?: (x: string) => Promise<Blob | null> };
    let falhar!: (x: Error) => void;
    let presas = 0;
    cred.lerEstrito = (x) => (x === pasta(b.id) && !presas++ ? new Promise((_, nao) => (falhar = nao)) : m.cred.ler(x));
    let erro = "";
    void posse().com(b.id, "leitura", async () => true).catch((x: Error) => (erro = x.message));
    for (let i = 0; i < 16; i++) await m.relogio.avancar(60_000);
    assert.match(erro, /parou em: a cópia do cofre/, "preparo: a primeira foi largada");
    await voltas(4);
    livre(b, "depois da saída");
    let terminar!: (x: boolean) => void;
    const segunda = posse().com(b.id, "leitura", () => new Promise<boolean>((r) => (terminar = r)));
    await respirar();
    assert.equal(posse().temPosse(b.id), true, "preparo: a segunda está com a conta");
    falhar(new Error("o chaveiro não respondeu"));
    await respirar();
    assert.equal(posse().temPosse(b.id), true);
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1");
    terminar(true);
    assert.equal(await segunda, true);
    livre(b, "no fim");
  });
});

describe("a conta que está saindo de uso", () => {
  test("a cópia do cofre não entra na pasta: a velha daqui não sobe por cima, a conta é solta, e a saída tenta de novo em 1 minuto", async () => {
    await preparar();
    // o cofre não diz quando o login dele vence: a proteção que já havia ("o do cofre vence depois") não vê nada
    const b = await parada(login("B1", 40), login("B2", 60), 4, { semVencimento: true });
    const gravarDeNovo = semGravar(pasta(b.id));
    posse().marcarParaSair(b.id);
    await voltas(1);
    livre(b, "depois do erro");
    assert.equal(posse().soltarDepois.has(b.id), true, "segue na lista");
    const pediu = chamadas("pegarPosse", b.contaId);
    await voltas(3);
    assert.equal(chamadas("pegarPosse", b.contaId), pediu, "não pede a posse a cada busca");
    await voltas(8);
    assert.ok(chamadas("pegarPosse", b.contaId) > pediu, "mas tenta de novo");
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b, "depois de tentar de novo");
    assert.equal(m.log.linhas.filter((l) => /a saída de b@exemplo\.com falhou/.test(l)).length, 1, "uma linha só");
    gravarDeNovo();
    await voltas(5);
    assert.equal(naPasta(b.id), "r-B2");
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b, "no fim");
    assert.equal(posse().ocupada(b.id), false, "e saiu da lista");
  });

  test("a cópia se lê, e a conferência logo depois não: ninguém recebe o login velho do cofre, e o daqui sobe na tentativa seguinte", async () => {
    await preparar();
    const b = await paradaComOVivo();
    calar(pasta(b.id), { quando: (n) => n === 2 });
    posse().marcarParaSair(b.id);
    await voltas(1);
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1", "o do cofre já não renova: a conta não é solta com ele lá");
    assert.equal(posse().posses.has(b.id), false, "e a posse lembrada não vale para devolver");
    assert.equal(naPasta(b.id), "r-B2");
    assert.equal(await noCofre(b.contaId), "r-B1");
    await voltas(5);
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b, "no fim");
    assert.equal(posse().ocupada(b.id), false);
  });

  test("a nuvem também cai na hora de soltar: a conta segue na lista, e nada sobe sem conferir", async () => {
    await preparar();
    const b = await parada(login("B1", 40), login("B2", 60), 4, { semVencimento: true });
    const gravarDeNovo = semGravar(pasta(b.id));
    const soltar = nuvem.soltarPosse.bind(nuvem);
    nuvem.soltarPosse = async (id) => {
      if (id === b.contaId) throw new ErroNuvem("fetch failed", true);
      return soltar(id);
    };
    posse().marcarParaSair(b.id);
    await voltas(12);
    assert.equal(posse().posses.has(b.id), false);
    assert.equal(await noCofre(b.contaId), "r-B2");
    nuvem.soltarPosse = soltar;
    gravarDeNovo();
    await voltas(5);
    assert.equal(naPasta(b.id), "r-B2");
    livre(b, "no fim");
  });
});

describe("a conta que a nuvem mandou", () => {
  test("não entra com a cópia velha: a em uso fica, a outra é solta, e em 1 minuto a troca acontece com o login vivo", async () => {
    const { a, aId } = await preparar();
    const b = await paradaComOVivo();
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const falar = calar(pasta(b.id));
    await voltas(1);
    assert.equal(e().ativa, a);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-A1");
    assert.equal(naPasta(b.id), "r-B2");
    livre(b);
    assert.equal(banco.donoDaPosse(aId), "pc-1", "a que as sessões usam segue com este computador");
    assert.equal(m.agente.online, true, "não é falta de internet");
    assert.ok(m.log.linhas.some((l) => /a conta atribuída \(b@exemplo\.com\) não entrou: o login guardado neste computador não se conferiu/.test(l)));
    await voltas(3);
    assert.equal(chamadas("pegarPosse", b.contaId), 1, "não tenta a cada busca");
    falar();
    await voltas(2);
    assert.equal(e().ativa, b.id);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-B2");
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1");
    await voltas(8);
    assert.equal(await noCofre(b.contaId), "r-B2", "e o login vivo chega ao cofre");
  });

  test("não entra por mais de 5 minutos: sai o alerta de sempre, uma vez, com o motivo", async () => {
    await preparar();
    const b = await paradaComOVivo();
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    calar(pasta(b.id));
    await voltas(40);
    const avisos = banco.eventos.filter((x) => (x.dados as { motivo?: string } | null)?.motivo === "troca_falhou");
    assert.equal(avisos.length, 1);
    assert.match(avisos[0]!.texto, /não se conferiu com o do cofre \(o chaveiro não respondeu\)/);
    livre(b);
  });

  test("é a que já consta em uso, com as sessões sem login: volta em 1 minuto, e segue com este computador", async () => {
    const { a, aId } = await preparar();
    m.cred.d.set(pasta(a), login("A2", 60));
    await gravarNoCofre(aId, login("A1", 48), 9);
    m.cred.d.delete(PRINCIPAL); // a pessoa saiu da conta no assistente
    await m.agente.ciclo();
    const falar = calar(pasta(a));
    await voltas(9);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), null, "sem conferir, a cópia velha não vai para as sessões");
    assert.equal(naPasta(a), "r-A2");
    assert.equal(banco.donoDaPosse(aId), "pc-1", "ninguém mais a pega enquanto isso");
    falar();
    await voltas(5);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-A2", "sem esperar os 10 minutos da reposição");
  });
});

describe("a conta do agy que a nuvem mandou", () => {
  function blobAgy(tok: string, horas = 40): Blob {
    const token: Record<string, unknown> = {};
    token["access" + "_token"] = tok;
    token["refresh" + "_token"] = `r${tok}`;
    token["token" + "_type"] = "Bearer";
    token["expiry"] = new Date((T0 + horas * H) * 1000).toISOString();
    return { auth_method: "oauth", token } as Blob;
  }
  // o agy de verdade não diz o e-mail no uso: a conta em uso se conhece pelo login
  const perfilDe = (email: string): Perfil => ({ accountUuid: null, email, orgUuid: null, org: null, orgTipo: null, tier: null });

  test("a pasta não se lê: a em uso fica, a outra é solta, e em 1 minuto ela entra", async () => {
    banco = new BancoFalso();
    banco.config = { ...banco.config, auto: true };
    nuvem = new NuvemFalsa(banco, "pc-1");
    const uso = { groups: [{ name: "gemini", buckets: [{ id: "gemini-5h", remaining_fraction: 0.9 }] }] };
    m = await montar({ nuvem, exec: { rodar: async () => ({ codigo: 0, saida: JSON.stringify(uso), erro: "" }), iniciar: () => new ProcessoFalso() }, temAgy: () => true });
    banco.agora = () => m.relogio.agora();
    const tr = m.agente.trocadorAgy;
    const cred = new CredenciaisAgyArquivo(m.c.principalAgyDir);
    const chave = (await lerChave(m.guarda))!;
    const semear = async (letra: string) => {
      const email = `${letra.toLowerCase()}@agy.exemplo`;
      const onde = tr.novaPasta();
      const id = tr.registrar(perfilDe(email), onde, blobAgy(`${letra}1`));
      await cred.gravar(onde, blobAgy(`${letra}1`));
      const contaId = banco.conta(email, null, "agy").id;
      const { cifrado, nonce } = cifrarLoginDe(chave, aadConta(contaId, 2), blobAgy(`${letra}1`), "agy");
      banco.contas.get(contaId)!.cofre = { cifrado, nonce, versao: 2, expira_em: null };
      Object.assign(e().contas[id]!, { contaId, versaoCofre: 2, lidoEm: T0, fonte: "api", janelas: [{ tipo: "five_hour", pct: 5, resetEm: T0 + H }] });
      return { id, contaId };
    };
    const x = await semear("X");
    const y = await semear("Y");
    e().ativaAgy = x.id;
    await cred.gravar(PRINCIPAL, blobAgy("X1"));
    banco.atribuirAgy("pc-1", x.contaId, "decisão da nuvem");
    await m.agente.busca();
    // o arquivo dela não se abre (aqui, virou uma pasta)
    const arquivo = path.join(pasta(y.id), ARQUIVO_TOKEN_AGY);
    fs.rmSync(arquivo);
    fs.mkdirSync(arquivo);
    banco.atribuirAgy("pc-1", y.contaId, "a outra tem mais folga");
    await voltas(1);
    const agy = m.agente.posseAgy!;
    assert.equal(e().ativaAgy, x.id);
    assert.equal(banco.donoDaPosse(y.contaId), null);
    assert.equal(agy.posses.has(y.id), false);
    assert.equal(banco.donoDaPosse(x.contaId), "pc-1");
    assert.equal(m.agente.online, true, "não é falta de internet");
    assert.ok(m.log.linhas.some((l) => /a troca do agy para .* não firmou: o login guardado neste computador não se conferiu/.test(l)));
    await voltas(3);
    assert.equal(chamadas("pegarPosse", y.contaId), 1, "não tenta a cada busca");
    // 0.33.3: tenta a cada minuto, e o registro diz uma vez por episódio
    const linhas = () => m.log.linhas.filter((l) => /a troca do agy para .* não firmou/.test(l)).length;
    await voltas(3, 61);
    assert.ok(chamadas("pegarPosse", y.contaId) >= 3, "tentou de novo");
    assert.equal(linhas(), 1);
    fs.rmdirSync(arquivo);
    await cred.gravar(pasta(y.id), blobAgy("Y1"));
    await voltas(2, 61);
    assert.equal(e().ativaAgy, y.id);
    assert.equal(oauthDe(await cred.ler(PRINCIPAL), "agy").accessToken, "Y1");
    banco.atribuirAgy("pc-1", x.contaId, "volta");
    await voltas(2, 61);
    assert.equal(e().ativaAgy, x.id);
    fs.rmSync(arquivo);
    fs.mkdirSync(arquivo);
    banco.atribuirAgy("pc-1", y.contaId, "a outra tem mais folga");
    await voltas(3, 61);
    assert.equal(linhas(), 2, "respondeu e parou de novo: outro episódio");
  });
});

describe("quem pediu a conta à mão", () => {
  test("a troca com --local não põe em uso a cópia que não se conferiu", async () => {
    const { a } = await preparar();
    const b = await paradaComOVivo();
    const falar = calar(pasta(b.id));
    const r = await m.agente.alvoPonte().trocar!({ email: "b@exemplo.com", local: true });
    assert.equal(r.status, 409);
    assert.match(JSON.stringify(r.corpo), /não troquei para b@exemplo\.com: .*não se conferiu com o do cofre.*tente de novo/);
    assert.equal(e().ativa, a);
    assert.equal(naPasta(b.id), "r-B2");
    livre(b);
    falar();
    const r2 = await m.agente.alvoPonte().trocar!({ email: "b@exemplo.com", local: true });
    assert.equal(r2.status, 200);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-B2");
  });

  test("o Corrigir diz que não leu o login, e não que a conta está com outro computador", async () => {
    await preparar();
    const b = await paradaComOVivo();
    e().contas[b.id]!.precisaLogin = true;
    calar(pasta(b.id));
    const r = await m.agente.consertarContas();
    assert.match(r.texto, /o login guardado aqui não se leu agora \(confiro de novo depois\): b@exemplo\.com/);
    assert.doesNotMatch(r.texto, /outro computador/);
    assert.equal(naPasta(b.id), "r-B2");
    assert.equal(r.ok, false, "e o botão não diz que deu certo");
  });
});

describe("soltar sem conferir não larga o login que só existe aqui", () => {
  /** Uma promessa que o teste termina quando quer. */
  function aberta() {
    let terminar!: () => void;
    const fim = new Promise<void>((r) => (terminar = r));
    return { fim, terminar };
  }
  /** Ninguém solta a conta na nuvem; depois, com o chaveiro bom, o login daqui sobe e ela fica livre. */
  async function ficaAteSubir(b: { id: string; contaId: string }, falar: () => void) {
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1", "não foi solta com o login velho no cofre");
    assert.equal(posse().temPosse(b.id), false, "e ninguém daqui a usa sem conferir");
    assert.ok(posse().soltarDepois.has(b.id), "a saída cuida dela");
    falar();
    await voltas(4);
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b, "no fim");
  }

  test("o login já se renovou aqui e ainda não subiu", async () => {
    await preparar();
    const b = await paradaComOVivo();
    posse().renovadas.add(b.id);
    const falar = calar(pasta(b.id));
    await m.agente.lerUsoConta(b.id, true);
    await ficaAteSubir(b, falar);
  });

  test("a última subida dele não deu certo", async () => {
    await preparar();
    const b = await paradaComOVivo();
    const devolver = nuvem.devolverCofre.bind(nuvem);
    nuvem.devolverCofre = async () => {
      throw new Error("502");
    };
    await m.agente.lerUsoConta(b.id, true);
    nuvem.devolverCofre = devolver;
    posse().renovadas.clear(); // só a marca da subida que falhou
    posse().posses.clear();
    const falar = calar(pasta(b.id));
    await m.agente.lerUsoConta(b.id, true);
    await ficaAteSubir(b, falar);
  });

  test("o mesmo quando a nuvem não diz quando vence o login do cofre", async () => {
    await preparar();
    const b = await parada(login("B2", 60), login("B1", 40), 4, { semVencimento: true });
    const devolver = nuvem.devolverCofre.bind(nuvem);
    nuvem.devolverCofre = async () => {
      throw new Error("502");
    };
    posse().marcarParaSair(b.id);
    await voltas(1);
    nuvem.devolverCofre = devolver;
    posse().renovadas.clear(); // só a marca da subida que falhou
    posse().posses.clear();
    calar(pasta(b.id), { quando: (n) => n === 2 });
    await voltas(1);
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1", "não foi solta com o login velho no cofre");
    assert.equal(posse().posses.has(b.id), false);
    await voltas(5);
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b, "no fim");
  });

  test("a conta já estava saindo de uso", async () => {
    await preparar();
    const b = await paradaComOVivo();
    posse().marcarParaSair(b.id, m.relogio.agora() + 3600);
    const falar = calar(pasta(b.id));
    await m.agente.lerUsoConta(b.id, true);
    await ficaAteSubir(b, falar);
  });

  test("outra leitura da mesma conta está rodando", async () => {
    await preparar();
    const b = await paradaComOVivo();
    const espera = aberta();
    const cred = m.cred as unknown as { lerEstrito?: (x: string) => Promise<Blob | null> };
    const chaveiro = aberta();
    let n = 0;
    cred.lerEstrito = async (x) => {
      if (x !== pasta(b.id) || ++n > 1) return m.cred.ler(x);
      await chaveiro.fim;
      throw new Error("o chaveiro não respondeu");
    };
    const primeira = posse().com(b.id, "leitura", async () => true).catch((x: Error) => x.message);
    await respirar();
    const segunda = posse().com(b.id, "leitura", () => espera.fim); // aproveita a posse que a primeira pegou
    await respirar();
    chaveiro.terminar();
    assert.match(String(await primeira), /não se conferiu/);
    assert.equal(chamadas("soltarPosse", b.contaId), 0, "a segunda ainda usa o login dela");
    await voltas(1);
    assert.equal(chamadas("soltarPosse", b.contaId), 0);
    espera.terminar();
    await segunda;
    await ficaAteSubir(b, () => delete cred.lerEstrito);
  });

  test("a nuvem manda a conta com uma leitura dela rodando: a posse da leitura, já conferida, não sai da mão", async () => {
    await preparar();
    const b = await paradaComOVivo();
    const espera = aberta();
    const leitura = posse().com(b.id, "leitura", () => espera.fim);
    await respirar();
    const falar = calar(pasta(b.id));
    await posse().soltarSemSubir(b.id);
    assert.equal(posse().temPosse(b.id), true);
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1");
    falar();
    espera.terminar();
    await leitura;
    await voltas(4);
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b);
  });

  test("alguém daqui está renovando o login dela fora de uma posse curta: a saída também espera", async () => {
    await preparar();
    const b = await paradaComOVivo();
    const espera = aberta();
    const renovando = m.agente.trocador.travaConta(b.id).com(() => espera.fim);
    const falar = calar(pasta(b.id));
    await assert.rejects(posse().com(b.id, "leitura", async () => true), /não se conferiu/);
    falar();
    await posse().processarSaidas();
    assert.equal(chamadas("soltarPosse", b.contaId), 0);
    assert.equal(chamadas("devolverCofre", b.contaId), 0, "o login de agora pode estar girando");
    espera.terminar();
    await renovando;
    await voltas(4);
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b);
  });

  test("pegaram a conta de novo enquanto a nuvem soltava: a posse lembrada não vale", async () => {
    await preparar();
    const b = await paradaComOVivo();
    const espera = aberta();
    const soltar = nuvem.soltarPosse.bind(nuvem);
    nuvem.soltarPosse = async (x) => {
      await espera.fim; // o pedido de pegar chega à nuvem antes deste
      return soltar(x);
    };
    const falar = calar(pasta(b.id));
    const leitura = posse().com(b.id, "leitura", async () => true).catch(() => undefined);
    await respirar();
    falar();
    assert.equal((await posse().pegar(b.id, "leitura", 60)).ok, true);
    espera.terminar();
    await leitura;
    assert.equal(banco.donoDaPosse(b.contaId), null, "preparo: a nuvem soltou depois de entregar");
    assert.equal(posse().temPosse(b.id), false);
  });

  test("a cópia do cofre vale e não se grava aqui, depois de uma subida que falhou: a conta não fica presa", async () => {
    await preparar();
    const b = await parada(login("B1", 40), login("B2", 60));
    posse().renovadas.add(b.id);
    semGravar(pasta(b.id));
    posse().marcarParaSair(b.id);
    await voltas(2);
    livre(b);
    assert.equal(await noCofre(b.contaId), "r-B2");
  });

  test("o chaveiro para de responder depois da conferência, e o login gira no meio: a conta não é solta com o velho no cofre", async () => {
    await preparar();
    const b = await parada(login("B1", 40), login("B1", 40), 3);
    let falar = () => {};
    await posse().com(b.id, "renovacao", async () => {
      falar = calar(pasta(b.id));
      m.cred.d.set(pasta(b.id), login("B2", 60));
    });
    assert.equal(chamadas("soltarPosse", b.contaId), 0);
    falar();
    await voltas(5);
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b);
  });

  test("nem antes nem depois do trabalho a pasta respondeu: vale como se o login tivesse mudado", async () => {
    await preparar();
    const b = await parada(login("B1", 40), login("B1", 40), 3);
    const falar = calar(pasta(b.id), { quando: (n) => n > 1 });
    const ler = m.cred.ler.bind(m.cred);
    m.cred.ler = async (x) => (x === pasta(b.id) ? null : ler(x));
    await posse().com(b.id, "renovacao", async () => void m.cred.d.set(pasta(b.id), login("B2", 60)));
    assert.equal(chamadas("soltarPosse", b.contaId), 0, "sem saber se o login girou, a conta não é solta");
    falar();
    await voltas(5);
    assert.equal(await noCofre(b.contaId), "r-B2");
    livre(b);
  });
});

describe("a conta que chega do cofre pela primeira vez", () => {
  /** A conta B só existe na nuvem, com um login que já venceu. */
  async function nova() {
    const { a } = await preparar();
    const contaId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(contaId, login("B1", 1), 3);
    m.api.recusados.add("B1");
    banco.atribuir("pc-1", contaId, "a outra tem mais folga");
    return { a, contaId };
  }
  const pastasNovas = (a: string) => [...m.cred.d.keys()].filter((x) => x !== PRINCIPAL && x !== pasta(a));
  const daB = () => Object.values(e().contas).find((c) => c.email === "b@exemplo.com");

  test("renovou, e a pasta não se lê: o login vivo fica nela, a conta não é solta, e ele entra quando o chaveiro volta", async () => {
    const { a, contaId } = await nova();
    let falar = () => {};
    m.cli.aoRenovar = (p) => {
      m.cred.d.set(p, login("B2", 60));
      falar = calar(p);
      m.cli.aoRenovar = () => undefined; // o B1 já não renova
    };
    await voltas(1);
    assert.equal(e().ativa, a);
    assert.deepEqual(pastasNovas(a).map((x) => renovacaoDe(m.cred.agora(x))), ["r-B2"], "o único login que renova segue na pasta");
    assert.equal(banco.donoDaPosse(contaId), "pc-1", "ninguém recebe o login morto do cofre");
    assert.ok(m.log.linhas.some((l) => /a conta atribuída \(b@exemplo\.com\) não entrou: .*não se leu depois de renovar/.test(l)));
    const pedidos = chamadas("pegarPosse", contaId);
    await voltas(2);
    assert.equal(chamadas("pegarPosse", contaId), pedidos, "não tenta a cada busca");
    falar();
    for (let i = 0; i < 8; i++) {
      m.relogio.t += 15;
      await m.agente.ciclo();
      await m.agente.busca();
      await m.agente.esperar();
    }
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-B2");
    await voltas(6);
    assert.equal(banco.donoDaPosse(contaId), "pc-1");
    const c = banco.contas.get(contaId)!.cofre!;
    assert.ok(Date.parse(c.expira_em!) > (T0 + 50 * H) * 1000, "e o cofre recebe o login novo");
  });

  test("a tentativa seguinte vem antes de a varredura achar a pasta: começa por ela, e não pelo login gasto do cofre", async () => {
    const { a, contaId } = await nova();
    let falar = () => {};
    m.cli.aoRenovar = (p) => {
      m.cred.d.set(p, login("B2", 60));
      falar = calar(p);
      m.cli.aoRenovar = () => undefined;
    };
    await voltas(6); // sem o ciclo, ninguém varre as pastas; a segunda tentativa também não a lê
    assert.ok(chamadas("pegarPosse", contaId) >= 2, "preparo: tentou de novo");
    assert.deepEqual(pastasNovas(a).map((x) => renovacaoDe(m.cred.agora(x))), ["r-B2"], "não monta outra pasta com o login gasto");
    assert.equal(banco.donoDaPosse(contaId), "pc-1");
    falar();
    await voltas(5);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-B2");
    assert.equal(e().ativa, daB()!.id);
    assert.equal(e().eventos.some((x) => /entre de novo/.test(x.texto)), false, "ninguém pede para entrar de novo");
    assert.equal(await noCofre(contaId), "r-B2", "e o cofre recebe o login novo");
  });

  test("a pasta da tentativa de antes ficou vazia: vale o login do cofre", async () => {
    const { a, contaId } = await nova();
    let falar = () => {};
    m.cli.aoRenovar = (p) => {
      falar = calar(p);
      m.cli.aoRenovar = () => undefined;
    };
    await voltas(1);
    falar();
    for (const x of pastasNovas(a)) m.cred.d.delete(x);
    m.api.recusados.clear();
    await voltas(5);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-B1");
    assert.equal(e().ativa, daB()!.id);
    assert.equal(banco.donoDaPosse(contaId), "pc-1");
  });

  test("a pasta da tentativa de antes ficou com o login gasto, e outro computador já renovou a conta: vale o do cofre", async () => {
    const { a, contaId } = await nova();
    let falar = () => {};
    m.cli.aoRenovar = (p) => {
      falar = calar(p); // o assistente também não leu: nada se renovou
      m.cli.aoRenovar = () => undefined;
    };
    await voltas(1);
    falar();
    assert.deepEqual(pastasNovas(a).map((x) => renovacaoDe(m.cred.agora(x))), ["r-B1"], "preparo");
    await gravarNoCofre(contaId, login("B3", 70), 4);
    await voltas(5);
    assert.equal(e().ativa, daB()!.id);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-B3");
    assert.deepEqual(pastasNovas(a).map((x) => renovacaoDe(m.cred.agora(x))), ["r-B3"]);
    assert.equal(!!daB()!.precisaLogin, false);
    assert.equal(e().eventos.some((x) => /entre de novo/.test(x.texto)), false);
  });

  test("a da tentativa de antes é de uma conta que agora usa o login próprio aqui: o renovado volta ao cofre", async () => {
    const { contaId } = await nova();
    let falar = () => {};
    m.cli.aoRenovar = (p) => {
      m.cred.d.set(p, login("B2", 60));
      falar = calar(p);
      m.cli.aoRenovar = () => undefined;
    };
    await voltas(1);
    falar();
    const b = contaEstacionada(m, "B", 5);
    e().contas[b]!.proprio = true;
    m.cred.d.set(pasta(b), login("B9", 50));
    await voltas(5);
    assert.equal(await noCofre(contaId), "r-B2");
    assert.equal(naPasta(b), "r-B9", "o login próprio não muda");
  });

  test("a pasta nova não grava: nada fica pela metade, a conta é solta, e em 1 minuto ela entra", async () => {
    const { a, contaId } = await nova();
    m.api.recusados.clear();
    const gravar = m.cred.gravar.bind(m.cred);
    m.cred.gravar = async (x, b) => {
      await gravar(x, b);
      if (x !== PRINCIPAL && x !== pasta(a)) throw new Error("não consegui gravar no chaveiro");
    };
    await voltas(1);
    assert.deepEqual(pastasNovas(a), []);
    assert.equal(banco.donoDaPosse(contaId), null);
    assert.equal(m.agente.online, true, "não é falta de internet");
    assert.ok(m.log.linhas.some((l) => /a conta atribuída \(b@exemplo\.com\) não entrou: .*não se guardou neste computador/.test(l)));
    m.cred.gravar = gravar;
    await voltas(5);
    assert.equal(e().ativa, daB()!.id);
  });

  /** A B está aqui sem nunca ter entrado na nuvem, e a nuvem já a conhece por outro computador. */
  async function foraDaNuvem(daqui: Blob, doCofre: Blob) {
    await preparar();
    const contaId = banco.conta("b@exemplo.com").id;
    await gravarNoCofre(contaId, doCofre, 3);
    const id = contaEstacionada(m, "B", 5);
    m.cred.d.set(pasta(id), daqui);
    banco.atribuir("pc-1", contaId, "a outra tem mais folga");
    const r = await nuvem.pegarPosse(contaId, "uso", 120);
    assert.ok(r.cofre, "preparo");
    const logins = [...m.cred.d.keys()].sort();
    const montarConta = (renovar: (p: string) => Promise<void> = async () => undefined) => posse().materializar(contaId, "b@exemplo.com", r.cofre, renovar);
    const semSobra = () => assert.deepEqual([...m.cred.d.keys()].sort(), logins, "a pasta montada à toa sai");
    const novas = () => [...m.cred.d.keys()].filter((x) => !logins.includes(x));
    return { id, contaId, montarConta, semSobra, novas };
  }

  test("ela já estava aqui, com um login que vence depois do que está no cofre: fica o daqui, e ele sobe", async () => {
    const b = await foraDaNuvem(login("B2", 60), login("B1", 40));
    assert.equal(await b.montarConta(), b.id);
    assert.equal(naPasta(b.id), "r-B2");
    assert.equal(posse().renovadas.has(b.id), true);
    b.semSobra();
  });

  test("a varredura põe a pasta nova no lugar da outra durante a montagem: o login dela não é apagado", async () => {
    const b = await foraDaNuvem(login("B1", 40), login("B2", 60));
    const antiga = pasta(b.id);
    const gravar = m.cred.gravar.bind(m.cred);
    m.cred.gravar = async (x, login) => {
      await gravar(x, login);
      if (x === antiga) e().contas[b.id]!.pasta = b.novas()[0]!;
    };
    assert.equal(await b.montarConta(), b.id);
    assert.notEqual(pasta(b.id), antiga, "preparo: a varredura trocou a pasta");
    assert.equal(naPasta(b.id), "r-B2");
  });

  test("ela já estava aqui com o login velho: entra o do cofre", async () => {
    const b = await foraDaNuvem(login("B1", 40), login("B2", 60));
    assert.equal(await b.montarConta(), b.id);
    assert.equal(naPasta(b.id), "r-B2");
    assert.equal(e().contas[b.id]!.versaoCofre, 3);
    assert.equal(posse().renovadas.has(b.id), false);
  });

  test("ela já estava aqui, e a pasta dela não se lê: nada é trocado, e a conta é solta", async () => {
    const b = await foraDaNuvem(login("B2", 60), login("B1", 40));
    calar(pasta(b.id));
    await assert.rejects(b.montarConta(), /não se guardou neste computador \(o chaveiro não respondeu\)/);
    assert.equal(naPasta(b.id), "r-B2");
    assert.equal(banco.donoDaPosse(b.contaId), null);
    b.semSobra();
  });

  test("o mesmo, com o login do cofre renovado no caminho: o novo volta ao cofre antes de sair daqui", async () => {
    const b = await foraDaNuvem(login("B3", 70), login("B1", 1));
    m.api.recusados.add("B1");
    calar(pasta(b.id));
    await assert.rejects(b.montarConta(async (p) => void m.cred.d.set(p, login("B2", 60))), /não se guardou/);
    assert.equal(await noCofre(b.contaId), "r-B2");
    assert.equal(naPasta(b.id), "r-B3");
  });
});

describe("a pasta que não responde não é uma conta sem login", () => {
  /** Sem a nuvem: a conta A em uso e a B parada. */
  async function aSos(daB = login("B2", 60)) {
    m = await montar();
    const a = await ativaEm(m, "A", 10);
    const b = contaEstacionada(m, "B", 5);
    m.cred.d.set(pasta(b), daB);
    return { a, b, tr: m.agente.trocador };
  }

  test("a troca não acontece, e ninguém pede para entrar de novo", async () => {
    const { a, b, tr } = await aSos();
    const falar = calar(pasta(b));
    const r = await tr.trocar(b, "teste");
    assert.equal(r.ok, false);
    assert.match(r.erro!, /não se leu agora/);
    assert.equal(!!e().contas[b]!.precisaLogin, false);
    assert.equal(e().ativa, a);
    assert.equal(e().eventos.some((x) => /entre de novo/.test(x.texto)), false);
    falar();
    assert.equal((await tr.trocar(b, "teste")).ok, true);
  });

  test("a que renovou na hora da troca e não se leu depois: o login de antes não vai para as sessões", async () => {
    for (const recusado of [false, true]) {
      const { a, b, tr } = await aSos(recusado ? login("B1", 60) : blob("B1", true, 60, T0));
      if (recusado) {
        m.api.recusados.add("B1");
        e().contas[b]!.lidoEm = null;
      }
      m.cli.aoRenovar = (p) => {
        m.cred.d.set(p, login("B2", 70));
        calar(p);
      };
      const r = await tr.trocar(b, "teste");
      assert.match(r.erro ?? "", /não se leu agora/);
      assert.equal(e().ativa, a);
      assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-A1");
      assert.equal(!!e().contas[b]!.precisaLogin, false);
      m.limpar();
    }
  });

  test("a leitura de uso diz que não leu, e a seguinte volta a ler", async () => {
    const { b, tr } = await aSos();
    const falar = calar(pasta(b));
    await tr.lerUso(b, true);
    assert.equal(!!e().contas[b]!.precisaLogin, false);
    assert.match(e().contas[b]!.erro!, /não se leu agora/);
    assert.equal(tr.ultimaLeitura[b], m.relogio.agora(), "tenta no prazo das paradas, e não a cada ciclo");
    falar();
    await tr.lerUso(b, true);
    assert.equal(e().contas[b]!.erro, null);
  });

  test("as sessões só têm o acesso, e a pasta da que sai não responde: o token de renovação de lá não é apagado", async () => {
    const { a, b, tr } = await aSos();
    m.cred.d.set(pasta(a), login("A1", 48));
    m.cred.d.set(PRINCIPAL, blob("A1", false, 48 * H, T0));
    calar(pasta(a));
    await assert.rejects(tr.trocar(b, "teste"), /o chaveiro não respondeu/);
    assert.equal(naPasta(a), "r-A1");
    assert.equal(e().ativa, a);
  });

  test("uma sessão renovou no meio da troca, e a pasta da que entrou não responde: as sessões não ficam sem login", async () => {
    const { a, b, tr } = await aSos();
    assert.equal((await tr.trocar(b, "teste")).ok, true);
    await m.relogio.avancar(CONFERIR_TROCA_MS); // a conferência da própria troca já passou
    m.cred.d.set(PRINCIPAL, login("A2", 60));
    const falar = calar(pasta(b));
    await tr.conferirTroca(b, a, 1);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-A2");
    assert.equal(naPasta(a), "r-A2");
    assert.ok(m.log.linhas.some((l) => /conferir a troca: o chaveiro não respondeu/.test(l)));
    falar();
    await m.relogio.avancar(CONFERIR_TROCA_MS);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-B2", "5 segundos depois ela se refaz");
  });

  test("na conferência, quem não responde é o login das próprias sessões: ela tenta de novo", async () => {
    const { a, b, tr } = await aSos();
    assert.equal((await tr.trocar(b, "teste")).ok, true);
    await m.relogio.avancar(CONFERIR_TROCA_MS);
    m.cred.d.set(PRINCIPAL, login("A2", 60));
    let falar = calar(PRINCIPAL);
    await tr.conferirTroca(b, a, 1);
    falar();
    await m.relogio.avancar(CONFERIR_TROCA_MS);
    assert.equal(renovacaoDe(m.cred.agora(PRINCIPAL)), "r-B2");
    assert.equal(naPasta(a), "r-A2");
    // e num projeto
    const c = contaEstacionada(m, "C", 5);
    const t = { empresa: "e1", nome: "Projeto", pasta: path.join(m.c.base, "trilha-e1"), conta: a } as unknown as NonNullable<ReturnType<typeof tr.trilhaDe>>;
    e().trilhas = { e1: t };
    m.cred.d.set(t.pasta, login("C2", 60));
    falar = calar(t.pasta);
    await tr.conferirTrilha("e1", a, c, 1);
    falar();
    await m.relogio.avancar(CONFERIR_TROCA_MS);
    assert.equal(renovacaoDe(m.cred.agora(t.pasta)), "r-A2");
    assert.equal(naPasta(c), "r-C2");
  });

  test("o mesmo na trilha de um projeto", async () => {
    const { a, b, tr } = await aSos();
    const c = contaEstacionada(m, "C", 5);
    const t = { empresa: "e1", nome: "Projeto", pasta: path.join(m.c.base, "trilha-e1"), conta: b } as unknown as NonNullable<ReturnType<typeof tr.trilhaDe>>;
    e().trilhas = { e1: t };
    m.cred.d.set(t.pasta, login("C2", 60));
    const falar = calar(pasta(b));
    await tr.conferirTrilha("e1", b, c, 1);
    assert.equal(renovacaoDe(m.cred.agora(t.pasta)), "r-C2");
    assert.equal(naPasta(c), "r-C2");
    assert.equal(e().ativa, a);
    falar();
    await m.relogio.avancar(CONFERIR_TROCA_MS);
    assert.equal(renovacaoDe(m.cred.agora(t.pasta)), "r-B2", "5 segundos depois ela se refaz: ninguém mais veria que não firmou");
    await m.relogio.avancar(CONFERIR_TROCA_MS); // e a conferência que ela marcou acha a B
    // e a que não responde nunca: depois de 3 tentativas, o aviso de sempre
    m.cred.d.set(t.pasta, login("C3", 70));
    calar(pasta(b));
    await tr.conferirTrilha("e1", b, c, 1);
    for (let i = 0; i < 3; i++) await m.relogio.avancar(CONFERIR_TROCA_MS);
    assert.equal(e().eventos.filter((x) => /Projeto: a troca não firmou depois de 3 tentativas/.test(x.texto)).length, 1);
    assert.equal(renovacaoDe(m.cred.agora(t.pasta)), "r-C3", "e as sessões não ficam sem login");
    await m.relogio.avancar(CONFERIR_TROCA_MS);
    assert.equal(e().eventos.filter((x) => /não firmou/.test(x.texto)).length, 1, "um aviso só");
  });
});

describe("a varredura das pastas sem dono", () => {
  const velha = (p: string) => {
    const ha2h = (Date.now() - 2 * 3600_000) / 1000;
    fs.utimesSync(p, ha2h, ha2h);
    m.relogio.t = Math.floor(Date.now() / 1000);
  };
  /** A conta B na lista com um login, e outra pasta dela que ninguém acompanha com outro. */
  async function repetida(daLista: Blob, daSobra: Blob) {
    m = await montar();
    await ativaEm(m, "A", 10);
    const b = contaEstacionada(m, "B", 5);
    m.cred.d.set(pasta(b), daLista);
    const sobra = path.join(m.c.contas, "sobra");
    fs.mkdirSync(sobra);
    m.cred.d.set(sobra, daSobra);
    return { b, antiga: pasta(b), sobra, varrer: () => m.agente.trocador.arrumarPastas(new Set()) };
  }

  test("a pasta que não responde não é apagada, nem depois de 1 hora", async () => {
    m = await montar();
    await ativaEm(m, "A", 10);
    const sobra = path.join(m.c.contas, "sobra");
    fs.mkdirSync(sobra);
    m.cred.d.set(sobra, login("B2", 60));
    velha(sobra);
    const falar = calar(sobra);
    await m.agente.trocador.arrumarPastas(new Set());
    assert.ok(fs.existsSync(sobra));
    falar();
    await m.agente.trocador.arrumarPastas(new Set());
    assert.ok(Object.values(e().contas).some((c) => c.email === "b@exemplo.com" && c.pasta === sobra), "respondeu: a conta volta");
  });

  test("a pasta da conta que está na lista não responde: nenhuma das duas sai", async () => {
    const { b, antiga, sobra, varrer } = await repetida(login("B2", 60), login("B1", 40));
    const falar = calar(antiga);
    await varrer();
    assert.equal(pasta(b), antiga);
    assert.equal(renovacaoDe(m.cred.agora(antiga)), "r-B2");
    assert.equal(renovacaoDe(m.cred.agora(sobra)), "r-B1");
    falar();
    await varrer();
    assert.equal(renovacaoDe(m.cred.agora(antiga)), "r-B2");
    assert.equal(fs.existsSync(sobra), false, "conferidas, a repetida com o login velho sai");
  });

  test("a sobra tem o login emitido depois: ela passa a ser a pasta da conta", async () => {
    const { b, sobra, varrer } = await repetida(login("B1", 40), login("B2", 60));
    await varrer();
    assert.equal(pasta(b), sobra);
    assert.equal(naPasta(b), "r-B2");
  });

  test("a conta está em uso e a sobra tem o login mais novo: ela sai, e o login fica numa cópia à parte", async () => {
    for (const nova of [true, false]) {
      m = await montar();
      const a = await ativaEm(m, "A", 10);
      m.cred.d.set(pasta(a), login("A1", 40));
      m.cred.d.set(PRINCIPAL, login("A1", 40));
      const sobra = path.join(m.c.contas, "sobra");
      fs.mkdirSync(sobra);
      m.cred.d.set(sobra, login("A2", nova ? 60 : 30));
      await m.agente.trocador.arrumarPastas(new Set());
      assert.equal(fs.existsSync(sobra), false);
      assert.equal(naPasta(a), "r-A1");
      const onde = path.join(m.c.base, "copias");
      const copias = fs.existsSync(onde) ? fs.readdirSync(onde).filter((n) => n.startsWith("principal-")) : [];
      assert.deepEqual(copias.map((n) => renovacaoDe(JSON.parse(fs.readFileSync(path.join(onde, n), "utf8")) as Blob)), nova ? ["r-A2"] : []);
      if (nova) m.limpar();
    }
  });

  test("mas não numa conta que usa o login próprio, nem com um login que não renova", async () => {
    const x = await repetida(login("B1", 40), login("B2", 60));
    e().contas[x.b]!.proprio = true;
    await x.varrer();
    assert.equal(naPasta(x.b), "r-B1");
    m.limpar();
    const y = await repetida(login("B1", 40), blob("B2", false, 60 * H, T0));
    await y.varrer();
    assert.equal(naPasta(y.b), "r-B1");
  });

  test("a pasta entrou na lista enquanto a varredura perguntava de quem ela é: o login não é apagado", async () => {
    m = await montar();
    await ativaEm(m, "A", 10);
    const tr = m.agente.trocador;
    const nova = tr.novaPasta("nova");
    m.cred.d.set(nova, login("B2", 60));
    const perfil = m.api.perfil.bind(m.api);
    m.api.perfil = async (tok: string) => {
      const r = await perfil(tok);
      if (tok === "B2") tr.registrar((r as { perfil: Perfil }).perfil, nova, login("B2", 60), "nova");
      return r;
    };
    await tr.arrumarPastas(new Set());
    assert.equal(naPasta("nova"), "r-B2");
    assert.ok(fs.existsSync(nova));
  });
});

test("o aviso que vai à nuvem não leva o caminho da pasta pessoal", async () => {
  await preparar();
  m.agente.trocador.evento("erro", `não li ${m.c.home}/.reveza/contas/x`);
  await m.agente.esperar();
  const x = banco.eventos.find((y) => /não li/.test(y.texto))!;
  assert.equal(x.texto, "não li ~/.reveza/contas/x");
});

describe("a cópia à parte do login, feita enquanto a pasta não respondia", () => {
  const copias = () => {
    const onde = path.join(m.c.base, "copias");
    return fs.existsSync(onde) ? fs.readdirSync(onde).filter((n) => n.startsWith("principal-")) : [];
  };
  /** Alguém entrou na B por fora, com as sessões da A já em `emUso`, a pasta da A em `daPasta` e o chaveiro mudo. */
  async function esperando(emUso: Blob, daPasta: Blob, opcoes?: Parameters<typeof calar>[1]) {
    const { a } = await preparar();
    const b = await parada(login("B1", 48), login("B1", 48), 3);
    m.cred.d.set(pasta(a), daPasta);
    m.cred.d.set(PRINCIPAL, emUso);
    await m.agente.ciclo();
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const falar = calar(pasta(a), opcoes);
    m.cred.d.set(PRINCIPAL, login("B1", 48));
    await m.agente.ciclo();
    assert.equal(copias().length, 1, "preparo: a cópia saiu na hora");
    assert.equal(e().ativa, a, "preparo: a mudança espera");
    return { a, b, falar };
  }

  test("o login entra na pasta: a cópia sai, e só ela", async () => {
    const { a, b, falar } = await esperando(login("A2", 60), login("A1", 48));
    fs.writeFileSync(path.join(m.c.base, "copias", "principal-123.json"), "{}");
    falar();
    await m.agente.ciclo();
    assert.equal(e().ativa, b.id);
    assert.equal(naPasta(a), "r-A2");
    assert.deepEqual(copias(), ["principal-123.json"], "a de outro caso fica");
  });

  test("a pasta já tinha um login mais novo: a cópia sai", async () => {
    const { a, falar } = await esperando(login("A1", 48), login("A2", 60));
    falar();
    await m.agente.ciclo();
    assert.equal(naPasta(a), "r-A2");
    assert.deepEqual(copias(), []);
  });

  test("a pasta tem outro login, que vence quase junto: ninguém sabe qual vale, e a cópia fica", async () => {
    const { a, falar } = await esperando(login("A1", 48), blob("A9", true, 48 * H + 30, T0));
    falar();
    await m.agente.ciclo();
    assert.equal(naPasta(a), "r-A9");
    assert.equal(copias().length, 1);
  });

  test("a pasta tem um login sem como renovar, mesmo que ele vença depois, ou o da cópia já sem isso: a cópia fica", async () => {
    for (const daPasta of [blob("A3", false, 60 * H, T0), blob("A2", false, 48 * H, T0)]) {
      const { a, falar } = await esperando(login("A2", 48), daPasta);
      falar();
      await m.agente.ciclo();
      assert.equal(naPasta(a), null, "preparo: na pasta não há como renovar");
      assert.equal(copias().length, 1);
      m.limpar();
    }
  });

  test("a releitura da pasta não tem resposta: a cópia fica", async () => {
    let depois = 0;
    // muda na 1ª (a que faz a cópia); na volta seguinte a pasta responde, e só a conferência fica sem resposta
    const { a, b } = await esperando(login("A2", 60), login("A1", 48), { quando: (n) => n === 1 || (n === 3 && !!++depois) });
    await m.agente.ciclo();
    assert.equal(depois, 1, "preparo: a conferência ficou sem resposta");
    assert.equal(e().ativa, b.id);
    assert.equal(naPasta(a), "r-A2");
    assert.equal(copias().length, 1);
    assert.ok(m.log.linhas.some((l) => /a cópia do login em .* fica: o chaveiro não respondeu/.test(l)));
  });

  test("a gravação na pasta não ficou: a cópia, a única com o login novo, fica", async () => {
    const { a, falar } = await esperando(login("A2", 60), login("A1", 48));
    falar();
    const gravar = m.cred.gravar.bind(m.cred);
    m.cred.gravar = async (x, b2) => (x === pasta(a) ? undefined : gravar(x, b2));
    await m.agente.ciclo();
    assert.equal(naPasta(a), "r-A1", "preparo: não gravou");
    assert.equal(copias().length, 1);
  });

  test("a de antes voltou à principal antes de a pasta responder: a cópia fica", async () => {
    const { a, falar } = await esperando(login("A2", 60), login("A1", 48));
    m.cred.d.set(PRINCIPAL, login("A2", 60));
    await m.agente.ciclo();
    falar();
    await m.agente.ciclo();
    assert.equal(e().ativa, a);
    assert.equal(copias().length, 1, "o login não está na pasta");
  });
});
