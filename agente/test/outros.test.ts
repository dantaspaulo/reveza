// Uso dos outros assistentes (0.30.0): a OpenAI pelas sessões do Codex e o Gemini pelas conversas do Antigravity.
// Sessões falsas numa pasta temporária, com o formato que os dois gravam (só os campos que o Reveza lê).
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ContadorOutros, locaisOutros } from "../src/registro/outros.js";
import { custoOutro } from "../src/registro/precos.js";
import { caminhos } from "../src/config.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { BancoFalso, NuvemFalsa, montar, type Montado } from "./falsos.js";

const T = 1_800_000_000; // 15/01/2027 08:00 UTC
const iso = (s: number) => new Date(s * 1000).toISOString();

function pasta(): { home: string; limpar: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reveza-outros-"));
  const home = path.join(dir, "home");
  fs.mkdirSync(home, { recursive: true });
  return { home, limpar: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// ------------------------------------------------------------------------------------------------ Codex

const contexto = (ts: number, modelo = "gpt-6.2-sol", cwd = "/Users/x/Code/projeto") =>
  JSON.stringify({ timestamp: iso(ts), type: "turn_context", payload: { model: modelo, cwd } });
const meta = (ts: number, cwd = "/Users/x/Code/projeto") =>
  JSON.stringify({ timestamp: iso(ts), type: "session_meta", payload: { id: "sessao", cwd, instructions: "texto longo" } });
/** Um evento de contagem: `total` é o acumulado da sessão; `ultimo`, o da resposta. */
function contagem(ts: number, total: number | null, ultimo: { ent?: number; cache?: number; sai?: number; escrita?: number } = {}) {
  const { ent = 1000, cache = 0, sai = 100, escrita = 0 } = ultimo;
  const info =
    total === null
      ? null
      : {
          total_token_usage: { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, total_tokens: total },
          last_token_usage: {
            input_tokens: ent,
            cached_input_tokens: cache,
            cache_write_input_tokens: escrita,
            output_tokens: sai,
            reasoning_output_tokens: 10,
            total_tokens: ent + sai,
          },
        };
  return JSON.stringify({ timestamp: iso(ts), type: "event_msg", payload: { type: "token_count", info } });
}

function sessaoCodex(home: string, nome: string, linhas: string[], fim = "\n"): string {
  const dir = path.join(home, ".codex", "sessions", "2027", "01", "15");
  fs.mkdirSync(dir, { recursive: true });
  const arq = path.join(dir, nome);
  fs.writeFileSync(arq, linhas.map((l) => l + fim).join(""));
  return arq;
}

// ------------------------------------------------------------------------------------------------ Antigravity

function passo(ts: number, indice: number | null, o: { modelo?: string | null; ent?: number; cache?: number; sai?: number } = {}) {
  const { modelo = "gemini-4-hydrogen-xhigh", ent = 2000, cache = 0, sai = 300 } = o;
  return JSON.stringify({
    ...(indice === null ? {} : { step_index: indice }),
    source: "MODEL",
    type: "PLANNER_RESPONSE",
    status: "DONE",
    created_at: iso(ts),
    ...(modelo === null ? {} : { model: modelo }),
    input_tokens: ent,
    cache_read_tokens: cache,
    output_tokens: sai,
    content: "resposta",
  });
}

function conversaGemini(raiz: string, conversa: string, linhas: string[], arquivo = "transcript_full.jsonl"): string {
  const dir = path.join(raiz, "brain", conversa, ".system_generated", "logs");
  fs.mkdirSync(dir, { recursive: true });
  const arq = path.join(dir, arquivo);
  fs.writeFileSync(arq, linhas.map((l) => l + "\n").join(""));
  return arq;
}

const novo = (home: string, agora = T + 7200) =>
  new ContadorOutros(path.join(home, ".reveza", "registro"), locaisOutros(caminhos(home, {}), "darwin"), () => agora);

const soma = (c: ContadorOutros, provedor?: string) => {
  const t = { msgs: 0, ent: 0, sai: 0, cw: 0, cl: 0, usd: 0 };
  for (const h of Object.values(c.e.horas)) {
    if (provedor && h.provedor !== provedor) continue;
    t.msgs += h.msgs;
    t.ent += h.ent;
    t.sai += h.sai;
    t.cw += h.cw;
    t.cl += h.cl;
    t.usd += h.usd;
  }
  return t;
};

describe("preço dos outros provedores", () => {
  test("gpt-6.2-sol: entrada, cache, escrita e saída pela tabela", () => {
    const { usd, estimado } = custoOutro("openai", "gpt-6.2-sol", { ent: 1e6, cl: 1e6, cw: 1e6, sai: 1e6 });
    assert.ok(Math.abs(usd - (2 + 0.1 + 2.5 + 10)) < 1e-9);
    assert.equal(estimado, false);
  });

  test("gpt-6.1-sol não cai no gpt-6-sol (o prefixo mais longo vence)", () => {
    assert.ok(Math.abs(custoOutro("openai", "gpt-6.1-sol", { ent: 0, cl: 1e6, cw: 0, sai: 0 }).usd - 0.1) < 1e-9);
    assert.ok(Math.abs(custoOutro("openai", "gpt-6-sol", { ent: 0, cl: 1e6, cw: 0, sai: 0 }).usd - 0.2) < 1e-9);
  });

  test("Gemini com o esforço no nome usa a família", () => {
    const { usd, estimado } = custoOutro("gemini", "gemini-4-hydrogen-xhigh", { ent: 1e6, cl: 1e6, cw: 0, sai: 1e6 });
    assert.ok(Math.abs(usd - (1.5 + 0.075 + 7.5)) < 1e-9);
    assert.equal(estimado, false);
  });

  test("modelo sem preço vale o padrão do provedor e sai como estimado", () => {
    const a = custoOutro("openai", "gpt-9-novo", { ent: 1e6, cl: 0, cw: 0, sai: 0 });
    assert.equal(a.estimado, true);
    assert.ok(Math.abs(a.usd - 2) < 1e-9);
    const b = custoOutro("gemini", "desconhecido", { ent: 1e6, cl: 0, cw: 0, sai: 0 });
    assert.equal(b.estimado, true);
    assert.ok(Math.abs(b.usd - 1.5) < 1e-9);
  });
});

describe("contagem do Codex (OpenAI)", () => {
  let p: ReturnType<typeof pasta> | null = null;
  afterEach(() => {
    p?.limpar();
    p = null;
  });

  test("conta cada resposta uma vez, com a entrada sem o cache, o modelo e o projeto da sessão", async () => {
    p = pasta();
    sessaoCodex(p.home, "rollout-a.jsonl", [
      meta(T),
      contexto(T),
      contagem(T + 1, null), // começo da sessão: ainda sem números
      contagem(T + 2, 1100, { ent: 1000, cache: 400, sai: 100 }),
      contagem(T + 3, 1100, { ent: 1000, cache: 400, sai: 100 }), // repetido: o mesmo acumulado
      contagem(T + 4, 2300, { ent: 1100, cache: 800, sai: 100 }),
    ]);
    const c = novo(p.home);
    assert.equal(await c.varrer(), true);
    assert.equal(c.completo, true);
    const t = soma(c, "openai");
    assert.equal(t.msgs, 2);
    assert.equal(t.ent, 600 + 300);
    assert.equal(t.cl, 400 + 800);
    assert.equal(t.sai, 200);
    const [h] = Object.values(c.e.horas);
    assert.equal(h!.modelo, "gpt-6.2-sol");
    assert.equal(h!.projeto, "projeto");
    assert.equal(h!.hora, T - (T % 3600));
    assert.ok(Math.abs(t.usd - (900 * 2 + 1200 * 0.1 + 200 * 10) / 1e6) < 1e-12);
  });

  test("a escrita de cache sai da entrada; número estranho não deixa a entrada negativa", async () => {
    p = pasta();
    sessaoCodex(p.home, "rollout-a.jsonl", [
      contexto(T),
      contagem(T + 1, 1000, { ent: 1000, cache: 300, escrita: 200, sai: 50 }),
      contagem(T + 2, 2000, { ent: 100, cache: 300, escrita: 0, sai: 50 }),
    ]);
    const c = novo(p.home);
    await c.varrer();
    const t = soma(c);
    assert.equal(t.cw, 200);
    assert.equal(t.ent, 500 + 0);
    assert.equal(t.cl, 600);
  });

  test("a troca de modelo no meio da sessão vale dali em diante", async () => {
    p = pasta();
    sessaoCodex(p.home, "rollout-a.jsonl", [
      contexto(T, "gpt-6.2-sol"),
      contagem(T + 1, 1100),
      contexto(T + 2, "gpt-6.3-astra"),
      contagem(T + 3, 2200),
    ]);
    const c = novo(p.home);
    await c.varrer();
    assert.deepEqual(Object.values(c.e.horas).map((h) => h.modelo).sort(), ["gpt-6.2-sol", "gpt-6.3-astra"]);
  });

  test("linha pela metade fica para a próxima volta", async () => {
    p = pasta();
    const arq = sessaoCodex(p.home, "rollout-a.jsonl", [contexto(T), contagem(T + 1, 1100)]);
    const cheia = contagem(T + 2, 2200);
    fs.appendFileSync(arq, cheia.slice(0, 40));
    const c = novo(p.home);
    await c.varrer();
    assert.equal(soma(c).msgs, 1);
    fs.appendFileSync(arq, cheia.slice(40) + "\n");
    await c.varrer();
    assert.equal(soma(c).msgs, 2);
  });

  test("sessão arquivada (o arquivo muda de pasta) não conta de novo", async () => {
    p = pasta();
    const arq = sessaoCodex(p.home, "rollout-a.jsonl", [contexto(T), contagem(T + 1, 1100), contagem(T + 2, 2200)]);
    const c = novo(p.home);
    await c.varrer();
    assert.equal(soma(c).msgs, 2);
    const arquivadas = path.join(p.home, ".codex", "archived_sessions");
    fs.mkdirSync(arquivadas, { recursive: true });
    fs.renameSync(arq, path.join(arquivadas, "rollout-a.jsonl"));
    await c.varrer();
    assert.equal(soma(c).msgs, 2);
    // e a sessão arquivada que ainda cresce (retomada) conta só o novo
    fs.appendFileSync(path.join(arquivadas, "rollout-a.jsonl"), contagem(T + 3, 3300) + "\n");
    await c.varrer();
    assert.equal(soma(c).msgs, 3);
  });

  test("arquivo reescrito menor é relido do começo sem contar de novo o que já contou", async () => {
    p = pasta();
    const arq = sessaoCodex(p.home, "rollout-a.jsonl", [contexto(T), contagem(T + 1, 1100), contagem(T + 2, 2200), contagem(T + 3, 3300)]);
    const c = novo(p.home);
    await c.varrer();
    fs.writeFileSync(arq, [contexto(T), contagem(T + 1, 1100), contagem(T + 4, 4400)].map((l) => l + "\n").join(""));
    await c.varrer();
    assert.equal(soma(c).msgs, 4);
  });

  test("CRLF (sessão gravada no Windows) conta igual", async () => {
    p = pasta();
    sessaoCodex(p.home, "rollout-a.jsonl", [contexto(T), contagem(T + 1, 1100), contagem(T + 2, 2200)], "\r\n");
    const c = novo(p.home);
    await c.varrer();
    assert.equal(soma(c).msgs, 2);
    assert.equal(Object.values(c.e.horas)[0]!.modelo, "gpt-6.2-sol");
  });

  test("CODEX_HOME muda a pasta lida", async () => {
    p = pasta();
    const outra = path.join(p.home, "codex-outro");
    const dir = path.join(outra, "sessions", "2027");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "rollout-a.jsonl"), [contexto(T), contagem(T + 1, 1100)].map((l) => l + "\n").join(""));
    const c = new ContadorOutros(path.join(p.home, ".reveza", "registro"), locaisOutros(caminhos(p.home, { CODEX_HOME: outra }), "linux"), () => T + 7200);
    await c.varrer();
    assert.equal(soma(c).msgs, 1);
  });
});

