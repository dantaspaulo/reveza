// Entrar de novo, num computador, numa conta que está em uso noutro (0.34.4). A nuvem só troca o login de quem está com a conta, então o
// registro era recusado, calado. O login novo ficava na pasta daqui e, quando a conta voltava, o de antes entrava por cima: ele tinha sido
// renovado lá, e o acesso dele vencia horas depois do acesso do novo. Agora vale o login feito por último (a data em que o login inteiro
// acaba), e o que não subiu sobe sozinho quando a conta fica livre.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { novaChave } from "../src/cofre/cifra.js";
import type { Blob } from "../src/credenciais/blob.js";
import type { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { abrirCofre } from "../src/posse.js";
import { maisNovo } from "../src/prazo-do-login.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, T0, type Montado } from "./falsos.js";

const H = 3600;
const DIA = 86_400_000;
/** O fim do login de antes e o do novo. */
const D1 = T0 * 1000 + 4 * DIA;
const D2 = T0 * 1000 + 30 * DIA;

const chave = novaChave();
let a: Montado; // está com a conta
let b: Montado; // onde a pessoa entra de novo
let banco: BancoFalso;
let contaId: string;
afterEach(() => {
  a?.limpar();
  b?.limpar();
});

const contaEm = (m: Montado) => Object.values(m.agente.estado.contas).find((c) => c.email === "a@exemplo.com")!;
const renovacao = (x: Blob | null | undefined) => (x?.claudeAiOauth?.refreshToken as string | undefined) ?? null;
const naPasta = (m: Montado) => renovacao(m.cred.agora(contaEm(m).pasta));
const login = (tok: string, horas: number, fim: number | null, agora = a.relogio.agora()): Blob => {
  const x = blob(tok, true, horas * H, agora);
  return fim ? ({ ...x, claudeAiOauth: { ...x.claudeAiOauth, refreshTokenExpiresAt: fim } } as Blob) : x;
};
const noCofre = () => renovacao(abrirCofre(chave, contaId, "a@exemplo.com", banco.contas.get(contaId)!.cofre!));
const pedidos = (fn: string, pc = "pc-b") => banco.chamadas.filter((c) => c.pc === pc && c.fn === fn).length;
const avisos = () => banco.eventos.filter((e) => e.pc === "pc-b" && (e.dados as { espera?: boolean }).espera === true);

/** As cópias à parte que o computador guardou, pelo token de renovação. */
const copias = (m: Montado) => {
  const dir = path.join(m.c.base, "copias");
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((x) => renovacao(JSON.parse(fs.readFileSync(path.join(dir, x), "utf8")) as Blob)) : [];
};

/** O computador A usa a conta (login `AV1`, que acaba em D1), e ela também está no B, parada, com a cópia do cofre. */
async function preparar({ comData = true } = {}) {
  banco = new BancoFalso();
  a = await montar({ nuvem: new NuvemFalsa(banco, "pc-a"), chave });
  b = await montar({ nuvem: new NuvemFalsa(banco, "pc-b"), chave });
  banco.agora = () => a.relogio.agora();
  await ativaEm(a, "A", 10);
  await a.agente.esperar();
  contaId = contaEm(a).contaId!;
  banco.atribuir("pc-a", contaId);
  await minutos(1, [a]);
  await renovarNoA("AV1", comData ? D1 : null);
  assert.equal(noCofre(), "r-AV1");
  // no B, a mesma conta parada, da mesma versão do cofre, e outra em uso
  await ativaEm(b, "Z", 10);
  await b.agente.esperar();
  await b.agente.busca();
  await b.agente.esperar();
  banco.atribuir("pc-b", Object.values(b.agente.estado.contas).find((c) => c.email === "z@exemplo.com")!.contaId!);
  contaEstacionada(b, "A", 10, { contaId });
  Object.assign(contaEm(b), { versaoCofre: banco.contas.get(contaId)!.cofre!.versao });
  b.cred.d.set(contaEm(b).pasta, login("AV1", 6, comData ? D1 : null));
  assert.equal(contaEm(b).orgUuid, contaEm(a).orgUuid);
}

/** A pessoa entra de novo no B pelo painel, e o login acaba com `novo` na pasta dele. */
async function entrarNoB(novo: Blob) {
  const l = b.agente.logins.iniciar("a@exemplo.com");
  b.cred.d.set(l.pasta, novo);
  b.cli.logins.at(-1)!.proc.fim(0);
  await l.concluido;
  await b.agente.esperar();
  return l;
}

/** O tempo passa nos dois, com a busca de cada um. */
async function minutos(n: number, quais: Montado[] = [a, b]) {
  for (let i = 0; i < n; i++) {
    a.relogio.t += 60;
    if (b) b.relogio.t = a.relogio.t;
    for (const m of quais) {
      await m.agente.busca();
      await m.agente.esperar();
    }
  }
}

/** As sessões do A renovam o login de antes: o acesso dele passa a vencer depois do acesso do novo. */
async function renovarNoA(tok = "AV2", fim: number | null = D1) {
  a.cred.d.set(PRINCIPAL, login(tok, 8, fim));
  await a.agente.trocador.conferirPrincipal();
  a.agente.posse!.renovadas.add(contaEm(a).id);
  await minutos(2, [a]);
}

/** A nuvem dá outra conta ao A, que solta a de antes. */
async function soltarNoA() {
  const outra = contaEstacionada(a, "C", 5);
  await a.agente.registrarNaNuvem(outra);
  banco.atribuir("pc-a", a.agente.estado.contas[outra]!.contaId!);
  await minutos(3, [a]);
  assert.equal(a.agente.estado.ativa, outra, "o A trocou de conta");
  assert.equal(banco.donoDaPosse(contaId), null, "o A soltou a conta");
}

describe("a conta está em uso noutro computador", () => {
  test("o caminho inteiro: o login novo espera, sobe sozinho quando o outro solta, e vale nos dois", async () => {
    await preparar();
    const l = await entrarNoB(login("AN1", 1, D2));
    assert.equal(l.estado, "ok");
    assert.equal(noCofre(), "r-AV1", "o A segue com o dele");
    assert.equal(naPasta(b), "r-AN1");
    await renovarNoA();
    assert.equal(noCofre(), "r-AV2");
    assert.equal(a.agente.estado.ativa, contaEm(a).id, "ninguém tirou a conta do A");
    await soltarNoA();
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AN1");
    assert.equal(naPasta(b), "r-AN1");
    assert.equal(banco.donoDaPosse(contaId), null, "o B não ficou com a conta");
    // a conta volta ao A: é o login novo que entra em uso, apesar de o acesso do de antes vencer depois
    banco.atribuir("pc-a", contaId);
    await minutos(3, [a]);
    assert.equal(a.agente.estado.ativa, contaEm(a).id);
    assert.equal(renovacao(a.cred.agora(PRINCIPAL)), "r-AN1");
    await minutos(3, [a]);
    assert.equal(noCofre(), "r-AN1");
  });

  test("a conta vai ao B antes de o login novo subir: ela entra em uso com ele, e ele sobe", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    await renovarNoA();
    await soltarNoA();
    banco.atribuir("pc-b", contaId);
    await minutos(3, [b]);
    assert.equal(b.agente.estado.ativa, contaEm(b).id);
    assert.equal(renovacao(b.cred.agora(PRINCIPAL)), "r-AN1");
    assert.equal(noCofre(), "r-AN1");
  });

  test("o login de antes cai no A: o novo sobe e a nuvem para de pedir login", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    banco.contas.get(contaId)!.precisaLogin = true;
    await soltarNoA();
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AN1");
    assert.equal(banco.contas.get(contaId)!.precisaLogin, false);
  });

  test("o computador dormiu, perdeu a conta e acordou com o login de antes: nada dele sobe por cima do novo", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    // o A dorme: a posse vence, e a nuvem não o conta mais com a conta
    banco.atribuicao.delete("pc-a");
    banco.posse.delete(contaId);
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AN1");
    banco.atribuir("pc-a", contaId);
    await renovarNoA();
    await minutos(3, [a]);
    assert.equal(noCofre(), "r-AN1");
  });

  test("a pessoa entrou de novo também no A, depois: fica o do A, e o B para de esperar", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    // feito depois, e acaba antes: cada login nasce valendo de 27 a 30 dias
    a.cred.d.set(PRINCIPAL, login("AN2", 8, D2 - 2 * DIA));
    await a.agente.trocador.conferirPrincipal();
    a.agente.posse!.renovadas.add(contaEm(a).id);
    await minutos(2, [a]);
    assert.equal(noCofre(), "r-AN2");
    await soltarNoA();
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AN2");
    assert.equal(naPasta(b), "r-AN2");
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.deepEqual(copias(b), ["r-AN1"], "nada se perde: o que esperava fica à parte");
  });

  test("o login de antes venceu a comparação (as datas não dizem qual é o novo): não se registra, e a nuvem segue pedindo login", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D1 + 3 * DIA));
    await renovarNoA();
    await soltarNoA();
    banco.contas.get(contaId)!.precisaLogin = true;
    await minutos(12, [b]);
    assert.equal(noCofre(), "r-AV2");
    assert.equal(banco.contas.get(contaId)!.precisaLogin, true);
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.deepEqual(copias(b), ["r-AN1"]);
  });

  test("sem a data nos logins (assistente antigo), vale a regra de antes", async () => {
    await preparar({ comData: false });
    await entrarNoB(login("AN1", 9, null));
    await soltarNoA();
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AN1");
  });
});

