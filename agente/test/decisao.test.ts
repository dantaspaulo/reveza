// Decisão local (sem nuvem) e modos de troca: a mesma bateria do roteador que já roda.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { decidir, estadoDaConta } from "../src/decisao.js";
import { LEITURA_VALIDA_S } from "../src/config.js";
import { ativaEm, BancoFalso, contaEstacionada, montar, NuvemFalsa, type Montado } from "./falsos.js";

let m: Montado;
afterEach(() => m?.limpar());
const agora = () => m.relogio.agora();
const e = () => m.agente.estado;

describe("decisão", () => {
  test("abaixo do aviso: nada", async () => {
    m = await montar();
    await ativaEm(m, "A", 50);
    contaEstacionada(m, "B");
    assert.equal(decidir(e(), agora())[0], "nada");
  });

  test("no aviso escolhe a mais livre", async () => {
    m = await montar();
    await ativaEm(m, "A", 91);
    contaEstacionada(m, "B", 40);
    const c = contaEstacionada(m, "C", 5);
    assert.deepEqual(decidir(e(), agora()), ["aviso", c]);
  });

  test("na troca, troca", async () => {
    m = await montar();
    await ativaEm(m, "A", 95);
    const b = contaEstacionada(m, "B", 40);
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
  });

  test("sem livre", async () => {
    m = await montar();
    await ativaEm(m, "A", 97);
    contaEstacionada(m, "B", 96);
    assert.equal(decidir(e(), agora())[0], "sem_livre");
  });

  test("espera entre trocas, e o limite fura a espera", async () => {
    m = await montar();
    await ativaEm(m, "A", 99);
    const b = contaEstacionada(m, "B", 1);
    e().trocadaEm = agora();
    assert.deepEqual(decidir(e(), agora()), ["aviso", b]);
    assert.deepEqual(decidir(e(), agora(), true), ["trocar", b]);
  });

  test("troca automática desligada não troca nem no limite", async () => {
    m = await montar();
    await ativaEm(m, "A", 100);
    contaEstacionada(m, "B", 1);
    e().config.auto = false;
    assert.equal(decidir(e(), agora(), true)[0], "nada");
  });

  test("pausada, precisa de login e leitura velha ficam fora", async () => {
    m = await montar();
    await ativaEm(m, "A", 99);
    const b = contaEstacionada(m, "B", 1);
    const c = contaEstacionada(m, "C", 1);
    const d = contaEstacionada(m, "D", 1);
    e().contas[b]!.pausada = true;
    e().contas[c]!.precisaLogin = true;
    e().contas[d]!.lidoEm = agora() - LEITURA_VALIDA_S - 10;
    assert.equal(decidir(e(), agora())[0], "sem_livre");
  });

  test("semana do modelo maior esgotada tira a conta da fila", async () => {
    m = await montar();
    await ativaEm(m, "A", 99);
    const b = contaEstacionada(m, "B", 3);
    e().contas[b]!.janelas.push({ tipo: "seven_day_opus", pct: 100, resetEm: agora() + 9999 });
    assert.equal(decidir(e(), agora())[0], "sem_livre");
  });

  // relato do Paulo (06/11/2026): com as outras acima do aviso, a conta em uso ficou 47 minutos em 100%
  test("no gatilho, sem livre abaixo do aviso: vai para a com mais folga abaixo do gatilho", async () => {
    m = await montar();
    await ativaEm(m, "A", 95);
    contaEstacionada(m, "B", 93);
    const c = contaEstacionada(m, "C", 91);
    contaEstacionada(m, "D", 96);
    assert.deepEqual(decidir(e(), agora()), ["trocar", c]);
  });

  test("em uso cheia: vai para a com mais folga com 5 pontos de folga, sem esperar a espera entre trocas", async () => {
    m = await montar();
    e().config.aviso = 85;
    e().config.troca = 90;
    await ativaEm(m, "A", 100);
    const b = contaEstacionada(m, "B", 93);
    contaEstacionada(m, "C", 94);
    contaEstacionada(m, "D", 100);
    e().trocadaEm = agora();
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
  });

  // 0.27.0 (registro do Mac, 14/12/2026 12:43 e 12:44): com o gatilho em 99, a cheia ia para uma conta em 99%, que
  // enchia em 1 minuto e cortava as sessões na troca seguinte. A 3ª opção só aceita conta com 5 pontos de folga.
  test("cheia a 100% e as outras em 99% (gatilho 99): sem livre, sem troca", async () => {
    m = await montar();
    e().config.aviso = 90;
    e().config.troca = 99;
    await ativaEm(m, "A", 100);
    contaEstacionada(m, "B", 99);
    contaEstacionada(m, "C", 99.5);
    assert.deepEqual(decidir(e(), agora()), ["sem_livre", null]);
    assert.deepEqual(decidir(e(), agora(), true), ["sem_livre", null], "a sessão no limite também não vai para 99%");
  });

  test("cheia com gatilho 90 e outra a 93%: troca para ela; a 96%, não", async () => {
    m = await montar();
    e().config.aviso = 85;
    e().config.troca = 90;
    await ativaEm(m, "A", 100);
    const b = contaEstacionada(m, "B", 96);
    assert.deepEqual(decidir(e(), agora()), ["sem_livre", null]);
    e().contas[b]!.janelas[0]!.pct = 93;
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
  });

  test("cheia com uma conta abaixo do gatilho: troca como antes (1ª e 2ª opções sem a folga nova)", async () => {
    m = await montar();
    e().config.aviso = 90;
    e().config.troca = 99;
    await ativaEm(m, "A", 100);
    const b = contaEstacionada(m, "B", 98);
    assert.deepEqual(decidir(e(), agora()), ["trocar", b], "98% está abaixo do gatilho 99: 2ª opção, igual a antes");
    e().contas[b]!.janelas[0]!.pct = 40;
    assert.deepEqual(decidir(e(), agora()), ["trocar", b], "a livre de sempre");
  });

  test("o caso de 06/11: em uso parada em 100% com as outras acima do aviso, mas com folga real: troca", async () => {
    m = await montar();
    e().config.aviso = 85;
    e().config.troca = 90;
    await ativaEm(m, "A", 100);
    contaEstacionada(m, "B", 91);
    const c = contaEstacionada(m, "C", 87);
    assert.deepEqual(decidir(e(), agora()), ["trocar", c]);
  });

  test("em uso pausada: a 3ª opção pede a mesma folga de 5 pontos", async () => {
    m = await montar();
    e().config.aviso = 85;
    e().config.troca = 90;
    const a = await ativaEm(m, "A", 30);
    const b = contaEstacionada(m, "B", 97);
    e().contas[a]!.pausada = true;
    assert.deepEqual(decidir(e(), agora()), ["sem_livre", null]);
    e().contas[b]!.janelas[0]!.pct = 93;
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
  });

  test("abaixo de 100% e as outras com mais uso: fica (não troca à toa)", async () => {
    m = await montar();
    await ativaEm(m, "A", 96);
    contaEstacionada(m, "B", 98);
    assert.equal(decidir(e(), agora())[0], "sem_livre");
  });

  test("conta em uso pausada sai na hora, mesmo com a troca automática desligada", async () => {
    m = await montar();
    const a = await ativaEm(m, "A", 30);
    const b = contaEstacionada(m, "B", 92);
    e().config.auto = false;
    e().contas[a]!.pausada = true;
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
    await m.agente.agir();
    assert.equal(e().ativa, b);
    assert.match(e().eventos[0]!.texto, /a conta em uso foi pausada/);
  });

  test("conta em uso pausada e nenhuma outra: avisa que não há livre", async () => {
    m = await montar();
    const a = await ativaEm(m, "A", 30);
    contaEstacionada(m, "B", 100);
    e().contas[a]!.pausada = true;
    assert.equal(decidir(e(), agora())[0], "sem_livre");
  });

  test("reset que passou conta como zerada (mesmo com leitura velha)", async () => {
    m = await montar();
    await ativaEm(m, "A", 99);
    const b = contaEstacionada(m, "B", 100);
    e().contas[b]!.janelas[0]!.resetEm = agora() - 5;
    e().contas[b]!.lidoEm = agora() - 99999;
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
  });
});