describe("contagem do Antigravity (Gemini)", () => {
  let p: ReturnType<typeof pasta> | null = null;
  afterEach(() => {
    p?.limpar();
    p = null;
  });

  test("conta os passos do transcript_full e ignora a cópia resumida", async () => {
    p = pasta();
    const raiz = path.join(p.home, ".gemini", "antigravity-acp");
    conversaGemini(raiz, "c1", [passo(T, 1, { ent: 2000, cache: 0, sai: 300 }), passo(T + 5, 5, { ent: 100, cache: 2000, sai: 200 })]);
    conversaGemini(raiz, "c1", [passo(T, 1), passo(T + 5, 5)], "transcript.jsonl");
    const c = novo(p.home);
    await c.varrer();
    const t = soma(c, "gemini");
    assert.equal(t.msgs, 2);
    assert.equal(t.ent, 2100);
    assert.equal(t.cl, 2000);
    assert.equal(t.sai, 500);
    assert.equal(t.cw, 0);
    assert.equal(Object.values(c.e.horas)[0]!.modelo, "gemini-4-hydrogen-xhigh");
    assert.equal(Object.values(c.e.horas)[0]!.projeto, "");
  });

  test("passo relido (arquivo reescrito) não conta de novo; passo sem modelo usa o último da conversa", async () => {
    p = pasta();
    const raiz = path.join(p.home, ".gemini", "antigravity-acp");
    const arq = conversaGemini(raiz, "c1", [passo(T, 1), passo(T + 1, 2)]);
    const c = novo(p.home);
    await c.varrer();
    fs.writeFileSync(arq, [passo(T, 1), passo(T + 1, 2), passo(T + 2, 3, { modelo: null })].map((l) => l + "\n").join("").slice(0, 10) + "\n");
    await c.varrer();
    fs.writeFileSync(arq, [passo(T, 1), passo(T + 1, 2), passo(T + 2, 3, { modelo: null })].map((l) => l + "\n").join(""));
    await c.varrer();
    assert.equal(soma(c).msgs, 3);
    assert.deepEqual([...new Set(Object.values(c.e.horas).map((h) => h.modelo))], ["gemini-4-hydrogen-xhigh"]);
  });

  test("passo sem número de ordem não conta (não dá para saber se já contou)", async () => {
    p = pasta();
    conversaGemini(path.join(p.home, ".gemini", "antigravity-acp"), "c1", [passo(T, null), passo(T + 1, 2)]);
    const c = novo(p.home);
    await c.varrer();
    assert.equal(soma(c).msgs, 1);
  });

  test("as contas do OpenBot no Mac entram; fora do Mac, não procura lá", async () => {
    p = pasta();
    const conta = path.join(p.home, "Library", "Application Support", "OpenBot", "provider-accounts", "a1", "antigravity-acp");
    conversaGemini(conta, "c1", [passo(T, 1)]);
    const mac = novo(p.home);
    await mac.varrer();
    assert.equal(soma(mac).msgs, 1);
    const linux = new ContadorOutros(path.join(p.home, ".reveza", "registro-linux"), locaisOutros(caminhos(p.home, {}), "linux"), () => T + 7200);
    await linux.varrer();
    assert.equal(soma(linux).msgs, 0);
  });
});