describe("um login recusado não ganha de um que ainda vale", () => {
  test("o daqui foi recusado: entra o do cofre, mesmo que ele acabe antes", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    // recusado com o acesso ainda longe de vencer: nem assim ele sobe
    b.cred.d.set(contaEm(b).pasta, login("AN1", 20, D2));
    contaEm(b).precisaLogin = true;
    await renovarNoA();
    await soltarNoA();
    await minutos(12, [b]);
    assert.equal(noCofre(), "r-AV2");
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.equal(naPasta(b), "r-AV2");
    // e o recusado que não esperava também não ganha pela data
    b.cred.d.set(contaEm(b).pasta, login("AN1", 1, D2));
    contaEm(b).precisaLogin = true;
    contaEm(b).versaoCofre = 1;
    banco.atribuir("pc-b", contaId);
    await minutos(3, [b]);
    assert.equal(noCofre(), "r-AV2");
    assert.equal(naPasta(b), "r-AV2");
  });
});

/** A API recusa o login novo no B, e ele não renova. */
function recusarNoB(tok = "AN1") {
  b.cli.aoRenovar = () => ({ codigo: 1, saida: "", erro: "OAuth token revoked. Please run /login" });
  b.api.uso = async (token) => (token === tok ? { status: 401 } : { status: 200, janelas: [] });
}

