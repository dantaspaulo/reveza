// A conta à vista (0.24.0, itens 15 e 16): o retrato que o app da barra do Mac lê, a gravação dele e o comando
// `reveza barra`. Tudo com pastas temporárias e executor falso: nada compila nem carrega no launchd de verdade.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  retratoDaBarra,
  GravadorBarra,
  BARRA_VIDA_S,
  BARRA_FORMATO,
  ligarBarra,
  desligarBarra,
  estadoDaBarra,
  avisoDaVersaoDaBarra,
  BARRA_ROTULO,
  type FonteRetrato,
} from "../src/barra.js";
import { ExecutorFalso, montar, pastaTemporaria, T0, type Montado } from "./falsos.js";
import { LogMemoria } from "../src/util/log.js";

let tmp: ReturnType<typeof pastaTemporaria> | null = null;
let m: Montado | null = null;
afterEach(() => {
  m?.limpar();
  m = null;
  tmp?.limpar();
  tmp = null;
});

function fonte(extra: Partial<FonteRetrato> = {}): FonteRetrato {
  return {
    versao: "0.24.0",
    agora: T0,
    contas: [
      { email: "a@exemplo.com", estado: "ativa", janelas: [{ tipo: "five_hour", pct: 62, resetEm: T0 + 3600 }, { tipo: "seven_day", pct: 40, resetEm: T0 + 86400 * 3 }] },
      { email: "b@exemplo.com", estado: "livre", janelas: [{ tipo: "five_hour", pct: 80, resetEm: T0 - 10 }] },
      { email: "c@exemplo.com", estado: "precisa_login", janelas: [] },
    ],
    agentes: null,
    contaDaPasta: () => null,
    alerta: null,
    ...extra,
  };
}

describe("retrato da barra", () => {
  test("B4: só nome, situação e %; a conta em uso à parte; a janela que já renovou mostra 0", () => {
    const r = retratoDaBarra(fonte());
    assert.equal(r.formato, BARRA_FORMATO);
    assert.equal(r.em, T0);
    assert.equal(r.versao, "0.24.0");
    assert.deepEqual(r.emUso, { nome: "a@exemplo.com", situacao: "ativa", cincoHoras: 62, semana: 40, renova5h: T0 + 3600 });
    assert.deepEqual(r.contas[1], { nome: "b@exemplo.com", situacao: "livre", cincoHoras: 0, semana: null, renova5h: null });
    assert.deepEqual(r.contas[2], { nome: "c@exemplo.com", situacao: "precisa_login", cincoHoras: null, semana: null, renova5h: null });
    // nada além do que a tela mostra: as chaves são estas, e nenhum campo de login entra mesmo que a fonte traga
    const sujo = fonte();
    (sujo.contas[0] as unknown as Record<string, unknown>).accessToken = "sk-ant-oat-segredo";
    (sujo.contas[0] as unknown as Record<string, unknown>).refreshToken = "sk-ant-ort-segredo";
    assert.doesNotMatch(JSON.stringify(retratoDaBarra(sujo)), /segredo|sk-ant/);
    assert.deepEqual(Object.keys(r).sort(), ["agentes", "alerta", "contas", "em", "emUso", "formato", "versao"]);
  });

  test("sem conta em uso: emUso null; sem contas, lista vazia; a em uso é a ativa, onde estiver na lista", () => {
    assert.equal(retratoDaBarra(fonte({ contas: [] })).emUso, null);
    const [a, b, c] = fonte().contas;
    assert.equal(retratoDaBarra(fonte({ contas: [b!, c!] })).emUso, null, "nenhuma ativa");
    assert.equal(retratoDaBarra(fonte({ contas: [b!, a!, c!] })).emUso?.nome, "a@exemplo.com");
    assert.deepEqual(retratoDaBarra(fonte({ contas: [] })).contas, []);
  });

  test("B5: sem OpenBot, sem a parte dos agentes", () => {
    assert.equal(retratoDaBarra(fonte()).agentes, null);
  });

  test("B6: agente num projeto com trilha: a conta da trilha; num projeto sem conta própria: null; fora de projeto: a em uso", () => {
    const r = retratoDaBarra(
      fonte({
        agentes: [
          { nome: "Vendas", pasta: "/u/vendas" },
          { nome: "Suporte", pasta: "/u/suporte" },
          { nome: "Pessoal", pasta: "/u/pessoal" },
        ],
        contaDaPasta: (p) =>
          p === "/u/vendas" ? { projeto: "Cliente X", conta: "b@exemplo.com" } : p === "/u/suporte" ? { projeto: "Cliente Y", conta: null } : null,
      }),
    );
    assert.deepEqual(r.agentes, [
      { nome: "Pessoal", conta: "a@exemplo.com", projeto: null },
      { nome: "Suporte", conta: null, projeto: "Cliente Y" },
      { nome: "Vendas", conta: "b@exemplo.com", projeto: "Cliente X" },
    ]);
  });

  test("a leitura da conta de um agente que quebra não derruba o retrato", () => {
    const r = retratoDaBarra(fonte({ agentes: [{ nome: "X", pasta: "/x" }], contaDaPasta: () => { throw new Error("quebrou"); } }));
    assert.deepEqual(r.agentes, [{ nome: "X", conta: "a@exemplo.com", projeto: null }]);
  });

  test("o alerta vai como veio (texto e hora), cortado em 200 caracteres", () => {
    const r = retratoDaBarra(fonte({ alerta: { texto: "x".repeat(300), em: T0 - 5 } }));
    assert.equal(r.alerta?.texto.length, 200);
    assert.equal(r.alerta?.em, T0 - 5);
  });
});

