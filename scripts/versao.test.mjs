import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  conferir,
  dentroDoIntervalo,
  dependabotCorrigido,
  maior,
  pacoteDoDependabot,
  paraAtualizar,
  partesDaVersao,
  precisaVersao,
  primeiraDoChangelog,
  registroSelado,
  secaoDoChangelog,
  soArquivosDaVersao,
  versoes,
  versoesNoLock,
  workflowsVermelhos,
} from "./versao.mjs";

const CHANGELOG = `# Versões

texto

## 0.2.0 · 12/10/2026

Recurso novo.

- item

## 0.1.1 · 11/10/2026

Correção.
`;

test("todas as versões do repositório batem (package.json, travas, agente, badges; CHANGELOG igual ou à frente)", () => {
  assert.doesNotThrow(() => conferir(versoes()));
});

test("o manifesto do mod entra na conferência e no commit de versão", () => {
  const v = versoes();
  assert.equal(v["mod/.claude-plugin/plugin.json"], v["package.json"]);
  assert.equal(soArquivosDaVersao(["mod/.claude-plugin/plugin.json", "package.json"]), true);
});

test("conferir recusa pacote fora da versão e aceita a CHANGELOG uma versão à frente", () => {
  const base = { "package.json": "0.1.1", "agente/src/config.ts": "0.1.1", "README.md (badge)": "0.1.1" };
  assert.equal(conferir({ ...base, "CHANGELOG.md": "0.1.1" }), "0.1.1");
  assert.equal(conferir({ ...base, "CHANGELOG.md": "0.1.2" }), "0.1.1");
  assert.throws(() => conferir({ ...base, "agente/src/config.ts": "0.1.0", "CHANGELOG.md": "0.1.1" }));
  assert.throws(() => conferir({ ...base, "CHANGELOG.md": "0.1.0" }), "CHANGELOG atrás");
});

test("CHANGELOG: a primeira entrada e o texto de uma versão", () => {
  assert.equal(primeiraDoChangelog(CHANGELOG), "0.2.0");
  assert.equal(secaoDoChangelog(CHANGELOG, "0.2.0"), "Recurso novo.\n\n- item");
  assert.equal(secaoDoChangelog(CHANGELOG, "0.1.1"), "Correção.");
  assert.equal(secaoDoChangelog(CHANGELOG, "9.9.9"), null);
});

test("o lançamento sela as migrações da versão no registro das lançadas, dentro do commit de versão", () => {
  const sha = (t) => createHash("sha256").update(t).digest("hex");
  const antes = { ate: "0.1.0", migracoes: { "0001_a.sql": sha("a\n"), "0002_b.sql": sha("b\n") } };
  const migracoes = [{ nome: "0001_a.sql", sql: "a\r\n" }, { nome: "0002_b.sql", sql: "b\n" }, { nome: "0003_c.sql", sql: "c\r\n" },
    { nome: "0099_permissoes.sql", sql: "p" }];
  const depois = registroSelado(antes, migracoes, "0.2.0");
  assert.equal(depois.ate, "0.2.0");
  assert.deepEqual(Object.entries(depois.migracoes), [["0001_a.sql", sha("a\n")], ["0002_b.sql", sha("b\n")], ["0003_c.sql", sha("c\n")]]);
  assert.deepEqual(Object.keys(antes.migracoes), ["0001_a.sql", "0002_b.sql"], "não mexe no que recebeu");
  assert.equal(registroSelado(depois, migracoes, "0.3.0"), depois, "sem migração nova, o registro fica igual");
  assert.throws(() => registroSelado(antes, [{ nome: "0001_a.sql", sql: "outra" }, migracoes[1]], "0.2.0"), /0001_a\.sql já foi lançada e mudou/);
  assert.throws(() => registroSelado(antes, [migracoes[0]], "0.2.0"), /0002_b\.sql já foi lançada e sumiu/);
  assert.equal(soArquivosDaVersao(["nuvem/testes/migracoes-lancadas.json", "package.json"]), true);
});