describe("modos", () => {
  test("modo limite não troca no limiar, só no 100", async () => {
    m = await montar();
    const a = await ativaEm(m, "A", 97);
    const b = contaEstacionada(m, "B", 3);
    e().config.modo = "limite";
    assert.equal(decidir(e(), agora())[0], "aviso");
    e().contas[a]!.janelas[0]!.pct = 100;
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
  });

  test("modo limite troca quando a sessão é barrada", async () => {
    m = await montar();
    await ativaEm(m, "A", 60);
    const b = contaEstacionada(m, "B", 3);
    e().config.modo = "limite";
    assert.deepEqual(decidir(e(), agora(), true), ["trocar", b]);
  });

  test("modo limite: conta em 97% não aparece esgotada", async () => {
    m = await montar();
    await ativaEm(m, "A", 10);
    const b = contaEstacionada(m, "B", 97);
    e().config.modo = "limite";
    assert.equal(estadoDaConta(e(), b, agora()), "livre");
  });

  test("rodízio na hora troca para uma livre", async () => {
    m = await montar();
    await ativaEm(m, "A", 20);
    const b = contaEstacionada(m, "B", 3);
    contaEstacionada(m, "C", 95);
    e().config.modo = "rodizio";
    e().proximoRodizioEm = agora() - 1;
    assert.deepEqual(decidir(e(), agora(), false, (xs) => xs[xs.length - 1]!), ["rodizio", b]);
  });

  test("rodízio antes da hora não troca", async () => {
    m = await montar();
    await ativaEm(m, "A", 20);
    contaEstacionada(m, "B", 3);
    e().config.modo = "rodizio";
    e().proximoRodizioEm = agora() + 600;
    assert.equal(decidir(e(), agora())[0], "nada");
  });

  test("rodízio pela menos usada", async () => {
    m = await montar();
    await ativaEm(m, "A", 20);
    contaEstacionada(m, "B", 40);
    const c = contaEstacionada(m, "C", 5);
    e().config.modo = "rodizio";
    e().config.rodizio = { minutos: 60, ordem: "menor_uso" };
    e().proximoRodizioEm = agora() - 1;
    assert.deepEqual(decidir(e(), agora(), false, (xs) => xs[0]!), ["rodizio", c]);
  });

  test("rodízio sem livre reagenda", async () => {
    m = await montar();
    await ativaEm(m, "A", 20);
    contaEstacionada(m, "B", 93);
    e().config.modo = "rodizio";
    e().proximoRodizioEm = agora() - 1;
    assert.equal(decidir(e(), agora())[0], "reagendar");
    await m.agente.agir();
    assert.ok(e().proximoRodizioEm! > agora());
  });

  test("rodízio: agir troca e agenda o próximo entre 75% e 125%", async () => {
    m = await montar();
    await ativaEm(m, "A", 20);
    const b = contaEstacionada(m, "B", 3);
    e().config.modo = "rodizio";
    e().config.rodizio = { minutos: 60, ordem: "menor_uso" };
    e().proximoRodizioEm = agora() - 1;
    await m.agente.agir();
    assert.equal(e().ativa, b);
    const falta = e().proximoRodizioEm! - agora();
    assert.ok(falta >= 45 * 60 && falta <= 75 * 60, String(falta));
  });

  test("agir troca sozinho aos 95% e registra o evento", async () => {
    m = await montar();
    await ativaEm(m, "A", 95);
    const b = contaEstacionada(m, "B", 3);
    await m.agente.agir();
    assert.equal(e().ativa, b);
    assert.equal(e().eventos[0]!.tipo, "troca");
  });

  test("com nuvem, a decisão local não roda (quem decide é a nuvem)", async () => {
    const { BancoFalso, NuvemFalsa } = await import("./falsos.js");
    m = await montar({ nuvem: new NuvemFalsa(new BancoFalso()) });
    const a = await ativaEm(m, "A", 99);
    contaEstacionada(m, "B", 3);
    await m.agente.esperar();
    await m.agente.agir();
    assert.equal(e().ativa, a);
  });
});

