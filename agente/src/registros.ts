// Segredo nos registros (0.34.7): cada computador procura nos próprios registros (~/.reveza/logs) o que tem cara de
// segredo e diz SÓ quantos e de que tipo. O valor, um pedaço, um resumo dele, o nome do arquivo (o de uma retomada leva o
// id da sessão) e a mensagem de erro do sistema (que leva o caminho) nunca saem daqui: a resposta vai à nuvem e ao painel.
//
// O agente não escreve segredo no registro (util/log.ts), mas o registro de uma retomada é a saída do assistente, e ali cabe
// qualquer coisa da conversa. A chave do cofre e a senha do computador não têm formato próprio, e esta busca não as reconhece.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Conferencia } from "./doctor.js";
import { idiomaAtual, t } from "./i18n.js";

/** De quanto em quanto o agente procura sozinho; e enquanto a última busca tiver achado algo. */
export const PROCURAR_S = 24 * 3600;
export const PROCURAR_COM_ACHADO_S = 3600;

/** O que uma busca lê no máximo (os registros mais novos primeiro, e de cada um o fim) e quanto ela pode durar. */
export const TETO_BYTES = 32 * 1024 ** 2;
export const PRAZO_BUSCA_MS = 20_000;
/** Lido por vez: entre um pedaço e outro o agente volta a responder às sessões. */
const PEDACO = 256 * 1024;
/** O fim de um pedaço que se olha de novo com o seguinte: o valor cortado na divisa aparece inteiro ali. */
const SOBRA = 16 * 1024;
/** Daqui para cima não adianta contar um por um. */
const MAXIMO = 1000;

interface Tipo {
  nome: () => string;
  /** Com um grupo, o valor é o grupo; sem, é o achado inteiro. */
  padrao: RegExp;
}

/** A chave pública da nuvem (a `sb_publishable_`, ou a sessão de papel `anon`) tem o formato, mas o painel a mostra a qualquer um. */
function ehPublica(valor: string): boolean {
  if (valor.startsWith("sb_publishable_")) return true;
  if (!valor.startsWith("eyJ")) return false;
  try {
    return (JSON.parse(Buffer.from(valor.split(".")[1]!, "base64url").toString("utf8")) as { role?: unknown }).role === "anon";
  } catch {
    return false;
  }
}

const LOGIN_ACESSO = () => t("login do assistente (acesso)", "assistant sign-in (access)");
const LOGIN_VOLTA = () => t("login do assistente (renovação)", "assistant sign-in (renewal)");
const CHAVE_ASSISTENTE = () => t("chave de API do assistente", "assistant API key");

/**
 * Na ordem: o mais específico primeiro (o mesmo valor conta uma vez, no primeiro tipo que o reconhece). Toda repetição tem
 * teto, para um texto estranho não prender o agente numa conta sem fim.
 */
