// Credenciais locais: chaveiro do macOS (stdin quando cabe, argv quando não), arquivo no Linux/Windows, sombra.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { ChaveiroMac, comandoGravar, decodificarSaida, LIMITE_LINHA } from "../src/credenciais/macos.js";
import { CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { CredenciaisArquivo } from "../src/credenciais/arquivo.js";
import { CredenciaisSombra } from "../src/credenciais/sombra.js";
import { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import { comLogin, EntradaIlegivel, servicoDaPasta, soLogin, SERVICO_PRINCIPAL } from "../src/credenciais/blob.js";
import { PRINCIPAL, type Credenciais } from "../src/credenciais/tipos.js";
import { LogMemoria } from "../src/util/log.js";
import { ExecutorFalso, blob, montar } from "./falsos.js";

/** Chaveiro falso por trás do `security`: entende o -i (stdin) e o argv, e guarda o valor decodificado do -X. */
function securityFalso() {
  const exec = new ExecutorFalso();
  const itens = new Map<string, string>();
  exec.responder = (argv, entrada) => {
    if (argv[1] === "-i") {
      const linha = entrada!;
      if (linha.length > 4034) return { codigo: 1, saida: "", erro: "linha cortada" };
      const m = /-s "([^"]+)" -X ([0-9a-f]+)/.exec(linha)!;
      itens.set(m[1]!, Buffer.from(m[2]!, "hex").toString("utf8"));
      return { codigo: 0, saida: "", erro: "" };
    }
    if (argv[1] === "add-generic-password") {
      itens.set(argv[argv.indexOf("-s") + 1]!, Buffer.from(argv[argv.indexOf("-X") + 1]!, "hex").toString("utf8"));
      return { codigo: 0, saida: "", erro: "" };
    }
    if (argv[1] === "find-generic-password") {
      const v = itens.get(argv[argv.indexOf("-s") + 1]!);
      return v === undefined ? { codigo: 44, saida: "", erro: "" } : { codigo: 0, saida: v + "\n", erro: "" };
    }
    if (argv[1] === "delete-generic-password") itens.delete(argv[argv.indexOf("-s") + 1]!);
    return { codigo: 0, saida: "", erro: "" };
  };
  return { exec, itens };
}

