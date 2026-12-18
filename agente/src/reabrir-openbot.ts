// O OpenBot volta ligado ao lançador depois do reinício do Mac (0.29.0, opção `reveza openbot ligar`, só no macOS).
//
// O OpenBot só usa o lançador do Reveza (~/.reveza/lancador/claude) se o próprio processo dele tiver a chave
// OPENBOT_CLAUDE_PATH no ambiente quando abre: ele lê process.env e não guarda ajuste. A chave vem do `launchctl setenv`,
// que não dura entre reinícios, e o OpenBot abre pelos itens de início antes de quem a põe (medido em todos os
// reinícios observados). Sem o lançador, os projetos separados deixam de valer nas conversas dele, calados.
//
// Com a opção ligada, o agente, desde a primeira coisa que faz ao subir:
// 1. põe a chave no launchd quando falta ou difere (o OpenBot que abrir depois já nasce com ela);
// 2. se o OpenBot está aberto sem a chave e ainda não começou nada (aberto há 5 min ou menos, Mac ligado há 10 min ou
//    menos, nenhuma conversa rodando, nenhum evento no banco dele desde que abriu, tudo de novo 3 s depois), cria a
//    marca deste boot (a mesma que outro roteiro de reabertura pode respeitar), fecha com SIGTERM, espera até 60 s sem
//    forçar e abre de novo com a chave;
// 3. nos outros casos só avisa, uma vez por boot e processo: fechar um OpenBot que já trabalha cortaria rodadas.
// Regra central: nunca fechar um OpenBot que pode estar trabalhando, nem duas vezes no mesmo boot. Na dúvida, não fecha.
//
// O ambiente do processo tem segredos: dele só sai sim ou não para a chave, nunca o texto (nem em log, nem em erro).

import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Sistema } from "./config.js";
import { t } from "./i18n.js";
import { gravarAtomico } from "./util/arquivos.js";
import type { Executor } from "./util/executor.js";

export const OPENBOT_CHAVE = "OPENBOT_CLAUDE_PATH";
export const OPENBOT_APP_ID = "app.openbot.desktop";
/** Fechar cedo só com o OpenBot aberto há até isto (s). */
export const CEDO_ATE_S = 300;
/** ... e com o Mac ligado há até isto (s): é a corrida do boot, e não um OpenBot reaberto à mão mais tarde. */
export const BOOT_ATE_S = 600;
/** Evento do banco até isto antes da abertura (s) conta como desta vida (a hora da abertura vem do ps, em segundos). */
export const FOLGA_EVENTO_S = 5;
/** Entre as duas conferências (ms). */
export const SEGUNDA_CONFERENCIA_MS = 3000;
export const ESPERA_FECHAR_S = 60;
export const ESPERA_ABRIR_S = 60;
/** Fechamos e ele não voltou: até isto depois de pedir para fechar (s), o agente abre de novo. */
export const RETOMAR_ATE_S = 600;

export interface ProcessoOpenBot {
  pid: number;
  /** Há quanto tempo o processo abriu (s), pelo `ps -o etime`. */
  idadeS: number;
}

/** O último evento do banco do OpenBot (fora da importação de histórico): a sequência e a hora (s). */
export interface UltimoEvento {
  sequencia: number;
  em: number;
}

/** O Mac de verdade (MacReal) ou o de mentira dos testes. null em qualquer leitura quer dizer "não deu para ler". */
export interface MacOpenBot {
  agora(): number;
  uptimeS(): number;
  esperar(ms: number): Promise<void>;
  /** Os 8 primeiros caracteres do kern.bootsessionuuid, em minúsculas (o kern.boottime anda quando o relógio é acertado). */
  boot(): Promise<string | null>;
  lancadorOk(): boolean;
  chaveLaunchd(): Promise<string | null>;
  definirChave(): Promise<boolean>;
  processo(): Promise<ProcessoOpenBot | null>;
  chaveNoProcesso(pid: number): Promise<"igual" | "outra" | "sem" | null>;
  /** Processos abaixo do OpenBot fora do app (conversas, servidores de ferramentas), tirando o caffeinate. */
  filhosTrabalhando(pid: number): Promise<number | null>;
  ultimoEvento(): Promise<UltimoEvento | null>;
  fechar(pid: number): boolean;
  abrir(): Promise<boolean>;
}