describe("gravação do retrato", () => {
  test("B1 e B2: grava na primeira, não grava sem mudança, grava de novo com mudança ou depois de 5 min; 0600", () => {
    tmp = pastaTemporaria();
    const arq = path.join(tmp.c.base, "barra.json");
    fs.mkdirSync(tmp.c.base, { recursive: true });
    const log = new LogMemoria();
    const g = new GravadorBarra(arq, log);
    const r1 = retratoDaBarra(fonte());
    assert.equal(g.gravar(r1), true);
    if (process.platform !== "win32") assert.equal(fs.statSync(arq).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(fs.readFileSync(arq, "utf8")), r1);
    // só a hora mudou: não grava
    assert.equal(g.gravar(retratoDaBarra(fonte({ agora: T0 + 60 }))), false);
    // a % mudou: grava na hora
    const f2 = fonte({ agora: T0 + 61 });
    f2.contas[0]!.janelas[0]!.pct = 63;
    assert.equal(g.gravar(retratoDaBarra(f2)), true);
    assert.equal(JSON.parse(fs.readFileSync(arq, "utf8")).emUso.cincoHoras, 63);
    // sem mudança, mas passou o sinal de vida
    const f3 = fonte({ agora: T0 + 61 + BARRA_VIDA_S });
    f3.contas[0]!.janelas[0]!.pct = 63;
    assert.equal(g.gravar(retratoDaBarra(f3)), true);
    assert.equal(JSON.parse(fs.readFileSync(arq, "utf8")).em, T0 + 61 + BARRA_VIDA_S);
    // nenhum temporário sobrou
    assert.deepEqual(fs.readdirSync(tmp.c.base).filter((f) => f.includes("barra")), ["barra.json"]);
  });

  test("B3: pasta que não aceita gravar: não estoura, uma linha no registro só, e tenta de novo depois", () => {
    tmp = pastaTemporaria();
    const log = new LogMemoria();
    const g = new GravadorBarra(path.join(tmp.dir, "nao-existe", "barra.json"), log);
    assert.equal(g.gravar(retratoDaBarra(fonte())), false);
    assert.equal(g.gravar(retratoDaBarra(fonte({ agora: T0 + 1 }))), false);
    assert.equal(log.linhas.filter((l) => /barra/.test(l)).length, 1);
    fs.mkdirSync(path.join(tmp.dir, "nao-existe"));
    assert.equal(g.gravar(retratoDaBarra(fonte({ agora: T0 + 2 }))), true);
    // depois de gravar bem, a próxima falha avisa de novo
    fs.rmSync(path.join(tmp.dir, "nao-existe"), { recursive: true });
    assert.equal(g.gravar(retratoDaBarra(fonte({ agora: T0 + 3, alerta: { texto: "mudou", em: T0 } }))), false);
    assert.equal(log.linhas.filter((l) => /barra/.test(l)).length, 2);
  });

  test("B1: o temporário que não deu para pôr no lugar não sobra", () => {
    tmp = pastaTemporaria();
    const pasta = path.join(tmp.dir, "b");
    fs.mkdirSync(path.join(pasta, "barra.json"), { recursive: true });
    const g = new GravadorBarra(path.join(pasta, "barra.json"), new LogMemoria());
    assert.equal(g.gravar(retratoDaBarra(fonte())), false);
    assert.deepEqual(fs.readdirSync(pasta), ["barra.json"]);
  });
});