describe("chaveiro do macOS", () => {
  test("linha curta vai pelo stdin e longa pelo argv, como o assistente faz", () => {
    const curto = comandoGravar("eu", "s", JSON.stringify({ x: "a".repeat(100) }));
    assert.deepEqual(curto.argv, ["security", "-i"]);
    assert.match(curto.entrada!, /add-generic-password -U -a "eu" -s "s" -X [0-9a-f]+\n/);
    const longo = comandoGravar("eu", "s", JSON.stringify({ x: "a".repeat(3000) }));
    assert.deepEqual(longo.argv.slice(0, 2), ["security", "add-generic-password"]);
    assert.equal(longo.entrada, null);
    assert.ok(curto.entrada!.length <= LIMITE_LINHA);
  });

  test("nome de entrada com aspas é recusado (nada de injeção na linha do -i)", () => {
    assert.throws(() => comandoGravar('eu" -s "outro', "s", "{}"));
  });

  test("entrada de cada pasta: Claude Code-credentials-<sha256(pasta)[:8]>", () => {
    const pasta = "/Users/x/.reveza/contas/ab12";
    assert.equal(servicoDaPasta(pasta), `${SERVICO_PRINCIPAL}-${createHash("sha256").update(pasta).digest("hex").slice(0, 8)}`);
    const ch = new ChaveiroMac(new ExecutorFalso(), "eu");
    assert.equal(ch.nome(PRINCIPAL), "Claude Code-credentials");
    assert.equal(ch.nome(pasta), servicoDaPasta(pasta));
  });

  test("a principal grande (com mcpOAuth) volta igual", async () => {
    const { exec } = securityFalso();
    const ch = new ChaveiroMac(exec, "eu");
    const grande = { ...blob("A1"), mcpOAuth: { y: "z".repeat(3000) } };
    await ch.gravar(PRINCIPAL, grande);
    assert.deepEqual(await ch.ler(PRINCIPAL), grande);
    const gravacao = exec.chamadas.find((c) => c.argv[1] === "add-generic-password")!;
    assert.ok(gravacao, "a grande vai pelo argv");
  });

  test("a de conta (pequena) vai pelo stdin e o token não aparece no argv", async () => {
    const { exec } = securityFalso();
    const ch = new ChaveiroMac(exec, "eu");
    await ch.gravar("/p/conta", blob("SEGREDO1"));
    assert.ok(exec.chamadas.every((c) => !c.argv.join(" ").includes(Buffer.from("SEGREDO1").toString("hex"))));
    assert.equal((await ch.ler("/p/conta"))?.claudeAiOauth?.accessToken, "SEGREDO1");
  });

  test("o chaveiro que não apagou aparece no registro, uma vez por episódio, e o que já não existia não (0.33.5)", async () => {
    const { exec, itens } = securityFalso();
    const original = exec.responder;
    const ch = new ChaveiroMac(exec, "eu");
    const avisos: string[] = [];
    ch.avisar = (x) => void avisos.push(x);
    const apagando = (codigo: number) =>
      (exec.responder = (argv, entrada) => (argv[1] === "delete-generic-password" ? { codigo, saida: "", erro: "User interaction is not allowed." } : original(argv, entrada)));
    await ch.gravar("/p/conta", blob("SEGREDO1"));
    apagando(36);
    for (let i = 0; i < 5; i++) await ch.apagar("/p/conta");
    assert.equal(avisos.length, 1);
    assert.ok(avisos[0]!.includes(servicoDaPasta("/p/conta")) && avisos[0]!.includes("36"), avisos[0]);
    assert.doesNotMatch(avisos[0]!, /SEGREDO1/);
    assert.equal(itens.size, 1);
    // o de outra pasta é outro episódio
    await ch.apagar(PRINCIPAL);
    assert.equal(avisos.length, 2);
    apagando(44);
    await ch.apagar("/p/nunca-teve");
    assert.equal(avisos.length, 2, "não havia nada a apagar");
    exec.responder = original;
    await ch.apagar("/p/conta");
    assert.equal(itens.size, 0);
    assert.equal(avisos.length, 2);
    apagando(36);
    await ch.apagar("/p/conta");
    assert.equal(avisos.length, 3, "apagou, e parou de novo");
    ch.avisar = undefined;
    await ch.apagar("/p/outra"); // o comando do terminal não tem registro: segue calado, como era
  });

  test("esse aviso vai ao registro do agente (0.33.5)", async () => {
    const m = await montar();
    try {
      (m.cred as Credenciais).avisar!("o chaveiro não apagou X");
      assert.equal(m.log.linhas.filter((l) => l === "[erro] o chaveiro não apagou X").length, 1);
    } finally {
      m.limpar();
    }
  });

  test("leitura estrita: não existe é null; chaveiro que não respondeu é erro (a troca não sobrescreve a principal)", async () => {
    const exec = new ExecutorFalso();
    const ch = new ChaveiroMac(exec, "eu");
    exec.responder = () => ({ codigo: 44, saida: "", erro: "could not be found" });
    assert.equal(await ch.lerEstrito(PRINCIPAL), null);
    exec.responder = () => ({ codigo: 51, saida: "", erro: "User interaction is not allowed." });
    assert.equal(await ch.ler(PRINCIPAL), null, "a leitura comum segue tratando como vazia");
    await assert.rejects(ch.lerEstrito(PRINCIPAL), /não respondeu/);
    exec.responder = () => ({ codigo: 0, saida: JSON.stringify(blob("A1")), erro: "" });
    assert.equal((await ch.lerEstrito(PRINCIPAL))?.claudeAiOauth?.accessToken, "A1");
  });

  test("leitura estrita: o que está lá e não é um login se distingue de quem não respondeu (0.33.1)", async () => {
    const exec = new ExecutorFalso();
    const ch = new ChaveiroMac(exec, "eu");
    for (const saida of ["", "cortado {", "7"]) {
      exec.responder = () => ({ codigo: 0, saida, erro: "" });
      await assert.rejects(ch.lerEstrito(PRINCIPAL), (e: Error) => e instanceof EntradaIlegivel && !e.message.includes("cortado"));
    }
    exec.responder = () => ({ codigo: 51, saida: "", erro: "" });
    await assert.rejects(ch.lerEstrito(PRINCIPAL), (e: Error) => !(e instanceof EntradaIlegivel));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reveza-cred-"));
    try {
      for (const [cr, arquivo] of [[new CredenciaisArquivo(dir), ".credentials.json"], [new CredenciaisAgyArquivo(dir), "antigravity-oauth-token"]] as const) {
        assert.equal(await cr.lerEstrito(PRINCIPAL), null);
        fs.writeFileSync(path.join(dir, arquivo), "");
        await assert.rejects(cr.lerEstrito(PRINCIPAL), EntradaIlegivel);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("com o chaveiro trancado, o assistente guarda o login num arquivo da pasta: ele é lido, e sai quando o chaveiro volta (0.33.3)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reveza-cred-"));
    try {
      const { exec, itens } = securityFalso();
      const original = exec.responder;
      const ch = new ChaveiroMac(exec, "eu");
      const arquivo = path.join(dir, ".credentials.json");
      const por = (tok: string) => fs.writeFileSync(arquivo, JSON.stringify(blob(tok)));
      assert.equal(await ch.lerEstrito(dir), null, "nem num lugar, nem no outro");
      por("A1");
      exec.responder = () => ({ codigo: 36, saida: "", erro: "User interaction is not allowed." });
      await assert.rejects(ch.lerEstrito(dir), /não respondeu/, "trancado, ainda não se sabe o que há no chaveiro");
      assert.equal(await ch.ler(dir), null);
      await assert.rejects(ch.gravar(dir, blob("A2")));
      assert.ok(fs.existsSync(arquivo), "sem gravar no chaveiro, o arquivo fica");
      exec.responder = original;
      assert.deepEqual(await ch.lerEstrito(dir), blob("A1"));
      assert.deepEqual(await ch.ler(dir), blob("A1"));
      // o que está no chaveiro vale, como no assistente
      itens.set(servicoDaPasta(dir), JSON.stringify(blob("A3")));
      assert.deepEqual(await ch.ler(dir), blob("A3"));
      itens.clear();
      // gravar confere no chaveiro, e não no arquivo, que pode ter o mesmo login
      exec.responder = (argv, entrada) => (argv[1] === "-i" ? { codigo: 0, saida: "", erro: "" } : original(argv, entrada));
      await assert.rejects(ch.gravar(dir, blob("A1")), /não consegui gravar/);
      assert.ok(fs.existsSync(arquivo));
      exec.responder = original;
      await ch.gravar(dir, blob("A1"));
      assert.equal(fs.existsSync(arquivo), false);
      assert.deepEqual(await ch.ler(dir), blob("A1"));
      // recolher: do arquivo para o chaveiro, nunca por cima do que já está lá
      por("A0");
      await ch.recolher(dir);
      assert.deepEqual(await ch.ler(dir), blob("A1"));
      itens.clear();
      exec.responder = (argv, entrada) => (argv[1] === "-i" ? { codigo: 36, saida: "", erro: "" } : original(argv, entrada));
      await assert.rejects(ch.recolher(dir));
      assert.deepEqual(await ch.ler(dir), blob("A0"), "sem conseguir, ele segue no arquivo");
      exec.responder = original;
      await ch.recolher(dir);
      assert.equal(fs.existsSync(arquivo), false);
      assert.deepEqual(JSON.parse(itens.get(servicoDaPasta(dir))!), blob("A0"));
      por("A1");
      await ch.apagar(dir);
      assert.equal(await ch.lerEstrito(dir), null, "apagar tira dos dois lugares");
      // um arquivo pela metade não é um login; um que não abre não é "não há"
      fs.writeFileSync(arquivo, "{");
      await assert.rejects(ch.lerEstrito(dir), EntradaIlegivel);
      fs.rmSync(arquivo);
      fs.mkdirSync(arquivo);
      await assert.rejects(ch.lerEstrito(dir), (e: Error) => !(e instanceof EntradaIlegivel));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a principal só vale pelo chaveiro: um arquivo antigo em ~/.claude não é lido nem apagado", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reveza-cred-"));
    const casa = process.cwd();
    try {
      process.chdir(dir);
      for (const p of ["", PRINCIPAL]) fs.mkdirSync(path.join(dir, p), { recursive: true });
      const arquivos = [path.join(dir, ".credentials.json"), path.join(dir, PRINCIPAL, ".credentials.json")];
      for (const a of arquivos) fs.writeFileSync(a, JSON.stringify(blob("VELHO")));
      const ch = new ChaveiroMac(securityFalso().exec, "eu");
      assert.equal(await ch.lerEstrito(PRINCIPAL), null);
      await ch.gravar(PRINCIPAL, blob("A1"));
      await ch.apagar(PRINCIPAL);
      for (const a of arquivos) assert.ok(fs.existsSync(a));
    } finally {
      process.chdir(casa);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("gravação que não volta igual é erro", async () => {
    const { exec } = securityFalso();
    const original = exec.responder;
    exec.responder = (argv, entrada) => (argv[1] === "find-generic-password" ? { codigo: 0, saida: '{"outro":1}', erro: "" } : original(argv, entrada));
    await assert.rejects(new ChaveiroMac(exec, "eu").gravar("/p/c", blob("A1")));
  });

  test("valor com acento volta em hexa do security e é decodificado", () => {
    const json = JSON.stringify({ org: "Organização" });
    assert.equal(decodificarSaida(Buffer.from(json).toString("hex")), json);
    assert.equal(decodificarSaida('{"a":1}\n'), '{"a":1}');
    assert.equal(decodificarSaida(""), null);
  });
});

describe("arquivo (Linux e Windows)", () => {
  test("principal em ~/.claude/.credentials.json, conta na pasta dela, modo 600", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reveza-cred-"));
    try {
      const principalDir = path.join(dir, ".claude");
      const cr = new CredenciaisArquivo(principalDir);
      await cr.gravar(PRINCIPAL, blob("A1"));
      assert.equal(cr.nome(PRINCIPAL), path.join(principalDir, ".credentials.json"));
      if (process.platform !== "win32") assert.equal(fs.statSync(cr.nome(PRINCIPAL)).mode & 0o777, 0o600);
      const conta = path.join(dir, "contas", "x");
      await cr.gravar(conta, blob("B1"));
      assert.equal((await cr.ler(conta))?.claudeAiOauth?.accessToken, "B1");
      await cr.apagar(conta);
      assert.equal(await cr.ler(conta), null);
      assert.equal(fs.readdirSync(principalDir).filter((n) => n.includes(".tmp")).length, 0, "sem sobra de arquivo temporário");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("regras do conteúdo", () => {
  test("soLogin e comLogin mexem só no login", () => {
    const base = { ...blob("A1"), mcpOAuth: { m: 1 } };
    assert.deepEqual(Object.keys(soLogin(base)).sort(), ["claudeAiOauth", "organizationUuid"]);
    const novo = comLogin(base, blob("B1"));
    assert.equal(novo.claudeAiOauth?.accessToken, "B1");
    assert.deepEqual(novo.mcpOAuth, { m: 1 });
  });

  test("sombra: lê de verdade, não grava nem apaga, e registra o que faria", async () => {
    const base = new CredenciaisFalsas();
    base.d.set(PRINCIPAL, blob("A1"));
    const log = new LogMemoria();
    const s = new CredenciaisSombra(base, log);
    assert.equal((await s.ler(PRINCIPAL))?.claudeAiOauth?.accessToken, "A1");
    await s.gravar(PRINCIPAL);
    await s.apagar(PRINCIPAL);
    assert.equal(base.token(PRINCIPAL), "A1");
    assert.equal(base.gravacoes.length, 0);
    assert.equal(log.linhas.filter((l) => l.includes("faria")).length, 2);
  });
});
