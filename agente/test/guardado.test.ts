// O login guardado com o agente (0.32.0, guardado.ts): com a chave `ceder_dormindo` ligada, o token de renovação da conta
// em uso sai do alcance das sessões, e quem dorme com a conta cedida não a renova ao acordar. Desligada (a de fábrica),
// nada muda. Linhas A1 a A9 do mapa da mudança.
//
// O provedor de mentira gira o token como o de verdade: cada renovação mata o de antes. `queimas` conta quem tentou
// renovar com um token já girado: é o defeito que esta mudança existe para impedir, e todo teste termina com zero.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import fsMutavel, * as fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import type { AddressInfo } from "node:net";
import { executarCli, type Ambiente } from "../src/cli.js";
import { aadConta, cifrarLogin, decifrarLogin } from "../src/cofre/cifra.js";
import { hashRenovacaoDe, type Blob } from "../src/credenciais/blob.js";
import { CredenciaisArquivo } from "../src/credenciais/arquivo.js";
import { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import type { Credenciais } from "../src/credenciais/tipos.js";
import { doctor } from "../src/doctor.js";
import { COMECAR_APOS_S, CredenciaisGuardadas, ESPERA_SESSAO_S, ESPERA_VEZ_S, OCIOSO_S, PAUSA_S, RENOVAR_DE_NOVO_S, SOLTAR_GERAL_S } from "../src/guardado.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { lerChave } from "../src/ligar.js";
import { criarPonte } from "../src/ponte.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, ExecutorFalso, montar, NuvemFalsa, type Montado } from "./falsos.js";

// sem esperar o disco a cada gravação, como no mundo-agy.ts: era quase todo o tempo daqui, e cada arquivo tem um minuto para acabar
fsMutavel.fsyncSync = () => undefined;
syncBuiltinESMExports();

let m: Montado;
let outros: Montado[] = [];
let banco: BancoFalso;
let nuvem: NuvemFalsa;

const e = () => m.agente.estado;
const g = () => e().guardado;
const fns = (fn: string) => banco.chamadas.filter((c) => c.fn === fn);
const marcas = () => fns("loginGuardado").map((c) => c.args[2] as boolean);
const renovacaoDe = (b: Blob | null | undefined) => (b?.claudeAiOauth?.refreshToken as string | undefined) ?? null;
const contaA = () => Object.values(e().contas).find((c) => c.email === "a@exemplo.com")!;
const principal = () => m.cred.agora("principal");
const naPasta = () => m.cred.agora(contaA().pasta);
const conversas = () => m.agente.contador as unknown as { completo: boolean; respostaEm: number; varridoEm: number };
/** O agente leu as conversas até agora (na vida real, de minuto em minuto). */
const lerConversas = () => void Object.assign(conversas(), { completo: true, varridoEm: m.relogio.agora() });

/** O provedor: o token de renovação que vale de cada conta, e quem tentou com um que já girou. */
let vivos: Map<string, string>;
let serie: number;
let queimas: string[];
/** Por quanto tempo valem os logins que ele dá (em segundos). */
let validade: number;
/** O provedor não responde (a renovação tropeça) ou diz que o login morreu. */
let provedor: "ok" | "fora" | "morto";

function girar(b: Blob, quem: string): Blob | null {
  const r = renovacaoDe(b);
  const letra = (r ?? "").slice(2, 3);
  if (!r || vivos.get(letra) !== r) {
    queimas.push(`${quem}: ${r}`);
    vivos.delete(letra); // como o de verdade: usar um token girado derruba a família inteira
    return null;
  }
  const novo = blob(`${letra}${++serie}`, true, validade, m.relogio.agora());
  vivos.set(letra, renovacaoDe(novo)!);
  return { ...b, claudeAiOauth: novo.claudeAiOauth } as Blob;
}

/** Uma sessão aberta do assistente acorda (ou o acesso dela venceu): renova com o que a principal tiver. */
function sessaoRenova(): boolean {
  const p = principal();
  if (!renovacaoDe(p)) return false;
  const novo = girar(p!, "sessão");
  if (novo) m.cred.d.set("principal", novo);
  return !!novo;
}

function ligarProvedor(mm: Montado) {
  mm.cli.aoRenovar = (pasta) => {
    if (provedor === "fora") return { codigo: 1, saida: "", erro: "fetch failed" };
    if (provedor === "morto") return { codigo: 1, saida: "", erro: "OAuth token has expired. Please run /login" };
    const b = mm.cred.agora(pasta)!;
    if ((b.claudeAiOauth!.expiresAt as number) > mm.relogio.agoraMs()) return { codigo: 0, saida: "ok", erro: "" }; // só renova o vencido
    const novo = girar(b, "agente");
    if (!novo) return { codigo: 1, saida: "", erro: "OAuth token has expired. Please run /login" };
    mm.cred.d.set(pasta, novo);
    return { codigo: 0, saida: "ok", erro: "" };
  };
}

/** `ha`: há quanto tempo o agente está ligado quando a conta entra (antes de COMECAR_APOS_S ele não guarda nada). */
async function preparar({ ligada = true, sessoes = "paradas" as "paradas" | "em uso", ha = COMECAR_APOS_S } = {}) {
  vivos = new Map([["A", "r-A1"]]);
  serie = 1;
  queimas = [];
  validade = 8 * 3600;
  provedor = "ok";
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  if (ligada) banco.config.ceder_dormindo = true;
  m = await montar({ nuvem });
  outros = [];
  banco.agora = () => m.relogio.agora();
  ligarProvedor(m);
  lerConversas();
  m.relogio.t += ha;
  if (sessoes === "em uso") usar();
  await ativaEm(m, "A", 10);
  await m.agente.esperar();
  await m.agente.busca();
}

/** Uma sessão respondeu agora. */
const usar = () => void (conversas().respostaEm = m.relogio.agora());

async function busca(depoisDe = 5, { leu = true } = {}) {
  m.relogio.t += depoisDe;
  if (leu && conversas().completo) lerConversas();
  await m.agente.busca();
  await m.agente.esperar();
}

/** Até o login guardado, girado e com a marca de pé. */
async function guardarTudo() {
  await busca(ESPERA_SESSAO_S);
  assert.equal(g()?.marca, "de_pe", "preparo: a marca subiu");
  assert.equal(renovacaoDe(principal()), null, "preparo: a principal ficou sem o token de renovação");
}

async function abrirCofre(contaId: string): Promise<Blob> {
  const c = banco.contas.get(contaId)!.cofre!;
  return decifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, c.versao), c.cifrado, c.nonce);
}

/** A chave desligada no painel: a nuvem apaga as marcas na mesma hora (painel_config, 0076). */
function desligarChave() {
  banco.config.ceder_dormindo = false;
  for (const x of banco.guardados.values()) x.versao = null;
}

/** Um agente novo com o estado e os logins do de agora, como depois de um reinício. */
async function religar(mexer: (estado: Record<string, unknown>) => void = () => undefined, { semNuvem = false } = {}): Promise<void> {
  const velho = m;
  const estado = JSON.parse(fs.readFileSync(velho.c.estado, "utf8")) as Record<string, unknown>;
  mexer(estado);
  const relogio = velho.relogio;
  m = await montar({
    ...(semNuvem ? {} : { nuvem }), relogio, cred: velho.cred as CredenciaisFalsas, chave: await lerChave(velho.guarda),
    antes: (c) => {
      fs.mkdirSync(c.base, { recursive: true });
      fs.writeFileSync(c.estado, JSON.stringify(estado));
    },
  });
  outros.push(velho);
  ligarProvedor(m);
  lerConversas();
}

/** Outro computador recebe a conta, com o login do cofre, renova e devolve o novo ao cofre. */
async function outroUsa(contaId: string, { devolve = true } = {}) {
  banco.atribuir("pc-1", null, "fora do ar: cedeu a conta a um computador no limite");
  banco.atribuir("pc-2", contaId, "recebeu a conta de um computador fora do ar");
  banco.posse.set(contaId, { pc: "pc-2", motivo: "uso", expira: m.relogio.agora() + 120 });
  const novo = girar(await abrirCofre(contaId), "outro computador")!;
  assert.ok(novo, "o login do cofre é o vivo: quem recebe a conta consegue renovar");
  if (!devolve) return;
  const c = banco.contas.get(contaId)!;
  const versao = c.cofre!.versao + 1;
  const { cifrado, nonce } = cifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, versao), novo);
  c.cofre = { cifrado, nonce, versao, expira_em: new Date(novo.claudeAiOauth!.expiresAt as number).toISOString() };
}

/** O outro computador larga a conta. */
function outroLarga(contaId: string) {
  banco.atribuir("pc-2", null, "saiu");
  banco.posse.delete(contaId);
}

/** O único login vivo da conta está em algum lugar de onde ela segue: a principal, a pasta daqui ou o cofre. */
async function loginVivoEmAlgumLugar() {
  const r = vivos.get("A");
  assert.ok(r, "a conta tem um login vivo");
  const c = contaA();
  const cofre = banco.contas.get(c.contaId!)?.cofre ? renovacaoDe(await abrirCofre(c.contaId!)) : null;
  assert.ok([renovacaoDe(principal()), renovacaoDe(naPasta()), cofre].includes(r), "o login vivo não se perdeu");
}

afterEach(async () => {
  try {
    assert.deepEqual(queimas, [], "ninguém renovou com um token já girado");
    await loginVivoEmAlgumLugar();
  } finally {
    m?.limpar();
    for (const o of outros) o.limpar();
  }
});

describe("login guardado: desligado, nada muda (A1)", () => {
  for (const valor of [undefined, false, "true", 1, null] as unknown[]) {
    test(`com a chave em ${JSON.stringify(valor) ?? "falta"}, as sessões seguem com o login inteiro e a nuvem não ouve nada novo`, async () => {
      await preparar({ ligada: false });
      if (valor !== undefined) banco.config.ceder_dormindo = valor;
      for (const s of [5, 15, 130, 700]) await busca(s);
      assert.equal(renovacaoDe(principal()), "r-A1");
      assert.deepEqual(m.cli.renovacoes, [], "o agente não renova a conta em uso");
      assert.equal(fns("loginGuardado").length, 0);
      assert.ok(!("guardado" in e()), "o estado é o de antes");
      assert.ok(!("cederDormindo" in e().config));
      const gravado = fs.readFileSync(m.c.estado, "utf8");
      assert.ok(!/guardado|cederDormindo/.test(gravado), "e o arquivo também");
    });
  }

  test("nuvem de antes (sem a função): ligada por engano, nada é guardado e as sessões seguem com o login inteiro", async () => {
    await preparar({ ligada: false });
    banco.semLoginGuardado = true;
    banco.config.ceder_dormindo = true;
    for (const s of [5, 15, 130]) await busca(s);
    assert.equal(renovacaoDe(principal()), "r-A1");
    assert.equal(g(), undefined);
    assert.deepEqual(m.cli.renovacoes, []);
  });
});

