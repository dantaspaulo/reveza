// Uso dos outros assistentes (0.30.0): a OpenAI pelas sessões do Codex e o Gemini pelas conversas do Antigravity, por
// hora, provedor, modelo e projeto. O do Claude Code segue no contador.ts, com a conta; aqui não há conta (o Reveza não
// sabe qual conta destes provedores respondeu cada hora).
//
// - Codex: `<CODEX_HOME ou ~/.codex>/sessions/**/*.jsonl` e `archived_sessions/*.jsonl`. Cada resposta grava um evento
//   `token_count` com o acumulado da sessão (`total_token_usage.total_tokens`) e o da resposta (`last_token_usage`). O
//   mesmo acumulado aparece repetido: conta só o evento que passa do maior acumulado já contado no arquivo. A entrada
//   inclui o cache: aqui ela vai sem a leitura e sem a escrita de cache, como a do Claude. O modelo e a pasta vêm do
//   `turn_context` mais recente. A sessão arquivada muda de pasta com o mesmo nome: o estado é pelo nome do arquivo, e
//   ela não conta de novo.
// - Antigravity: `<~/.gemini/*>/brain/<conversa>/.system_generated/logs/transcript_full.jsonl` e, no Mac, o mesmo dentro
//   de cada conta do OpenBot (`~/Library/Application Support/OpenBot/provider-accounts/*/`). Cada passo do modelo traz
//   `input_tokens` (já sem o cache), `cache_read_tokens`, `output_tokens` (sem o raciocínio, que o arquivo não traz) e
//   `step_index`, que cresce: conta só o passo acima do maior já contado. O `transcript.jsonl` repete os números: fica
//   de fora.
// - Leitura incremental como a do contador.ts: até que byte leu cada arquivo, a linha pela metade fica para a próxima, o
//   arquivo reescrito menor é relido do começo (o maior já contado segura a repetição).
// - Conteúdo da conversa não é guardado em lugar nenhum, só os números.

import * as fs from "node:fs";
import * as path from "node:path";
import { gravarJson, lerJson } from "../util/arquivos.js";
import { epochParaIso, isoParaEpoch } from "../util/tempo.js";
import type { Caminhos, Sistema } from "../config.js";
import type { LinhaUsoProvedor } from "../nuvem/tipos.js";
import { custoOutro } from "./precos.js";
import { REGISTRO_GRAVAR_S, projetoDe } from "./contador.js";
import type { Pastas } from "./pasta.js";

export type ProvedorOutro = "openai" | "gemini";

export interface LinhaOutro {
  hora: number;
  provedor: ProvedorOutro;
  modelo: string;
  projeto: string;
  pasta?: string;
  msgs: number;
  ent: number;
  sai: number;
  cw: number;
  cl: number;
  usd: number;
}

interface ArquivoOutro {
  /** Até que byte foi lido. */
  pos: number;
  /** O maior acumulado (Codex) ou número de passo (Antigravity) já contado. */
  max: number;
  modelo?: string;
  cwd?: string;
}

interface EstadoOutros {
  formato: 1;
  arquivos: Record<string, ArquivoOutro>;
  horas: Record<string, LinhaOutro>;
  pendentes: string[];
}

export interface LocaisOutros {
  /** Pastas com as sessões do Codex (lidas com as subpastas). */
  codex: string[];
  /** Pastas cujas subpastas têm `brain/` (nivel 1) ou cujas subpastas têm subpastas com `brain/` (nivel 2). */
  antigravity: { raiz: string; nivel: 1 | 2 }[];
}

/** Onde procurar. As contas do OpenBot só existem no Mac. */
export function locaisOutros(c: Pick<Caminhos, "home" | "codex" | "gemini">, sistema: Sistema | NodeJS.Platform): LocaisOutros {
  const mac = sistema === "macos" || sistema === "darwin";
  return {
    codex: [path.join(c.codex, "sessions"), path.join(c.codex, "archived_sessions")],
    antigravity: [
      { raiz: c.gemini, nivel: 1 },
      ...(mac ? [{ raiz: path.join(c.home, "Library", "Application Support", "OpenBot", "provider-accounts"), nivel: 2 as const }] : []),
    ],
  };
}

