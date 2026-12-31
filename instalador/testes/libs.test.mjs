// As peças do instalador com rede falsa: Vercel, Supabase, DNS, canais de alerta, arquivos locais e argumentos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { Vercel, listar } from "../lib/vercel.mjs";
import { criarProjeto, conferirToken, organizacoes, projetos, regiaoSugerida } from "../lib/supabase.mjs";
import { dnsPronto, dominioPedido, dominioValido, passosCloudflare, passosDns } from "../lib/dominio.mjs";
import { acharChatTelegram, testar } from "../lib/alertas.mjs";
import * as programa from "../lib/programa.mjs";
import { COMANDOS_COM_CONVERSA, COMANDOS_DE_CONTA, COMANDOS_SEM_CONVERSA, copiarEstado, criarLancador, criarLancadorClaude, gravarConfigLocal, gravarInstalacao, lancadorWindows, lerInstalacao, linhaPath, voltarAtualizacao } from "../lib/programa.mjs";
import { emailValido, senhaForte, t } from "../lib/texto.mjs";
import { completarRecuperada, dadosDaInstalacao, instalacaoNoDisco, lerArgs, semNuvemPrevisto, soEsteComputador } from "../instalar.mjs";

function rede(rotas) {
  const chamadas = [];
  const f = async (url, init = {}) => {
    const corpo = typeof init.body === "string" ? (() => { try { return JSON.parse(init.body); } catch { return init.body; } })() : init.body;
    chamadas.push({ url, metodo: init.method || "GET", corpo, headers: init.headers || {} });
    for (const [padrao, resp] of rotas) {
      if (typeof padrao === "string" ? url.includes(padrao) : padrao.test(url)) {
        const r = typeof resp === "function" ? resp(url, init, chamadas) : resp;
        return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? r), { status: r.status ?? 200 });
      }
    }
    return new Response(JSON.stringify({ error: { message: `não esperado ${url}` } }), { status: 500 });
  };
  return { f, chamadas };
}

function pasta() {
  const d = mkdtempSync(path.join(os.tmpdir(), "reveza-inst-"));
  return { d, limpar: () => rmSync(d, { recursive: true, force: true }) };
}

test("argumentos: valor obrigatório, opção desconhecida e flags", () => {
  assert.deepEqual(lerArgs(["--foo"]), { erro: "opção desconhecida: --foo" });
  assert.equal(lerArgs(["--importar"]).erro, "--importar pede um valor");
  const a = lerArgs(["--sem-nuvem", "--idioma", "en"]);
  assert.ok(a.flags.has("--sem-nuvem"));
  assert.equal(a.valores["--idioma"], "en");
});

test("senha forte, e-mail e idioma", () => {
  assert.equal(senhaForte("curta1A"), false);
  assert.equal(senhaForte("semnumeroAAAAAA"), false);
  assert.equal(senhaForte("TemTudo12345"), true);
  assert.equal(emailValido("a'b@c.d"), false);
  assert.equal(t("oi", "hi"), "oi");
});

test("Vercel: cria o projeto que falta, sobe os arquivos por hash e espera a produção", async () => {
  const { d, limpar } = pasta();
  try {
    mkdirSync(path.join(d, "assets"));
    writeFileSync(path.join(d, "index.html"), "<html></html>");
    writeFileSync(path.join(d, "assets", "app.js"), "console.log(1)");
    writeFileSync(path.join(d, "vercel.json"), "{}");
    let leituras = 0;
    const { f, chamadas } = rede([
      ["/v9/projects/reveza", { status: 404, body: { error: { code: "not_found" } } }],
      ["/v11/projects", { id: "prj_1", name: "reveza" }],
      ["/v2/files", {}],
      ["/v13/deployments/dpl_1", () => ({ readyState: ++leituras < 2 ? "BUILDING" : "READY", alias: leituras < 4 ? ["reveza-equipe.vercel.app"] : ["reveza-equipe.vercel.app", "reveza.vercel.app"], url: "reveza-abc.vercel.app" })],
      [/\/v13\/deployments(\?|$)/, { id: "dpl_1", url: "reveza-abc.vercel.app" }],
    ]);
    const v = new Vercel("tok", { fetch: f, equipe: "team_9", esperar: async () => {} });
    const p = await v.projeto("reveza");
    assert.deepEqual(p, { id: "prj_1", nome: "reveza", novo: true });
    const r = await v.publicar(p, d);
    assert.equal(r.url, "https://reveza.vercel.app");
    const arquivos = chamadas.filter((c) => c.url.includes("/v2/files"));
    assert.equal(arquivos.length, 3);
    assert.ok(chamadas.every((c) => c.url.includes("teamId=team_9")));
    assert.ok(arquivos.every((c) => /^[0-9a-f]{40}$/.test(c.headers["x-vercel-digest"])));
    const dep = chamadas.find((c) => /\/v13\/deployments\?/.test(c.url));
    assert.equal(dep.corpo.target, "production");
    assert.deepEqual(dep.corpo.files.map((x) => x.file).sort(), ["assets/app.js", "index.html", "vercel.json"]);
    assert.equal(dep.corpo.projectSettings.framework, null);
  } finally { limpar(); }
});

test("Vercel: pasta sem index.html não publica; implantação com erro para", async () => {
  const { d, limpar } = pasta();
  try {
    const { f } = rede([]);
    await assert.rejects(new Vercel("t", { fetch: f }).publicar({ id: "p", nome: "x" }, d), /index\.html/);
    writeFileSync(path.join(d, "index.html"), "x");
    const r2 = rede([["/v2/files", {}], [/\/v13\/deployments$/, { id: "d" }], ["/v13/deployments/d", { readyState: "ERROR" }]]);
    await assert.rejects(new Vercel("t", { fetch: r2.f, esperar: async () => {} }).publicar({ id: "p", nome: "x" }, d), /ERROR/);
    assert.throws(() => listar(path.join(d, "nao-existe")));
  } finally { limpar(); }
});

test("Vercel: domínio próprio devolve o CNAME recomendado; apex usa A", async () => {
  const { f } = rede([
    ["/domains/contas.exemplo.com/config", { misconfigured: true, recommendedCNAME: [{ rank: 2, value: "b.vercel-dns.com." }, { rank: 1, value: "a.vercel-dns-017.com." }] }],
    ["/v10/projects/prj_1/domains", {}],
    ["/domains/exemplo.com/config", { misconfigured: true, recommendedIPv4: [{ rank: 1, value: ["76.76.21.21"] }] }],
  ]);
  const v = new Vercel("t", { fetch: f });
  const r = await v.adicionarDominio({ id: "prj_1" }, "contas.exemplo.com");
  assert.deepEqual(r, { configurado: false, registro: { tipo: "CNAME", nome: "contas", valor: "a.vercel-dns-017.com" } });
  const apex = await v.registroDns("exemplo.com");
  assert.deepEqual(apex.registro, { tipo: "A", nome: "@", valor: "76.76.21.21" });
});

test("Vercel: domínio de outro projeto é recusado com mensagem clara", async () => {
  const { f } = rede([["/domains", { status: 409, body: { error: { code: "domain_already_in_use", message: "x" } } }]]);
  await assert.rejects(new Vercel("t", { fetch: f }).adicionarDominio({ id: "p" }, "a.exemplo.com"), /já está em outro projeto/);
});

test("Supabase: organizações, projetos, criação com região específica e token de organização", async () => {
  const { f, chamadas } = rede([
    ["/v1/organizations", [{ id: "x", slug: "minha-org", name: "Minha" }]],
    [/\/v1\/projects$/, (url, init) => (init.method === "POST" ? { id: "abcdefghijklmnopqrst" } : [{ ref: "abcdefghijklmnopqrst", name: "r", organization_slug: "minha-org", region: "sa-east-1", status: "ACTIVE_HEALTHY" }])],
  ]);
  const g = { pedir: async (m, c, corpo) => { const r = await f(`https://api.supabase.com${c}`, { method: m, body: corpo && JSON.stringify(corpo) }); if (!r.ok) { const e = new Error("x"); e.status = r.status; throw e; } return r.json(); } };
  assert.deepEqual(await organizacoes(g), [{ slug: "minha-org", nome: "Minha" }]);
  assert.equal((await projetos(g))[0].ref, "abcdefghijklmnopqrst");
  assert.equal(await criarProjeto(g, { org: "minha-org", regiao: "sa-east-1" }), "abcdefghijklmnopqrst");
  const criar = chamadas.find((c) => c.metodo === "POST");
  assert.equal(criar.corpo.organization_slug, "minha-org");
  assert.deepEqual(criar.corpo.region_selection, { type: "specific", code: "sa-east-1" });
  assert.ok(criar.corpo.db_pass.length >= 30);
  await assert.rejects(criarProjeto(g, { org: "x y", regiao: "sa-east-1" }), /organização inválida/);
  await assert.rejects(criarProjeto(g, { org: "x", regiao: "marte-1" }), /região desconhecida/);
  const g403 = { pedir: async () => { const e = new Error("x"); e.status = 403; throw e; } };
  assert.match((await conferirToken(g403)).erro, /token pessoal/);
});

test("região sugerida pelo fuso", () => {
  assert.equal(regiaoSugerida("America/Fortaleza"), "sa-east-1");
  assert.equal(regiaoSugerida("America/New_York"), "us-east-1");
  assert.equal(regiaoSugerida("Europe/Lisbon"), "eu-west-2");
  assert.equal(regiaoSugerida("Asia/Tokyo"), "ap-northeast-1");
  assert.equal(regiaoSugerida(""), "us-east-1");
});

