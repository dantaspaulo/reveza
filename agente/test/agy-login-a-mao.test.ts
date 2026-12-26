// De quem é o login que está no arquivo ativo do agy (0.33.6). O agy tem um arquivo de login só e, nas versões 1.5, não diz de que
// conta ele é. Quem entrava à mão numa conta que o Reveza não conhecia deixava ali um login que ele seguia contando como o da conta
// de antes, e a troca seguinte o gravava na pasta dela, por cima do login certo, e de lá para o cofre.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import fsMutavel, * as fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import { aadConta, cifrarLoginDe } from "../src/cofre/cifra.js";
import { ARQUIVO_TOKEN_AGY, CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { oauthDe, type Blob } from "../src/credenciais/blob.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { REMOVIDAS_S } from "../src/agente.js";
import { provedorDe } from "../src/estado.js";
import { importarContasAgy } from "../src/importar-agy.js";
import { lerChave } from "../src/ligar.js";
import { LoginRecusado, type LoginAgy } from "../src/logins-agy.js";
import { abrirCofre } from "../src/posse.js";
import type { Executor, Resultado } from "../src/util/executor.js";
import { novoTrocadorAgy } from "../src/montagem-agy.js";
import { BancoFalso, contaEstacionada, montar, NuvemFalsa, ProcessoFalso, T0, type Montado } from "./falsos.js";

// sem esperar o disco a cada gravação: os testes são muitos, e o arquivo inteiro tem um minuto para acabar
fsMutavel.fsyncSync = () => undefined;
syncBuiltinESMExports();

const H = 3600;
const [A, B, Z] = ["a@conta.exemplo", "b@conta.exemplo", "z@conta.exemplo"];
let m: Montado;
let banco: BancoFalso;
let cred: CredenciaisAgyArquivo;
let chave: Buffer;
let proc: ProcessoFalso;
/** O que o `/usage` faz antes de responder, e o que ele diz da conta (as versões 1.5 não dizem). */
let noUso: (() => unknown) | null = null;
/** Há uma sessão do agy aberta neste computador. */
let sessaoAberta = false;
const desfazer: (() => void)[] = [];
afterEach(() => {
  noUso = null;
  sessaoAberta = false;
  while (desfazer.length) desfazer.pop()!();
  m?.limpar();
});

/** O arquivo de login do agy como ele é, com o e-mail que ele declara. */
function login(tok: string, email: string | null, horas = 1, renovacao = `r${tok}`): Blob {
  const token: Record<string, unknown> = { ["access" + "_token"]: tok, ["refresh" + "_token"]: renovacao, expiry: new Date((T0 + horas * H) * 1000).toISOString() };
  return { auth_method: "oauth", token, ...(email ? { id_token_email: email } : {}) } as Blob;
}

const e = () => m.agente.estado;
const tr = () => m.agente.trocadorAgy;
const ativo = () => path.join(m.c.principalAgyDir, ARQUIVO_TOKEN_AGY);
const contasDe = (email: string) => Object.values(e().contas).filter((c) => c.email === email && provedorDe(c) === "agy");
const contaDe = (email: string) => contasDe(email)[0];
const tokenEm = (arquivo: string) => (fs.existsSync(arquivo) ? (oauthDe(JSON.parse(fs.readFileSync(arquivo, "utf8")) as Blob, "agy").accessToken ?? null) : null);
const naConta = (email: string) => tokenEm(path.join(contaDe(email)?.pasta ?? "nenhuma", ARQUIVO_TOKEN_AGY));
const emUso = () => e().contas[e().ativaAgy ?? ""]?.email ?? null;
const copias = () => {
  const dir = path.join(m.c.base, "copias");
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((x) => tokenEm(path.join(dir, x))) : [];
};
const eventos = (r: RegExp) => e().eventos.filter((x) => r.test(x.texto));
/** O login que o cofre da nuvem guarda no nome da conta. */
const noCofre = (email: string) => {
  const c = [...banco.contas.values()].find((x) => x.email === email && x.provedor === "agy");
  return c?.cofre ? (oauthDe(abrirCofre(chave, c.id, email, c.cofre), "agy").accessToken ?? "não abriu") : null;
};
/** Quantas vezes o login desta conta subiu ao cofre. */
const subidas = (email: string) => banco.chamadas.filter((c) => c.fn === "devolverCofre" && c.args[0] === naNuvem(email)).length;
/** O e-mail que o arquivo ativo declara. */
const declarado = () => (JSON.parse(fs.readFileSync(ativo(), "utf8")) as Record<string, unknown>).id_token_email;
const naNuvem = (email: string) => banco.conta(email, null, "agy").id;
const letra = (email: string) => email[0]!.toUpperCase();

/** Uma chamada do sistema que falha quando o teste manda. */
function falhar(fn: "readFileSync" | "readdirSync" | "writeFileSync" | "openSync" | "rmSync", quando: (...a: string[]) => boolean, code = "EACCES") {
  const alvo = fsMutavel as unknown as Record<string, (...a: unknown[]) => unknown>;
  const original = alvo[fn]!;
  let ligada = true;
  alvo[fn] = (...a) => {
    if (ligada && quando(...a.map(String))) throw Object.assign(new Error(`${code}: ${fn}`), { code });
    return original(...a);
  };
  syncBuiltinESMExports();
  desfazer.push(() => {
    alvo[fn] = original;
    syncBuiltinESMExports();
  });
  return { soltar: () => void (ligada = false) };
}

/** As contas `quais` neste computador e na nuvem, a primeira em uso, e o Reveza já tendo passado por ali. */
async function preparar({ quais = [A, B], uso = 20 }: { quais?: string[]; uso?: number } = {}) {
  banco = new BancoFalso();
  banco.config = { ...banco.config, auto: true };
  const exec: Executor = {
    rodar: async (argv): Promise<Resultado> => {
      if (argv[0] === "pgrep") return sessaoAberta ? { codigo: 0, saida: "4242\n", erro: "" } : { codigo: 1, saida: "", erro: "" };
      if (argv[0] === "tasklist") return { codigo: 0, saida: sessaoAberta ? `"${argv[2]!.split(" ").pop()}","4242","Console","1","9 K"\r\n` : "INFO: No tasks are running which match the specified criteria.\r\n", erro: "" };
      const extra = (await noUso?.()) ?? {};
      const buckets = [{ id: "gemini-5h", remaining_fraction: 1 - uso / 100 }, { id: "gemini-weekly", remaining_fraction: 0.9 }];
      return { codigo: 0, saida: JSON.stringify({ groups: [{ name: "gemini", buckets }], ...(extra as object) }), erro: "" };
    },
    iniciar: () => (proc = new ProcessoFalso()),
  };
  m = await montar({ nuvem: new NuvemFalsa(banco, "pc-1"), exec });
  banco.agora = () => m.relogio.agora();
  cred = new CredenciaisAgyArquivo(m.c.principalAgyDir);
  chave = (await lerChave(m.guarda))!;
  for (const email of quais) await conta(email);
  if (quais.length) {
    e().ativaAgy = contaDe(quais[0]!)!.id;
    await cred.gravar(PRINCIPAL, login(`${letra(quais[0]!)}1`, quais[0]!));
    banco.atribuirAgy("pc-1", naNuvem(quais[0]!), "preparo");
  }
  await minutos(1);
}

/** Uma conta do agy parada neste computador, com leitura e com o mesmo login no cofre. */
async function conta(email: string, tok = `${letra(email)}1`): Promise<string> {
  const pasta = tr().novaPasta();
  await cred.gravar(pasta, login(tok, email));
  const id = tr().registrar({ accountUuid: null, email, orgUuid: null, org: null, orgTipo: null, tier: null }, pasta, login(tok, email));
  const janelas = [{ tipo: "five_hour" as const, pct: 5, resetEm: T0 + 5 * H }, { tipo: "seven_day" as const, pct: 5, resetEm: T0 + 90 * H }];
  noCofreFica(email, tok);
  Object.assign(e().contas[id]!, { janelas, lidoEm: m.relogio.agora(), fonte: "api", contaId: naNuvem(email), versaoCofre: 2 });
  return id;
}

function noCofreFica(email: string, tok: string, horas = 1, versao = 2) {
  const id = naNuvem(email);
  const { cifrado, nonce } = cifrarLoginDe(chave, aadConta(id, versao), login(tok, null, horas), "agy");
  banco.contas.get(id)!.cofre = { cifrado, nonce, versao, expira_em: new Date((T0 + horas * H) * 1000).toISOString() };
}

/** O programa do agy grava um login no arquivo ativo: a pessoa entrou à mão, ou a sessão dela o renovou. */
function gravou(b: Blob) {
  fs.mkdirSync(m.c.principalAgyDir, { recursive: true });
  fs.writeFileSync(ativo(), JSON.stringify(b));
}

/** A cada minuto, a busca e o ciclo, com o que eles deixam rodando. */
async function minutos(n: number) {
  for (let i = 0; i < n; i++) {
    await m.relogio.avancar(61_000);
    await m.agente.busca();
    await m.agente.ciclo();
    await m.agente.esperar();
  }
}

/** O agente parou e religou: some o que ele sabia de memória, e fica o que está no estado. */
function religar() {
  const novo = novoTrocadorAgy({ estado: e(), c: m.c, exec: m.agente["d"].exec!, relogio: m.relogio, log: m.log, salvar: () => undefined, ganchos: tr()["ganchos"] }) as unknown as Record<string, unknown>;
  const velho = tr() as unknown as Record<string, unknown>;
  // `geral`, o que o agente já segura, e as peças ficam: só a memória do que foi visto é de um agente novo
  for (const k of ["ultimaPrincipal", "naoValeu", "pastaMuda", "principalMorta", "repostoVencido"]) {
    assert.ok(k in velho, `o Trocador ainda tem ${k}`);
    velho[k] = novo[k];
  }
}

/** Entra numa conta do agy pelo painel, do começo ao fim. `antes`: o que acontece com o login novo já no lugar. */
async function entrar(b: Blob, email: string, antes?: () => void): Promise<LoginAgy> {
  const l = await m.agente.loginsAgy.iniciar(email, contaDe(email)?.contaId ?? null);
  gravou(b);
  antes?.();
  proc.fim(0);
  await l.concluido;
  await m.agente.esperar();
  return l;
}

/** A nuvem manda o computador para a B, e ele obedece. */
async function trocarPara(email: string, min = 4) {
  banco.atribuirAgy("pc-1", naNuvem(email), "chegou a 99%");
  await minutos(min);
}

/** O dono remove a conta no painel. */
function remover(email: string) {
  const conta_id = naNuvem(email);
  banco.contas.delete(conta_id);
  banco.removidas.push({ conta_id, email });
}

describe("a pessoa entrou à mão no agy", () => {
  test("numa conta que o Reveza não conhece: a troca não põe o login dela na conta de antes, nem no cofre dela", async () => {
    await preparar();
    gravou(login("Z1", Z));
    await minutos(1);
    await trocarPara(B);
    assert.deepEqual(
      { emUso: emUso(), ativo: tokenEm(ativo()), pastaA: naConta(A), cofreA: noCofre(A), pastaZ: naConta(Z), cofreZ: noCofre(Z) },
      { emUso: B, ativo: "B1", pastaA: "A1", cofreA: "A1", pastaZ: "Z1", cofreZ: "Z1" },
    );
    assert.equal(eventos(/z@conta\.exemplo.*entrou no rodízio/).length, 1);
    assert.deepEqual(copias(), []);
  });

  test("sem a nuvem mandar nada, ela segue em uso, e a conta de antes volta ao cofre", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    gravou(login("Z1", Z));
    await minutos(3);
    assert.equal(emUso(), Z);
    assert.equal(tokenEm(ativo()), "Z1");
    assert.equal(naConta(Z), "Z1", "guardado já, e não só na troca");
    assert.equal(noCofre(A), "A1");
    assert.equal(m.agente.posseAgy!.ocupada(contaDe(A)!.id), false);
  });

  test("numa conta que já está aqui, com um login novo: é ela que passa a valer, e o novo fica com ela", async () => {
    await preparar({ quais: [A, B, "c@conta.exemplo"] });
    banco.atribuirAgy("pc-1", null);
    gravou(login("B9", B, 2));
    await minutos(1);
    assert.equal(emUso(), B);
    await trocarPara("c@conta.exemplo");
    assert.deepEqual({ a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B) }, { a: "A1", b: "B9", cofreA: "A1", cofreB: "B9" });
  });

  test("na própria conta em uso: o login novo é dela, e sobe ao cofre", async () => {
    await preparar();
    gravou(login("A9", A, 3));
    await minutos(2);
    assert.equal(emUso(), A);
    assert.equal(tokenEm(ativo()), "A9", "o da pasta, que é o de antes, não volta por cima");
    assert.equal(noCofre(A), "A9");
    await trocarPara(B);
    assert.equal(naConta(A), "A9");
  });

  for (const [como, email] of [["o arquivo não diz o e-mail", null], ["o e-mail pode ter ficado de uma troca da 0.33.5", A]] as const)
    test(`${como}: ninguém é gravado por cima, uma cópia fica guardada, e o aviso é um só`, async () => {
      await preparar({ quais: [B, A] });
      // a troca de antes mudava o login e deixava o resto do arquivo: o e-mail da conta que saiu ficava nele
      gravou(login("B1", A));
      await minutos(1);
      gravou(login("X1", email));
      await minutos(3);
      assert.equal(emUso(), B);
      assert.equal(tokenEm(ativo()), "X1", "a pessoa segue no login dela");
      religar();
      await minutos(2);
      await trocarPara(A);
      assert.deepEqual(
        { ativo: tokenEm(ativo()), a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B), copias: copias() },
        { ativo: "A1", a: "A1", b: "B1", cofreA: "A1", cofreB: "B1", copias: ["X1"] },
      );
      assert.equal(eventos(/não sabe de que conta/).length, 1);
      assert.equal(Object.keys(e().contas).length, 2, "nenhuma conta nova");
    });

  test("a sessão da conta de antes tinha renovado o login: o renovado fica com ela", async () => {
    await preparar();
    gravou(login("A2", A, 2, "rA1"));
    await minutos(1);
    gravou(login("X1", null, 3));
    await minutos(1);
    await trocarPara(B);
    assert.equal(naConta(A), "A2");
    assert.equal(noCofre(A), "A2");
  });

  test("sem conseguir guardar a cópia, não troca: o login dela não some", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    const cheio = falhar("writeFileSync", (p) => p.includes(`${path.sep}copias${path.sep}`), "ENOSPC");
    await trocarPara(B, 2);
    assert.equal(tokenEm(ativo()), "X1");
    assert.equal(naConta(A), "A1");
    assert.equal(emUso(), A);
    cheio.soltar();
    await minutos(3);
    assert.equal(tokenEm(ativo()), "B1");
    assert.deepEqual(copias(), ["X1"]);
  });

  test("sem se saber de quem é, ele segue no arquivo até a troca, mesmo que o da conta em uso vença depois", async () => {
    await preparar();
    await entrar(login("A5", A, 5), A);
    gravou(login("X1", null, 2));
    await minutos(3);
    assert.deepEqual({ ativo: tokenEm(ativo()), a: naConta(A) }, { ativo: "X1", a: "A5" });
  });

  test("a cópia ficou guardada e a troca falhou: a próxima tentativa não faz outra", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    const preso = falhar("openSync", (p) => p.startsWith(ativo()), "ENOSPC");
    await trocarPara(B, 6);
    assert.equal(tokenEm(ativo()), "X1");
    preso.soltar();
    await minutos(3);
    assert.equal(tokenEm(ativo()), "B1");
    assert.deepEqual(copias(), ["X1"]);
  });

  test("a pasta da conta de antes não se lê: a mudança espera, e segue depois sem recomeçar", async () => {
    await preparar();
    gravou(login("A2", A, 2, "rA1"));
    await minutos(1);
    const muda = falhar("readFileSync", (p) => p === path.join(contaDe(A)!.pasta, ARQUIVO_TOKEN_AGY));
    gravou(login("X1", null, 3));
    await minutos(8);
    assert.equal(m.log.linhas.filter((x) => /espero ele responder/.test(x)).length, 1);
    assert.deepEqual(copias(), ["A2"], "o último login visto fica à parte");
    assert.equal(eventos(/não sabe de que conta/).length, 1);
    muda.soltar();
    await trocarPara(B);
    assert.equal(tokenEm(ativo()), "B1");
    assert.deepEqual(copias().sort(), ["A2", "X1"]);
  });

  test("a pasta da conta em uso não se lê na hora da troca: o login dela fica numa cópia, e a troca sai", async () => {
    await preparar();
    falhar("readFileSync", (p) => p === path.join(contaDe(A)!.pasta, ARQUIVO_TOKEN_AGY));
    await trocarPara(B);
    assert.equal(tokenEm(ativo()), "B1");
    assert.deepEqual(copias(), ["A1"]);
  });

  for (const email of [Z, null])
    test(`bem no meio da troca (${email ? "conta nova" : "sem e-mail"}): ela recomeça, e nenhum dos dois logins vai para a conta errada`, async () => {
      await preparar();
      let vezes = 0;
      noUso = () => void (vezes++ === 0 && gravou(login("Z1", email)));
      await m.relogio.avancar(400_000); // a leitura da em uso venceu: a troca faz uma antes de sair
      vezes = 0;
      await trocarPara(B, 6);
      assert.equal(tokenEm(ativo()), "B1");
      assert.equal(naConta(A), "A1");
      assert.equal(noCofre(A), "A1");
      if (email) assert.equal(naConta(Z), "Z1");
      else assert.deepEqual(copias(), ["Z1"]);
    });

  for (const [email, manda] of [[Z, B], [null, B], [B, B], [B, A]] as const)
    test(`sem conta em uso no estado (o arquivo ${email ? `diz ${email}` : "não diz o e-mail"}, a nuvem manda ${manda}): o que estava lá vai para uma cópia`, async () => {
      await preparar({ quais: [] });
      await conta(A);
      await conta(B);
      gravou(login("X1", email, 9)); // de outra vida do computador: o e-mail pode ser o de uma troca antiga
      await trocarPara(manda, 3);
      assert.equal(tokenEm(ativo()), `${letra(manda)}1`);
      assert.deepEqual({ copias: copias(), a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B) }, { copias: ["X1"], a: "A1", b: "B1", cofreA: "A1", cofreB: "B1" });
      assert.equal(contaDe(Z), undefined);
    });

  test("o arquivo estava vazio, e a pessoa entrou enquanto a troca renovava a outra: o login dela não some", async () => {
    await preparar();
    fs.rmSync(ativo());
    await cred.gravar(contaDe(B)!.pasta, login("B1", B, 0.1));
    let vezes = 0;
    noUso = () => void (vezes++ === 0 && gravou(login("Z1", Z)));
    await trocarPara(B, 6);
    assert.equal(vezes > 0, true, "preparo");
    assert.equal(naConta(Z), "Z1");
    assert.equal(tokenEm(ativo()), "B1");
  });

  for (const [como, email] of [["fora da lista deste computador", Z], ["com um e-mail que não é um", "z <z@conta.exemplo>"]] as const)
    test(`numa conta ${como}: ela não entra no rodízio nem na nuvem, e o login fica guardado`, async () => {
      await preparar();
      fs.writeFileSync(m.c.permitidas, `${A}\n${B}\nz <z@conta.exemplo>\n`);
      gravou(login("Z1", email));
      await minutos(2);
      await trocarPara(B);
      assert.equal(contaDe(email), undefined);
      assert.equal(banco.chamadas.filter((c) => c.fn === "registrarConta" && c.args[0] === email).length, 0);
      assert.deepEqual({ a: naConta(A), copias: copias() }, { a: "A1", copias: ["Z1"] });
      const dir = path.join(m.c.base, "copias");
      assert.match(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]!), "utf8"), /"id_token_email":"[^"]*z@conta\.exemplo/, "a cópia diz de quem é");
      assert.equal(eventos(/lista de contas deste computador/).length, 1);
    });

  test("com a nuvem fora do ar: nada se mistura, e a conta nova sobe quando ela volta", async () => {
    await preparar();
    banco.foraDoAr = true;
    gravou(login("Z1", Z));
    await minutos(2);
    assert.equal(naConta(Z), "Z1");
    assert.equal(naConta(A), "A1");
    banco.foraDoAr = false;
    await minutos(7);
    assert.equal(noCofre(Z), "Z1");
    assert.equal(noCofre(A), "A1");
  });

  test("e voltou à conta de antes: cada uma segue com o seu login", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    gravou(login("Z1", Z));
    await minutos(1);
    religar();
    gravou(login("A9", A, 2));
    await minutos(1);
    assert.equal(emUso(), A);
    assert.equal(naConta(Z), "Z1");
    assert.equal(noCofre(Z), "Z1");
    await trocarPara(B);
    assert.equal(naConta(A), "A9");
  });

  test("o login novo de uma conta daqui vai já para a pasta dela, e sobe, mesmo com o agente religado no meio", async () => {
    await preparar();
    religar();
    gravou(login("A9", A, 3));
    await minutos(2);
    assert.equal(naConta(A), "A9");
    assert.equal(noCofre(A), "A9");
    religar();
    gravou(login("Z1", Z, 4));
    await minutos(1);
    assert.equal(naConta(A), "A9");
  });

  test("a troca de sempre não manda o mesmo login ao cofre outra vez", async () => {
    await preparar();
    const antes = subidas(B);
    await trocarPara(B, 4);
    assert.equal(emUso(), B);
    assert.equal(subidas(B), antes);
  });

  test("um computador que vem da 0.33.5 com outra conta no arquivo: na dúvida, ninguém é gravado por cima", async () => {
    await preparar();
    gravou(login("Z1", Z));
    e().principalAgy = e().loginsAgy = undefined;
    religar();
    await minutos(1);
    await trocarPara(B);
    assert.deepEqual({ a: naConta(A), copias: copias() }, { a: "A1", copias: ["Z1"] });
    gravou(login("Z2", B, 9, "rZ1")); // a sessão da Z, ainda aberta, renova o login dela
    await minutos(2);
    assert.deepEqual({ ativo: tokenEm(ativo()), b: naConta(B), cofreB: noCofre(B) }, { ativo: "B1", b: "B1", cofreB: "B1" });
    assert.equal(eventos(/não sabe de que conta/).length, 1, "o aviso é o da primeira vez");
  });

  test("um computador que vem da 0.33.5 com o arquivo vazio: os logins guardados contam como vistos desde a primeira troca", async () => {
    await preparar();
    fs.rmSync(ativo());
    e().principalAgy = e().loginsAgy = undefined;
    religar();
    await trocarPara(B);
    await entrar(login("A5", A, 2), A);
    gravou(login("A2", B, 9, "rA1")); // uma sessão antiga da A
    await minutos(5);
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B) }, { emUso: B, a: "A5", b: "B1", cofreA: "A5", cofreB: "B1" });
  });

  test("o disco encheu bem na hora de guardar a conta nova: nada pela metade, e ela entra depois", async () => {
    await preparar();
    const cheio = falhar("openSync", (p) => p.startsWith(m.c.contasAgy), "ENOSPC");
    gravou(login("Z1", Z));
    const pastas = fs.readdirSync(m.c.contasAgy).length;
    await minutos(2);
    assert.equal(contaDe(Z), undefined);
    assert.equal(fs.readdirSync(m.c.contasAgy).length, pastas);
    assert.equal(tokenEm(ativo()), "Z1");
    cheio.soltar();
    await minutos(1);
    assert.equal(naConta(Z), "Z1");
  });

  test("a conta que chegou do cofre tem nome: o login à mão nela é dela, e não de outra igual", async () => {
    await preparar();
    noCofreFica(B, "B1");
    delete e().contas[contaDe(B)!.id];
    await trocarPara(B, 2);
    assert.equal(emUso(), B, "a nuvem disse o e-mail, e é o nome dela");
    gravou(login("B9", B, 3));
    await minutos(2);
    assert.equal(contasDe(B).length, 1);
    assert.equal(noCofre(B), "B9");
  });

  test("um agy que diz o e-mail no /usage: a conta que chega do cofre não é a que está em uso", async () => {
    await preparar();
    noUso = () => ({ email: A });
    noCofreFica(B, "B1", 5);
    delete e().contas[contaDe(B)!.id];
    await trocarPara(B, 1);
    assert.equal(naConta(A), "A1", "o login da que chegou não vai para a pasta da que estava em uso");
    assert.equal(tokenEm(ativo()), "B1");
  });

  test("e voltou à conta de onde a troca saiu: o arquivo diz de quem é, e o login novo é dela", async () => {
    await preparar();
    await trocarPara(B);
    assert.equal(declarado(), B, "o e-mail do arquivo acompanha o login");
    gravou(login("A9", A, 3));
    await minutos(1);
    assert.equal(emUso(), A);
    await trocarPara(B);
    assert.deepEqual({ ativo: tokenEm(ativo()), a: naConta(A), b: naConta(B), cofreA: noCofre(A), copias: copias() }, { ativo: "B1", a: "A9", b: "B1", cofreA: "A9", copias: [] });
  });

  test("duas vezes na mesma conta, com uma troca do Reveza no meio: a segunda também é dela", async () => {
    await preparar();
    gravou(login("Z1", Z));
    await minutos(1);
    await trocarPara(A);
    gravou(login("Z5", Z, 3));
    await minutos(1);
    assert.equal(emUso(), Z);
    assert.equal(naConta(Z), "Z5");
    assert.deepEqual(copias(), []);
  });

  test("a conta de destino sem nome: o arquivo não fica com o e-mail da de antes", async () => {
    await preparar();
    contaDe(B)!.email = "";
    await tr().trocar(contaDe("")!.id, "teste");
    assert.equal(tokenEm(ativo()), "B1");
    assert.equal(declarado(), undefined);
  });

  test("a conta que chegou do cofre sem nome (0.33.5) ganha o que a nuvem diz", async () => {
    await preparar();
    contaDe(A)!.email = contaDe(B)!.email = "";
    await minutos(1);
    assert.equal(emUso(), A, "a em uso, sem esperar uma troca");
    await trocarPara(B);
    gravou(login("B9", B, 3));
    await minutos(2);
    assert.equal(contasDe(B).length, 1);
    assert.equal(noCofre(B), "B9");
  });

  test("numa conta parada que chegou do cofre sem nome (0.33.5): ela não entra duas vezes, e o login é dela quando a nuvem a manda", async () => {
    await preparar();
    contaDe(B)!.email = "";
    gravou(login("B9", B, 3));
    await minutos(3);
    assert.deepEqual({ contas: Object.keys(e().contas).length, a: naConta(A), avisos: eventos(/não sabe de que conta/).length }, { contas: 2, a: "A1", avisos: 1 });
    await trocarPara(B);
    assert.deepEqual({ emUso: emUso(), ativo: tokenEm(ativo()), pasta: naConta(B), cofre: noCofre(B) }, { emUso: B, ativo: "B9", pasta: "B9", cofre: "B9" });
    gravou(login("Z1", Z));
    await minutos(1);
    assert.equal(emUso(), Z, "com todas de nome sabido, a nova entra");
  });
});