describe("histórico e ritmo", () => {
  test("um ponto a cada 5 min e só 24 h", async () => {
    m = await montar();
    const a = await ativaEm(m, "A", 20);
    const t0 = agora();
    const tr = m.agente.trocador;
    tr.registrarHistorico(t0);
    tr.registrarHistorico(t0 + 60);
    assert.equal(e().historico[a]!.length, 1);
    e().contas[a]!.lidoEm = t0 + 400;
    tr.registrarHistorico(t0 + 400);
    assert.equal(e().historico[a]!.length, 2);
    e().contas[a]!.lidoEm = t0 + 90000;
    e().contas[a]!.janelas[0]!.resetEm = t0 + 99999;
    tr.registrarHistorico(t0 + 90000);
    assert.deepEqual(e().historico[a]!.map((p) => p.t), [t0 + 90000]);
  });

  test("ritmo e previsão", async () => {
    m = await montar();
    const a = await ativaEm(m, "A", 50);
    const t = agora();
    e().historico[a] = [{ t: t - 1800, p5: 40, p7: null }];
    e().contas[a]!.lidoEm = t;
    const r = m.agente.trocador.ritmo(t);
    assert.equal(r.pctPorHora, 20);
    assert.equal(r.estimativaTrocaEm, t + Math.floor((45 / 20) * 3600));
  });

  test("ritmo ignora o que veio antes do reset", async () => {
    m = await montar();
    const a = await ativaEm(m, "A", 10);
    const t = agora();
    e().historico[a] = [
      { t: t - 3000, p5: 90, p7: null },
      { t: t - 1800, p5: 4, p7: null },
    ];
    e().contas[a]!.lidoEm = t;
    assert.equal(m.agente.trocador.ritmo(t).pctPorHora, 12);
  });
});