test("domínio: validação, o passo a passo do DNS (qualquer provedor, a Cloudflare como observação) e DNS conferido de fora", async () => {
  assert.equal(dominioValido("https://Contas.Exemplo.com/"), "contas.exemplo.com");
  assert.equal(dominioValido("sem ponto"), null);
  assert.equal(dominioValido("a..b.com"), null);
  // nome absoluto (ponto final) e acento (punycode, inclusive no fim)
  assert.equal(dominioValido("contas.exemplo.com."), "contas.exemplo.com");
  assert.equal(dominioValido("painel.ação.com.br"), "painel.xn--ao-siap.com.br");
  assert.equal(dominioValido("contas.exemplo.xn--p1ai"), "contas.exemplo.xn--p1ai");
  assert.equal(dominioValido("contas.exemplo.com:8080"), null, "porta não");
  assert.equal(dominioValido("contas.exemplo.com/caminho"), null, "caminho não");
  const linhas = passosDns({ tipo: "CNAME", nome: "contas", valor: "cname.vercel-dns.com" }, t);
  assert.match(linhas[0], /No DNS de onde o domínio está \(registro\.br, Cloudflare, GoDaddy, Hostinger, Route 53 ou outro\)/, "neutro de provedor primeiro");
  assert.match(linhas[1], /Tipo: CNAME {4}Nome: contas {4}Valor: cname\.vercel-dns\.com/);
  assert.match(linhas[2], /certificado HTTPS/);
  assert.match(linhas.at(-1), /Na Cloudflare: .*DNS only/, "a Cloudflare vem por último, como observação");
  assert.equal(passosCloudflare, passosDns, "o nome antigo segue valendo");
  assert.match(passosDns({ tipo: "A", nome: "@", valor: "76.76.21.21" }, t)[1], /Tipo: A {4}Nome: @/);
  const ok = rede([["cloudflare-dns.com", { Answer: [{ data: "cname.vercel-dns.com." }] }]]);
  assert.equal(await dnsPronto("contas.exemplo.com", { tipo: "CNAME", valor: "cname.vercel-dns.com" }, { fetch: ok.f }), true);
  const nao = rede([["cloudflare-dns.com", { Answer: [{ data: "outro.com." }] }]]);
  assert.equal(await dnsPronto("contas.exemplo.com", { tipo: "CNAME", valor: "cname.vercel-dns.com" }, { fetch: nao.f }), false);
  assert.equal(await dnsPronto("x.com", { tipo: "A", valor: "1.1.1.1" }, { fetch: async () => { throw new Error("sem rede"); } }), false);
});

test("alertas: telegram acha a conversa, teste de cada canal e assinatura do webhook", async () => {
  const token = "123456:" + "A".repeat(35);
  const tg = rede([
    ["/getUpdates", { ok: true, result: [{ message: { chat: { id: 42, first_name: "Ana" } } }, { message: { chat: { id: 42, first_name: "Ana" } } }] }],
    ["/sendMessage", { ok: true }],
  ]);
  assert.deepEqual(await acharChatTelegram(token, { fetch: tg.f }), [{ id: "42", nome: "Ana" }]);
  await assert.rejects(acharChatTelegram("errado", { fetch: tg.f }), /formato estranho/);
  assert.deepEqual(await testar("telegram", { chat_id: "42" }, token, { fetch: tg.f }), { ok: true });

  // o ntfy saiu dos canais: o teste de envio recusa
  assert.deepEqual(await testar("ntfy", {}, "reveza-qualquer", { fetch: tg.f }), { ok: false, erro: "canal desconhecido" });

  const w = rede([["hook.exemplo.com", {}]]);
  assert.deepEqual(await testar("webhook", { url: "https://hook.exemplo.com/x" }, "segredo123", { fetch: w.f }), { ok: true });
  const c = w.chamadas[0];
  assert.equal(c.headers["X-Reveza-Assinatura"], "sha256=" + createHmac("sha256", "segredo123").update(JSON.stringify(c.corpo)).digest("hex"));
  assert.equal((await testar("webhook", { url: "http://x" }, "s", { fetch: w.f })).ok, false);

  const e = rede([["api.resend.com", { status: 403, body: "domínio não verificado" }]]);
  const r = await testar("email", { de: "a@b.com", para: "c@d.com" }, "re_x", { fetch: e.f });
  assert.equal(r.ok, false);
  assert.match(r.erro, /403/);
});

test("arquivos locais: configuração mescla no estado, instalação não guarda segredo, lançador executável", () => {
  const { d, limpar } = pasta();
  try {
    const est = path.join(d, "estado.json");
    writeFileSync(est, JSON.stringify({ formato: 1, ativa: "x", config: { intervaloS: 7 } }));
    gravarConfigLocal(est, { auto: false, modo: "limite" });
    const e = JSON.parse(readFileSync(est, "utf8"));
    assert.equal(e.ativa, "x");
    assert.deepEqual(e.config, { intervaloS: 7, auto: false, modo: "limite" });
    const inst = path.join(d, "instalacao.json");
    gravarInstalacao(inst, { nuvem: { url: "https://x.supabase.co", anon: "eyJpublica" } });
    assert.equal(lerInstalacao(inst).nuvem.url, "https://x.supabase.co");
    if (process.platform !== "win32") assert.equal(statSync(inst).mode & 0o777, 0o600);
    assert.throws(() => gravarInstalacao(inst, { nuvem: { token: "x" } }), /não guarda segredo/);
    assert.throws(() => gravarInstalacao(inst, { x: "sbp_" + "a".repeat(40) }), /não guarda segredo/);
    assert.equal(lerInstalacao(path.join(d, "nada.json")), null);
    const l = criarLancador(path.join(d, "bin"), "/app/cli.js", "/usr/bin/node");
    if (process.platform !== "win32") {
      assert.equal(readFileSync(l, "utf8"), '#!/bin/sh\nexec "/usr/bin/node" "/app/cli.js" "$@"\n');
      assert.ok(statSync(l).mode & 0o100);
    }
  } finally { limpar(); }
});

/** O shell dos testes do lançador: REVEZA_TESTE_SH=/bin/dash roda os mesmos casos no dash (o /bin/sh do Linux). */
const SH_DO_TESTE = process.env.REVEZA_TESTE_SH || "/bin/sh";

test("lançador do assistente (0.18.0): sem a marca só abre o de verdade; com ela pede a trilha; não pergunta duas vezes nem abre a si mesmo", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    // o assistente de mentira mostra o que recebeu; a linha de comando de mentira responde a trilha e anota a pergunta
    const bin = path.join(d, "bin-real");
    mkdirSync(bin);
    const real = path.join(bin, "claude");
    writeFileSync(real, '#!/bin/sh\necho "dir=${CLAUDE_SECURESTORAGE_CONFIG_DIR:-} trilha=${REVEZA_TRILHA:-} args=$*"\n', { mode: 0o755 });
    const perguntas = path.join(d, "perguntas.txt");
    const cli = path.join(d, "cli.mjs");
    writeFileSync(cli, `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(perguntas)}, process.argv.slice(2).join(" ") + "\\n");\nconsole.log(${JSON.stringify(path.join(d, "trilhas", "e1"))});\nconsole.log("e1");\n`);
    const arq = criarLancadorClaude(path.join(d, "lancador"), cli, process.execPath);
    assert.ok(statSync(arq).mode & 0o100);
    const env = { PATH: `${path.join(d, "lancador")}:${bin}:/usr/bin:/bin`, HOME: d };
    const rodar = (extra = {}) => spawnSync(SH_DO_TESTE, [arq, "-p", "oi"], { cwd: d, env: { ...env, ...extra }, encoding: "utf8", timeout: 20_000 });

    let r = rodar();
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "dir= trilha= args=-p oi", "sem a marca nada muda");
    assert.equal(existsSync(perguntas), false);

    mkdirSync(path.join(d, "trilhas"));
    writeFileSync(path.join(d, "trilhas", "ligadas"), "x");
    r = rodar();
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `dir=${path.join(d, "trilhas", "e1")} trilha=e1 args=-p oi`);
    assert.match(readFileSync(perguntas, "utf8"), /^trilha --cwd .+ --pid \d+\n$/);

    r = rodar({ REVEZA_TRILHA: "outra" });
    assert.equal(r.stdout.trim(), "dir= trilha=outra args=-p oi", "quem já nasceu numa trilha fica nela");
    r = rodar({ CLAUDE_SECURESTORAGE_CONFIG_DIR: "/minha" });
    assert.equal(r.stdout.trim(), "dir=/minha trilha= args=-p oi", "a pasta de login própria da pessoa vale");
    assert.equal(readFileSync(perguntas, "utf8").split("\n").filter(Boolean).length, 1, "só a segunda rodada perguntou");

    r = rodar({ REVEZA_CLAUDE_REAL: arq });
    assert.equal(r.status, 127, "o lançador achado no lugar do assistente para, sem abrir a si mesmo sem fim");

    // empresa que roda só nas contas dela, sem conta livre: não abre, e diz por quê (com a espera do plano B desligada)
    writeFileSync(cli, `console.log("Alfa: a conta está em uso");\nprocess.exit(3);\n`);
    r = rodar({ REVEZA_ESPERA_S: "0" });
    assert.equal(r.status, 78);
    assert.equal(r.stdout, "", "o assistente não abriu");
    assert.match(r.stderr, /^reveza: Alfa: a conta está em uso\n$/);
    // o comando que não abre conversa não fica preso à conta da empresa (com a espera desligada e um teto, a volta do
    // defeito falha aqui na hora, em vez de prender a bateria 12 min)
    for (const args of [["--version"], ["auth", "status"], ["doctor"]]) {
      r = spawnSync(SH_DO_TESTE, [arq, ...args], { cwd: d, env: { ...env, REVEZA_ESPERA_S: "0" }, encoding: "utf8", timeout: 20_000 });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.trim(), `dir= trilha= args=${args.join(" ")}`);
    }
  } finally { limpar(); }
});

/**
 * O lançador do plano B (0.21.0), com uma linha de comando de mentira que segue um roteiro de respostas: "bloqueio"
 * (saída 3), "sem-resposta" (4, a ponte não respondeu), "principal" (0 sem trilha, o que o cli antigo responde),
 * "certeza" (5, a principal com certeza do agente), "erro" (1), "sumiu" (127) e "trilha" (0 com a trilha e1). Ela
 * também tenta ler a entrada, para provar que a pergunta não come a primeira mensagem do SDK. REVEZA_TESTE_SH troca o
 * shell (o /bin/sh do Linux é o dash: REVEZA_TESTE_SH=/bin/dash roda os mesmos casos nele, também no macOS).
 */
