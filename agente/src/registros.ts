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
export const TETO_BYTES = 256 * 1024 ** 2;
export const PRAZO_BUSCA_MS = 30_000;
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
  /** Tem o formato, mas é exemplo, público ou outra coisa: não conta. */
  naoVale?: (achado: RegExpMatchArray) => boolean;
}

/** O que termina em letra ou número e mesmo assim separa: a escapada do JSON (`\n`, `\u003d`), a do endereço (`%22`) e a cor do terminal (`[32m`). */
const SEPARA = "(?<=\\\\(?:[nrt]|[ux][0-9A-Fa-f]{2,4}))|(?<=%[0-9A-Fa-f]{2})|(?<=\\[[0-9;]{0,12}m)";

/**
 * O começo de um valor: nada de letra, número, `_` ou `-` (o `colado`) logo antes. Sem isto, `task-` viraria uma chave
 * `sk-`; e um texto feito de começos colados faria a busca recomeçar a conta a cada letra.
 */
const solto = (r: RegExp, colado = "A-Za-z0-9_-") => new RegExp(`(?:(?<![${colado}])|${SEPARA})(?:${r.source})`, r.flags);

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

/** Endereço do próprio computador ou de documentação: a senha dele não é segredo de ninguém. */
function enderecoDeExemplo(achado: RegExpMatchArray): boolean {
  const { usuario = "", senha = "", casa = "" } = achado.groups ?? {};
  return (
    /^(?:localhost|127\.[\d.]+|0\.0\.0\.0|host|hostname|(?:.*\.)?example(?:\.\w+)?|(?:.*\.)?exemplo(?:\.\w+)?)$/i.test(casa) ||
    senha.toLowerCase() === usuario.toLowerCase() ||
    // a variável ($SENHA, $(comando)), a senha escondida e a porta de um endereço que leva um e-mail (localhost:3000&email=...)
    /^\$(?:\(|[A-Za-z_]\w*$)|\*{3}|^\d{2,5}&[\w.-]+=/.test(senha) ||
    /^(?:your|sua|minha|my)?[-_]?(?:db[-_]?)?(?:password|passwd|senha|secret|segredo|changeme|postgres|x+|\.+)(?:[-_]?here|[-_]?aqui)?$/i.test(senha)
  );
}

const LOGIN_ACESSO = () => t("login do assistente (acesso)", "assistant sign-in (access)");
const LOGIN_VOLTA = () => t("login do assistente (renovação)", "assistant sign-in (renewal)");
const CHAVE_ASSISTENTE = () => t("chave de API do assistente", "assistant API key");

/**
 * Na ordem: o mais específico primeiro (o mesmo valor conta uma vez, no primeiro tipo que o reconhece). Toda repetição tem
 * teto, para um texto estranho não prender o agente numa conta sem fim. Os três últimos valem pelo nome do campo, e não pelo
 * formato do valor: pedem um número nele, que separa a chave do nome de uma variável.
 */
const TIPOS: readonly Tipo[] = [
  { nome: LOGIN_ACESSO, padrao: /sk-ant-oat\d\d-[A-Za-z0-9_-]{20,4096}/g },
  { nome: LOGIN_VOLTA, padrao: /sk-ant-ort\d\d-[A-Za-z0-9_-]{20,4096}/g },
  { nome: CHAVE_ASSISTENTE, padrao: /sk-ant-(?!oat|ort)[A-Za-z0-9_-]{20,4096}/g },
  { nome: () => t("chave da OpenAI ou parecida", "OpenAI or similar key"), padrao: solto(/sk-(?:(?:proj|svcacct|admin|or-v1)-[A-Za-z0-9_-]{32,4096}|[A-Za-z0-9]{32,4096})/g) },
  { nome: () => t("chave do GitHub", "GitHub key"), padrao: solto(/gh[pousr]_[A-Za-z0-9_]{30,4096}|github_pat_[A-Za-z0-9_]{40,4096}/g) },
  { nome: () => t("chave do GitLab", "GitLab key"), padrao: solto(/glpat-[A-Za-z0-9_-]{20,4096}/g) },
  { nome: () => t("chave do Supabase", "Supabase key"), padrao: solto(/sbp_(?:oauth_)?[a-f0-9]{40}|sb_secret_[A-Za-z0-9_-]{20,4096}/g) },
  { nome: () => t("sessão ou chave assinada (JWT)", "session or signed key (JWT)"), padrao: solto(/eyJ[A-Za-z0-9_-]{10,4096}\.eyJ[A-Za-z0-9_-]{10,8192}\.[A-Za-z0-9_-]{20,4096}/g) },
  { nome: () => t("chave privada", "private key"), padrao: /-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\\nr"'+,]{0,64}[A-Za-z0-9+/=]{40,8192}/g },
  { nome: () => t("chave da AWS", "AWS key"), padrao: solto(/(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Za-z])/g), naoVale: (a) => a[0].endsWith("EXAMPLE") },
  { nome: () => t("chave do Google", "Google key"), padrao: solto(/AIza[0-9A-Za-z_-]{35}|ya29\.[0-9A-Za-z_-]{20,4096}|1\/\/0[0-9A-Za-z_-]{30,4096}|GOCSPX-[0-9A-Za-z_-]{20,4096}/g) },
  { nome: () => t("chave do Slack ou do Discord", "Slack or Discord key"), padrao: /xox[abeprs]-[0-9A-Za-z-]{20,4096}|xapp-\d-[0-9A-Za-z-]{20,4096}|hooks\.slack\.com\/services\/T[0-9A-Za-z/]{20,200}|discord(?:app)?\.com\/api\/webhooks\/\d{1,30}\/[\w-]{30,4096}/g },
  { nome: () => t("robô do Telegram", "Telegram bot"), padrao: solto(/\d{8,10}:AA[A-Za-z0-9_-]{33}(?![A-Za-z0-9_-])/g, "0-9") },
  { nome: () => t("chave do npm", "npm key"), padrao: solto(/npm_[A-Za-z0-9]{36}(?![A-Za-z0-9])/g) },
  { nome: () => t("chave da Vercel ou da Cloudflare", "Vercel or Cloudflare key"), padrao: solto(/(?:vc[aciprk]_|vercel_blob_rw_|cf[au]t_)(?=[A-Za-z0-9_-]{0,200}\d)[A-Za-z0-9_-]{20,4096}/g) },
  { nome: () => t("chave do Stripe", "Stripe key"), padrao: solto(/(?:[sr]k_(?:live|test)_|whsec_)[A-Za-z0-9+/]{16,4096}/g) },
  { nome: () => t("código ou chave do Reveza", "Reveza code or key"), padrao: solto(/rvz[a-z]{0,3}_(?=[A-Za-z0-9_-]{0,200}[A-Z0-9])[A-Za-z0-9_-]{24,8192}/g) },
  {
    nome: () => t("senha dentro de um endereço", "password inside an address"),
    padrao: /[a-z][a-z0-9+.-]{2,12}:\/\/(?<usuario>[^\s/:@'"<>$({[\]?#&]{0,60}):(?<senha>[^\s/@'"<>{}[\]?#]{6,400})@(?<casa>[A-Za-z0-9.-]{1,253})/g,
    naoVale: enderecoDeExemplo,
  },
  { nome: () => t("código de login", "sign-in code"), padrao: /[?&]code=(?=[A-Za-z0-9_-]{0,200}\d)([A-Za-z0-9_-]{24,4096})/gi },
  {
    nome: () => t("campo de token ou de chave", "token or key field"),
    padrao: /(?:(?:access|refresh|auth)[-_]?token|client[-_]?secret|service_role_key|api[-_]?key|code_verifier)["'\\]{0,4}\s{0,8}[:=]\s{0,8}["'\\]{0,4}(?=[\w\-./+=]{0,200}\d)([\w\-./+=]{24,8192})/gi,
    // o caminho de um arquivo e o nome de uma variável
    naoVale: (a) => /^[./]|\/[^/]*\.[a-z]{2,5}$|process\.env|import\.meta/i.test(a[1]!),
  },
  {
    nome: () => t("acesso num cabeçalho", "access in a header"),
    padrao: /(?:bearer|authorization["'\\]{0,4}\s{0,4}[:=]\s{0,4}["'\\]{0,4}basic)\s{1,8}(?=[\w\-.~+/=]{0,200}\d)([\w\-.~+/=]{24,8192})/gi,
  },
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
        // o mesmo valor em dois formatos conta um: o fim da frase e o preenchimento do base64 não são dele
        const valor = (m.groups?.senha ?? m[1] ?? m[0]).replace(/[.=]+$/, "");
        // só na memória desta busca, para o mesmo valor repetido contar uma vez
        const marca = createHash("sha256").update(valor).digest("base64");
        if (this.vistos.has(marca) || ehPublica(valor) || new Set(valor).size < 6 || tipo.naoVale?.(m)) continue;
        this.vistos.add(marca);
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
  // o relógio que não volta nem conta o computador dormindo
  const agoraMs = o.agoraMs ?? (() => performance.now());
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
        // o registro encolheu no meio da leitura
        if (!bytesRead) {
          achados.olhar(sobra, true);
          r.deFora += tamanho - pos;
          break;
        }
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

/** A busca como uma conferência do doctor: quantos e de que tipo, e nada mais. O que não foi lido nunca passa por limpo. */
export async function conferirRegistros(pasta: string, o: OpcoesBusca = {}): Promise<Conferencia> {
  let b: Busca;
  try {
    b = await procurarSegredo(pasta, o);
  } catch {
    return registrosQuebraram();
  }
  if (!b.arquivos && b.naoAbriram) return registrosQuebraram();
  const total = b.achados.reduce((n, a) => n + a.n, 0);
  const lido =
    t(`${b.arquivos} arquivo(s), ${mb(b.bytes)}`, `${b.arquivos} file(s), ${mb(b.bytes)}`) +
    (b.deFora ? t(`; ${mb(b.deFora)} mais antigos ficaram de fora`, `; ${mb(b.deFora)} of older text left out`) : "") +
    (b.naoAbriram ? t(`; ${b.naoAbriram} arquivo(s) não abriram`, `; ${b.naoAbriram} file(s) did not open`) : "");
  const resposta = (situacao: "ok" | "aviso", detalhe: string, fazer?: string): Conferencia => ({ id: "registros", nome: NOME(), situacao, detalhe, ...(fazer ? { fazer } : {}) });
  if (total) {
    const quantos = total >= MAXIMO ? t(`${MAXIMO} ou mais`, `${MAXIMO} or more`) : String(total);
    const tipos = b.achados.map((a) => `${a.n} ${a.tipo}`).join(", ");
    return resposta(
      "aviso",
      t(`${quantos} valor(es) com cara de segredo nos registros deste computador: ${tipos} (${lido})`, `${quantos} value(s) that look like a secret in this computer's logs: ${tipos} (${lido})`),
      t(
        "primeiro troque o que vazou (a conta: Entrar de novo, no painel; uma chave: crie outra e cancele esta); depois apague os registros em ~/.reveza/logs neste computador",
        "first replace what leaked (the account: Sign in again, in the panel; a key: create another and cancel this one); then delete the logs in ~/.reveza/logs on this computer",
      ),
    );
  }
  if (b.deFora || b.naoAbriram) {
    return resposta(
      "aviso",
      t(`não li todos os registros deste computador; no que li não há segredo (${lido})`, `I did not read all of this computer's logs; there is no secret in what I read (${lido})`),
      t(
        "apague os registros antigos em ~/.reveza/logs neste computador (ou confira a permissão da pasta) e rode reveza doctor de novo",
        "delete the old logs in ~/.reveza/logs on this computer (or check the folder's permission) and run reveza doctor again",
      ),
    );
  }
  return resposta(
    "ok",
    b.arquivos ? t(`nenhum segredo nos registros deste computador (${lido})`, `no secret in this computer's logs (${lido})`) : t("ainda não há registros neste computador", "there are no logs on this computer yet"),
  );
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
