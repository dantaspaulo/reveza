// Prioridade por projeto (0.22.4): com as contas curtas, a sessão de projeto baixa espera primeiro, a normal segue a regra
// das críticas e a alta nunca espera por essa regra. Nenhum projeto diferente de normal: a ponte responde como antes.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { marcarCritica } from "../src/criticas.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { consultaDaAtiva, criarPonte, cabecalhosDaPonte } from "../src/ponte.js";
import {
  classificadorDePrioridade,
  esperaPorPrioridade,
  gatilhoPrioridade,
  GATILHO_PRIORIDADE_PADRAO,
  prioridadeValida,
} from "../src/prioridade.js";
import { EMPRESAS_LER_S, type AgentePasta } from "../src/trilhas.js";
import { ativaEm, BancoFalso, contaEstacionada, montar, NuvemFalsa, OpenBotFalso, type Montado } from "./falsos.js";

const P1 = "11111111-2222-4333-8444-555555555555";
const P2 = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const P3 = "99999999-8888-4777-8666-555555555555";

describe("prioridade: a regra de quem espera", () => {
  // folga abaixo de x: a menor conta está em `menor`
  const com = (menor: number, o: Partial<Parameters<typeof esperaPorPrioridade>[1]> = {}) => ({
    criticas: false,
    gatilhoCriticas: 90,
    gatilhoPrioridade: 75,
    folgaAbaixo: (g: number) => menor < g,
    marcada: false,
    ...o,
  });

  test("normal é a regra das críticas de hoje", () => {
    assert.equal(esperaPorPrioridade("normal", com(95)), null, "críticas desligada: nada a dizer");
    assert.deepEqual(esperaPorPrioridade("normal", com(95, { criticas: true })), { segurar: true, gatilho: 90, motivo: "criticas" });
    assert.deepEqual(esperaPorPrioridade("normal", com(80, { criticas: true })), { segurar: false, gatilho: 90, motivo: "criticas" });
  });

  test("alta nunca espera, nem com as críticas ligadas e sem folga", () => {
    assert.deepEqual(esperaPorPrioridade("alta", com(99, { criticas: true })), { segurar: false, gatilho: 90, motivo: "criticas" });
    assert.equal(esperaPorPrioridade("alta", com(99)), null);
  });

  test("baixa com as críticas desligadas: espera sem folga abaixo de B; com folga, nada a dizer", () => {
    assert.deepEqual(esperaPorPrioridade("baixa", com(80)), { segurar: true, gatilho: 75, motivo: "prioridade" });
    assert.deepEqual(esperaPorPrioridade("baixa", com(75)), { segurar: true, gatilho: 75, motivo: "prioridade" }, "no gatilho já espera");
    assert.equal(esperaPorPrioridade("baixa", com(74)), null);
  });

  test("baixa com B maior que G: espera sempre que a normal espera", () => {
    const o = { criticas: true, gatilhoCriticas: 75, gatilhoPrioridade: 95 };
    assert.deepEqual(esperaPorPrioridade("baixa", com(80, o)), { segurar: true, gatilho: 75, motivo: "criticas" });
    assert.deepEqual(esperaPorPrioridade("baixa", com(96, o)), { segurar: true, gatilho: 95, motivo: "prioridade" });
    assert.deepEqual(esperaPorPrioridade("baixa", com(10, o)), { segurar: false, gatilho: 75, motivo: "criticas" });
  });

  test("a marca de crítica da sessão vence o projeto", () => {
    assert.equal(esperaPorPrioridade("baixa", com(99, { marcada: true }))?.segurar, false);
    assert.equal(esperaPorPrioridade("baixa", com(99, { marcada: true, criticas: true }))?.segurar, false);
    assert.equal(esperaPorPrioridade("normal", com(99, { marcada: true, criticas: true }))?.segurar, false);
    // baixa em que só a regra das críticas segura (B maior que G)
    const o = { criticas: true, gatilhoCriticas: 75, gatilhoPrioridade: 95, marcada: true };
    assert.deepEqual(esperaPorPrioridade("baixa", com(80, o)), { segurar: false, gatilho: 75, motivo: "criticas" });
  });

  test("o gatilho B: inteiro de 30 a 95; o resto vale 75", () => {
    assert.equal(GATILHO_PRIORIDADE_PADRAO, 75);
    for (const v of [30, 60, 95]) assert.equal(gatilhoPrioridade(v), v);
    for (const v of [undefined, null, "80", 80.5, 29, 96, Number.NaN, Infinity, true]) assert.equal(gatilhoPrioridade(v), 75, String(v));
  });

  test("prioridade válida só da lista", () => {
    assert.equal(prioridadeValida("baixa"), "baixa");
    assert.equal(prioridadeValida("Baixa"), null);
    assert.equal(prioridadeValida(null), null);
  });
});

