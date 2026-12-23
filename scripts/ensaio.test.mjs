import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ARGS_DO_DIFF, FLUXOS, chamadoDireto, conferirAqui, ensaioVale, esperarFluxo, execucaoDoEnsaio, faltouMaquina, lerEnsaio, repositorioDoOrigin, soDocumentacao } from "./ensaio.mjs";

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

test("--so-aqui roda as cinco partes daqui, para na primeira que falha e não anota o ensaio", () => {
  const antes = lerEnsaio();
  const feitos = [];
  conferirAqui((nome, cmd, args, pasta) => feitos.push(`${pasta}: ${cmd} ${args.join(" ")}`));
  assert.deepEqual(feitos, [".: npm test", "agente: npm test", "nuvem: npm test", "painel: npx tsc -b --noEmit", "painel: npx vitest run"]);
  assert.equal(lerEnsaio(), antes, "conferir aqui não libera a publicação");
  const ate = [];
  const falhaNoAgente = (nome) => {
    ate.push(nome);
    if (nome === "testes do agente") throw new Error("falhou");
  };
  assert.throws(() => conferirAqui(falhaNoAgente), /falhou/);
  assert.deepEqual(ate, ["testes da raiz", "testes do agente"]);
});