describe("login guardado: guardar, girar e marcar (A2)", () => {
  test("a principal perde o token de renovação, espera 10 s, e o de agora só o agente conhece; o cofre leva o novo e a marca sobe", async () => {
    await preparar();
    assert.equal(renovacaoDe(principal()), null, "guardado já na primeira busca");
    assert.equal(m.cred.token("principal"), "A1", "a sessão segue com o acesso que já usava");
    assert.equal(renovacaoDe(naPasta()), "r-A1");
    assert.deepEqual(m.cli.renovacoes, [], "a renovação que uma sessão já tinha começado termina antes");
    assert.deepEqual(marcas(), [false], "sem a marca enquanto o login que as sessões viram ainda vale");
    await busca(ESPERA_SESSAO_S - 1);
    assert.deepEqual(m.cli.renovacoes, []);
    await busca(1);
    assert.equal(m.cli.renovacoes.length, 1);
    assert.equal(m.cred.token("principal"), "A2");
    assert.equal(renovacaoDe(principal()), null);
    const c = contaA();
    assert.equal(renovacaoDe(await abrirCofre(c.contaId!)), "r-A2", "o cofre tem o login novo");
    assert.equal(g()!.marca, "de_pe");
    assert.equal(banco.guardados.get("pc-1")!.versao, banco.contas.get(c.contaId!)!.cofre!.versao);
    assert.equal(sessaoRenova(), false, "a sessão que acorda não tem com o que renovar");
  });

  test("com sessão respondendo, o login fica guardado mas a marca só sobe depois de 2 minutos sem uso", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    assert.equal(renovacaoDe(principal()), null);
    usar();
    await busca(OCIOSO_S - 1);
    assert.deepEqual(marcas(), [false]);
    await busca(15);
    assert.deepEqual(marcas(), [false, true]);
  });

  test("a resposta que o agente ainda não leu também conta: a marca espera a leitura seguinte das conversas", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    usar();
    await busca(60);
    await busca(70, { leu: false }); // faz 130 s da resposta mais nova que ele conhece, mas a última leitura é de 70 s atrás
    assert.deepEqual(marcas(), [false], "sem ler de novo, ele não sabe se alguém respondeu nesse meio tempo");
    conversas().respostaEm = m.relogio.agora() - 30; // e alguém tinha respondido
    await busca(5);
    assert.deepEqual(marcas(), [false]);
    await busca(OCIOSO_S - 36);
    assert.deepEqual(marcas(), [false]);
    await busca(15);
    assert.deepEqual(marcas(), [false, true]);
  });

  test("a sessão voltou a responder: a marca desce na busca seguinte", async () => {
    await preparar();
    await guardarTudo();
    usar();
    await busca(5);
    assert.equal(g()!.marca, "baixa");
    assert.equal(banco.guardados.get("pc-1")!.versao, null);
  });

  test("sem saber se há sessão (as conversas ainda não foram lidas), conta como em uso", async () => {
    await preparar();
    m.agente.contador.completo = false;
    await busca(ESPERA_SESSAO_S);
    await busca(600);
    assert.deepEqual(marcas(), [false]);
  });

  test("a renovação de perto do vencimento baixa a marca antes de girar, sobe ao cofre e só depois a levanta", async () => {
    await preparar();
    await guardarTudo();
    validade = 8 * 3600;
    const antes = banco.chamadas.length;
    await busca(6 * 3600 + 60);
    const ordem = banco.chamadas.slice(antes).filter((c) => ["loginGuardado", "devolverCofre"].includes(c.fn))
      .map((c) => (c.fn === "loginGuardado" ? (c.args[2] ? "levanta" : "baixa") : "cofre"));
    assert.deepEqual(ordem, ["baixa", "cofre", "levanta"]);
    assert.equal(m.cred.token("principal"), "A3");
    assert.equal(renovacaoDe(principal()), null);
  });

  test("quieto: 20 buscas sem nada a fazer não giram, não falam com a nuvem de novo e quase não leem o chaveiro", async () => {
    await preparar();
    await guardarTudo();
    let leituras = 0;
    const ler = m.cred.ler.bind(m.cred);
    m.cred.ler = async (x) => (leituras++, ler(x));
    const antes = m.cli.renovacoes.length;
    const n = marcas().length;
    for (let i = 0; i < 20; i++) await m.agente.loginGuardado!.passo(true);
    assert.equal(leituras <= 5, true, `leu ${leituras} vezes: as de uma volta só`);
    for (let i = 0; i < 20; i++) await busca(5);
    assert.equal(m.cli.renovacoes.length, antes);
    assert.equal(marcas().length, n);
  });
});

describe("login guardado: acordar com a conta já de outro (A3)", () => {
  test("a conta foi, girou lá, e este computador acorda: nenhuma renovação, nenhuma devolução, conta nova na busca seguinte", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    const b = contaEstacionada(m, "B", 10, { contaId: banco.conta("b@exemplo.com").id });
    vivos.set("B", "r-B1");
    // dorme 9 horas: o acesso daqui venceu, e a conta foi para o outro no meio
    m.relogio.t += 3600;
    await outroUsa(a.contaId!);
    m.relogio.t += 8 * 3600;
    banco.posse.set(a.contaId!, { pc: "pc-2", motivo: "uso", expira: m.relogio.agora() + 120 });
    assert.equal(sessaoRenova(), false, "a sessão que acorda primeiro não renova");
    const renov = m.cli.renovacoes.length;
    const versao = banco.contas.get(a.contaId!)!.cofre!.versao;
    await m.agente.busca();
    await m.agente.ciclo().catch(() => undefined);
    await busca(5);
    await busca(40);
    assert.equal(m.cli.renovacoes.filter((p) => p === a.pasta).length, renov, "o agente não renova a conta que já é de outro");
    assert.equal(banco.contas.get(a.contaId!)!.cofre!.versao, versao, "nem devolve a cópia velha");
    assert.equal(sessaoRenova(), false);
    // a nuvem manda outra: entra em uma busca
    banco.atribuir("pc-1", e().contas[b]!.contaId!, "computador sem conta");
    await busca(5);
    assert.equal(e().ativa, b);
    assert.equal(g()?.conta === a.id, false, "a que saiu não está mais guardada");
    await busca(40);
    await busca(400);
    assert.equal(banco.contas.get(a.contaId!)!.cofre!.versao, versao, "e a saída dela não sobe a cópia velha");
    assert.equal(m.cli.renovacoes.filter((p) => p === a.pasta).length, renov);
  });

  test("a posse da conta já de outro sai da memória: nada mais a usa como se fosse daqui", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    assert.equal(m.agente.posse!.temPosse(a.id), true);
    m.relogio.t += 3600;
    await outroUsa(a.contaId!);
    usar(); // alguém digita assim que o computador acorda
    await m.agente.busca();
    assert.equal(g()!.marca !== "baixa", true, "a marca não conta como baixada");
    assert.equal(m.agente.posse!.temPosse(a.id), false);
    assert.equal(m.agente.trocador["ganchos"].podeRenovar(a.id), false);
  });

  test("saiu e voltou enquanto dormia: o login que o outro deixou no cofre entra na pasta antes de qualquer giro", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    m.relogio.t += 1200;
    await outroUsa(a.contaId!);
    m.relogio.t += 7 * 3600;
    outroLarga(a.contaId!);
    banco.atribuir("pc-1", a.contaId!, "computador sem conta");
    assert.equal(sessaoRenova(), false);
    await m.agente.busca();
    await busca(10);
    await busca(30);
    assert.equal(queimas.length, 0);
    assert.equal(renovacaoDe(naPasta()), vivos.get("A"), "a pasta tem o login vivo");
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(m.cred.token("principal"), m.cred.token(contaA().pasta), "e as sessões o acesso dele");
  });

  test("saiu e voltou enquanto dormia, e o chaveiro não responde ao acordar: nada gira nem sobe até conferir com o cofre", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    m.relogio.t += 1200;
    await outroUsa(a.contaId!);
    m.relogio.t += 7 * 3600;
    outroLarga(a.contaId!);
    banco.atribuir("pc-1", a.contaId!, "computador sem conta");
    const versao = banco.contas.get(a.contaId!)!.cofre!.versao;
    const antes = renovacaoDe(naPasta());
    const cred = m.cred as unknown as { ler: typeof m.cred.ler; lerEstrito?: typeof m.cred.ler };
    const ler = m.cred.ler.bind(m.cred);
    cred.lerEstrito = async (x) => {
      if (x === a.pasta) throw new Error("o chaveiro não respondeu");
      return ler(x);
    };
    for (let i = 0; i < 4; i++) {
      await busca(15);
      assert.equal(m.agente.posse!.posses.has(a.id), false, "a posse que ninguém conferiu não vale para devolver nem para renovar");
      assert.equal(banco.donoDaPosse(a.contaId!), "pc-1", "mas a conta segue com este computador: as sessões usam o login dela");
    }
    assert.equal(await m.agente.loginGuardado!.devolver(60), "segue", "o pedido de devolver o login diz que não deu, e não cai num erro");
    assert.equal(renovacaoDe(naPasta()), antes);
    assert.equal(banco.contas.get(a.contaId!)!.cofre!.versao, versao);
    assert.equal(m.log.linhas.filter((l) => /login guardado: o chaveiro não respondeu; tento de novo na próxima busca/.test(l)).length, 1, "uma linha só");
    delete cred.lerEstrito;
    m.relogio.t += 60;
    for (const s of [15, 15, 30]) await busca(s);
    assert.equal(renovacaoDe(naPasta()), vivos.get("A"), "conferido, o login vivo entra na pasta");
    assert.equal(m.cred.token("principal"), m.cred.token(contaA().pasta));
  });

  test("a pasta não responde: nada gira, nada sobe, e o login não volta às sessões pela metade", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    const antes = renovacaoDe(naPasta());
    const versao = banco.contas.get(a.contaId!)!.cofre!.versao;
    const cred = m.cred as unknown as { ler: typeof m.cred.ler; lerEstrito?: typeof m.cred.ler };
    const ler = m.cred.ler.bind(m.cred);
    cred.ler = async (x) => (x === a.pasta ? null : ler(x));
    cred.lerEstrito = async (x) => {
      if (x === a.pasta) throw new Error("o chaveiro não respondeu");
      return ler(x);
    };
    const renov = m.cli.renovacoes.length;
    m.relogio.t += validade - 600; // hora de renovar
    for (const s of [15, 60, 60]) await busca(s);
    assert.equal(m.cli.renovacoes.length, renov);
    assert.ok(g(), "segue guardado: o silêncio não é o login que morreu");
    // um login só com o acesso não entra numa pasta que não se leu
    await assert.rejects(m.agente.cred.gravar(a.pasta, blob("A9", false, validade, m.relogio.agora())), /não respondeu/);
    assert.equal(renovacaoDe(naPasta()), antes);
    assert.equal(banco.contas.get(a.contaId!)!.cofre!.versao, versao);
    // e desligar a guarda espera a pasta: antes, o agente esquecia que guardava o login, e as sessões ficavam só com o acesso
    banco.config.ceder_dormindo = false;
    for (const s of [15, 60]) await busca(s);
    assert.ok(g());
    cred.ler = ler;
    delete cred.lerEstrito;
    for (const s of [60, 60, 60]) await busca(s);
    assert.equal(g(), undefined);
    assert.equal(renovacaoDe(principal()), vivos.get("A"), "o login voltou inteiro às sessões");
    assert.equal(queimas.length, 0);
  });

  test("voltou, mas o outro ainda está com a posse: espera, sem girar", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    m.relogio.t += 1200;
    await outroUsa(a.contaId!, { devolve: false });
    const noOutro = vivos.get("A")!;
    // a nuvem devolveu a conta a este computador, e o outro ainda não soltou nem mandou o login ao cofre
    banco.atribuir("pc-2", null, "saiu");
    banco.atribuir("pc-1", a.contaId!, "volta");
    m.relogio.t += 7 * 3600;
    banco.posse.set(a.contaId!, { pc: "pc-2", motivo: "uso", expira: m.relogio.agora() + 3600 });
    const renov = m.cli.renovacoes.length;
    await m.agente.busca();
    await busca(60);
    assert.equal(m.cli.renovacoes.length, renov);
    // o outro solta, com o login no cofre
    const c = banco.contas.get(a.contaId!)!;
    const versao = c.cofre!.versao + 1;
    const vivo = { ...blob(noOutro.slice(2), true, 8 * 3600, m.relogio.agora()) };
    const { cifrado, nonce } = cifrarLogin((await lerChave(m.guarda))!, aadConta(a.contaId!, versao), vivo);
    c.cofre = { cifrado, nonce, versao, expira_em: null };
    banco.posse.delete(a.contaId!);
    await busca(60);
    await busca(60);
    assert.equal(queimas.length, 0);
    assert.equal(renovacaoDe(principal()), null);
  });
});

