import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ARGS_DO_DIFF, FLUXOS, NODE_DA_PROVA, chamadoDireto, conferirAqui, ensaioVale, esperarFluxo, execucaoDoEnsaio, faltouMaquina, juntosNaNuvem, lerEnsaio, pastaDoNode, repositorioDoOrigin, soDocumentacao, testesQueFalharam } from "./ensaio.mjs";

test("documentação e imagens não pedem ensaio; código, testes, scripts e travas pedem", () => {
  assert.equal(soDocumentacao(["README.md", "README.en.md", "docs/ARQUITETURA.md", "docs/imagens/pt/visao.webp"]), true);
  assert.equal(soDocumentacao(["README.md", "agente/src/ligar.ts"]), false);
  assert.equal(soDocumentacao(["scripts/e2e-windows.mjs"]), false, "o teste do Windows mudou: precisa de ensaio");
  assert.equal(soDocumentacao(["package-lock.json"]), false);
  assert.equal(soDocumentacao([]), false, "nada mudado não é 'só documentação'");
});

test("o ensaio vale só para a mesma árvore (ou a de antes do commit de versão)", () => {
  const a = "a".repeat(40);
  const b = "b".repeat(40);
  assert.equal(ensaioVale(`${a} 2026-10-12T12:00:00Z ${"c".repeat(40)}`, [a]), true);
  assert.equal(ensaioVale(`${a} 2026-10-12T12:00:00Z`, [b, a]), true, "a árvore de antes do commit de versão vale");
  assert.equal(ensaioVale(`${a} 2026-10-12T12:00:00Z`, [b]), false, "mudou depois do ensaio: ensaia de novo");
  assert.equal(ensaioVale(null, [a]), false);
  assert.equal(ensaioVale("qualquer coisa", ["qualquer"]), false);
});

test("o ensaio roda no repositório do origin (projeto oficial ou fork)", () => {
  assert.equal(repositorioDoOrigin("git@github.com:dantaspaulo/reveza.git"), "dantaspaulo/reveza");
  assert.equal(repositorioDoOrigin("https://github.com/fulana/reveza"), "fulana/reveza");
  assert.equal(repositorioDoOrigin("https://github.com/fulana/reveza.git/"), "fulana/reveza");
  assert.equal(repositorioDoOrigin("https://gitlab.com/fulana/reveza.git"), null);
});

test("os três testes do GitHub entram no ensaio, e cada fluxo aceita o ensaio pelo gist do dono", async () => {
  const { readFileSync } = await import("node:fs");
  assert.deepEqual(FLUXOS, ["instalar.yml", "windows.yml", "e2e.yml"]);
  for (const f of FLUXOS) {
    const y = readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), "utf8");
    assert.match(y, /workflow_dispatch:\s*\n\s*inputs:\s*\n\s*id:[\s\S]*?\n\s*ensaio:/, `${f} aceita o id e o ensaio`);
    assert.match(y, /^run-name: \$\{\{ inputs\.id && format\('ensaio \{0\}', inputs\.id\) \|\| '' \}\}$/m, `${f} dá o nome "ensaio <id>"`);
    assert.ok(y.includes("[ \"${BASH_REMATCH[1]}\" = \"$DONO\" ]"), `${f} só aceita gist do dono do repositório`);
    assert.ok(y.includes("curl -fsS --proto =https --max-redirs 0"), `${f} não segue redirecionamento`);
  }
});

test("a prova é numa versão só do Node: os três fluxos do GitHub, o ponta a ponta em contêiner e o ensaio daqui", () => {
  const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  for (const f of FLUXOS) {
    const versoes = [...ler(`.github/workflows/${f}`).matchAll(/^\s*node-version:\s*(.*)$/gm)].map((m) => m[1].trim());
    assert.deepEqual(versoes, [String(NODE_DA_PROVA)], f);
  }
  const imagens = [...ler("scripts/e2e-docker.sh").matchAll(/\bnode:([\w.-]+)/g)].map((m) => m[1]);
  assert.deepEqual(imagens, [`${NODE_DA_PROVA}-alpine`]);
});

test("provar num Node mais novo não sobe o mínimo de quem já instalou", () => {
  const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  for (const f of ["package.json", "agente/package.json", "painel/package.json"]) assert.equal(JSON.parse(ler(f)).engines.node, ">=20.19", f);
  assert.ok(ler("instalador/instalar.mjs").includes("if (maior < 20 || (maior === 20 && menor < 19)) throw"), "o instalador aceita do 20.19 em diante");
});