describe("prioridade: de qual projeto é a pasta", () => {
  const proj = (id: string, prioridade: "alta" | "normal" | "baixa") => ({ id, nome: id.slice(0, 4), prioridade });

  test("a regra mais específica vence, mesmo de projeto normal", () => {
    const c = classificadorDePrioridade(
      {
        projetos: [proj(P1, "baixa"), proj(P2, "normal")],
        regras: [
          { tipo: "pasta", padrao: "~/teste", empresa: P1 },
          { tipo: "pasta", padrao: "~/teste/cliente", empresa: P2 },
        ],
      },
      [],
    );
    assert.equal(c("~/teste/x"), "baixa");
    assert.equal(c("~/teste/cliente/y"), "normal");
    assert.equal(c("~/outra"), "normal", "sem regra: normal");
  });

  test("Windows: letra de disco e barra invertida", () => {
    const c = classificadorDePrioridade({ projetos: [proj(P1, "baixa")], regras: [{ tipo: "pasta", padrao: "C:\\Users\\a\\rotinas", empresa: P1 }] }, []);
    assert.equal(c("C:\\Users\\a\\rotinas\\x"), "baixa");
    assert.equal(c("c:/users/a/rotinas"), "baixa");
    assert.equal(c("C:\\Users\\a\\rotinas-2"), "normal");
  });

  test("conversa incerta (a pasta do OpenBot do agente não se sabe) vale normal", () => {
    const agentes: AgentePasta[] = [{ pasta: "~/OpenBot/Agents/a1", nome: "Agente", titulo: "Exemplo", secoes: null }];
    const lista = {
      projetos: [proj(P1, "baixa"), proj(P2, "alta")],
      regras: [
        { tipo: "titulo" as const, padrao: "Exemplo", empresa: P1 },
        { tipo: "secao" as const, padrao: "s-1", empresa: P2 },
      ],
    };
    assert.equal(classificadorDePrioridade(lista, agentes)("~/OpenBot/Agents/a1"), "normal");
    const sabida: AgentePasta[] = [{ ...agentes[0]!, secoes: [] }];
    assert.equal(classificadorDePrioridade(lista, sabida)("~/OpenBot/Agents/a1"), "baixa", "sabida e sem a pasta: vale o título");
  });

  test("regra de projeto fora da lista não conta", () => {
    const c = classificadorDePrioridade({ projetos: [proj(P1, "baixa")], regras: [{ tipo: "pasta", padrao: "~/x", empresa: P3 }] }, []);
    assert.equal(c("~/x/y"), "normal");
  });
});