describe("login guardado: a nuvem não responde (A4)", () => {
  test("a resposta de levantar se perdeu: o agente não gira nada até confirmar que a conta é daqui", async () => {
    await preparar();
    nuvem.perderResposta = true;
    await busca(ESPERA_SESSAO_S);
    // perdeu a de levantar (a de baixar foi na primeira busca)
    assert.equal(banco.guardados.get("pc-1")!.versao !== null, true, "a nuvem fez");
    assert.equal(g()!.marca, "talvez");
    assert.equal(m.agente.loginGuardado!.livre(contaA().id), false);
    banco.foraDoAr = true;
    const renov = m.cli.renovacoes.length;
    await busca(7 * 3600);
    assert.equal(m.cli.renovacoes.length, renov, "sem a nuvem e na dúvida, não gira");
    await outroUsaForaDoAr();
    banco.foraDoAr = false;
    await busca(5);
    await busca(60);
    assert.equal(m.cli.renovacoes.length, renov);
  });

  const outroUsaForaDoAr = async () => {
    banco.foraDoAr = false;
    await outroUsa(contaA().contaId!);
  };

  test("marca de pé e nuvem fora: não gira nem perto do vencimento; voltando a nuvem, baixa e renova", async () => {
    await preparar();
    await guardarTudo();
    banco.foraDoAr = true;
    await busca(7 * 3600);
    await busca(3600 + 60);
    assert.equal(m.cli.renovacoes.length, 1);
    banco.foraDoAr = false;
    await busca(5);
    assert.equal(m.cli.renovacoes.length, 2);
    assert.equal(m.cred.token("principal"), "A3");
  });

  /** O computador acordado, com as conversas em uso: uma volta por minuto. */
  const acordado = async (minutos: number) => {
    for (let i = 0; i < minutos; i++) {
      usar();
      await busca(60);
    }
  };

  test("marca baixa, nuvem fora e o computador acordado: em 5 minutos o agente renova, e as sessões não ficam sem login", async () => {
    await preparar({ sessoes: "em uso" });
    // o acesso renovado vale hora e meia, e o seguinte é pedido no último quarto. Menos que isto, ele venceria antes do
    // primeiro login, o que o provedor não faz, e o cofre ficaria com o de antes como o mais novo
    validade = 5400;
    await busca(ESPERA_SESSAO_S);
    assert.equal(g()!.marca, "baixa");
    await acordado(65);
    banco.foraDoAr = true;
    await acordado(5);
    assert.equal(m.cred.token("principal"), "A2", "ainda não faz 5 minutos que a nuvem não responde");
    await acordado(1);
    assert.equal(m.cred.token("principal"), "A3", "a posse valia quando a nuvem parou de responder: gira");
    assert.equal(renovacaoDe(principal()), null);
    banco.foraDoAr = false;
    await busca(5);
    assert.equal(renovacaoDe(await abrirCofre(contaA().contaId!)), "r-A3", "e o novo sobe quando a nuvem volta");
  });

  test("dormiu e acordou sem a nuvem: não gira, por mais que ela demore, e na volta dela confere a posse e renova", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    const renov = m.cli.renovacoes.length;
    banco.foraDoAr = true;
    await busca(6 * 3600 + 60); // o acesso está perto de vencer
    await acordado(15);
    assert.equal(m.cli.renovacoes.length, renov, "a posse venceu durante o sono: a conta pode ser de outro computador");
    banco.foraDoAr = false;
    await busca(5);
    assert.equal(m.cli.renovacoes.length, renov + 1);
    assert.equal(m.cred.token("principal"), "A3");
  });

  test("dormiu com a marca baixa, a conta foi dada à mão a outro computador, que a renovou, e este acorda sem a nuvem: nada queima", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    const a = contaA();
    m.relogio.t += 7 * 3600;
    await outroUsa(a.contaId!);
    banco.foraDoAr = true;
    for (let i = 0; i < 20; i++) await busca(60);
    assert.deepEqual(queimas, [], "o login daqui já não renova, e o do outro computador segue vivo");
    banco.foraDoAr = false;
    await busca(5);
    await busca(60);
    assert.deepEqual(queimas, []);
  });

  test("a nuvem já não respondia antes de dormir: as horas de sono não contam como espera, e quem acorda não gira", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    banco.foraDoAr = true;
    await busca(5); // ainda acordado, já sem resposta
    const renov = m.cli.renovacoes.length;
    await busca(6 * 3600 + 60); // dormiu e acordou sem rede, com o acesso perto de vencer
    assert.equal(m.cli.renovacoes.length, renov, "a conta pode ter ido para outro enquanto ele dormia");
    for (let i = 0; i < 10; i++) await busca(60);
    assert.equal(m.cli.renovacoes.length, renov, "só com a nuvem confirmando que a conta ainda é daqui");
  });

  test("a nuvem tirou a conta e a devolveu entre duas buscas, sem ninguém girar o login: a marca, que caiu lá, sobe de novo", async () => {
    await preparar();
    await guardarTudo();
    const conta = contaA().contaId!;
    banco.atribuir("pc-1", null, "saiu");
    banco.atribuir("pc-1", conta, "voltou");
    assert.equal(banco.guardados.get("pc-1")!.versao, null, "preparo: a marca era da atribuição de antes");
    await busca(5);
    await busca(60);
    assert.equal(g()!.marca, "de_pe");
    assert.equal(banco.guardados.get("pc-1")!.versao, banco.contas.get(conta)!.cofre!.versao);
  });

  test("um pedido atrasado na rede não levanta de novo a marca que o agente baixou", async () => {
    await preparar();
    await guardarTudo();
    const levantar = fns("loginGuardado").at(-1)!.args as [string, number, boolean, number];
    usar();
    await busca(5);
    assert.equal(g()!.marca, "baixa");
    const r = await nuvem.loginGuardado(...levantar);
    assert.equal(r.erro, "pedido antigo");
    assert.equal(banco.guardados.get("pc-1")!.versao, null);
  });

  test("o relógio daqui foi acertado para trás: o pedido segue maior que o de antes", async () => {
    await preparar();
    await guardarTudo();
    m.relogio.t -= 86400;
    banco.guardados.get("pc-1")!.ordem += 5; // e a nuvem já viu um pedido que este estado não lembra
    usar();
    await busca(5);
    assert.equal(g()!.marca, "baixa");
    assert.equal(banco.guardados.get("pc-1")!.versao, null);
  });
});

describe("login guardado: a renovação não vem (A5)", () => {
  test("o provedor tropeça com folga: tenta de novo em 10 minutos e segue guardado", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    provedor = "fora";
    await busca(6 * 3600 + 60);
    const n = m.cli.renovacoes.length;
    await busca(5);
    assert.equal(m.cli.renovacoes.length, n, "não insiste a cada busca");
    assert.ok(g());
    assert.equal(renovacaoDe(principal()), null);
    provedor = "ok";
    await busca(RENOVAR_DE_NOVO_S);
    assert.equal(m.cred.token("principal"), "A3");
  });

  test("a menos de 30 minutos do vencimento e sem renovar: o login volta inteiro às sessões, que renovam sozinhas", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    provedor = "fora";
    await busca(8 * 3600 - 1200);
    assert.equal(renovacaoDe(principal()), "r-A2");
    assert.equal(g(), undefined);
    await busca(60);
    assert.equal(renovacaoDe(principal()), "r-A2", "e fica assim por uma hora");
    provedor = "ok";
    assert.equal(sessaoRenova(), true);
    await busca(PAUSA_S);
    assert.equal(renovacaoDe(principal()), null, "depois tenta guardar de novo");
  });

  test("a conta que não renovou não atrasa a seguinte: outra conta é guardada e girada na hora dela", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    const b = contaEstacionada(m, "B", 10, { contaId: banco.conta("b@exemplo.com").id });
    vivos.set("B", "r-B1");
    provedor = "fora";
    await busca(8 * 3600 - 1200);
    assert.equal(g(), undefined, "preparo: a de antes desistiu por uma hora");
    provedor = "ok";
    m.cred.d.set(e().contas[b]!.pasta, blob("B1", true, 8 * 3600, m.relogio.agora()));
    banco.atribuir("pc-1", e().contas[b]!.contaId!, "limite");
    await busca(5);
    await busca(5);
    assert.equal(g()?.conta, b);
    await busca(OCIOSO_S); // a conta que acabou de entrar conta como em uso (0.34.1)
    assert.equal(g()!.privada, true);
  });

  test("a espera de 10 minutos depois de um tropeço é da conta que tropeçou", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    const b = contaEstacionada(m, "B", 10, { contaId: banco.conta("b@exemplo.com").id });
    vivos.set("B", "r-B1");
    provedor = "fora";
    await busca(6 * 3600 + 60);
    assert.ok(g(), "preparo: tropeçou e segue guardada");
    provedor = "ok";
    m.cred.d.set(e().contas[b]!.pasta, blob("B1", true, 8 * 3600, m.relogio.agora()));
    banco.atribuir("pc-1", e().contas[b]!.contaId!, "limite");
    await busca(5);
    await busca(5);
    await busca(OCIOSO_S);
    assert.deepEqual([g()?.conta, g()?.privada], [b, true]);
  });

  test("o provedor diz que o login morreu: volta às sessões do mesmo jeito, para o Reveza agir como sempre", async () => {
    await preparar({ sessoes: "em uso" });
    provedor = "morto";
    await busca(ESPERA_SESSAO_S);
    assert.equal(g(), undefined);
    assert.equal(renovacaoDe(principal()), "r-A1");
  });
});

