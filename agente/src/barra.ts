// A conta à vista (0.24.0, itens 15 e 16): o retrato que o app da barra do Mac (agente/barra/RevezaBarra.swift) lê, e o
// comando `reveza barra ligar | desligar | estado`. A barra só lê: nunca troca conta, nunca fala com a nuvem, nunca vê
// login, token ou chave. O retrato vai a ~/.reveza/barra.json (0600) só quando muda, e a cada 5 min como sinal de vida.
// Desligada de fábrica; fora do macOS, nada muda.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { Executor } from "./util/executor.js";
import type { Log } from "./util/log.js";
import { t } from "./i18n.js";

/** Sobe quando o app precisar de um campo novo: o app de antes diz para ligar a barra de novo. */
export const BARRA_FORMATO = 1;
/** O retrato se grava de novo sem mudança depois disto (o app dá o agente como parado com o arquivo mais velho que 12 min). */
export const BARRA_VIDA_S = 300;
export const BARRA_ROTULO = "ai.reveza.barra";

export interface ContaRetrato {
  nome: string;
  situacao: string;
  cincoHoras: number | null;
  semana: number | null;
  renova5h: number | null;
}
export interface AgenteRetrato {
  nome: string;
  conta: string | null;
  projeto: string | null;
}
export interface Retrato {
  formato: number;
  em: number;
  versao: string;
  emUso: ContaRetrato | null;
  contas: ContaRetrato[];
  /** null: sem OpenBot neste computador. */
  agentes: AgenteRetrato[] | null;
  alerta: { texto: string; em: number } | null;
}

export interface FonteRetrato {
  versao: string;
  agora: number;
  contas: { email: string; estado: string; janelas: { tipo: string; pct: number | null; resetEm: number | null }[] }[];
  agentes: { nome: string; pasta: string }[] | null;
  /** O projeto da pasta e a conta da trilha dele (null: a pasta não é de projeto). Só lê. */
  contaDaPasta: (pasta: string) => { projeto: string; conta: string | null } | null;
  alerta: { texto: string; em: number } | null;
}

function janela(c: FonteRetrato["contas"][number], tipo: string, agora: number): { pct: number | null; renova: number | null } {
  const j = c.janelas.find((x) => x.tipo === tipo);
  if (!j || j.pct === null) return { pct: null, renova: null };
  // a janela que já renovou: 0%, como no `reveza status`
  if (j.resetEm && j.resetEm <= agora) return { pct: 0, renova: null };
  return { pct: Math.round(j.pct), renova: j.resetEm ?? null };
}

function conta(c: FonteRetrato["contas"][number], agora: number): ContaRetrato {
  const h5 = janela(c, "five_hour", agora);
  return { nome: String(c.email), situacao: String(c.estado), cincoHoras: h5.pct, semana: janela(c, "seven_day", agora).pct, renova5h: h5.renova };
}

/** O que a barra mostra, tirado só de campos escolhidos um a um (nada da fonte passa inteiro). */
export function retratoDaBarra(f: FonteRetrato): Retrato {
  const contas = f.contas.map((c) => conta(c, f.agora));
  const emUso = contas.find((c) => c.situacao === "ativa") ?? null;
  const agentes =
    f.agentes === null
      ? null
      : f.agentes
          .map((a): AgenteRetrato => {
            let p: { projeto: string; conta: string | null } | null = null;
            try {
              p = f.contaDaPasta(a.pasta);
            } catch {
              p = null;
            }
            return p ? { nome: a.nome, conta: p.conta, projeto: p.projeto } : { nome: a.nome, conta: emUso?.nome ?? null, projeto: null };
          })
          .sort((a, b) => a.nome.localeCompare(b.nome));
  return {
    formato: BARRA_FORMATO,
    em: f.agora,
    versao: f.versao,
    emUso,
    contas,
    agentes,
    alerta: f.alerta ? { texto: f.alerta.texto.slice(0, 200), em: f.alerta.em } : null,
  };
}

/** Grava o retrato só quando muda (ou passou o sinal de vida), inteiro (temporário e rename) e 0600. */
export class GravadorBarra {
  private ultimo: string | null = null;
  private gravadoEm = 0;
  private avisou = false;