describe("empate", () => {
  test("contas com o mesmo uso: a próxima é a do e-mail em ordem alfabética, não a do id local", async () => {
    m = await montar();
    await ativaEm(m, "A", 50);
    const z = contaEstacionada(m, "Z", 0);
    const c = contaEstacionada(m, "C", 0);
    // ids locais sorteados: força o de Z a vir antes na ordem do id
    const ez = e().contas[z]!;
    const ec = e().contas[c]!;
    delete e().contas[z];
    delete e().contas[c];
    e().contas["0000"] = { ...ez, id: "0000" };
    e().contas["ffff"] = { ...ec, id: "ffff" };
    const { candidata } = await import("../src/decisao.js");
    assert.equal(candidata(e(), agora()), "ffff", "c@exemplo.com vem antes de z@exemplo.com");
  });

  test("na troca, a da mesma organização com folga vem antes; quase cheia, não", async () => {
    m = await montar();
    const a = await ativaEm(m, "A", 96);
    const outra = contaEstacionada(m, "B", 0);
    const colega = contaEstacionada(m, "C", 40);
    e().contas[a]!.org = "Alfa";
    e().contas[outra]!.org = "Beta";
    e().contas[colega]!.org = "Alfa";
    assert.deepEqual(decidir(e(), agora()), ["trocar", colega]);
    e().contas[colega]!.janelas = [{ tipo: "five_hour", pct: 70, resetEm: agora() + 3600 }];
    assert.deepEqual(decidir(e(), agora()), ["trocar", outra], "70% fica a menos de 30 pontos do gatilho de 95%");
  });
});

