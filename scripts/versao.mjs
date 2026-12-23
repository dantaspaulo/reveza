#!/usr/bin/env node
// A versão do Reveza anda junta: package.json (raiz, agente e painel), as travas do npm, o VERSAO do agente, os badges
// do README e a primeira entrada do CHANGELOG. Pedido do Paulo (12/10/2026): toda correção vai ao repositório com
// versão nova e release no GitHub.
//
//   node scripts/versao.mjs conferir          tudo na mesma versão (o npm test roda)
//   node scripts/versao.mjs lancar 0.1.2      sobe a versão (a entrada da CHANGELOG já precisa estar escrita), commita,
//                                             publica, marca a tag e cria a release com o texto da CHANGELOG; depois
//                                             roda o comando de `git config reveza.posLancamento`, se houver
//   node scripts/versao.mjs pre-push          (hook .githooks/pre-push) recusa empurrar para a main código mudado desde
//                                             a última versão sem subir a versão
//   node scripts/versao.mjs para-atualizar [vA] [vB]
//                                             o "Para atualizar" do aviso da versão (da tag anterior até a última), pelas
//                                             partes que mudaram; o `lancar` também imprime no fim

import { execFileSync, execSync } from "node:child_process";
import { chamadoDireto, ensaioVale, lerEnsaio, repositorioDoOrigin, soDocumentacao } from "./ensaio.mjs";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// o manifesto do mod anda com a versão: o Claude Code que copia o plugin para o cache pela versão só pega a nova
// quando ela muda (`claude plugin update` com a mesma versão diz "já está na mais nova")
const PACOTES = ["package.json", "agente/package.json", "painel/package.json", "mod/.claude-plugin/plugin.json"];
const TRAVAS = ["package-lock.json", "agente/package-lock.json", "painel/package-lock.json"];
const CONFIG = "agente/src/config.ts";
const BADGES = [
  ["README.md", (v) => `vers%C3%A3o-${v}-`, (v) => `alt="Versão ${v}"`],
  ["README.en.md", (v) => `version-${v}-`, (v) => `alt="Version ${v}"`],
];
/** Mudança nestas pastas é mudança no que se instala: pede versão nova. Documentação não pede. */
export const CODIGO = ["agente/", "painel/", "nuvem/", "instalador/", "mod/", ".claude-plugin/", "package.json", "package-lock.json"];

const ler = (f) => readFileSync(path.join(RAIZ, f), "utf8");
const git = (...a) => execFileSync("git", a, { cwd: RAIZ, encoding: "utf8" }).trim();

export const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * O que uma versão muda, pelos arquivos entre duas tags: a nuvem (migrações), as funções e o painel (as mesmas regras
 * do resumo que a função atualizar-nuvem calcula: sem testes nem arquivos ocultos) e o programa dos computadores.
 */
export function partesDaVersao(mudados) {
  const fora = /(^|\/)(\.[^/]*|node_modules|dist|capturas|testes|test)(\/|$)|\.test\.[a-z]+$/;
  const vale = mudados.filter((f) => !fora.test(f));
  const tem = (pastas, arquivos = []) => vale.some((f) => pastas.some((p) => f.startsWith(p)) || arquivos.includes(f));
  return {
    nuvem: tem(["nuvem/migracoes/"]),
    funcoes: tem(["nuvem/funcoes/"], ["nuvem/provisionar.mjs"]),
    painel: tem(["painel/"], ["instalador/lib/painel.mjs", "instalador/lib/vercel.mjs"]),
    computadores: tem(["agente/", "mod/", "instalador/"]),
  };
}

/**
 * O "Para atualizar" do aviso da versão. Funções e painel NÃO acompanham a nuvem sem a atualização completa: o aviso da
 * 0.10.0 disse que o painel ia junto, e um usuário (22/10/2026) atualizou a nuvem e ficou com o painel da 0.7.
 */