const ARQUIVO = "outros.json";
const BLOCO = 1 << 20;
const JANELA_S = 400 * 86400;
const CONTAGEM = Buffer.from('"token_count"');
const CONTEXTO = Buffer.from('"turn_context"');
const SAIDA = Buffer.from('"output_tokens"');
const TRANSCRICAO = "transcript_full.jsonl";

export function chaveOutro(l: Pick<LinhaOutro, "hora" | "provedor" | "modelo" | "projeto" | "pasta">): string {
  return `${l.hora}|${l.provedor}|${l.modelo}|${l.projeto}|${l.pasta ?? ""}`;
}

const numero = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

function pastasDe(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((n) => n.isDirectory())
      .map((n) => path.join(dir, n.name));
  } catch {
    return [];
  }
}

export class ContadorOutros {
  e: EstadoOutros;
  completo = false;
  private pend = new Set<string>();
  private gravadoEm: number | null = null;
  private fatiaDesde = 0;
  /** Quanto tempo de leitura seguida antes de ceder a vez (ms). */
  fatiaMs = 50;

  constructor(
    private dir: string,
    private locais: LocaisOutros,
    private agora: () => number = () => Math.floor(Date.now() / 1000),
    private pastas: Pick<Pastas, "de"> | null = null,
  ) {
    const lido = lerJson<Partial<EstadoOutros>>(path.join(dir, ARQUIVO));
    this.e = { formato: 1, arquivos: lido?.arquivos ?? {}, horas: lido?.horas ?? {}, pendentes: lido?.pendentes ?? [] };
    this.pend = new Set(this.e.pendentes);
  }

  // ------------------------------------------------------------------------------------------------ persistência

  salvar(): void {
    this.podar();
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    this.e.pendentes = [...this.pend];
    gravarJson(path.join(this.dir, ARQUIVO), this.e, 0o600);
    this.gravadoEm = this.agora();
  }

  /** Como o contador.ts: no máximo a cada REGISTRO_GRAVAR_S (uma queda no meio relê de onde o arquivo parou). */
  salvarNoRitmo(): boolean {
    if (this.gravadoEm !== null) {
      const passou = this.agora() - this.gravadoEm;
      if (passou >= 0 && passou < REGISTRO_GRAVAR_S) return false;
    }
    this.salvar();
    return true;
  }

  /** A nuvem guarda 400 dias: o que passou disso sai daqui também. */
  private podar(): void {
    const corte = this.agora() - JANELA_S;
    for (const [k, h] of Object.entries(this.e.horas)) {
      if (h.hora >= corte) continue;
      delete this.e.horas[k];
      this.pend.delete(k);
    }
  }

  // ------------------------------------------------------------------------------------------------ leitura

  private *jsonl(dir: string): Generator<string> {
    let nomes: fs.Dirent[];
    try {
      nomes = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of nomes) {
      const c = path.join(dir, n.name);
      if (n.isDirectory()) yield* this.jsonl(c);
      else if (n.isFile() && n.name.endsWith(".jsonl")) yield c;
    }
  }

  /** Cada arquivo com o provedor e a chave do estado dele. */
  private *arquivos(): Generator<[ProvedorOutro, string, string]> {
    for (const d of this.locais.codex) for (const c of this.jsonl(d)) yield ["openai", `codex:${path.basename(c)}`, c];
    for (const { raiz, nivel } of this.locais.antigravity) {
      const bases = nivel === 1 ? pastasDe(raiz) : pastasDe(raiz).flatMap(pastasDe);
      for (const base of bases) {
        for (const conversa of pastasDe(path.join(base, "brain"))) {
          const c = path.join(conversa, ".system_generated", "logs", TRANSCRICAO);
          yield ["gemini", `gemini:${c}`, c];
        }
      }
    }
  }