describe("o que esperou só sobe se vale", () => {
  test("recusado na leitura da conta parada, com a posse na mão: a conta fica livre, e a nuvem não a tira do rodízio", async () => {
    await preparar();
    await entrarNoB(login("AN1", 20, D2));
    await soltarNoA();
    recusarNoB();
    await b.agente.lerUsoConta(contaEm(b).id);
    assert.equal(contaEm(b).precisaLogin, true);
    assert.ok(contaEm(b).loginEspera, "o do cofre ainda não voltou para a pasta");
    assert.equal(banco.donoDaPosse(contaId), null, "nada a subir: a posse não fica presa");
    await minutos(40, [b]);
    assert.equal(noCofre(), "r-AV1");
    assert.equal(naPasta(b), "r-AV1");
    assert.deepEqual(copias(b), ["r-AN1"]);
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.equal(contaEm(b).precisaLogin ?? false, false);
    assert.equal(banco.chamadas.filter((c) => c.pc === "pc-b" && c.fn === "marcarLogin" && c.args[1] === true).length, 0);
    assert.ok(!banco.contas.get(contaId)!.precisaLogin);
  });

  test("recusado, com a posse já na mão quando a espera tenta: sem comparar com o cofre, a marca não sai", async () => {
    await preparar();
    await entrarNoB(login("AN1", 20, D2));
    await soltarNoA();
    await minutos(5, [a]);
    assert.ok((await b.agente.posse!.pegar(contaEm(b).id, "leitura", 300)).ok);
    contaEm(b).precisaLogin = true;
    await minutos(1, [b]);
    assert.ok(contaEm(b).loginEspera);
    assert.equal(noCofre(), "r-AV1");
    await minutos(40, [b]);
    assert.equal(noCofre(), "r-AV1");
    assert.equal(naPasta(b), "r-AV1");
  });

  test("recusado na troca, com a conta atribuída a este computador: a nuvem não a tira do rodízio, e a troca vai com o do cofre", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    await soltarNoA();
    recusarNoB();
    a.relogio.t += 2 * H;
    banco.atribuir("pc-b", contaId);
    await minutos(6, [b]);
    assert.equal(banco.chamadas.filter((c) => c.pc === "pc-b" && c.fn === "marcarLogin" && c.args[1] === true).length, 0);
    assert.equal(b.agente.estado.ativa, contaEm(b).id);
    assert.equal(renovacao(b.cred.agora(PRINCIPAL)), "r-AV1");
    assert.equal(noCofre(), "r-AV1");
    assert.deepEqual(copias(b).filter((x) => x === "r-AN1"), ["r-AN1"]);
  });

  test("a conta estava na lista de saída quando a pessoa entrou de novo: a saída não sobe o que ninguém provou", async () => {
    await preparar();
    await entrarNoB(login("AN1", 20, D2));
    b.agente.posse!.marcarParaSair(contaEm(b).id);
    await soltarNoA();
    recusarNoB();
    await minutos(1, [b]);
    assert.equal(noCofre(), "r-AV1");
    assert.equal(b.agente.estado.saidasPendentes?.[contaEm(b).id], undefined);
    await minutos(40, [b]);
    assert.equal(noCofre(), "r-AV1");
    assert.equal(naPasta(b), "r-AV1");
  });

  test("na lista de saída com a posse na mão, vencido e sem renovar: a conta é solta, e ele segue esperando", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    await soltarNoA();
    b.cli.aoRenovar = () => ({ codigo: 1, saida: "", erro: "fetch failed" });
    a.relogio.t += 2 * H;
    b.relogio.t = a.relogio.t;
    assert.ok((await b.agente.posse!.pegar(contaEm(b).id, "leitura", 300)).ok);
    b.agente.posse!.marcarParaSair(contaEm(b).id);
    await minutos(1, [b]);
    assert.equal(banco.donoDaPosse(contaId), null);
    assert.equal(b.agente.estado.saidasPendentes?.[contaEm(b).id], undefined);
    assert.ok(contaEm(b).loginEspera);
    assert.equal(noCofre(), "r-AV1");
  });

  test("recusado, e a pasta não aceita o do cofre (ou a cópia à parte não se grava): ele segue marcado, e nada sobe", async () => {
    await preparar();
    await entrarNoB(login("AN1", 20, D2));
    await soltarNoA();
    contaEm(b).precisaLogin = true;
    const t = b.agente.trocador;
    const guardar = t.guardarCopiaDaPrincipal.bind(t);
    t.guardarCopiaDaPrincipal = () => null;
    await minutos(6, [b]);
    assert.equal(naPasta(b), "r-AN1", "sem a cópia, ele não se perde");
    assert.ok(contaEm(b).loginEspera);
    t.guardarCopiaDaPrincipal = guardar;
    b.cred.falharGravacao = true;
    await minutos(70, [b]);
    assert.equal(naPasta(b), "r-AN1");
    assert.ok(contaEm(b).loginEspera);
    assert.equal(noCofre(), "r-AV1");
    assert.deepEqual(copias(b), ["r-AN1"], "uma cópia só, por mais que se tente");
    b.cred.falharGravacao = false;
    await minutos(40, [b]);
    assert.equal(naPasta(b), "r-AV1");
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.equal(noCofre(), "r-AV1");
  });

  test("cancelado enquanto esperava: não sobe por cima do que ainda vale, e a conta não fica sem login", async () => {
    await preparar();
    await entrarNoB(login("AN1", 20, D2));
    await renovarNoA();
    await soltarNoA();
    recusarNoB();
    await minutos(40, [b]);
    assert.equal(noCofre(), "r-AV2");
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.equal(naPasta(b), "r-AV2", "o que a conta usava volta para a pasta");
    assert.deepEqual(copias(b), ["r-AN1"]);
    assert.equal(contaEm(b).precisaLogin ?? false, false);
  });

  test("recusado enquanto o outro ainda usa a conta: nada sobe, e o do cofre entra quando ela fica livre", async () => {
    await preparar();
    await entrarNoB(login("AN1", 20, D2));
    await renovarNoA();
    contaEm(b).precisaLogin = true;
    await minutos(12);
    assert.ok(contaEm(b).loginEspera, "sem a posse, ele segue marcado");
    assert.equal(renovacao(a.cred.agora(PRINCIPAL)), "r-AV2", "o A nem percebe");
    await soltarNoA();
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AV2");
    assert.equal(naPasta(b), "r-AV2");
    assert.equal(contaEm(b).loginEspera ?? null, null);
  });

  test("recusado, e a nuvem sem cópia para pôr no lugar: a espera acaba, e a conta segue pedindo login", async () => {
    await preparar();
    await entrarNoB(login("AN1", 20, D2));
    await soltarNoA();
    contaEm(b).precisaLogin = true;
    banco.contas.get(contaId)!.cofre = null;
    await minutos(6, [b]);
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.equal(contaEm(b).precisaLogin, true);
    assert.equal(naPasta(b), "r-AN1");
    assert.equal(banco.contas.get(contaId)!.cofre, null);
  });

  test("a API não responde e o acesso venceu: não se sabe, e ele segue esperando", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    await renovarNoA();
    await soltarNoA();
    b.cli.aoRenovar = () => ({ codigo: 1, saida: "", erro: "fetch failed" });
    a.relogio.t += 2 * H;
    b.cli.renovacoes = [];
    await minutos(25, [b]);
    assert.equal(noCofre(), "r-AV2");
    assert.ok(contaEm(b).loginEspera);
    assert.equal(banco.donoDaPosse(contaId), null, "outro computador pode usar a conta");
    assert.ok(b.cli.renovacoes.length <= 2, `uma prova só (${b.cli.renovacoes.length} chamadas)`);
    b.cli.aoRenovar = (pasta) => void b.cred.d.set(pasta, login("AN2", 8, D2));
    await minutos(12, [b]);
    assert.equal(noCofre(), "r-AN2");
  });

  test("a conta parou no A pedindo login, e o novo já está no cofre: ele entra, apesar do acesso mais curto", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    await renovarNoA();
    await soltarNoA();
    contaEm(a).precisaLogin = true;
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AN1");
    banco.atribuir("pc-a", contaId);
    await minutos(3, [a]);
    assert.equal(a.agente.estado.ativa, contaEm(a).id);
    assert.equal(renovacao(a.cred.agora(PRINCIPAL)), "r-AN1");
    assert.equal(banco.contas.get(contaId)!.precisaLogin, false);
  });
});

