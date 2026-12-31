// Transporte de verdade: supabase-js com a identidade própria do computador (usuário do Auth com papel `computador`,
// senha aleatória longa que só existe na guarda deste computador). Carregado só quando a nuvem está configurada.

import { randomBytes } from "node:crypto";
import type { Guarda } from "../cofre/guarda.js";
import { SEGREDO_COMPUTADOR } from "../cofre/guarda.js";
import { comPrazo } from "../util/prazo.js";
import type { Rpc } from "./rpc.js";
import { ErroNuvem, LOGIN_BARRADO, LOGIN_RECUSADO } from "./tipos.js";

export interface IdentidadeComputador {
  url: string;
  chavePublica: string;
  email: string;
  senha: string;
}

export function gerarSenha(): string {
  return randomBytes(48).toString("base64url");
}

export function validarIdentidade(v: unknown): IdentidadeComputador | null {
  if (!v || typeof v !== "object") return null;
  const i = v as Record<string, unknown>;
  if (typeof i.url !== "string" || !/^https:\/\/[^\s/]+/.test(i.url)) return null;
  if (typeof i.chavePublica !== "string" || typeof i.email !== "string" || typeof i.senha !== "string") return null;
  if (i.senha.length < 32) return null;
  return { url: i.url.replace(/\/+$/, ""), chavePublica: i.chavePublica, email: i.email, senha: i.senha };
}

export async function lerIdentidade(guarda: Guarda): Promise<IdentidadeComputador | null> {
  const t = await guarda.ler(SEGREDO_COMPUTADOR);
  if (!t) return null;
  try {
    return validarIdentidade(JSON.parse(t));
  } catch {
    return null;
  }
}

export async function guardarIdentidade(guarda: Guarda, id: IdentidadeComputador): Promise<void> {
  if (!validarIdentidade(id)) throw new Error("identidade do computador inválida (url https, chave pública, e-mail e senha longa)");
  await guarda.gravar(SEGREDO_COMPUTADOR, JSON.stringify(id));
}

function semRede(mensagem: string): boolean {
  return /fetch failed|network|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|timeout|aborted/i.test(mensagem);
}

/** Quanto uma chamada à nuvem espera, do pedido ao fim da resposta. O banco corta a consulta bem antes disso. */
export const PRAZO_NUVEM_MS = 30_000;

/**
 * O `fetch` com prazo do pedido ao fim da resposta. Sem ele vale o do Node, de 5 minutos sem resposta (medido: 301 s), e
 * de novo a cada chamada: a nuvem que aceitava a conexão e não respondia segurava a busca, a posse das contas (2 minutos)
 * vencia, e o computador ficava sem trocar de conta. O relógio é um `setTimeout` nosso, e não `AbortSignal.any` com
 * `AbortSignal.timeout`, que o Node 20 pode recolher antes da hora.
 */
export function buscarComPrazo(prazoMs: number): (entrada: string | URL | Request, opcoes?: RequestInit) => Promise<Response> {
  return (entrada, opcoes) => {
    const corte = new AbortController();
    const relogio = setTimeout(() => corte.abort(new Error(`timeout: a nuvem não respondeu em ${Math.round(prazoMs / 1000)} s`)), prazoMs);
    relogio.unref();
    const deQuemChama = opcoes?.signal;
    if (deQuemChama?.aborted) corte.abort(deQuemChama.reason);
    else deQuemChama?.addEventListener("abort", () => corte.abort(deQuemChama.reason), { once: true });
    return fetch(entrada, { ...opcoes, signal: corte.signal });
  };
}

/** Barrado ao entrar: a primeira espera, que dobra a cada nova recusa, e o teto dela. */
export const ESPERA_LOGIN_MS = 30_000;
export const ESPERA_LOGIN_MAX_MS = 600_000;
/** O acesso se renova faltando isto para vencer. */
const MARGEM_ACESSO_MS = 90_000;

interface Sessao {
  acesso: string;
  volta: string | null;
  venceEm: number;
}
type Modo = "password" | "refresh_token";

/**
 * A sessão do computador na nuvem (0.34.6), guardada aqui e não na biblioteca. Ela largava a sessão em qualquer resposta que
 * não entendesse, e seguia chamando com a chave pública, como visitante: em 31/12/2026 a renovação caiu numa página de excesso
 * de pedidos, e o computador ficou 38 minutos ouvindo "permission denied", sem trocar de conta, até alguém religar o serviço.
 *
 * Um pedido por vez, para todas as chamadas: sem sessão, cada uma entrava por conta própria, dez no mesmo segundo, e isso
 * alimentava o bloqueio. Barrado ou recusado, espera cada vez mais sem sair do computador. A espera é de cada modo, porque a
 * nuvem barra a senha e a renovação em separado. Sem rede não há espera: quem chama já tenta no ritmo da busca.
 */
class SessaoDoComputador {
  private sessao: Sessao | null = null;
  private pedindo: Promise<string> | null = null;
  private esperas: Partial<Record<Modo, { ate: number; vezes: number; erro: ErroNuvem }>> = {};

  constructor(
    private id: IdentidadeComputador,
    private buscar: ReturnType<typeof buscarComPrazo>,
    private agora: () => number,
  ) {}

  /** O acesso para uma chamada. `recusado`: o que a nuvem acabou de recusar, para não devolver o mesmo. */
  async acesso(recusado?: string): Promise<string> {
    if (recusado && this.sessao?.acesso === recusado) this.sessao.venceEm = 0;
    if (this.sessao && this.agora() < this.sessao.venceEm - MARGEM_ACESSO_MS) return this.sessao.acesso;
    return (this.pedindo ??= this.conseguir().finally(() => void (this.pedindo = null)));
  }