const TIPOS: readonly Tipo[] = [
  { nome: LOGIN_ACESSO, padrao: /sk-ant-oat\d\d-[A-Za-z0-9_-]{20,4096}/g },
  { nome: LOGIN_VOLTA, padrao: /sk-ant-ort\d\d-[A-Za-z0-9_-]{20,4096}/g },
  { nome: CHAVE_ASSISTENTE, padrao: /sk-ant-(?!oat|ort)[A-Za-z0-9_-]{20,4096}/g },
  { nome: () => t("chave da OpenAI", "OpenAI key"), padrao: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_]{32,4096}/g },
  { nome: () => t("chave do GitHub", "GitHub key"), padrao: /\b(?:gh[pousr]_[A-Za-z0-9]{30,4096}|github_pat_[A-Za-z0-9_]{40,4096})/g },
  { nome: () => t("chave do Supabase", "Supabase key"), padrao: /\b(?:sbp_[a-f0-9]{40}|sb_secret_[A-Za-z0-9_-]{20,4096})/g },
  { nome: () => t("sessão ou chave assinada (JWT)", "session or signed key (JWT)"), padrao: /\beyJ[A-Za-z0-9_-]{10,4096}\.eyJ[A-Za-z0-9_-]{10,8192}\.[A-Za-z0-9_-]{20,4096}/g },
  { nome: () => t("chave privada", "private key"), padrao: /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\\nr"'+,]{0,64}[A-Za-z0-9+/=]{40,8192}/g },
  { nome: () => t("chave da AWS", "AWS key"), padrao: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { nome: () => t("chave do Google", "Google key"), padrao: /\b(?:AIza[0-9A-Za-z_-]{35}|ya29\.[0-9A-Za-z_-]{20,4096}|1\/\/0[0-9A-Za-z_-]{30,4096}|GOCSPX-[0-9A-Za-z_-]{20,4096})/g },
  { nome: () => t("chave do Slack ou do Discord", "Slack or Discord key"), padrao: /xox[abprs]-[0-9A-Za-z-]{20,4096}|discord(?:app)?\.com\/api\/webhooks\/\d{1,30}\/[\w-]{30,4096}/g },
  { nome: () => t("robô do Telegram", "Telegram bot"), padrao: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g },
  { nome: () => t("chave do npm", "npm key"), padrao: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { nome: () => t("chave da Vercel ou da Cloudflare", "Vercel or Cloudflare key"), padrao: /\b(?:vcp_|vercel_|cfat_|cfut_)[A-Za-z0-9_-]{20,4096}/g },
  { nome: () => t("código ou chave do Reveza", "Reveza code or key"), padrao: /\brvz[a-z]{0,3}_(?=[A-Za-z0-9_-]{0,200}[A-Z0-9])[A-Za-z0-9_-]{24,8192}/g },
  { nome: () => t("senha dentro de um endereço", "password inside an address"), padrao: /[a-z][a-z0-9+.-]{2,12}:\/\/[^\s/:@'"<>$({]{2,40}:[^\s/@'"<>$({]{6,400}@[a-z0-9.-]{1,253}/g },
  { nome: () => t("código de login", "sign-in code"), padrao: /[?&]code=([A-Za-z0-9_-]{24,4096})(?=[&#\s"])/gi },
  { nome: () => t("campo de token ou de chave", "token or key field"), padrao: /["']?(?:access_?token|refresh_?token|client_?secret|service_role_key|api_?key|code_verifier)["']?\s{0,8}[:=]\s{0,8}["']([A-Za-z0-9_\-./+=]{24,8192})["']/gi },
  { nome: () => t("acesso num cabeçalho", "access in a header"), padrao: /bearer\s{1,8}([A-Za-z0-9_\-.=]{30,8192})/gi },
];

export interface Busca {
  /** Quantos valores diferentes de cada tipo, na ordem de TIPOS. */
  achados: { tipo: string; n: number }[];
  /** Quantos registros foram lidos, e quantos bytes. */
  arquivos: number;
  bytes: number;
  /** Os bytes mais antigos que ficaram de fora, pelo teto ou pelo prazo. */
  deFora: number;
  /** Os registros que não abriram. */
  naoAbriram: number;
}

export interface OpcoesBusca {
  tetoBytes?: number;
  prazoMs?: number;
  agoraMs?: () => number;
  /** Entre um pedaço e outro. */
  respirar?: () => Promise<void>;
}

class Achados {
  private vistos = new Set<string>();
  private porTipo = TIPOS.map(() => 0);
  private total = 0;

  /** `acabou`: não há mais nada depois deste texto. Sem isso, o valor encostado no fim pode estar cortado: fica para o pedaço seguinte. */
  olhar(texto: string, acabou: boolean): void {
    for (const [i, tipo] of TIPOS.entries()) {
      for (const m of texto.matchAll(tipo.padrao)) {
        if (this.total >= MAXIMO) return;
        if (!acabou && m.index! + m[0].length >= texto.length) continue;
        const valor = m[1] ?? m[0];
        // só na memória desta busca, para o mesmo valor repetido contar uma vez
        const marca = createHash("sha256").update(valor).digest("base64");
        if (this.vistos.has(marca)) continue;
        this.vistos.add(marca);
        if (ehPublica(valor)) continue;
        this.porTipo[i]! += 1;
        this.total += 1;
      }
    }
  }

  lista(): Busca["achados"] {
    return TIPOS.map((tipo, i) => ({ tipo: tipo.nome(), n: this.porTipo[i]! })).filter((x) => x.n > 0);
  }
}

/** O fim do texto que se olha de novo com o pedaço seguinte, a partir de um começo de linha quando há um. */
function cauda(texto: string): string {
  const fim = texto.slice(-SOBRA);
  const linha = fim.length < texto.length ? fim.indexOf("\n") : -1;
  return linha >= 0 ? fim.slice(linha + 1) : fim;
}

/** Procura em todos os registros da pasta. Só lê; pasta que não existe volta vazia, e a que não se lê lança. */
export async function procurarSegredo(pasta: string, o: OpcoesBusca = {}): Promise<Busca> {
  const agoraMs = o.agoraMs ?? (() => Date.now());
  const respirar = o.respirar ?? (() => new Promise<void>((r) => setImmediate(r)));
  const ate = agoraMs() + (o.prazoMs ?? PRAZO_BUSCA_MS);
  let resta = o.tetoBytes ?? TETO_BYTES;
  const achados = new Achados();
  const r: Busca = { achados: [], arquivos: 0, bytes: 0, deFora: 0, naoAbriram: 0 };
  let nomes: string[];
  try {
    nomes = await fs.promises.readdir(pasta);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return r;
    throw e;
  }
  const arquivos: { caminho: string; tamanho: number; mudou: number }[] = [];
  for (const nome of nomes) {
    const caminho = path.join(pasta, nome);
    // o atalho não se segue: o que está fora da pasta não é registro do Reveza
    const s = await fs.promises.lstat(caminho).catch(() => null);
    if (s?.isFile() && s.size > 0) arquivos.push({ caminho, tamanho: s.size, mudou: s.mtimeMs });
  }
  arquivos.sort((a, b) => b.mudou - a.mudou);
  const pedaco = Buffer.alloc(PEDACO);
  for (const { caminho, tamanho } of arquivos) {
    let pos = Math.max(0, tamanho - resta);
    r.deFora += pos;
    if (pos >= tamanho) continue;
    if (agoraMs() >= ate) {
      r.deFora += tamanho - pos;
      continue;
    }
    let f: fs.promises.FileHandle;
    try {
      f = await fs.promises.open(caminho, "r");
    } catch (e) {
      // o que saiu da pasta no meio (o registro que virou o de ontem) não é falha
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") r.naoAbriram += 1;
      continue;
    }
    try {
      let sobra = "";
      while (pos < tamanho) {
        const { bytesRead } = await f.read(pedaco, 0, Math.min(PEDACO, tamanho - pos), pos);
        if (!bytesRead) break;
        pos += bytesRead;
        r.bytes += bytesRead;
        resta -= bytesRead;
        // um caractere por byte: os padrões são só ASCII. O texto em UTF-16 (PowerShell) vira ASCII sem os zeros
        const texto = sobra + pedaco.toString("latin1", 0, bytesRead).replaceAll("\0", "");
        const acabou = pos >= tamanho;
        achados.olhar(texto, acabou);
        sobra = acabou ? "" : cauda(texto);
        await respirar();
        if (!acabou && agoraMs() >= ate) {
          achados.olhar(sobra, true);
          r.deFora += tamanho - pos;
          break;
        }
      }
      r.arquivos += 1;
    } catch {
      r.naoAbriram += 1;
    } finally {
      await f.close().catch(() => undefined);
    }
  }
  r.achados = achados.lista();
  return r;
}

const NOME = () => t("Registros", "Logs");

function mb(bytes: number): string {
  const n = (bytes / 1024 ** 2).toFixed(1);
  return `${idiomaAtual() === "en" ? n : n.replace(".", ",")} MB`;
}

/** A busca como uma conferência do doctor: quantos e de que tipo, e nada mais. */
export async function conferirRegistros(pasta: string, o: OpcoesBusca = {}): Promise<Conferencia> {
  let b: Busca;
  try {
    b = await procurarSegredo(pasta, o);
  } catch {
    return registrosQuebraram();
  }
  const total = b.achados.reduce((n, a) => n + a.n, 0);
  const lido = t(`${b.arquivos} arquivo(s), ${mb(b.bytes)}`, `${b.arquivos} file(s), ${mb(b.bytes)}`);
  const resto =
    (b.deFora ? t(`; ${mb(b.deFora)} mais antigos ficaram de fora`, `; ${mb(b.deFora)} of older text left out`) : "") +
    (b.naoAbriram ? t(`; ${b.naoAbriram} arquivo(s) não abriram`, `; ${b.naoAbriram} file(s) did not open`) : "");
  if (total) {
    const quantos = total >= MAXIMO ? t(`${MAXIMO} ou mais`, `${MAXIMO} or more`) : String(total);
    return {
      id: "registros",
      nome: NOME(),
      situacao: "aviso",
      detalhe: t(
        `${quantos} valor(es) com cara de segredo nos registros deste computador: ${b.achados.map((a) => `${a.n} ${a.tipo}`).join(", ")} (${lido}${resto})`,
        `${quantos} value(s) that look like a secret in this computer's logs: ${b.achados.map((a) => `${a.n} ${a.tipo}`).join(", ")} (${lido}${resto})`,
      ),
      fazer: t(
        "primeiro troque o que vazou (a conta: Entrar de novo, no painel; uma chave: crie outra e cancele esta); depois apague os registros em ~/.reveza/logs neste computador",
        "first replace what leaked (the account: Sign in again, in the panel; a key: create another and cancel this one); then delete the logs in ~/.reveza/logs on this computer",
      ),
    };
  }
  if (!b.arquivos && b.naoAbriram) return registrosQuebraram();
  return {
    id: "registros",
    nome: NOME(),
    situacao: "ok",
    detalhe: b.arquivos ? t(`nenhum segredo nos registros deste computador (${lido}${resto})`, `no secret in this computer's logs (${lido}${resto})`) : t("ainda não há registros neste computador", "there are no logs on this computer yet"),
  };
}

/** Não deu para olhar: aviso, sem a mensagem do sistema (ela leva o caminho, e o nome do arquivo leva o id da sessão). */
export function registrosQuebraram(): Conferencia {
  return {
    id: "registros",
    nome: NOME(),
    situacao: "aviso",
    detalhe: t("não consegui ler os registros deste computador para procurar segredo", "I could not read this computer's logs to look for secrets"),
    fazer: t("confira a permissão da pasta ~/.reveza/logs e rode reveza doctor de novo", "check the permission of the ~/.reveza/logs folder and run reveza doctor again"),
  };
}