test("o ensaio usa o Node da prova: o que já o roda, ou o do Homebrew; sem nenhum, o da pessoa", () => {
  const doMac = "/opt/homebrew/opt/node@24/bin";
  const doIntel = "/usr/local/opt/node@24/bin";
  const com = (...pastas) => (d) => pastas.includes(d);
  const exe = path.join(path.sep, "um", "node", "bin", "node");
  assert.equal(NODE_DA_PROVA, 24);
  assert.equal(pastaDoNode("24.24.0", exe, com(doMac)), path.dirname(exe), "já é o da prova: fica nele, sem procurar outro");
  assert.equal(pastaDoNode("22.12.0", exe, com(doMac, doIntel)), doMac);
  assert.equal(pastaDoNode("26.1.0", exe, com(doIntel)), doIntel, "mais novo também não é o da prova");
  assert.equal(pastaDoNode("22.12.0", exe, com("/opt/homebrew/opt/node@22/bin")), null, "o 22 deixou de ser o da prova");
  assert.equal(pastaDoNode("2.24.0", exe, com()), null, "vale o número maior, não um 24 em qualquer lugar");
});

test("a expressão do gist dos fluxos recusa outro usuário, '..', '@' e consulta", () => {
  const y = readFileSync(new URL("../.github/workflows/e2e.yml", import.meta.url), "utf8");
  const G = new RegExp(/G='([^']+)'/.exec(y)[1]);
  const H = "a".repeat(40);
  const I = "b".repeat(32);
  const dono = (u) => G.exec(u)?.[1] ?? null;
  assert.equal(dono(`https://gist.githubusercontent.com/dantaspaulo/${I}/raw/${H}/ensaio.txt`), "dantaspaulo");
  assert.equal(dono(`https://gist.githubusercontent.com/dantaspaulo/../outro/${I}/raw/${H}/x`), null);
  assert.equal(dono(`https://gist.githubusercontent.com/dantaspaulo@x.com/${I}/raw/${H}/x`), null);
  assert.equal(dono(`https://gist.githubusercontent.com/dantaspaulo/${I}/raw/${H}/x?y=1`), null);
  assert.equal(dono(`https://gist.githubusercontent.com/outro/${I}/raw/${H}/x`), "outro", "o fluxo confere o dono depois");
});

test("chamado direto: vale em pasta com espaço e acento (antes, saía com sucesso sem fazer nada)", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "reveza ensaio "));
  try {
    const pasta = path.join(dir, "Código dir");
    mkdirSync(pasta);
    const arq = path.join(pasta, "x.mjs");
    writeFileSync(arq, "");
    assert.equal(chamadoDireto(pathToFileURL(arq).href, arq), true);
    assert.equal(chamadoDireto(pathToFileURL(arq).href, path.join(pasta, "outro.mjs")), false);
    assert.equal(chamadoDireto(pathToFileURL(arq).href, undefined), false);
    // e de verdade: o script sai com o erro dele, não com sucesso calado
    writeFileSync(arq, `import { chamadoDireto } from ${JSON.stringify(pathToFileURL(path.resolve("scripts/ensaio.mjs")).href)};\nif (chamadoDireto(import.meta.url)) process.exit(7);\n`);
    let codigo = 0;
    try {
      execFileSync(process.execPath, [arq], { stdio: "ignore" });
    } catch (e) {
      codigo = e.status;
    }
    assert.equal(codigo, 7);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a execução do ensaio é a que tem o nome dele, não a mais recente", () => {
  const lista = [
    { databaseId: 3, displayTitle: "ensaio outro" },
    { databaseId: 2, displayTitle: "ensaio abc123" },
    { databaseId: 1, displayTitle: "Ponta a ponta" },
  ];
  assert.equal(execucaoDoEnsaio(lista, "abc123"), 2);
  assert.equal(execucaoDoEnsaio(lista, "zzz"), null);
  assert.equal(execucaoDoEnsaio(null, "abc123"), null);
});