describe("o que se compara com o cofre", () => {
  test("a versão do cofre é a daqui (o outro soltou sem renovar): o novo ainda precisa subir, e o recusado não", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    const cofre = banco.contas.get(contaId)!.cofre!;
    assert.equal(contaEm(b).versaoCofre, cofre.versao);
    assert.equal(await b.agente.posse!.sincronizar(contaEm(b).id, cofre), true);
    contaEm(b).precisaLogin = true;
    assert.equal(await b.agente.posse!.sincronizar(contaEm(b).id, cofre), false);
    assert.equal(naPasta(b), "r-AV1", "o que a conta usava volta para a pasta");
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.deepEqual(copias(b), ["r-AN1"]);
  });

  test("a mesma versão, e o daqui pedindo login foi feito antes: não sobe, por mais longe que o acesso dele vença", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    await soltarNoA();
    await minutos(6, [b]);
    const cofre = banco.contas.get(contaId)!.cofre!;
    assert.equal(contaEm(b).versaoCofre, cofre.versao);
    b.cred.d.set(contaEm(b).pasta, login("AV9", 20, D1));
    contaEm(b).precisaLogin = true;
    assert.equal(await b.agente.posse!.sincronizar(contaEm(b).id, cofre), false);
  });
});

describe("a espera", () => {
  test("pergunta no máximo de 5 em 5 minutos, sem encher o registro, e conta à nuvem uma vez só", async () => {
    await preparar();
    const l = await entrarNoB(login("AN1", 1, D2));
    assert.equal(avisos().length, 1);
    assert.equal((avisos()[0]!.dados as { login_id: string }).login_id, l.id);
    assert.equal((avisos()[0]!.dados as { estado: string }).estado, "ok");
    const antes = pedidos("pegarPosse") + pedidos("registrarConta");
    const erros = b.log.linhas.filter((x) => /erro/i.test(x)).length;
    await minutos(30, [b]);
    const depois = pedidos("pegarPosse") + pedidos("registrarConta");
    assert.ok(depois - antes <= 6, `perguntou ${depois - antes} vezes em 30 min`);
    assert.ok(depois - antes >= 5, `perguntou só ${depois - antes} vezes em 30 min`);
    assert.equal(avisos().length, 1);
    assert.equal(b.log.linhas.filter((x) => /erro/i.test(x)).length, erros);
  });

  test("o agente reinicia no meio: o de depois segue esperando, e sobe", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    const antes = b;
    antes.agente.parar();
    b = await montar({
      nuvem: new NuvemFalsa(banco, "pc-b"), chave, cred: antes.cred, relogio: antes.relogio,
      antes: (c) => fs.cpSync(antes.c.base, c.base, { recursive: true }),
    });
    try {
      await renovarNoA();
      await soltarNoA();
      await minutos(6, [b]);
      assert.equal(noCofre(), "r-AN1");
    } finally {
      antes.limpar();
    }
  });

  test("a conta que este computador ainda não conhecia: também espera, e sobe", async () => {
    await preparar();
    await b.agente.trocador.esquecer(contaEm(b).id);
    b.agente.posse!.esquecer(contaId);
    await entrarNoB(login("AN1", 1, D2));
    assert.equal(contaEm(b).contaId, null);
    assert.equal(avisos().length, 1);
    await renovarNoA();
    await soltarNoA();
    await minutos(12, [b]);
    assert.equal(noCofre(), "r-AN1");
    assert.equal(contaEm(b).loginEspera ?? null, null);
  });

  test("a nuvem recusou por outro motivo: não diz que é a conta em uso noutro computador", async () => {
    await preparar();
    const nuvem = b.agente["d"].nuvem as NuvemFalsa;
    nuvem.registrarConta = async () => ({ ok: false, conta_id: null, versao: null, erro: "outra coisa" });
    await entrarNoB(login("AN1", 1, D2));
    assert.equal(avisos().length, 0);
    await soltarNoA();
    await minutos(30, [b]);
    assert.equal(b.log.linhas.filter((x) => x.includes("outra coisa")).length, 1, "uma linha no registro, e não uma por tentativa");
  });

  test("a rede cai na hora de guardar: ele sobe quando ela volta", async () => {
    await preparar();
    await soltarNoA();
    const nuvem = b.agente["d"].nuvem as NuvemFalsa;
    const { registrarConta, pegarPosse } = nuvem;
    nuvem.registrarConta = nuvem.pegarPosse = async () => {
      throw new Error("rede");
    };
    await entrarNoB(login("AN1", 1, D2));
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AV1");
    assert.equal(avisos().length, 0, "não se sabe se a conta está com outro");
    assert.ok(contaEm(b).loginEspera);
    Object.assign(nuvem, { registrarConta, pegarPosse });
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AN1");
    assert.equal(contaEm(b).loginEspera ?? null, null);
  });

  test("o cofre de senhas não responde quando a conta fica livre: nada se perde, e a vez seguinte sobe", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    await renovarNoA();
    await soltarNoA();
    const cred = b.cred as CredenciaisFalsas & { lerEstrito?: (x: string) => Promise<Blob | null> };
    const pasta = contaEm(b).pasta;
    const ler = b.cred.ler.bind(b.cred);
    let mudo = true;
    cred.lerEstrito = async (x) => {
      if (mudo && x === pasta) throw new Error("o chaveiro não respondeu");
      return ler(x);
    };
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AV2");
    assert.equal(naPasta(b), "r-AN1");
    mudo = false;
    await minutos(7, [b]);
    assert.equal(noCofre(), "r-AN1");
  });

  test("a conta removida pelo painel não volta por ele", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    banco.contas.delete(contaId);
    banco.posse.delete(contaId);
    banco.atribuicao.delete("pc-a");
    banco.removidas.push({ conta_id: contaId, email: "a@exemplo.com" });
    await minutos(12, [b]);
    assert.equal([...banco.contas.values()].some((c) => c.email === "a@exemplo.com"), false);
  });

  test("em modo sombra, nada espera nem pergunta", async () => {
    await preparar();
    b.agente["d"].sombra = true;
    await entrarNoB(login("AN1", 1, D2));
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.equal(avisos().length, 0);
  });

  test("guardou na hora: nada espera, e a nuvem não ouve de espera nenhuma", async () => {
    await preparar();
    await soltarNoA();
    await entrarNoB(login("AN1", 1, D2));
    assert.equal(noCofre(), "r-AN1");
    assert.equal(contaEm(b).loginEspera ?? null, null);
    assert.equal(avisos().length, 0);
  });

  test("Entrar só neste computador continua possível enquanto o novo espera", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    assert.equal(b.agente.bloqueioProprio(contaEm(b).id), null);
    // virou login só deste computador: ele nunca vai ao cofre comum
    contaEm(b).proprio = true;
    await soltarNoA();
    await minutos(6, [b]);
    assert.equal(noCofre(), "r-AV1");
    assert.equal(contaEm(b).loginEspera ?? null, null);
  });

  test("Entrar só neste computador enquanto o novo espera: ele fica numa cópia à parte", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    const l = b.agente.logins.iniciar("a@exemplo.com", { contaId, organizacaoId: null, bloqueio: () => null });
    b.cred.d.set(l.pasta, login("AP1", 8, D2));
    b.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    await b.agente.esperar();
    assert.equal(contaEm(b).proprio, true);
    assert.equal(naPasta(b), "r-AP1");
    assert.deepEqual(copias(b), ["r-AN1"]);
    assert.equal(noCofre(), "r-AV1");
  });
});