test("versão nova só quando o que se instala mudou e a versão ficou a mesma", () => {
  assert.equal(precisaVersao(["agente/src/troca.ts"], "0.1.1", "0.1.1"), true);
  assert.equal(precisaVersao(["instalador/instalar.mjs", "README.md"], "0.1.1", "0.1.1"), true);
  assert.equal(precisaVersao(["agente/src/troca.ts"], "0.1.2", "0.1.1"), false, "já subiu");
  assert.equal(precisaVersao(["README.md", "docs/ARQUITETURA.md", "CHANGELOG.md"], "0.1.1", "0.1.1"), false, "só documentação");
  assert.equal(precisaVersao(["package.json"], "0.1.1", "0.1.1"), true);
});

test("comparação de versões", () => {
  assert.equal(maior("0.1.2", "0.1.1"), true);
  assert.equal(maior("0.2.0", "0.1.9"), true);
  assert.equal(maior("0.1.1", "0.1.1"), false);
  assert.equal(maior("0.1.0", "0.1.1"), false);
});

test("lançar recusa quando o run mais recente de algum workflow na main está vermelho", () => {
  const runs = [
    { workflowName: "Instalar nos três sistemas", conclusion: "success", status: "completed" },
    { workflowName: "Windows de verdade", conclusion: "failure", status: "completed" },
    { workflowName: "Instalar nos três sistemas", conclusion: "failure", status: "completed" },
  ];
  assert.deepEqual(workflowsVermelhos(runs), ["Windows de verdade"], "o vermelho antigo de um workflow que já ficou verde não conta");
  assert.deepEqual(workflowsVermelhos([{ workflowName: "Windows de verdade", conclusion: "", status: "in_progress" }, ...runs]), [], "rodando agora: espera o resultado");
  assert.deepEqual(workflowsVermelhos([]), []);
});

test("o ensaio da árvore de antes só vale para o commit de versão (só os arquivos da versão)", () => {
  assert.equal(soArquivosDaVersao(["package.json", "agente/package.json", "agente/src/config.ts", "README.md", "package-lock.json"]), true);
  assert.equal(soArquivosDaVersao(["package.json", "scripts/ensaio.mjs"]), false, "commit a mais depois do ensaio");
  assert.equal(soArquivosDaVersao(["agente/src/agente.ts"]), false);
  assert.equal(soArquivosDaVersao([]), false);
});

test("as partes de uma versão: migração é nuvem, funções e painel pelo resumo da nuvem, agente/mod/instalador são os computadores", () => {
  assert.deepEqual(partesDaVersao(["nuvem/migracoes/0029_x.sql", "nuvem/testes/x.test.mjs"]), { nuvem: true, funcoes: false, painel: false, computadores: false });
  assert.deepEqual(partesDaVersao(["painel/src/lib/atualizar.test.ts", "agente/test/troca.test.ts"]), { nuvem: false, funcoes: false, painel: false, computadores: false });
  assert.deepEqual(partesDaVersao(["instalador/lib/painel.mjs"]), { nuvem: false, funcoes: false, painel: true, computadores: true });
  assert.deepEqual(partesDaVersao(["nuvem/provisionar.mjs", "mod/hooks/register.ts"]), { nuvem: false, funcoes: true, painel: false, computadores: true });
  assert.deepEqual(partesDaVersao(["README.md", "docs/ARQUITETURA.md"]), { nuvem: false, funcoes: false, painel: false, computadores: false });
});