describe("a barra no agente", () => {
  test("o ciclo grava o retrato quando o agente tem a barra; sem ela, nada", async () => {
    m = await montar({ barra: true });
    await m.agente.ciclo();
    const arq = path.join(m.c.base, "barra.json");
    assert.ok(fs.existsSync(arq));
    const r = JSON.parse(fs.readFileSync(arq, "utf8"));
    assert.equal(r.formato, BARRA_FORMATO);
    assert.equal(r.agentes, null, "sem OpenBot, sem a parte dos agentes");
    m.limpar();
    m = await montar();
    await m.agente.ciclo();
    assert.equal(fs.existsSync(path.join(m.c.base, "barra.json")), false);
  });

  test("o alerta é o mais novo de alerta ou limite da última hora; troca não conta; mais velho que 1 h sai", async () => {
    m = await montar({ barra: true });
    const ler = () => JSON.parse(fs.readFileSync(path.join(m!.c.base, "barra.json"), "utf8")) as { alerta: { texto: string; em: number } | null };
    const t = m.relogio.agora();
    m.agente.estado.eventos.unshift({ em: t - 100, tipo: "limite", texto: "a conta chegou ao limite" });
    m.agente.estado.eventos.unshift({ em: t - 10, tipo: "troca", texto: "trocou" });
    await m.agente.ciclo();
    assert.deepEqual(ler().alerta, { texto: "a conta chegou ao limite", em: t - 100 });
    await m.relogio.dormir(3600 * 1000);
    await m.agente.ciclo();
    assert.equal(ler().alerta, null);
    const t2 = m.relogio.agora();
    m.agente.estado.eventos.unshift({ em: t2, tipo: "alerta", texto: "uso estranho" });
    await m.agente.ciclo();
    assert.deepEqual(ler().alerta, { texto: "uso estranho", em: t2 });
  });

  test("B7: no modo sombra o agente não grava a barra (quem troca é o outro)", async () => {
    m = await montar({ barra: true, sombra: true });
    await m.agente.ciclo();
    assert.equal(fs.existsSync(path.join(m.c.base, "barra.json")), false);
  });
});