export function paraAtualizar(p) {
  const passos = [];
  // funções e painel só vão ao ar na versão em que a nuvem já está: mesmo sem migração, a nuvem leva a versão antes
  if (p.nuvem) passos.push("*Nuvem:* se atualiza sozinha (ou pelo *Atualizar a nuvem*, em Computadores).");
  else if (p.funcoes || p.painel) {
    passos.push("*Nuvem:* pelo *Atualizar a nuvem* (ou sozinha). Ela não muda nada no banco desta vez, mas leva a versão, e com a atualização completa ligada um computador publica logo depois.");
  }
  if (p.funcoes || p.painel) {
    const [o, vai] = p.funcoes && p.painel ? ["Funções e painel", "vão ao ar sozinhos"] : p.funcoes ? ["Funções da nuvem", "vão ao ar sozinhas"] : ["Painel", "vai ao ar sozinho"];
    passos.push(
      `*${o}:* ${vai} só com a atualização completa ligada (\`reveza atualizacao-completa ligar\`, uma vez, em qualquer computador da instalação). Sem ela, \`npx github:dantaspaulo/reveza --atualizar\` no computador que criou a instalação.`,
    );
  }
  if (p.computadores) passos.push("*Computadores:* no painel, Computadores → Atualizar (ou `npx github:dantaspaulo/reveza --atualizar` no terminal de cada um).");
  if (!passos.length) return "*Para atualizar:* nada a fazer.";
  return `*Para atualizar*, nesta ordem:\n${passos.map((x) => `• ${x}`).join("\n")}`;
}

function imprimirParaAtualizar(de, ate) {
  // o commit de versão do `lancar` (só o número nos package.json, travas e badges) não conta como mudança no painel
  // nem nos computadores: a comparação vai até o commit de antes dele
  let fim = ate;
  try {
    if (soArquivosDaVersao(git("diff", "--name-only", `${ate}~1..${ate}`).split("\n").filter(Boolean))) fim = `${ate}~1`;
  } catch {
    // sem pai
  }
  const mudados = git("diff", "--name-only", `${de}..${fim}`).split("\n").filter(Boolean);
  const p = partesDaVersao(mudados);
  console.log(`\npartes que mudaram de ${de} a ${ate}: ${Object.entries(p).filter(([, v]) => v).map(([k]) => k).join(", ") || "nenhuma"}`);
  console.log(`para o aviso da versão:\n${paraAtualizar(p)}`);
}

/** O registro das migrações já lançadas, que o `lancar` completa (nuvem/testes/migracoes-lancadas.test.mjs). */
const LANCADAS = "nuvem/testes/migracoes-lancadas.json";
const MIGRACOES = "nuvem/migracoes";

/** Os arquivos que o commit de versão do `lancar` muda (e só eles). */
export const ARQUIVOS_DA_VERSAO = [...PACOTES, ...TRAVAS, CONFIG, ...BADGES.map(([f]) => f), LANCADAS];

/**
 * O registro das migrações lançadas com as desta versão: cada uma entra com o sha256 do texto (fim de linha em LF, o
 * mesmo da nuvem e do instalador). A 0099 fica de fora (muda em toda versão). A já lançada que mudou ou sumiu recusa.
 */
export function registroSelado(registro, migracoes, versao) {
  const resumo = (sql) => createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
  const agora = new Map(migracoes.filter((m) => !m.nome.startsWith("0099")).map((m) => [m.nome, resumo(m.sql)]));
  for (const [nome, hash] of Object.entries(registro.migracoes)) {
    if (agora.get(nome) !== hash) throw new Error(`${nome} já foi lançada e ${agora.has(nome) ? "mudou" : "sumiu"}: a mudança vai numa migração nova`);
  }
  const novas = [...agora].filter(([nome]) => !registro.migracoes[nome]);
  if (!novas.length) return registro;
  const todas = Object.fromEntries([...Object.entries(registro.migracoes), ...novas].sort(([a], [b]) => (a < b ? -1 : 1)));
  return { ...registro, ate: versao, migracoes: todas };
}

function lerMigracoes() {
  return readdirSync(path.join(RAIZ, MIGRACOES)).filter((f) => f.endsWith(".sql")).sort()
    .map((nome) => ({ nome, sql: ler(`${MIGRACOES}/${nome}`) }));
}

/** O commit muda só os arquivos da versão? (Só então o ensaio da árvore de antes dele vale para ele.) */
export function soArquivosDaVersao(mudados) {
  return mudados.length > 0 && mudados.every((f) => ARQUIVOS_DA_VERSAO.includes(f));
}