test("o Para atualizar nunca diz que o painel vai junto com a nuvem sem a atualização completa", () => {
  const tudo = paraAtualizar({ nuvem: true, funcoes: true, painel: true, computadores: true });
  assert.match(tudo, /Nuvem:\* se atualiza sozinha/);
  assert.match(tudo, /Funções e painel:\* vão ao ar sozinhos só com a atualização completa ligada/);
  assert.match(tudo, /no computador que criou a instalação/);
  // a ordem: nuvem, funções e painel, computadores
  assert.ok(tudo.indexOf("Nuvem:") < tudo.indexOf("Funções e painel:") && tudo.indexOf("Funções e painel:") < tudo.indexOf("Computadores:"));
  // só o painel mudou: a nuvem ainda entra, porque a publicação só sai na versão em que ela está
  const soPainel = paraAtualizar({ nuvem: false, funcoes: false, painel: true, computadores: false });
  assert.match(soPainel, /Painel:\* vai ao ar sozinho/);
  assert.ok(soPainel.indexOf("Nuvem:") > -1 && soPainel.indexOf("Nuvem:") < soPainel.indexOf("Painel:"));
  assert.doesNotMatch(paraAtualizar({ nuvem: false, funcoes: false, painel: false, computadores: true }), /Painel|Nuvem/);
  assert.match(paraAtualizar({ nuvem: false, funcoes: false, painel: false, computadores: false }), /nada a fazer/);
});

// O Dependabot vermelho que a versão corrige (03/11/2026, minimatch): sem isso a correção nunca chegava à main.

test("o pacote e a pasta pelo título do run do Dependabot", () => {
  assert.deepEqual(pacoteDoDependabot("npm_and_yarn in /painel for minimatch - Update #1667469946"), { pasta: "/painel", pacote: "minimatch" });
  assert.deepEqual(pacoteDoDependabot("npm_and_yarn in / for @vitest/mocker - Update #1"), { pasta: "/", pacote: "@vitest/mocker" });
  assert.equal(pacoteDoDependabot("Dependabot Updates"), null);
});

test("intervalos vulneráveis do GitHub", () => {
  assert.equal(dentroDoIntervalo("10.2.6", "< 11.0.1"), true);
  assert.equal(dentroDoIntervalo("11.0.4", "< 11.0.1"), false);
  assert.equal(dentroDoIntervalo("10.1.0", ">= 10.0.0, < 10.2.3"), true);
  assert.equal(dentroDoIntervalo("10.2.3", ">= 10.0.0, < 10.2.3"), false);
  assert.equal(dentroDoIntervalo("9.9.9", ">= 10.0.0, < 10.2.3"), false);
  assert.equal(dentroDoIntervalo("1.2.3", "= 1.2.3"), true);
  assert.equal(dentroDoIntervalo("1.2.3", "~> 1.2"), true, "o que não sei ler conta como vulnerável");
});

test("o Dependabot vermelho só fica para trás quando o package-lock.json do HEAD não tem a versão vulnerável", () => {
  const titulo = "npm_and_yarn in /painel for minimatch - Update #1667469946";
  const lock = (v) => ({ packages: { "": {}, "node_modules/minimatch": { version: v }, "node_modules/x/node_modules/minimatch": { version: "11.0.4" } } });
  assert.deepEqual(versoesNoLock(lock("10.2.6"), "minimatch").sort(), ["10.2.6", "11.0.4"]);
  assert.equal(dependabotCorrigido(titulo, lock("11.0.4"), ["< 11.0.1", ">= 10.0.0, < 10.2.3"]), true);
  assert.equal(dependabotCorrigido(titulo, lock("10.2.6"), ["< 11.0.1"]), false, "uma cópia ainda vulnerável segura o lançamento");
  assert.equal(dependabotCorrigido(titulo, { packages: {} }, ["< 11.0.1"]), false, "sem o pacote no lock, não dá para afirmar");
  assert.equal(dependabotCorrigido(titulo, lock("11.0.4"), []), false, "sem alerta aberto para conferir, segue recusando");
  assert.equal(dependabotCorrigido("título estranho", lock("11.0.4"), ["< 11.0.1"]), false);
});