describe("estado, envio e limites", () => {
  let p: ReturnType<typeof pasta> | null = null;
  afterEach(() => {
    p?.limpar();
    p = null;
  });

  test("sem Codex nem Antigravity no computador: termina a volta sem nada", async () => {
    p = pasta();
    const c = novo(p.home);
    assert.equal(await c.varrer(), true);
    assert.equal(c.completo, true);
    assert.equal(c.paraNuvem().linhas.length, 0);
  });

  test("nunca lê as conversas do Claude", async () => {
    p = pasta();
    const claude = path.join(p.home, ".claude", "projects", "-x");
    fs.mkdirSync(claude, { recursive: true });
    fs.writeFileSync(path.join(claude, "rollout-a.jsonl"), [contexto(T), contagem(T + 1, 1100)].map((l) => l + "\n").join(""));
    fs.writeFileSync(path.join(claude, "transcript_full.jsonl"), passo(T, 1) + "\n");
    const c = novo(p.home);
    await c.varrer();
    assert.equal(soma(c).msgs, 0);
  });

  test("religado, continua de onde parou sem contar de novo", async () => {
    p = pasta();
    const arq = sessaoCodex(p.home, "rollout-a.jsonl", [contexto(T), contagem(T + 1, 1100)]);
    const a = novo(p.home);
    await a.varrer();
    a.salvar();
    fs.appendFileSync(arq, contagem(T + 2, 2200) + "\n");
    const b = novo(p.home);
    assert.equal(b.completo, false, "até a primeira volta inteira, nada vai à nuvem");
    await b.varrer();
    assert.equal(soma(b).msgs, 2);
  });

  test("manda o valor inteiro de cada hora, e só o que mudou desde o último envio", async () => {
    p = pasta();
    const arq = sessaoCodex(p.home, "rollout-a.jsonl", [contexto(T), contagem(T + 1, 1100), contagem(T + 3700, 2200)]);
    const c = novo(p.home);
    await c.varrer();
    const lote = c.paraNuvem();
    assert.equal(lote.linhas.length, 2);
    const l = lote.linhas.find((x) => x.hora === iso(T - (T % 3600)))!;
    assert.deepEqual(
      { ...l, usd: undefined },
      { hora: iso(T - (T % 3600)), provedor: "openai", projeto: "projeto", pasta: "", modelo: "gpt-6.2-sol", respostas: 1, entrada: 1000, saida: 100, cache_escrita: 0, cache_leitura: 0, usd: undefined },
    );
    c.confirmarEnvio(lote.chaves);
    assert.equal(c.paraNuvem().linhas.length, 0);
    fs.appendFileSync(arq, contagem(T + 2, 3300) + "\n");
    await c.varrer();
    const depois = c.paraNuvem();
    assert.equal(depois.linhas.length, 1);
    assert.equal(depois.linhas[0]!.respostas, 2, "a hora vai com o total dela, não com a diferença");
  });

  test("lote de no máximo 500 linhas; o resto vai na próxima", async () => {
    p = pasta();
    const linhas = [contexto(T)];
    for (let i = 1; i <= 600; i++) linhas.push(contagem(T - i * 3600, i * 1000));
    sessaoCodex(p.home, "rollout-a.jsonl", linhas);
    const c = novo(p.home);
    await c.varrer();
    const a = c.paraNuvem();
    assert.equal(a.linhas.length, 500);
    c.confirmarEnvio(a.chaves);
    assert.equal(c.paraNuvem().linhas.length, 100);
  });

  test("hora de mais de 400 dias sai do registro ao gravar", async () => {
    p = pasta();
    sessaoCodex(p.home, "rollout-a.jsonl", [contexto(T), contagem(T - 401 * 86400, 1100), contagem(T, 2200)]);
    const c = novo(p.home, T);
    await c.varrer();
    c.salvar();
    assert.equal(Object.keys(c.e.horas).length, 1);
    assert.equal(c.paraNuvem().linhas.length, 1);
  });

  test("o orçamento de tempo para a volta e a próxima continua", async () => {
    p = pasta();
    for (let i = 0; i < 5; i++) sessaoCodex(p.home, `rollout-${i}.jsonl`, [contexto(T), contagem(T + 1, 1100)]);
    const c = novo(p.home);
    const agora = Date.now;
    let n = 0;
    Date.now = () => agora() + n++ * 1000;
    try {
      assert.equal(await c.varrer(1), false);
    } finally {
      Date.now = agora;
    }
    assert.equal(c.completo, false);
    await c.varrer();
    assert.equal(soma(c).msgs, 5);
  });
});