  /** Lê o que é novo. Para no orçamento e continua de onde parou na próxima; cede a vez a cada fatia de ~50 ms. */
  async varrer(orcamentoMs?: number): Promise<boolean> {
    const inicio = Date.now();
    this.fatiaDesde = Date.now();
    const fila: [number, ProvedorOutro, string, string][] = [];
    const vistos = new Set<string>();
    for (const [provedor, chave, c] of this.arquivos()) {
      // a mesma sessão em duas pastas ao mesmo tempo (arquivada no meio da volta): uma vez só
      if (vistos.has(chave)) continue;
      let st: fs.Stats;
      try {
        st = fs.statSync(c);
      } catch {
        continue;
      }
      if (!st.isFile()) continue;
      vistos.add(chave);
      const a = (this.e.arquivos[chave] ??= { pos: 0, max: -1 });
      if (st.size < a.pos) a.pos = 0; // reescrito menor: relê do começo (o maior já contado segura a repetição)
      if (st.size > a.pos) fila.push([st.mtimeMs, provedor, chave, c]);
    }
    fila.sort((a, b) => a[0] - b[0]);
    let mudou = false;
    for (const [, provedor, chave, caminho] of fila) {
      if (orcamentoMs && Date.now() - inicio > orcamentoMs) {
        if (mudou) this.salvarNoRitmo();
        return false;
      }
      await this.ler(provedor, chave, caminho);
      mudou = true;
    }
    if (mudou) this.salvarNoRitmo();
    this.completo = true;
    return true;
  }

  private async ceder(): Promise<void> {
    if (Date.now() - this.fatiaDesde < this.fatiaMs) return;
    await new Promise((r) => setImmediate(r));
    this.fatiaDesde = Date.now();
  }

  private async ler(provedor: ProvedorOutro, chave: string, caminho: string): Promise<void> {
    const a = this.e.arquivos[chave]!;
    let pos = a.pos;
    let fd: number;
    try {
      fd = fs.openSync(caminho, "r");
    } catch {
      return;
    }
    try {
      let resto = Buffer.alloc(0);
      let lidoAte = pos;
      const buf = Buffer.alloc(BLOCO);
      for (;;) {
        const n = fs.readSync(fd, buf, 0, BLOCO, pos);
        if (n <= 0) break;
        pos += n;
        let dados = resto.length ? Buffer.concat([resto, buf.subarray(0, n)]) : Buffer.from(buf.subarray(0, n));
        let inicio = 0;
        for (;;) {
          const fim = dados.indexOf(10, inicio);
          if (fim < 0) break;
          const linha = dados.subarray(inicio, fim);
          lidoAte += fim + 1 - inicio;
          inicio = fim + 1;
          const serve = provedor === "openai" ? linha.indexOf(CONTAGEM) >= 0 || linha.indexOf(CONTEXTO) >= 0 : linha.indexOf(SAIDA) >= 0;
          if (!serve) continue;
          let d: unknown;
          try {
            d = JSON.parse(linha.toString("utf8"));
          } catch {
            continue;
          }
          if (!d || typeof d !== "object") continue;
          if (provedor === "openai") this.codex(d as Record<string, unknown>, a);
          else this.antigravity(d as Record<string, unknown>, a);
        }
        resto = dados.subarray(inicio);
        dados = Buffer.alloc(0);
        await this.ceder();
      }
      a.pos = lidoAte;
    } finally {
      fs.closeSync(fd);
    }
  }