// 0.22.3: usar primeiro a conta cuja semana vai renovar com sobra (o mesmo critério da rvz_vence_logo da nuvem, 0051).
describe("decisão sem nuvem: usar primeiro a conta que vai renovar", () => {
  const H = 3600;
  /** Uma conta com a janela de 5 h e a semana (pct e quando renova). */
  function janelas(id: string, p5: number, p7: number, renovaEmH: number | null) {
    e().contas[id]!.janelas = [
      { tipo: "five_hour", pct: p5, resetEm: agora() + H },
      { tipo: "seven_day", pct: p7, resetEm: renovaEmH === null ? null : agora() + renovaEmH * H },
    ];
  }
  /** A em uso no gatilho, B pouco usada que renova em 5 dias, C mais usada que renova em 10 horas. */
  async function cenario() {
    m = await montar();
    const a = await ativaEm(m, "A", 96);
    const b = contaEstacionada(m, "B");
    const c = contaEstacionada(m, "C");
    janelas(b, 10, 10, 120);
    janelas(c, 40, 40, 10);
    return { a, b, c };
  }
  const ligar = (horas = 48) => Object.assign(e().config, { aproveitarVencer: true, aproveitarHoras: horas });

  test("desligada de fábrica: a menos usada, como sempre", async () => {
    const { b } = await cenario();
    assert.equal(e().config.aproveitarVencer, false);
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
  });

  test("ligada: a que renova em 10 horas com sobra vem antes da menos usada", async () => {
    const { c } = await cenario();
    ligar();
    assert.deepEqual(decidir(e(), agora()), ["trocar", c]);
  });

  test("ligada: renovando fora do prazo, a ordem de sempre", async () => {
    const { b, c } = await cenario();
    ligar();
    janelas(c, 40, 40, 60);
    assert.deepEqual(decidir(e(), agora()), ["trocar", b], "60 horas passa do prazo de 48");
    ligar(72);
    assert.deepEqual(decidir(e(), agora()), ["trocar", c], "com 72 horas de prazo, entra");
  });

  test("ligada: duas a renovar, a que renova antes", async () => {
    const { c } = await cenario();
    ligar();
    const d = contaEstacionada(m, "D");
    janelas(d, 50, 50, 5);
    assert.deepEqual(decidir(e(), agora()), ["trocar", d]);
    janelas(d, 50, 50, 20);
    assert.deepEqual(decidir(e(), agora()), ["trocar", c]);
  });

  test("ligada: sem 20 pontos de folga até o gatilho, não passa na frente", async () => {
    const { b, c } = await cenario();
    ligar();
    janelas(c, 76, 40, 10);
    assert.deepEqual(decidir(e(), agora()), ["trocar", b], "76% fica a menos de 20 pontos do gatilho de 95%");
    janelas(c, 75, 40, 10);
    assert.deepEqual(decidir(e(), agora()), ["trocar", c], "75% fica a 20 pontos: entra");
    e().config.modo = "limite";
    janelas(c, 80, 40, 10);
    // no modo limite o gatilho é 100: 80 ainda tem 20 pontos (e a em uso em 96 não troca; só no limite)
    assert.deepEqual(decidir(e(), agora(), true), ["trocar", c]);
  });

  test("ligada: semana que já renovou, sem data de renovação ou sem leitura da semana não conta", async () => {
    const { b, c } = await cenario();
    ligar();
    janelas(c, 40, 40, -1);
    assert.deepEqual(decidir(e(), agora()), ["trocar", b], "renovou há 1 hora (leitura velha)");
    janelas(c, 40, 40, null);
    assert.deepEqual(decidir(e(), agora()), ["trocar", b], "sem data");
    e().contas[c]!.janelas = [
      { tipo: "five_hour", pct: 40, resetEm: agora() + H },
      { tipo: "seven_day", pct: null, resetEm: agora() + 10 * H },
    ];
    assert.deepEqual(decidir(e(), agora()), ["trocar", b], "semana sem número");
  });

  test("ligada: a que vai renovar vem antes da mesma organização (a sobra perdida pesa mais que o cache)", async () => {
    const { a, c } = await cenario();
    ligar();
    const colega = contaEstacionada(m, "D");
    janelas(colega, 20, 20, 120);
    e().contas[a]!.org = "Alfa";
    e().contas[colega]!.org = "Alfa";
    assert.deepEqual(decidir(e(), agora()), ["trocar", c]);
  });

  test("ligada: no rodízio, a que vai renovar vem antes do sorteio e do menor uso", async () => {
    const { a, c } = await cenario();
    ligar();
    janelas(a, 50, 50, 120);
    e().config.modo = "rodizio";
    e().proximoRodizioEm = agora() - 1;
    const ultima = (xs: string[]) => xs[xs.length - 1]!;
    const primeira = (xs: string[]) => xs[0]!;
    assert.deepEqual(decidir(e(), agora(), false, ultima), ["rodizio", c]);
    assert.deepEqual(decidir(e(), agora(), false, primeira), ["rodizio", c]);
    e().config.rodizio.ordem = "menor_uso";
    assert.deepEqual(decidir(e(), agora()), ["rodizio", c]);
  });

  test("ligada: com todas acima do aviso, vale a de mais folga, como antes (o socorro não muda)", async () => {
    const { b, c } = await cenario();
    ligar();
    e().config.aviso = 50;
    janelas(b, 55, 55, 120);
    janelas(c, 70, 40, 10);
    assert.deepEqual(decidir(e(), agora()), ["trocar", b]);
  });

  test("sem nuvem, a linha de comando liga, ajusta o prazo e desliga; prazo fora de 12 a 168 é recusado", async () => {
    m = await montar();
    const p = m.agente.alvoPonte();
    const r = await p.aproveitar!({ ligada: true, horas: 72 });
    assert.equal(r.status, 200);
    assert.deepEqual(r.corpo, { ok: true, ligada: true, horas: 72 });
    assert.equal(e().config.aproveitarVencer, true);
    assert.equal(e().config.aproveitarHoras, 72);
    for (const horas of [11, 169, 47.5, "48"]) {
      assert.equal((await p.aproveitar!({ horas })).status, 400, String(horas));
    }
    assert.equal(e().config.aproveitarHoras, 72);
    assert.deepEqual((await p.aproveitar!({ ligada: false })).corpo, { ok: true, ligada: false, horas: 72 });
    assert.deepEqual((await p.aproveitar!({})).corpo, { ok: true, ligada: false, horas: 72 });
  });

  test("com nuvem, ligar pela linha de comando é recusado (quem decide é o painel); ler segue", async () => {
    m = await montar({ nuvem: new NuvemFalsa(new BancoFalso(), "pc-1") });
    const p = m.agente.alvoPonte();
    assert.equal((await p.aproveitar!({ ligada: true })).status, 409);
    assert.equal(e().config.aproveitarVencer, false);
    assert.equal((await p.aproveitar!({})).status, 200);
  });

  test("a configuração da nuvem chega ao agente (a linha de comando mostra o que vale); inválido não muda, sem a chave volta ao de fábrica", async () => {
    m = await montar();
    m.agente.aplicarConfig({ aproveitar_vencer: true, aproveitar_horas: 72 });
    assert.equal(e().config.aproveitarVencer, true);
    assert.equal(e().config.aproveitarHoras, 72);
    m.agente.aplicarConfig({ aproveitar_vencer: "sim", aproveitar_horas: 300 });
    assert.equal(e().config.aproveitarVencer, true);
    assert.equal(e().config.aproveitarHoras, 72);
    m.agente.aplicarConfig({ aproveitar_horas: 72.0, aproveitar_vencer: false });
    assert.equal(e().config.aproveitarVencer, false);
    assert.equal(e().config.aproveitarHoras, 72);
    // a nuvem só manda as linhas que existem: sem elas, vale o de fábrica (ligado antes sem nuvem não fica)
    m.agente.aplicarConfig({ aproveitar_vencer: true });
    m.agente.aplicarConfig({ auto: true });
    assert.equal(e().config.aproveitarVencer, false);
    assert.equal(e().config.aproveitarHoras, 48);
  });

  test("a leitura pela linha de comando devolve o prazo que vale (fora de 12 a 168, o de fábrica)", async () => {
    m = await montar();
    e().config.aproveitarHoras = 500;
    assert.deepEqual((await m.agente.alvoPonte().aproveitar!({})).corpo, { ok: true, ligada: false, horas: 48 });
  });
});