export function maior(a, b) {
  const x = SEMVER.exec(a).slice(1).map(Number);
  const y = SEMVER.exec(b).slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** A primeira entrada da CHANGELOG: "## X.Y.Z · DD/MM/AAAA". */
export function primeiraDoChangelog(texto) {
  return /^## (\d+\.\d+\.\d+) · \d{2}\/\d{2}\/\d{4}$/m.exec(texto)?.[1] ?? null;
}

/** O texto de uma versão na CHANGELOG (vira a nota da release). */
export function secaoDoChangelog(texto, v) {
  const i = texto.indexOf(`## ${v} · `);
  if (i < 0) return null;
  const corpo = texto.slice(texto.indexOf("\n", i) + 1);
  const fim = corpo.search(/^## \d+\.\d+\.\d+ · /m);
  return (fim < 0 ? corpo : corpo.slice(0, fim)).trim();
}

/** Precisa de versão nova? Só quando código mudou desde a última tag e a versão ainda é a da tag. */
export function precisaVersao(mudados, versaoAtual, versaoDaTag) {
  const mexeuEmCodigo = mudados.some((f) => CODIGO.some((c) => (c.endsWith("/") ? f.startsWith(c) : f === c)));
  return mexeuEmCodigo && versaoAtual === versaoDaTag;
}

export function versoes() {
  const r = {};
  for (const f of PACOTES) r[f] = JSON.parse(ler(f)).version;
  for (const f of TRAVAS) {
    const t = JSON.parse(ler(f));
    r[f] = t.version;
    r[`${f} (packages[""])`] = t.packages?.[""]?.version;
  }
  r[CONFIG] = /export const VERSAO = "([^"]+)"/.exec(ler(CONFIG))?.[1];
  for (const [f, badge] of BADGES) {
    const m = new RegExp(badge("(\\d+\\.\\d+\\.\\d+)")).exec(ler(f));
    r[`${f} (badge)`] = m?.[1];
  }
  for (const [f] of BADGES) {
    const m = /archive\/refs\/tags\/v(\d+\.\d+\.\d+)\.tar\.gz/.exec(ler(f));
    if (m) r[`${f} (pacote da versão)`] = m[1];
  }
  r["CHANGELOG.md"] = primeiraDoChangelog(ler("CHANGELOG.md"));
  return r;
}

/**
 * Tudo na mesma versão. A CHANGELOG pode estar uma versão à frente: é o momento entre escrever a entrada nova e rodar o
 * `lancar`. Devolve a versão dos pacotes.
 */
export function conferir(v = versoes()) {
  const { "CHANGELOG.md": changelog, ...resto } = v;
  const unicas = [...new Set(Object.values(resto))];
  const ok = unicas.length === 1 && SEMVER.test(unicas[0] ?? "") && SEMVER.test(changelog ?? "") && (changelog === unicas[0] || maior(changelog, unicas[0]));
  if (!ok) {
    for (const [f, x] of Object.entries(v)) console.error(`  ${String(x).padEnd(8)} ${f}`);
    throw new Error("as versões não batem (escreva a CHANGELOG e rode node scripts/versao.mjs lancar X.Y.Z)");
  }
  return unicas[0];
}

/**
 * Workflows cujo run mais recente na main terminou vermelho. Pedido do Paulo (12/10/2026): "Não quero que isso seja
 * comum, corrija sempre". Versão nova só sai com o último run de cada workflow verde (ou ainda rodando).
 */
export function workflowsVermelhos(runs) {
  const visto = new Set();
  const vermelhos = [];
  for (const r of runs) {
    if (visto.has(r.workflowName)) continue; // a lista vem do mais novo para o mais velho
    visto.add(r.workflowName);
    if (["failure", "timed_out", "startup_failure"].includes(r.conclusion)) vermelhos.push(r.workflowName);
  }
  return vermelhos;
}

/** O repositório de quem publica (o oficial ou um fork), pelo origin. */
function repositorio() {
  const r = repositorioDoOrigin(git("remote", "get-url", "origin"));
  if (!r) throw new Error("o origin não é um repositório do GitHub");
  return r;
}

/** O pacote e a pasta de um run do Dependabot, pelo título ("npm_and_yarn in /painel for minimatch - Update #1"). */
export function pacoteDoDependabot(titulo) {
  const m = /^\S+ in (\/\S*) for (\S+?) - Update #\d+$/.exec(String(titulo || "").trim());
  return m ? { pasta: m[1], pacote: m[2] } : null;
}

