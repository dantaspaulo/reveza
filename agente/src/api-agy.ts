// A "API de contas" do agy: não há um endereço HTTP como o da Anthropic — perfil e uso saem do próprio programa,
// com `agy -p "/usage" --output-format json` (agy 1.1.11 ou mais novo). A saída NÃO é um contrato público: o
// parser abaixo é tolerante com a forma (grupos/buckets em listas com nomes diferentes), mas exigente com o
// conteúdo — sem os buckets de 5 horas e da semana, ele falha com erro claro em vez de inventar número.

import { RENOVAR_PASSO_S } from "./config.js";
import type { ApiContas, Janela, Perfil } from "./anthropic.js";
import { ambienteAgy } from "./agycli.js";
import type { Executor } from "./util/executor.js";
import { isoParaEpoch } from "./util/tempo.js";

/** Os buckets do /usage do agy e a janela do Reveza de cada um. */
const BUCKETS: { nome: string; tipo: Janela["tipo"] }[] = [
  { nome: "gemini-5h", tipo: "five_hour" },
  { nome: "gemini-weekly", tipo: "seven_day" },
];

/** O JSON do /usage no meio da saída (o agy pode imprimir linhas a mais em volta): o primeiro objeto balanceado. */
export function extrairJson(saida: string): unknown {
  const ini = saida.indexOf("{");
  if (ini < 0) throw new Error("a saída do `agy -p /usage` não trouxe JSON nenhum");
  let profundidade = 0;
  let texto = false;
  let escape = false;
  for (let i = ini; i < saida.length; i++) {
    const ch = saida[i]!;
    if (texto) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') texto = false;
      continue;
    }
    if (ch === '"') texto = true;
    else if (ch === "{") profundidade++;
    else if (ch === "}" && --profundidade === 0) {
      try {
        return JSON.parse(saida.slice(ini, i + 1));
      } catch {
        throw new Error("a saída do `agy -p /usage` trouxe um JSON ilegível");
      }
    }
  }
  throw new Error("a saída do `agy -p /usage` trouxe um JSON incompleto");
}

/**
 * Todos os objetos que podem ser um bucket, em qualquer nível raso da resposta (grupos com buckets dentro etc.).
 * A forma real do agy 1.5.20 (provada no servidor em 30/11/2026) é `command.data.groups[].buckets[]` — por isso
 * `command` e `data` também são descidos; sem eles os buckets nunca eram achados.
 */
function candidatos(j: unknown, profundidade = 0): Record<string, unknown>[] {
  // a forma real (command.data.groups[].buckets[]) enterra o bucket 6 níveis abaixo da raiz
  if (!j || typeof j !== "object" || profundidade > 8) return [];
  if (Array.isArray(j)) return j.flatMap((x) => candidatos(x, profundidade + 1));
  const o = j as Record<string, unknown>;
  const saida = [o];
  for (const k of ["command", "data", "groups", "grupos", "buckets", "limits", "limites", "usage", "uso", "quotas", "cotas"]) {
    if (k in o) saida.push(...candidatos(o[k], profundidade + 1));
  }
  return saida;
}

/** O nome de um bucket, em qualquer campo que ele use para se identificar. */
function nomeDoBucket(o: Record<string, unknown>): string | null {
  for (const k of ["id", "name", "nome", "group", "grupo", "type", "tipo", "bucket"]) {
    const v = o[k];
    if (typeof v === "string" && v) return v.toLowerCase();
  }
  return null;
}

/** A fração que RESTA (0 a 1) de um bucket; null quando ele não a diz de um jeito conhecido. */
function fracaoRestante(o: Record<string, unknown>): number | null {
  for (const k of ["remaining_fraction", "remainingFraction", "fracao_restante", "remaining"]) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

function resetDoBucket(o: Record<string, unknown>): number | null {
  for (const k of ["resets_at", "reset_at", "reset_time", "resetsAt", "resetEm", "reset"]) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) return v > 1e12 ? Math.floor(v / 1000) : v;
    const iso = isoParaEpoch(typeof v === "string" ? v : null);
    if (iso !== null) return iso;
  }
  return null;
}

/**
 * As janelas (5 horas e semana) da resposta do /usage do agy: % usado = (1 − fração restante) × 100.
 * Sem os dois buckets, ou com fração fora de 0..1, lança erro: número inventado aqui trocaria de conta à toa.
 */
export function janelasDoUsoAgy(j: unknown): Janela[] {
  const todos = candidatos(j);
  const saida: Janela[] = [];
  for (const b of BUCKETS) {
    const achado = todos.find((o) => nomeDoBucket(o) === b.nome);
    if (!achado) throw new Error(`a resposta do /usage do agy não trouxe o bucket ${b.nome} (formato inesperado)`);
    const f = fracaoRestante(achado);
    if (f === null || f < 0 || f > 1) throw new Error(`o bucket ${b.nome} do /usage do agy não trouxe uma fração restante válida (formato inesperado)`);
    saida.push({ tipo: b.tipo, pct: Math.round((1 - f) * 1000) / 10, resetEm: resetDoBucket(achado) });
  }
  return saida;
}

/** O e-mail da conta na resposta do /usage, em qualquer campo raso que o agy use; null quando ele não diz. */
export function emailDoUsoAgy(j: unknown): string | null {
  const fila: unknown[] = [j];
  for (let profundidade = 0; profundidade < 3 && fila.length; profundidade++) {
    const nivel = fila.splice(0);
    for (const x of nivel) {
      if (!x || typeof x !== "object" || Array.isArray(x)) continue;
      const o = x as Record<string, unknown>;
      for (const k of ["email", "emailAddress", "account_email", "accountEmail", "user_email"]) {
        const v = o[k];
        if (typeof v === "string" && v.includes("@")) return v.toLowerCase();
      }
      fila.push(...Object.values(o));
    }
  }
  return null;
}

export class ApiAgy implements ApiContas {
  /**
   * `pasta`: onde o /usage roda (a pasta da conta ativa; na v1 a leitura é a da credencial ativa do agy, ver
   * docs/AGY.md). O `token` dos métodos é o token de acesso da conta, como na ApiAnthropic — aqui ele não é
   * usado, porque quem manda na leitura é a credencial que o próprio agy tem ativa neste computador.
   */
  constructor(
    private exec: Executor,
    private bin: string,
    private pasta: string = "",
  ) {}

  private async usoBruto(): Promise<unknown> {
    const r = await this.exec.rodar([this.bin, "-p", "/usage", "--output-format", "json"], {
      cwd: this.pasta || undefined,
      env: ambienteAgy(this.pasta),
      timeoutMs: RENOVAR_PASSO_S * 1000,
    });
    if (r.codigo !== 0) throw new Error(`o \`agy -p /usage\` falhou (código ${r.codigo})${r.erro ? `: ${r.erro.trim().slice(0, 200)}` : ""}`);
    return extrairJson(r.saida);
  }

  async perfil(_token: string): Promise<{ status: number; perfil?: Perfil }> {
    const j = await this.usoBruto();
    const email = emailDoUsoAgy(j);
    // sem uuid nem organização no agy: a identidade da conta é o e-mail (o Trocador do agy casa por ele)
    return { status: 200, perfil: { accountUuid: null, email, orgUuid: null, org: null, orgTipo: null, tier: null } };
  }

  async uso(_token: string): Promise<{ status: number; janelas?: Janela[] }> {
    const j = await this.usoBruto();
    return { status: 200, janelas: janelasDoUsoAgy(j) };
  }
}