  constructor(
    private arquivo: string,
    private log: Log,
  ) {}

  gravar(r: Retrato): boolean {
    const { em, ...resto } = r;
    const chave = JSON.stringify(resto);
    if (chave === this.ultimo && em - this.gravadoEm < BARRA_VIDA_S) return false;
    const tmp = `${this.arquivo}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(r), { mode: 0o600 });
      fs.chmodSync(tmp, 0o600);
      fs.renameSync(tmp, this.arquivo);
    } catch (e) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* a pasta pode nem existir */
      }
      if (!this.avisou) this.log.info(`barra do Mac: não deu para gravar ${this.arquivo} (${(e as Error).message}); tento de novo no próximo ciclo`);
      this.avisou = true;
      return false;
    }
    this.avisou = false;
    this.ultimo = chave;
    this.gravadoEm = em;
    return true;
  }
}

// ------------------------------------------------------------------------------------------------ reveza barra

export interface OpcoesBarra {
  home: string;
  base: string;
  /** O fonte do app (agente/barra/RevezaBarra.swift na pasta do programa). */
  fonte: string;
  exec: Executor;
  uid: number;
  versao: string;
  sistema: "macos" | "linux" | "windows" | NodeJS.Platform;
}

const pastaBarra = (o: OpcoesBarra) => path.join(o.base, "barra");
const pastaApp = (o: OpcoesBarra) => path.join(pastaBarra(o), "RevezaBarra.app");
const binario = (o: OpcoesBarra) => path.join(pastaApp(o), "Contents", "MacOS", "RevezaBarra");
const arquivoVersao = (o: OpcoesBarra) => path.join(pastaBarra(o), "versao");
/** O resumo (sha256) do fonte que o app montado compilou, gravado só depois de ele carregar (revisão 2 da 0.24.0). */
const arquivoFonte = (o: Pick<OpcoesBarra, "base">) => path.join(o.base, "barra", "fonte.sha256");
/** O fonte que vem com o agente instalado: dist/src/barra.js -> agente/barra/RevezaBarra.swift (o mesmo do cli). */
export const FONTE_DA_BARRA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "barra", "RevezaBarra.swift");
function resumoDoFonte(fonte: string): string | null {
  try {
    return createHash("sha256").update(fs.readFileSync(fonte)).digest("hex");
  } catch {
    return null;
  }
}
/** A primeira compilação com AppKit monta o cache de módulos do SDK e passa fácil dos 20 s de fábrica do executor. */
const PRAZO_COMPILAR_MS = 300_000;
const PRAZO_ACHAR_MS = 60_000;
export const plistDaBarra = (home: string) => path.join(home, "Library", "LaunchAgents", `${BARRA_ROTULO}.plist`);

function xml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function infoPlist(versao: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key>
  <string>${BARRA_ROTULO}</string>
  <key>CFBundleName</key>
  <string>Reveza AI</string>
  <key>CFBundleExecutable</key>
  <string>RevezaBarra</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${xml(versao)}</string>
  <key>LSUIElement</key>
  <true/>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
</dict>
</plist>
`;
}

function plistLaunchd(o: OpcoesBarra): string {
  const args = [binario(o), "--arquivo", path.join(o.base, "barra.json")].map((a) => `    <string>${xml(a)}</string>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${BARRA_ROTULO}</string>
  <key>ProgramArguments</key>
  <array>
${args}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
</dict>
</plist>
`;
}

export interface ResultadoBarra {
  ok: boolean;
  texto: string;
}

const soMac = (): ResultadoBarra => ({ ok: false, texto: t("a barra é só no macOS (no terminal, a conta já aparece na linha de status)", "the menu bar is macOS only (in the terminal, the account already shows in the status line)") });

async function descarregar(o: OpcoesBarra): Promise<void> {
  const alvo = `gui/${o.uid}/${BARRA_ROTULO}`;
  const fora = await o.exec.rodar(["launchctl", "bootout", alvo]);
  if (fora.codigo === 0) {
    for (let i = 0; i < 20 && (await o.exec.rodar(["launchctl", "print", alvo])).codigo === 0; i++) await new Promise((r) => setTimeout(r, 250));
  }
}

/**
 * A pasta temporária de uma compilação interrompida de fora (o processo morto sem rodar o `finally`) sobra: some no
 * próximo ligar ou desligar, só a de mais de 10 min (uma compilação em curso, de outro ligar, fica).
 */
function limparCompilacoesVelhas(o: Pick<OpcoesBarra, "base">): void {
  const pasta = path.join(o.base, "barra");
  let nomes: string[] = [];
  try {
    nomes = fs.readdirSync(pasta).filter((n) => n.startsWith(".compilando-"));
  } catch {
    return;
  }
  for (const n of nomes) {
    const p = path.join(pasta, n);
    try {
      if (Date.now() - fs.lstatSync(p).mtimeMs > 10 * 60_000) fs.rmSync(p, { recursive: true, force: true });
    } catch {
      // sumiu no meio: nada a fazer
    }
  }
}

/** Compila o app numa pasta temporária, troca o de antes só com a compilação boa e carrega no launchd do usuário. */
export async function ligarBarra(o: OpcoesBarra): Promise<ResultadoBarra> {
  if (o.sistema !== "macos" && o.sistema !== "darwin") return soMac();
  if (!fs.existsSync(o.fonte)) return { ok: false, texto: t(`o fonte da barra não está em ${o.fonte}`, `the menu bar source is not at ${o.fonte}`) };
  const onde = await o.exec.rodar(["xcrun", "--find", "swiftc"], { timeoutMs: PRAZO_ACHAR_MS });
  const swiftc = onde.codigo === 0 ? onde.saida.trim().split("\n")[0] : "";
  if (!swiftc) {
    return {
      ok: false,
      texto: t(
        "a barra precisa das ferramentas de linha de comando da Apple (o compilador Swift): rode xcode-select --install e depois reveza barra ligar",
        "the menu bar needs Apple's command line tools (the Swift compiler): run xcode-select --install and then reveza barra ligar",
      ),
    };
  }
  fs.mkdirSync(pastaBarra(o), { recursive: true, mode: 0o700 });
  limparCompilacoesVelhas(o);
  const fonteCompilado = resumoDoFonte(o.fonte);
  const tmp = fs.mkdtempSync(path.join(pastaBarra(o), ".compilando-"));
  try {
    const novo = path.join(tmp, "RevezaBarra.app");
    const bin = path.join(novo, "Contents", "MacOS", "RevezaBarra");
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    // `arvore`: o prazo mata também o swift-frontend (quem compila de fato), que órfão seguiria gastando memória
    const r = await o.exec.rodar([swiftc, "-O", "-o", bin, o.fonte, "-framework", "AppKit"], { timeoutMs: PRAZO_COMPILAR_MS, arvore: true });
    if (r.codigo !== 0 || !fs.existsSync(bin)) {
      // o compilador morto pelo prazo sai sem mensagem: dizer o provável motivo, em vez de um erro vazio
      const erro =
        (r.erro || r.saida).trim().split("\n").slice(-5).join("\n") ||
        t(
          `o compilador parou sem mensagem (código ${r.codigo}); se passou de ${PRAZO_COMPILAR_MS / 60_000} min, rode reveza barra ligar de novo`,
          `the compiler stopped with no message (code ${r.codigo}); if it took over ${PRAZO_COMPILAR_MS / 60_000} min, run reveza barra ligar again`,
        );
      return { ok: false, texto: t(`a barra não compilou (a de antes, se havia, ficou):\n${erro}`, `the menu bar did not compile (the previous one, if any, stays):\n${erro}`) };
    }
    fs.chmodSync(bin, 0o755);
    fs.writeFileSync(path.join(novo, "Contents", "Info.plist"), infoPlist(o.versao));
    await descarregar(o);
    fs.rmSync(arquivoFonte(o), { force: true }); // volta só quando o app novo carregar
    fs.rmSync(pastaApp(o), { recursive: true, force: true });
    fs.renameSync(novo, pastaApp(o));
    fs.writeFileSync(arquivoVersao(o), o.versao);
    const pl = plistDaBarra(o.home);
    fs.mkdirSync(path.dirname(pl), { recursive: true });
    fs.writeFileSync(pl, plistLaunchd(o), { mode: 0o644 });
    let b = await o.exec.rodar(["launchctl", "bootstrap", `gui/${o.uid}`, pl]);
    for (let i = 0; i < 4 && b.codigo !== 0; i++) {
      await new Promise((res) => setTimeout(res, 1000));
      b = await o.exec.rodar(["launchctl", "bootstrap", `gui/${o.uid}`, pl]);
    }
    if (b.codigo !== 0) return { ok: false, texto: t(`launchctl bootstrap falhou: ${b.erro.trim() || b.codigo}`, `launchctl bootstrap failed: ${b.erro.trim() || b.codigo}`) };
    if (fonteCompilado) fs.writeFileSync(arquivoFonte(o), fonteCompilado);
    return {
      ok: true,
      texto: t(
        "barra ligada: o ícone mostra a % de 5 h da conta em uso; no menu, as contas, os agentes do OpenBot e a ilha flutuante",
        "menu bar on: the icon shows the 5-hour % of the account in use; in the menu, the accounts, the OpenBot agents and the floating island",
      ),
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Descarrega e tira o plist e o app. O retrato (barra.json) fica: é do agente. */
export async function desligarBarra(o: OpcoesBarra): Promise<ResultadoBarra> {
  if (o.sistema !== "macos" && o.sistema !== "darwin") return soMac();
  if (!fs.existsSync(plistDaBarra(o.home)) && !fs.existsSync(pastaApp(o))) {
    return { ok: true, texto: t("a barra não estava ligada", "the menu bar was not on") };
  }
  await descarregar(o);
  fs.rmSync(plistDaBarra(o.home), { force: true });
  fs.rmSync(pastaApp(o), { recursive: true, force: true });
  fs.rmSync(arquivoVersao(o), { force: true });
  fs.rmSync(arquivoFonte(o), { force: true });
  limparCompilacoesVelhas(o);
  return { ok: true, texto: t("barra desligada", "menu bar off") };
}

export function estadoDaBarra(o: Pick<OpcoesBarra, "home" | "base">): { ligada: boolean; versao: string | null } {
  const ligada = fs.existsSync(plistDaBarra(o.home));
  let versao: string | null = null;
  try {
    versao = fs.readFileSync(path.join(o.base, "barra", "versao"), "utf8").trim() || null;
  } catch {
    versao = null;
  }
  return { ligada, versao };
}

/**
 * Para o doctor: o app da barra só se monta no `reveza barra ligar`, então a correção nele (ou um formato novo do
 * retrato) só chega ligando de novo. Compara o fonte que foi compilado com o instalado agora: outra versão do agente com
 * o mesmo fonte não avisa (revisão 1 da 0.24.0), e o fonte que mudou avisa mesmo com o formato igual (revisão 2). Sem o
 * registro do ligar (não terminou de carregar, ou montada antes dele), também avisa.
 */
export function avisoDaVersaoDaBarra(o: Pick<OpcoesBarra, "home" | "base" | "versao"> & { fonte?: string }): string | null {
  const e = estadoDaBarra(o);
  if (!e.ligada) return null;
  const atual = resumoDoFonte(o.fonte ?? FONTE_DA_BARRA);
  if (!atual) return null; // sem o fonte neste computador não há barra nova a trazer
  let montado: string | null = null;
  try {
    montado = fs.readFileSync(arquivoFonte(o), "utf8").trim();
  } catch {
    montado = null;
  }
  if (montado === atual) return null;
  const quando = e.versao ? t(`montada na ${e.versao}`, `built with ${e.versao}`) : t("montada antes", "built earlier");
  return t(
    `a barra do Mac não está em dia com o agente ${o.versao} (${quando}): rode reveza barra ligar para trazer a nova`,
    `the menu bar is not up to date with agent ${o.versao} (${quando}): run reveza barra ligar to get the new one`,
  );
}
