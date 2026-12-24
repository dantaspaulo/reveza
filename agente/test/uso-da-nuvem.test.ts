// 0.25.1: a conta que está com outro computador é lida por ele, e este guardava a última leitura dele mesmo, velha: o
// status a mostrava "sem leitura" (quem soma a folga das contas pelo status a contava como inútil). Agora o agente traz
// da nuvem a leitura que ela já tem (agente_uso_contas, 0061) e a visão pública a mostra, marcada como da nuvem. Só
// para mostrar: o estado, a decisão, o histórico e o relato à nuvem seguem com a leitura local.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { linhaConta } from "../src/cli.js";
import { usarIdioma } from "../src/i18n.js";
import { NuvemRpc } from "../src/nuvem/rpc.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { USO_NUVEM_LER_S, USO_NUVEM_SEM_FUNCAO_S, USO_NUVEM_VALIDA_S, USO_NUVEM_VOO_MAX_S } from "../src/uso-da-nuvem.js";
import { ativaEm, BancoFalso, contaEstacionada, montar, NuvemFalsa, type Montado } from "./falsos.js";

const CA = "11111111-2222-4333-8444-555555555555";
const CB = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

let m: Montado;
let banco: BancoFalso;
afterEach(() => m?.limpar());
const agora = () => m.relogio.agora();
const fns = (fn: string) => banco.chamadas.filter((c) => c.fn === fn);
type Publica = { id: string; estado: string; janelas: { tipo: string; pct: number | null }[]; lidoEm: number | null; fonte: string | null; daNuvem?: boolean; emUsoNo?: string | null };
const publica = (id: string) => (m.agente.publico().contas as Publica[]).find((c) => c.id === id)!;

async function preparar(opcoes: { sombra?: boolean } = {}) {
  banco = new BancoFalso();
  m = await montar({ nuvem: new NuvemFalsa(banco, "pc-1"), ...opcoes });
  banco.agora = () => m.relogio.agora();
}

/** A em uso daqui (A) e B, que está com outro computador: a leitura local de B tem 28 h. */
async function contas() {
  const a = await ativaEm(m, "A", 30, CA);
  const b = contaEstacionada(m, "B", 10, { contaId: CB });
  Object.assign(m.agente.estado.contas[b]!, { lidoEm: agora() - 28 * 3600, janelas: [{ tipo: "seven_day", pct: 10, resetEm: agora() + 2 * 86400 }] });
  return { a, b };
}

const daNuvem = (conta: string, pct: number, lidoHa = 60, com: string | null = "AIR") => ({
  conta_id: conta,
  janelas: [
    { tipo: "five_hour" as const, pct, resetEm: agora() + 600, lidoEm: agora() - lidoHa, fonte: "api" as const },
    { tipo: "seven_day" as const, pct: 65, resetEm: agora() + 3 * 86400, lidoEm: agora() - lidoHa, fonte: "api" as const },
  ],
  com,
});