describe("uma sessão do agy que ficou aberta regravou o login dela no arquivo ativo", () => {
  /** A sessão da B renova o login antigo. `email`: ela regrava o arquivo inteiro, ou só o login, e fica o e-mail que estava lá. */
  const regravou = (email: string | null) => gravou(login("B2", email, 9, "rB1"));

  for (const email of [A, B, null])
    test(`de uma conta já removida (o arquivo ${email ? `diz ${email}` : "não diz o e-mail"}): ela não volta, e ninguém recebe o login`, async () => {
      await preparar();
      await trocarPara(B);
      remover(B);
      await trocarPara(A);
      m.relogio.t += REMOVIDAS_S;
      await minutos(1);
      assert.equal(contaDe(B), undefined, "preparo");
      regravou(email);
      await minutos(3);
      assert.deepEqual(
        { ativo: tokenEm(ativo()), a: naConta(A), cofreA: noCofre(A), contas: Object.keys(e().contas).length, copias: copias() },
        { ativo: "A1", a: "A1", cofreA: "A1", contas: 1, copias: ["B2"] },
      );
      regravou(email);
      await minutos(1);
      assert.deepEqual({ ativo: tokenEm(ativo()), copias: copias(), avisos: eventos(/entrou à mão|já vale/).length }, { ativo: "A1", copias: ["B2"], avisos: 0 });
      regravou(email);
      await entrar(login("A5", A, 1), A);
      assert.equal(tokenEm(ativo()), "A5");
    });

  test("de uma conta removida que voltou à lista com o mesmo login: é dela", async () => {
    await preparar();
    await trocarPara(B);
    remover(B);
    await trocarPara(A);
    m.relogio.t += REMOVIDAS_S;
    await minutos(1);
    assert.equal(contaDe(B), undefined, "preparo");
    await conta(B);
    regravou(A);
    await minutos(5);
    assert.deepEqual({ a: naConta(A), cofreA: noCofre(A), b: naConta(B), emUso: emUso() }, { a: "A1", cofreA: "A1", b: "B2", emUso: A });
    assert.equal(eventos(/não sabe de que conta/).length, 0);
  });

  test("um login anotado enquanto a lista dos vistos se monta não some dela", async () => {
    await preparar();
    e().loginsAgy = undefined;
    const lendo = tr()["loginsVistos"]();
    e().loginsAgy = { outro: contaDe(B)!.id };
    assert.equal(await lendo, e().loginsAgy);
    assert.deepEqual(Object.values(e().loginsAgy!), [contaDe(B)!.id, contaDe(A)!.id, contaDe(B)!.id]);
  });

  for (const email of [A, B])
    test(`de uma conta parada que ganhou outro login (o arquivo diz ${email}): o novo dela fica, e a conta que a nuvem manda volta`, async () => {
      await preparar();
      await trocarPara(B);
      await trocarPara(A);
      await entrar(login("B5", B, 2), B);
      regravou(email);
      await minutos(5);
      assert.deepEqual(
        { emUso: emUso(), ativo: tokenEm(ativo()), a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B) },
        { emUso: A, ativo: "A1", a: "A1", b: "B5", cofreA: "A1", cofreB: "B5" },
      );
    });

  test("de uma conta parada cuja pasta não se lê agora: a em uso não recebe o login", async () => {
    await preparar();
    await trocarPara(B);
    await trocarPara(A);
    const muda = falhar("readFileSync", (p) => p === path.join(contaDe(B)!.pasta, ARQUIVO_TOKEN_AGY));
    regravou(A);
    await minutos(1);
    muda.soltar();
    await minutos(4);
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B), cofreA: noCofre(A) }, { emUso: A, a: "A1", b: "B2", cofreA: "A1" });
  });

  test("de uma conta parada que ganhou outro login, com a pasta que não se lê agora: o novo não se perde", async () => {
    await preparar();
    await trocarPara(B);
    await trocarPara(A);
    await entrar(login("B5", B, 2), B);
    const muda = falhar("readFileSync", (p) => p === path.join(contaDe(B)!.pasta, ARQUIVO_TOKEN_AGY));
    regravou(A);
    await minutos(1);
    muda.soltar();
    await minutos(4);
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B), cofreB: noCofre(B) }, { emUso: A, a: "A1", b: "B5", cofreB: "B5" });
  });

  test("da própria conta em uso, com a pasta que não se lê agora: quando ela abre, ele volta a valer", async () => {
    await preparar({ quais: [A] });
    const muda = falhar("readFileSync", (p) => p === path.join(contaDe(A)!.pasta, ARQUIVO_TOKEN_AGY));
    e().principalAgy = undefined;
    gravou(login("A2", A, 9, "rA1"));
    await minutos(1);
    const ehDela = async () => tr().principalEhDe(contaDe(A)!.id, await cred.ler(PRINCIPAL));
    assert.equal(await ehDela(), false, "sem a pasta, não se sabe se há outro mais novo");
    muda.soltar();
    await minutos(1);
    assert.equal(await ehDela(), true);
  });

  test("de uma conta parada com a pasta vazia: o login volta para ela", async () => {
    await preparar();
    await trocarPara(B);
    await trocarPara(A);
    fs.rmSync(path.join(contaDe(B)!.pasta, ARQUIVO_TOKEN_AGY));
    regravou(A);
    await minutos(5);
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B) }, { emUso: A, a: "A1", b: "B2" });
  });

  test("da própria conta em uso, refeita há pouco: o novo volta ao arquivo, e segue no cofre", async () => {
    await preparar({ quais: [A] });
    await entrar(login("A2", A, 2), A);
    gravou(login("A1b", A, 9, "rA1"));
    await minutos(3);
    assert.deepEqual({ ativo: tokenEm(ativo()), pasta: naConta(A), cofre: noCofre(A) }, { ativo: "A2", pasta: "A2", cofre: "A2" });
    assert.equal(eventos(/já vale no agy/).length, 1, "um evento, o do login");
    gravou(login("A1c", A, 9, "rA1"));
    assert.equal(await tr().principalEhDe(contaDe(A)!.id, await cred.ler(PRINCIPAL)), false, "o velho não sobe ao cofre");
  });

  test("os logins vistos não crescem para sempre", async () => {
    await preparar();
    e().loginsAgy = { ...Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`m${i}`, "x"])), ...e().loginsAgy };
    await trocarPara(B);
    const vistos = Object.entries(e().loginsAgy!);
    assert.equal(vistos.length, 200);
    assert.deepEqual(vistos.at(-1)![1], contaDe(B)!.id);
  });
});