describe("login guardado: /login, troca e login próprio (A6)", () => {
  test("a pessoa entra de novo na mesma conta: o login novo vira o guardado, e o de antes não volta", async () => {
    await preparar();
    await guardarTudo();
    vivos.set("A", "r-A9");
    m.cred.d.set("principal", blob("A9", true, 8 * 3600, m.relogio.agora()));
    serie = 9;
    await busca(5);
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(renovacaoDe(naPasta()), "r-A9");
    await busca(ESPERA_SESSAO_S);
    assert.equal(m.cred.token("principal"), "A10");
    assert.equal(renovacaoDe(await abrirCofre(contaA().contaId!)), "r-A10");
    assert.equal(g()!.marca, "de_pe");
  });

  test("a pessoa entra de novo, e o de antes acabou de renovar: vale o login feito por último, e não o acesso mais longo (0.34.4)", async () => {
    await preparar();
    await guardarTudo();
    const fim = (b: Blob, dias: number) => ({ ...b, claudeAiOauth: { ...b.claudeAiOauth, refreshTokenExpiresAt: (m.relogio.agora() + dias * 86_400) * 1000 } }) as Blob;
    m.cred.d.set(contaA().pasta, fim(naPasta()!, 4));
    vivos.set("A", "r-A9");
    m.cred.d.set("principal", fim(blob("A9", true, 5 * 3600, m.relogio.agora()), 29));
    serie = 9;
    await busca(5);
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(renovacaoDe(naPasta()), "r-A9");
  });

  test("o Entrar de novo do painel (0.34.0): o login novo vira o guardado, as sessões ganham só o acesso, e a troca seguinte não o perde", async () => {
    await preparar();
    await guardarTudo();
    const l = m.agente.logins.iniciar("a@exemplo.com");
    vivos.set("A", "r-A9");
    serie = 9;
    m.cred.d.set(l.pasta, blob("A9", true, 8 * 3600, m.relogio.agora()));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    await m.agente.esperar();
    assert.equal(l.estado, "ok");
    assert.equal(contaA().pasta, l.pasta);
    assert.equal(renovacaoDe(principal()), null, "a renovação segue só com o agente");
    await busca(ESPERA_SESSAO_S);
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(renovacaoDe(naPasta()), vivos.get("A"));
    assert.equal(m.cred.token("principal"), naPasta()!.claudeAiOauth!.accessToken);
    assert.equal(renovacaoDe(await abrirCofre(contaA().contaId!)), vivos.get("A"));
    const b = contaEstacionada(m, "B", 10);
    assert.equal((await m.agente.trocador.trocar(b, "teste")).ok, true);
    assert.equal(renovacaoDe(naPasta()), vivos.get("A"));
  });

  test("com a marca de pé, nenhum outro caminho do agente renova a conta, nem com a posse na mão: só depois de baixar", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    m.relogio.t += 8 * 3600; // o acesso venceu
    m.agente.posse!.naMao(a.id, "uso", m.relogio.agora());
    assert.equal(m.agente.posse!.temPosse(a.id), true, "preparo: a posse é daqui");
    const n = m.cli.renovacoes.length;
    assert.equal(await m.agente.trocador.renovarDentro(a.id, true), "bloqueado");
    assert.equal(m.cli.renovacoes.length, n);
    await busca(5);
    assert.equal(m.cli.renovacoes.length, n + 1, "a busca baixa a marca com a nuvem e renova");
  });

  test("a pessoa entra em outra conta: a principal é da outra, e a de antes fica com o login vivo na pasta dela", async () => {
    await preparar();
    await guardarTudo();
    vivos.set("B", "r-B1");
    m.cred.d.set("principal", blob("B1", true, 8 * 3600, m.relogio.agora()));
    await m.agente.trocador.conferirPrincipal();
    assert.equal(renovacaoDe(naPasta()), "r-A2");
    assert.equal(renovacaoDe(principal()), "r-B1", "o login da outra não é mexido");
  });

  test("a pessoa entra em outra conta logo depois da conferência: o login dela não vai para a pasta da guardada", async () => {
    await preparar();
    await guardarTudo();
    vivos.set("B", "r-B1");
    m.cred.d.set("principal", blob("B1", true, 9 * 3600, m.relogio.agora()));
    await m.agente.loginGuardado!.passo(true);
    assert.equal(renovacaoDe(naPasta()), "r-A2", "a pasta segue com o login da conta dela");
    assert.equal(renovacaoDe(principal()), "r-B1", "e o da outra segue inteiro nas sessões");
  });

  test("troca normal com a nuvem: a que sai volta inteira à pasta e ao cofre, a marca dela cai, e a que entra é guardada", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    const b = contaEstacionada(m, "B", 10, { contaId: banco.conta("b@exemplo.com").id });
    vivos.set("B", "r-B1");
    banco.atribuir("pc-1", e().contas[b]!.contaId!, "limite");
    await busca(5);
    assert.equal(e().ativa, b);
    assert.equal(renovacaoDe(naPasta()), "r-A2");
    await busca(30);
    assert.equal(banco.donoDaPosse(a.contaId!), null, "a que saiu foi solta");
    await busca(15);
    await busca(15);
    assert.equal(g()?.conta, b);
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(renovacaoDe(m.cred.agora(e().contas[b]!.pasta)), vivos.get("B"));
  });

  test("depois da troca, uma sessão regrava na principal só o acesso da que saiu: a pasta dela não perde a renovação", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    const b = contaEstacionada(m, "B", 10, { contaId: banco.conta("b@exemplo.com").id });
    vivos.set("B", "r-B1");
    const daSessao = JSON.parse(JSON.stringify(principal())) as Blob;
    banco.atribuir("pc-1", e().contas[b]!.contaId!, "limite");
    await busca(5);
    await busca(5);
    assert.equal(e().ativa, b, "preparo: trocou");
    assert.notEqual(g()?.conta, a.id, "preparo: a guarda da que saiu acabou");
    m.cred.d.set("principal", daSessao);
    await m.agente.trocador.conferirTroca(b, a.id, 1);
    assert.equal(renovacaoDe(naPasta()), "r-A2");
    assert.equal(m.cred.token("principal")!.slice(0, 1), "B", "e a troca foi refeita");
  });

  test("um login já girado, ou sem renovação, nunca entra por cima do vivo", async () => {
    await preparar();
    await guardarTudo();
    const c = contaA();
    await m.agente.cred.gravar(c.pasta, blob("A1", true, 9 * 3600, m.relogio.agora()));
    assert.equal(renovacaoDe(naPasta()), "r-A2");
    await m.agente.cred.gravar(c.pasta, blob("A1", false, 9 * 3600, m.relogio.agora()));
    assert.equal(renovacaoDe(naPasta()), "r-A2");
    await m.agente.cred.gravar("principal", blob("A1", true, 9 * 3600, m.relogio.agora()));
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(m.cred.token("principal"), "A2");
    const lido = await m.agente.cred.ler("principal");
    assert.equal(renovacaoDe(lido), "r-A2", "quem lê pelo agente vê o login inteiro");
    assert.equal(hashRenovacaoDe(lido, "claude"), hashRenovacaoDe(naPasta(), "claude"));
  });

  test("a conta virou login próprio deste computador: as sessões voltam a ter o login inteiro", async () => {
    await preparar();
    await guardarTudo();
    contaA().proprio = true;
    await busca(5);
    assert.equal(g(), undefined);
    assert.equal(renovacaoDe(principal()), "r-A2");
  });
});

describe("login guardado: desligar e devolver (A7)", () => {
  test("a chave foi desligada: as sessões voltam a ter o login inteiro na busca seguinte, sem depender da função nova", async () => {
    await preparar();
    await guardarTudo();
    desligarChave();
    nuvem.loginGuardado = async () => {
      throw new ErroNuvem("function agente_login_guardado failed", false);
    };
    await busca(5);
    assert.equal(renovacaoDe(principal()), "r-A2");
    assert.equal(m.cred.token("principal"), "A2");
    assert.ok(!("guardado" in e()) && !("cederDormindo" in e().config));
    assert.equal(sessaoRenova(), true);
  });

  test("desligada depois de a conta ir para outro: nada volta às sessões, nem quando ela retorna com o login de lá", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    m.relogio.t += 1200;
    await outroUsa(a.contaId!);
    desligarChave();
    await busca(5);
    assert.equal(sessaoRenova(), false, "a conta é de outro");
    outroLarga(a.contaId!);
    banco.atribuir("pc-1", a.contaId!, "computador sem conta");
    await busca(5);
    await busca(60);
    assert.equal(renovacaoDe(principal()), vivos.get("A"), "voltou: o login é o que o outro deixou no cofre");
    assert.equal(g(), undefined);
  });

  test("desligada com o assistente sem login: nada é gravado por cima, e o Reveza repõe a conta com o login inteiro", async () => {
    await preparar();
    await guardarTudo();
    m.cred.d.delete("principal"); // a pessoa saiu da conta no assistente
    desligarChave();
    await busca(5);
    assert.equal(g(), undefined);
    for (let i = 0; i < 15 && !renovacaoDe(principal()); i++) {
      await m.agente.ciclo();
      await busca(60);
    }
    assert.equal(renovacaoDe(principal()), "r-A2", "pelo caminho de sempre, o da 0.31.0");
  });

  test("devolver com o assistente sem login, ou com um acesso que o agente não pôs lá: não mexe, e não diz que devolveu", async () => {
    await preparar();
    await guardarTudo();
    m.cred.d.delete("principal");
    assert.equal(await m.agente.loginGuardado!.devolver(600), "outro");
    assert.equal(m.cred.d.has("principal"), false);
    m.limpar();
    await preparar();
    await guardarTudo();
    m.cred.d.set("principal", blob("Z1", false, 8 * 3600, m.relogio.agora()));
    assert.equal(await m.agente.loginGuardado!.devolver(600), "outro");
    assert.equal(m.cred.token("principal"), "Z1");
  });

  test("desligada com a nuvem fora e a marca de pé: espera a confirmação, porque a conta pode ser de outro", async () => {
    await preparar();
    await guardarTudo();
    delete e().config.cederDormindo;
    banco.foraDoAr = true;
    await busca(5);
    assert.equal(renovacaoDe(principal()), null);
    banco.foraDoAr = false;
    desligarChave();
    await busca(5);
    assert.equal(renovacaoDe(principal()), "r-A2");
  });

  test("devolver (antes de desinstalar ou de voltar de versão): o login volta e não é guardado de novo no prazo pedido", async () => {
    await preparar();
    await guardarTudo();
    assert.equal(await m.agente.loginGuardado!.devolver(600), "inteiro");
    assert.equal(renovacaoDe(principal()), "r-A2");
    await busca(590);
    assert.equal(renovacaoDe(principal()), "r-A2");
    await busca(20);
    assert.equal(renovacaoDe(principal()), null);
  });

  test("devolver sem nada guardado diz que está tudo devolvido", async () => {
    await preparar({ ligada: false });
    assert.equal(await m.agente.loginGuardado!.devolver(600), "nada");
    assert.equal(renovacaoDe(principal()), "r-A1");
  });

  test("devolver com a nuvem fora e a marca de pé: não devolve, e diz que não", async () => {
    await preparar();
    await guardarTudo();
    banco.foraDoAr = true;
    assert.equal(await m.agente.loginGuardado!.devolver(600), "segue");
    assert.equal(renovacaoDe(principal()), null);
  });
});