function montarEspera(d, roteiro) {
  const bin = path.join(d, "bin-real");
  mkdirSync(bin);
  writeFileSync(path.join(bin, "claude"), '#!/bin/sh\nentrada=$(cat)\necho "dir=${CLAUDE_SECURESTORAGE_CONFIG_DIR:-} trilha=${REVEZA_TRILHA:-} args=$* entrada=$entrada"\n', { mode: 0o755 });
  const sonos = path.join(d, "sonos.txt");
  const tempos = path.join(d, "tempos.txt");
  writeFileSync(path.join(bin, "sleep"), `#!/bin/sh\necho $$ >> '${sonos}'\necho "$*" >> '${tempos}'\nexec /bin/sleep "$@"\n`, { mode: 0o755 });
  const perguntas = path.join(d, "perguntas.txt");
  const entradas = path.join(d, "entradas.txt");
  const cli = path.join(d, "cli.mjs");
  writeFileSync(cli, [
    'import { appendFileSync, readFileSync } from "node:fs";',
    `appendFileSync(${JSON.stringify(perguntas)}, process.argv.slice(2).join(" ") + "\\n");`,
    'let entrada = ""; try { entrada = readFileSync(0, "utf8"); } catch {}',
    `appendFileSync(${JSON.stringify(entradas)}, entrada.length + "\\n");`,
    `const roteiro = ${JSON.stringify(roteiro)};`,
    `const n = readFileSync(${JSON.stringify(perguntas)}, "utf8").split("\\n").filter(Boolean).length;`,
    "const passo = roteiro[Math.min(n - 1, roteiro.length - 1)];",
    `if (passo === "trilha") { console.log(${JSON.stringify(path.join(d, "trilhas", "e1"))}); console.log("e1"); process.exit(0); }`,
    'if (passo === "principal") process.exit(0);',
    'if (passo === "certeza") process.exit(5);',
    'if (passo === "sem-resposta") process.exit(4);',
    'if (passo === "erro") process.exit(1);',
    'if (passo === "sumiu") process.exit(127);',
    'console.log("Alfa: a conta deste projeto não está livre agora.");',
    "process.exit(3);",
    "",
  ].join("\n"));
  const arq = criarLancadorClaude(path.join(d, "lancador"), cli, process.execPath);
  mkdirSync(path.join(d, "trilhas"));
  writeFileSync(path.join(d, "trilhas", "ligadas"), "x");
  const env = { PATH: `${path.join(d, "lancador")}:${bin}:/usr/bin:/bin`, HOME: d, REVEZA_ESPERA_PASSO_S: "1" };
  const rodar = (extra = {}, input = "") => {
    const t0 = Date.now();
    // teto por execução: um prazo que nunca vence falha aqui em vez de prender a bateria
    const r = spawnSync(SH_DO_TESTE, [arq, "-p", "oi"], { cwd: d, env: { ...env, ...extra }, encoding: "utf8", input, timeout: 20_000 });
    return { ...r, ms: Date.now() - t0 };
  };
  const linhas = (f) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean) : []);
  return { arq, cli, env, rodar, perguntas: () => linhas(perguntas), entradas: () => linhas(entradas), sonos: () => linhas(sonos), tempos: () => linhas(tempos), e1: path.join(d, "trilhas", "e1") };
}

/** Roda o lançador solto, para mexer no arquivo dele enquanto espera; devolve o fim com a saída. */
function rodarSolto(l, d, extra = {}) {
  const filho = spawn(SH_DO_TESTE, [l.arq, "-p", "oi"], { cwd: d, env: { ...l.env, ...extra }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  filho.stdout.on("data", (b) => (out += b));
  filho.stderr.on("data", (b) => (err += b));
  const fim = new Promise((ok) => filho.on("exit", (code) => ok({ code, out, err })));
  return Promise.race([fim, new Promise((ok) => setTimeout(() => { filho.kill("SIGKILL"); ok({ code: "preso", out, err }); }, 15_000))]);
}

async function esperarSono(l) {
  for (let i = 0; i < 100 && !l.sonos().length; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.ok(l.sonos().length, "a espera começou");
}

test("plano B: sem conta livre, o lançador espera a conta do projeto e abre nela; a entrada fica para o assistente", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["bloqueio", "bloqueio", "trilha"]);
    const r = l.rodar({ REVEZA_ESPERA_S: "30" }, "primeira mensagem\n");
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `dir=${l.e1} trilha=e1 args=-p oi entrada=primeira mensagem`);
    const p = l.perguntas();
    assert.equal(p.length, 3);
    assert.doesNotMatch(p[0], /--de-novo/, "o primeiro pedido segue como antes");
    assert.match(p[1], /^trilha --cwd .+ --pid \d+ --de-novo$/);
    assert.match(p[2], /--de-novo$/);
    assert.deepEqual(l.entradas(), ["0", "0", "0"], "nenhuma pergunta leu a mensagem do SDK");
    assert.match(r.stderr, /^reveza: Alfa: a conta deste projeto não está livre agora\.\n/);
    assert.match(r.stderr, /esperando uma conta do projeto ficar livre/);
    assert.ok(r.ms >= 1900, `esperou de verdade entre as perguntas (${r.ms} ms)`);
  } finally { limpar(); }
});

test("plano B: no fim do prazo sai 78 sem abrir; com o agente fora no meio, segue esperando e nunca abre na principal", { skip: process.platform === "win32" }, () => {
  const casos = [
    { roteiro: ["bloqueio"], espera: "1", status: 78, saida: "" },
    { roteiro: ["bloqueio", "sem-resposta"], espera: "1", status: 78, saida: "" },
    { roteiro: ["bloqueio", "sem-resposta", "sem-resposta", "trilha"], espera: "30", status: 0, saida: "trilha" },
    // plano B versão 2 (regra 1): dentro da espera só sai com resposta positiva e explícita
    { roteiro: ["bloqueio", "certeza"], espera: "30", status: 0, saida: "principal" },
    { roteiro: ["bloqueio", "principal"], espera: "1", status: 78, saida: "" },
    { roteiro: ["bloqueio", "erro"], espera: "1", status: 78, saida: "" },
    { roteiro: ["bloqueio", "sumiu"], espera: "1", status: 78, saida: "" },
    { roteiro: ["bloqueio", "erro", "sumiu", "principal", "trilha"], espera: "30", status: 0, saida: "trilha" },
  ];
  for (const c of casos) {
    const { d, limpar } = pasta();
    try {
      const l = montarEspera(d, c.roteiro);
      const r = l.rodar({ REVEZA_ESPERA_S: c.espera });
      const nome = c.roteiro.join(",");
      assert.equal(r.status, c.status, `${nome}: ${r.stderr}`);
      if (c.status === 78) {
        assert.equal(r.stdout, "", `${nome}: o assistente não abriu`);
        assert.match(r.stderr, /a espera terminou/, nome);
        assert.match(r.stderr, /Alfa: a conta deste projeto não está livre agora\.\n$/, `${nome}: o último motivo`);
      } else if (c.saida === "trilha") assert.equal(r.stdout.trim(), `dir=${l.e1} trilha=e1 args=-p oi entrada=`, nome);
      else assert.equal(r.stdout.trim(), "dir= trilha= args=-p oi entrada=", `${nome}: o projeto foi desligado, a regra não vale mais`);
    } finally { limpar(); }
  }
});

test("plano B: valor de espera que não é número usa o padrão (não desliga a espera) e nunca vira comando", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["bloqueio", "trilha"]);
    const marca = path.join(d, "invadiu");
    const r = l.rodar({ REVEZA_ESPERA_S: `1;touch ${marca}`, REVEZA_ESPERA_PASSO_S: "1" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `dir=${l.e1} trilha=e1 args=-p oi entrada=`);
    assert.equal(existsSync(marca), false);
  } finally { limpar(); }
});

test("plano B: sinal de encerrar durante a espera sai na hora, sem sleep sobrando", { skip: process.platform === "win32" }, async () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["bloqueio"]);
    const filho = spawn(SH_DO_TESTE, [l.arq, "-p", "oi"], { cwd: d, env: { ...l.env, REVEZA_ESPERA_S: "60", REVEZA_ESPERA_PASSO_S: "30" }, stdio: "ignore" });
    const fim = new Promise((ok) => filho.on("exit", (code, signal) => ok({ code, signal })));
    for (let i = 0; i < 100 && !l.sonos().length; i++) await new Promise((ok) => setTimeout(ok, 50));
    const sono = Number(l.sonos()[0]);
    assert.ok(sono > 1, "a espera começou");
    const t0 = Date.now();
    filho.kill("SIGTERM");
    const r = await Promise.race([fim, new Promise((ok) => setTimeout(() => ok("preso"), 3000))]);
    assert.notEqual(r, "preso", "o lançador não saiu em 3 s");
    assert.ok(Date.now() - t0 < 1500, "saiu na hora");
    assert.equal(r.code, 143);
    await new Promise((ok) => setTimeout(ok, 100));
    assert.throws(() => process.kill(sono, 0), "o sleep da espera não ficou sobrando");
  } finally { limpar(); }
});

test("plano B versão 2 (regra 2): a pergunta leva a pasta como ela é no disco, também aberta por atalho", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["trilha"]);
    const real = path.join(d, "projeto-real");
    mkdirSync(real);
    const atalho = path.join(d, "atalho");
    symlinkSync(real, atalho);
    // o PWD com o atalho é o que um terminal ou o OpenBot deixam ao abrir a conversa nele
    const r = spawnSync(SH_DO_TESTE, [l.arq, "-p", "oi"], { cwd: atalho, env: { ...l.env, PWD: atalho }, encoding: "utf8", timeout: 20_000 });
    assert.equal(r.status, 0, r.stderr);
    const p = l.perguntas();
    assert.equal(p.length, 1);
    assert.ok(p[0].startsWith(`trilha --cwd ${realpathSync.native(real)} --pid `), p[0]);
  } finally { limpar(); }
});

test("plano B versão 2 (regra 3): o lançador novo entra por troca de arquivo, e quem espera termina com o antigo", { skip: process.platform === "win32" }, async () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["bloqueio", "bloqueio", "bloqueio", "trilha"]);
    const antes = statSync(l.arq).ino;
    const fim = rodarSolto(l, d, { REVEZA_ESPERA_S: "30" });
    await esperarSono(l);
    // a atualização refaz o lançador com outro caminho, mais comprido: o texto inteiro muda de posição
    criarLancadorClaude(path.join(d, "lancador"), `${l.cli}-de-uma-versao-nova-com-nome-bem-maior.mjs`, process.execPath);
    assert.notEqual(statSync(l.arq).ino, antes, "trocado por outro arquivo, não regravado no lugar");
    assert.ok(statSync(l.arq).mode & 0o100);
    assert.deepEqual(readdirSync(path.join(d, "lancador")), ["claude"], "sem temporário sobrando");
    const r = await fim;
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out.trim(), `dir=${l.e1} trilha=e1 args=-p oi entrada=`);
  } finally { limpar(); }
});