describe("prioridade: a consulta da ponte", () => {
  test("sessão e caminho válidos; o resto não é consulta", () => {
    const q = (s: string) => consultaDaAtiva(`/api/ativa?${s}`);
    assert.deepEqual(q("sessao=abc-123&cwd=%2Fhome%2Fx"), { sessao: "abc-123", cwd: "/home/x" });
    assert.deepEqual(q(`sessao=abc-123&cwd=${encodeURIComponent("C:\\Users\\x")}`), { sessao: "abc-123", cwd: "C:\\Users\\x" });
    assert.equal(consultaDaAtiva("/api/ativa"), null);
    assert.equal(q("cwd=%2Fx"), null, "sem sessão");
    assert.equal(q("sessao=..%2Fetc&cwd=%2Fx"), null, "sessão fora do formato");
    assert.equal(q("sessao=abc-123&cwd=relativa"), null, "caminho relativo");
    assert.equal(q("sessao=abc-123&cwd="), null, "caminho vazio");
    assert.equal(q(`sessao=abc-123&cwd=%2F${"a".repeat(4096)}`), null, "caminho longo demais");
    assert.equal(q("sessao=abc-123&cwd=%2Fx%0Ay"), null, "caractere de controle");
    assert.equal(q("sessao=abc-123&cwd=%2Fx%E0%A4%A"), null, "codificação quebrada");
  });

  test("a ponte confere a prova sem a consulta e passa a consulta adiante; sem ela, como antes", async () => {
    const chave = "a".repeat(64);
    const recebidas: unknown[] = [];
    const alvo = { ativa: (c?: unknown) => (recebidas.push(c ?? null), { ok: true }) } as unknown as Parameters<typeof criarPonte>[0];
    const srv = criarPonte(alvo, 0, chave);
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const porta = (srv.address() as { port: number }).port;
    // o Host precisa ter a porta certa
    const s2 = criarPonte(alvo, porta, chave);
    srv.close();
    await new Promise<void>((ok) => s2.listen(porta, "127.0.0.1", ok));
    try {
      const pedir = async (url: string) => {
        const r = await fetch(`http://127.0.0.1:${porta}${url}`, { headers: { "X-Reveza": "1", ...cabecalhosDaPonte(chave, "GET", "/api/ativa") } });
        return r.status;
      };
      assert.equal(await pedir("/api/ativa?sessao=abc-123&cwd=%2Fhome%2Fx"), 200);
      assert.equal(await pedir("/api/ativa?sessao=..&cwd=x"), 200, "consulta inválida não vira 400");
      assert.equal(await pedir("/api/ativa"), 200);
      assert.deepEqual(recebidas, [{ sessao: "abc-123", cwd: "/home/x" }, null, null]);
    } finally {
      s2.close();
      s2.closeAllConnections();
    }
  });

  test("um erro do alvo na leitura vira 500 e a ponte segue de pé", async () => {
    let falhar = true;
    const alvo = {
      ativa: () => {
        if (falhar) throw new TypeError("defeito de teste");
        return { ok: true };
      },
      estado: () => {
        throw new TypeError("defeito de teste");
      },
    } as unknown as Parameters<typeof criarPonte>[0];
    const srv = criarPonte(alvo, 0, null);
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const porta = (srv.address() as { port: number }).port;
    const s2 = criarPonte(alvo, porta, null);
    srv.close();
    await new Promise<void>((ok) => s2.listen(porta, "127.0.0.1", ok));
    try {
      // com prazo: sem a proteção, a exceção derruba o tratador e a pergunta fica sem resposta
      const pedir = async (url: string) =>
        (await fetch(`http://127.0.0.1:${porta}${url}`, { headers: { "X-Reveza": "1" }, signal: AbortSignal.timeout(3000) })).status;
      assert.equal(await pedir("/api/ativa?sessao=abc-123&cwd=%2Fhome%2Fx"), 500);
      assert.equal(await pedir("/api/estado"), 500);
      falhar = false;
      assert.equal(await pedir("/api/ativa"), 200, "a ponte segue respondendo");
    } finally {
      s2.close();
      s2.closeAllConnections();
    }
  });
});

let m: Montado;
let banco: BancoFalso;
afterEach(() => m?.limpar());
const agora = () => m.relogio.agora();
const e = () => m.agente.estado;
const fns = (fn: string) => banco.chamadas.filter((c) => c.fn === fn);

async function preparar(openbot?: OpenBotFalso) {
  banco = new BancoFalso();
  m = await montar({ nuvem: new NuvemFalsa(banco, "pc-1"), ...(openbot ? { openbot } : {}) });
  banco.agora = () => m.relogio.agora();
}

/** As contas: a em uso em `a`% e outra parada em `b`%. */
async function contas(a: number, b: number) {
  await ativaEm(m, "A", a);
  contaEstacionada(m, "B", b);
}

