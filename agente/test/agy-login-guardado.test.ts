// O login recém-feito no agy que não se leu, ou não se cadastrou, na hora em que ele acabou (0.33.5). O agy tem um arquivo de login
// só, e o Reveza devolvia a ele o login de antes de qualquer jeito: por cima do novo, que sumia. Agora o novo sai do lugar antes,
// sem precisar abrir, espera numa pasta dele, e a conferência se repete com as mesmas regras do fim do login.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import fsMutavel, * as fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import { REMOVIDAS_S } from "../src/agente.js";
import { aadConta, cifrarLoginDe, decifrarLoginDe } from "../src/cofre/cifra.js";
import { ARQUIVO_TOKEN_AGY, CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { oauthDe, type Blob } from "../src/credenciais/blob.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { provedorDe } from "../src/estado.js";
import { lerChave } from "../src/ligar.js";
import { LoginsAgy, type LoginAgy } from "../src/logins-agy.js";
import type { Executor, Resultado } from "../src/util/executor.js";
import { BancoFalso, montar, NuvemFalsa, ProcessoFalso, T0, type Montado } from "./falsos.js";

const H = 3600;
const NOVA = "nova@exemplo.com";
let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
let proc: ProcessoFalso;
let cred: CredenciaisAgyArquivo;
const desfazer: (() => void)[] = [];
afterEach(() => {
  while (desfazer.length) desfazer.pop()!();
  m?.limpar();
});

/** O arquivo de token do agy como ele é, com o e-mail que ele declara. */
function login(tok: string, email: string | null, horas = 1): Blob {
  const token: Record<string, unknown> = { ["access" + "_token"]: tok, ["refresh" + "_token"]: `r${tok}`, expiry: new Date((T0 + horas * H) * 1000).toISOString() };
  return { auth_method: "oauth", token, ...(email ? { id_token_email: email } : {}) } as Blob;
}

const lerCru = fsMutavel.readFileSync;
const tokenEm = (arquivo: string): string | null => {
  if (!fs.existsSync(arquivo)) return null;
  return oauthDe(JSON.parse(String(lerCru(arquivo, "utf8"))) as Blob, "agy").accessToken ?? null;
};
const ativo = () => path.join(m.c.principalAgyDir, ARQUIVO_TOKEN_AGY);
const e = () => m.agente.estado;
const contaDe = (email: string) => Object.values(e().contas).find((c) => c.email === email && provedorDe(c) === "agy");
const naConta = (email: string) => tokenEm(path.join(contaDe(email)?.pasta ?? "nenhuma", ARQUIVO_TOKEN_AGY));
const eventos = (r: RegExp) => e().eventos.filter((x) => r.test(x.texto));
/** O que ficou guardado dos logins que esperam: pasta por pasta. */
const base = () => path.join(m.c.base, "login-agy-guardado");
const esperam = () => (fs.existsSync(base()) ? fs.readdirSync(base()).map((x) => path.join(base(), x)) : []);

/** Uma chamada do sistema que falha quando o teste manda, como um arquivo preso por outro programa ou sem permissão. */
function falhar(fn: "readFileSync" | "readdirSync" | "renameSync" | "rmSync" | "openSync" | "mkdirSync" | "copyFileSync", quando: (...a: string[]) => boolean, code = "EACCES") {
  const alvo = fsMutavel as unknown as Record<string, (...a: unknown[]) => unknown>;
  const original = alvo[fn]!;
  let vezes = 0;
  let ligada = true;
  alvo[fn] = (...a) => {
    if (ligada && quando(...a.map(String))) {
      vezes++;
      throw Object.assign(new Error(`${code}: ${fn}`), { code });
    }
    return original(...a);
  };
  syncBuiltinESMExports();
  desfazer.push(() => {
    alvo[fn] = original;
    syncBuiltinESMExports();
  });
  return { soltar: () => void (ligada = false), vezes: () => vezes };
}

/** O arquivo não abre, esteja na pasta em que estiver. */
function calar(arquivo: string, vezes = Infinity) {
  const { ino } = fs.statSync(arquivo);
  let n = 0;
  return falhar("readFileSync", (p) => fs.existsSync(p) && fs.statSync(p).ino === ino && ++n <= vezes);
}

/** A conta A em uso no agy (a não ser com `semAtiva`), e a nuvem no ar. */
async function preparar({ semAtiva = false } = {}) {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  const exec: Executor = {
    rodar: async (argv): Promise<Resultado> => {
      if (argv[0] === "pgrep") return { codigo: 1, saida: "", erro: "" };
      if (argv[0] === "tasklist") return { codigo: 0, saida: "INFO: No tasks are running which match the specified criteria.\r\n", erro: "" };
      const buckets = [{ id: "gemini-5h", remaining_fraction: 0.9 }, { id: "gemini-weekly", remaining_fraction: 0.9 }];
      return { codigo: 0, saida: JSON.stringify({ groups: [{ name: "gemini", buckets }] }), erro: "" };
    },
    iniciar: () => (proc = new ProcessoFalso()),
  };
  m = await montar({ nuvem, exec });
  banco.agora = () => m.relogio.agora();
  cred = new CredenciaisAgyArquivo(m.c.principalAgyDir);
  if (!semAtiva) {
    e().ativaAgy = await conta("a@exemplo.com", "A1");
    await cred.gravar(PRINCIPAL, login("A1", "a@exemplo.com"));
  }
  await m.agente.busca();
  await m.agente.esperar();
}

async function conta(email: string, tok: string, horas = 1): Promise<string> {
  const tr = m.agente.trocadorAgy;
  const pasta = tr.novaPasta();
  await cred.gravar(pasta, login(tok, email, horas));
  return tr.registrar({ accountUuid: null, email, orgUuid: null, org: null, orgTipo: null, tier: null }, pasta, login(tok, email, horas));
}

const texto = (b: Blob | string) => (typeof b === "string" ? b : JSON.stringify(b));

/** O programa do agy acaba de gravar o login no arquivo ativo. */
function gravou(b: Blob | string) {
  fs.mkdirSync(m.c.principalAgyDir, { recursive: true });
  fs.writeFileSync(ativo(), texto(b));
}

/** Entra numa conta do agy do começo ao fim. `antes`: o que dá errado, com o arquivo novo já no lugar. */
async function entrar(b: Blob | string | null, { email = NOVA, contaId, antes }: { email?: string; contaId?: string; antes?: () => void } = {}): Promise<LoginAgy> {
  const l = await m.agente.loginsAgy.iniciar(email, contaId);
  if (b) gravou(b);
  antes?.();
  proc.fim(0);
  await l.concluido;
  await m.agente.esperar();
  return l;
}

/** Um minuto: a busca e o ciclo, com o que eles deixam rodando. */
async function minutos(n: number) {
  for (let i = 0; i < n; i++) {
    m.relogio.t += 61;
    await m.agente.busca();
    await m.agente.ciclo();
    await m.agente.esperar();
  }
}

/** O agente parou e religou: o que ele sabia de memória se perde, e fica o que está no disco. */
function religar() {
  for (const l of m.agente.loginsAgy.mapa.values()) if (l.estado === "aguardando") l.estado = "erro"; // quem vigiava morreu junto
  const a = m.agente as unknown as Record<string, unknown> & { importarTokenAgy: (b: Blob) => Promise<{ id: string; email: string | null } | null>; loginAgyTerminou: (l: LoginAgy, id: string | null) => Promise<void> };
  const antigo = a.loginsAgy as unknown as { cli: ConstructorParameters<typeof LoginsAgy>[2] };
  a.loginsAgy = new LoginsAgy(m.agente.trocadorAgy, cred, antigo.cli, m.relogio, path.join(m.c.base, "login-agy"), (b) => a.importarTokenAgy(b), (l, id) => a.loginAgyTerminou(l, id));
}

/** O disco não aceita gravar nas pastas das contas do agy. */
const semCadastro = () => falhar("openSync", (p) => p.startsWith(m.c.contasAgy), "ENOSPC");

describe("o arquivo do login do agy não abre na hora em que o login acaba", () => {
  test("o novo não some, o de antes volta na hora, e a conta entra sozinha quando ele abre", async () => {
    await preparar();
    let mudo!: ReturnType<typeof calar>;
    const l = await entrar(login("N1", NOVA), { antes: () => (mudo = calar(ativo())) });
    assert.equal(tokenEm(ativo()), "A1", "quem usa a conta de antes não para");
    assert.equal(l.estado, "erro");
    assert.match(l.mensagem, /não abriu/);
    assert.match(l.mensagem, /[Nn]ão precisa entrar de novo/);
    assert.doesNotMatch(l.mensagem, /O login do agy não terminou/);
    assert.equal(contaDe(NOVA), undefined);
    await minutos(3);
    assert.equal(contaDe(NOVA), undefined, "sem abrir, não entra");
    assert.equal(tokenEm(ativo()), "A1");
    mudo.soltar();
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
    assert.equal(l.estado, "ok");
    assert.match(l.mensagem, /nova@exemplo\.com.*conectada/);
    assert.equal(tokenEm(ativo()), "A1", "e entra como conta parada, nunca como a em uso");
    assert.equal(banco.chamadas.filter((c) => c.fn === "registrarConta" && c.args[0] === NOVA).length, 1, "chega à nuvem uma vez");
    assert.deepEqual(esperam(), [], "nada fica para trás");
    await minutos(2);
    assert.equal(eventos(/nova@exemplo\.com.*conectada/).length, 1);
  });

  test("falha uma vez só, na leitura que decide: entra no minuto seguinte", async () => {
    await preparar();
    const l = await entrar(login("N1", NOVA), { antes: () => calar(ativo(), 1) });
    assert.equal(tokenEm(ativo()), "A1");
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
    assert.equal(l.estado, "ok");
  });

  test("não abre nunca: nada some, um aviso só, o agy segue na conta de antes, e outro login pode abrir", async () => {
    await preparar();
    await entrar(login("N1", NOVA), { antes: () => calar(ativo()) });
    const [pasta] = esperam();
    const linhas = m.log.linhas.length;
    await minutos(20);
    assert.equal(tokenEm(path.join(pasta!, ARQUIVO_TOKEN_AGY)), "N1");
    if (process.platform !== "win32") assert.equal(fs.statSync(path.join(pasta!, ARQUIVO_TOKEN_AGY)).mode & 0o777, 0o600);
    if (process.platform !== "win32") assert.equal(fs.statSync(pasta!).mode & 0o777, 0o700);
    assert.equal(eventos(/não abriu/).length, 1);
    assert.equal(m.log.linhas.slice(linhas).filter((x) => /nova@exemplo|login do agy/.test(x)).length, 0);
    assert.equal(tokenEm(ativo()), "A1");
    assert.equal(m.agente.loginsAgy.emAndamento(), false, "o ciclo do agy segue");
    assert.equal(await m.agente.loginsAgy.obstaculo(), null);
  });

  test("sem permissão de leitura de verdade no arquivo novo", { skip: (process.platform === "win32" || process.getuid?.() === 0) && "o Windows e o administrador abrem mesmo assim" }, async () => {
    await preparar();
    await entrar(login("N1", NOVA), { antes: () => fs.chmodSync(ativo(), 0) });
    assert.equal(tokenEm(ativo()), "A1");
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
  });

  test("sem login antes: o arquivo ativo volta a não existir, e o novo espera", async () => {
    await preparar({ semAtiva: true });
    let mudo!: ReturnType<typeof calar>;
    await entrar(login("N1", NOVA), { antes: () => (mudo = calar(ativo())) });
    assert.equal(fs.existsSync(ativo()), false);
    assert.equal(m.agente.loginsAgy.emAndamento(), false);
    mudo.soltar();
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
  });

  test("quando abre, é de outra conta, ou está cortado: sai, e quem pediu fica sabendo", async () => {
    for (const [conteudo, aviso] of [[login("X1", "outra@exemplo.com"), /entrou como outra@exemplo\.com/], ["{", /nova@exemplo\.com não terminou/]] as const) {
      await preparar();
      let mudo!: ReturnType<typeof calar>;
      const l = await entrar(conteudo, { antes: () => (mudo = calar(ativo())) });
      mudo.soltar();
      await minutos(2);
      assert.equal(contaDe(NOVA) ?? contaDe("outra@exemplo.com"), undefined);
      assert.deepEqual(esperam(), []);
      assert.equal(l.estado, "erro");
      assert.equal(eventos(aviso).length, 1);
      assert.equal(tokenEm(ativo()), "A1");
      m.limpar();
    }
  });
});

describe("o cadastro da conta falha na hora em que o login do agy acaba", () => {
  test("o novo não some, nenhuma conta sem login entra na lista, e ele entra quando der", async () => {
    for (const declara of [NOVA, null]) {
      await preparar();
      const disco = semCadastro();
      const l = await entrar(login("N1", declara));
      assert.equal(tokenEm(ativo()), "A1");
      assert.match(l.mensagem, /não consegui cadastrar/);
      assert.match(l.mensagem, /[Nn]ão precisa entrar de novo/);
      await minutos(5);
      assert.equal(Object.values(e().contas).length, 1, "só a de antes");
      assert.equal(fs.readdirSync(m.c.contasAgy).length, 1, "nem pasta vazia");
      assert.equal(eventos(/não consegui cadastrar/).length, 1);
      disco.soltar();
      await minutos(1);
      const nova = Object.values(e().contas).find((c) => c.email !== "a@exemplo.com");
      assert.equal(tokenEm(path.join(nova!.pasta, ARQUIVO_TOKEN_AGY)), "N1");
      assert.equal(l.estado, "ok");
      assert.equal(Object.values(e().contas).length, 2);
      assert.deepEqual(esperam(), []);
      m.limpar();
    }
  });

  test("com a nuvem fora do ar, a conta entra aqui, e sobe quando ela volta", async () => {
    await preparar();
    banco.foraDoAr = true;
    const l = await entrar(login("N1", NOVA));
    assert.equal(l.estado, "ok");
    assert.equal(naConta(NOVA), "N1");
    assert.equal(tokenEm(ativo()), "A1");
    banco.foraDoAr = false;
    await minutos(6);
    assert.ok(contaDe(NOVA)!.contaId);
  });
});

describe("enquanto um login do agy espera", () => {
  test("cancelado, ele sai", async () => {
    await preparar();
    const l = await entrar(login("N1", NOVA), { antes: () => calar(ativo()) });
    assert.deepEqual(m.agente.loginsAgy.cancelar(l.id), { ok: true });
    await m.agente.esperar();
    await minutos(1);
    assert.deepEqual(esperam(), []);
    assert.equal(l.mensagem, "Cancelado.");
    assert.equal(contaDe(NOVA), undefined);
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("a conta que já estava aqui com um login velho recebe o novo", async () => {
    await preparar();
    const id = await conta(NOVA, "V1", -5);
    const l = await entrar(login("N1", NOVA), { antes: () => calar(ativo(), 1) });
    await minutos(1);
    assert.equal(l.conta, id);
    assert.equal(naConta(NOVA), "N1");
  });

  test("sem falha nenhuma, o login feito agora entra, mesmo com o da conta vencendo depois", async () => {
    await preparar();
    await conta(NOVA, "V1", 9);
    const l = await entrar(login("N1", NOVA));
    assert.match(l.mensagem, /conectada/);
    assert.equal(naConta(NOVA), "N1");
  });

  test("a que pede login recebe o novo, mesmo com o de antes vencendo depois", async () => {
    await preparar();
    const id = await conta(NOVA, "V1", 9);
    e().contas[id]!.precisaLogin = true;
    await entrar(login("N1", NOVA), { antes: () => calar(ativo(), 1) });
    e().contas[id]!.precisaLogin = true;
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
  });

  test("a que ganhou outro login depois fica com ele, e o que esperou sai", async () => {
    await preparar();
    const id = await conta(NOVA, "V1", -5);
    let mudo!: ReturnType<typeof calar>;
    const l = await entrar(login("N1", NOVA), { antes: () => (mudo = calar(ativo())) });
    await cred.gravar(e().contas[id]!.pasta, login("N2", NOVA, 3));
    // enquanto o da conta não abre, não se sabe qual vale
    const daConta = calar(path.join(e().contas[id]!.pasta, ARQUIVO_TOKEN_AGY));
    mudo.soltar();
    await minutos(1);
    assert.equal(esperam().length, 1);
    daConta.soltar();
    await minutos(1);
    assert.equal(naConta(NOVA), "N2");
    assert.deepEqual(esperam(), []);
    assert.equal(l.estado, "ok");
  });

  test("dois logins seguidos da mesma conta: fica o segundo, e o primeiro sai sem aviso", async () => {
    await preparar();
    await entrar(login("N1", NOVA), { antes: () => calar(ativo()) });
    m.relogio.t += 30;
    const segundo = await entrar(login("N2", NOVA, 2));
    assert.equal(segundo.estado, "ok");
    assert.deepEqual(esperam(), []);
    await minutos(2);
    assert.equal(naConta(NOVA), "N2");
    assert.equal(eventos(/não terminou/).length, 0);
  });

  test("dois que esperam, da mesma conta: o mais novo ganha, seja qual for a ordem do disco", async () => {
    await preparar();
    const mudos: ReturnType<typeof calar>[] = [];
    for (const tok of ["N1", "N2"]) {
      await entrar(login(tok, NOVA, tok === "N1" ? 1 : 2), { antes: () => mudos.push(calar(ativo())) });
      m.relogio.t += 30;
    }
    assert.equal(esperam().length, 2);
    for (const x of mudos) x.soltar();
    religar();
    await minutos(2);
    assert.equal(naConta(NOVA), "N2");
    assert.deepEqual(esperam(), []);
  });

  for (const daqui of [true, false]) {
    test(`a conta removida no painel não volta por ele (${daqui ? "ela estava aqui" : "ela nem estava neste computador"})`, async () => {
      await preparar();
      const contaId = banco.conta(NOVA, null, "agy").id;
      if (daqui) e().contas[await conta(NOVA, "V1", -5)]!.contaId = contaId;
      let mudo!: ReturnType<typeof calar>;
      const l = await entrar(login("N1", NOVA), { contaId: daqui ? undefined : contaId, antes: () => (mudo = calar(ativo())) });
      banco.removidas.push({ conta_id: contaId, email: NOVA });
      mudo.soltar();
      await minutos(1);
      assert.equal(contaDe(NOVA), undefined);
      assert.deepEqual(esperam(), []);
      assert.equal(l.estado, "erro");
      m.relogio.t += REMOVIDAS_S;
      await minutos(1);
      assert.equal(contaDe(NOVA), undefined);
    });
  }

  test("outro computador entrou nela depois: o cofre fica com o mais novo, e este também", async () => {
    await preparar();
    const chave = (await lerChave(m.guarda))!;
    const contaId = banco.conta(NOVA, null, "agy").id;
    const { cifrado, nonce } = cifrarLoginDe(chave, aadConta(contaId, 4), login("N9", NOVA, 5), "agy");
    banco.contas.get(contaId)!.cofre = { cifrado, nonce, versao: 4, expira_em: null };
    const id = await conta(NOVA, "V1", -5);
    Object.assign(e().contas[id]!, { contaId, precisaLogin: true, versaoCofre: 3 });
    await entrar(login("N1", NOVA), { contaId, antes: () => calar(ativo(), 1) });
    // só a conferência: a busca, se passasse antes, já traria o do cofre
    await m.agente.loginsAgy.conferirDeNovo();
    const c = banco.contas.get(contaId)!.cofre!;
    assert.equal(oauthDe(decifrarLoginDe(chave, aadConta(contaId, c.versao), c.cifrado, c.nonce).login, "agy").accessToken, "N9");
    assert.equal(naConta(NOVA), "N9");
    assert.equal(e().contas[id]!.precisaLogin, false);
  });

  test("a lista das removidas não se leu: sem a posse dela, o login não volta ao cofre com outro número", async () => {
    await preparar();
    const contaId = banco.conta(NOVA, null, "agy").id;
    e().contas[await conta(NOVA, "V1", -5)]!.contaId = contaId;
    const { contasRemovidas, pegarPosse } = nuvem;
    // como a 0068: a posse de uma conta que não existe dá erro
    nuvem.pegarPosse = async (id, ...resto) => (banco.contas.has(id) ? pegarPosse.call(nuvem, id, ...resto) : Promise.reject(new Error("foreign key")));
    await entrar(login("N1", NOVA), { contaId, antes: () => calar(ativo(), 1) });
    nuvem.contasRemovidas = async () => Promise.reject(new Error("sem internet"));
    banco.contas.delete(contaId);
    banco.removidas.push({ conta_id: contaId, email: NOVA });
    await m.agente.loginsAgy.conferirDeNovo();
    assert.equal(naConta(NOVA), "N1");
    assert.equal(banco.chamadas.filter((c) => c.fn === "registrarConta" && c.args[0] === NOVA).length, 0);
    nuvem.contasRemovidas = contasRemovidas;
    await m.agente.esquecerRemovidas(true);
    assert.equal(contaDe(NOVA), undefined);
  });

  for (const como of ["cancelado", "a conta foi removida no painel"])
    test(`${como} enquanto o cadastro esperava a vez: ele não entra`, async () => {
      await preparar();
      const contaId = banco.conta(NOVA, null, "agy").id;
      const l = await entrar(login("N1", NOVA), { contaId, antes: () => calar(ativo(), 1) });
      let soltar!: () => void;
      const ciclo = m.agente.trocadorAgy.geral.com(() => new Promise<void>((r) => (soltar = r))); // o ciclo do agy, lendo o uso
      const conferencia = m.agente.loginsAgy.conferirDeNovo();
      await new Promise((r) => setTimeout(r, 20));
      if (como === "cancelado") {
        assert.equal(m.agente.loginsAgy.cancelar(l.id).ok, true);
        assert.equal((JSON.parse(String(lerCru(path.join(base(), l.id, "pedido.json"), "utf8"))) as { encerrado: boolean }).encerrado, true, "vale mesmo que o agente pare antes da vez");
      }
      else {
        banco.contas.delete(contaId);
        banco.removidas.push({ conta_id: contaId, email: NOVA });
        await m.agente.esquecerRemovidas(true);
      }
      soltar();
      await Promise.all([ciclo, conferencia]);
      await m.agente.esperar();
      assert.equal(contaDe(NOVA), undefined);
      assert.equal(l.mensagem, "Cancelado.");
      assert.deepEqual(esperam(), []);
      assert.equal(banco.chamadas.filter((c) => c.fn === "registrarConta" && c.args[0] === NOVA).length, 0);
    });

  test("o agy não diz até quando o login vale: o recém-feito entra, e não o de antes", async () => {
    await preparar();
    const semValidade = (tok: string) => {
      const b = login(tok, NOVA) as { token: Record<string, unknown> };
      delete b.token.expiry;
      return b as Blob;
    };
    const id = await conta(NOVA, "V1");
    await cred.gravar(e().contas[id]!.pasta, semValidade("V1"));
    await entrar(semValidade("N1"), { antes: () => calar(ativo(), 1) });
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
  });

  test("a conta que saiu no painel, e a pessoa a conectou de novo: esse login entra", async () => {
    await preparar();
    const contaId = banco.conta(NOVA, null, "agy").id;
    e().contas[await conta(NOVA, "V1", -5)]!.contaId = contaId;
    banco.contas.delete(contaId);
    banco.removidas.push({ conta_id: contaId, email: NOVA });
    const r = await m.agente.executar({ id: 1, acao: "conectar_agy", corpo: { email: NOVA } });
    await m.agente.esperar();
    const l = m.agente.loginsAgy.mapa.get((r.corpo as { login_id: string }).login_id)!;
    gravou(login("N1", NOVA));
    calar(ativo(), 1);
    proc.fim(0);
    await l.concluido;
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
    assert.equal(l.estado, "ok");
  });

  test("a pessoa entrou à mão em outra conta: o que espera pela conta em uso não se compara com o login dela", async () => {
    await preparar();
    // o agy não diz de quem é o login, e a renovação da sessão vence depois do que espera
    gravou(login("Z1", null, 1));
    await minutos(1);
    const l = await entrar(login("A2", "a@exemplo.com", 2), { email: "a@exemplo.com", antes: () => calar(ativo(), 1) });
    const renovado = login("Z1", null, 5) as { token: Record<string, unknown> };
    renovado.token["access" + "_token"] = "Z2";
    gravou(renovado as Blob);
    await minutos(1);
    assert.equal(naConta("a@exemplo.com"), "A2");
    assert.doesNotMatch(l.mensagem, /já entrou de novo/);
    assert.equal(tokenEm(ativo()), "Z2", "e quem está usando a outra segue nela");
  });

  test("a pessoa entrou à mão em outra conta: vale o que está na pasta da conta em uso, se for mais novo", async () => {
    await preparar();
    gravou(login("Z1", null, 1));
    await minutos(1);
    await entrar(login("A2", "a@exemplo.com", 2), { email: "a@exemplo.com", antes: () => calar(ativo(), 1) });
    await cred.gravar(contaDe("a@exemplo.com")!.pasta, login("A3", "a@exemplo.com", 4));
    await minutos(1);
    assert.equal(naConta("a@exemplo.com"), "A3");
    assert.deepEqual(esperam(), []);
  });

  test("com outro login no meio, o que espera não se compara com ele", async () => {
    await preparar();
    const l = await entrar(login("A2", "a@exemplo.com"), { email: "a@exemplo.com", antes: () => calar(ativo(), 1) });
    const outro = await m.agente.loginsAgy.iniciar(NOVA);
    gravou(login("N1", NOVA, 9));
    await m.agente.loginsAgy.conferirDeNovo();
    assert.equal(tokenEm(path.join(base(), l.id, ARQUIVO_TOKEN_AGY)), "A2", "espera o outro acabar");
    proc.fim(0);
    await outro.concluido;
    await minutos(1);
    assert.equal(naConta("a@exemplo.com"), "A2");
    assert.equal(naConta(NOVA), "N1");
    assert.equal(tokenEm(ativo()), "A2", "o da conta em uso passa a valer (0.33.6)");
  });

  test("o painel diz qual é a conta, e o pedido guarda", async () => {
    await preparar();
    const contaId = banco.conta(NOVA, null, "agy").id;
    const r = await m.agente.executar({ id: 1, acao: "entrar_de_novo_agy", corpo: { email: NOVA, conta_id: contaId } });
    assert.equal(r.status, 200);
    assert.equal(m.agente.loginsAgy.mapa.get((r.corpo as { login_id: string }).login_id)!.contaId, contaId);
  });
});

describe("o arquivo novo do agy não sai do lugar (no Windows, outro programa com ele aberto)", () => {
  for (const [como, naoMuda] of [
    ["não sai nem se troca", (de: string, para: string) => de === ativo() || para === ativo()],
    ["só não sai", (de: string) => de === ativo()],
  ] as const)
    test(`nada é gravado por cima dele (${como}); o ciclo do agy e outro login esperam, e tudo se acerta quando ele solta`, async () => {
      await preparar();
      let preso!: ReturnType<typeof falhar>;
      let mudo!: ReturnType<typeof calar>;
      const l = await entrar(login("N1", NOVA), {
        antes: () => {
          mudo = calar(ativo());
          preso = falhar("renameSync", naoMuda, "EBUSY");
        },
      });
      await minutos(3);
      assert.equal(tokenEm(ativo()), "N1", "o novo segue onde está");
      assert.equal(m.agente.loginsAgy.emAndamento(), true, "o arquivo ativo não é da conta A: ninguém o trata como dela");
      assert.match((await m.agente.loginsAgy.obstaculo()) ?? "", /login do agy/);
      assert.equal(eventos(/Não consegui restaurar/).length, 1);
      preso.soltar();
      await minutos(1);
      assert.equal(tokenEm(ativo()), "A1");
      assert.equal(m.agente.loginsAgy.emAndamento(), false);
      mudo.soltar();
      await minutos(1);
      assert.equal(naConta(NOVA), "N1");
      assert.equal(l.estado, "ok");
    });

  test("entrou, e só o de antes não volta: ele não se perde, e volta depois", async () => {
    await preparar();
    let preso!: ReturnType<typeof falhar>;
    const l = await entrar(login("N1", NOVA), { antes: () => (preso = falhar("renameSync", (_de, para) => para === ativo(), "EPERM")) });
    assert.equal(l.estado, "ok");
    assert.equal(naConta(NOVA), "N1");
    await minutos(2);
    religar();
    preso.soltar();
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A1");
    assert.deepEqual(esperam(), []);
    assert.equal(eventos(/nova@exemplo\.com.*conectada/).length, 1);
  });

  test("o novo já está guardado, o de antes não volta, e a pessoa entra à mão em outra conta: o guardado é que vale", async () => {
    await preparar();
    let preso!: ReturnType<typeof falhar>;
    await entrar(login("N1", NOVA), {
      antes: () => {
        calar(ativo(), 1);
        preso = falhar("renameSync", (_de, para) => para === ativo(), "EPERM");
      },
    });
    assert.equal(fs.existsSync(ativo()), false);
    gravou(login("X1", "outra@exemplo.com"));
    preso.soltar();
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
    assert.equal(contaDe("outra@exemplo.com"), undefined);
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("o recusado que não sai do disco não entra depois, nem com o agente religando", async () => {
    await preparar();
    let preso!: ReturnType<typeof falhar>;
    let mudo!: ReturnType<typeof calar>;
    const l = await entrar(login("N1", NOVA), { antes: () => (mudo = calar(ativo())) });
    preso = falhar("rmSync", (p) => p.startsWith(base()), "EBUSY");
    m.agente.loginsAgy.cancelar(l.id);
    await m.agente.esperar();
    mudo.soltar();
    await minutos(1);
    religar();
    await minutos(1);
    assert.ok(preso.vezes() >= 3, "tenta a cada minuto");
    assert.equal(contaDe(NOVA), undefined);
    preso.soltar();
    await minutos(1);
    assert.deepEqual(esperam(), []);
    assert.equal(contaDe(NOVA), undefined);
  });
});

describe("o agente para no meio de um login do agy", () => {
  /** O login aberto, e o agente que morre antes de ver o fim dele. */
  async function morrer(b: Blob | null, semAtiva = false, email = NOVA) {
    await preparar({ semAtiva });
    await m.agente.loginsAgy.iniciar(email);
    if (b) gravou(b);
    religar();
  }

  test("depois de o login acabar: a conta nova entra, e a de antes volta", async () => {
    for (const semAtiva of [false, true]) {
      await morrer(login("N1", NOVA), semAtiva);
      assert.equal(m.agente.loginsAgy.emAndamento(), true, "antes de se acertar, ninguém trata o arquivo como o da conta A");
      await minutos(1);
      assert.equal(naConta(NOVA), "N1");
      assert.equal(tokenEm(ativo()), semAtiva ? null : "A1");
      assert.deepEqual(esperam(), []);
      assert.equal(m.agente.loginsAgy.emAndamento(), false);
      m.limpar();
    }
  });

  test("antes de o login acabar: a de antes volta, e quem pediu fica sabendo", async () => {
    await morrer(null);
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A1");
    assert.equal(eventos(/nova@exemplo\.com não terminou: entre de novo/).length, 1);
    assert.deepEqual(esperam(), []);
  });

  test("no Entrar de novo da conta em uso: o novo passa a valer, e não se compara com ele mesmo", async () => {
    await morrer(login("A2", "a@exemplo.com"), false, "a@exemplo.com");
    await minutos(1);
    assert.equal(naConta("a@exemplo.com"), "A2");
    assert.equal(tokenEm(ativo()), "A2"); // até a 0.33.5, o de antes voltava e ficava
    assert.equal(eventos(/não faz falta/).length, 0);
    assert.deepEqual(esperam(), []);
  });

  test("e a pessoa entrou à mão enquanto ele estava parado: uma cópia desse login fica guardada", async () => {
    await morrer(login("M1", "mao@exemplo.com"));
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A1");
    const copias = path.join(m.c.base, "copias");
    assert.ok(fs.readdirSync(copias).some((x) => fs.readFileSync(path.join(copias, x), "utf8").includes("M1")));
  });

  test("depois de entrar na conta errada: ela não entra, e a de antes volta", async () => {
    await morrer(login("X1", "outra@exemplo.com"));
    await minutos(1);
    assert.equal(contaDe("outra@exemplo.com"), undefined);
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("e a pasta de uma conta do Claude removida no painel não sai do disco: a de antes volta do mesmo jeito", async () => {
    await morrer(login("N1", NOVA));
    const tr = m.agente.trocador;
    const pasta = tr.novaPasta();
    const presa = tr.registrar({ accountUuid: null, email: "velha@exemplo.com", orgUuid: null, org: null, orgTipo: null, tier: null }, pasta, null);
    fs.mkdirSync(pasta, { recursive: true });
    const contaId = banco.conta("velha@exemplo.com", null).id;
    e().contas[presa]!.contaId = contaId;
    banco.contas.delete(contaId);
    banco.removidas.push({ conta_id: contaId, email: "velha@exemplo.com" });
    const presaNoDisco = falhar("rmSync", (p) => p === pasta, "EBUSY");
    await minutos(2);
    assert.ok(presaNoDisco.vezes() >= 1);
    assert.equal(tokenEm(ativo()), "A1");
    assert.equal(m.agente.loginsAgy.emAndamento(), false);
    assert.equal(naConta(NOVA), "N1");
    presaNoDisco.soltar();
    await m.agente.esquecerRemovidas(true);
    assert.equal(e().contas[presa], undefined, "e a removida sai quando a pasta solta");
  });

  test("com o novo já guardado: ele entra", async () => {
    await preparar();
    let mudo!: ReturnType<typeof calar>;
    await entrar(login("N1", NOVA), { antes: () => (mudo = calar(ativo())) });
    religar();
    await minutos(1);
    assert.equal(esperam().length, 1);
    mudo.soltar();
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
  });

  for (const [como, pedido] of [
    ["não é um JSON", "{"],
    ["o e-mail pela metade", JSON.stringify({ email: "nova@", contaId: null, iniciadaEm: T0, encerrado: false })],
  ] as const)
    test(`com o pedido estragado (${como}): a de antes volta, e o novo fica guardado, com um aviso, sem entrar`, async () => {
      await morrer(login("N1", NOVA));
      const [pasta] = esperam();
      fs.writeFileSync(path.join(pasta!, "pedido.json"), pedido);
      await minutos(1);
      assert.equal(tokenEm(ativo()), "A1", "a de antes não espera");
      assert.equal(eventos(/o pedido dele não abre/).length, 0);
      await minutos(8);
      assert.equal(tokenEm(ativo()), "A1");
      assert.equal(tokenEm(path.join(pasta!, ARQUIVO_TOKEN_AGY)), "N1");
      assert.equal(Object.values(e().contas).length, 1);
      assert.equal(eventos(/o pedido dele não abre/).length, 1);
      assert.equal(m.agente.loginsAgy.emAndamento(), false);
      assert.equal(m.agente.loginsAgy.esperando(), false, "não há o que perguntar à nuvem a cada minuto por ele");
    });

  test("o pedido não abre só naquela hora: a de antes volta já, e o login entra no minuto seguinte, sem aviso", async () => {
    await morrer(login("N1", NOVA));
    const [pasta] = esperam();
    const preso = calar(path.join(pasta!, "pedido.json"));
    await minutos(2);
    assert.equal(tokenEm(ativo()), "A1");
    preso.soltar();
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
    assert.equal(eventos(/o pedido dele não abre/).length, 0);
    assert.deepEqual(esperam(), []);
  });

  test("a lista dos que esperam não abre naquela hora: o agy espera, e tudo se acerta quando ela abre", async () => {
    await morrer(login("N1", NOVA));
    const presa = falhar("readdirSync", (p) => p === base(), "EBUSY");
    await minutos(2);
    assert.equal(m.agente.loginsAgy.emAndamento(), true);
    assert.equal(e().ativaAgy, contaDe("a@exemplo.com")!.id, "o login que está no lugar do dela não vira a conta em uso");
    presa.soltar();
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("antes de anotar o pedido: a pasta vazia sai, sem aviso", async () => {
    await preparar();
    fs.mkdirSync(path.join(base(), "0".repeat(32)), { recursive: true });
    await minutos(9);
    assert.deepEqual(esperam(), []);
    assert.equal(eventos(/pedido dele não abre|não terminou/).length, 0);
    assert.equal(tokenEm(ativo()), "A1");
  });
});

describe("o começo do login do agy", () => {
  test("sem conseguir anotar o pedido, ele nem começa, e o arquivo ativo não é tocado", async () => {
    await preparar();
    const disco = falhar("openSync", (p) => p.startsWith(base()), "ENOSPC");
    await assert.rejects(m.agente.loginsAgy.iniciar(NOVA), /ENOSPC/);
    assert.equal(tokenEm(ativo()), "A1");
    assert.equal(m.agente.loginsAgy.emAndamento(), false);
    disco.soltar();
    await minutos(1);
    assert.deepEqual(esperam(), []);
    assert.equal(eventos(/não terminou/).length, 0);
  });

  test("a pasta do agy em outro disco: copia inteiro e tira, na ida e na volta", async () => {
    await preparar();
    // a cópia vai ao disco antes de a origem sair: sem isto, uma queda de energia deixaria a conta em uso sem login
    let gravadas = 0;
    const outroDisco = falhar("renameSync", (de, para) => de.startsWith(m.c.base) !== para.startsWith(m.c.base) && ((gravadas = 0), true), "EXDEV");
    const rm = falhar("rmSync", (p) => p.endsWith(ARQUIVO_TOKEN_AGY) && gravadas === 0, "EIO");
    const fsync = fsMutavel.fsyncSync;
    fsMutavel.fsyncSync = (fd) => (gravadas++, fsync(fd));
    syncBuiltinESMExports();
    desfazer.push(() => {
      fsMutavel.fsyncSync = fsync;
      syncBuiltinESMExports();
    });
    const l = await m.agente.loginsAgy.iniciar(NOVA);
    assert.equal(fs.existsSync(ativo()), false);
    gravou(login("N1", NOVA));
    calar(ativo(), 1);
    proc.fim(0);
    await l.concluido;
    assert.equal(tokenEm(ativo()), "A1");
    await minutos(1);
    assert.equal(naConta(NOVA), "N1");
    assert.ok(outroDisco.vezes() >= 3);
    assert.equal(rm.vezes(), 0);
    assert.deepEqual(fs.readdirSync(m.c.principalAgyDir), [ARQUIVO_TOKEN_AGY], "nenhum pedaço fica para trás");
  });

  test("o arquivo ativo é um atalho para outra pasta: o atalho volta inteiro", { skip: process.platform === "win32" && "o Windows só cria atalho com permissão de administrador" }, async () => {
    await preparar();
    const fora = path.join(path.dirname(m.c.principalAgyDir), "guardado-da-pessoa.json");
    fs.renameSync(ativo(), fora);
    fs.symlinkSync(path.relative(m.c.principalAgyDir, fora), ativo());
    await entrar(null);
    assert.equal(fs.lstatSync(ativo()).isSymbolicLink(), true);
    assert.equal(tokenEm(ativo()), "A1");
    await entrar(login("N1", NOVA));
    assert.equal(tokenEm(ativo()), "A1");
    assert.equal(naConta(NOVA), "N1");
    assert.deepEqual(esperam(), []);
  });

  for (const fim of ["cancelado", "o programa acabou"])
    test(`a pasta do agy some no meio (${fim}): ela volta, com o login de antes`, async () => {
      await preparar();
      const l = await m.agente.loginsAgy.iniciar(NOVA);
      fs.rmSync(m.c.principalAgyDir, { recursive: true, force: true });
      if (fim === "cancelado") m.agente.loginsAgy.cancelar(l.id);
      else proc.fim(0);
      await l.concluido;
      await minutos(1);
      assert.equal(tokenEm(ativo()), "A1");
      if (process.platform !== "win32") assert.equal(fs.statSync(m.c.principalAgyDir).mode & 0o777, 0o700, "e só abre para o dono");
      assert.equal(m.agente.loginsAgy.emAndamento(), false);
    });
});