describe("um agy que diz o e-mail no /usage", () => {
  test("a conta à mão entra por ele, mesmo que o arquivo não diga nada", async () => {
    await preparar();
    noUso = () => ({ email: Z });
    gravou(login("Z1", null));
    await minutos(1);
    assert.equal(naConta(Z), "Z1");
    assert.equal(naConta(A), "A1");
  });

  test("a pessoa entrou em outra no meio da resposta: ela não vale para o login de antes", async () => {
    await preparar();
    let vezes = 0;
    noUso = () => {
      if (vezes++ === 0) gravou(login("Z1", Z));
      return { email: Z };
    };
    gravou(login("X1", null));
    await minutos(3);
    assert.equal(naConta(Z), "Z1");
    assert.equal(contasDe(Z).length, 1);
  });

  test("a pessoa entrou numa conta daqui no meio da resposta: o login de antes não vai para a pasta dela", async () => {
    await preparar();
    let vezes = 0;
    noUso = () => {
      if (vezes++ === 0) gravou(login("B9", B, 2));
      return { email: B };
    };
    gravou(login("X1", null, 9));
    await minutos(8); // a nuvem manda a A de volta, e a B volta ao cofre
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B), cofreB: noCofre(B) }, { emUso: A, a: "A1", b: "B9", cofreB: "B9" });
  });
});