test("plano B versão 2 (regra 3): regravar no mesmo arquivo durante a espera também não pega quem espera", { skip: process.platform === "win32" }, async () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["bloqueio", "bloqueio", "bloqueio", "trilha"]);
    const fim = rodarSolto(l, d, { REVEZA_ESPERA_S: "30" });
    await esperarSono(l);
    // um instalador antigo grava no lugar: o shell que lê o roteiro pela posição leria isto depois da espera
    writeFileSync(l.arq, "#!/bin/sh\n" + "echo invadiu; exit 99\n".repeat(600));
    const r = await fim;
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out.trim(), `dir=${l.e1} trilha=e1 args=-p oi entrada=`);
    assert.doesNotMatch(r.out + r.err, /invadiu/);
  } finally { limpar(); }
});

test("plano B versão 2 (regra 4): comando que não conversa pergunta sem o processo e nunca espera", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["bloqueio"]);
    const comandos = [
      ["--version"], ["-v"], ["--help"], ["-h"], ["doctor"], ["update"], ["upgrade"], ["plugin", "list"], ["plugins", "list"],
      ["mcp", "list"], ["stop", "x"], ["kill", "x"], ["logs", "x"], ["rm", "x"], ["purge"], ["auto-mode"], ["import"], ["install"],
      ["accept-program"], ["accept-program", "/opt/x/git"],
    ];
    for (const args of comandos) {
      const nome = args.join(" ");
      const antes = l.perguntas().length;
      const t0 = Date.now();
      const r = spawnSync(SH_DO_TESTE, [l.arq, ...args], { cwd: d, env: { ...l.env, REVEZA_ESPERA_S: "3" }, encoding: "utf8", timeout: 20_000 });
      assert.equal(r.status, 0, `${nome}: ${r.stderr}`);
      assert.ok(Date.now() - t0 < 5000, `${nome}: não esperou`);
      assert.equal(r.stdout.trim(), `dir= trilha= args=${nome} entrada=`, nome);
      const p = l.perguntas();
      assert.equal(p.length, antes + 1, `${nome}: perguntou uma vez`);
      assert.doesNotMatch(p.at(-1), /--pid/, `${nome}: sem o processo, a nuvem não segura a conta em uso para ele`);
      assert.match(p.at(-1), /--sem-conversa/, `${nome}: o agente responde pelo que sabe, sem pedir conta nem esperar`);
    }
    // a conversa segue perguntando com o processo (e espera): o prompt solto, as opções de conversa e os comandos que
    // abrem, despacham ou reiniciam sessões, ou gastam a conta (a revisão na nuvem)
    for (const args of [["--output-format", "stream-json"], ["agents"], ["attach", "x"], ["respawn"], ["ultrareview"], ["gateway"]]) {
      const nome = args.join(" ");
      const r = spawnSync(SH_DO_TESTE, [l.arq, ...args], { cwd: d, env: { ...l.env, REVEZA_ESPERA_S: "0" }, encoding: "utf8", timeout: 20_000 });
      assert.equal(r.status, 78, `${nome}: ${r.stderr}`);
      assert.match(l.perguntas().at(-1), /--pid \d+$/, nome);
      assert.doesNotMatch(l.perguntas().at(-1), /--sem-conversa/, nome);
    }
  } finally { limpar(); }
});

test("os comandos de conta (auth, setup-token) nunca abrem na trilha: o login manual não vai para a pasta da conta do projeto", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["trilha"]);
    for (const args of [["auth", "login"], ["auth", "status"], ["auth", "logout"], ["setup-token"]]) {
      const nome = args.join(" ");
      const r = spawnSync(SH_DO_TESTE, [l.arq, ...args], { cwd: d, env: { ...l.env, REVEZA_ESPERA_S: "0" }, encoding: "utf8", timeout: 20_000 });
      assert.equal(r.status, 0, `${nome}: ${r.stderr}`);
      assert.equal(r.stdout.trim(), `dir= trilha= args=${nome} entrada=`, `${nome}: na conta em uso, sem a pasta da trilha`);
    }
    assert.equal(l.perguntas().length, 0, "nem pergunta ao agente");
  } finally { limpar(); }
});

/** As listas da 0.33.7 (vazias numa versão anterior: ali estes testes falham pelo comportamento, e não pela importação). */
const { OPCOES_ANTES_DO_COMANDO = [], COMANDOS_SO_NO_COMECO = [], COMANDOS_DE_DUAS_PALAVRAS = [], DUAS_PALAVRAS_COM_CONVERSA = [] } = programa;
const UMA_OPCAO = [["--verbose"], ["--dangerously-skip-permissions"]];
const COM_OPCAO = [...UMA_OPCAO, ["--verbose", "--dangerously-skip-permissions"], ["--dangerously-skip-permissions", "--verbose", "--verbose"]];

/** O lançador num projeto SEM conta livre e com a espera desligada: comando roda (saída 0), conversa sai 78 sem abrir. */
function rodarSemConta(l, d, args, input = "") {
  const antes = l.perguntas().length;
  const r = spawnSync(SH_DO_TESTE, [l.arq, ...args], { cwd: d, env: { ...l.env, REVEZA_ESPERA_S: "0" }, encoding: "utf8", input, timeout: 20_000 });
  return { ...r, novas: l.perguntas().slice(antes) };
}

test("lançador (0.33.7): opção sem valor antes do comando não faz dele uma conversa, e os escondidos também não esperam", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["bloqueio"]);
    const soltos = [["workspace-trust", "--json"], ["edit-hook", "--json"], ["project", "purge"], ["project", "purge", "--dry-run"], ["sandbox", "status"]];
    const comandos = [
      ["accept-program"], ["mcp", "list"], ["doctor"], ["update"], ["upgrade"], ["plugin", "list"], ["plugins", "list"], ["purge"], ["auto-mode"],
      ["import"], ["install"], ["--version"], ["-v"], ["--help"], ["-h"], ...soltos,
    ];
    // cada comando com uma das opções (as duas se revezam), e um deles com todas as combinações
    // o vizinho de um que conversa, e a opção que abre conversa depois do "--", onde é só o texto de outro programa
    const vizinhos = [["auto-mode", "config"], ["plugin", "install", "eval"], ["mcp", "add", "x", "--", "echo", "--bg"], ["--verbose", "mcp", "add", "x", "--", "echo", "--tmux"], ["mcp", "add", "x", "-e", "A=--bg"]];
    const casos = [...soltos, ...vizinhos, ...comandos.map((c, i) => [...UMA_OPCAO[i % 2], ...c]), ...COM_OPCAO.map((o) => [...o, "mcp", "list"])];
    for (const args of casos) {
      const nome = args.join(" ");
      const r = rodarSemConta(l, d, args, "entrada do comando");
      assert.equal(r.status, 0, `${nome}: ${r.stderr}`);
      assert.equal(r.stdout.trim(), `dir= trilha= args=${nome} entrada=entrada do comando`, `${nome}: os argumentos e a entrada chegam inteiros`);
      assert.equal(r.novas.length, 1, `${nome}: perguntou uma vez`);
      assert.match(r.novas[0], /--sem-conversa/, `${nome}: o agente responde pelo que sabe`);
      assert.doesNotMatch(r.novas[0], /--pid/, `${nome}: sem o processo`);
    }
  } finally { limpar(); }
});

test("lançador (0.33.7): o login feito à mão com uma opção antes também não vai para a pasta da conta do projeto", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["trilha"]);
    for (const args of COM_OPCAO.flatMap((o) => [[...o, "auth", "login"], [...o, "setup-token"]])) {
      const nome = args.join(" ");
      const r = rodarSemConta(l, d, args);
      assert.equal(r.status, 0, `${nome}: ${r.stderr}`);
      assert.equal(r.stdout.trim(), `dir= trilha= args=${nome} entrada=`, `${nome}: na conta em uso, sem a pasta da trilha`);
      assert.equal(r.novas.length, 0, `${nome}: nem pergunta ao agente`);
    }
  } finally { limpar(); }
});

test("lançador (0.33.7): na dúvida é conversa: um pedido nunca vira comando e abre fora da conta do projeto", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["bloqueio"]);
    const casos = [
      // só valem como a primeira palavra: com uma opção antes, o Claude Code os lê como o texto do pedido
      ["--verbose", "logs", "x"], ["--verbose", "stop", "x"], ["--dangerously-skip-permissions", "rm", "x"], ["--dangerously-skip-permissions", "kill", "x"],
      // opção com valor, de valor opcional, de vários valores, com "=", desconhecida: a palavra seguinte pode ser o valor dela
      ["--model", "haiku", "mcp", "list"], ["--debug", "mcp", "list"], ["-d", "auth", "login"], ["--allowedTools", "Bash", "mcp"], ["--resume", "mcp"],
      ["--verbose", "--debug", "mcp"], ["--verbose", "--model", "haiku", "mcp"], ["--verbose=true", "mcp"], ["--opcao-nova", "mcp"], ["-c", "auth", "status"],
      // o pedido sem tela e o texto depois de "--"
      ["-p", "mcp"], ["--verbose", "-p", "mcp"], ["-p", "--verbose", "auth", "login"], ["--verbose", "--print", "auth"], ["--", "mcp", "list"], ["--verbose", "--", "mcp"],
      // o nome do comando dentro de um texto só, ou depois de outra palavra
      ["mcp list"], ["--verbose", "mcp list"], ["project purge"], ["project purge", ""], ["--verbose", "sandbox status"], ["--verbose", "oi", "mcp"], ["", "mcp"], ["--verbose", "", "mcp"],
      // o começo de um pedido
      ["project"], ["project", "oi"], ["--verbose", "project", "oi"], ["sandbox"], ["sandbox", "oi"], ["purge project"], ["project", "", "purge"],
      // chamam o modelo, embora a primeira palavra seja de um comando que não conversa
      ["plugin", "eval"], ["plugin", "eval", "x", "--json"], ["--verbose", "plugins", "eval", "x"], ["auto-mode", "critique"], ["--dangerously-skip-permissions", "auto-mode", "critique"],
      // uma conversa em segundo plano ou no tmux, com o comando como texto
      ["mcp", "--bg"], ["--verbose", "mcp", "list", "--bg"], ["doctor", "--background"], ["auth", "status", "--bg"], ["--dangerously-skip-permissions", "auth", "login", "--bg"],
      ["logs", "--bg"], ["--bg", "mcp"], ["mcp", "list", "--worktree", "x", "--tmux"], ["sandbox", "status", "-w", "x", "--tmux=classic"],
      // deixaram de ser comando do Claude Code: hoje são o texto de um pedido
      ["config"], ["config", "list"], ["--verbose", "config"], ["migrate-installer"], ["--dangerously-skip-permissions", "migrate-installer"],
      // opções sozinhas, como o OpenBot e o terminal abrem uma conversa
      [], ["--verbose"], ["--dangerously-skip-permissions"], ["--verbose", "--output-format", "stream-json"], ["--output-format", "stream-json", "--verbose"],
    ];
    for (const args of casos) {
      const nome = JSON.stringify(args);
      const r = rodarSemConta(l, d, args);
      assert.equal(r.status, 78, `${nome}: ${r.stdout}${r.stderr}`);
      assert.equal(r.stdout, "", `${nome}: não abriu fora da conta do projeto`);
      assert.equal(r.novas.length, 1, nome);
      assert.match(r.novas[0], /--pid \d+$/, `${nome}: pergunta com o processo, como toda conversa`);
    }
  } finally { limpar(); }
});

