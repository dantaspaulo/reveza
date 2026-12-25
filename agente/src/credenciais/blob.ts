// O conteúdo de uma entrada de credencial do assistente e as regras sobre ele.

import { createHash } from "node:crypto";

export interface Oauth {
  accessToken?: string;
  refreshToken?: string;
  /** Epoch em milissegundos. */
  expiresAt?: number;
  subscriptionType?: string;
  rateLimitTier?: string;
  scopes?: string[];
  [k: string]: unknown;
}

export type Blob = Record<string, unknown> & { claudeAiOauth?: Oauth; organizationUuid?: string };

/** A entrada respondeu e o que está nela não é um login (arquivo cortado ou vazio): ler de novo não muda nada (0.33.1). */
export class EntradaIlegivel extends Error {}

/** O texto de uma entrada que existe, para a leitura estrita. */
export function blobDoTexto(texto: string | null, onde: string): Blob {
  try {
    const v: unknown = JSON.parse(texto ?? "");
    if (v && typeof v === "object") return v as Blob;
  } catch {
    // o erro de baixo diz onde, e nunca o conteúdo
  }
  throw new EntradaIlegivel(`entrada ilegível (${onde})`);
}

/**
 * O provedor de uma conta: qual assistente usa o login dela. Conta gravada antes do agy (sem o campo no estado)
 * é do Claude, o provedor de sempre.
 */
export type Provedor = "claude" | "agy";
export const PROVEDOR_PADRAO: Provedor = "claude";

/** O que é da CONTA na entrada do Claude. O resto (mcpOAuth, os logins dos servidores MCP) é da máquina e fica. */
export const CHAVES_DO_LOGIN = ["claudeAiOauth", "organizationUuid"] as const;
/**
 * O que é da CONTA no arquivo de token do agy (`antigravity-oauth-token`): o `token` (acesso, renovação e validade)
 * e o `auth_method` que o acompanha. O resto do arquivo é da máquina/instalação e fica onde está, como o mcpOAuth.
 */
export const CHAVES_DO_LOGIN_AGY = ["token", "auth_method"] as const;

export function chavesDoLogin(provedor: Provedor): readonly string[] {
  return provedor === "agy" ? CHAVES_DO_LOGIN_AGY : CHAVES_DO_LOGIN;
}

export function soLoginDe(blob: Blob | null | undefined, provedor: Provedor): Blob {
  const saida: Blob = {};
  if (!blob || typeof blob !== "object") return saida;
  for (const k of chavesDoLogin(provedor)) if (k in blob) (saida as Record<string, unknown>)[k] = blob[k];
  return saida;
}

/** A entrada `base` com o login trocado pelo de `login`; o resto de `base` fica. */
export function comLoginDe(base: Blob | null | undefined, login: Blob, provedor: Provedor): Blob {
  const novo: Blob = base && typeof base === "object" ? { ...base } : {};
  for (const k of chavesDoLogin(provedor)) delete novo[k];
  return { ...novo, ...soLoginDe(login, provedor) };
}

export function soLogin(blob: Blob | null | undefined): Blob {
  return soLoginDe(blob, "claude");
}

export function comLogin(base: Blob | null | undefined, login: Blob): Blob {
  return comLoginDe(base, login, "claude");
}

/** O token do agy como ele vem no arquivo: nomes do OAuth do Google, validade em texto ISO (ou epoch). */
export interface TokenAgy {
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
  /** ISO 8601 (o formato que o agy grava) ou epoch em milissegundos/segundos, conforme a versão. */
  expiry?: string | number;
  [k: string]: unknown;
}

export function tokenAgy(blob: Blob | null | undefined): TokenAgy {
  const t = blob?.token;
  return t && typeof t === "object" && !Array.isArray(t) ? (t as TokenAgy) : {};
}

/** A validade do token do agy em epoch milissegundos (0 quando não há ou não dá para ler). */
export function expiraAgyMs(t: TokenAgy): number {
  const e = t.expiry;
  if (typeof e === "number" && Number.isFinite(e)) return e < 1e12 ? e * 1000 : e;
  if (typeof e === "string" && e) {
    const ms = Date.parse(e);
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

/** O login de qualquer provedor na forma comum (a que o resto do agente lê: accessToken, refreshToken, expiresAt). */
export function oauthDe(blob: Blob | null | undefined, provedor: Provedor): Oauth {
  if (provedor !== "agy") return oauth(blob);
  const t = tokenAgy(blob);
  const saida: Oauth = {};
  if (typeof t.access_token === "string" && t.access_token) saida.accessToken = t.access_token;
  if (typeof t.refresh_token === "string" && t.refresh_token) saida.refreshToken = t.refresh_token;
  const ms = expiraAgyMs(t);
  if (ms) saida.expiresAt = ms;
  return saida;
}

export function oauth(blob: Blob | null | undefined): Oauth {
  const o = blob?.claudeAiOauth;
  return o && typeof o === "object" ? o : {};
}

export function hashTokenDe(blob: Blob | null | undefined, provedor: Provedor): string | null {
  const tok = oauthDe(blob, provedor).accessToken;
  return tok ? createHash("sha256").update(tok).digest("hex").slice(0, 16) : null;
}

export function hashToken(blob: Blob | null | undefined): string | null {
  return hashTokenDe(blob, "claude");
}

/**
 * O hash do token de RENOVAÇÃO: ele não muda quando o token de acesso é renovado (só num login novo),
 * então é a identidade estável de um login guardado — casa a mesma conta mesmo depois de o acesso girar.
 */
export function hashRenovacaoDe(blob: Blob | null | undefined, provedor: Provedor): string | null {
  const r = oauthDe(blob, provedor).refreshToken;
  return r ? createHash("sha256").update(r).digest("hex").slice(0, 16) : null;
}

/**
 * O e-mail que o arquivo de token do agy declara de si mesmo (`id_token_email`, gravado pelo agy no login;
 * provado nos arquivos reais do servidor em 30/11/2026). Só vale lido do arquivo DA PRÓPRIA conta: na
 * principal, o campo é da máquina e pode ter ficado de uma conta anterior a uma troca. No Claude: null.
 */
export function emailDoTokenDe(blob: Blob | null | undefined, provedor: Provedor): string | null {
  if (provedor !== "agy") return null;
  const v = blob?.id_token_email;
  return typeof v === "string" && v.includes("@") ? v.toLowerCase() : null;
}

/** Validade do token de acesso, em epoch segundos (0 quando não há). */
export function expiraEmDe(blob: Blob | null | undefined, provedor: Provedor): number {
  const e = oauthDe(blob, provedor).expiresAt;
  return typeof e === "number" ? Math.floor(e / 1000) : 0;
}

export function expiraEm(blob: Blob | null | undefined): number {
  return expiraEmDe(blob, "claude");
}

export function temRenovacaoDe(blob: Blob | null | undefined, provedor: Provedor): boolean {
  return !!oauthDe(blob, provedor).refreshToken;
}

export function temRenovacao(blob: Blob | null | undefined): boolean {
  return temRenovacaoDe(blob, "claude");
}

/** Nome da entrada do chaveiro que o assistente usa para uma pasta de configuração (macOS). */
export const SERVICO_PRINCIPAL = "Claude Code-credentials";

export function servicoDaPasta(pasta: string): string {
  return `${SERVICO_PRINCIPAL}-${createHash("sha256").update(pasta).digest("hex").slice(0, 8)}`;
}