describe("entrar de novo na conta em uso do agy", () => {
  for (const quais of [[A, B], [A]])
    test(`o login novo passa a valer na hora, e é ele que vai ao cofre (${quais.length === 1 ? "conta única" : "com outra conta"})`, async () => {
      await preparar({ quais });
      const l = await entrar(login("A2", A, 2), A);
      assert.equal(l.estado, "ok");
      assert.deepEqual({ ativo: tokenEm(ativo()), pasta: naConta(A), cofre: noCofre(A) }, { ativo: "A2", pasta: "A2", cofre: "A2" });
      await minutos(3);
      assert.deepEqual({ ativo: tokenEm(ativo()), pasta: naConta(A), cofre: noCofre(A) }, { ativo: "A2", pasta: "A2", cofre: "A2" });
      if (quais.length > 1) {
        await trocarPara(B);
        assert.equal(naConta(A), "A2", "a troca não grava o velho por cima");
        assert.equal(noCofre(A), "A2");
      }
    });

  test("o assistente tinha saído da conta: o arquivo ativo volta a ter login", async () => {
    await preparar({ quais: [A] });
    fs.rmSync(ativo());
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "A2");
  });

  test("o assistente tinha saído da conta, e o login esperou: vale quando entra", async () => {
    await preparar({ quais: [A] });
    fs.rmSync(ativo());
    let vezes = 0;
    await entrar(login("A2", A, 2), A, () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    assert.equal(tokenEm(ativo()), null, "preparo");
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A2");
  });

  test("a pessoa estava à mão numa conta fora da lista deste computador: o login feito agora vale, e o de lá fica numa cópia", async () => {
    await preparar();
    fs.writeFileSync(m.c.permitidas, `${A}\n${B}\n`);
    gravou(login("Z1", Z));
    await minutos(1);
    await entrar(login("A2", A, 2), A);
    assert.deepEqual({ ativo: tokenEm(ativo()), cofre: noCofre(A), copias: copias() }, { ativo: "A2", cofre: "A2", copias: ["Z1"] });
  });

  test("a conta pedia login: deixa de pedir", async () => {
    await preparar({ quais: [A] });
    contaDe(A)!.precisaLogin = true;
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "A2");
    assert.equal(contaDe(A)!.precisaLogin, false);
  });

  test("o login esperou o arquivo abrir: vale quando entra", async () => {
    await preparar();
    let vezes = 0;
    await entrar(login("A2", A, 2), A, () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    assert.equal(tokenEm(ativo()), "A1", "preparo: o de antes voltou");
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A2");
    assert.equal(noCofre(A), "A2");
  });

  test("a pessoa estava à mão em outra conta, e o login esperou: ela segue nessa, e o novo fica na pasta e no cofre", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    let vezes = 0;
    await entrar(login("A2", A, 2), A, () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    await minutos(2);
    assert.deepEqual({ ativo: tokenEm(ativo()), a: naConta(A), copias: copias() }, { ativo: "X1", a: "A2", copias: [] });
    await trocarPara(B, 6);
    assert.deepEqual({ a: naConta(A), cofreA: noCofre(A), copias: copias() }, { a: "A2", cofreA: "A2", copias: ["X1"] });
  });

  test("a pessoa estava à mão em outra conta: o login feito agora vale, e o que estava lá fica numa cópia", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "A2");
    assert.deepEqual(copias(), ["X1"]);
  });

  test("a pessoa estava à mão numa conta conhecida, e o ciclo ainda não viu: ela segue nessa, e o novo fica na pasta e no cofre", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    gravou(login("B9", B, 3));
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "B9");
    await minutos(5); // a conta que saiu por fora espera antes de voltar ao cofre
    assert.equal(emUso(), B);
    assert.equal(naConta(A), "A2");
    assert.equal(noCofre(A), "A2");
  });

  test("sem conseguir guardar a cópia do que estava lá, o novo não toma o lugar", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    falhar("writeFileSync", (p) => p.includes(`${path.sep}copias${path.sep}`), "ENOSPC");
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "X1");
    assert.equal(naConta(A), "A2");
  });

  test("o login do arquivo não diz o e-mail, e o novo ainda não vale: a troca sabe de quem é cada um", async () => {
    await preparar({ quais: [B, A] });
    await trocarPara(A);
    const preso = falhar("openSync", (p) => p.startsWith(ativo()), "ENOSPC");
    await entrar(login("A2", A, 2), A);
    await minutos(1);
    assert.equal(eventos(/não sabe de que conta/).length, 0);
    preso.soltar();
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A2");
  });

  test("não deu para gravar na hora: o ciclo põe para valer depois, sem reclamar todo minuto", async () => {
    await preparar();
    const preso = { agora: false };
    falhar("openSync", (p) => preso.agora && p.startsWith(ativo()), "ENOSPC");
    await entrar(login("A2", A, 2), A, () => void (preso.agora = true));
    await minutos(3);
    assert.equal(tokenEm(ativo()), "A1");
    assert.ok(m.log.linhas.filter((x) => /login novo.*não entrou em uso/.test(x)).length === 1);
    preso.agora = false;
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A2");
  });

  test("o que ficou só na pasta (uma importação, a 0.33.5) passa a valer sozinho, e a troca não o apaga", async () => {
    await preparar();
    e().principalAgy = e().loginsAgy = undefined;
    religar();
    await cred.gravar(contaDe(A)!.pasta, login("A2", A, 2));
    await minutos(2);
    assert.equal(tokenEm(ativo()), "A2");
    assert.equal(noCofre(A), "A2");
    await cred.gravar(contaDe(A)!.pasta, login("A3", A, 3));
    banco.atribuirAgy("pc-1", naNuvem(B), "chegou a 99%");
    await m.agente.busca(); // a troca vem antes do ciclo
    assert.equal(naConta(A), "A3");
  });

  test("um login mais velho na pasta não toma o lugar do que está em uso", async () => {
    await preparar();
    gravou(login("A2", A, 5, "rA1"));
    await minutos(1);
    await cred.gravar(contaDe(A)!.pasta, login("A0", A, 1));
    await minutos(2);
    assert.equal(tokenEm(ativo()), "A2");
    await trocarPara(B);
    assert.equal(naConta(A), "A2");
    assert.deepEqual(copias(), []);
  });
});