describe("dentro do mesmo computador, o login feito por último também não sai", () => {
  test("uma pasta solta com o de antes, de acesso mais longo, não toma o lugar do novo", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    const t = b.agente.trocador;
    const solta = t.novaPasta("solta-1");
    fs.writeFileSync(path.join(solta, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "a@exemplo.com" } }));
    b.cred.d.set(solta, login("AV9", 9, D1));
    await t.arrumarPastas(b.agente.logins.pastas());
    assert.equal(naPasta(b), "r-AN1");
  });

  test("a conta pedia login, e a pasta solta tem o de antes: ele entra, e o novo fica numa cópia à parte", async () => {
    await preparar();
    await entrarNoB(login("AN1", 1, D2));
    contaEm(b).precisaLogin = true;
    const t = b.agente.trocador;
    const solta = t.novaPasta("solta-1");
    fs.writeFileSync(path.join(solta, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "a@exemplo.com" } }));
    b.cred.d.set(solta, login("AV9", 9, D1));
    await t.arrumarPastas(b.agente.logins.pastas());
    assert.equal(naPasta(b), "r-AV9");
    assert.deepEqual(copias(b), ["r-AN1"]);
  });

  test("a cópia à parte só sai quando a pasta tem o mesmo login ou um feito depois", async () => {
    await preparar();
    const t = b.agente.trocador;
    const pasta = contaEm(b).pasta;
    const doNovo = t.guardarCopiaDaPrincipal(login("AN1", 1, D2))!;
    b.cred.d.set(pasta, login("AV9", 9, D1));
    await t["tirarCopia"](doNovo, pasta);
    assert.deepEqual(copias(b), ["r-AN1"]);
    const doVelho = t.guardarCopiaDaPrincipal(login("AV9", 9, D1))!;
    b.cred.d.set(pasta, login("AN1", 1, D2));
    await t["tirarCopia"](doVelho, pasta);
    await t["tirarCopia"](doNovo, pasta);
    assert.deepEqual(copias(b), []);
  });

  test("a conta sai de uso à mão, e o último login visto é o de antes: a pasta fica com o novo", async () => {
    await preparar();
    const c = contaEm(a);
    a.cred.d.set(PRINCIPAL, login("AV2", 8, D1));
    await a.agente.trocador.conferirPrincipal();
    a.cred.d.set(c.pasta, login("AN1", 1, D2));
    a.cred.d.set(PRINCIPAL, login("C1", 6, D1));
    await a.agente.trocador.conferirPrincipal();
    assert.equal(renovacao(a.cred.agora(c.pasta)), "r-AN1");
  });
});

describe("maisNovo", () => {
  const t = T0;
  const l = (horas: number, fim: number | null) => login("X", horas, fim, t);
  test("a data em que o login acaba decide, antes do acesso", () => {
    assert.ok(maisNovo(l(1, D2), l(9, D1), "claude") > 0);
    assert.ok(maisNovo(l(9, D1), l(1, D2), "claude") < 0);
  });
  test("o mesmo login, datas a poucos dias uma da outra e o sem data: decide o acesso", () => {
    assert.ok(maisNovo(l(9, D1), l(1, D1 + 60_000), "claude") > 0);
    assert.ok(maisNovo(l(9, D2 - 3 * DIA), l(1, D2), "claude") > 0);
    assert.ok(maisNovo(l(9, null), l(1, D2), "claude") > 0);
    assert.equal(maisNovo(l(1, D1), l(1, D1), "claude"), 0);
  });
  test("contra nenhum login, qualquer um é mais novo", () => {
    assert.ok(maisNovo(l(1, D1), null, "claude") > 0);
    assert.ok(maisNovo(null, l(1, D1), "claude") < 0);
  });
});