describe("uso da nuvem na visão pública", () => {
  test("conta com outro computador: mostra a leitura da nuvem, quem a tem, e o estado pelo número novo", async () => {
    await preparar();
    const { b } = await contas();
    assert.equal(publica(b).lidoEm, agora() - 28 * 3600, "antes: a leitura local velha");
    assert.equal(publica(b).janelas[0]!.pct, 10);
    banco.usoContas = [daNuvem(CB, 89)];
    await m.agente.usoDaNuvem!.ler(true);
    const p = publica(b);
    assert.deepEqual(p.janelas.map((j) => [j.tipo, j.pct]), [["five_hour", 89], ["seven_day", 65]]);
    assert.equal(p.lidoEm, agora() - 60);
    assert.equal(p.daNuvem, true);
    assert.equal(p.emUsoNo, "AIR");
    assert.equal(p.estado, "livre");
    banco.usoContas = [daNuvem(CB, 100)];
    await m.relogio.dormir((USO_NUVEM_LER_S + 1) * 1000);
    await m.agente.usoDaNuvem!.ler();
    assert.equal(publica(b).estado, "esgotada");
  });

  test("histórico: a conta com outro computador ganha um ponto por leitura feita aqui, e não a leitura velha repetida nem 0 (0.31.0)", async () => {
    await preparar();
    const { a, b } = await contas();
    const t0 = agora();
    const ler = (id: string, em: number, pct: number, resetEm: number) =>
      Object.assign(m.agente.estado.contas[id]!, { lidoEm: em, janelas: [{ tipo: "five_hour", pct, resetEm }, { tipo: "seven_day", pct: 40, resetEm: t0 + 2 * 86400 }] });
    const registrar = (em: number) => m.agente.trocador.registrarHistorico(em);
    const de = (id: string) => (m.agente.estado.historico[id] ?? []).map((p) => [p.t - t0, p.p5]);
    m.agente.estado.historico = {};
    // a conta saiu daqui com 99% e a janela renova em 4 min: quem a usa agora é o outro computador
    ler(b, t0 - 30, 99, t0 + 240);
    ler(a, t0 - 30, 30, t0 + 9000);
    banco.usoContas = [daNuvem(CB, 14)];
    await m.agente.usoDaNuvem!.ler(true);
    for (const s of [0, 300, 600, 840]) registrar(t0 + s);
    assert.deepEqual(de(b), [[-30, 99]], "um ponto, na hora da leitura; nada de 0 depois da renovação");
    assert.deepEqual(de(a).map(([s]) => s), [0, 300, 600], "a em uso daqui segue de 5 em 5 min");
    // uma leitura nova feita aqui (login próprio, por exemplo) conta
    ler(b, t0 + 850, 21, t0 + 18000);
    registrar(t0 + 860);
    registrar(t0 + 1160);
    assert.deepEqual(de(b), [[-30, 99], [850, 21]]);
  });

  test("histórico: a conta do agy com outro computador não ganha ponto daqui, porque a hora dela anda sem leitura (0.31.0)", async () => {
    await preparar();
    const { b } = await contas();
    const t0 = agora();
    m.agente.estado.historico = {};
    const c = m.agente.estado.contas[b]!;
    Object.assign(c, { provedor: "agy", lidoEm: t0, janelas: [{ tipo: "five_hour", pct: 99, resetEm: t0 + 240 }] });
    banco.usoContas = [daNuvem(CB, 14)];
    await m.agente.usoDaNuvem!.ler(true);
    for (const s of [0, 300, 600]) {
      c.lidoEm = t0 + s;
      m.agente.trocador.registrarHistorico(t0 + s);
    }
    assert.deepEqual(m.agente.estado.historico[b] ?? [], []);
    m.agente.estado.ativaAgy = b; // a em uso daqui segue ganhando o ponto dela
    m.agente.trocador.registrarHistorico(t0 + 600);
    assert.equal(m.agente.estado.historico[b]!.length, 1);
  });

  test("histórico: a conta parada, sem ninguém, segue como antes (o ponto de 5 em 5 min, e 0 depois da renovação)", async () => {
    await preparar();
    const { b } = await contas();
    const t0 = agora();
    m.agente.estado.historico = {};
    Object.assign(m.agente.estado.contas[b]!, { lidoEm: t0 - 30, janelas: [{ tipo: "five_hour", pct: 99, resetEm: t0 + 240 }] });
    banco.usoContas = [daNuvem(CB, 99, 60, null)];
    await m.agente.usoDaNuvem!.ler(true);
    for (const s of [0, 300]) m.agente.trocador.registrarHistorico(t0 + s);
    assert.deepEqual(m.agente.estado.historico[b]!.map((p) => [p.t - t0, p.p5]), [[0, 99], [300, 0]]);
  });

  test("o erro da última leitura daqui não aparece ao lado da leitura da nuvem; o pedido de login aparece", async () => {
    await preparar();
    const { b } = await contas();
    const erro = () => (m.agente.publico().contas as { id: string; erro: string | null }[]).find((c) => c.id === b)!.erro;
    const local = m.agente.estado.contas[b]!;
    local.erro = "leitura falhou (rede)";
    assert.equal(erro(), "leitura falhou (rede)", "sem a leitura da nuvem, o erro daqui vale");
    banco.usoContas = [daNuvem(CB, 89)];
    await m.agente.usoDaNuvem!.ler(true);
    assert.equal(erro(), null);
    assert.equal(local.erro, "leitura falhou (rede)", "o estado guardado não muda");
    banco.usoContas = [daNuvem(CB, 89, 60, null)];
    await m.agente.usoDaNuvem!.ler(true);
    assert.equal(erro(), "leitura falhou (rede)", "sem outro computador com a conta, quem está falhando é este");
    Object.assign(local, { precisaLogin: true, erro: "login recusado (401)" });
    banco.usoContas = [daNuvem(CB, 89)];
    await m.agente.usoDaNuvem!.ler(true);
    assert.equal(erro(), "login recusado (401)");
  });

  test("o estado guardado, a decisão e o histórico não mudam", async () => {
    await preparar();
    const { b } = await contas();
    m.agente.publico(); // a primeira visão pública cria a lista vazia das trilhas no estado (já era assim)
    await m.agente.esperar(); // o registro da conta na nuvem roda em segundo plano e também muda o estado
    const antes = JSON.stringify(m.agente.estado);
    const decisaoAntes = JSON.stringify(m.agente.trocador.publico().proxima);
    banco.usoContas = [daNuvem(CB, 5)];
    await m.agente.usoDaNuvem!.ler(true);
    assert.equal(publica(b).daNuvem, true);
    assert.equal(JSON.stringify(m.agente.estado), antes, "nada da nuvem entra no estado");
    assert.equal(JSON.stringify(m.agente.trocador.publico().proxima), decisaoAntes);
  });

  test("leitura local mais nova que a da nuvem: fica a local", async () => {
    await preparar();
    const { b } = await contas();
    Object.assign(m.agente.estado.contas[b]!, { lidoEm: agora(), janelas: [{ tipo: "five_hour", pct: 12, resetEm: agora() + 600 }] });
    banco.usoContas = [daNuvem(CB, 89, 300)];
    await m.agente.usoDaNuvem!.ler(true);
    const p = publica(b);
    assert.equal(p.janelas[0]!.pct, 12);
    assert.equal(p.daNuvem, undefined);
  });

  test("a conta em uso daqui nunca recebe a leitura da nuvem", async () => {
    await preparar();
    const { a } = await contas();
    Object.assign(m.agente.estado.contas[a]!, { lidoEm: agora() - 3600 });
    banco.usoContas = [daNuvem(CA, 99, 10)];
    await m.agente.usoDaNuvem!.ler(true);
    const p = publica(a);
    assert.equal(p.janelas[0]!.pct, 30);
    assert.equal(p.daNuvem, undefined);
    assert.equal(p.estado, "ativa");
  });

  test("sem outro computador com ela, a leitura que este mesmo fez não sai como da nuvem", async () => {
    await preparar();
    const { b } = await contas();
    // a conta saiu de uso aqui: a última leitura é daqui, e o relato dela chegou à nuvem uns segundos depois
    Object.assign(m.agente.estado.contas[b]!, { lidoEm: agora() - 90, janelas: [{ tipo: "five_hour", pct: 40, resetEm: agora() + 600 }] });
    banco.usoContas = [daNuvem(CB, 41, 60, null)];
    await m.agente.usoDaNuvem!.ler(true);
    assert.equal(publica(b).daNuvem, undefined);
    assert.equal(publica(b).janelas[0]!.pct, 40);
    // parada, lida por outro computador bem depois da leitura daqui: aí a da nuvem vale
    Object.assign(m.agente.estado.contas[b]!, { lidoEm: agora() - 3 * 3600 });
    const p = publica(b);
    assert.equal(p.daNuvem, true);
    assert.equal(p.emUsoNo, null);
    assert.equal(p.janelas[0]!.pct, 41);
  });

  test("a conta de uma trilha daqui nunca recebe a leitura da nuvem", async () => {
    await preparar();
    const { b } = await contas();
    m.agente.estado.trilhas = { [CA]: { empresa: CA, nome: "Projeto", pasta: "/tmp/x", conta: b, versao: 1 } as never };
    banco.usoContas = [daNuvem(CB, 89)];
    await m.agente.usoDaNuvem!.ler(true);
    // a visão do trocador (a lista das trilhas da visão do agente pede uma trilha completa, que aqui não interessa)
    const daTrocador = (m.agente.trocador.publico().contas as Publica[]).find((c) => c.id === b)!;
    assert.equal(daTrocador.daNuvem, undefined);
    m.agente.estado.trilhas = {};
    assert.equal((m.agente.trocador.publico().contas as Publica[]).find((c) => c.id === b)!.daNuvem, true, "fora da trilha, mostra");
  });

  test("conta do agy fica de fora", async () => {
    await preparar();
    const { b } = await contas();
    Object.assign(m.agente.estado.contas[b]!, { provedor: "agy" });
    banco.usoContas = [daNuvem(CB, 89)];
    await m.agente.usoDaNuvem!.ler(true);
    assert.equal(publica(b).daNuvem, undefined);
  });

  test("a leitura guardada da nuvem vence: passado o prazo sem ler de novo, volta a local", async () => {
    await preparar();
    const { b } = await contas();
    banco.usoContas = [daNuvem(CB, 89)];
    await m.agente.usoDaNuvem!.ler(true);
    assert.equal(publica(b).daNuvem, true);
    banco.foraDoAr = true;
    await m.relogio.dormir((USO_NUVEM_VALIDA_S + 1) * 1000);
    await m.agente.usoDaNuvem!.ler();
    assert.equal(publica(b).daNuvem, undefined);
  });
});