describe("login guardado: desligar o serviço e religar (A8)", () => {
  test("desligar o serviço logo depois de uma resposta não levanta a marca: uma sessão pode estar no meio de um pedido", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    usar();
    assert.equal(g()!.marca, "baixa");
    const n = marcas().length;
    await m.agente.desligar(1000);
    assert.equal(marcas().length, n);
    assert.equal(banco.guardados.get("pc-1")!.versao, null);
    assert.equal(renovacaoDe(await abrirCofre(contaA().contaId!)), "r-A2", "e o login vai ao cofre como sempre");
  });

  test("acabou de ligar: nos primeiros 10 minutos nada é guardado (a versão pode voltar sozinha para a de antes)", async () => {
    await preparar({ ha: 0 });
    await busca(COMECAR_APOS_S - 10);
    assert.equal(renovacaoDe(principal()), "r-A1");
    assert.equal(g(), undefined);
    assert.equal(fns("loginGuardado").length, 0);
    await busca(10);
    assert.equal(renovacaoDe(principal()), null);
  });

  test("religou com uma cópia velha do estado, que diz que a marca está baixa: confirma com a nuvem antes de girar", async () => {
    await preparar();
    await guardarTudo();
    await religar((estado) => void ((estado.guardado as { marca: string }).marca = "baixa"));
    const antes = banco.chamadas.length;
    m.relogio.t += 6 * 3600 + 60;
    await busca(5);
    const ordem = banco.chamadas.slice(antes).filter((c) => ["loginGuardado", "devolverCofre"].includes(c.fn))
      .map((c) => (c.fn === "loginGuardado" ? (c.args[2] ? "levanta" : "baixa") : "cofre"));
    assert.deepEqual(ordem, ["baixa", "cofre", "levanta"], "sem a baixa, dormir no meio deixaria no cofre um login já girado com a marca de pé");
    assert.equal(m.cred.token("principal"), "A3");
  });

  test("a mesma cópia velha com a conta já de outro: devolver é recusado, e as sessões não recebem o login girado", async () => {
    await preparar();
    await guardarTudo();
    m.relogio.t += 1200;
    await outroUsa(contaA().contaId!);
    await religar((estado) => void ((estado.guardado as { marca: string }).marca = "baixa"));
    assert.equal(await m.agente.loginGuardado!.devolver(600), "segue");
    assert.equal(sessaoRenova(), false);
  });

  test("a cópia velha não conhece o acesso de agora: o renovado chega às sessões do mesmo jeito", async () => {
    await preparar();
    await guardarTudo();
    await religar((estado) => void ((estado.guardado as { acessos: string[] }).acessos = []));
    await busca(6 * 3600 + 60);
    assert.equal(m.cred.token("principal"), "A3");
    assert.equal(renovacaoDe(principal()), null);
  });

  test("sem a nuvem (o computador saiu da instalação) e com a marca de pé, entrar em outra conta não solta a guardada", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    await outroUsa(a.contaId!);
    vivos.set("B", "r-B1");
    const b = contaEstacionada(m, "B", 10);
    m.agente.salvar();
    await religar(undefined, { semNuvem: true });
    m.cred.d.set("principal", blob("B1", true, 8 * 3600, m.relogio.agora()));
    await m.agente.ciclo();
    await m.agente.ciclo();
    assert.equal(e().ativa, b, "preparo: a conta em uso é a outra");
    assert.equal(g()?.conta, a.id, "não se sabe se ela foi para outro computador");
    assert.equal(m.agente.loginGuardado!.livre(a.id), false);
    assert.deepEqual(m.cli.renovacoes.filter((p) => p === a.pasta), []);
  });

  test("fora da instalação, com a marca de pé, o Entrar resolve: o login novo vai inteiro às sessões", async () => {
    await preparar();
    await guardarTudo();
    await religar(undefined, { semNuvem: true });
    await m.agente.ciclo();
    assert.ok(g(), "preparo: sem ninguém a quem perguntar, segue guardado");
    vivos.set("A", "r-A9");
    m.cred.d.set(contaA().pasta, blob("A9", true, 8 * 3600, m.relogio.agora()));
    const fim = m.agente as unknown as { loginTerminou(login: object, id: string): Promise<void> };
    await fim.loginTerminou({ id: "l1", estado: "ok", mensagem: "", email: "a@exemplo.com" }, contaA().id);
    assert.equal(g(), undefined);
    assert.equal(renovacaoDe(principal()), "r-A9");
  });

  test("desligado do jeito normal com a marca de pé: o cofre não anda, e a conta pode sair com ele desligado", async () => {
    await preparar();
    await guardarTudo();
    const cofre = () => banco.contas.get(contaA().contaId!)!.cofre!.versao;
    const antes = cofre();
    await m.agente.desligar(1000);
    assert.equal(cofre(), antes, "o login já estava lá: subir de novo derrubaria a marca");
    assert.equal(banco.guardados.get("pc-1")!.versao, antes);
  });

  test("desligado com a marca baixa, ou com um login que não subiu: a conta em uso sobe ao cofre, como sempre", async () => {
    for (const mexer of [() => void (g()!.marca = "baixa"), () => void m.agente.posse!.renovadas.add(contaA().id)]) {
      await preparar();
      await guardarTudo();
      const cofre = () => banco.contas.get(contaA().contaId!)!.cofre!.versao;
      const antes = cofre();
      mexer();
      await m.agente.desligar(1000);
      assert.equal(cofre(), antes + 1);
    }
  });

  test("religou com a marca de pé e a conta já de outro: nada é girado", async () => {
    await preparar();
    await guardarTudo();
    const a = contaA();
    await m.agente.desligar(1000);
    m.relogio.t += 1200;
    await outroUsa(a.contaId!);
    m.relogio.t += 8 * 3600;
    await religar();
    assert.equal(renovacaoDe(principal()), null, "sem a guarda, o agente a leria sem renovação");
    await m.agente.busca();
    await m.agente.esperar();
    await busca(30);
    assert.deepEqual(m.cli.renovacoes, []);
  });

  test("religou e a conta segue daqui: continua de onde parou", async () => {
    await preparar();
    await guardarTudo();
    await m.agente.desligar(1000);
    m.relogio.t += 60;
    await religar();
    await m.agente.busca();
    await m.agente.esperar();
    await busca(30);
    assert.equal(g()!.marca, "de_pe");
    assert.equal(renovacaoDe(principal()), null);
    assert.deepEqual(m.cli.renovacoes, []);
  });

  test("o estado se perdeu com o login guardado: a principal sem renovação é reconhecida e volta a ser cuidada", async () => {
    await preparar();
    await guardarTudo();
    m.relogio.t += 60;
    await religar((estado) => void delete estado.guardado);
    m.relogio.t += COMECAR_APOS_S;
    await m.agente.busca();
    await m.agente.esperar();
    await busca(ESPERA_SESSAO_S);
    assert.ok(g(), "guardado de novo");
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(m.cred.token("principal"), "A3", "e girado de novo, por não se saber quem viu o de antes");
  });

  test("o estado se perdeu e a chave está desligada: quando o acesso vence, o Reveza repõe o login inteiro", async () => {
    await preparar();
    await guardarTudo();
    banco.config.ceder_dormindo = false;
    m.relogio.t += 60;
    await religar((estado) => void delete estado.guardado);
    await m.agente.busca();
    await m.agente.esperar();
    assert.equal(renovacaoDe(principal()), null, "o acesso ainda vale, e nada o distingue de um login sem renovação");
    m.relogio.t += validade;
    for (let i = 0; i < 6 && !renovacaoDe(principal()); i++) {
      await m.agente.ciclo(); // é a leitura de uso que vê o login vencido e sem renovação
      await busca(60);
    }
    assert.equal(renovacaoDe(principal()), vivos.get("A"), "o login vivo estava na pasta, e volta às sessões");
    assert.equal(g(), undefined);
  });

  test("a chave foi desligada com o serviço parado: ao religar, as sessões recebem o login inteiro", async () => {
    await preparar();
    await guardarTudo();
    await m.agente.desligar(1000);
    desligarChave();
    m.relogio.t += 60;
    await religar();
    await m.agente.busca();
    await m.agente.esperar();
    assert.equal(renovacaoDe(principal()), "r-A2");
    assert.equal(g(), undefined);
  });
});

describe("login guardado: erros no meio (A9)", () => {
  test("o chaveiro recusou gravar a principal: tenta de novo na busca seguinte, sem perder o login", async () => {
    await preparar({ sessoes: "em uso" });
    m.cred.falharGravacao = true;
    await busca(ESPERA_SESSAO_S);
    m.cred.falharGravacao = false;
    await busca(5);
    await busca(60);
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(renovacaoDe(naPasta()), vivos.get("A"));
  });

  test("a sessão renovou entre tirar o token e o agente girar: vale o dela, e nada se queima", async () => {
    await preparar();
    // a renovação que a sessão já tinha começado com o r-A1 termina agora, e ela grava o login inteiro
    const novo = girar(blob("A1", true, 3600, m.relogio.agora()), "sessão")!;
    m.cred.d.set("principal", novo);
    await busca(ESPERA_SESSAO_S);
    await busca(ESPERA_SESSAO_S);
    await busca(5);
    assert.equal(queimas.length, 0);
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(renovacaoDe(naPasta()), vivos.get("A"));
  });

  test("a leitura de uso foi recusada dentro da validade: o agente renova, no máximo uma vez por hora", async () => {
    await preparar({ sessoes: "em uso" });
    await busca(ESPERA_SESSAO_S);
    m.api.statusUso.A = 401;
    m.relogio.t += PAUSA_S;
    await m.agente.trocador.lerUso(contaA().id, true);
    usar();
    await busca(5);
    assert.equal(m.cli.renovacoes.length, 2);
    await m.agente.trocador.lerUso(contaA().id, true);
    await busca(60);
    assert.equal(m.cli.renovacoes.length, 2);
  });
});

describe("reveza login devolver, a ponte e o doctor (A7)", () => {
  /** A linha de comando de verdade, falando com a ponte deste agente (ou com ninguém). */
  async function comando(args: string[], { comAgente = true } = {}) {
    const saidas: string[] = [];
    const erros: string[] = [];
    let srv = criarPonte(m.agente.alvoPonte(), 0);
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const porta = (srv.address() as AddressInfo).port;
    await new Promise<void>((r) => srv.close(() => r()));
    srv = criarPonte(m.agente.alvoPonte(), porta); // a ponte confere o Host com a porta configurada
    if (comAgente) await new Promise<void>((r) => srv.listen(porta, "127.0.0.1", () => r()));
    const exec = new ExecutorFalso();
    const amb: Ambiente = {
      c: m.c, sistema: "macos", exec, relogio: m.relogio,
      saida: (t) => void saidas.push(t), erro: (t) => void erros.push(t), perguntar: async () => "",
      env: { REVEZA_PORTA: String(porta) }, script: "/app/cli.js",
      fabricas: { cred: () => m.cred as CredenciaisFalsas, guarda: async () => m.guarda, api: () => m.api, cli: () => m.cli, nuvem: async () => null },
    };
    try {
      return { codigo: await executarCli(args, amb), saida: saidas.join("\n"), erro: erros.join("\n"), exec };
    } finally {
      if (comAgente) await new Promise<void>((r) => srv.close(() => r()));
    }
  }

  test("devolve com o agente rodando; de novo, diz que não há nada a devolver", async () => {
    await preparar();
    await guardarTudo();
    const r = await comando(["login", "devolver"]);
    assert.deepEqual([r.codigo, r.erro], [0, ""]);
    assert.match(r.saida, /voltou inteiro às sessões/);
    assert.equal(renovacaoDe(principal()), "r-A2");
    const de = await comando(["login", "devolver"]);
    assert.equal(de.codigo, 0);
    assert.match(de.saida, /nada a devolver/);
  });

  test("com a nuvem fora e a marca de pé: sai com 1, diz o motivo e deixa o login onde está", async () => {
    await preparar();
    await guardarTudo();
    banco.foraDoAr = true;
    const r = await comando(["login", "devolver"]);
    assert.equal(r.codigo, 1);
    assert.match(r.erro, /a nuvem não confirmou/);
    assert.equal(renovacaoDe(principal()), null);
  });

  test("sem o agente rodando: só é erro quando há um login guardado", async () => {
    await preparar({ ligada: false });
    assert.equal((await comando(["login", "devolver"], { comAgente: false })).codigo, 0);
    m.limpar();
    await preparar();
    await guardarTudo();
    const r = await comando(["login", "devolver"], { comAgente: false });
    assert.equal(r.codigo, 1);
    assert.match(r.erro, /o agente não está rodando/);
  });

  test("com o assistente sem login: sai com 0, mas não diz que o login voltou", async () => {
    await preparar();
    await guardarTudo();
    m.cred.d.delete("principal");
    const r = await comando(["login", "devolver"]);
    assert.equal(r.codigo, 0);
    assert.match(r.saida, /ficou como estava.*\/login/);
    assert.doesNotMatch(r.saida, /voltou inteiro/);
  });

  test("tirar o serviço devolve o login antes; se a nuvem não confirma, avisa e tira do mesmo jeito", async () => {
    await preparar();
    await guardarTudo();
    m.agente.salvar();
    const r = await comando(["servico", "remover"]);
    assert.equal(r.codigo, 0, r.erro);
    assert.match(r.saida, /voltou inteiro às sessões/);
    assert.equal(renovacaoDe(principal()), "r-A2");
    m.limpar();
    await preparar();
    await guardarTudo();
    m.agente.salvar();
    banco.foraDoAr = true;
    const de = await comando(["servico", "remover"]);
    assert.equal(de.codigo, 0);
    assert.match(de.erro, /não confirmou[\s\S]*\/login/);
    assert.equal(renovacaoDe(principal()), null);
    // sem nada guardado, nem uma palavra sobre login
    m.limpar();
    await preparar({ ligada: false });
    m.agente.salvar();
    const sem = await comando(["servico", "remover"]);
    assert.doesNotMatch(sem.saida + sem.erro, /login/);
  });

  test("sem o verbo certo, mostra o uso e sai com 2 (o código que o instalador lê como 'não tem o comando')", async () => {
    await preparar({ ligada: false });
    assert.equal((await comando(["login"])).codigo, 2);
    assert.equal((await comando(["login", "girar"])).codigo, 2);
  });

  test("a ponte limita o prazo pedido e diz se havia login guardado", async () => {
    await preparar();
    await guardarTudo();
    const alvo = m.agente.alvoPonte();
    assert.deepEqual(await alvo.devolverLogin!({ segundos: 5 }), { status: 200, corpo: { ok: true, como: "inteiro" } });
    await busca(50);
    assert.equal(g(), undefined, "o mínimo é 1 minuto");
    await busca(20);
    assert.ok(g());
    await alvo.devolverLogin!({ segundos: 999_999 });
    await busca(3601);
    assert.ok(g(), "o máximo é 1 hora");
  });

  test("doctor: o login guardado não parece quebrado, nem vencido (quem renova é o agente)", async () => {
    await preparar();
    await guardarTudo();
    const conferir = async () => {
      const cred = new CredenciaisGuardadas(m.cred, () => m.agente.estado);
      const r = await doctor({
        c: m.c, cred, guarda: m.guarda, cli: m.cli, api: m.api,
        statusServico: async () => ({ instalado: true, rodando: true, detalhe: "rodando" }),
        ponte: async () => ({ nuvem: { online: true }, cofre: true }),
        nuvemConfigurada: async () => ({ url: "https://exemplo.supabase.co" }),
        horaNuvem: async () => m.relogio.agora(), agora: () => m.relogio.agora(), espacoLivre: () => 50 * 1024 ** 3, sistema: "macos",
      });
      return r.find((x) => x.id === "credenciais")!;
    };
    m.agente.salvar();
    assert.equal((await conferir()).situacao, "ok");
    m.relogio.t += validade + 60;
    const vencido = await conferir();
    assert.equal(vencido.situacao, "aviso", "e não falha: o token de renovação existe, com o agente");
    assert.match(vencido.detalhe, /o agente guarda este login/);
  });
});