  private async conseguir(): Promise<string> {
    const s = this.sessao;
    if (s?.volta) {
      try {
        return await this.pedir("refresh_token", { refresh_token: s.volta });
      } catch (e) {
        // a volta que a nuvem recusou não serve mais; nos outros casos ela fica, e o acesso que ainda vale segue em uso
        if (e instanceof ErroNuvem && e.codigo === LOGIN_RECUSADO) {
          this.sessao = null;
          delete this.esperas.refresh_token;
        } else if (this.agora() < s.venceEm) return s.acesso;
      }
    }
    return this.pedir("password", { email: this.id.email, password: this.id.senha });
  }

  private async pedir(modo: Modo, corpo: Record<string, string>): Promise<string> {
    const espera = this.esperas[modo];
    // a espera maior que o teto é do relógio, que andou para trás: não vale
    const falta = espera ? espera.ate - this.agora() : 0;
    if (espera && falta > 0 && falta <= ESPERA_LOGIN_MAX_MS) throw espera.erro;
    let r: Response;
    let texto: string;
    try {
      r = await this.buscar(`${this.id.url}/auth/v1/token?grant_type=${modo}`, {
        method: "POST",
        headers: { apikey: this.id.chavePublica, "content-type": "application/json", "X-Client-Info": "reveza-agente", "x-supabase-api-version": "2024-01-01" },
        body: JSON.stringify(corpo),
      });
      texto = await r.text();
    } catch (e) {
      throw new ErroNuvem(`login do computador: ${(e as Error).message}`, true);
    }
    let j: Record<string, unknown> | null = null;
    try {
      const v: unknown = JSON.parse(texto);
      if (v && typeof v === "object") j = v as Record<string, unknown>;
    } catch {
      // a página de um intermediário (o Cloudflare na frente da nuvem): vale o código da resposta
    }
    if (r.ok && typeof j?.access_token === "string" && j.access_token) {
      const dura = Number(j.expires_in);
      this.sessao = {
        acesso: j.access_token,
        volta: typeof j.refresh_token === "string" && j.refresh_token ? j.refresh_token : null,
        venceEm: this.agora() + (Number.isFinite(dura) && dura > 0 ? dura : 3600) * 1000,
      };
      this.esperas = {};
      return this.sessao.acesso;
    }
    if (r.status >= 500) throw new ErroNuvem(`login do computador: a nuvem respondeu ${r.status}`, true);
    const recusou = !!j && !r.ok && r.status !== 429;
    const vezes = (espera?.vezes ?? 0) + 1;
    const pedida = Number(r.headers.get("retry-after")) * 1000;
    const ms = Math.min(ESPERA_LOGIN_MAX_MS, Math.max(ESPERA_LOGIN_MS * 2 ** Math.min(vezes - 1, 10), Number.isFinite(pedida) ? pedida : 0));
    const erro = recusou
      ? new ErroNuvem(`login do computador recusado: ${String(j!.message ?? j!.msg ?? j!.error_description ?? r.status)}`, false, LOGIN_RECUSADO)
      : new ErroNuvem(`login do computador barrado pela nuvem (${r.status === 429 ? "excesso de pedidos" : "resposta"} ${r.status}); espero e entro sozinho`, true, LOGIN_BARRADO);
    this.esperas[modo] = { ate: this.agora() + ms, vezes, erro };
    throw erro;
  }
}

export async function rpcSupabase(id: IdentidadeComputador, prazoMs = PRAZO_NUVEM_MS, agora: () => number = Date.now): Promise<Rpc> {
  const { createClient } = await import("@supabase/supabase-js");
  const buscar = buscarComPrazo(prazoMs);
  const cliente = createClient(id.url, id.chavePublica, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "X-Client-Info": "reveza-agente" }, fetch: buscar },
  });
  const sessao = new SessaoDoComputador(id, buscar, agora);

  return {
    async chamar(funcao, args) {
      let recusado: string | undefined;
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        const acesso = await sessao.acesso(recusado);
        // o acesso vai na própria chamada: sem ele, a biblioteca usaria a chave pública
        const { data, error, status } = await cliente.rpc(funcao, args).setHeader("Authorization", `Bearer ${acesso}`);
        if (!error) return data;
        const expirou = /JWT|jwt|PGRST30[0-9]/.test(`${error.code} ${error.message}`);
        if (expirou && tentativa === 0) {
          recusado = acesso;
          continue;
        }
        // sem código não foi o banco: a resposta de quem está na frente dele vira o número dela, e a página não vai inteira ao registro
        const pagina = !error.code && (status === 429 || status >= 500 || /<[a-z!]/i.test(error.message));
        const texto = pagina ? `a nuvem respondeu ${status}` : error.message;
        throw new ErroNuvem(`${funcao}: ${texto}`, pagina || semRede(texto), error.code);
      }
      throw new ErroNuvem(`${funcao}: sem resposta`, true);
    },
    async horaDoServidor() {
      try {
        const r = await comPrazo(10_000, (corte) => fetch(`${id.url}/auth/v1/health`, { headers: { apikey: id.chavePublica }, signal: corte }));
        const data = r.headers.get("date");
        return data ? Math.floor(Date.parse(data) / 1000) : null;
      } catch {
        return null;
      }
    },
  };
}