describe("a troca do agy com um login aberto pelo painel", () => {
  const abrir = () => m.agente.loginsAgy.iniciar(Z);
  /** Tempo de sobra para o login pedido tirar o arquivo do lugar, se ninguém o segurar. */
  const folga = () => new Promise((r) => setTimeout(r, 50));

  test("o ciclo espera a leitura de uso, e o login pedido no meio só mexe no arquivo depois dela", async () => {
    await preparar({ uso: 99 });
    let pedido: Promise<LoginAgy> | null = null;
    let arquivo: string | null = "não olhou";
    noUso = async () => {
      pedido ??= abrir();
      await folga();
      arquivo = tokenEm(ativo());
      return {};
    };
    await m.relogio.avancar(400_000);
    await m.agente.cicloAgy();
    const l = await pedido!;
    assert.notEqual(arquivo, null, "a leitura vê o arquivo da conta em uso, e não o vazio do login");
    // e a decisão, que vem depois, não troca de conta por baixo do login aberto
    const emUsoAntes = emUso();
    e().nuvem.atribuicaoContaAgy = null;
    await m.agente.agirAgy();
    assert.equal(emUso(), emUsoAntes);
    assert.equal(tokenEm(ativo()), null, "o arquivo segue vazio, à espera do login");
    m.agente.loginsAgy.cancelar(l.id);
    await l.concluido;
    await m.agente.agirAgy();
    assert.notEqual(emUso(), emUsoAntes, "com o login encerrado, a troca sai");
  });

  test("a leitura pedida pelo painel também tem a vez dela", async () => {
    await preparar();
    let pedido: Promise<LoginAgy> | null = null;
    let arquivo: string | null = null;
    noUso = async () => {
      pedido ??= abrir();
      await folga();
      arquivo = tokenEm(ativo());
    };
    await m.agente.lerUsoConta(contaDe(A)!.id, true);
    await pedido!;
    assert.equal(arquivo, "A1");
    assert.equal(tokenEm(ativo()), null);
  });

  test("uma sessão do agy aberta enquanto o pedido esperava a vez: ele não tira o arquivo dela", async () => {
    await preparar();
    let pedido: Promise<unknown> | null = null;
    noUso = () => {
      pedido ??= abrir().catch((x: unknown) => x);
      sessaoAberta = true;
    };
    await m.agente.lerUsoConta(contaDe(A)!.id, true);
    const r = (await pedido) as unknown;
    assert.ok(r instanceof LoginRecusado);
    assert.match(r.message, /sessão do agy aberta/);
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("dois cliques em Conectar no painel: o segundo diz que já há um login, e não uma falha interna", async () => {
    await preparar();
    const rs = await Promise.all([1, 2].map((id) => m.agente.executar({ id, acao: "conectar_agy", corpo: { email: Z } })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
    assert.match(JSON.stringify(rs), /já há um login do agy em andamento/);
  });

  test("dois pedidos ao mesmo tempo: só um abre, e o arquivo de antes não se perde", async () => {
    await preparar();
    const r = await Promise.allSettled([abrir(), abrir()]);
    assert.deepEqual(r.map((x) => x.status), ["fulfilled", "rejected"]);
    assert.match(String((r[1] as PromiseRejectedResult).reason), /já há um login do agy em andamento/);
    proc.fim(0);
    await (r[0] as PromiseFulfilledResult<LoginAgy>).value.concluido;
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("o rodízio que venceu nesse meio não perde a vez: sai quando o login termina", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    e().nuvem.atribuicaoContaAgy = null;
    e().config.modo = "rodizio";
    const venceu = (e().proximoRodizioAgyEm = m.relogio.agora() - 1);
    const l = await abrir();
    await m.agente.agirAgy();
    assert.equal(e().proximoRodizioAgyEm, venceu);
    m.agente.loginsAgy.cancelar(l.id);
    await l.concluido;
    await m.agente.agirAgy();
    assert.equal(emUso(), B);
  });

  test("com ele aberto, o login guardado não entra no arquivo; e o ciclo não o põe onde a pessoa saiu da conta", async () => {
    await preparar();
    const valer = (quando: "agora" | "ciclo") => tr().geral.com(() => tr().valerDaPasta(contaDe(A)!.id, quando));
    const l = await abrir();
    await valer("agora");
    assert.equal(tokenEm(ativo()), null);
    m.agente.loginsAgy.cancelar(l.id);
    await l.concluido;
    assert.equal(tokenEm(ativo()), "A1");
    fs.rmSync(ativo());
    await valer("ciclo");
    assert.equal(tokenEm(ativo()), null);
    await valer("agora");
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("a conferência de logo depois da troca não mexe no login que nasce", async () => {
    await preparar();
    await trocarPara(B);
    const l = await abrir();
    noUso = () => ({ email: A });
    gravou(login("A7", A, 7));
    await tr().conferirTroca(contaDe(B)!.id, contaDe(A)!.id, 1);
    assert.equal(tokenEm(ativo()), "A7");
    assert.equal(naConta(A), "A1");
    m.agente.loginsAgy.cancelar(l.id);
    await l.concluido;
  });

  test("a nuvem mandou outra conta, e o login abriu enquanto a posse vinha: a troca espera", async () => {
    await preparar();
    const nuvem = m.agente["d"].nuvem as NuvemFalsa;
    const pegar = nuvem.pegarPosse.bind(nuvem);
    let l: LoginAgy | null = null;
    nuvem.pegarPosse = async (...a: Parameters<typeof pegar>) => {
      if (a[0] === naNuvem(B)) l ??= await abrir();
      return pegar(...a);
    };
    banco.atribuirAgy("pc-1", naNuvem(B), "chegou a 99%");
    await m.agente.busca();
    assert.ok(l, "preparo: o login abriu no meio");
    assert.equal(emUso(), A);
    assert.equal(m.log.linhas.filter((x) => /^\[erro\].*login do agy aberto/.test(x)).length, 0, "esperar não é erro");
    assert.equal(tokenEm(ativo()), null);
    m.agente.loginsAgy.cancelar((l as LoginAgy).id);
    await (l as LoginAgy).concluido;
    assert.equal(tokenEm(ativo()), "A1", "o de antes volta inteiro");
    await minutos(3);
    assert.equal(emUso(), B);
    assert.equal(naConta(A), "A1");
  });

  test("a leitura de uso e a conferência pedidas nesse meio não tocam no login que nasce", async () => {
    await preparar();
    const l = await abrir();
    gravou(login("Z1", Z));
    const antes = JSON.stringify(contaDe(A)!.janelas);
    let rodou = 0;
    noUso = () => void rodou++;
    await m.agente.lerUsoConta(contaDe(A)!.id, true);
    await tr().conferirPrincipal();
    assert.equal(rodou, 0);
    assert.equal(JSON.stringify(contaDe(A)!.janelas), antes);
    assert.equal(emUso(), A);
    proc.fim(0);
    await l.concluido;
    assert.equal(naConta(Z), "Z1");
    assert.equal(tokenEm(ativo()), "A1");
  });
});

describe("conta do agy removida no painel", () => {
  test("o login dela sai do disco com a pasta, e a posse também; as outras ficam", async () => {
    await preparar();
    const { id, pasta } = contaDe(B)!;
    const solta = path.join(m.c.contasAgy, "pasta-antiga");
    await cred.gravar(solta, login("V1", "velha@conta.exemplo"));
    m.agente.posseAgy!.naMao(id, "leitura", m.relogio.agora());
    remover(B);
    await m.agente.esquecerRemovidas(true);
    assert.equal(e().contas[id], undefined);
    assert.equal(fs.existsSync(pasta), false);
    assert.equal(m.agente.posseAgy!.ocupada(id), false);
    assert.equal(naConta(A), "A1");
    assert.equal(tokenEm(path.join(solta, ARQUIVO_TOKEN_AGY)), "V1", "pasta que já não está na lista não se apaga");
    assert.equal(eventos(/b@conta\.exemplo saiu do Reveza pelo painel/).length, 1);
  });

  test("a que está em uso no agy espera a troca, como a do Claude", async () => {
    await preparar();
    const { id, pasta } = contaDe(A)!;
    remover(A);
    await m.agente.esquecerRemovidas(true);
    assert.ok(e().contas[id], "ainda em uso");
    assert.equal(emUso(), A);
    await trocarPara(B);
    m.relogio.t += REMOVIDAS_S;
    await minutos(1);
    assert.equal(e().contas[id], undefined);
    assert.equal(fs.existsSync(pasta), false);
    assert.equal(tokenEm(ativo()), "B1");
  });

  test("a mesma pessoa nos dois assistentes: só sai a que foi removida", async () => {
    await preparar();
    const doClaude = contaEstacionada(m, "B", 10, { contaId: "conta-b-claude" });
    remover(B);
    await m.agente.esquecerRemovidas(true);
    assert.ok(e().contas[doClaude]);
    assert.equal(contaDe(B), undefined);
  });

  for (const de of ["agy", "claude"] as const)
    test(`a pasta presa por outro programa (${de}): uma linha no registro, e não uma por volta, e ela sai quando dá`, async () => {
      await preparar();
      const id = de === "agy" ? contaDe(B)!.id : contaEstacionada(m, "B", 10, { contaId: "conta-b-claude" });
      const { pasta, contaId } = e().contas[id]!;
      fs.mkdirSync(pasta, { recursive: true });
      banco.contas.delete(contaId!);
      banco.removidas.push({ conta_id: contaId!, email: B });
      const presa = falhar("rmSync", (p) => p === pasta, "EBUSY");
      const linhas = () => m.log.linhas.filter((x) => /ainda não saiu daqui/.test(x)).length;
      for (let i = 0; i < 4; i++) await m.agente.esquecerRemovidas(true);
      assert.equal(linhas(), 1);
      presa.soltar();
      await m.agente.esquecerRemovidas(true);
      assert.equal(e().contas[id], undefined);
      assert.equal(fs.existsSync(pasta), false);
    });
});

describe("os avisos do agy", () => {
  for (const tok of ["B2", "B1"])
    test(`entrar de novo numa conta parada que nunca teve leitura (${tok === "B1" ? "com o mesmo login" : "com um login novo"}): ela deixa de pedir login`, async () => {
      await preparar();
      Object.assign(contaDe(B)!, { precisaLogin: true, erro: "sem login guardado", janelas: [], lidoEm: null });
      await entrar(login(tok, B, 2), B);
      await minutos(1);
      assert.equal(contaDe(B)!.precisaLogin, false);
      assert.equal(contaDe(B)!.erro, null);
      assert.equal(tokenEm(ativo()), "A1", "e a em uso é a mesma");
    });

  test("importar de novo o login de uma conta que pedia login: ela deixa de pedir", async () => {
    await preparar();
    Object.assign(contaDe(B)!, { precisaLogin: true, erro: "sem login guardado" });
    const de = path.join(m.c.base, "tokens");
    fs.mkdirSync(de);
    fs.writeFileSync(path.join(de, "b"), JSON.stringify(login("B2", B, 2)));
    await importarContasAgy({ de, estado: e(), trocador: tr(), cred, salvar: () => undefined });
    assert.equal(naConta(B), "B2");
    assert.equal(contaDe(B)!.precisaLogin, false);
    assert.equal(contaDe(B)!.erro, null);
  });

  test("sem conta livre e sem a posse da em uso ao mesmo tempo: um aviso de cada", async () => {
    await preparar({ quais: [A], uso: 100 });
    banco.atribuirAgy("pc-1", null);
    await new NuvemFalsa(banco, "pc-2").pegarPosse(naNuvem(A), "leitura", 60_000);
    m.agente.posseAgy!.posses.clear();
    await new NuvemFalsa(banco, "pc-2").pegarPosse(naNuvem(A), "leitura", 60_000);
    e().eventos.length = 0;
    await minutos(6);
    assert.equal(eventos(/não deu a posse/).length, 1);
    assert.equal(eventos(/Nenhuma conta do agy livre/).length, 1);
  });

  test("a posse da conta em uso voltou e faltou de novo: outro aviso", async () => {
    await preparar({ quais: [A] });
    const outro = new NuvemFalsa(banco, "pc-2");
    const faltou = async () => {
      banco.posse.delete(naNuvem(A));
      m.agente.posseAgy!.posses.clear();
      await outro.pegarPosse(naNuvem(A), "leitura", 60_000);
      await minutos(3);
      return eventos(/não deu a posse/).length;
    };
    e().eventos.length = 0;
    assert.equal(await faltou(), 1);
    await outro.soltarPosse(naNuvem(A));
    await minutos(2);
    assert.equal(m.agente.posseAgy!.temPosseDeUso(contaDe(A)!.id), true, "preparo: a posse voltou");
    assert.equal(await faltou(), 2);
  });

  test("a em uso sem a posse, a nuvem mandou outra, e a pessoa voltou à mão: outro aviso", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    banco.posse.delete(naNuvem(A));
    m.agente.posseAgy!.posses.clear();
    await minutos(2);
    assert.equal(eventos(/não deu a posse/).length, 1, "preparo");
    await trocarPara(B);
    banco.atribuirAgy("pc-1", null);
    gravou(login("A1", A));
    await minutos(3);
    assert.equal(emUso(), A);
    assert.equal(eventos(/não deu a posse/).length, 2);
  });
});

describe("Entrar de novo numa conta que está aqui sem nome (chegou do cofre até a 0.33.5)", () => {
  /** A B fica sem nome aqui; a nuvem sabe qual é. */
  async function semNome(quais = [A, B]) {
    await preparar({ quais });
    const c = contaDe(B)!;
    Object.assign(c, { email: "", precisaLogin: true, erro: "sem login guardado" });
    return c;
  }
  /** O clique no painel, que manda a conta e o e-mail dela. */
  const pedir = (corpo: Record<string, unknown>, acao = "entrar_de_novo_agy") => m.agente.executar({ id: 1, acao, corpo });
  const abertos = () => [...m.agente.loginsAgy.mapa.values()].filter((l) => l.estado === "aguardando").length;
  /** O login que o painel pediu chega ao arquivo. */
  async function chegou(b: Blob, antes?: () => void) {
    const l = [...m.agente.loginsAgy.mapa.values()].at(-1)!;
    gravou(b);
    antes?.();
    proc.fim(0);
    await l.concluido;
    await m.agente.esperar();
    return l;
  }

  for (const pedeLogin of [true, false])
    for (const diz of [B, null])
      test(`${pedeLogin ? "pedindo login" : "sem pedir login"}, e ${diz ? "o arquivo" : "só o /usage"} diz o e-mail: o login entra nela, com o nome`, async () => {
        const c = await semNome();
        if (!pedeLogin) Object.assign(c, { precisaLogin: false, erro: null });
        const r = await pedir({ email: B, conta_id: naNuvem(B) });
        assert.equal(r.status, 200, JSON.stringify(r.corpo));
        if (!diz) noUso = () => ({ email: tokenEm(ativo()) === "B5" ? B : null });
        await chegou(login("B5", diz, 2));
        noUso = null;
        assert.deepEqual(
          { nome: c.email, contas: Object.keys(e().contas).length, pedeLogin: c.precisaLogin, pasta: naConta(B), cofre: noCofre(B), emUso: emUso(), ativo: tokenEm(ativo()) },
          { nome: B, contas: 2, pedeLogin: false, pasta: "B5", cofre: "B5", emUso: A, ativo: "A1" },
        );
        gravou(login("Z1", Z));
        await minutos(1);
        assert.equal(emUso(), Z, "e quem entra à mão numa conta desconhecida volta a ter dono");
      });

  test("ninguém diz de quem é o login que chegou: a palavra do pedido não basta, e ela segue sem nome, com o que tinha", async () => {
    const c = await semNome();
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    await chegou(login("Z1", null, 2));
    assert.deepEqual({ nome: c.email, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), cofre: noCofre(B), ativo: tokenEm(ativo()) }, { nome: "", pasta: "B1", cofre: "B1", ativo: "A1" });
    assert.equal(tokenEm(path.join(contasDe("").find((x) => x !== c)!.pasta, ARQUIVO_TOKEN_AGY)), "Z1", "ele entra como uma conta à parte");
  });

  test("só o /usage diz que o login é de outra conta: ela entra como nova, e a sem nome segue como estava", async () => {
    const c = await semNome();
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    noUso = () => ({ email: tokenEm(ativo()) === "Z1" ? Z : null });
    await chegou(login("Z1", null, 2));
    noUso = null;
    assert.deepEqual({ nome: c.email, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), z: naConta(Z), cofreB: noCofre(B), cofreZ: noCofre(Z) }, { nome: "", pasta: "B1", z: "Z1", cofreB: "B1", cofreZ: "Z1" });
  });

  for (const naNuvemTambem of [true, false])
    test(`a pessoa já a conectou de novo, e há duas daqui para a mesma conta${naNuvemTambem ? "" : " (a nova ainda fora da nuvem)"}: o login entra na que tem nome`, async () => {
      const c = await semNome();
      const nova = tr().registrar({ accountUuid: null, email: B, orgUuid: null, org: null, orgTipo: null, tier: null }, tr().novaPasta(), null);
      if (naNuvemTambem) e().contas[nova]!.contaId = naNuvem(B);
      const r = await pedir({ email: B, conta_id: naNuvem(B) });
      assert.equal(r.status, 200, JSON.stringify(r.corpo));
      await chegou(login("B5", B, 2));
      assert.deepEqual({ nome: c.email, pasta: naConta(B), contas: Object.keys(e().contas).length }, { nome: "", pasta: "B5", contas: 3 });
    });

  test("com o e-mail de outra conta do agy daqui: recusa, e nada muda", async () => {
    const c = await semNome();
    const r = await pedir({ email: A.toUpperCase(), conta_id: naNuvem(B) });
    assert.equal(r.status, 409);
    assert.match(String((r.corpo as { erro?: string }).erro), /a@conta\.exemplo já é o e-mail de outra conta do agy/);
    assert.deepEqual({ nome: c.email, abertos: abertos(), ativo: tokenEm(ativo()), pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)) }, { nome: "", abertos: 0, ativo: "A1", pasta: "B1" });
  });

  test("o mesmo e-mail numa conta do Claude daqui não atrapalha", async () => {
    const c = await semNome();
    const id = m.agente.trocador.registrar({ accountUuid: "u-b", email: B, orgUuid: "o-b", org: null, orgTipo: null, tier: null }, m.agente.trocador.novaPasta(), null);
    e().contas[id]!.contaId = "22222222-2222-4222-8222-222222222222";
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    await chegou(login("B5", B, 2));
    assert.deepEqual({ nome: c.email, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), doClaude: e().contas[id]!.pasta !== c.pasta }, { nome: B, pasta: "B5", doClaude: true });
  });

  for (const [como, acaba] of [
    ["a pessoa cancelou", async (l: LoginAgy) => void (m.agente.loginsAgy.cancelar(l.id), await l.concluido)],
    ["a pessoa entrou em outra conta", async () => void (await chegou(login("Z1", Z)))],
    ["o login não terminou", async (l: LoginAgy) => void (proc.fim(1), await l.concluido)],
  ] as const)
    test(`${como}: ela segue sem nome, com o login que tinha`, async () => {
      const c = await semNome();
      assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
      await acaba([...m.agente.loginsAgy.mapa.values()].at(-1)!);
      await m.agente.esperar();
      assert.deepEqual({ nome: c.email, contas: Object.keys(e().contas).length, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), ativo: tokenEm(ativo()) }, { nome: "", contas: 2, pasta: "B1", ativo: "A1" });
    });

  test("no meio do login, outra conta daqui ganhou esse e-mail: ele vai para ela, e não ficam duas com o mesmo nome", async () => {
    const c = await semNome();
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    const outra = tr().registrar({ accountUuid: null, email: B, orgUuid: null, org: null, orgTipo: null, tier: null }, tr().novaPasta(), null);
    await chegou(login("B5", B, 2));
    assert.deepEqual({ nome: c.email, quantas: contasDe(B).length, pasta: tokenEm(path.join(e().contas[outra]!.pasta, ARQUIVO_TOKEN_AGY)) }, { nome: "", quantas: 1, pasta: "B5" });
  });

  for (const religou of [false, true])
    test(`o login esperou o arquivo abrir${religou ? ", com o agente religado no meio" : ""}: entra nela`, async () => {
      const c = await semNome();
      assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
      let vezes = 0;
      await chegou(login("B5", B, 2), () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
      assert.equal(c.email, "", "preparo: ainda à espera");
      if (religou) for (const k of ["mapa", "aConferir", "fins"] as const) (m.agente.loginsAgy as unknown as Record<string, Map<string, unknown>>)[k]!.clear();
      await minutos(1);
      assert.deepEqual({ nome: c.email, contas: Object.keys(e().contas).length, pasta: naConta(B), cofre: noCofre(B) }, { nome: B, contas: 2, pasta: "B5", cofre: "B5" });
    });

  for (const diz of [B, null]) test(`o login esperou, e a pasta dela já tem outro mais novo: o mais novo fica${diz ? "" : ", e o que não diz de quem é ganha uma cópia"}`, async () => {
    const c = await semNome();
    Object.assign(c, { precisaLogin: false, erro: null });
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    let vezes = 0;
    await chegou(login("B5", diz, 2), () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    await cred.gravar(c.pasta, login("B7", null, 6));
    await minutos(1);
    assert.deepEqual({ contas: Object.keys(e().contas).length, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), copias: copias() }, { contas: 2, pasta: "B7", copias: diz ? [] : ["B5"] });
  });

  test("ele não diz de quem é, e a cópia não se grava: ele espera, e só sai com ela feita", async () => {
    Object.assign(await semNome(), { precisaLogin: false, erro: null });
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    let vezes = 0;
    await chegou(login("B5", null, 2), () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    await cred.gravar(contasDe("")[0]!.pasta, login("B7", null, 6));
    const cheio = falhar("writeFileSync", (p) => p.includes(`${path.sep}copias${path.sep}`), "ENOSPC");
    const esperam = () => fs.readdirSync(path.join(m.c.base, "login-agy-guardado")).length;
    await minutos(2);
    assert.deepEqual({ copias: copias(), esperam: esperam() }, { copias: [], esperam: 1 });
    cheio.soltar();
    await minutos(1);
    assert.deepEqual({ copias: copias(), esperam: esperam() }, { copias: ["B5"], esperam: 0 });
  });

  for (const [como, preparo, corpo] of [
    ["com o número de uma conta que tem outro nome", () => undefined, () => ({ email: Z, conta_id: naNuvem(A) })],
    ["com o número de uma do Claude, também sem nome", () => {
      const doClaude = m.agente.trocador.registrar({ accountUuid: "u-c", email: null, orgUuid: "o-c", org: null, orgTipo: null, tier: null }, m.agente.trocador.novaPasta(), null);
      Object.assign(e().contas[doClaude]!, { email: "", contaId: "11111111-1111-4111-8111-111111111111" });
    }, () => ({ email: Z, conta_id: "11111111-1111-4111-8111-111111111111" })],
    ["sem número, e com uma sem nome que a nuvem ainda não conhece", () => void Object.assign(contasDe("")[0]!, { contaId: null }), () => ({ email: Z })],
  ] as const)
    test(`Conectar uma conta nova ${como}: ela entra como nova, e ninguém perde o login`, async () => {
      const c = await semNome();
      preparo();
      assert.equal((await pedir(corpo(), "conectar_agy")).status, 200);
      await chegou(login("Z1", Z, 2));
      assert.deepEqual(
        { z: naConta(Z), a: naConta(A), semNome: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), nome: c.email, doAgy: Object.values(e().contas).filter((x) => provedorDe(x) === "agy").length },
        { z: "Z1", a: "A1", semNome: "B1", nome: "", doAgy: 3 },
      );
    });

  test("a conta que tem nome segue com o dela, seja qual for o do pedido; e sem e-mail nenhum o pedido é recusado", async () => {
    await semNome();
    assert.equal((await pedir({ email: Z, conta_id: naNuvem(A) })).status, 200);
    assert.equal([...m.agente.loginsAgy.mapa.values()].at(-1)!.email, A);
    await chegou(login("A2", A, 2));
    for (const email of [undefined, "", "sem arroba"]) assert.equal((await pedir({ email, conta_id: naNuvem(B) })).status, 400);
    assert.deepEqual({ contas: Object.keys(e().contas).length, abertos: abertos() }, { contas: 2, abertos: 0 });
  });
});

describe("duas sessões do agy sem dono, que se alternam no arquivo ativo", () => {
  /** Cada uma já saiu do arquivo uma vez, com uma cópia; as duas seguem abertas. */
  async function duas() {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    await trocarPara(B);
    gravou(login("Y1", null));
    await minutos(1);
    await trocarPara(A);
    assert.deepEqual(copias().sort(), ["X1", "Y1"], "preparo");
  }
  const renova = async (quem: string, n: number) => {
    gravou(login(`${quem}${n}`, null, 2, `r${quem}1`));
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A1", `a ${quem} saiu do arquivo`);
  };

  test("cada renovação delas não deixa outra cópia, nem depois de religar", async () => {
    await duas();
    for (let n = 2; n < 5; n++) {
      await renova("X", n);
      await renova("Y", n);
      if (n === 3) religar();
    }
    assert.deepEqual(copias().sort(), ["X1", "Y1"]);
  });

  for (const [como, estraga] of [
    ["a pessoa apagou a cópia", (arq: string) => fs.rmSync(arq)],
    ["a cópia não abre", (arq: string) => fs.writeFileSync(arq, "{")],
  ] as const)
    test(`${como} de uma delas: ela ganha outra, e as que existem ficam como estão`, async () => {
      await duas();
      const dir = path.join(m.c.base, "copias");
      const daX = fs.readdirSync(dir).map((n) => path.join(dir, n)).find((p) => tokenEm(p) === "X1")!;
      estraga(daX);
      const antes = Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), "utf8")]));
      await renova("Y", 2);
      await renova("X", 2);
      await renova("X", 3);
      const depois = Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), "utf8")]));
      const novas = Object.keys(depois).filter((n) => !(n in antes));
      assert.deepEqual(novas.map((n) => oauthDe(JSON.parse(depois[n]!) as Blob, "agy").accessToken), ["X2"]);
      for (const n of Object.keys(antes)) assert.equal(depois[n], antes[n], n);
    });

  test("a pasta das cópias não se lista: a troca sai, com a cópia feita", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    fs.mkdirSync(path.join(m.c.base, "copias"));
    const mudo = falhar("readdirSync", (p) => p.endsWith("copias"));
    await trocarPara(B);
    mudo.soltar();
    assert.deepEqual({ ativo: tokenEm(ativo()), copias: copias() }, { ativo: "B1", copias: ["X1"] });
  });
});