describe("uso da nuvem: a leitura", () => {
  test("nuvem fora do ar: vale a última leitura boa, um registro por episódio", async () => {
    await preparar();
    const { b } = await contas();
    banco.usoContas = [daNuvem(CB, 89)];
    await m.agente.usoDaNuvem!.ler(true);
    banco.foraDoAr = true;
    for (let i = 0; i < 3; i++) {
      await m.relogio.dormir((USO_NUVEM_LER_S + 1) * 1000);
      await m.agente.usoDaNuvem!.ler();
    }
    assert.equal(publica(b).daNuvem, true, "dentro do prazo, a última vale");
    assert.equal(m.log.linhas.filter((l) => /uso das contas/i.test(l)).length, 1);
  });

  test("nuvem sem a função: sem nova chamada por uma hora, um registro", async () => {
    await preparar();
    await contas();
    banco.usoContasErro = new ErroNuvem("Could not find the function public.agente_uso_contas", false, "PGRST202");
    await m.agente.usoDaNuvem!.ler();
    await m.relogio.dormir((USO_NUVEM_LER_S + 1) * 1000);
    await m.agente.usoDaNuvem!.ler();
    assert.equal(fns("usoContas").length, 1);
    await m.relogio.dormir(USO_NUVEM_SEM_FUNCAO_S * 1000);
    await m.agente.usoDaNuvem!.ler();
    assert.equal(fns("usoContas").length, 2);
    assert.equal(m.log.linhas.filter((l) => /uso das contas/i.test(l)).length, 1);
  });

  test("a busca lê com a nuvem, no máximo a cada dois minutos", async () => {
    await preparar();
    await ativaEm(m, "A", 10, CA);
    await m.agente.esperar();
    await m.agente.busca();
    assert.equal(fns("usoContas").length, 1);
    await m.agente.busca();
    assert.equal(fns("usoContas").length, 1);
  });

  test("modo sombra não lê", async () => {
    await preparar({ sombra: true });
    assert.equal(m.agente.usoDaNuvem, null);
  });

  test("sem nuvem não há leitura", async () => {
    m = await montar();
    assert.equal(m.agente.usoDaNuvem, null);
  });

  test("a chamada presa não prende a busca; passado o teto, a seguinte não espera por ela", async () => {
    await preparar();
    await ativaEm(m, "A", 10, CA);
    await m.agente.esperar();
    let chamadas = 0;
    (m.agente.usoDaNuvem as unknown as { d: { nuvem: () => unknown } }).d.nuvem = () => ({
      usoDasContas: () => (chamadas++, new Promise(() => undefined)),
    });
    await m.agente.busca();
    void m.agente.usoDaNuvem!.ler(true);
    assert.equal(chamadas, 1);
    await m.relogio.dormir((USO_NUVEM_VOO_MAX_S + 1) * 1000);
    void m.agente.usoDaNuvem!.ler();
    assert.equal(chamadas, 2);
  });
});