describe("reveza barra (só macOS)", () => {
  function preparar(extra: { swiftc?: boolean; compila?: boolean; sobra?: boolean } = {}) {
    tmp = pastaTemporaria();
    const exec = new ExecutorFalso();
    const cfg = { swiftc: true, compila: true, sobra: false, ...extra };
    exec.responder = (argv) => {
      if (argv[0] === "xcrun") return cfg.swiftc ? { codigo: 0, saida: "/usr/bin/swiftc\n", erro: "" } : { codigo: 1, saida: "", erro: "xcrun: error" };
      if (argv[0]?.endsWith("swiftc")) {
        const o = argv[argv.indexOf("-o") + 1]!;
        if (!cfg.compila) {
          // o compilador que falha no fim pode deixar o binário pela metade
          if (cfg.sobra) fs.writeFileSync(o, "pela metade");
          return { codigo: 1, saida: "", erro: "erro: RevezaBarra.swift:10: algo" };
        }
        fs.mkdirSync(path.dirname(o), { recursive: true });
        fs.writeFileSync(o, "binario");
        return { codigo: 0, saida: "", erro: "" };
      }
      if (argv[0] === "launchctl" && argv[1] === "print") return { codigo: 113, saida: "", erro: "" };
      return { codigo: 0, saida: "", erro: "" };
    };
    const fonteSwift = path.join(tmp.dir, "RevezaBarra.swift");
    fs.writeFileSync(fonteSwift, "// app");
    const o = { home: tmp.c.home, base: tmp.c.base, fonte: fonteSwift, exec, uid: 501, versao: "0.24.0", sistema: "macos" as const };
    return { exec, o, cfg };
  }
  const plistDe = (home: string) => path.join(home, "Library", "LaunchAgents", `${BARRA_ROTULO}.plist`);

  test("B8: fora do macOS diz que é só no macOS e não cria nada", async () => {
    const { o, exec } = preparar();
    const r = await ligarBarra({ ...o, sistema: "linux" });
    assert.equal(r.ok, false);
    assert.match(r.texto, /só no macOS/);
    assert.equal(exec.chamadas.length, 0);
    assert.equal(fs.existsSync(plistDe(o.home)), false);
  });

  test("B9: sem as ferramentas da Apple: não cria nada e diz como instalar", async () => {
    const { o } = preparar({ swiftc: false });
    const r = await ligarBarra(o);
    assert.equal(r.ok, false);
    assert.match(r.texto, /xcode-select --install/);
    assert.equal(fs.existsSync(plistDe(o.home)), false);
    assert.equal(fs.existsSync(path.join(o.base, "barra")), false);
  });

  test("ligar: compila, monta o app sem ícone no Dock, grava o plist e carrega; o app lê o retrato", async () => {
    const { o, exec } = preparar();
    // revisão da 0.24.0: a primeira compilação com AppKit passa dos 20 s de fábrica do executor (que mata o processo)
    const prazos = new Map<string, number | undefined>();
    const arvores = new Map<string, boolean | undefined>();
    const rodar = exec.rodar.bind(exec);
    exec.rodar = async (argv: string[], op: Parameters<typeof rodar>[1] = {}) => {
      prazos.set(path.basename(argv[0] ?? ""), (op as { timeoutMs?: number }).timeoutMs);
      arvores.set(path.basename(argv[0] ?? ""), (op as { arvore?: boolean }).arvore);
      return rodar(argv, op);
    };
    const r = await ligarBarra(o);
    assert.ok((prazos.get("swiftc") ?? 0) >= 300_000, `prazo do swiftc: ${prazos.get("swiftc")}`);
    // revisão 2: o prazo mata a árvore toda (o swift-frontend é quem compila; órfão, seguiria gastando memória)
    assert.equal(arvores.get("swiftc"), true);
    assert.ok((prazos.get("xcrun") ?? 0) >= 60_000, `prazo do xcrun: ${prazos.get("xcrun")}`);
    assert.equal(r.ok, true, r.texto);
    const app = path.join(o.base, "barra", "RevezaBarra.app");
    const bin = path.join(app, "Contents", "MacOS", "RevezaBarra");
    assert.ok(fs.existsSync(bin));
    if (process.platform !== "win32") assert.equal(fs.statSync(bin).mode & 0o111, 0o111);
    const info = fs.readFileSync(path.join(app, "Contents", "Info.plist"), "utf8");
    assert.match(info, /<key>LSUIElement<\/key>\s*<true\/>/);
    assert.match(info, /<string>ai\.reveza\.barra<\/string>/);
    assert.match(info, /<string>0\.24\.0<\/string>/);
    const pl = fs.readFileSync(plistDe(o.home), "utf8");
    // texto, não expressão: no Windows o caminho tem barras invertidas, que numa expressão viram escapes (01/12)
    assert.ok(pl.includes(`<string>${bin}</string>`), pl);
    assert.ok(pl.includes(`<string>${path.join(o.base, "barra.json")}</string>`), pl);
    assert.match(pl, /<key>RunAtLoad<\/key>\s*<true\/>/);
    const boot = exec.chamadas.find((c) => c.argv[0] === "launchctl" && c.argv[1] === "bootstrap");
    assert.deepEqual(boot?.argv, ["launchctl", "bootstrap", "gui/501", plistDe(o.home)]);
    // a compilação vai a uma pasta temporária, nunca direto por cima do app em uso
    const sw = exec.chamadas.find((c) => c.argv[0]?.endsWith("swiftc"))!;
    assert.ok(!sw.argv[sw.argv.indexOf("-o") + 1]!.startsWith(app));
    assert.equal(estadoDaBarra(o).ligada, true);
  });

  test("B10: a compilação falha: não carrega nada, mostra o erro, e o app de antes fica", async () => {
    const { o, exec, cfg } = preparar();
    assert.equal((await ligarBarra(o)).ok, true);
    const bin = path.join(o.base, "barra", "RevezaBarra.app", "Contents", "MacOS", "RevezaBarra");
    fs.writeFileSync(bin, "o de antes");
    exec.chamadas = [];
    cfg.compila = false;
    const r = await ligarBarra(o);
    assert.equal(r.ok, false);
    assert.match(r.texto, /RevezaBarra\.swift:10/);
    assert.equal(fs.readFileSync(bin, "utf8"), "o de antes");
    assert.equal(exec.chamadas.some((c) => c.argv[0] === "launchctl"), false);
    // a pasta temporária da compilação não sobra
    assert.deepEqual(fs.readdirSync(path.join(o.base, "barra")).sort(), ["RevezaBarra.app", "fonte.sha256", "versao"]);
    // o compilador que sai com erro deixando o binário pela metade também não troca nada
    cfg.sobra = true;
    assert.equal((await ligarBarra(o)).ok, false);
    assert.equal(fs.readFileSync(bin, "utf8"), "o de antes");
    assert.equal(exec.chamadas.some((c) => c.argv[0] === "launchctl"), false);
    // o compilador morto pelo prazo sai sem mensagem: o texto diz o provável motivo, em vez de um erro vazio
    exec.responder = (argv) => (argv[0]?.endsWith("swiftc") ? { codigo: 1, saida: "", erro: "" } : { codigo: 0, saida: "/usr/bin/swiftc\n", erro: "" });
    const morto = await ligarBarra(o);
    assert.equal(morto.ok, false);
    assert.match(morto.texto, /sem mensagem.*5 min/);
  });

  test("B11: ligar de novo descarrega o de antes antes de carregar o novo", async () => {
    const { o, exec } = preparar();
    await ligarBarra(o);
    exec.chamadas = [];
    assert.equal((await ligarBarra(o)).ok, true);
    const l = exec.chamadas.filter((c) => c.argv[0] === "launchctl").map((c) => c.argv[1]);
    assert.ok(l.indexOf("bootout") >= 0 && l.indexOf("bootout") < l.indexOf("bootstrap"), l.join(","));
  });

  test("B12: desligar tira o plist e o app; sem barra ligada, não faz nada", async () => {
    const { o, exec } = preparar();
    const vazio = await desligarBarra(o);
    assert.equal(vazio.ok, true);
    assert.match(vazio.texto, /não estava ligada/);
    assert.equal(exec.chamadas.length, 0);
    await ligarBarra(o);
    fs.writeFileSync(path.join(o.base, "barra.json"), "{}");
    const r = await desligarBarra(o);
    assert.equal(r.ok, true);
    assert.equal(fs.existsSync(plistDe(o.home)), false);
    assert.equal(fs.existsSync(path.join(o.base, "barra", "RevezaBarra.app")), false);
    assert.deepEqual(fs.readdirSync(path.join(o.base, "barra")), [], "nem a versão nem o registro do fonte sobram");
    assert.equal(estadoDaBarra(o).ligada, false);
    assert.ok(exec.chamadas.some((c) => c.argv[1] === "bootout"));
    // o retrato (dado do agente) fica
    assert.ok(fs.existsSync(path.join(o.base, "barra.json")));
  });

  test("o launchctl recusa carregar: tenta de novo; recusando sempre, diz que falhou", async () => {
    const { o, exec } = preparar();
    const certo = exec.responder!;
    let recusas = 1;
    exec.responder = (argv) => (argv[1] === "bootstrap" && recusas-- > 0 ? { codigo: 5, saida: "", erro: "Bootstrap failed: 5" } : certo(argv));
    assert.equal((await ligarBarra(o)).ok, true);
    assert.equal(exec.chamadas.filter((c) => c.argv[1] === "bootstrap").length, 2);
    exec.chamadas = [];
    recusas = 99;
    const r = await ligarBarra(o);
    assert.equal(r.ok, false);
    assert.match(r.texto, /Bootstrap failed: 5/);
    assert.equal(exec.chamadas.filter((c) => c.argv[1] === "bootstrap").length, 5);
  });

  test("B13: o fonte da barra mudou desde o ligar: aviso para ligar de novo; outra versão do agente com o mesmo fonte, ou desligada: nada", async () => {
    // revisão 1 da 0.24.0: avisar a cada versão nova era ruído; revisão 2: só o formato deixava calada a correção do app
    // (o app só se monta no ligar). O que conta é o fonte que foi compilado contra o que está instalado agora.
    const { o } = preparar();
    assert.equal(avisoDaVersaoDaBarra(o), null);
    await ligarBarra(o);
    assert.equal(avisoDaVersaoDaBarra(o), null);
    assert.equal(avisoDaVersaoDaBarra({ ...o, versao: "0.25.0" }), null, "o mesmo fonte: nada a trazer");
    fs.writeFileSync(o.fonte, "// app com uma correção");
    const aviso = avisoDaVersaoDaBarra({ ...o, versao: "0.25.0" }) ?? "";
    assert.match(aviso, /reveza barra ligar/, "o fonte mudou (correção no app, mesmo formato): liga de novo");
    assert.doesNotMatch(aviso, /é da 0\.24\.0 e o agente é da 0\.24\.0/);
    assert.equal(avisoDaVersaoDaBarra({ ...o, fonte: path.join(o.base, "nao-existe.swift") }), null, "sem o fonte aqui, nada a trazer");
    await ligarBarra(o);
    assert.equal(avisoDaVersaoDaBarra(o), null, "ligou de novo com o fonte novo");
    fs.rmSync(path.join(o.base, "barra", "fonte.sha256"));
    assert.match(avisoDaVersaoDaBarra(o) ?? "", /reveza barra ligar/, "sem o registro do fonte (não terminou de ligar): liga de novo");
    await desligarBarra(o);
    assert.equal(avisoDaVersaoDaBarra(o), null, "desligada: nada");
  });

  test("B15: a pasta de uma compilação interrompida de fora some no ligar e no desligar; a de uma em curso fica", async () => {
    // revisão 2 da 0.24.0: o processo morto (o Bash do assistente corta em 2 min) não roda o finally e a pasta sobrava
    const { o } = preparar();
    const pasta = path.join(o.base, "barra");
    const velha = path.join(pasta, ".compilando-velha");
    const nova = path.join(pasta, ".compilando-nova");
    fs.mkdirSync(path.join(velha, "RevezaBarra.app"), { recursive: true });
    fs.mkdirSync(nova, { recursive: true });
    const antes = new Date(Date.now() - 20 * 60_000);
    fs.utimesSync(velha, antes, antes);
    assert.equal((await ligarBarra(o)).ok, true);
    assert.equal(fs.existsSync(velha), false);
    assert.equal(fs.existsSync(nova), true, "a de menos de 10 min pode ser de outro ligar em curso");
    fs.mkdirSync(velha);
    fs.utimesSync(velha, antes, antes);
    await desligarBarra(o);
    assert.equal(fs.existsSync(velha), false);
    assert.equal(fs.existsSync(nova), true);
  });

  test("B14: o launchctl recusa carregar: o doctor não diz que está tudo em dia", async () => {
    // revisão 2 da 0.24.0 (JÁ EXISTIA): o registro do ligar era gravado antes do bootstrap, e a barra que não carregou
    // ficava calada no doctor
    const { o, exec } = preparar();
    assert.equal((await ligarBarra(o)).ok, true);
    const certo = exec.responder!;
    exec.responder = (argv) => (argv[1] === "bootstrap" ? { codigo: 5, saida: "", erro: "Bootstrap failed: 5" } : certo(argv));
    assert.equal((await ligarBarra(o)).ok, false);
    assert.match(avisoDaVersaoDaBarra(o) ?? "", /reveza barra ligar/);
  });
});