const ativa = (sessao: string, cwd: string) => m.agente.alvoPonte().ativa({ sessao, cwd }) as Record<string, unknown>;

describe("prioridade no agente", () => {
  test("lista vazia: a resposta é a de hoje, byte a byte", async () => {
    await preparar();
    await contas(99, 98);
    Object.assign(e().config, { criticas: true, criticasGatilho: 90 });
    await m.agente.prioridades!.ler(true);
    const cwd = path.join(m.c.home, "teste", "x");
    assert.equal(JSON.stringify(ativa("abc-123", cwd)), JSON.stringify(m.agente.alvoPonte().ativa()));
    assert.equal(fns("prioridades").length, 1);
  });

  test("projeto baixa espera sem folga abaixo de B; a pasta de fora segue; a marca de crítica vence", async () => {
    await preparar();
    await contas(80, 85);
    banco.prioridades = { projetos: [{ id: P1, nome: "Testes", prioridade: "baixa" }], regras: [{ tipo: "pasta", padrao: "~/teste", empresa: P1 }] };
    await m.agente.prioridades!.ler(true);
    const dentro = path.join(m.c.home, "teste", "x");
    assert.deepEqual(ativa("abc-123", dentro).criticas, { segurar: true, gatilho: 75, motivo: "prioridade" });
    assert.equal(ativa("abc-123", path.join(m.c.home, "outra")).criticas, undefined, "normal com as críticas desligadas: como hoje");
    marcarCritica(e(), "abc-123", true, agora());
    assert.equal((ativa("abc-123", dentro).criticas as { segurar: boolean }).segurar, false);
    // uma conta com folga: a baixa volta
    contaEstacionada(m, "C", 40);
    assert.equal(ativa("xyz-999", dentro).criticas, undefined);
  });

  test("o /api/estado mostra a espera pela prioridade, e só com projeto baixa neste computador (0.31.0)", async () => {
    await preparar();
    await contas(80, 85);
    const publico = () => m.agente.publico().prioridade;
    assert.equal("prioridade" in m.agente.publico(), false, "sem lista: o de antes");
    banco.prioridades = { projetos: [{ id: P1, nome: "Cliente", prioridade: "alta" }], regras: [{ tipo: "pasta", padrao: "~/cliente", empresa: P1 }] };
    await m.agente.prioridades!.ler(true);
    assert.equal(publico(), undefined, "só alta: ninguém espera pela prioridade");
    banco.prioridades = { projetos: [{ id: P1, nome: "Testes", prioridade: "baixa" }], regras: [{ tipo: "pasta", padrao: "~/teste", empresa: P1 }] };
    await m.agente.prioridades!.ler(true);
    assert.deepEqual(publico(), { segurar: true, gatilho: 75 });
    e().config.prioridadeGatilho = 82;
    assert.deepEqual(publico(), { segurar: false, gatilho: 82 }, "a conta em 80% está abaixo do gatilho novo");
  });

  test("alta segue com as críticas ligadas e sem folga; a normal espera", async () => {
    await preparar();
    await contas(95, 96);
    banco.prioridades = { projetos: [{ id: P1, nome: "Cliente", prioridade: "alta" }], regras: [{ tipo: "pasta", padrao: "~/cliente", empresa: P1 }] };
    await m.agente.prioridades!.ler(true);
    Object.assign(e().config, { criticas: true, criticasGatilho: 90 });
    assert.equal((ativa("abc-123", path.join(m.c.home, "cliente")).criticas as { segurar: boolean }).segurar, false);
    assert.equal((ativa("abc-123", path.join(m.c.home, "outra")).criticas as { segurar: boolean }).segurar, true);
  });

  test("sem nenhuma conta conhecida, ninguém espera", async () => {
    await preparar();
    banco.prioridades = { projetos: [{ id: P1, nome: "Testes", prioridade: "baixa" }], regras: [{ tipo: "pasta", padrao: "~/teste", empresa: P1 }] };
    await m.agente.prioridades!.ler(true);
    assert.equal(ativa("abc-123", path.join(m.c.home, "teste")).criticas, undefined);
  });

  test("nuvem sem a função: lista vazia, um registro, sem nova chamada antes da próxima leitura", async () => {
    await preparar();
    await contas(99, 99);
    banco.prioridadesErro = new ErroNuvem("Could not find the function public.agente_prioridades", false, "PGRST202");
    await m.agente.prioridades!.ler();
    await m.agente.prioridades!.ler();
    assert.equal(fns("prioridades").length, 1);
    assert.equal(m.agente.prioridades!.vazia(), true);
    await m.relogio.dormir((EMPRESAS_LER_S + 1) * 1000);
    await m.agente.prioridades!.ler();
    assert.equal(fns("prioridades").length, 2);
    assert.equal(m.log.linhas.filter((l) => /prioridade/i.test(l)).length, 1, "o aviso da nuvem antiga sai uma vez");
  });

  test("a nuvem perdeu a função (voltou a uma versão antiga): a lista que havia sai", async () => {
    await preparar();
    await contas(80, 85);
    banco.prioridades = { projetos: [{ id: P1, nome: "Testes", prioridade: "baixa" }], regras: [{ tipo: "pasta", padrao: "~/teste", empresa: P1 }] };
    await m.agente.prioridades!.ler(true);
    assert.equal(m.agente.prioridades!.vazia(), false);
    banco.prioridadesErro = new ErroNuvem("function public.agente_prioridades() does not exist", false, "42883");
    await m.relogio.dormir((EMPRESAS_LER_S + 1) * 1000);
    await m.agente.prioridades!.ler();
    assert.equal(m.agente.prioridades!.vazia(), true);
    assert.equal(ativa("abc-123", path.join(m.c.home, "teste")).criticas, undefined);
  });

  test("nuvem fora do ar: vale a última lista boa; a lista nova muda a resposta", async () => {
    await preparar();
    await contas(80, 85);
    banco.prioridades = { projetos: [{ id: P1, nome: "Testes", prioridade: "baixa" }], regras: [{ tipo: "pasta", padrao: "~/teste", empresa: P1 }] };
    await m.agente.prioridades!.ler(true);
    const dentro = path.join(m.c.home, "teste");
    banco.foraDoAr = true;
    await m.relogio.dormir((EMPRESAS_LER_S + 1) * 1000);
    await m.agente.prioridades!.ler();
    assert.equal((ativa("abc-123", dentro).criticas as { segurar: boolean }).segurar, true);
    banco.foraDoAr = false;
    banco.prioridades = { projetos: [{ id: P1, nome: "Testes", prioridade: "normal" }, { id: P2, nome: "Outro", prioridade: "alta" }], regras: [] };
    await m.relogio.dormir((EMPRESAS_LER_S + 1) * 1000);
    await m.agente.prioridades!.ler();
    assert.equal(ativa("abc-123", dentro).criticas, undefined);
  });

  test("a busca lê a lista com a nuvem", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    assert.equal(fns("prioridades").length, 1);
    await m.agente.busca();
    assert.equal(fns("prioridades").length, 1, "a busca seguinte, antes de um minuto, não chama de novo");
  });

  test("a chamada presa na nuvem não prende a busca; passado o teto, a leitura seguinte não espera por ela", async () => {
    await preparar();
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    let chamadas = 0;
    (m.agente.prioridades as unknown as { d: { nuvem: () => unknown } }).d.nuvem = () => ({
      prioridades: () => (chamadas++, new Promise(() => undefined)),
    });
    await m.agente.busca();
    await m.agente.prioridades!.ler(true);
    assert.equal(chamadas, 1, "com uma em voo e dentro do teto, não começa outra");
    await m.relogio.dormir((2 * EMPRESAS_LER_S + 1) * 1000);
    void m.agente.prioridades!.ler();
    assert.equal(chamadas, 2, "passado o teto, a presa deixa de segurar a leitura");
  });

  test("a resposta atrasada de uma leitura abandonada não troca a lista mais nova", async () => {
    await preparar();
    await contas(80, 85);
    let soltarVelha: (r: unknown) => void = () => undefined;
    const baixa = { projetos: [{ id: P1, nome: "Testes", prioridade: "baixa" }], regras: [{ tipo: "pasta", padrao: "~/teste", empresa: P1 }] };
    const respostas: Array<() => Promise<unknown>> = [
      () => new Promise((ok) => (soltarVelha = ok)),
      () => Promise.resolve({ projetos: [], regras: [] }),
    ];
    (m.agente.prioridades as unknown as { d: { nuvem: () => unknown } }).d.nuvem = () => ({ prioridades: () => respostas.shift()!() });
    void m.agente.prioridades!.ler(true);
    await m.relogio.dormir((2 * EMPRESAS_LER_S + 1) * 1000);
    await m.agente.prioridades!.ler();
    soltarVelha(baixa);
    await new Promise((ok) => setImmediate(ok));
    assert.equal(m.agente.prioridades!.vazia(), true, "a velha chegou depois e ficou de fora");
  });

  test("um erro ao montar a espera da sessão responde como antes, com um registro", async () => {
    await preparar();
    await contas(99, 98);
    Object.assign(e().config, { criticas: true, criticasGatilho: 90 });
    banco.prioridades = { projetos: [{ id: P1, nome: "Testes", prioridade: "baixa" }], regras: [{ tipo: "pasta", padrao: "~/teste", empresa: P1 }] };
    await m.agente.prioridades!.ler(true);
    (m.agente.prioridades as unknown as { de: () => never }).de = () => {
      throw new TypeError("defeito de teste");
    };
    const cwd = path.join(m.c.home, "teste", "x");
    assert.equal(JSON.stringify(ativa("abc-123", cwd)), JSON.stringify(m.agente.alvoPonte().ativa()));
    ativa("abc-123", cwd);
    assert.equal(m.log.linhas.filter((l) => /defeito de teste/.test(l)).length, 1, "o erro registra uma vez");
  });

  test("sem nuvem, nada muda", async () => {
    m = await montar();
    await contas(99, 99);
    assert.equal(m.agente.prioridades, null);
    assert.equal(JSON.stringify(m.agente.alvoPonte().ativa({ sessao: "abc-123", cwd: path.join(m.c.home, "x") })), JSON.stringify(m.agente.alvoPonte().ativa()));
  });

  test("o gatilho B vem da nuvem; ausente ou inválido vale 75", async () => {
    m = await montar();
    m.agente.aplicarConfig({ prioridade_gatilho: 60 });
    assert.equal(e().config.prioridadeGatilho, 60);
    m.agente.aplicarConfig({ prioridade_gatilho: "80" });
    assert.equal(e().config.prioridadeGatilho, 75);
    m.agente.aplicarConfig({ prioridade_gatilho: 60 });
    m.agente.aplicarConfig({});
    assert.equal(e().config.prioridadeGatilho, 75);
  });

  test("evento da espera da baixa: uma vez por mudança, só com projeto baixa aqui", async () => {
    await preparar();
    await ativaEm(m, "A", 90);
    const b = contaEstacionada(m, "B", 50);
    const doTipo = (v: string) => e().eventos.filter((x) => x.dados?.prioridade === v).length;
    // sem projeto baixa: nada, mesmo sem folga
    e().contas[b]!.janelas = [{ tipo: "five_hour", pct: 99, resetEm: agora() + 3600 }];
    m.agente.vigiarPrioridade(agora());
    assert.equal(doTipo("segurando"), 0);
    banco.prioridades = { projetos: [{ id: P1, nome: "Testes", prioridade: "baixa" }], regras: [] };
    await m.agente.prioridades!.ler(true);
    m.agente.vigiarPrioridade(agora());
    m.agente.vigiarPrioridade(agora());
    assert.equal(doTipo("segurando"), 1);
    e().contas[b]!.janelas = [{ tipo: "five_hour", pct: 10, resetEm: agora() + 3600 }];
    m.agente.vigiarPrioridade(agora());
    m.agente.vigiarPrioridade(agora());
    assert.equal(doTipo("liberadas"), 1);
  });
});