describe("uso da nuvem: o formato", () => {
  test("o cliente tira só o item ruim e converte as datas", async () => {
    const pedidas: string[] = [];
    const rpc = {
      async chamar(funcao: string) {
        pedidas.push(funcao);
        return {
          contas: [
            { conta_id: CB, com: "A‮I​R\u0007", janelas: [
              { tipo: "five_hour", pct: 89, reset_em: "2026-12-04T22:00:00+00:00", lido_em: "2026-12-04T21:43:00+00:00", fonte: "api" },
              { tipo: "janela_nova", pct: 1, reset_em: null, lido_em: "2026-12-04T21:43:00+00:00", fonte: "api" },
              { tipo: "seven_day", pct: 5000, reset_em: null, lido_em: "2026-12-04T21:43:00+00:00", fonte: "api" },
              { tipo: "seven_day_opus", pct: 3, reset_em: "não é data", lido_em: "2026-12-04T21:43:00+00:00", fonte: "api" },
              { tipo: "seven_day_sonnet", pct: 3, reset_em: null, lido_em: null, fonte: "api" },
            ] },
            { conta_id: "não é uuid", com: null, janelas: [{ tipo: "five_hour", pct: 1, reset_em: null, lido_em: "2026-12-04T21:43:00+00:00", fonte: "api" }] },
            { conta_id: CA, com: { x: 1 }, janelas: [{ tipo: "five_hour", pct: null, reset_em: null, lido_em: "2026-12-04T21:43:00+00:00", fonte: "outra" }] },
            null,
          ],
        };
      },
      async horaDoServidor() {
        return null;
      },
    };
    const r = await new NuvemRpc(rpc).usoDasContas();
    assert.deepEqual(pedidas, ["agente_uso_contas"]);
    assert.deepEqual(r, [
      { conta_id: CB, com: "AIR", janelas: [{ tipo: "five_hour", pct: 89, resetEm: Date.parse("2026-12-04T22:00:00Z") / 1000, lidoEm: Date.parse("2026-12-04T21:43:00Z") / 1000, fonte: "api" }] },
      { conta_id: CA, com: null, janelas: [{ tipo: "five_hour", pct: null, resetEm: null, lidoEm: Date.parse("2026-12-04T21:43:00Z") / 1000, fonte: "api" }] },
    ]);
  });

  test("o terminal diz que a leitura é da nuvem e onde a conta está", () => {
    usarIdioma("pt-BR");
    const conta = { email: "b@exemplo.com", org: "Org", estado: "livre", erro: null, janelas: [{ tipo: "five_hour" as const, pct: 89, resetEm: null }] };
    assert.equal(linhaConta({ ...conta, daNuvem: true, emUsoNo: "AIR" }), "- b@exemplo.com (Org): livre. 5 horas 89% (em uso no AIR, leitura da nuvem)");
    assert.equal(linhaConta({ ...conta, daNuvem: true, emUsoNo: null }), "- b@exemplo.com (Org): livre. 5 horas 89% (leitura da nuvem)");
    assert.equal(linhaConta(conta), "- b@exemplo.com (Org): livre. 5 horas 89%");
    usarIdioma("en");
    assert.equal(linhaConta({ ...conta, daNuvem: true, emUsoNo: "AIR" }), "- b@exemplo.com (Org): free. 5 hours 89% (in use on AIR, cloud reading)");
    usarIdioma("pt-BR");
  });
});