export interface OpcoesReabrir {
  /** ~/.reveza */
  base: string;
  lancador: string;
  versao: string;
  sistema: Sistema;
  sombra: boolean;
  mac: MacOpenBot;
  avisar: (tipo: "info" | "aviso" | "erro", texto: string) => void;
  log?: (texto: string) => void;
}

const pastaDe = (base: string) => path.join(base, "openbot");
const arquivoOpcao = (base: string) => path.join(pastaDe(base), "reabrir.json");
const arquivoFase = (base: string) => path.join(pastaDe(base), "fase.json");
const arquivoAviso = (base: string) => path.join(pastaDe(base), "aviso.json");
const arquivoMarca = (base: string, boot: string) => path.join(pastaDe(base), `cedo-${boot}`);

// ------------------------------------------------------------------------------------------------ a opção

/** A opção: null sem o arquivo; arquivo ilegível vale desligado (quem lê a opção de fora também não deve fechar nesse caso). */
export function lerOpcao(base: string): { ligado: boolean; versao: string | null } | null {
  let texto: string;
  try {
    texto = fs.readFileSync(arquivoOpcao(base), "utf8");
  } catch {
    return null;
  }
  try {
    const j = JSON.parse(texto) as { ligado?: unknown; versao?: unknown } | null;
    return { ligado: j?.ligado === true, versao: typeof j?.versao === "string" ? j.versao : null };
  } catch {
    return { ligado: false, versao: null };
  }
}

/** Liga ou desliga: o arquivo inteiro de uma vez (temporário e troca de nome), com a versão do agente. */
export function gravarOpcao(base: string, ligado: boolean, versao: string): void {
  gravarAtomico(arquivoOpcao(base), JSON.stringify({ ligado, versao }) + "\n", 0o644);
}

// ------------------------------------------------------------------------------------------------ leituras puras

export function codigoDoBoot(saida: string): string | null {
  const m = /^([0-9A-Fa-f]{8})-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/m.exec(saida.trim());
  return m ? m[1]!.toLowerCase() : null;
}