  private codex(d: Record<string, unknown>, a: ArquivoOutro): void {
    const p = (d.payload ?? {}) as Record<string, unknown>;
    if (d.type === "turn_context") {
      if (typeof p.model === "string" && p.model.trim()) a.modelo = p.model.trim().slice(0, 80);
      if (typeof p.cwd === "string" && p.cwd) a.cwd = p.cwd;
      return;
    }
    if (d.type !== "event_msg" || p.type !== "token_count") return;
    const info = p.info as Record<string, unknown> | null | undefined;
    if (!info || typeof info !== "object") return;
    const total = (info.total_token_usage as Record<string, unknown> | undefined)?.total_tokens;
    const u = info.last_token_usage as Record<string, unknown> | undefined;
    if (typeof total !== "number" || !Number.isFinite(total) || !u || typeof u !== "object") return;
    if (total <= a.max) return;
    a.max = total;
    const entrada = numero(u.input_tokens);
    const cl = numero(u.cached_input_tokens);
    const cw = numero(u.cache_write_input_tokens);
    const t = { ent: Math.max(0, entrada - cl - cw), cl, cw, sai: numero(u.output_tokens) };
    this.somar("openai", a.modelo ?? "desconhecido", a.cwd, d.timestamp, t);
  }

  private antigravity(d: Record<string, unknown>, a: ArquivoOutro): void {
    const passo = d.step_index;
    if (typeof d.model === "string" && d.model.trim()) a.modelo = d.model.trim().slice(0, 80);
    // sem o número do passo não dá para saber se já contou: fica de fora (nunca em dobro)
    if (typeof passo !== "number" || !Number.isFinite(passo) || passo <= a.max) return;
    a.max = passo;
    const t = { ent: numero(d.input_tokens), cl: numero(d.cache_read_tokens), cw: 0, sai: numero(d.output_tokens) };
    this.somar("gemini", a.modelo ?? "desconhecido", undefined, d.created_at, t);
  }

  private somar(provedor: ProvedorOutro, modelo: string, cwd: string | undefined, quando: unknown, t: { ent: number; cl: number; cw: number; sai: number }): void {
    if (t.ent + t.cl + t.cw + t.sai === 0) return;
    const ts = isoParaEpoch(quando) ?? this.agora();
    const hora = ts - (ts % 3600);
    const projeto = projetoDe(cwd);
    const pasta = this.pastas && cwd ? this.pastas.de(cwd) : "";
    const k = chaveOutro({ hora, provedor, modelo, projeto, pasta });
    const h = (this.e.horas[k] ??= { hora, provedor, modelo, projeto, ...(pasta ? { pasta } : {}), msgs: 0, ent: 0, sai: 0, cw: 0, cl: 0, usd: 0 });
    h.msgs += 1;
    h.ent += t.ent;
    h.sai += t.sai;
    h.cw += t.cw;
    h.cl += t.cl;
    h.usd += custoOutro(provedor, modelo, t).usd;
    this.pend.add(k);
  }

  // ------------------------------------------------------------------------------------------------ nuvem

  /** As horas que mudaram desde o último envio, com o total delas (reenviar não soma). */
  paraNuvem(max = 500): { linhas: LinhaUsoProvedor[]; chaves: string[] } {
    const corte = this.agora() - JANELA_S;
    const linhas: LinhaUsoProvedor[] = [];
    const chaves: string[] = [];
    for (const k of this.pend) {
      const h = this.e.horas[k];
      if (!h || h.hora < corte) {
        this.pend.delete(k);
        continue;
      }
      linhas.push({
        hora: epochParaIso(h.hora),
        provedor: h.provedor,
        projeto: h.projeto,
        pasta: h.pasta ?? "",
        modelo: h.modelo,
        respostas: h.msgs,
        entrada: h.ent,
        saida: h.sai,
        cache_escrita: h.cw,
        cache_leitura: h.cl,
        usd: Math.round(h.usd * 10_000) / 10_000,
      });
      chaves.push(k);
      if (linhas.length >= max) break;
    }
    return { linhas, chaves };
  }

  confirmarEnvio(chaves: string[]): void {
    for (const k of chaves) this.pend.delete(k);
  }

  get pendentes(): number {
    return this.pend.size;
  }
}