test("o patch do ensaio leva arquivo binário e ignora a configuração de git da pessoa", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "reveza-diff-"));
  const g = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    const a = path.join(dir, "a");
    mkdirSync(a);
    g(a, "init", "-q");
    // o Git do Windows (core.autocrlf) trocaria o fim de linha no clone e no apply: não é o que se testa aqui
    g(a, "config", "core.autocrlf", "false");
    g(a, "config", "user.email", "t@exemplo.invalid");
    g(a, "config", "user.name", "t");
    writeFileSync(path.join(a, "t.txt"), "um\n");
    writeFileSync(path.join(a, "i.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
    g(a, "add", "-A");
    g(a, "commit", "-q", "-m", "base");
    const base = g(a, "rev-parse", "HEAD").trim();
    g(dir, "clone", "-q", "-c", "core.autocrlf=false", a, "b");
    writeFileSync(path.join(a, "t.txt"), "dois\n");
    writeFileSync(path.join(a, "i.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 9, 9, 9, 9]));
    g(a, "commit", "-qam", "muda");
    // a configuração de quem roda o ensaio (cor sempre, sem prefixo) não entra no patch
    g(a, "config", "color.diff", "always");
    g(a, "config", "diff.noprefix", "true");
    const patch = execFileSync("git", [...ARGS_DO_DIFF, base, "HEAD"], { cwd: a });
    const b = path.join(dir, "b");
    execFileSync("git", ["apply", "--whitespace=nowarn"], { cwd: b, input: patch });
    assert.equal(readFileSync(path.join(b, "t.txt"), "utf8"), "dois\n");
    assert.deepEqual([...readFileSync(path.join(b, "i.png"))], [0x89, 0x50, 0x4e, 0x47, 0, 9, 9, 9, 9]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const SEM_MAQUINA = "The job was not acquired by Runner of type hosted even after multiple attempts";

test("faltou máquina no GitHub: só quando nada do trabalho rodou e o GitHub disse que a máquina não veio", () => {
  const verde = { id: 1, conclusion: "success", steps: [{}, {}] };
  const cancelado = { id: 2, conclusion: "cancelled", steps: [] };
  const falhou = { id: 3, conclusion: "failure", steps: [{}, {}] };
  assert.equal(faltouMaquina([verde, cancelado], { 2: [SEM_MAQUINA, "longer queue times"] }), true);
  assert.equal(faltouMaquina([verde, cancelado], { 2: ["The run was canceled by @fulana."] }), false, "cancelado à mão não se repete");
  assert.equal(faltouMaquina([verde, cancelado], {}), false, "sem a explicação do GitHub, fica vermelho");
  assert.equal(faltouMaquina([verde, falhou], { 3: ["Process completed with exit code 1."] }), false);
  assert.equal(faltouMaquina([cancelado, falhou], { 2: [SEM_MAQUINA], 3: [] }), false, "um teste falhou de verdade ao lado");
  assert.equal(faltouMaquina([{ id: 4, conclusion: "failure", steps: [{}] }], { 4: [SEM_MAQUINA] }), false, "começou a rodar");
  assert.equal(faltouMaquina([{ id: 5, conclusion: null, steps: [] }], { 5: [SEM_MAQUINA] }), false, "ainda não terminou");
  assert.equal(faltouMaquina([verde], {}), false);
  assert.equal(faltouMaquina([], {}), false, "execução que nem abriu trabalho");
  assert.equal(faltouMaquina(undefined, undefined), false);
});

test("o ensaio roda os mesmos testes da nuvem que o npm test dela, sem deixar nenhum de fora", () => {
  const daNuvem = [];
  conferirAqui((nome, cmd, args, pasta) => pasta === "nuvem" && daNuvem.push(...args.filter((a) => a.endsWith(".test.mjs"))));
  const nuvem = new URL("../nuvem/", import.meta.url);
  const naPasta = (p) => readdirSync(new URL(`${p}/`, nuvem)).filter((n) => n.endsWith(".test.mjs")).map((n) => `${p}/${n}`);
  assert.deepEqual([...daNuvem].sort(), [...naPasta("testes"), ...naPasta("funcoes/testes")].sort());
  assert.ok(daNuvem.length > 50, `${daNuvem.length}`);
  const doNpm = JSON.parse(readFileSync(new URL("package.json", nuvem), "utf8")).scripts.test;
  assert.equal(doNpm, "node --test --test-concurrency=1 testes/*.test.mjs && node --experimental-strip-types --no-warnings --test funcoes/testes/*.test.mjs", "mudou o npm test da nuvem: o ensaio (PASSOS_DAQUI) muda junto");
});

test("os testes da nuvem rodam até quatro ao mesmo tempo, e menos em computador pequeno", () => {
  const G = 1024 ** 3;
  assert.equal(juntosNaNuvem(10, 16 * G), 4);
  assert.equal(juntosNaNuvem(32, 64 * G), 4);
  assert.equal(juntosNaNuvem(4, 16 * G), 2);
  assert.equal(juntosNaNuvem(8, 8 * G), 2);
  assert.equal(juntosNaNuvem(2, 4 * G), 1);
  assert.equal(juntosNaNuvem(1, 2 * G), 1);
});

test("a falha sai pelo nome do teste, esteja onde estiver na saída", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "reveza-falhas-"));
  try {
    writeFileSync(path.join(dir, "um.test.mjs"), `import { describe, test } from "node:test";
import assert from "node:assert/strict";
test("passa", () => {});
test("pulado", { skip: true }, () => assert.fail());
test("por fazer", { todo: true }, () => assert.fail());
describe("grupo", () => { test("quebra #1 no meio", () => assert.equal(1, 2)); test("passa também", () => {}); });
`);
    writeFileSync(path.join(dir, "dois.test.mjs"), "process.exit(3);\n");
    writeFileSync(path.join(dir, "tres.test.mjs"), `import { test } from "node:test";\nfor (let i = 0; i < 300; i++) test("verde " + i, () => {});\n`);
    for (const saida of ["tap", "spec"]) {
      // sem a variável do node:test: com ela, mesmo vazia, o de dentro se acha dentro de outro teste e não roda nada
      const { NODE_TEST_CONTEXT: _, ...env } = process.env;
      const r = spawnSync(process.execPath, ["--test", `--test-reporter=${saida}`, ...["um", "dois", "tres"].map((n) => path.join(dir, `${n}.test.mjs`))], { encoding: "utf8", env });
      assert.equal(r.status, 1, `preparo: era para falhar: ${r.stderr}`);
      const falhas = testesQueFalharam(r.stdout);
      assert.ok(falhas.some((f) => f.startsWith("quebra #1 no meio")), `${saida}: ${falhas.join(" | ")}`);
      assert.ok(falhas.some((f) => f.includes("dois.test.mjs")), `${saida}: ${falhas.join(" | ")}`);
      assert.ok(!falhas.some((f) => /passa|pulado|verde|por fazer/.test(f)), `${saida}: ${falhas.join(" | ")}`);
      // a saída TAP diz qual falha é só o grupo repetindo a de um teste de dentro
      if (saida === "tap") assert.ok(!falhas.some((f) => /^grupo\b/.test(f)), falhas.join(" | "));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(testesQueFalharam("src/a.ts(3,1): error TS2322: Type 'x' is not assignable\nok"), ["src/a.ts(3,1): error TS2322: Type 'x' is not assignable"]);
  assert.deepEqual(testesQueFalharam("\u001b[31m FAIL \u001b[39m src/x.test.tsx > tela > mostra a conta\n   × mostra a conta 12ms"), ["src/x.test.tsx > tela > mostra a conta", "mostra a conta"]);
  assert.deepEqual(testesQueFalharam("tudo certo\nnot ok sozinho"), []);
  assert.deepEqual(testesQueFalharam(undefined), []);
});

test("sem máquina, só aquele fluxo é pedido de novo; o verde tem de vir, e teste que falhou não se repete", async () => {
  // `fim`: como cada execução termina, na ordem ("verde", "maquina" ou "teste")
  const rodar = async (fim, max) => {
    const pedidos = [];
    const r = await esperarFluxo("instalar.yml", 0, {
      passou: async (run) => fim[run] === "verde",
      semMaquina: async (run) => fim[run] === "maquina",
      pedir: async (f) => (pedidos.push(f), pedidos.length),
      max,
    });
    return { ...r, pedidos };
  };
  assert.deepEqual(await rodar(["verde"]), { ok: true, run: 0, pedidos: [] });
  assert.deepEqual(await rodar(["maquina", "maquina", "verde"]), { ok: true, run: 2, pedidos: ["instalar.yml", "instalar.yml"] });
  assert.deepEqual(await rodar(["teste", "verde"]), { ok: false, run: 0, pedidos: [] });
  assert.deepEqual(await rodar(["maquina", "teste", "verde"]), { ok: false, run: 1, pedidos: ["instalar.yml"] });
  assert.deepEqual(await rodar(["maquina", "maquina", "maquina", "verde"], 2), { ok: false, run: 2, pedidos: ["instalar.yml", "instalar.yml"] }, "tem limite");
});

test("--so-aqui roda as seis partes daqui, para na primeira que falha e não anota o ensaio", () => {
  const antes = lerEnsaio();
  const feitos = [];
  conferirAqui((nome, cmd, args, pasta) => feitos.push(`${pasta}: ${cmd} ${args.filter((a) => !/\.test\.mjs$/.test(a)).join(" ")}`));
  assert.deepEqual(feitos, [
    ".: npm test", "agente: npm test", `nuvem: node --test --test-concurrency=${juntosNaNuvem()}`,
    "nuvem: node --experimental-strip-types --no-warnings --test", "painel: npx tsc -b --noEmit", "painel: npx vitest run",
  ]);
  assert.equal(lerEnsaio(), antes, "conferir aqui não libera a publicação");
  const ate = [];
  const falhaNoAgente = (nome) => {
    ate.push(nome);
    if (nome === "testes do agente") throw new Error("falhou");
  };
  assert.throws(() => conferirAqui(falhaNoAgente), /falhou/);
  assert.deepEqual(ate, ["testes da raiz", "testes do agente"]);
});