/** O `etime` do ps ([[dd-]hh:]mm:ss) em segundos. */
export function segundosDoEtime(s: string): number | null {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(s.trim());
  if (!m) return null;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

/** O processo principal do OpenBot na saída de `ps -x -o pid=,etime=,comm=` (o comm do macOS traz o caminho inteiro). */
export function processoDoPs(saida: string, executaveis: string[]): ProcessoOpenBot | null {
  for (const linha of saida.split("\n")) {
    const m = /^\s*(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(linha);
    if (!m || !executaveis.includes(m[3]!)) continue;
    const idadeS = segundosDoEtime(m[2]!);
    if (idadeS !== null) return { pid: Number(m[1]), idadeS };
  }
  return null;
}

/**
 * Quantos processos abaixo de `pid` (filhos, netos...) estão fora do app, tirando o /usr/bin/caffeinate, na saída de
 * `ps -x -o pid=,ppid=,comm=`. Conversa do assistente, servidor de ferramentas, interpretador de outro agente: tudo
 * conta como "pode estar trabalhando".
 */
export function filhosFora(saida: string, pid: number, app: string): number {
  const filhos = new Map<number, number[]>();
  const comando = new Map<number, string>();
  for (const linha of saida.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(linha);
    if (!m) continue;
    const p = Number(m[1]);
    const pp = Number(m[2]);
    comando.set(p, m[3]!);
    if (p === pp) continue;
    const l = filhos.get(pp);
    if (l) l.push(p);
    else filhos.set(pp, [p]);
  }
  const dentro = app.endsWith("/") ? app : app + "/";
  let n = 0;
  const vistos = new Set<number>();
  const fila = [...(filhos.get(pid) ?? [])];
  while (fila.length) {
    const p = fila.shift()!;
    if (vistos.has(p)) continue;
    vistos.add(p);
    const c = comando.get(p) ?? "";
    if (!c.startsWith(dentro) && c !== "/usr/bin/caffeinate") n++;
    fila.push(...(filhos.get(p) ?? []));
  }
  return n;
}

/** Só sim ou não para a chave, na saída de `ps eww -o command= -p <pid>`. O texto nunca sai daqui. */
export function chaveDoAmbiente(saida: string, lancador: string): "igual" | "outra" | "sem" {
  // o caminho pode ter espaço (pasta pessoal "Nome Sobrenome"): compara o trecho inteiro, entre espaços ou pontas
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(?:^|\\s)${OPENBOT_CHAVE}=${esc(lancador)}(?:\\s|$)`).test(saida)) return "igual";
  return new RegExp(`(?:^|\\s)${OPENBOT_CHAVE}=`).test(saida) ? "outra" : "sem";
}

/** A linha `sequencia|hora ISO` da consulta do último evento; vazia (banco sem eventos) vale sequência 0. */
export function eventoDoBanco(saida: string): UltimoEvento | null {
  const linha = saida.trim().split("\n")[0] ?? "";
  if (!linha) return { sequencia: 0, em: 0 };
  const m = /^(\d+)\|(.+)$/.exec(linha);
  const em = m ? Date.parse(m[2]!) : NaN;
  return m && Number.isFinite(em) ? { sequencia: Number(m[1]), em: em / 1000 } : null;
}

// ------------------------------------------------------------------------------------------------ o passo

interface Fase {
  boot: string;
  pid: number;
  fase: "fechando" | "nao_fechou" | "abrindo" | "feito";
  em: number;
}

function lerFase(base: string): Fase | null {
  try {
    const j = JSON.parse(fs.readFileSync(arquivoFase(base), "utf8")) as Fase;
    return j && typeof j.boot === "string" && typeof j.em === "number" ? j : null;
  } catch {
    return null;
  }
}

function gravarFase(base: string, f: Fase): void {
  gravarAtomico(arquivoFase(base), JSON.stringify(f) + "\n", 0o600);
}

/** Avisa uma vez por chave (boot e processo): a última dada fica no disco, e o agente religado não repete. */
function avisarUmaVez(o: OpcoesReabrir, chave: string, tipo: "aviso" | "erro", texto: string): void {
  try {
    const j = JSON.parse(fs.readFileSync(arquivoAviso(o.base), "utf8")) as { chave?: string };
    if (j.chave === chave) return;
  } catch {
    // sem aviso anterior
  }
  try {
    gravarAtomico(arquivoAviso(o.base), JSON.stringify({ chave }) + "\n", 0o600);
  } catch {
    // sem disco: avisa assim mesmo
  }
  o.avisar(tipo, texto);
}

const textoSemChave = (motivo: string) =>
  t(
    `O OpenBot deste computador abriu sem a ligação com o lançador do Reveza (${motivo}). Até ele ser fechado e aberto de novo, as conversas dele não seguem os projetos separados. Feche e abra o OpenBot numa hora em que nenhum agente esteja trabalhando.`,
    `This computer's OpenBot opened without the link to the Reveza launcher (${motivo}). Until it is closed and opened again, its conversations do not follow the separate projects. Close and open OpenBot at a time when no agent is working.`,
  );

/** Por que não dá para fechar agora (null: dá). Lê tudo de novo a cada chamada. */
async function motivoParaNaoFechar(mac: MacOpenBot, pid: number, antes?: UltimoEvento): Promise<{ motivo: string | null; evento?: UltimoEvento }> {
  const p = await mac.processo();
  if (!p || p.pid !== pid) return { motivo: t("o OpenBot mudou durante a conferência", "OpenBot changed during the check") };
  if (p.idadeS > CEDO_ATE_S) return { motivo: t("ele está aberto há mais de 5 minutos", "it has been open for over 5 minutes") };
  if (mac.uptimeS() > BOOT_ATE_S) return { motivo: t("o Mac está ligado há mais de 10 minutos", "the Mac has been on for over 10 minutes") };
  const chave = await mac.chaveNoProcesso(pid);
  if (chave === "igual") return { motivo: t("ele já está com a chave", "it already has the key") };
  if (chave === null) return { motivo: t("sem leitura do ambiente dele", "its environment could not be read") };
  const filhos = await mac.filhosTrabalhando(pid);
  if (filhos === null) return { motivo: t("sem leitura dos processos dele", "its processes could not be read") };
  if (filhos > 0) return { motivo: t("ele já tem conversas rodando", "it already has conversations running") };
  const ev = await mac.ultimoEvento();
  if (!ev) return { motivo: t("sem leitura do banco dele", "its database could not be read") };
  const abriu = mac.agora() - p.idadeS;
  if (ev.em >= abriu - FOLGA_EVENTO_S) return { motivo: t("ele já começou a trabalhar", "it has already started working") };
  if (antes && ev.sequencia !== antes.sequencia) return { motivo: t("ele já começou a trabalhar", "it has already started working") };
  return { motivo: null, evento: ev };
}

/** Espera o processo `pid` sair, até `prazoS`. true: saiu. */
async function esperarSair(mac: MacOpenBot, pid: number, prazoS: number): Promise<boolean> {
  const fim = mac.agora() + prazoS;
  for (;;) {
    const p = await mac.processo();
    if (!p || p.pid !== pid) return true;
    if (mac.agora() >= fim) return false;
    await mac.esperar(1000);
  }
}

/** Abre o OpenBot e espera o processo novo, até `prazoS`; confere a chave dele. */
async function abrirEConferir(o: OpcoesReabrir, f: Fase): Promise<string> {
  const mac = o.mac;
  gravarFase(o.base, { ...f, fase: "abrindo", em: f.em });
  const pediu = await mac.abrir();
  const fim = mac.agora() + ESPERA_ABRIR_S;
  let novo: ProcessoOpenBot | null = null;
  while (pediu) {
    novo = await mac.processo();
    if (novo || mac.agora() >= fim) break;
    await mac.esperar(1000);
  }
  if (!novo) {
    // fica "abrindo": o próximo passo (ou o próximo agente) tenta de novo dentro do prazo
    o.avisar("erro", t("Fechei o OpenBot para ligá-lo ao lançador do Reveza, mas ele não abriu de novo. Abra o OpenBot.", "I closed OpenBot to link it to the Reveza launcher, but it did not open again. Open OpenBot."));
    return "pedi para abrir e o OpenBot não abriu";
  }
  gravarFase(o.base, { ...f, pid: novo.pid, fase: "feito" });
  const chave = await mac.chaveNoProcesso(novo.pid);
  if (chave === "igual") {
    o.avisar("info", t("O OpenBot tinha aberto sem a ligação com o lançador do Reveza, antes de começar a trabalhar. Fechei e abri de novo, já ligado.", "OpenBot had opened without the link to the Reveza launcher, before it started working. I closed it and opened it again, now linked."));
    return "reabri o OpenBot com a chave";
  }
  o.avisar("erro", t("Reabri o OpenBot para ligá-lo ao lançador do Reveza, mas ele voltou sem a chave. Rode reveza doctor neste computador.", "I reopened OpenBot to link it to the Reveza launcher, but it came back without the key. Run reveza doctor on this computer."));
  return "reabri, mas o OpenBot voltou sem a chave";
}

/**
 * Um passo: põe a chave no launchd, retoma o que um passo anterior deixou no meio e, se cabe, fecha e reabre o OpenBot
 * uma vez. Devolve o que fez (para o log). Nunca lança: qualquer falha vale "não fecha".
 */
export async function passoReabrir(o: OpcoesReabrir): Promise<string> {
  try {
    return await passo(o);
  } catch (e) {
    return `parei sem fechar nada: ${(e as Error).message}`;
  }
}

async function passo(o: OpcoesReabrir): Promise<string> {
  if (o.sistema !== "macos") return "fora do macOS: nada a fazer";
  if (o.sombra) return "modo sombra: nada a fazer";
  if (!lerOpcao(o.base)?.ligado) return "opção desligada";
  const mac = o.mac;
  if (!mac.lancadorOk()) {
    avisarUmaVez(o, "sem-lancador", "erro", t("A reabertura do OpenBot está ligada, mas o lançador do Reveza não está neste computador: rode o instalador com --atualizar.", "OpenBot reopening is on, but the Reveza launcher is not on this computer: run the installer with --atualizar."));
    return "sem o lançador: nada a fazer";
  }
  if ((await mac.chaveLaunchd()) !== o.lancador) {
    const ok = await mac.definirChave();
    o.log?.(ok ? "pus a chave do lançador no launchd" : "não consegui pôr a chave do lançador no launchd");
  }
  const boot = await mac.boot();
  const p = await mac.processo();

  // um passo anterior (deste agente ou de um que caiu) fechou e não chegou a ver o OpenBot de volta
  const f = lerFase(o.base);
  if (f && boot && f.boot === boot && f.fase !== "feito" && mac.agora() - f.em <= RETOMAR_ATE_S) {
    if (!p) return abrirEConferir(o, f);
    if (p.pid !== f.pid) gravarFase(o.base, { ...f, pid: p.pid, fase: "feito" });
    else return "pedi para o OpenBot fechar e ele ainda não fechou";
  }

  if (!p) return "OpenBot fechado: a chave já está no launchd";
  const chave = await mac.chaveNoProcesso(p.pid);
  if (chave === "igual") return "o OpenBot está com a chave";
  if (chave === null) return "sem leitura do ambiente do OpenBot";
  const quem = `${boot ?? "sem-boot"}-${p.pid}`;
  if (!boot) {
    avisarUmaVez(o, quem, "aviso", textoSemChave(t("sem o código do boot", "without the boot code")));
    return "sem o código do boot: não fecho";
  }
  const marca = arquivoMarca(o.base, boot);
  if (fs.existsSync(marca)) {
    // outro (outro roteiro de reabertura, ou este agente num passo anterior) já fechou neste boot: nunca duas vezes
    avisarUmaVez(o, quem, "aviso", textoSemChave(t("ele já foi reaberto uma vez neste boot", "it was already reopened once in this boot")));
    return "a marca deste boot já existe: outro fecha, eu só confiro";
  }

  const c1 = await motivoParaNaoFechar(mac, p.pid);
  if (c1.motivo) {
    avisarUmaVez(o, quem, "aviso", textoSemChave(c1.motivo));
    return `não fecho: ${c1.motivo}`;
  }
  await mac.esperar(SEGUNDA_CONFERENCIA_MS);
  const c2 = await motivoParaNaoFechar(mac, p.pid, c1.evento);
  if (c2.motivo) {
    avisarUmaVez(o, quem, "aviso", textoSemChave(c2.motivo));
    return `não fecho: ${c2.motivo}`;
  }

  // a marca é o "uma vez por boot" dos dois roteiros: quem cria fecha
  try {
    fs.mkdirSync(pastaDe(o.base), { recursive: true, mode: 0o700 });
    const fd = fs.openSync(marca, "wx", 0o644);
    try {
      fs.writeSync(fd, `reveza ${o.versao} ${new Date(mac.agora() * 1000).toISOString()}\n`);
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return "a marca deste boot já existe: outro fecha, eu só confiro";
    avisarUmaVez(o, quem, "erro", t(`Não criei a marca da reabertura do OpenBot (${(e as NodeJS.ErrnoException).code ?? "erro"}), e por isso não o fechei.`, `I could not create the OpenBot reopening mark (${(e as NodeJS.ErrnoException).code ?? "error"}), so I did not close it.`));
    return "não criei a marca: não fecho";
  }

  const fase: Fase = { boot, pid: p.pid, fase: "fechando", em: mac.agora() };
  gravarFase(o.base, fase);
  o.log?.(`o OpenBot (${p.pid}) abriu há ${p.idadeS} s sem a chave do lançador e não começou nada: fecho e abro de novo`);
  if (!mac.fechar(p.pid) || !(await esperarSair(mac, p.pid, ESPERA_FECHAR_S))) {
    gravarFase(o.base, { ...fase, fase: "nao_fechou" });
    o.avisar("erro", t(`Pedi ao OpenBot para fechar, para ligá-lo ao lançador do Reveza, e ele não fechou em ${ESPERA_FECHAR_S} s. Nada foi forçado; se ele fechar nos próximos minutos, abro de novo.`, `I asked OpenBot to close, to link it to the Reveza launcher, and it did not close within ${ESPERA_FECHAR_S} s. Nothing was forced; if it closes in the next few minutes, I open it again.`));
    return "o OpenBot não fechou: nada forçado";
  }
  return abrirEConferir(o, fase);
}

// ------------------------------------------------------------------------------------------------ o comando e o doctor

export type OpcoesComandoOpenbot = Pick<OpcoesReabrir, "base" | "lancador" | "versao" | "sistema"> & {
  mac: Pick<MacOpenBot, "lancadorOk" | "chaveLaunchd" | "definirChave" | "processo" | "chaveNoProcesso">;
};

export interface EstadoChaveOpenBot {
  ligado: boolean;
  /** a chave no OpenBot aberto agora (null: sem leitura do ambiente dele) */
  chave: "igual" | "outra" | "sem" | null;
}

/** A chave do OpenBot aberto agora: null com ele fechado. Só lê. */
async function chaveDoAberto(mac: OpcoesComandoOpenbot["mac"]): Promise<{ chave: EstadoChaveOpenBot["chave"] } | null> {
  const p = await mac.processo();
  return p ? { chave: await mac.chaveNoProcesso(p.pid) } : null;
}

/**
 * Para o doctor: null quando não há o que mostrar (fora do macOS; a opção nunca ligada e o launchd sem o lançador, ou
 * seja, quem não usa a separação no OpenBot; o OpenBot fechado). Só lê.
 */
export async function estadoDaChaveNoOpenBot(o: OpcoesComandoOpenbot): Promise<EstadoChaveOpenBot | null> {
  if (o.sistema !== "macos") return null;
  const ligado = lerOpcao(o.base)?.ligado === true;
  if (!ligado && (await o.mac.chaveLaunchd()) !== o.lancador) return null;
  const aberto = await chaveDoAberto(o.mac);
  return aberto ? { ligado, chave: aberto.chave } : null;
}

/**
 * reveza openbot ligar | desligar | estado. Ligar grava a opção e põe a chave no launchd (o OpenBot que abrir depois já
 * nasce com ela); nunca fecha nada: quem fecha é o agente, e só logo depois de o Mac ligar. Desligar não tira a chave do
 * launchd (outro programa pode tê-la posto; ela some no próximo reinício). Estado só lê.
 */
export async function comandoOpenbot(acao: string | undefined, o: OpcoesComandoOpenbot): Promise<{ codigo: number; texto: string }> {
  const a = acao ?? "estado";
  if (a === "ligar") {
    if (o.sistema !== "macos") return { codigo: 1, texto: t("a reabertura do OpenBot é só do macOS", "OpenBot reopening is macOS only") };
    if (!o.mac.lancadorOk())
      return {
        codigo: 1,
        texto: t("o lançador do Reveza não está neste computador: rode o instalador com --atualizar e ligue de novo", "the Reveza launcher is not on this computer: run the installer with --atualizar and turn it on again"),
      };
    gravarOpcao(o.base, true, o.versao);
    if ((await o.mac.chaveLaunchd()) !== o.lancador) await o.mac.definirChave();
    const texto = t(
      "reabertura do OpenBot ligada: depois de cada reinício do Mac, o Reveza liga o OpenBot ao lançador, e só o fecha e abre de novo se ele ainda não começou a trabalhar.",
      "OpenBot reopening on: after each Mac restart, Reveza links OpenBot to the launcher, and only closes and reopens it if it has not started working yet.",
    );
    const aberto = await chaveDoAberto(o.mac);
    if (aberto && aberto.chave !== "igual")
      return {
        codigo: 0,
        texto: `${texto} ${t("O OpenBot aberto agora está sem a ligação: feche e abra o OpenBot numa hora em que nenhum agente esteja trabalhando.", "The OpenBot open right now is not linked: close and open OpenBot at a time when no agent is working.")}`,
      };
    return { codigo: 0, texto };
  }
  if (a === "desligar") {
    gravarOpcao(o.base, false, o.versao);
    return {
      codigo: 0,
      texto: t(
        "reabertura do OpenBot desligada. A ligação que já está no sistema fica até o Mac reiniciar, e o OpenBot aberto não muda.",
        "OpenBot reopening off. The link already in the system stays until the Mac restarts, and the open OpenBot does not change.",
      ),
    };
  }
  if (a === "estado") {
    const ligado = lerOpcao(o.base)?.ligado === true;
    let texto = ligado
      ? t("reabertura do OpenBot ligada", "OpenBot reopening on")
      : t("reabertura do OpenBot desligada (para ligar: reveza openbot ligar, só no macOS)", "OpenBot reopening off (to turn on: reveza openbot ligar, macOS only)");
    if (o.sistema === "macos") {
      const aberto = await chaveDoAberto(o.mac);
      texto += `; ${
        !aberto
          ? t("o OpenBot está fechado", "OpenBot is closed")
          : aberto.chave === "igual"
            ? t("o OpenBot aberto está ligado ao lançador", "the open OpenBot is linked to the launcher")
            : aberto.chave === null
              ? t("sem leitura do OpenBot aberto", "the open OpenBot could not be read")
              : t("o OpenBot aberto está sem a ligação com o lançador", "the open OpenBot is not linked to the launcher")
      }`;
    }
    return { codigo: 0, texto };
  }
  return { codigo: 2, texto: t("uso: reveza openbot ligar|desligar|estado", "usage: reveza openbot ligar|desligar|estado") };
}

// ------------------------------------------------------------------------------------------------ o Mac de verdade

/** Os lugares do app do OpenBot (o mesmo que o openbot.ts procura). */
export function appsDoOpenBot(home: string): string[] {
  return ["/Applications", path.join(home, "Applications")].map((d) => path.join(d, "OpenBot.app"));
}

const CONSULTA_EVENTO =
  "SELECT sequence || '|' || occurred_at FROM orchestration_events WHERE event_type NOT LIKE 'provider-history.%' ORDER BY sequence DESC LIMIT 1;";

export class MacReal implements MacOpenBot {
  private apps: string[];
  private banco: string;

  constructor(
    private home: string,
    private lancador: string,
    private exec: Executor,
  ) {
    this.apps = appsDoOpenBot(home);
    this.banco = path.join(home, "Library", "Application Support", "OpenBot", "openbot.db");
  }

  agora() {
    return Date.now() / 1000;
  }
  uptimeS() {
    return os.uptime();
  }
  esperar(ms: number) {
    return new Promise<void>((r) => setTimeout(r, ms));
  }
  private async saida(argv: string[], timeoutMs = 10_000): Promise<string | null> {
    const r = await this.exec.rodar(argv, { timeoutMs });
    return r.codigo === 0 ? r.saida : null;
  }
  async boot() {
    const s = await this.saida(["/usr/sbin/sysctl", "-n", "kern.bootsessionuuid"]);
    return s === null ? null : codigoDoBoot(s);
  }
  lancadorOk() {
    // a chave aponta toda conversa do OpenBot para este arquivo: só um arquivo da própria pessoa, que mais ninguém grava
    try {
      fs.accessSync(this.lancador, fs.constants.X_OK);
      const st = fs.statSync(this.lancador);
      const dono = typeof process.getuid === "function" ? process.getuid() : st.uid;
      return st.isFile() && st.uid === dono && (st.mode & 0o022) === 0;
    } catch {
      return false;
    }
  }
  async chaveLaunchd() {
    const s = await this.saida(["/bin/launchctl", "getenv", OPENBOT_CHAVE]);
    return s?.trim() || null;
  }
  async definirChave() {
    return (await this.exec.rodar(["/bin/launchctl", "setenv", OPENBOT_CHAVE, this.lancador], { timeoutMs: 10_000 })).codigo === 0;
  }
  async processo() {
    const s = await this.saida(["/bin/ps", "-x", "-o", "pid=,etime=,comm="]);
    return s === null ? null : processoDoPs(s, this.apps.map((a) => path.join(a, "Contents", "MacOS", "OpenBot")));
  }
  async chaveNoProcesso(pid: number) {
    // o ambiente tem segredo: só o sim ou não sai desta função
    const r = await this.exec.rodar(["/bin/ps", "eww", "-o", "command=", "-p", String(pid)], { timeoutMs: 10_000 });
    return r.codigo === 0 && r.saida.trim() ? chaveDoAmbiente(r.saida, this.lancador) : null;
  }
  async filhosTrabalhando(pid: number) {
    const s = await this.saida(["/bin/ps", "-x", "-o", "pid=,ppid=,comm="]);
    if (s === null) return null;
    const p = await this.processo();
    const app = this.apps.find((a) => p && p.pid === pid && fs.existsSync(a)) ?? this.apps[0]!;
    return filhosFora(s, pid, app);
  }
  async ultimoEvento() {
    if (!fs.existsSync(this.banco)) return null;
    try {
      // -readonly: o Reveza nunca escreve no banco do OpenBot
      const s = execFileSync("/usr/bin/sqlite3", ["-readonly", "-bail", "-noheader", "-list", "-cmd", ".timeout 2000", this.banco, CONSULTA_EVENTO], {
        encoding: "utf8",
        timeout: 8000,
        stdio: ["ignore", "pipe", "ignore"],
      });
      return eventoDoBanco(s);
    } catch {
      return null;
    }
  }
  fechar(pid: number) {
    try {
      process.kill(pid, "SIGTERM");
      return true;
    } catch {
      return false;
    }
  }
  async abrir() {
    // -g: não rouba a frente da tela; --env: o processo novo nasce com a chave, sem depender do launchd
    const r = await this.exec.rodar(["/usr/bin/open", "-g", "-b", OPENBOT_APP_ID, "--env", `${OPENBOT_CHAVE}=${this.lancador}`], { timeoutMs: 20_000 });
    return r.codigo === 0;
  }
}

/** O caminho do lançador do assistente (o instalador o cria em ~/.reveza/lancador/claude). */
export function caminhoDoLancador(base: string): string {
  return path.join(base, "lancador", "claude");
}

/**
 * Roda o passo logo ao subir o agente (antes de nuvem e cofre: a janela antes de o OpenBot começar a trabalhar é de
 * uns 30 a 60 s depois de ele abrir) e depois a cada 15 s nos primeiros 15 min do Mac, e a cada 60 s no resto.
 */
export class ReaberturaOpenBot {
  private emCurso = false;
  private parado = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private fila: { tipo: "info" | "aviso" | "erro"; texto: string }[] = [];
  private destino: ((tipo: "info" | "aviso" | "erro", texto: string) => void) | null = null;

  constructor(private o: Omit<OpcoesReabrir, "avisar">) {}

  /** Para onde vão os avisos (o painel, pelo agente). Os de antes de o agente existir esperam numa fila. */
  ligarAvisos(fn: (tipo: "info" | "aviso" | "erro", texto: string) => void): void {
    this.destino = fn;
    for (const a of this.fila.splice(0)) fn(a.tipo, a.texto);
  }

  comecar(): void {
    void this.rodar();
  }

  parar(): void {
    this.parado = true;
    if (this.timer) clearTimeout(this.timer);
  }

  async rodar(): Promise<string | null> {
    if (this.emCurso || this.parado) return null;
    this.emCurso = true;
    let r: string | null = null;
    try {
      r = await passoReabrir({
        ...this.o,
        avisar: (tipo, texto) => (this.destino ? this.destino(tipo, texto) : void this.fila.push({ tipo, texto })),
      });
      // a opção desligada (o caso de fábrica, e de quem não usa Mac) não enche o log
      if (r && r !== this.ultimo && !/^(opção desligada|fora do macOS|modo sombra)/.test(r)) this.o.log?.(`OpenBot: ${r}`);
      this.ultimo = r;
    } finally {
      this.emCurso = false;
      if (!this.parado) {
        const ms = this.o.mac.uptimeS() < 900 ? 15_000 : 60_000;
        this.timer = setTimeout(() => void this.rodar(), ms);
        this.timer.unref?.();
      }
    }
    return r;
  }
  private ultimo: string | null = null;
}