function partesDaVersao3(v) {
  return String(v).replace(/^v/, "").split(/[.+-]/).slice(0, 3).map((x) => Number(x) || 0);
}
function compararVersao(a, b) {
  const [x, y] = [partesDaVersao3(a), partesDaVersao3(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/** A versão cai no intervalo vulnerável de um alerta do GitHub ("< 11.0.1", ">= 10.0.0, < 10.2.3", "= 1.2.3")? */
export function dentroDoIntervalo(versao, intervalo) {
  return String(intervalo)
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .every((cond) => {
      const m = /^(<=|>=|<|>|=)\s*(\S+)$/.exec(cond);
      if (!m) return true; // condição que não sei ler: conta como dentro (o lançamento recusa, por segurança)
      const c = compararVersao(versao, m[2]);
      return { "<": c < 0, "<=": c <= 0, ">": c > 0, ">=": c >= 0, "=": c === 0 }[m[1]];
    });
}

/** As versões de um pacote num package-lock.json (todas as cópias da árvore). */
export function versoesNoLock(lock, pacote) {
  return Object.entries(lock.packages ?? {})
    .filter(([caminho]) => caminho === `node_modules/${pacote}` || caminho.endsWith(`/node_modules/${pacote}`))
    .map(([, p]) => p.version)
    .filter(Boolean);
}

/**
 * O Dependabot vermelho que esta versão corrige: o run falhou porque não conseguiu atualizar um pacote, e o
 * package-lock.json do HEAD já não tem nenhuma versão dele dentro dos alertas abertos. Sem isso, a correção nunca
 * chegava à main (só o lançamento publica, e o lançamento recusava pelo vermelho). Relato de 03/11/2026: o minimatch.
 */
export function dependabotCorrigido(titulo, lock, intervalos) {
  const alvo = pacoteDoDependabot(titulo);
  if (!alvo || !lock || !intervalos.length) return false;
  const versoes = versoesNoLock(lock, alvo.pacote);
  return versoes.length > 0 && !versoes.some((v) => intervalos.some((i) => dentroDoIntervalo(v, i)));
}

function dependabotCorrigidoNoHead(repo) {
  try {
    const [run] = JSON.parse(
      execFileSync("gh", ["run", "list", "-R", repo, "--branch", "main", "--workflow", "Dependabot Updates", "-L", "1", "--json", "displayTitle"], {
        cwd: RAIZ,
        encoding: "utf8",
      })
    );
    const alvo = pacoteDoDependabot(run?.displayTitle);
    if (!alvo) return false;
    const base = alvo.pasta.replace(/^\/+|\/+$/g, "");
    const manifesto = base ? `${base}/package-lock.json` : "package-lock.json";
    const intervalos = JSON.parse(
      execFileSync("gh", ["api", `repos/${repo}/dependabot/alerts?state=open&package=${encodeURIComponent(alvo.pacote)}&per_page=100`], {
        cwd: RAIZ,
        encoding: "utf8",
      })
    )
      .filter((a) => a.dependency?.manifest_path === manifesto)
      .map((a) => a.security_vulnerability?.vulnerable_version_range)
      .filter(Boolean);
    const lock = JSON.parse(git("show", `HEAD:${manifesto}`));
    const ok = dependabotCorrigido(run.displayTitle, lock, intervalos);
    if (ok) console.log(`o Dependabot vermelho (${alvo.pacote} em ${alvo.pasta}) fica corrigido por esta versão: o package-lock.json não tem mais a versão vulnerável`);
    return ok;
  } catch {
    return false;
  }
}

function conferirCi() {
  const repo = repositorio();
  const saida = execFileSync("gh", ["run", "list", "-R", repo, "--branch", "main", "-L", "40", "--json", "workflowName,conclusion,status"], {
    cwd: RAIZ,
    encoding: "utf8",
  });
  const vermelhos = workflowsVermelhos(JSON.parse(saida)).filter((w) => w !== "Dependabot Updates" || !dependabotCorrigidoNoHead(repo));
  if (vermelhos.length) throw new Error(`o último run de ${vermelhos.join(", ")} na main está vermelho: corrija e deixe verde antes de lançar`);
}

function trocar(f, de, para) {
  const t = ler(f);
  if (!t.includes(de)) throw new Error(`não achei ${de} em ${f}`);
  writeFileSync(path.join(RAIZ, f), t.replace(de, para));
}

function lancar(nova) {
  if (!SEMVER.test(nova || "")) throw new Error("uso: node scripts/versao.mjs lancar X.Y.Z");
  if (git("status", "--porcelain", "--untracked-files=no")) throw new Error("há mudança sem commit: commite (com pathspec) antes de lançar");
  const atual = conferir();
  if (!maior(nova, atual)) throw new Error(`${nova} precisa ser maior que ${atual}`);
  const changelog = ler("CHANGELOG.md");
  if (primeiraDoChangelog(changelog) !== nova) throw new Error(`escreva antes a entrada "## ${nova} · DD/MM/AAAA" no topo da CHANGELOG.md e commite`);
  const notas = secaoDoChangelog(changelog, nova);
  if (!notas) throw new Error("a entrada da CHANGELOG está vazia");
  conferirCi();
  // nada sai sem o ensaio verde da mesma árvore, aqui e nos testes do GitHub (scripts/ensaio.mjs)
  if (!ensaioVale(lerEnsaio(), [git("rev-parse", "HEAD^{tree}")])) {
    throw new Error("rode antes `node scripts/ensaio.mjs` (testes aqui e no GitHub sobre esta mesma árvore): nenhuma versão sai sem ensaio verde");
  }
  const lancadas = registroSelado(JSON.parse(ler(LANCADAS)), lerMigracoes(), nova);
  writeFileSync(path.join(RAIZ, LANCADAS), JSON.stringify(lancadas, null, 2) + "\n");
  for (const f of PACOTES) trocar(f, `"version": "${atual}"`, `"version": "${nova}"`);
  for (const f of TRAVAS) {
    const t = JSON.parse(ler(f));
    t.version = nova;
    if (t.packages?.[""]) t.packages[""].version = nova;
    writeFileSync(path.join(RAIZ, f), JSON.stringify(t, null, 2) + "\n");
  }
  trocar(CONFIG, `export const VERSAO = "${atual}";`, `export const VERSAO = "${nova}";`);
  for (const [f, badge, alt] of BADGES) {
    trocar(f, badge(atual), badge(nova));
    trocar(f, alt(atual), alt(nova));
    const t = ler(f);
    writeFileSync(path.join(RAIZ, f), t.replaceAll(`archive/refs/tags/v${atual}.tar.gz`, `archive/refs/tags/v${nova}.tar.gz`));
  }
  const depois = versoes();
  if (conferir(depois) !== nova || depois["CHANGELOG.md"] !== nova) throw new Error("a troca de versão não fechou");
  const arquivos = ARQUIVOS_DA_VERSAO;
  // título da release: a primeira frase da entrada (o resto vai nas notas)
  const titulo = notas.split("\n")[0].split(/\.\s/)[0].replace(/[.:]$/, "").slice(0, 80);
  git("commit", "-q", "-m", `chore: versão ${nova}\n\n${titulo}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, "--", ...arquivos);
  execFileSync(process.execPath, ["scripts/trava.mjs", "--historia"], { cwd: RAIZ, stdio: "inherit" });
  git("push", "-q", "origin", "main");
  git("tag", "-a", `v${nova}`, "-m", `Reveza AI ${nova}`);
  git("push", "-q", "origin", `v${nova}`);
  execFileSync("gh", ["release", "create", `v${nova}`, "-R", repositorio(), "--title", `Reveza AI ${nova}: ${titulo}`, "--notes", notas, "--latest"], {
    cwd: RAIZ,
    stdio: "inherit",
  });
  console.log(`ok: versão ${nova} no repositório, com tag e release`);
  try {
    imprimirParaAtualizar(`v${atual}`, `v${nova}`);
  } catch (e) {
    console.error(`aviso: não montei o "Para atualizar" (${e.message}); rode node scripts/versao.mjs para-atualizar`);
  }
  posLancamento(nova);
}

/**
 * O que mais anda junto com a versão nesta máquina (por exemplo, publicar o site com a versão nova) fica na
 * configuração local do Git, fora do repositório: `git config reveza.posLancamento "<comando>"`. O comando recebe a
 * versão. Se falhar, a release continua valendo e o aviso diz o que rodar à mão.
 */
function posLancamento(nova) {
  let comando = "";
  try {
    comando = git("config", "--get", "reveza.posLancamento");
  } catch {
    return; // não configurado
  }
  if (!comando) return;
  try {
    execSync(`${comando} ${nova}`, { cwd: RAIZ, stdio: "inherit" });
  } catch {
    console.error(`aviso: a release ${nova} saiu, mas o pós-lançamento falhou. Rode à mão: ${comando} ${nova}`);
  }
}

/** O sha remoto da linha do pre-push (o que a main tinha antes deste envio). */
function remotoSha(linha) {
  const s = linha.split(" ")[3] || "";
  return /^0+$/.test(s) || !s ? "origin/main" : s;
}

/** Hook de pre-push: o git passa "<ref local> <sha local> <ref remota> <sha remota>" por linha no stdin. */
function prePush() {
  let entrada = "";
  try {
    entrada = readFileSync(0, "utf8");
  } catch {
    return;
  }
  for (const linha of entrada.split("\n").filter(Boolean)) {
    const [, sha, ref] = linha.split(" ");
    if (ref !== "refs/heads/main" || /^0+$/.test(sha)) continue;
    let tag;
    try {
      tag = git("describe", "--tags", "--abbrev=0", "--match", "v*", sha);
    } catch {
      continue; // sem versão ainda
    }
    const mudados = git("diff", "--name-only", `${tag}..${sha}`).split("\n").filter(Boolean);
    const atual = JSON.parse(git("show", `${sha}:package.json`)).version;
    if (precisaVersao(mudados, atual, tag.replace(/^v/, ""))) {
      console.error(`\nRECUSADO: há mudança no que se instala desde ${tag} e a versão continua ${atual}.`);
      console.error("Escreva a entrada nova no topo da CHANGELOG.md, commite e rode: node scripts/versao.mjs lancar X.Y.Z\n");
      process.exit(1);
    }
    // o que vai para a main roda os testes do GitHub: só vai com o ensaio verde da mesma árvore (ou da de antes do
    // commit de versão). Documentação não pede ensaio; mudança só nos fluxos do GitHub também não (o disparo manual
    // usa o fluxo da main, então ela não se ensaia: confira com cuidado)
    let novos = [];
    try {
      novos = git("diff", "--name-only", `${remotoSha(linha)}..${sha}`).split("\n").filter(Boolean);
    } catch {
      novos = mudados;
    }
    const exige = novos.filter((f) => !soDocumentacao([f]) && !f.startsWith(".github/workflows/"));
    if (exige.length) {
      const arvores = [git("rev-parse", `${sha}^{tree}`)];
      // a árvore de antes só vale quando o último commit é o de versão do `lancar` (só os arquivos da versão)
      try {
        const doUltimo = git("diff", "--name-only", `${sha}~1..${sha}`).split("\n").filter(Boolean);
        if (soArquivosDaVersao(doUltimo)) arvores.push(git("rev-parse", `${sha}~1^{tree}`));
      } catch {
        // sem pai
      }
      if (!ensaioVale(lerEnsaio(), arvores)) {
        console.error(`\nRECUSADO: ${exige.length} arquivo(s) que os testes do GitHub provam e nenhum ensaio verde desta árvore.`);
        console.error("Rode antes: node scripts/ensaio.mjs (testes aqui e no GitHub, sem publicar nada)\n");
        process.exit(1);
      }
    }
  }
}

if (chamadoDireto(import.meta.url)) {
  try {
    const cmd = process.argv[2];
    if (cmd === "conferir") console.log(`ok: tudo na versão ${conferir()}`);
    else if (cmd === "lancar") lancar(process.argv[3]);
    else if (cmd === "pre-push") prePush();
    else if (cmd === "para-atualizar") {
      const tags = git("tag", "--list", "v*", "--sort=-v:refname").split("\n").filter(Boolean);
      // sem nada: da penúltima tag à última; com uma: dela até o HEAD; com duas: entre elas
      const [de, ate] = process.argv[3] ? [process.argv[3], process.argv[4] ?? "HEAD"] : [tags[1], tags[0]];
      imprimirParaAtualizar(de, ate);
    } else throw new Error("uso: node scripts/versao.mjs conferir | lancar X.Y.Z | pre-push | para-atualizar [vA] [vB]");
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
