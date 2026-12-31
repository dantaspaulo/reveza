// Conectar conta do agy pelo painel (v4): o LoginsAgy abre o login do Google tirando o token ativo do lugar,
// importa o token novo pelo caminho do `reveza agy importar` e devolve a ativa em
// todo desfecho: sucesso, conta errada, processo que morre, cancelamento. E o comando novo no Agente:
// recusa clara com sessão do agy aberta, e o ciclo do agy parado enquanto o login está aberto.
// Tudo com falsos e pastas temporárias: nenhum agy de verdade roda aqui.

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { AgyCli } from "../src/agycli.js";
import { ARQUIVO_TOKEN_AGY, CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { oauthDe, type Blob } from "../src/credenciais/blob.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { estadoInicial, provedorDe } from "../src/estado.js";
import { importarContasAgy } from "../src/importar-agy.js";
import { LoginsAgy } from "../src/logins-agy.js";
import { novoTrocadorAgy } from "../src/montagem-agy.js";
import type { Executor, Resultado } from "../src/util/executor.js";
import { LogMemoria } from "../src/util/log.js";
import { cifrarComoOPainel, ExecutorFalso, ProcessoFalso, RelogioFalso, T0, montar, pastaTemporaria } from "./falsos.js";

/** O arquivo de token do agy como ele é (o formato dos testes da v1/v2), com o e-mail que ele declara. */
function blobAgy(tok: string, email: string | null, agora = T0): Blob {
  const token: Record<string, unknown> = {};
  token["access" + "_token"] = tok;
  token["refresh" + "_token"] = `r${tok}`;
  token["token" + "_type"] = "Bearer";
  token["expiry"] = new Date((agora + 3600) * 1000).toISOString();
  return { auth_method: "oauth", token, ...(email ? { id_token_email: email } : {}) } as Blob;
}

const USO_JSON = { groups: [{ name: "gemini", buckets: [{ id: "gemini-5h", remaining_fraction: 0.9 }, { id: "gemini-weekly", remaining_fraction: 0.9 }] }] };

/**
 * A lista de processos do agy como o sistema responde: o AgyCli pergunta ao tasklist no Windows e ao pgrep
 * nos outros (escolhe por process.platform), então o falso responde aos dois, cada um no formato dele. Sem
 * isso, no Windows a pergunta caía na resposta padrão e contava sempre zero. Devolve null para outro comando.
 */
function listaDeProcessos(argv: string[], pids: number[]): Resultado | null {
  if (argv[0] === "pgrep") {
    return pids.length ? { codigo: 0, saida: pids.map((p) => `${p}\n`).join(""), erro: "" } : { codigo: 1, saida: "", erro: "" };
  }
  if (argv[0] === "tasklist") {
    const nome = /IMAGENAME eq (.+)$/.exec(argv[2] ?? "")?.[1] ?? "agy";
    const saida = pids.length
      ? pids.map((p) => `"${nome}","${p}","Console","1","12.345 K"\r\n`).join("")
      : "INFO: No tasks are running which match the specified criteria.\r\n";
    return { codigo: 0, saida, erro: "" };
  }
  return null;
}

function montarLogins(opcoes: { abertos?: number[] } = {}) {
  const tmp = pastaTemporaria();
  const relogio = new RelogioFalso();
  const estado = estadoInicial();
  const proc = new ProcessoFalso();
  const exec: Executor = {
    rodar: async (argv): Promise<Resultado> => {
      const lista = listaDeProcessos(argv, opcoes.abertos ?? []);
      if (lista) return lista;
      return { codigo: 0, saida: JSON.stringify(USO_JSON), erro: "" };
    },
    iniciar: () => proc,
  };
  const cli = new AgyCli(exec, "/falso/agy");
  const trocador = novoTrocadorAgy({ estado, c: tmp.c, exec, relogio, log: new LogMemoria(), salvar: () => undefined });
  const cred = new CredenciaisAgyArquivo(tmp.c.principalAgyDir);
  const terminados: { email: string; id: string | null }[] = [];
  // o mesmo caminho do Agente.importarTokenAgy: o blob sozinho numa pasta, e a importação de sempre
  const importar = async (blob: Blob) => {
    const dir = fs.mkdtempSync(path.join(tmp.c.base, "login-agy-imp-"));
    try {
      fs.writeFileSync(path.join(dir, ARQUIVO_TOKEN_AGY), JSON.stringify(blob), { mode: 0o600 });
      const rel = await importarContasAgy({ de: dir, estado, trocador, cred, salvar: () => undefined });
      const c = rel.contas[0];
      return c ? { id: c.id, email: c.email } : null;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  const logins = new LoginsAgy(trocador, cred, cli, relogio, path.join(tmp.c.base, "login-agy"), importar, async (login, id) => {
    terminados.push({ email: login.email, id });
  });
  return { tmp, relogio, estado, proc, cli, trocador, cred, logins, terminados };
}

const tokenAtivo = async (m: ReturnType<typeof montarLogins>) => {
  const b = await m.cred.ler(PRINCIPAL);
  return b ? oauthDe(b, "agy").accessToken : null;
};

describe("LoginsAgy", () => {
  let m: ReturnType<typeof montarLogins>;
  afterEach(() => m?.tmp.limpar());

  test("sucesso: importa a conta nova, restaura a ativa e a nova não fica ativa", async () => {
    m = montarLogins();
    await m.cred.gravar(PRINCIPAL, blobAgy("A1", "a@exemplo.com", m.relogio.agora()));
    const login = await m.logins.iniciar("nova@exemplo.com");
    assert.equal(await tokenAtivo(m), null, "sem token no arquivo, é assim que o agy nasce no login");

    m.proc.emitir("Please visit https://accounts.google.com/o/oauth2/auth?client_id=x to authorize. Enter the authorization code:");
    await m.logins.aguardarEndereco(login);
    assert.ok(login.url?.startsWith("https://accounts.google.com/"), login.url ?? "sem endereço");
    assert.deepEqual(m.logins.codigo(login.id, "4/0codigo"), { ok: true });
    assert.ok(m.proc.escrito.includes("4/0codigo\n"), "o código foi para a entrada do processo");

    // o agy terminou o login e gravou o token da conta nova no arquivo ativo
    await m.cred.gravar(PRINCIPAL, blobAgy("B1", "nova@exemplo.com", m.relogio.agora()));
    await login.concluido;

    assert.equal(login.estado, "ok");
    assert.ok(login.conta);
    const conta = m.estado.contas[login.conta!]!;
    assert.equal(conta.email, "nova@exemplo.com");
    assert.equal(provedorDe(conta), "agy");
    assert.equal(oauthDe((await m.cred.ler(conta.pasta))!, "agy").accessToken, "B1", "o token novo mora na pasta da conta nova");
    assert.equal(await tokenAtivo(m), "A1", "a ativa voltou a ser a de antes do login");
    assert.equal(m.proc.vivo, false, "o processo do login foi encerrado");
    assert.deepEqual(m.terminados, [{ email: "nova@exemplo.com", id: login.conta }]);
  });

  // a mensagem do login do agy que falha vai à nuvem num evento (loginAgyTerminou), que todo membro do painel lê
  test("o login que falha não leva o código repetido na saída: a mensagem que sai daqui vem limpa", async () => {
    m = montarLogins();
    const login = await m.logins.iniciar("nova@exemplo.com");
    assert.deepEqual(m.logins.codigo(login.id, "4/0AbC-dEf_123456"), { ok: true });
    m.proc.emitir("Error: exchange failed for code 4/0AbC-dEf_123456 (?code=4%2F0AbC-dEf_123456)");
    m.proc.fim(1);
    await login.concluido;
    assert.equal(login.estado, "erro");
    assert.match(login.mensagem, /não terminou\. Error: exchange failed for code … \(\?code=…\)/);
    assert.ok(!JSON.stringify([login.saida, m.logins.publico()]).includes("0AbC"));
  });

  // sem endereço antes (o agy abriu o navegador sozinho), o primeiro que aparece vira o do login, e pode ser o do erro
  test("nem o endereço do login, nem uma linha maior que o corte, guardam o código", async () => {
    m = montarLogins();
    const login = await m.logins.iniciar("nova@exemplo.com");
    const comprido = `4/0${"a1B2".repeat(90)}`;
    for (const c of ["4/0AbC-dEf_123456", comprido]) assert.deepEqual(m.logins.codigo(login.id, c), { ok: true });
    m.proc.emitir('Post "https://oauth2.exemplo.com/token?code=4%2F0AbC-dEf_123456": bad request');
    assert.equal(login.url, "https://oauth2.exemplo.com/token?code=…");
    m.proc.emitir(`Error: exchange failed for code ${comprido}`);
    assert.equal(login.saida.at(-1), "Error: exchange failed for code …");
    assert.ok(!/0AbC|a1B2/.test(JSON.stringify([login.saida, m.logins.publico()])));
    m.proc.fim(1);
    await login.concluido;
  });

  test("sem conta ativa antes: no fim, o arquivo ativo volta a não existir", async () => {
    m = montarLogins();
    const login = await m.logins.iniciar("nova@exemplo.com");
    await m.cred.gravar(PRINCIPAL, blobAgy("B1", "nova@exemplo.com", m.relogio.agora()));
    await login.concluido;
    assert.equal(login.estado, "ok");
    assert.equal(await tokenAtivo(m), null, "a conta nova entrou no rodízio, não como ativa");
  });

  test("conta errada: o login que voltou de outra conta é descartado e a ativa restaurada", async () => {
    m = montarLogins();
    await m.cred.gravar(PRINCIPAL, blobAgy("A1", "a@exemplo.com", m.relogio.agora()));
    const login = await m.logins.iniciar("nova@exemplo.com");
    await m.cred.gravar(PRINCIPAL, blobAgy("B1", "outra@exemplo.com", m.relogio.agora()));
    await login.concluido;
    assert.equal(login.estado, "erro");
    assert.match(login.mensagem, /outra@exemplo\.com/);
    assert.equal(Object.keys(m.estado.contas).length, 0, "nenhuma conta foi cadastrada");
    assert.equal(await tokenAtivo(m), "A1", "a ativa não foi tocada");
    assert.deepEqual(m.terminados, [{ email: "nova@exemplo.com", id: null }]);
  });

  test("o processo morre sem token: erro, ativa restaurada, estado intacto", async () => {
    m = montarLogins();
    await m.cred.gravar(PRINCIPAL, blobAgy("A1", "a@exemplo.com", m.relogio.agora()));
    const login = await m.logins.iniciar("nova@exemplo.com");
    m.proc.fim(1);
    await login.concluido;
    assert.equal(login.estado, "erro");
    assert.equal(Object.keys(m.estado.contas).length, 0);
    assert.equal(await tokenAtivo(m), "A1");
  });

  test("cancelar no meio: restaura a ativa e não importa nada", async () => {
    m = montarLogins();
    await m.cred.gravar(PRINCIPAL, blobAgy("A1", "a@exemplo.com", m.relogio.agora()));
    const login = await m.logins.iniciar("nova@exemplo.com");
    assert.deepEqual(m.logins.cancelar(login.id), { ok: true });
    await login.concluido;
    assert.equal(login.estado, "erro");
    assert.equal(login.mensagem, "Cancelado.");
    assert.equal(Object.keys(m.estado.contas).length, 0);
    assert.equal(await tokenAtivo(m), "A1");
  });

  test("obstáculo: sessão do agy aberta recusa, e um segundo login também", async () => {
    m = montarLogins({ abertos: [1234] });
    const com = await m.logins.obstaculo();
    assert.match(com ?? "", /sessão do agy aberta/);
  });

  test("obstáculo some sem processo, e o login aberto vira o obstáculo", async () => {
    m = montarLogins();
    assert.equal(await m.logins.obstaculo(), null);
    const login = await m.logins.iniciar("nova@exemplo.com");
    assert.match((await m.logins.obstaculo()) ?? "", /já há um login do agy em andamento/);
    m.logins.cancelar(login.id);
    await login.concluido;
    assert.equal(await m.logins.obstaculo(), null, "terminado o login, o caminho libera");
  });
});

describe("AgyCli: login e processos", () => {
  test("login roda o agy puro, com o armazenamento em arquivo forçado", async () => {
    const exec = new ExecutorFalso();
    const cli = new AgyCli(exec, "/falso/agy");
    const proc = cli.login("/tmp/pasta", "nova@exemplo.com");
    assert.ok(proc);
    assert.deepEqual(exec.iniciados[0]!.argv, ["/falso/agy"]);
    assert.equal(exec.iniciados[0]!.op.env?.GEMINI_FORCE_FILE_STORAGE, "true");
    assert.equal(exec.iniciados[0]!.op.cwd, "/tmp/pasta");
  });

  test("processosEmCurso conta pelo pgrep; 1 é zero, erro é 'não sei'", { skip: process.platform === "win32" && "no Windows a contagem é pelo tasklist (teste abaixo)" }, async () => {
    const exec = new ExecutorFalso();
    const cli = new AgyCli(exec, "/falso/agy");
    exec.responder = () => ({ codigo: 0, saida: "11\n22\n", erro: "" });
    assert.equal(await cli.processosEmCurso(), 2);
    exec.responder = () => ({ codigo: 1, saida: "", erro: "" });
    assert.equal(await cli.processosEmCurso(), 0, "o pgrep sai com 1 quando não há ninguém");
    exec.responder = () => ({ codigo: 101, saida: "", erro: "falhou" });
    assert.equal(await cli.processosEmCurso(), -1);
  });

  test("processosEmCurso no Windows conta pelo tasklist; sem ninguém é zero, erro é 'não sei'", { skip: process.platform !== "win32" && "só no Windows (fora dele a contagem é pelo pgrep)" }, async () => {
    const exec = new ExecutorFalso();
    // barras normais: o Windows aceita, e o teste também se prova num Mac fingindo Windows
    const cli = new AgyCli(exec, "C:/Users/x/.local/bin/agy.exe");
    exec.responder = (argv) => listaDeProcessos(argv, [11, 22]) ?? { codigo: 0, saida: "", erro: "" };
    assert.equal(await cli.processosEmCurso(), 2);
    assert.deepEqual(exec.chamadas.at(-1)!.argv.slice(0, 3), ["tasklist", "/FI", "IMAGENAME eq agy.exe"]);
    exec.responder = (argv) => listaDeProcessos(argv, []) ?? { codigo: 0, saida: "", erro: "" };
    assert.equal(await cli.processosEmCurso(), 0, "o tasklist sai com 0 e uma linha INFO quando não há ninguém");
    exec.responder = () => ({ codigo: 1, saida: "", erro: "falhou" });
    assert.equal(await cli.processosEmCurso(), -1);
  });
});

/** O processo do login que já entrega o endereço quando a primeira linha é registrada (como o agy faz ao nascer). */
class ProcLogin extends ProcessoFalso {
  override aoLinha(fn: (l: string) => void): void {
    super.aoLinha(fn);
    fn("Please visit https://accounts.google.com/o/oauth2/auth?client_id=x to authorize. Enter the authorization code:");
  }
}

describe("o comando conectar_agy no Agente", () => {
  let proc: ProcLogin;
  /** Pids do agy rodando no computador (vazio: ninguém). */
  let abertos: number[] = [];

  function execDoLogin(): Executor {
    proc = new ProcLogin();
    return {
      rodar: async (argv): Promise<Resultado> => {
        const lista = listaDeProcessos(argv, abertos);
        if (lista) return lista;
        return { codigo: 0, saida: JSON.stringify(USO_JSON), erro: "" };
      },
      iniciar: () => proc,
    };
  }

  test("com sessão do agy aberta, recusa com o motivo (409) e não abre login", async () => {
    abertos = [999];
    const m = await montar({ exec: execDoLogin() });
    try {
      const r = await m.agente.executar({ id: 1, acao: "conectar_agy", corpo: { email: "nova@exemplo.com" } });
      assert.equal(r.status, 409);
      assert.match(String((r.corpo as { erro?: string }).erro ?? ""), /sessão do agy aberta/);
      assert.equal(m.agente.loginsAgy.emAndamento(), false);
    } finally {
      m.limpar();
    }
  });

  test("abre o login, o ciclo espera, e o token novo vira conta sem virar a ativa", async () => {
    abertos = [];
    const m = await montar({ exec: execDoLogin() });
    try {
      const cred = new CredenciaisAgyArquivo(m.c.principalAgyDir);
      await cred.gravar(PRINCIPAL, blobAgy("A1", "a@exemplo.com"));
      const r = await m.agente.executar({ id: 2, acao: "conectar_agy", corpo: { email: "nova@exemplo.com" } });
      assert.equal(r.status, 200);
      const corpo = r.corpo as { login_id: string; url: string };
      assert.ok(corpo.login_id);
      assert.ok(corpo.url.startsWith("https://accounts.google.com/"), corpo.url);
      assert.equal(m.agente.loginsAgy.emAndamento(), true);

      // o ciclo do agy com o login aberto: não confere a principal nem adota nada do arquivo
      await m.agente.cicloAgy();
      assert.equal(await cred.ler(PRINCIPAL), null, "o arquivo segue apagado, esperando o login");
      assert.equal(Object.keys(m.agente.estado.contas).length, 0);

      const login = m.agente.loginsAgy.mapa.get(corpo.login_id)!;
      await cred.gravar(PRINCIPAL, blobAgy("B1", "nova@exemplo.com"));
      await login.concluido;
      assert.equal(login.estado, "ok");
      const conta = Object.values(m.agente.estado.contas).find((c) => c.email === "nova@exemplo.com");
      assert.ok(conta, "a conta nova entrou no estado");
      assert.equal(provedorDe(conta!), "agy");
      assert.equal(oauthDe((await cred.ler(PRINCIPAL))!, "agy").accessToken, "A1", "a ativa foi restaurada");
      assert.equal(m.agente.loginsAgy.emAndamento(), false);
    } finally {
      m.limpar();
    }
  });

  test("codigo_login_agy e cancelar_login_agy chegam ao login aberto", async () => {
    abertos = [];
    const m = await montar({ exec: execDoLogin() });
    try {
      const r = await m.agente.executar({ id: 3, acao: "conectar_agy", corpo: { email: "nova@exemplo.com" } });
      const { login_id, chave_codigo } = r.corpo as { login_id: string; chave_codigo: string };
      const cod = await m.agente.executar({ id: 4, acao: "codigo_login_agy", corpo: { login_id, codigo: "4/0xyz" } });
      assert.equal(cod.status, 200);
      assert.ok(proc.escrito.includes("4/0xyz\n"), "o de um painel que ainda não cifra segue valendo");
      // cifrado para este login (0.34.5)
      const env = await cifrarComoOPainel(chave_codigo, login_id, "4/0cifrado");
      assert.equal((await m.agente.executar({ id: 6, acao: "codigo_login_agy", corpo: { login_id, codigo: env } })).status, 200);
      assert.equal(proc.escrito.at(-1), "4/0cifrado\n");
      const ruim = await m.agente.executar({ id: 7, acao: "codigo_login_agy", corpo: { login_id, codigo: env.slice(0, -4) } });
      assert.equal(ruim.status, 400);
      assert.match(JSON.stringify(ruim.corpo), /não consegui abrir o código/, "e não \"código vazio\"");
      assert.equal(proc.escrito.at(-1), "4/0cifrado\n", "o que não abre não chega ao programa");
      const canc = await m.agente.executar({ id: 5, acao: "cancelar_login_agy", corpo: { login_id } });
      assert.equal(canc.status, 200);
      const login = m.agente.loginsAgy.mapa.get(login_id)!;
      await login.concluido;
      assert.equal(login.estado, "erro");
      assert.equal(Object.keys(m.agente.estado.contas).length, 0);
    } finally {
      m.limpar();
    }
  });
});