/** Uma tarefa qualquer do Node passa: o que estava na fila anda. */
const tique = async (n = 1) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

/** Espera `condicao` por até 400 tarefas; o teste falha pelo nome quando ela não chega. */
async function ate(condicao: () => boolean, oque: string): Promise<void> {
  for (let i = 0; i < 400 && !condicao(); i++) await tique();
  assert.ok(condicao(), oque);
}

/**
 * O assistente de verdade: a renovação mata o acesso das sessões, o login novo aparece na pasta, e o programa só sai depois
 * (a chamada curta espera a resposta do modelo). `qual` é a tentativa que renova; a outra desiste sem pedir nada, e grava de
 * novo o mesmo login, como o `auth status` de um chaveiro lento.
 */
function assistenteDemora(qual: 0 | 1, meio: () => Promise<void> | void = () => undefined) {
  let sair!: () => void;
  const saida = new Promise<void>((r) => (sair = r));
  const visto = { renovou: false, saiu: false, renovouEm: 0 };
  m.cli.renovar = async (pasta: string, tentativa: 0 | 1) => {
    m.cli.renovacoes.push(pasta);
    if (tentativa !== qual) {
      m.cred.d.set(pasta, structuredClone(m.cred.agora(pasta)!));
      await tique(3);
      return { codigo: 0, saida: '{"loggedIn": true}', erro: "" };
    }
    await tique(3);
    const novo = girar(m.cred.agora(pasta)!, "agente")!;
    await meio();
    m.cred.d.set(pasta, novo);
    visto.renovou = true;
    visto.renovouEm = m.relogio.agoraMs();
    await saida;
    visto.saiu = true;
    return { codigo: 0, saida: "ok", erro: "" };
  };
  return { sair, visto };
}

/** O login da conta em uso vence daqui a `s` segundos, na principal e na pasta. */
function vencerEm(s: number) {
  for (const x of ["principal", contaA().pasta]) {
    const b = structuredClone(m.cred.agora(x)!);
    b.claudeAiOauth!.expiresAt = (m.relogio.agora() + s) * 1000;
    m.cred.d.set(x, b);
  }
}

/** Roda `fn` depois da última conferência da guarda e antes de ela pedir a trava para renovar. Devolve como desfazer. */
function naHoraDeGirar(fn: () => void): () => void {
  const guarda = m.agente.loginGuardado as unknown as { podeGirar: (...a: unknown[]) => Promise<boolean> };
  const antes = guarda.podeGirar;
  guarda.podeGirar = async (...a) => {
    const pode = await antes.apply(guarda, a);
    if (pode) fn();
    return pode;
  };
  return () => void (guarda.podeGirar = antes);
}

