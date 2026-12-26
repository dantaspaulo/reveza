// O computador de mentira dos testes do login do agy: as contas, o arquivo ativo, o cofre, o `/usage` e o login pelo painel.
import { afterEach } from "node:test";
import assert from "node:assert/strict";
import fsMutavel, * as fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import { aadConta, cifrarLoginDe } from "../src/cofre/cifra.js";
import { ARQUIVO_TOKEN_AGY, CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { oauthDe, type Blob } from "../src/credenciais/blob.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { provedorDe } from "../src/estado.js";
import { lerChave } from "../src/ligar.js";
import type { LoginAgy } from "../src/logins-agy.js";
import { abrirCofre } from "../src/posse.js";
import type { Executor, Resultado } from "../src/util/executor.js";
import { novoTrocadorAgy } from "../src/montagem-agy.js";
import { BancoFalso, montar, NuvemFalsa, ProcessoFalso, T0, type Montado } from "./falsos.js";

// sem esperar o disco a cada gravação: os testes são muitos, e cada arquivo tem um minuto para acabar
fsMutavel.fsyncSync = () => undefined;
syncBuiltinESMExports();

export const H = 3600;
export const [A, B, Z] = ["a@conta.exemplo", "b@conta.exemplo", "z@conta.exemplo"];
export let m: Montado;
export let banco: BancoFalso;
export let cred: CredenciaisAgyArquivo;
export let chave: Buffer;
export let proc: ProcessoFalso;
export const cena = {
  /** O que o `/usage` faz antes de responder, e o que ele diz da conta (as versões 1.5 não dizem). */
  noUso: null as (() => unknown) | null,
  /** Há uma sessão do agy aberta neste computador. */
  sessaoAberta: false,
};
const desfazer: (() => void)[] = [];
afterEach(() => {
  Object.assign(cena, { noUso: null, sessaoAberta: false });
  while (desfazer.length) desfazer.pop()!();
  m?.limpar();
});

/** O arquivo de login do agy como ele é, com o e-mail que ele declara. */
export function login(tok: string, email: string | null, horas = 1, renovacao = `r${tok}`): Blob {
  const token: Record<string, unknown> = { ["access" + "_token"]: tok, ["refresh" + "_token"]: renovacao, expiry: new Date((T0 + horas * H) * 1000).toISOString() };
  return { auth_method: "oauth", token, ...(email ? { id_token_email: email } : {}) } as Blob;
}

export const e = () => m.agente.estado;
export const tr = () => m.agente.trocadorAgy;
export const ativo = () => path.join(m.c.principalAgyDir, ARQUIVO_TOKEN_AGY);
export const contasDe = (email: string) => Object.values(e().contas).filter((c) => c.email === email && provedorDe(c) === "agy");
export const contaDe = (email: string) => contasDe(email)[0];
export const tokenEm = (arquivo: string) => (fs.existsSync(arquivo) ? (oauthDe(JSON.parse(fs.readFileSync(arquivo, "utf8")) as Blob, "agy").accessToken ?? null) : null);
export const naConta = (email: string) => tokenEm(path.join(contaDe(email)?.pasta ?? "nenhuma", ARQUIVO_TOKEN_AGY));
export const emUso = () => e().contas[e().ativaAgy ?? ""]?.email ?? null;
export const copias = () => {
  const dir = path.join(m.c.base, "copias");
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((x) => tokenEm(path.join(dir, x))) : [];
};
export const eventos = (r: RegExp) => e().eventos.filter((x) => r.test(x.texto));
/** O login que o cofre da nuvem guarda no nome da conta. */
export const noCofre = (email: string) => {
  const c = [...banco.contas.values()].find((x) => x.email === email && x.provedor === "agy");
  return c?.cofre ? (oauthDe(abrirCofre(chave, c.id, email, c.cofre), "agy").accessToken ?? "não abriu") : null;
};
/** Quantas vezes o login desta conta subiu ao cofre. */
export const subidas = (email: string) => banco.chamadas.filter((c) => c.fn === "devolverCofre" && c.args[0] === naNuvem(email)).length;
/** O e-mail que o arquivo ativo declara. */
export const declarado = () => (JSON.parse(fs.readFileSync(ativo(), "utf8")) as Record<string, unknown>).id_token_email;
export const naNuvem = (email: string) => banco.conta(email, null, "agy").id;
export const letra = (email: string) => email[0]!.toUpperCase();

/** Uma chamada do sistema que falha quando o teste manda. */
export function falhar(fn: "readFileSync" | "readdirSync" | "writeFileSync" | "openSync" | "rmSync", quando: (...a: string[]) => boolean, code = "EACCES") {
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
export async function preparar({ quais = [A, B], uso = 20 }: { quais?: string[]; uso?: number } = {}) {
  banco = new BancoFalso();
  banco.config = { ...banco.config, auto: true };
  const exec: Executor = {
    rodar: async (argv): Promise<Resultado> => {
      if (argv[0] === "pgrep") return cena.sessaoAberta ? { codigo: 0, saida: "4242\n", erro: "" } : { codigo: 1, saida: "", erro: "" };
      if (argv[0] === "tasklist") return { codigo: 0, saida: cena.sessaoAberta ? `"${argv[2]!.split(" ").pop()}","4242","Console","1","9 K"\r\n` : "INFO: No tasks are running which match the specified criteria.\r\n", erro: "" };
      const extra = (await cena.noUso?.()) ?? {};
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
export async function conta(email: string, tok = `${letra(email)}1`): Promise<string> {
  const pasta = tr().novaPasta();
  await cred.gravar(pasta, login(tok, email));
  const id = tr().registrar({ accountUuid: null, email, orgUuid: null, org: null, orgTipo: null, tier: null }, pasta, login(tok, email));
  const janelas = [{ tipo: "five_hour" as const, pct: 5, resetEm: T0 + 5 * H }, { tipo: "seven_day" as const, pct: 5, resetEm: T0 + 90 * H }];
  noCofreFica(email, tok);
  Object.assign(e().contas[id]!, { janelas, lidoEm: m.relogio.agora(), fonte: "api", contaId: naNuvem(email), versaoCofre: 2 });
  return id;
}

export function noCofreFica(email: string, tok: string, horas = 1, versao = 2) {
  const id = naNuvem(email);
  const { cifrado, nonce } = cifrarLoginDe(chave, aadConta(id, versao), login(tok, null, horas), "agy");
  banco.contas.get(id)!.cofre = { cifrado, nonce, versao, expira_em: new Date((T0 + horas * H) * 1000).toISOString() };
}

/** O programa do agy grava um login no arquivo ativo: a pessoa entrou à mão, ou a sessão dela o renovou. */
export function gravou(b: Blob) {
  fs.mkdirSync(m.c.principalAgyDir, { recursive: true });
  fs.writeFileSync(ativo(), JSON.stringify(b));
}

/** A cada minuto, a busca e o ciclo, com o que eles deixam rodando. */
export async function minutos(n: number) {
  for (let i = 0; i < n; i++) {
    await m.relogio.avancar(61_000);
    await m.agente.busca();
    await m.agente.ciclo();
    await m.agente.esperar();
  }
}

/** O agente parou e religou: some o que ele sabia de memória, e fica o que está no estado. */
export function religar() {
  const novo = novoTrocadorAgy({ estado: e(), c: m.c, exec: m.agente["d"].exec!, relogio: m.relogio, log: m.log, salvar: () => undefined, ganchos: tr()["ganchos"] }) as unknown as Record<string, unknown>;
  const velho = tr() as unknown as Record<string, unknown>;
  // `geral`, o que o agente já segura, e as peças ficam: só a memória do que foi visto é de um agente novo
  for (const k of ["ultimaPrincipal", "naoValeu", "pastaMuda", "principalMorta", "repostoVencido"]) {
    assert.ok(k in velho, `o Trocador ainda tem ${k}`);
    velho[k] = novo[k];
  }
}

/** Entra numa conta do agy pelo painel, do começo ao fim. `antes`: o que acontece com o login novo já no lugar. */
export async function entrar(b: Blob, email: string, antes?: () => void): Promise<LoginAgy> {
  const l = await m.agente.loginsAgy.iniciar(email, contaDe(email)?.contaId ?? null);
  gravou(b);
  antes?.();
  proc.fim(0);
  await l.concluido;
  await m.agente.esperar();
  return l;
}

/** A nuvem manda o computador para a B, e ele obedece. */
export async function trocarPara(email: string, min = 4) {
  banco.atribuirAgy("pc-1", naNuvem(email), "chegou a 99%");
  await minutos(min);
}

/** O dono remove a conta no painel. */
export function remover(email: string) {
  const conta_id = naNuvem(email);
  banco.contas.delete(conta_id);
  banco.removidas.push({ conta_id, email });
}