describe("agente: o uso dos outros vai à nuvem", () => {
  let m: Montado | null = null;
  afterEach(() => {
    m?.limpar();
    m = null;
  });

  function codexNoHome(m: Montado) {
    const dir = path.join(m.c.home, ".codex", "sessions", "2027");
    fs.mkdirSync(dir, { recursive: true });
    const agora = m.relogio.agora();
    fs.writeFileSync(path.join(dir, "rollout-a.jsonl"), [contexto(agora - 60), contagem(agora - 30, 1100)].map((l) => l + "\n").join(""));
  }

  test("depois da volta inteira, manda as linhas pela função nova", async () => {
    const banco = new BancoFalso();
    m = await montar({ nuvem: new NuvemFalsa(banco) });
    codexNoHome(m);
    await m.agente.registro();
    assert.equal(banco.usoProvedores.size, 1);
    const [l] = [...banco.usoProvedores.values()];
    assert.equal(l!.provedor, "openai");
    assert.equal(l!.respostas, 1);
  });

  test("nuvem de antes (sem a função): espera 1 h, guarda o pendente e o Claude segue", async () => {
    const banco = new BancoFalso();
    banco.semUsoProvedores = true;
    const nuvem = new NuvemFalsa(banco);
    m = await montar({ nuvem });
    codexNoHome(m);
    await m.agente.registro();
    await m.agente.registro();
    const tentativas = () => banco.chamadas.filter((c) => c.fn === "relatarUsoProvedores").length;
    assert.equal(tentativas(), 1, "não tenta de novo antes de 1 h");
    assert.ok(!m.log.linhas.some((l) => /registro de uso:/.test(l)), "a falta da função não é erro");
    banco.semUsoProvedores = false;
    await m.relogio.avancar(3_601_000);
    await m.agente.registro();
    assert.equal(tentativas(), 2);
    assert.equal(banco.usoProvedores.size, 1, "o que ficou pendente foi na volta seguinte");
  });

  test("erro de rede no envio dos outros não segura o do Claude", async () => {
    const banco = new BancoFalso();
    const nuvem = new NuvemFalsa(banco);
    const original = nuvem.relatarUsoProvedores.bind(nuvem);
    nuvem.relatarUsoProvedores = async () => {
      throw new ErroNuvem("fetch failed", true);
    };
    m = await montar({ nuvem });
    codexNoHome(m);
    const proj = path.join(m.c.projetos, "-x");
    fs.mkdirSync(proj, { recursive: true });
    const ts = m.relogio.agora() - 30;
    fs.writeFileSync(
      path.join(proj, "s1.jsonl"),
      JSON.stringify({ type: "assistant", sessionId: "s1", cwd: "/x", timestamp: iso(ts), message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: 1 } } }) + "\n",
    );
    await m.agente.registro();
    assert.equal(banco.tokens.size, 1);
    nuvem.relatarUsoProvedores = original;
    await m.agente.registro();
    assert.equal(banco.usoProvedores.size, 1);
  });
});