test("lançador (0.33.7): os argumentos chegam inteiros ao assistente, na mesma ordem", { skip: process.platform === "win32" }, () => {
  const { d, limpar } = pasta();
  try {
    const l = montarEspera(d, ["trilha"]);
    writeFileSync(path.join(d, "bin-real", "claude"), '#!/bin/sh\nfor x in "$@"; do printf "[%s]" "$x"; done\n', { mode: 0o755 });
    for (const args of [
      ["--verbose", "mcp", "add", "x", "--", "um dois", "", "*", "$HOME", "`id`", "a'b\"c", "\\n", "linha 1\nlinha 2"],
      ["--verbose", "--dangerously-skip-permissions", "auth", "login", "", "x y"], ["kill", "", "a b"], ["project", "purge", "um dois", ""],
      ["--verbose", "-p", "um  dois", "", "*"], ["--dangerously-skip-permissions", ""],
    ]) {
      const r = rodarSemConta(l, d, args);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, args.map((x) => `[${x}]`).join(""));
    }
  } finally { limpar(); }
});

test("plano B versão 2 (regra 5): número com zero à esquerda vale em decimal, e o passo fica entre 1 e 60 s sem passar do prazo", { skip: process.platform === "win32" }, async () => {
  {
    // 08 é octal inválido no $(( )): a conta derrubava o lançador
    const { d, limpar } = pasta();
    try {
      const l = montarEspera(d, ["bloqueio", "trilha"]);
      const r = l.rodar({ REVEZA_ESPERA_S: "08", REVEZA_ESPERA_PASSO_S: "01" });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.trim(), `dir=${l.e1} trilha=e1 args=-p oi entrada=`);
      assert.match(r.stderr, /por até 1 min/);
      assert.deepEqual(l.tempos(), ["1"]);
    } finally { limpar(); }
  }
  {
    // passo 00 virava sleep 0 e a espera perguntava sem pausa; o último sono é o que falta até o prazo
    const { d, limpar } = pasta();
    try {
      const l = montarEspera(d, ["bloqueio"]);
      const r = l.rodar({ REVEZA_ESPERA_S: "2", REVEZA_ESPERA_PASSO_S: "00" });
      assert.equal(r.status, 78, r.stderr);
      assert.ok(l.perguntas().length <= 3, `perguntou ${l.perguntas().length} vezes em 2 s`);
      assert.ok(l.tempos().length >= 1 && l.tempos().every((s) => Number(s) >= 1 && Number(s) <= 2), `sonos: ${l.tempos().join(",")}`);
      assert.ok(r.ms < 6000, `${r.ms} ms`);
    } finally { limpar(); }
  }
  {
    // passo acima de 60 vira 60: com 300, a espera de 12 min passaria dos 15 min do OpenBot
    const { d, limpar } = pasta();
    try {
      const l = montarEspera(d, ["bloqueio", "trilha"]);
      const fim = rodarSolto(l, d, { REVEZA_ESPERA_S: "100", REVEZA_ESPERA_PASSO_S: "300" });
      await esperarSono(l);
      assert.deepEqual(l.tempos(), ["60"]);
      process.kill(Number(l.sonos()[0]), "SIGTERM");
      const r = await fim;
      assert.equal(r.code, 0, r.err);
      assert.equal(r.out.trim(), `dir=${l.e1} trilha=e1 args=-p oi entrada=`);
    } finally { limpar(); }
  }
  {
    // mais de 5 dígitos não é um prazo: vale o padrão de 12 min
    const { d, limpar } = pasta();
    try {
      const l = montarEspera(d, ["bloqueio", "trilha"]);
      const r = l.rodar({ REVEZA_ESPERA_S: "0000001234567", REVEZA_ESPERA_PASSO_S: "1" });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /por até 12 min/);
    } finally { limpar(); }
  }
});

test("plano B versão 2 (regra 5): o lançador que acha a si mesmo para antes de perguntar e de esperar", { skip: process.platform === "win32" }, () => {
  for (const jeito of ["REVEZA_CLAUDE_REAL", "atalho no PATH"]) {
    const { d, limpar } = pasta();
    try {
      const l = montarEspera(d, ["bloqueio"]);
      let extra = { REVEZA_CLAUDE_REAL: l.arq };
      if (jeito !== "REVEZA_CLAUDE_REAL") {
        const outra = path.join(d, "outra-pasta");
        mkdirSync(outra);
        symlinkSync(l.arq, path.join(outra, "claude"));
        extra = { PATH: `${path.join(d, "lancador")}:${outra}:${l.env.PATH.split(":").slice(1).join(":")}` };
      }
      const r = l.rodar({ ...extra, REVEZA_ESPERA_S: "30" });
      assert.equal(r.status, 127, `${jeito}: ${r.stderr}`);
      assert.match(r.stderr, /o próprio lançador/, jeito);
      assert.equal(l.perguntas().length, 0, `${jeito}: não perguntou`);
      assert.ok(r.ms < 5000, `${jeito}: não esperou (${r.ms} ms)`);
    } finally { limpar(); }
  }
});

test("plano B versão 2 (regra 5): agente sem responder na primeira pergunta, tenta mais 2 vezes e abre na conta em uso com aviso", { skip: process.platform === "win32" }, () => {
  const casos = [
    { roteiro: ["sem-resposta"], args: ["-p", "oi"], perguntas: 3, saida: "principal", aviso: true },
    { roteiro: ["sem-resposta", "trilha"], args: ["-p", "oi"], perguntas: 2, saida: "trilha", aviso: false },
    { roteiro: ["sem-resposta", "bloqueio", "trilha"], args: ["-p", "oi"], perguntas: 3, saida: "trilha", aviso: false },
    // erro no cli (exceção) ou node que sumiu: o mesmo da falta de resposta, em vez de abrir calado na conta em uso
    { roteiro: ["erro"], args: ["-p", "oi"], perguntas: 3, saida: "principal", aviso: true },
    { roteiro: ["sumiu", "erro", "trilha"], args: ["-p", "oi"], perguntas: 3, saida: "trilha", aviso: false },
    // o comando que não conversa abre na conta em uso de qualquer jeito: não tenta de novo
    { roteiro: ["sem-resposta"], args: ["--version"], perguntas: 1, saida: "principal", aviso: false },
  ];
  for (const c of casos) {
    const { d, limpar } = pasta();
    try {
      const l = montarEspera(d, c.roteiro);
      const nome = `${c.roteiro.join(",")} ${c.args.join(" ")}`;
      const t0 = Date.now();
      const r = spawnSync(SH_DO_TESTE, [l.arq, ...c.args], { cwd: d, env: { ...l.env, REVEZA_ESPERA_S: "30" }, encoding: "utf8", timeout: 20_000 });
      assert.equal(r.status, 0, `${nome}: ${r.stderr}`);
      const dir = c.saida === "trilha" ? `dir=${l.e1} trilha=e1` : "dir= trilha=";
      assert.equal(r.stdout.trim(), `${dir} args=${c.args.join(" ")} entrada=`, nome);
      assert.equal(l.perguntas().length, c.perguntas, nome);
      assert.equal(/o agente do Reveza não respondeu/.test(r.stderr), c.aviso, `${nome}: ${r.stderr}`);
      assert.ok(Date.now() - t0 < (c.perguntas === 3 && c.saida === "principal" ? 8000 : 15_000), nome);
    } finally { limpar(); }
  }
});

/** O Claude Code de verdade deste computador (não o lançador), ou null. */
function claudeDeVerdade() {
  const pastas = [...(process.env.PATH || "").split(path.delimiter), path.join(os.homedir(), ".local", "bin")];
  for (const p of pastas) {
    if (!p) continue;
    const arq = path.join(p, "claude");
    try {
      if (!statSync(arq).isFile()) continue;
      const inicio = readFileSync(arq).subarray(0, 300).toString("utf8");
      if (inicio.includes("Reveza AI: lançador")) continue;
      return arq;
    } catch {
      continue;
    }
  }
  return null;
}

test("plano B versão 2 (regra 4): todo comando da ajuda do Claude Code instalado está classificado de propósito", { skip: process.platform === "win32" }, (t) => {
  const real = claudeDeVerdade();
  if (!real) return t.skip("sem o Claude Code neste computador");
  const r = spawnSync(real, ["--help"], { encoding: "utf8", timeout: 30_000 });
  if (r.status !== 0) return t.skip(`a ajuda do Claude Code não abriu (${r.status})`);
  const linhas = r.stdout.split("\n");
  const i = linhas.findIndex((x) => /^Commands:/.test(x));
  assert.ok(i >= 0, "a ajuda tem a seção de comandos");
  const comandos = [];
  for (const x of linhas.slice(i + 1)) {
    if (!x.trim()) break;
    const m = /^ {2}([a-z][\w-]*(?:\|[a-z][\w-]*)*)(?:\s|$)/.exec(x);
    if (m) comandos.push(...m[1].split("|"));
  }
  assert.ok(comandos.length >= 5, `achei os comandos: ${comandos.join(", ")}`);
  // "help" fica de fora de propósito (programa.mjs): pode ser o começo de um pedido, e esperar a conta é o lado seguro
  const classificados = [...COMANDOS_SEM_CONVERSA, ...COMANDOS_SO_NO_COMECO, ...COMANDOS_DE_CONTA, ...COMANDOS_COM_CONVERSA];
  const faltam = comandos.filter((c) => c !== "help" && !classificados.includes(c));
  assert.deepEqual(faltam, [], "o Claude Code tem comando novo: decida se conversa e ponha numa das listas (instalador/lib/programa.mjs)");
  const repetidos = classificados.filter((c, i) => classificados.indexOf(c) !== i);
  assert.deepEqual(repetidos, [], "cada comando numa lista só");
});