describe("login guardado: o acesso novo chega às sessões assim que nasce (0.34.1)", () => {
  for (const [qual, nome] of [[0, "a primeira tentativa renova e demora a sair"], [1, "a primeira desiste, e a chamada curta renova e espera a resposta"]] as const) {
    test(`${nome}: a principal recebe o acesso novo antes de o programa sair`, async () => {
      await preparar();
      const a = assistenteDemora(qual);
      m.relogio.t += ESPERA_SESSAO_S;
      lerConversas();
      const volta = m.agente.busca();
      await ate(() => a.visto.renovou, "preparo: o assistente renovou");
      await ate(() => m.cred.token("principal") === "A2", "o acesso novo chega à principal");
      const demora = m.relogio.agoraMs() - a.visto.renovouEm;
      assert.ok(demora < 300, `bem antes da segunda tentativa da sessão, que vem em 0,6 s (levou ${demora} ms no relógio do teste)`);
      assert.equal(a.visto.saiu, false, "preparo: o programa ainda roda");
      assert.equal(m.cred.token("principal"), "A2", "o acesso que as sessões usam é o que vale");
      assert.equal(renovacaoDe(principal()), null, "e sem o token de renovação");
      let acabou = false;
      void volta.then(() => (acabou = true));
      await ate(() => acabou, "com o login novo na mão, ninguém espera o programa sair");
      assert.equal(a.visto.saiu, false);
      assert.equal(g()!.privada, true);
      assert.equal(g()!.subida, hashRenovacaoDe(m.cred.agora(contaA().pasta), "claude"), "o cofre já leva o novo");
      assert.equal(m.agente.trocador.geral.ocupada, false, "e a troca de conta anda");
      assert.equal(m.cli.renovacoes.length, qual + 1);
      // o programa ainda tem o token na mão: se o computador dormir agora, ele pode girá-lo ao acordar
      await busca(OCIOSO_S);
      assert.equal(a.visto.saiu, false);
      assert.deepEqual(marcas(), [false], "com ele vivo, a conta não se oferece a outro computador");
      assert.equal(m.agente.trocador.travaConta(contaA().id).ocupada, true, "nem é solta, se sair de uso");
      a.sair();
      await tique(5);
      await busca(16);
      assert.deepEqual(marcas(), [false, true], "saiu: a marca sobe na volta seguinte");
      assert.equal(m.cred.token("principal"), "A2");
      assert.equal(m.cli.renovacoes.length, qual + 1);
      assert.equal(m.agente.trocador.geral.ocupada, false);
      assert.equal(m.agente.trocador.travaConta(contaA().id).ocupada, false);
      assert.equal(m.agente.loginGuardado!.girando, null, "a licença para girar acaba com a renovação");
    });
  }

  test("o servidor de login leva 10 s: a pasta é olhada a cada 50 ms o tempo todo, com a trava na mão, e o acesso chega assim que nasce", async () => {
    await preparar();
    const pasta = contaA().pasta;
    const olhadas: number[] = [];
    let presa = true;
    const a = assistenteDemora(1, async () => {
      const ler = m.cred.ler.bind(m.cred);
      m.cred.ler = async (x) => {
        if (x === pasta) olhadas.push(m.relogio.agoraMs());
        return ler(x);
      };
      const ate10s = m.relogio.agoraMs() + 10_000;
      for (let i = 0; i < 4000 && m.relogio.agoraMs() < ate10s; i++) {
        presa &&= m.agente.trocador.geral.ocupada;
        await tique();
      }
      m.cred.ler = ler;
    });
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const volta = m.agente.busca();
    for (let i = 0; i < 20 && !a.visto.renovou; i++) await tique(400);
    assert.ok(a.visto.renovou, "preparo: o assistente renovou");
    await ate(() => m.cred.token("principal") === "A2", "o acesso novo chega à principal");
    assert.ok(m.relogio.agoraMs() - a.visto.renovouEm < 300);
    assert.ok(olhadas.length > 100, `preparo: ${olhadas.length} olhadas em 10 s`);
    const maior = Math.max(...olhadas.slice(1).map((x, i) => x - olhadas[i]!));
    assert.ok(maior <= 100, `a sessão tenta de novo em 0,6 s, e o acesso não pode nascer num buraco de ${maior} ms entre duas olhadas`);
    assert.equal(presa, true, "ninguém pega a trava enquanto o login pode nascer a qualquer momento");
    assert.equal(a.visto.saiu, false);
    a.sair();
    await volta;
  });

  test("a renovação de perto do vencimento também: o acesso novo chega antes de o programa sair", async () => {
    await preparar();
    await guardarTudo();
    const a = assistenteDemora(1);
    m.relogio.t += 6 * 3600 + 60;
    lerConversas();
    const volta = m.agente.busca();
    await ate(() => a.visto.renovou, "preparo: o assistente renovou");
    await tique(6);
    assert.equal(m.cred.token("principal"), "A3");
    assert.equal(a.visto.saiu, false);
    a.sair();
    await volta;
  });

  test("quem quer mexer na conta em uso no meio da renovação espera: a publicação não entra na fila atrás dele", async () => {
    await preparar();
    let soltar!: () => void;
    const preso = new Promise<void>((r) => (soltar = r));
    let viu: string | undefined;
    let outra: Promise<void> | null = null;
    const a = assistenteDemora(1, async () => {
      // uma troca, ou a conferência que pergunta à API: chega no pior instante e segura a trava
      outra = m.agente.trocador.geral.com(async () => {
        viu = m.cred.token("principal");
        await preso;
      });
      await tique(5);
      assert.equal(viu, undefined, "com o acesso velho morto, ninguém passa na frente");
    });
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const volta = m.agente.busca();
    await ate(() => a.visto.renovou, "preparo: o assistente renovou");
    await ate(() => m.cred.token("principal") === "A2", "o acesso novo chegou com a outra tarefa ainda na fila");
    await ate(() => viu !== undefined, "e ela anda logo depois, sem esperar o programa sair");
    assert.equal(viu, "A2");
    soltar();
    a.sair();
    await outra;
    await volta;
  });

  test("alguém entra de novo com o programa ainda vivo: a volta não para, as trocas andam, e o login dela é guardado depois", async () => {
    await preparar();
    const a = assistenteDemora(1);
    await busca(ESPERA_SESSAO_S);
    assert.equal(m.cred.token("principal"), "A2", "preparo: renovou, e o programa ainda roda");
    const novo = structuredClone(m.cred.agora(contaA().pasta)!);
    Object.assign(novo.claudeAiOauth!, { accessToken: "A7", refreshToken: "R-da-pessoa", expiresAt: m.relogio.agoraMs() + 9 * 3600e3 });
    m.cred.d.set("principal", novo);
    vivos.set("A", "R-da-pessoa");
    let acabou = false;
    const volta = busca(16).then(() => (acabou = true));
    await ate(() => acabou, "a volta acaba sem esperar o programa");
    await volta;
    assert.equal(m.agente.trocador.geral.ocupada, false);
    assert.equal(renovacaoDe(principal()), "R-da-pessoa", "as sessões seguem com o login inteiro até lá");
    a.sair();
    await tique(5);
    await busca(16);
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(renovacaoDe(m.cred.agora(contaA().pasta)), "R-da-pessoa");
  });

  test("Windows e Linux: com o login em arquivo de verdade, uma olhada no meio da gravação não vale, e a seguinte leva o acesso", async () => {
    await preparar();
    // o que os testes leem e gravam passa a ser o arquivo, e o agente o lê e grava pelo caminho de verdade
    const arq = new CredenciaisArquivo(m.c.principalDir);
    const antes = m.cred.d;
    class NoDisco extends Map<string, Blob> {
      override get(x: string) {
        const f = arq.nome(x);
        return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as Blob) : undefined;
      }
      override set(x: string, b: Blob) {
        const f = arq.nome(x);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(`${f}.novo`, JSON.stringify(b));
        fs.renameSync(`${f}.novo`, f);
        return this;
      }
    }
    m.cred.d = new NoDisco();
    for (const [x, b] of antes) m.cred.d.set(x, b);
    for (const f of ["ler", "lerEstrito", "gravar", "apagar"] as const) (m.cred as Credenciais)[f] = arq[f].bind(arq) as never;
    const pasta = contaA().pasta;
    const a = assistenteDemora(1, async () => {
      const inteiro = fs.readFileSync(arq.nome(pasta), "utf8");
      fs.writeFileSync(arq.nome(pasta), inteiro.slice(0, inteiro.length / 2));
      await tique(6);
      assert.equal(m.cred.token("principal"), "A1", "meio arquivo não é um login");
    });
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const volta = m.agente.busca();
    await ate(() => a.visto.renovou, "preparo: o assistente renovou");
    await ate(() => m.cred.token("principal") === "A2", "o acesso novo chega à principal");
    assert.equal(renovacaoDe(principal()), null);
    assert.equal(a.visto.saiu, false);
    a.sair();
    await volta;
    assert.equal(g()!.privada, true);
  });

  test("o programa que cai depois de o login nascer: a trava da conta sai do mesmo jeito, e a marca sobe", async () => {
    await preparar();
    let cair!: (e: Error) => void;
    m.cli.renovar = (pasta: string) => {
      m.cli.renovacoes.push(pasta);
      m.cred.d.set(pasta, girar(m.cred.agora(pasta)!, "agente")!);
      return new Promise((_, r) => (cair = r));
    };
    await busca(ESPERA_SESSAO_S);
    assert.equal(m.cred.token("principal"), "A2");
    assert.equal(m.agente.trocador.travaConta(contaA().id).ocupada, true, "preparo: o programa ainda roda");
    cair(new Error("o programa caiu"));
    await tique(5);
    assert.equal(m.agente.trocador.travaConta(contaA().id).ocupada, false);
    await busca(16);
    assert.equal(g()!.marca, "de_pe");
    assert.equal(m.cli.renovacoes.length, 1);
  });

  test("o servidor de login não responde: as trocas e as leituras esperam 20 s, e não o prazo do programa; o login que nasce depois ainda chega", async () => {
    await preparar();
    let sair!: () => void;
    const saida = new Promise<void>((r) => (sair = r));
    m.cli.renovar = async (pasta: string) => {
      m.cli.renovacoes.push(pasta);
      await saida; // pendurado, sem gravar nada
      return { codigo: 1, saida: "", erro: "fetch failed" };
    };
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const volta = m.agente.busca();
    await ate(() => m.cli.renovacoes.length === 1, "preparo: o assistente começou");
    const comecou = m.relogio.agora();
    let entrou = 0;
    let soltar!: () => void;
    const outra = m.agente.trocador.geral.com(() => {
      entrou = m.relogio.agora();
      return new Promise<void>((r) => (soltar = r));
    });
    for (let i = 0; i < 1500 && !entrou; i++) await tique();
    assert.ok(entrou, "a trava geral sai");
    assert.ok(entrou - comecou >= SOLTAR_GERAL_S - 1 && entrou - comecou <= SOLTAR_GERAL_S + 2, `em 20 s, e não em 4 minutos (${entrou - comecou} s)`);
    assert.equal(m.agente.trocador.travaConta(contaA().id).ocupada, true, "a da conta segue com o programa");
    // o servidor voltou: o login nasce com a trava geral na mão de outro, e ninguém trava ninguém
    m.cred.d.set(contaA().pasta, girar(m.cred.agora(contaA().pasta)!, "agente")!);
    await tique(20);
    assert.equal(m.cred.token("principal"), "A1", "a principal é de quem está com a trava");
    soltar();
    await outra;
    await volta;
    assert.equal(m.cred.token("principal"), "A2");
    assert.equal(g()!.privada, true);
    assert.equal(m.cli.renovacoes.length, 1);
    sair();
    await tique(5);
  });

  test("o agente religou logo depois de renovar: o programa de antes pode estar vivo, e a marca espera ele não poder mais", async () => {
    await preparar();
    const a = assistenteDemora(1);
    await busca(ESPERA_SESSAO_S);
    assert.equal(g()!.privada, true, "preparo: renovou, e o programa ainda roda");
    m.agente.salvar();
    await religar();
    const antes = marcas().length;
    await busca(60);
    await busca(60);
    assert.ok(!marcas().slice(antes).includes(true), "2 min depois, a conta ainda não se oferece");
    a.sair();
    await busca(61);
    await busca(16);
    assert.equal(marcas().at(-1), true, "3 min depois, sim");
    assert.equal(g()!.marca, "de_pe");
  });

  test("a trava da conta ocupada na hora de girar: fica para depois, sem prender as trocas", async () => {
    await preparar();
    let soltar!: () => void;
    let outra: Promise<void> | null = null;
    const desfazer = naHoraDeGirar(() => {
      outra ??= m.agente.trocador.travaConta(contaA().id).com(() => new Promise<void>((r) => (soltar = r)));
    });
    let acabou = false;
    const volta = busca(ESPERA_SESSAO_S).then(() => (acabou = true));
    await ate(() => acabou, "a volta acaba com a trava da conta ainda ocupada");
    await volta;
    assert.deepEqual(m.cli.renovacoes, []);
    assert.equal(m.agente.trocador.geral.ocupada, false);
    desfazer();
    soltar();
    await outra;
    await busca(61);
    assert.equal(m.cli.renovacoes.length, 1);
    assert.equal(m.cred.token("principal"), "A2");
  });

  test("dormiu na primeira tentativa: a segunda não gira sem conferir de novo a posse", async () => {
    await preparar();
    m.cli.renovar = async (pasta: string) => {
      m.cli.renovacoes.push(pasta);
      m.relogio.t += 3600;
      return { codigo: 1, saida: "", erro: "fetch failed" };
    };
    await busca(ESPERA_SESSAO_S);
    assert.equal(m.cli.renovacoes.length, 1, "a conta pode ter passado a outro computador nesse tempo");
    assert.equal(g()!.privada, false);
    assert.equal(m.cred.token("principal"), "A1");
  });

  test("a primeira tentativa que leva o prazo inteiro não conta como sono: a segunda roda", async () => {
    await preparar();
    m.cli.renovar = async (pasta: string, tentativa: 0 | 1) => {
      m.cli.renovacoes.push(pasta);
      if (tentativa === 0) m.relogio.t += 125;
      else m.cred.d.set(pasta, girar(m.cred.agora(pasta)!, "agente")!);
      return { codigo: 0, saida: "ok", erro: "" };
    };
    await busca(ESPERA_SESSAO_S);
    assert.equal(m.cli.renovacoes.length, 2);
    assert.equal(m.cred.token("principal"), "A2");
  });

  test("a gravação na principal falha sempre, com o programa já fora: desiste, solta as travas, e a busca seguinte a leva", async () => {
    await preparar();
    const gravar = m.cred.gravar.bind(m.cred);
    let quebrada = true;
    m.cred.gravar = async (x, b) => {
      if (x === "principal" && quebrada) throw new Error("o chaveiro não gravou");
      return gravar(x, b);
    };
    let acabou = false;
    const volta = busca(ESPERA_SESSAO_S).catch(() => undefined).then(() => (acabou = true));
    await ate(() => acabou, "a volta acaba");
    await volta;
    assert.equal(m.agente.trocador.geral.ocupada, false);
    assert.equal(g()!.privada, true, "o login novo está na pasta");
    quebrada = false;
    await busca(16);
    assert.equal(m.cred.token("principal"), "A2");
    assert.equal(m.cli.renovacoes.length, 1);
  });

  test("a pasta não se lê numa olhada: a seguinte leva o acesso, com o programa ainda rodando", async () => {
    await preparar();
    const a = assistenteDemora(1);
    const ler = (m.cred as Credenciais).lerEstrito?.bind(m.cred) ?? m.cred.ler.bind(m.cred);
    let falhas = 0;
    (m.cred as Credenciais).lerEstrito = async (x) => {
      if (x === contaA().pasta && a.visto.renovou && falhas < 2) {
        falhas++;
        throw new Error("o chaveiro não respondeu");
      }
      return ler(x);
    };
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const volta = m.agente.busca();
    await ate(() => m.cred.token("principal") === "A2", "o acesso novo chega à principal");
    assert.equal(falhas, 2, "preparo: duas olhadas sem resposta");
    assert.equal(a.visto.saiu, false);
    a.sair();
    await volta;
  });

  test("o programa que grava o login novo e sai na mesma hora: a olhada de depois ainda o leva, com a trava na mão", async () => {
    await preparar();
    let viu: string | undefined;
    let outra: Promise<void> | null = null;
    m.cli.renovar = async (pasta: string) => {
      m.cli.renovacoes.push(pasta);
      await tique(3);
      outra = m.agente.trocador.geral.com(() => void (viu = m.cred.token("principal")));
      m.cred.d.set(pasta, girar(m.cred.agora(pasta)!, "agente")!);
      return { codigo: 0, saida: '{"loggedIn": true}', erro: "" };
    };
    await busca(ESPERA_SESSAO_S);
    await outra;
    assert.equal(viu, "A2", "quem estava na fila da trava já encontra o acesso que vale");
    assert.equal(m.cli.renovacoes.length, 1);
  });

  test("com a trava ocupada, a renovação nem começa: matar o acesso agora deixaria as sessões sem ele até a trava sair", async () => {
    await preparar();
    let soltar!: () => void;
    const outra = m.agente.trocador.geral.com(() => new Promise<void>((r) => (soltar = r)));
    await tique();
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    // a guarda já passou das conferências dela, e só falta girar
    const g0 = m.agente.loginGuardado as unknown as { publicar: () => Promise<void> };
    const publicar = g0.publicar;
    g0.publicar = async () => undefined;
    const volta = m.agente.loginGuardado!.passo(true);
    await tique(20);
    g0.publicar = publicar;
    assert.deepEqual(m.cli.renovacoes, []);
    assert.equal(vivos.get("A"), "r-A1");
    soltar();
    await outra;
    await volta;
    assert.equal(m.cred.token("principal"), "A2");
  });

  test("a conta em uso mudou enquanto a renovação esperava a trava: não gira nada, e o token não fica como já girado", async () => {
    await preparar();
    const trocador = m.agente.trocador;
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    // a troca entra depois da última conferência da guarda, na frente da renovação
    let outra: Promise<void> | undefined;
    naHoraDeGirar(() => {
      outra = trocador.geral.com(async () => {
        await tique(3);
        e().ativa = "outra";
      });
    });
    const h = hashRenovacaoDe(naPasta(), "claude")!;
    const guardado = g()!;
    await m.agente.loginGuardado!.passo(true);
    await outra;
    assert.deepEqual(m.cli.renovacoes, []);
    assert.equal(vivos.get("A"), "r-A1");
    assert.ok(!guardado.girados.includes(h), "o token segue valendo");
    e().ativa = guardado.conta;
  });

  test("esperou mais de 30 s pela trava: a posse conferida ficou velha, e ele pergunta de novo antes de girar", async () => {
    await preparar();
    const trocador = m.agente.trocador;
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const voltar = naHoraDeGirar(() => {
      void trocador.geral.com(async () => {
        await tique(3);
        m.relogio.t += ESPERA_VEZ_S + 1;
      });
    });
    await m.agente.loginGuardado!.passo(true);
    assert.deepEqual(m.cli.renovacoes, []);
    voltar();
    const posses = fns("pegarPosse").length;
    await busca(61);
    assert.equal(m.cred.token("principal"), "A2", "um minuto depois, com a posse pedida de novo");
    assert.ok(fns("pegarPosse").length > posses);
  });

  test("a gravação na principal falha uma vez: tenta de novo na hora, e não na busca seguinte", async () => {
    await preparar();
    const gravar = m.cred.gravar.bind(m.cred);
    let tentativas = 0;
    m.cred.gravar = async (x, b) => {
      if (x === "principal" && tentativas++ === 0) throw new Error("o chaveiro não respondeu");
      return gravar(x, b);
    };
    const a = assistenteDemora(1);
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const volta = m.agente.busca();
    await ate(() => a.visto.renovou, "preparo: o assistente renovou");
    await tique(10);
    assert.ok(tentativas >= 2, "tentou de novo");
    assert.equal(m.cred.token("principal"), "A2");
    assert.equal(a.visto.saiu, false);
    a.sair();
    await volta;
  });

  test("a gravação falha com o programa já fora: ainda tenta de novo na hora", async () => {
    await preparar();
    const gravar = m.cred.gravar.bind(m.cred);
    let tentativas = 0;
    m.cred.gravar = async (x, b) => {
      if (x === "principal" && ++tentativas <= 3) throw new Error("o chaveiro não respondeu");
      return gravar(x, b);
    };
    await busca(ESPERA_SESSAO_S);
    assert.equal(m.cred.token("principal"), "A2", `gravou depois de ${tentativas} tentativas`);
  });

  test("a principal não se lê numa olhada: nada é gravado às cegas, e a olhada seguinte publica", async () => {
    await preparar();
    let mudo = false;
    let recusas = 0;
    (m.cred as Credenciais).lerEstrito = async (x) => {
      if (mudo && x === "principal" && recusas++ < 2) throw new Error("o chaveiro não respondeu");
      return m.cred.ler(x);
    };
    const a = assistenteDemora(1, () => void (mudo = true));
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const antes = m.cred.gravacoes.filter((x) => x === "principal").length;
    const volta = m.agente.busca();
    await ate(() => a.visto.renovou, "preparo: o assistente renovou");
    await tique(12);
    assert.ok(recusas >= 2, "preparo: o chaveiro falhou nas olhadas");
    assert.equal(m.cred.token("principal"), "A2");
    assert.equal(m.cred.gravacoes.filter((x) => x === "principal").length, antes + 1, "uma gravação só");
    a.sair();
    await volta;
  });

  test("alguém entrou em outra conta durante a renovação: o login da pessoa fica", async () => {
    await preparar();
    const a = assistenteDemora(1, () => void m.cred.d.set("principal", blob("B9", true, 3600, m.relogio.agora())));
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    const volta = m.agente.busca();
    await ate(() => a.visto.renovou, "preparo: o assistente renovou");
    await tique(12);
    assert.equal(m.cred.token("principal"), "B9");
    assert.equal(renovacaoDe(principal()), "r-B9");
    a.sair();
    await volta;
    assert.equal(m.cred.token("principal"), "B9");
  });

  test("o acesso que ficou por levar (o serviço caiu entre a pasta e a principal) espera a trava: ninguém grava na principal junto", async () => {
    await preparar();
    await guardarTudo();
    m.cred.d.set(contaA().pasta, girar(m.cred.agora(contaA().pasta)!, "agente")!);
    let soltar!: () => void;
    const outra = m.agente.trocador.geral.com(() => new Promise<void>((r) => (soltar = r)));
    lerConversas();
    m.relogio.t += 16;
    const volta = m.agente.loginGuardado!.passo(true);
    await tique(60);
    assert.equal(m.cred.token("principal"), "A2", "com uma troca no meio, a principal é dela");
    soltar();
    await outra;
    await volta;
    assert.equal(m.cred.token("principal"), "A3");
  });

  test("o assistente esvazia o login na recusa, regrava o mesmo ou grava pela metade: não é login novo, e nada vai para a principal", async () => {
    await preparar();
    vencerEm(8 * 3600);
    const antes = structuredClone(principal());
    const daqui = m.relogio.agoraMs() + 9 * 3600e3;
    for (const [nome, muda] of [
      ["esvaziado", { accessToken: "", refreshToken: "", expiresAt: daqui }],
      ["só o acesso, sem como renovar", { accessToken: "A9", refreshToken: "", expiresAt: daqui }],
      ["sem o acesso", { accessToken: "", refreshToken: "R9", expiresAt: daqui }],
      ["novo, mas já vencido", { accessToken: "A9", refreshToken: "R9" }],
      ["o mesmo, com a validade para a frente", { expiresAt: daqui }],
      ["o mesmo", {}],
    ] as const) {
      m.cli.renovar = async (pasta: string) => {
        m.cli.renovacoes.push(pasta);
        const lido = m.cred.agora(pasta)!;
        const b = structuredClone(lido);
        Object.assign(b.claudeAiOauth!, muda);
        m.cred.d.set(pasta, b);
        await tique(5);
        m.cred.d.set(pasta, lido); // o de verdade volta, para o resto do teste
        return { codigo: 1, saida: "", erro: "fetch failed" };
      };
      m.relogio.t += RENOVAR_DE_NOVO_S + 1;
      lerConversas();
      await m.agente.busca();
      assert.deepEqual(principal(), antes, nome);
      assert.equal(g()?.privada, false, nome);
      assert.equal(m.agente.loginGuardado!.girando, null, "a licença para girar acaba com a tentativa");
    }
    assert.equal(m.cli.renovacoes.length, 12, "preparo: as duas tentativas, nas seis vezes");
  });

  test("o login novo chegou e o chaveiro emudeceu logo depois: conta como renovado, sem gastar a segunda tentativa", async () => {
    await preparar();
    let mudo = false;
    (m.cred as Credenciais).lerEstrito = async (x) => {
      if (mudo && x !== "principal") throw new Error("o chaveiro não respondeu");
      return m.cred.ler(x);
    };
    const ler = m.cred.ler.bind(m.cred);
    m.cred.ler = async (x) => (mudo && x !== "principal" ? null : ler(x));
    const gravar = m.cred.gravar.bind(m.cred);
    m.cred.gravar = async (x, b) => {
      await gravar(x, b);
      if (x === "principal") mudo = true;
    };
    m.relogio.t += ESPERA_SESSAO_S;
    lerConversas();
    await m.agente.loginGuardado!.passo(true);
    mudo = false;
    assert.equal(m.cli.renovacoes.length, 1);
    assert.equal(g()!.privada, true);
    assert.equal(m.cred.token("principal"), "A2");
  });
});