/** Roda o Claude Code de verdade numa casa vazia, sem nada do ambiente da pessoa, seis de cada vez. */
async function ajudas(real, casa, formas) {
  const env = { HOME: casa, CLAUDE_CONFIG_DIR: path.join(casa, ".claude"), PATH: process.env.PATH, TMPDIR: casa, LANG: "en_US.UTF-8", DISABLE_AUTOUPDATER: "1" };
  const uma = (args) => new Promise((ok) => {
    const p = spawn(real, args, { cwd: casa, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (b) => (out += b));
    p.stderr.on("data", (b) => (out += b));
    const teto = setTimeout(() => p.kill("SIGKILL"), 45_000);
    p.on("error", (e) => ok(e.message));
    p.on("close", () => { clearTimeout(teto); ok(out); });
  });
  const saidas = [];
  const fila = formas.map((args, i) => ({ args, i }));
  await Promise.all(Array.from({ length: 6 }, async () => { for (let x = fila.shift(); x; x = fila.shift()) saidas[x.i] = await uma(x.args); }));
  return saidas;
}

test("lançador (0.33.7): cada palavra das listas ainda é comando no Claude Code instalado, e as opções puladas não levam valor", { skip: process.platform === "win32" }, async (t) => {
  const real = claudeDeVerdade();
  if (!real) return t.skip("sem o Claude Code neste computador");
  const { d, limpar } = pasta();
  try {
    const versao = /^(\d+)\.(\d+)\.(\d+)/.exec((await ajudas(real, d, [["--version"]]))[0]);
    if (!versao) return t.skip("a versão do Claude Code não abriu");
    const [a, b, c] = versao.slice(1).map(Number);
    if (a < 2 || (a === 2 && (b < 1 || (b === 1 && c < 358)))) return t.skip(`as listas foram revistas no 2.1.358, e aqui está o ${versao[0]}`);
    assert.ok(OPCOES_ANTES_DO_COMANDO.length && COMANDOS_SO_NO_COMECO.length && COMANDOS_DE_DUAS_PALAVRAS.length, "as listas existem");
    // "claude <palavra> --help" mostra a ajuda da palavra; se ela não é comando, a ajuda geral ("claude [options] ..."). Nas de duas palavras, a
    // linha de uso tem de trazer a segunda: "claude project xx --help" mostra a de "project"
    const palavras = [...COMANDOS_SEM_CONVERSA, ...COMANDOS_DE_CONTA].filter((x) => !x.startsWith("-")).concat(COMANDOS_DE_DUAS_PALAVRAS, DUAS_PALAVRAS_COM_CONVERSA).map((x) => x.split(" "));
    const formas = [
      ["--help"], ...palavras.map((x) => [...x, "--help"]), ...palavras.map((x) => [...OPCOES_ANTES_DO_COMANDO, ...x, "--help"]),
      ...OPCOES_ANTES_DO_COMANDO.map((o) => [o, "mcp", "--help"]), ...COMANDOS_SO_NO_COMECO.map((x) => [x, "--help"]),
    ];
    const [geral, ...r] = await ajudas(real, d, formas);
    assert.match(geral, /^Usage: claude \[options\]/, "a ajuda geral começa como sempre");
    const nome = (x) => `claude ${x.join(" ")}`;
    assert.deepEqual(formas.slice(1).filter((_, i) => !r[i]).map(nome), [], "a ajuda não saiu a tempo (45 s): o computador está cheio, rode de novo");
    const segunda = (x) => [...COMANDOS_DE_DUAS_PALAVRAS, ...DUAS_PALAVRAS_COM_CONVERSA].find((y) => x.join(" ").includes(`${y} --help`))?.split(" ")[1] ?? "";
    const errados = formas.slice(1).filter((x, i) => !new RegExp(`^Usage: claude [a-z][a-z|-]*${segunda(x) && ` ${segunda(x)}\\b`}`).test(r[i])).map(nome);
    assert.deepEqual(errados, [], "não é mais comando: hoje é o texto de um pedido, e o lançador o abriria fora da conta do projeto (instalador/lib/programa.mjs)");
    for (const o of OPCOES_ANTES_DO_COMANDO) assert.match(geral, new RegExp(`^ +${o}(?: {2,}\\S.*)?$`, "m"), `${o} segue sem valor na ajuda`);
  } finally { limpar(); }
});

test("Windows: o reveza.cmd roda em UTF-8 (caminho com acento), volta à página de código e devolve a saída do agente", () => {
  const t = lancadorWindows("C:\\Program Files\\nodejs\\node.exe", "C:\\Users\\João Silva\\.reveza\\app\\agente\\dist\\src\\cli.js");
  const linhas = t.split("\r\n");
  assert.ok(!t.replace(/\r\n/g, "").includes("\n"), "linhas do Windows");
  const utf8 = linhas.indexOf("chcp 65001 >nul");
  const node = linhas.findIndex((l) => l.includes("João Silva"));
  assert.ok(utf8 > 0 && node > utf8, "o caminho com acento só é lido depois de passar para UTF-8");
  assert.ok(linhas.slice(0, utf8).every((l) => /^[\x20-\x7e]*$/.test(l)), "antes do chcp, só ASCII");
  assert.equal(linhas[node], '"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\João Silva\\.reveza\\app\\agente\\dist\\src\\cli.js" %*');
  assert.ok(linhas.includes("if defined REVEZA_CP chcp %REVEZA_CP% >nul") && linhas.includes("exit /b %REVEZA_SAIDA%"));
  // no Windows o PATH vai para o Path do usuário (o instalador pergunta antes); sem isso, mostra o caminho do reveza.cmd
  assert.deepEqual(linhaPath("C:\\Users\\x\\.reveza\\bin", "", true), { arquivo: "HKCU\\Environment", linha: "C:\\Users\\x\\.reveza\\bin\\reveza.cmd" });
});

test("erro do build mostra o começo, não o fim da pilha", async () => {
  const { trechoDoErro } = await import("../lib/painel.mjs");
  const t = trechoDoErro("vite v8\ntransforming...\nerror during build:\nError: faltou react-is\n    at x (a.js:1)\n    at y (b.js:2)");
  assert.match(t, /^error during build:\nError: faltou react-is$/);
});

test("filhos do instalador não herdam token nem senha", async () => {
  const { ambienteLimpo } = await import("../lib/programa.mjs");
  process.env.VERCEL_TOKEN = "v";
  process.env.REVEZA_ADMIN_SENHA = "SenhaForte123";
  try {
    const e = ambienteLimpo({ REVEZA_SENHA: "so-para-este" });
    assert.equal(e.VERCEL_TOKEN, undefined);
    assert.equal(e.REVEZA_ADMIN_SENHA, undefined);
    assert.equal(e.REVEZA_SENHA, "so-para-este");
    assert.equal(e.PATH, process.env.PATH);
  } finally {
    delete process.env.VERCEL_TOKEN;
    delete process.env.REVEZA_ADMIN_SENHA;
  }
});

test("Vercel: conexão que cai no meio é tentada de novo; erro que não é de rede não", async () => {
  let n = 0;
  const f = async () => {
    if (++n < 3) { const e = new TypeError("fetch failed"); e.cause = { message: "other side closed" }; throw e; }
    return new Response(JSON.stringify({ user: { username: "x" } }), { status: 200 });
  };
  const v = new Vercel("t", { fetch: f, esperar: async () => {} });
  assert.deepEqual(await v.pedir("GET", "/v2/user"), { user: { username: "x" } });
  assert.equal(n, 3);
  const v2 = new Vercel("t", { fetch: async () => { throw new Error("certificado inválido"); }, esperar: async () => {} });
  await assert.rejects(v2.pedir("GET", "/v2/user"), /certificado/);
});

test("conta os componentes do React Bits pela saída do script do painel", async () => {
  const { contarComponentes } = await import("../lib/painel.mjs");
  assert.equal(contarComponentes("baixados: CountUp, Aurora\njá estavam: BlurText  (use --forcar para baixar de novo)\npronto: /x"), 3);
  assert.equal(contarComponentes("pronto: /x"), 0);
});

test("a troca que valia no computador vai para a nuvem nova", async () => {
  const { trocaLocal } = await import("../instalar.mjs");
  const { d, limpar } = pasta();
  try {
    const arq = path.join(d, "estado.json");
    writeFileSync(arq, JSON.stringify({ config: { auto: true, modo: "limite", aviso: 90, troca: 95, intervaloS: 5 } }));
    assert.deepEqual(trocaLocal(arq), { auto: true, modo: "limite", aviso: 90, troca: 95 });
    writeFileSync(arq, JSON.stringify({ config: { auto: false, modo: "limiar", aviso: 97, troca: 95 } }));
    assert.deepEqual(trocaLocal(arq), { auto: false, modo: "limiar", aviso: 90, troca: 95 }, "limiares invertidos voltam ao padrão");
    assert.equal(trocaLocal(path.join(d, "nada.json")), null);
  } finally { limpar(); }
});

test("código de acesso do painel: o instalador lê o rvzc_ (só pede para entrar) e recusa os antigos, que levavam a frase", async () => {
  const { lerCodigoDeAcesso } = await import("../instalar.mjs");
  const a = { u: "https://abcdefghijklmnopqrst.supabase.co", k: "chave-publica", e: "pc-1@computadores.reveza.invalid", s: "s".repeat(48) };
  const codigo = "rvzc_" + Buffer.from(JSON.stringify(a)).toString("base64url");
  assert.deepEqual(lerCodigoDeAcesso(codigo), { url: a.u, anon: a.k, email: a.e, senha: a.s });
  assert.deepEqual(lerCodigoDeAcesso(`  ${codigo}\n`), { url: a.u, anon: a.k, email: a.e, senha: a.s }, "colado com espaço");
  assert.equal(lerCodigoDeAcesso("rvzc_" + Buffer.from("{}").toString("base64url")), null);
  assert.equal(lerCodigoDeAcesso("rvzc_!!"), null);
  assert.equal(lerCodigoDeAcesso("qualquer coisa"), null);
  // o de um passo só (rvzl_, com a frase do cofre) e o de antes (rvzpc_) não valem mais: o instalador pede um código novo
  const rvzl = "rvzl_" + Buffer.from(JSON.stringify({ ...a, f: "abacate bola casa dado elefante faca" })).toString("base64url");
  assert.deepEqual(lerCodigoDeAcesso(rvzl), { antigo: true });
  assert.deepEqual(lerCodigoDeAcesso("rvzpc_" + Buffer.from(JSON.stringify(a)).toString("base64url")), { antigo: true });
  // e a mensagem é clara
  const fonte = (await import("node:fs")).readFileSync(new URL("../instalar.mjs", import.meta.url), "utf8");
  assert.match(fonte, /gere um código novo no painel/);
});

test("dependências só pelas versões travadas: npm ci, sem script de terceiros, com package-lock.json no repositório", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const raiz = new URL("../../", import.meta.url).pathname;
  for (const p of ["agente", "painel"]) assert.ok(existsSync(`${raiz}${p}/package-lock.json`), `${p}/package-lock.json`);
  for (const f of ["instalador/lib/programa.mjs", "instalador/lib/painel.mjs", "instalador/instalar.mjs"]) {
    const fonte = readFileSync(`${raiz}${f}`, "utf8");
    assert.ok(!/rodar\(npm, \["install"/.test(fonte), `${f} ainda usa npm install`);
    for (const m of fonte.matchAll(/rodar\(npm, \["ci"([^\]]*)\]/g)) assert.match(m[1], /--ignore-scripts/, `${f}: npm ci sem --ignore-scripts`);
  }
});

test("programa: copia mesmo quando o repositório vem de dentro de node_modules (npx github:...), sem levar node_modules e dist", async () => {
  const { copiarPrograma } = await import("../lib/programa.mjs");
  const { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } = await import("node:fs");
  const os = await import("node:os");
  const base = mkdtempSync(path.join(os.tmpdir(), "reveza-copia-"));
  try {
    // como o npx deixa: ~/.npm/_npx/<hash>/node_modules/reveza
    const raiz = path.join(base, "_npx", "abc", "node_modules", "reveza");
    for (const f of ["agente/package.json", "agente/package-lock.json", "agente/src/cli.ts", "agente/node_modules/x/index.js", "agente/dist/src/cli.js", "mod/hooks/register.ts", "LICENSE"]) {
      mkdirSync(path.dirname(path.join(raiz, f)), { recursive: true });
      writeFileSync(path.join(raiz, f), "x");
    }
    const destino = path.join(base, "app.novo");
    copiarPrograma(raiz, destino);
    for (const f of ["agente/package.json", "agente/package-lock.json", "agente/src/cli.ts", "mod/hooks/register.ts", "LICENSE"]) assert.ok(existsSync(path.join(destino, f)), f);
    for (const f of ["agente/node_modules", "agente/dist"]) assert.ok(!existsSync(path.join(destino, f)), f);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("atualizar um computador ligado (sem ref da nuvem) não pede token: só o programa dele", () => {
  const ligado = { nuvem: { url: "https://abcdefghijklmnopqrst.supabase.co", anon: "x" }, painel: null };
  const principal = { nuvem: { ref: "abcdefghijklmnopqrst", url: "https://abcdefghijklmnopqrst.supabase.co", anon: "x", adminId: "a" } };
  assert.equal(soEsteComputador(ligado, true), true);
  assert.equal(soEsteComputador(principal, true), false, "o computador que criou a instalação ainda pode atualizar a nuvem");
  assert.equal(soEsteComputador(ligado, false), false, "sem --atualizar não vale");
  assert.equal(soEsteComputador({ nuvem: null }, true), false);
  assert.equal(soEsteComputador(null, true), false);
});

test("o instalacao.json sai logo depois do serviço, com o que já se sabe, e de novo no fim (instalação que parou antes do fim)", () => {
  // depois da nuvem e do serviço, antes do painel: a nuvem inteira, o painel ainda não
  const ctx = { app: "/x/app", sombra: false, semServico: false, url: "https://abcdefghijklmnopqrst.supabase.co", ref: "abcdefghijklmnopqrst", anon: "a", adminId: "ad", vapidPublica: "v" };
  const antes = dadosDaInstalacao(ctx, null);
  assert.deepEqual(antes.nuvem, { ref: "abcdefghijklmnopqrst", url: ctx.url, anon: "a", adminId: "ad", vapidPublica: "v" });
  assert.equal(antes.painel, null);
  // computador ligado pelo código do painel: só url e chave pública, sem ref (o --atualizar dele é só do programa)
  const ligado = dadosDaInstalacao({ app: "/x/app", ligado: { url: ctx.url, anon: "a" } }, null);
  assert.equal(soEsteComputador(ligado, true), true);
  // o computador que criou a instalação, revogado e de volta com --ligar: segue cuidando da nuvem; em outra nuvem, não
  const volta = dadosDaInstalacao({ app: "/x/app", ligado: { url: ctx.url, anon: "nova" } }, antes);
  assert.deepEqual(volta.nuvem, { ref: "abcdefghijklmnopqrst", url: ctx.url, anon: "nova", adminId: "ad", vapidPublica: "v" });
  assert.equal(soEsteComputador(volta, true), false);
  assert.deepEqual(dadosDaInstalacao({ app: "/x/app", ligado: { url: "https://outra.supabase.co", anon: "o" } }, antes).nuvem, { url: "https://outra.supabase.co", anon: "o" });
  // o --ligar confere antes de guardar se o acesso é desta instalação; a nuvem nova que o instalador cria não passa por isso
  const chamadas = [...readFileSync(new URL("../instalar.mjs", import.meta.url), "utf8").matchAll(/\["nuvem", "entrar"[^\]]*\]/g)].map((m) => m[0].includes('"--para-ligar"'));
  assert.deepEqual(chamadas, [false, true]);
  // atualização: o que a instalação já tinha fica
  const inst = { instaladoEm: "2026-10-01T00:00:00.000Z", nuvem: { url: ctx.url, anon: "a" }, painel: { url: "https://p" } };
  const depois = dadosDaInstalacao({ app: "/x/app" }, inst);
  assert.equal(depois.instaladoEm, inst.instaladoEm);
  assert.deepEqual(depois.painel, inst.painel);
  // a ordem no instalador: gravado logo depois do serviço, antes do painel, das contas e dos alertas
  const fonte = readFileSync(new URL("../instalar.mjs", import.meta.url), "utf8");
  const servico = fonte.indexOf("await servico(ctx);");
  const gravado = fonte.indexOf("gravarInstalacao(ARQ_INST, dadosDaInstalacao(ctx, inst));", servico);
  assert.ok(servico > 0 && gravado > servico && gravado < fonte.indexOf('etapa("painel")', servico), "gravado logo depois do serviço");
});

test("sem instalacao.json: reconhece a instalação pelo ponte.json e pelo comando reveza, em qualquer sistema", () => {
  const casa = "/casa/.reveza";
  const bin = path.join(casa, "bin");
  // disco de mentira: o que existe e o que se lê, com caminhos do Unix e do Windows
  const disco = (arquivos, programas) => ({
    ler: (f) => { if (f in arquivos) return arquivos[f]; throw Object.assign(new Error("não existe"), { code: "ENOENT" }); },
    haArquivo: (f) => programas.some((a) => f === path.join(a, "agente", "dist", "src", "cli.js")),
  });
  const ponte = { [path.join(casa, "ponte.json")]: JSON.stringify({ porta: 7788, pid: 1, sombra: false }) };
  // o agente nunca rodou aqui: nada a reconhecer, a recusa de antes continua
  assert.equal(instalacaoNoDisco({ base: casa, bin, ...disco({}, [path.join(casa, "app")]) }), null);
  assert.equal(instalacaoNoDisco({ base: casa, bin, ...disco({ [path.join(casa, "ponte.json")]: "quebrado" }, [path.join(casa, "app")]) }), null);
  // pasta padrão
  const padrao = instalacaoNoDisco({ base: casa, bin, ...disco(ponte, [path.join(casa, "app")]) });
  assert.deepEqual(padrao, { app: path.join(casa, "app"), sombra: false, semServico: false, nuvem: null, painel: null, recuperada: true });
  // instalada com --pasta: o comando reveza aponta para ela
  const lancador = { ...ponte, [path.join(bin, "reveza")]: '#!/bin/sh\nexec "/usr/bin/node" "/opt/meu reveza/agente/dist/src/cli.js" "$@"\n' };
  assert.equal(instalacaoNoDisco({ base: casa, bin, ...disco(lancador, ["/opt/meu reveza", path.join(casa, "app")]) }).app, "/opt/meu reveza");
  // lançador do Windows (de qualquer versão: o formato é o mesmo desde a 0.1.0)
  const cmd = { ...ponte, [path.join(bin, "reveza.cmd")]: '@echo off\r\n"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\ana\\.reveza\\app\\agente\\dist\\src\\cli.js" %*\r\n' };
  assert.equal(instalacaoNoDisco({ base: casa, bin, ...disco(cmd, ["C:\\Users\\ana\\.reveza\\app"]) }).app, "C:\\Users\\ana\\.reveza\\app");
  // o lançador aponta para uma pasta que sumiu: fica a pasta padrão
  assert.equal(instalacaoNoDisco({ base: casa, bin, ...disco(lancador, [path.join(casa, "app")]) }).app, path.join(casa, "app"));
  // sem o programa no disco não há o que atualizar
  assert.equal(instalacaoNoDisco({ base: casa, bin, ...disco(lancador, []) }), null);
  // modo sombra vem do ponte.json
  const sombra = { [path.join(casa, "ponte.json")]: JSON.stringify({ porta: 7788, pid: 1, sombra: true }) };
  assert.equal(instalacaoNoDisco({ base: casa, bin, ...disco(sombra, [path.join(casa, "app")]) }).sombra, true);
});

test("instalação reconhecida no disco: serviço só se o gerenciador responde; sombra e nuvem perguntadas ao programa", () => {
  const inst = { app: "/a", sombra: false, semServico: false, nuvem: null, painel: null, recuperada: true };
  const identidade = { url: "https://abcdefghijklmnopqrst.supabase.co", chavePublica: "pub" };
  // serviço instalado e o gerenciador responde: segue com serviço, sombra do serviço, nuvem sem ref (só este computador)
  const comServico = completarRecuperada(inst, { servico: { instalado: true, gerenciador: true, sombra: true }, identidade });
  assert.equal(comServico.semServico, false);
  assert.equal(comServico.sombra, true);
  assert.deepEqual(comServico.nuvem, { url: identidade.url, anon: "pub" });
  assert.equal(soEsteComputador(comServico, true), true);
  // WSL sem systemd: a unidade está no disco, o gerenciador não responde; instalar o serviço voltaria a atualização atrás
  assert.equal(completarRecuperada(inst, { servico: { instalado: true, gerenciador: false, sombra: false } }).semServico, true);
  // sem serviço, ou o programa não respondeu: sem serviço, sem nuvem, sombra de antes
  assert.equal(completarRecuperada(inst, { servico: { instalado: false } }).semServico, true);
  const mudo = completarRecuperada(inst, {}, { sombra: true });
  assert.deepEqual([mudo.semServico, mudo.sombra, mudo.nuvem], [true, true, null]);
  // --sem-servico pedido vale mesmo com serviço
  assert.equal(completarRecuperada(inst, { servico: { instalado: true, sombra: false } }, { semServico: true }).semServico, true);
  // a conferência já decidiu a sombra (--sombra, --sair-da-sombra ou pergunta): o serviço não desfaz
  assert.equal(completarRecuperada(inst, { servico: { instalado: true, sombra: true } }, { sombra: false, sombraDecidida: true }).sombra, false);
  // identidade incompleta não vira nuvem
  assert.equal(completarRecuperada(inst, { identidade: { url: identidade.url } }).nuvem, null);
});

test("sem nuvem continua sem nuvem numa atualização ou sem perguntas, a não ser com --com-nuvem", () => {
  const semNuvem = { nuvem: null };
  assert.equal(semNuvemPrevisto({ inst: semNuvem, atualizar: true }), true);
  assert.equal(semNuvemPrevisto({ inst: semNuvem, semPerguntas: true }), true);
  assert.equal(semNuvemPrevisto({ inst: semNuvem }), false, "com perguntas, numa instalação, a nuvem é oferecida");
  assert.equal(semNuvemPrevisto({ inst: semNuvem, atualizar: true, comNuvem: true }), false);
  assert.equal(semNuvemPrevisto({ inst: { nuvem: { url: "u" } }, atualizar: true }), false);
  assert.equal(semNuvemPrevisto({ inst: null, atualizar: true }), false);
  assert.equal(semNuvemPrevisto({ inst: { nuvem: { url: "u" } }, semNuvem: true }), true);
});

test("antes de atualizar: cópia conferida do estado, sem o programa, e só as 2 cópias mais novas ficam", () => {
  const base = mkdtempSync(path.join(os.tmpdir(), "reveza-copia-"));
  try {
    writeFileSync(path.join(base, "estado.json"), '{"versao":1}');
    writeFileSync(path.join(base, "instalacao.json"), '{"versao":"0.1.5"}');
    mkdirSync(path.join(base, "contas", "a1"), { recursive: true });
    writeFileSync(path.join(base, "contas", "a1", ".credentials.json"), '{"claudeAiOauth":{}}');
    mkdirSync(path.join(base, "app", "agente"), { recursive: true });
    writeFileSync(path.join(base, "app", "agente", "x.js"), "programa");
    mkdirSync(path.join(base, "logs"), { recursive: true });
    mkdirSync(path.join(base, "copias"), { recursive: true });
    writeFileSync(path.join(base, "copias", "principal-123.json"), "{}");
    const c = copiarEstado(base, "antes-0.1.6", { agora: new Date("2026-10-12T03:00:00Z") });
    assert.equal(readFileSync(path.join(c, "contas", "a1", ".credentials.json"), "utf8"), '{"claudeAiOauth":{}}');
    assert.equal(readFileSync(path.join(c, "estado.json"), "utf8"), '{"versao":1}');
    assert.ok(!existsSync(path.join(c, "app")), "o programa não entra na cópia");
    assert.ok(!existsSync(path.join(c, "logs")));
    for (let i = 1; i <= 6; i++) copiarEstado(base, "antes-x", { agora: new Date(Date.UTC(2026, 9, 12, 4, i)) });
    const datadas = readdirSync(path.join(base, "copias")).filter((n) => /^\d{8}-/.test(n));
    assert.deepEqual(datadas.sort().map((n) => n.slice(0, 15)), ["20261012-040500", "20261012-040600"], "só as 2 mais novas");
    assert.ok(!datadas.some((n) => n.startsWith("20261012-030000")), "a mais velha saiu");
    assert.ok(existsSync(path.join(base, "copias", "principal-123.json")), "a cópia de login antigo da principal fica");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("atualização que não subiu: o programa anterior volta, a configuração volta da cópia e os logins ficam os mais novos", () => {
  const base = mkdtempSync(path.join(os.tmpdir(), "reveza-volta-"));
  try {
    const app = path.join(base, "app");
    mkdirSync(path.join(base, "app.anterior"), { recursive: true });
    writeFileSync(path.join(base, "app.anterior", "v"), "0.1.5");
    mkdirSync(app, { recursive: true });
    writeFileSync(path.join(app, "v"), "0.1.6");
    writeFileSync(path.join(base, "estado.json"), '{"formato":"novo"}');
    mkdirSync(path.join(base, "contas", "a1"), { recursive: true });
    writeFileSync(path.join(base, "contas", "a1", ".credentials.json"), "token-antigo");
    const copia = copiarEstado(base, "antes-0.1.6");
    writeFileSync(path.join(base, "estado.json"), '{"formato":"escrito-pela-nova"}');
    writeFileSync(path.join(base, "contas", "a1", ".credentials.json"), "token-renovado");
    assert.equal(voltarAtualizacao(app, base, copia), true);
    assert.equal(readFileSync(path.join(app, "v"), "utf8"), "0.1.5");
    assert.equal(readFileSync(path.join(base, "app.falhou", "v"), "utf8"), "0.1.6", "a versão que falhou fica para olhar");
    assert.equal(readFileSync(path.join(base, "estado.json"), "utf8"), '{"formato":"novo"}');
    assert.equal(readFileSync(path.join(base, "contas", "a1", ".credentials.json"), "utf8"), "token-renovado", "login renovado não volta para o antigo");
    assert.equal(voltarAtualizacao(app, base, copia), false, "sem anterior, não há para onde voltar");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("atualização que não subiu: a marca do login guardado que veio na cópia vira dúvida, e o resto do estado fica igual (0.32.0)", () => {
  const base = mkdtempSync(path.join(os.tmpdir(), "reveza-volta-"));
  try {
    const app = path.join(base, "app");
    const estado = (marca) => ({ contas: { a1: { email: "a@exemplo.com" } }, guardado: { conta: "a1", marca, girados: ["x"], ordem: 7 }, ativa: "a1" });
    for (const [marca, texto] of [["baixa"], ["de_pe"], ["talvez"], [null, "{lixo"]]) {
      mkdirSync(`${app}.anterior`, { recursive: true });
      writeFileSync(path.join(base, "estado.json"), texto ?? JSON.stringify(estado(marca)));
      const copia = copiarEstado(base, `antes-${marca}`);
      assert.equal(voltarAtualizacao(app, base, copia), true);
      const ficou = readFileSync(path.join(base, "estado.json"), "utf8");
      if (texto) assert.equal(ficou, texto, "ilegível fica como está: o agente sabe o que fazer");
      else assert.deepEqual(JSON.parse(ficou), estado("talvez"), marca);
      assert.equal(existsSync(path.join(base, "estado.json.tmp")), false);
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("--dominio: subdomínio conferido, 'vercel' volta ao endereço da Vercel, e REVEZA_DOMINIO segue valendo", () => {
  assert.equal(dominioPedido(undefined, {}), undefined, "sem pedir: fica o que já está");
  assert.equal(dominioPedido("Contas.Exemplo.com", {}), "contas.exemplo.com");
  assert.equal(dominioPedido("vercel", { REVEZA_DOMINIO: "outro.exemplo.com" }), null, "a opção vence a variável");
  assert.equal(dominioPedido(" VERCEL ", {}), null);
  assert.throws(() => dominioPedido("sem ponto", {}), /domínio inválido: sem ponto/);
  assert.equal(dominioPedido(undefined, { REVEZA_DOMINIO: "painel.exemplo.com" }), "painel.exemplo.com");
  assert.equal(dominioPedido(undefined, { REVEZA_DOMINIO: "vercel" }), null);
  assert.equal(dominioPedido(undefined, { REVEZA_DOMINIO: "inválido" }), undefined, "variável inválida é ignorada, como antes");
  const a = lerArgs(["--atualizar", "--dominio", "contas.exemplo.com"]);
  assert.equal(a.valores["--dominio"], "contas.exemplo.com");
  assert.equal(lerArgs(["--dominio"]).erro, "--dominio pede um valor");
});

test("trava da publicação: a segunda espera a primeira viva; morta, vencida ou do mesmo processo, a vez é desta", async () => {
  const { travarPublicacao, PUBLICACAO_TRAVA_MS } = await import("../lib/programa.mjs");
  const dir = mkdtempSync(path.join(os.tmpdir(), "reveza-trava-"));
  try {
    const arq = path.join(dir, "base", "publicando.json");
    const soltar = travarPublicacao(arq, { agora: 1_000_000, pid: 111 });
    assert.ok(soltar);
    assert.deepEqual(JSON.parse(readFileSync(arq, "utf8")), { pid: 111, desde: 1_000_000 });
    assert.equal(travarPublicacao(arq, { agora: 1_000_000 + 60_000, pid: 222, vivo: () => true }), null, "a primeira está viva");
    assert.ok(travarPublicacao(arq, { agora: 1_000_000 + 60_000, pid: 111, vivo: () => true }), "o mesmo processo");
    const morta = travarPublicacao(arq, { agora: 1_000_000 + 60_000, pid: 222, vivo: () => false });
    assert.ok(morta, "a primeira morreu: a vez é da segunda");
    assert.equal(JSON.parse(readFileSync(arq, "utf8")).pid, 222);
    soltar(); // a primeira, ao terminar, não apaga a trava da segunda
    assert.ok(existsSync(arq));
    assert.ok(travarPublicacao(arq, { agora: 1_000_000 + 60_000 + PUBLICACAO_TRAVA_MS, pid: 333, vivo: () => true }), "vencida");
    writeFileSync(arq, "{lixo");
    const nova = travarPublicacao(arq, { agora: 5, pid: 444 });
    assert.ok(nova, "ilegível: a vez é desta");
    nova();
    assert.equal(existsSync(arq), false, "solta ao terminar");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