describe("login guardado: a renovação de logo depois da troca espera o computador ficar sem uso (0.34.1)", () => {
  /** O computador acordado, com as conversas respondendo a cada minuto. */
  async function trabalhar(segundos: number) {
    for (let i = 0; i < segundos; i += 60) {
      usar();
      await busca(60);
    }
  }
  test("com as conversas em uso, não gira: elas seguem com o acesso que têm, sem o token de renovação", async () => {
    await preparar({ sessoes: "em uso" });
    vencerEm(8 * 3600);
    await trabalhar(45 * 60);
    assert.deepEqual(m.cli.renovacoes, []);
    assert.equal(m.cred.token("principal"), "A1");
    assert.equal(renovacaoDe(principal()), null);
    assert.deepEqual(marcas(), [false], "e a marca não sobe com um login que as sessões viram");
  });

  test("sem uso há 2 minutos: gira, sobe ao cofre e levanta a marca na mesma volta", async () => {
    await preparar({ sessoes: "em uso" });
    vencerEm(8 * 3600);
    await trabalhar(10 * 60);
    usar();
    await busca(OCIOSO_S - 1);
    assert.deepEqual(m.cli.renovacoes, []);
    await busca(15); // sem nada a fazer, a volta seguinte é em 15 s
    assert.equal(m.cli.renovacoes.length, 1);
    assert.equal(m.cred.token("principal"), "A2");
    assert.equal(g()!.marca, "de_pe");
    assert.equal(renovacaoDe(await abrirCofre(contaA().contaId!)), "r-A2");
  });

  test("em uso o dia todo: gira uma vez só, na folga de 2 h do vencimento", async () => {
    await preparar({ sessoes: "em uso" });
    vencerEm(8 * 3600);
    await trabalhar(6 * 3600 - 120);
    assert.deepEqual(m.cli.renovacoes, []);
    await trabalhar(240);
    assert.equal(m.cli.renovacoes.length, 1);
    assert.equal(m.cred.token("principal"), "A2");
    await trabalhar(5 * 3600);
    assert.equal(m.cli.renovacoes.length, 1);
  });

  test("a conta acabou de trocar: as conversas que esperavam por ela estão voltando, e conta como em uso", async () => {
    await preparar();
    vencerEm(8 * 3600);
    e().trocadaEm = m.relogio.agora();
    await busca(OCIOSO_S - 1);
    assert.deepEqual(m.cli.renovacoes, [], "ninguém respondeu ainda, e mesmo assim não gira");
    await busca(15);
    assert.equal(m.cli.renovacoes.length, 1);
    assert.equal(g()!.marca, "de_pe");
  });

  test("o login foi recusado logo depois da troca: gira na hora, em uso ou não", async () => {
    await preparar({ sessoes: "em uso" });
    vencerEm(8 * 3600);
    m.agente.trocador.acessoRecusado = () => true;
    usar();
    await busca(ESPERA_SESSAO_S);
    assert.equal(m.cli.renovacoes.length, 1);
    assert.equal(m.cred.token("principal"), "A2");
  });

  test("em uso e sem girar, as voltas seguidas não releem o chaveiro nem falam com a nuvem de novo", async () => {
    await preparar({ sessoes: "em uso" });
    vencerEm(8 * 3600);
    usar();
    await busca(ESPERA_SESSAO_S);
    let leituras = 0;
    const ler = m.cred.ler.bind(m.cred);
    m.cred.ler = async (x) => (leituras++, ler(x));
    const subidas = fns("devolverCofre").length;
    const n = marcas().length;
    for (let i = 0; i < 20; i++) await m.agente.loginGuardado!.passo(true);
    assert.ok(leituras <= 6, `leu ${leituras} vezes: as de uma volta só`);
    assert.equal(fns("devolverCofre").length, subidas);
    assert.equal(marcas().length, n);
  });
});
