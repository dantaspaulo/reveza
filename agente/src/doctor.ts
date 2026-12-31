// `reveza doctor`: confere serviço, mod, credenciais, chaveiro, nuvem, relógio e a versão do assistente.
// Aqui só se lê: cada problema sai com o conserto seguro que existe para ele (`conserto`, da lista fechada de
// conserto.ts) ou com o que a pessoa faz (`fazer`, uma linha). Quem conserta é o `consertar()` de conserto.ts.
// Saída legível e `--json` (o mesmo resultado, só lido, vai à nuvem no `agente_ola`, para a tela Saúde do painel).

import * as fs from "node:fs";
import * as path from "node:path";
import type { ApiContas } from "./anthropic.js";
import type { Cli } from "./claudecli.js";
import { sistemaAtual, VERSAO, type Caminhos, type Sistema } from "./config.js";
import { expiraEm, oauth } from "./credenciais/blob.js";
import { PRINCIPAL, type Credenciais } from "./credenciais/tipos.js";
import type { Guarda } from "./cofre/guarda.js";
import { idiomaAtual, t } from "./i18n.js";
import { avisoDaVersaoDaBarra } from "./barra.js";
import { lerChave, semAChave } from "./ligar.js";
import type { StatusServico } from "./servico.js";
import { carregarEstado, provedorDe } from "./estado.js";
import { avisoDaBarra, openBotCarregaConfiguracao } from "./openbot.js";
import { treinoQuebrou } from "./treino.js";
import { registrosQuebraram } from "./registros.js";
import type { EstadoChaveOpenBot } from "./reabrir-openbot.js";

export type Situacao = "ok" | "aviso" | "falha";

/** Os únicos consertos automáticos que existem (lista fechada; nada vindo da nuvem entra aqui). */
export type IdConserto = "servico" | "mod" | "credenciais" | "contas";

export interface Conferencia {
  id: string;
  nome: string;
  situacao: Situacao;
  detalhe: string;
  /** Problema com conserto automático seguro: qual. */
  conserto?: IdConserto;
  /** Problema sem conserto automático: o que fazer, em uma linha. */
  fazer?: string;
  /** Depois de um conserto (`reveza doctor`, ou o Corrigir do painel): o que aconteceu com este problema. */
  consertado?: { resultado: "corrigido" | "nao_deu"; texto: string };
  /** O valor medido, para quem lê não depender do texto (hoje só a versão do assistente de código, X.Y.Z). */
  valor?: string;
}

export interface DepsDoctor {
  c: Caminhos;
  cred: Credenciais;
  guarda: Guarda;
  cli: Cli;
  api: ApiContas;
  statusServico: () => Promise<StatusServico>;
  ponte: () => Promise<Record<string, unknown> | null>;
  nuvemConfigurada: () => Promise<{ url: string } | null>;
  horaNuvem: () => Promise<number | null>;
  agora: () => number;
  versaoNode?: string;
  /** Versão mínima do assistente com a qual o agente foi provado. */
  versaoMinimaCli?: string;
  /**
   * Onde a conferência roda: no terminal (`reveza doctor`, que pode reinstalar o serviço) ou dentro do próprio agente
   * (o Corrigir do painel: o agente não reinicia a si mesmo, então serviço, ponte e nuvem ficam só explicados).
   */
  onde?: "terminal" | "agente";
  /** Instalação em modo sombra: o mod fica de fora de propósito. */
  sombra?: boolean;
  /** Instalação feita com `--sem-servico`: o serviço não é instalado sozinho. */
  semServico?: boolean;
  /** Bytes livres no disco da pasta do usuário (testes); de fábrica, lido do sistema. */
  espacoLivre?: () => number;
  /** O sistema (testes); de fábrica, o deste computador. */
  sistema?: Sistema;
  /**
   * O treino de troca (0.24.0, treino.ts): no terminal, roda agora; dentro do agente, o último (o agente treina uma vez
   * por dia num momento calmo, e a conferência periódica só lê). null: ainda não houve treino.
   */
  treino?: () => Promise<Conferencia | null>;
  /** A impressão da chave do cofre na nuvem (null: a nuvem respondeu que não há): sem a chave aqui, diz o que fazer (0.34.7). */
  impressaoDaInstalacao?: () => Promise<string | null>;
  /**
   * A busca de segredo nos registros (0.34.7, registros.ts): no terminal, procura agora; dentro do agente, a última.
   * null: ainda não houve busca.
   */
  registros?: () => Promise<Conferencia | null>;
  /**
   * O OpenBot aberto e o lançador do Reveza (0.29.0, reabrir-openbot.ts): null quando não há o que mostrar (fora do
   * macOS, quem não usa a separação no OpenBot, o OpenBot fechado). Só lê.
   */
  openbotChave?: () => Promise<EstadoChaveOpenBot | null>;
}

/** Abaixo disto o disco vira aviso, e abaixo de DISCO_FALHA, falha: com o disco cheio nada do agente se grava. */
export const DISCO_AVISO = 5 * 1024 ** 3;
export const DISCO_FALHA = 2 * 1024 ** 3;

export function espacoLivreEm(pasta: string): number {
  const s = fs.statfsSync(pasta);
  return Number(s.bavail) * Number(s.bsize);
}

/** Vírgula decimal no português, ponto no inglês. */
function gb(bytes: number): string {
  const n = (bytes / 1024 ** 3).toFixed(1);
  return `${idiomaAtual() === "en" ? n : n.replace(".", ",")} GB`;
}

/** O comando de instalar o assistente de código (a única menção ao nome fica na instalação e nos requisitos). */
export const INSTALAR_ASSISTENTE = "npm install -g @anthropic-ai/claude-code (ou https://claude.com/claude-code)";
const INSTALAR_ASSISTENTE_CMD = "npm install -g @anthropic-ai/claude-code";
const INSTALAR_ASSISTENTE_URL = "https://claude.com/claude-code";
/** O mesmo texto em inglês, com o "or" no lugar do "ou" (avaliado na hora do uso). */
function instalarAssistenteEn(): string {
  return `${INSTALAR_ASSISTENTE_CMD} (or ${INSTALAR_ASSISTENTE_URL})`;
}

export function compararVersao(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * O assistente guarda o login no Gerenciador de Credenciais do Windows? Desde as versões de outubro de 2026 ele pode
 * (o recurso liga aos poucos, pela marca `tengu_windows_credman` que ele guarda no próprio .claude.json, ou à força por
 * CLAUDE_CODE_FORCE_WINDOWS_CREDMAN=1), e aí o arquivo de credenciais vira só a reserva: o login que o Reveza põe nele
 * não vale nas sessões. A mesma leitura do assistente: o `.config.json` da pasta ~/.claude primeiro, depois o
 * ~/.claude.json. Relato de um usuário (Windows, 23/10/2026): "mesmo eu trocando de conta no reveza ele usa o limite da
 * conta que está conectada no computador".
 */
export function loginNoGerenciadorDoWindows(home: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CLAUDE_CODE_FORCE_WINDOWS_CREDMAN === "1") return true;
  try {
    const s = JSON.parse(fs.readFileSync(path.join(home, ".claude", "settings.json"), "utf8")) as { env?: Record<string, unknown> };
    if (s?.env?.CLAUDE_CODE_FORCE_WINDOWS_CREDMAN === "1") return true;
  } catch {
    // sem settings
  }
  for (const arq of [path.join(home, ".claude", ".config.json"), path.join(home, ".claude.json")]) {
    let texto = "";
    try {
      texto = fs.readFileSync(arq, "utf8");
    } catch {
      continue;
    }
    if (!texto) continue;
    try {
      return (JSON.parse(texto) as { cachedGrowthBookFeatures?: Record<string, unknown> })?.cachedGrowthBookFeatures?.tengu_windows_credman === true;
    } catch {
      return false;
    }
  }
  return false;
}

/** O mod está carregado? Por CLAUDE_CODE_PLUGIN_DIRS no settings.json ou instalado como plugin. */
export function acharMod(home: string): string | null {
  const nomeDoMod = (pasta: string) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(pasta, ".claude-plugin", "plugin.json"), "utf8")).name === "reveza";
    } catch {
      return false;
    }
  };
  try {
    const s = JSON.parse(fs.readFileSync(path.join(home, ".claude", "settings.json"), "utf8"));
    const dirs = String(s?.env?.CLAUDE_CODE_PLUGIN_DIRS ?? "")
      .split(path.delimiter)
      .map((d) => d.replace(/^~/, home))
      .filter(Boolean);
    const achado = dirs.find(nomeDoMod);
    if (achado) return achado;
  } catch {
    // sem settings
  }
  try {
    const inst = JSON.parse(fs.readFileSync(path.join(home, ".claude", "plugins", "installed_plugins.json"), "utf8"));
    const chaves = Object.keys(inst?.plugins ?? inst ?? {});
    const k = chaves.find((x) => x === "reveza" || x.startsWith("reveza@"));
    if (k) return t(`plugin instalado (${k})`, `plugin installed (${k})`);
  } catch {
    // nenhum plugin instalado
  }
  return null;
}

export async function doctor(d: DepsDoctor): Promise<Conferencia[]> {
  const r: Conferencia[] = [];
  const add = (id: string, nome: string, situacao: Situacao, detalhe: string, extra: { conserto?: IdConserto; fazer?: string; valor?: string } = {}) => {
    const c: Conferencia = { id, nome, situacao, detalhe };
    if (extra.valor) c.valor = extra.valor;
    // ok não precisa de conserto nem de explicação
    if (situacao !== "ok") {
      if (extra.conserto) c.conserto = extra.conserto;
      else if (extra.fazer) c.fazer = extra.fazer;
    }
    r.push(c);
  };
  const noTerminal = (d.onde ?? "terminal") === "terminal";
  // serviço, ponte e nuvem se consertam reiniciando o serviço: só pelo terminal, e nunca numa instalação sem serviço
  const peloServico = (fazerSemServico: string): { conserto?: IdConserto; fazer?: string } =>
    d.semServico
      ? {
          fazer: t(
            "esta instalação roda sem serviço (--sem-servico): rode reveza rodar, ou reveza servico instalar para o agente subir sozinho",
            "this installation runs without a service (--sem-servico): run reveza rodar, or reveza servico instalar so the agent starts by itself",
          ),
        }
      : noTerminal
        ? { conserto: "servico" }
        : { fazer: fazerSemServico };

  const node = d.versaoNode ?? process.versions.node;
  add("agente", t("Agente", "Agent"), compararVersao(node, "18.17.0") >= 0 ? "ok" : "falha", t(`versão ${VERSAO}, Node ${node}`, `version ${VERSAO}, Node ${node}`), {
    fazer: t(
      "instale um Node mais novo (20.19 ou depois, https://nodejs.org) e rode o instalador com --atualizar",
      "install a newer Node (20.19 or later, https://nodejs.org) and run the installer with --atualizar",
    ),
  });

  try {
    const livre = d.espacoLivre ? d.espacoLivre() : espacoLivreEm(d.c.home);
    add("disco", t("Disco", "Disk"), livre < DISCO_FALHA ? "falha" : livre < DISCO_AVISO ? "aviso" : "ok", t(`${gb(livre)} livres`, `${gb(livre)} free`), {
      fazer: t(
        "libere espaço neste computador: com o disco cheio, o agente não grava o estado nem o uso das contas, e o assistente de código também para",
        "free up space on this computer: with a full disk, the agent cannot save the state or the accounts' usage, and the coding assistant stops too",
      ),
    });
  } catch (e) {
    add("disco", t("Disco", "Disk"), "aviso", t(`não consegui conferir: ${(e as Error).message}`, `I could not check: ${(e as Error).message}`), {
      fazer: t("confira o espaço livre do disco deste computador", "check the free disk space on this computer"),
    });
  }

  try {
    const s = await d.statusServico();
    add(
      "servico",
      t("Serviço", "Service"),
      s.rodando ? "ok" : s.instalado ? "aviso" : "falha",
      s.instalado ? s.detalhe : t("não instalado (reveza servico instalar)", "not installed (reveza servico instalar)"),
      peloServico(
        t(
          "o agente roda fora do serviço: no terminal deste computador, rode reveza doctor (ou reveza servico instalar)",
          "the agent runs outside the service: in this computer's terminal, run reveza doctor (or reveza servico instalar)",
        ),
      ),
    );
  } catch (e) {
    add(
      "servico",
      t("Serviço", "Service"),
      "aviso",
      t(`não consegui conferir: ${(e as Error).message}`, `I could not check: ${(e as Error).message}`),
      peloServico(t("no terminal deste computador, rode reveza doctor", "in this computer's terminal, run reveza doctor")),
    );
  }

  const resposta = await d.ponte().catch(() => null);
  // outro programa na mesma porta (um gestor de contas antigo, por exemplo) responde, mas não é o agente
  const ehAgente = !!resposta && "cofre" in resposta && "nuvem" in resposta;
  const ponte = ehAgente ? resposta : null;
  add(
    "ponte",
    t("Ponte local", "Local bridge"),
    ponte ? "ok" : "falha",
    ponte
      ? t("o agente responde na porta local", "the agent responds on the local port")
      : resposta
        ? t("outro programa responde na porta do agente (use --porta, ou o modo sombra)", "another program responds on the agent's port (use --porta, or shadow mode)")
        : t("o agente não responde (está rodando?)", "the agent is not responding (is it running?)"),
    resposta
      ? { fazer: t("pare o outro programa que usa a porta do agente, ou instale o Reveza em modo sombra (--sombra)", "stop the other program that uses the agent's port, or install Reveza in shadow mode (--sombra)") }
      : peloServico(t("no terminal deste computador, rode reveza doctor", "in this computer's terminal, run reveza doctor")),
  );

  const mod = acharMod(d.c.home);
  const assistente = await d.cli.versao().catch(() => null);
  add(
    "mod",
    t("Mod das sessões", "Session mod"),
    mod ? "ok" : "aviso",
    mod
      ? mod
      : d.sombra
        ? t("fora no modo sombra (dois mods nas mesmas sessões disputariam a linha de status)", "off in shadow mode (two mods in the same sessions would fight over the status line)")
        : t("o mod não está carregado nas sessões (uso ao vivo e retomada ficam sem)", "the mod is not loaded in the sessions (live usage and resume are missing)"),
    d.sombra
      ? { fazer: t("o mod entra quando sair do modo sombra: rode o instalador com --atualizar --sair-da-sombra", "the mod comes in when you leave shadow mode: run the installer with --atualizar --sair-da-sombra") }
      : !assistente
        ? { fazer: t(`instale o assistente de código primeiro: ${INSTALAR_ASSISTENTE}`, `install the coding assistant first: ${instalarAssistenteEn()}`) }
        : { conserto: "mod" },
  );

  // As conversas do OpenBot só carregam o mod com a opção dele ligada (0.16.4)
  const openbot = openBotCarregaConfiguracao(d.c.home);
  if (openbot !== null) {
    add(
      "openbot",
      t("Conversas do OpenBot", "OpenBot conversations"),
      openbot ? "ok" : "aviso",
      openbot
        ? t("carregam o mod (a opção de usar a configuração do Claude Code está ligada)", "they load the mod (the option to use the Claude Code setup is on)")
        : t(
            "rodam sem o mod: o Reveza não vê o limite nem o uso ao vivo delas, e a troca automática fica só com a leitura da conta",
            "they run without the mod: Reveza does not see their limit or live usage, and the automatic switch relies only on the account reading",
          ),
      {
        fazer: t(
          'no OpenBot deste computador, ligue "Usar minha configuração do Claude Code" (nas configurações, em Claude Code)',
          'in this computer\'s OpenBot, turn on "Use my Claude Code setup" (in the settings, under Claude Code)',
        ),
      },
    );
  }

  // O OpenBot aberto sem a ligação com o lançador (0.29.0): as conversas dele saem dos projetos separados, caladas
  const chaveOpenBot = d.openbotChave ? await d.openbotChave().catch(() => null) : null;
  if (chaveOpenBot && chaveOpenBot.chave !== null) {
    const ligado = chaveOpenBot.chave === "igual";
    add(
      "openbot-chave",
      t("OpenBot e o lançador", "OpenBot and the launcher"),
      ligado ? "ok" : "aviso",
      ligado
        ? t("o OpenBot aberto usa o lançador do Reveza: as conversas dele seguem os projetos separados", "the open OpenBot uses the Reveza launcher: its conversations follow the separate projects")
        : t(
            "o OpenBot aberto não usa o lançador do Reveza: até ele ser fechado e aberto de novo, as conversas dele não seguem os projetos separados",
            "the open OpenBot does not use the Reveza launcher: until it is closed and opened again, its conversations do not follow the separate projects",
          ),
      ligado
        ? {}
        : {
            fazer: chaveOpenBot.ligado
              ? t(
                  "o Reveza só faz isso sozinho logo depois de o Mac ligar; agora, feche e abra o OpenBot numa hora em que nenhum agente esteja trabalhando",
                  "Reveza only does this by itself right after the Mac starts; now, close and open OpenBot at a time when no agent is working",
                )
              : t(
                  "feche e abra o OpenBot numa hora em que nenhum agente esteja trabalhando; para o Reveza fazer isso sozinho depois de cada reinício: reveza openbot ligar",
                  "close and open OpenBot at a time when no agent is working; for Reveza to do it by itself after each restart: reveza openbot ligar",
                ),
          },
    );
  }

  // A barra do Mac (0.24.0) ligada por outra versão do agente: o app novo só chega ligando de novo
  const barraMac = process.platform === "darwin" ? avisoDaVersaoDaBarra({ home: d.c.home, base: d.c.base, versao: VERSAO }) : null;
  if (barraMac) add("barra-mac", t("Barra do Mac", "Mac menu bar"), "aviso", barraMac);

  // A barra lateral do OpenBot que não dá para ler (0.22.0): os projetos pelas pastas dele ficam com a última leitura boa
  const barra = avisoDaBarra(d.c.home, process.platform, d.c.openbotBarra);
  if (barra) {
    add(
      "openbot-barra",
      t("Pastas do OpenBot", "OpenBot folders"),
      "aviso",
      t(
        `${barra}: os projetos escolhidos pelas pastas do OpenBot seguem com a última leitura boa; a conversa de um agente sem pasta conhecida espera até 3 min e depois abre pelas outras regras`,
        `OpenBot sidebar (${barra}): projects chosen by OpenBot folders keep the last good reading; a conversation of an agent with no known folder waits up to 3 min, then opens by the other rules`,
      ),
    );
  }

  const estado = carregarEstado(d.c.estado);
  // 0.25.0: a conferência e o conserto são do login do Claude; as contas do agy só aparecem na contagem
  const contas = Object.values(estado.contas).filter((c) => provedorDe(c) === "claude");
  // provedor: os dois só para contar; a diferença para as do Claude é o número de contas do agy
  const doAgy = Object.keys(estado.contas).length - contas.length;
  const nuvem = await d.nuvemConfigurada().catch(() => null);
  // tem para onde trocar: com nuvem, a conta que ela atribuir (vem do cofre); sem nuvem, uma conta daqui com login
  const temConta = !!nuvem || contas.some((c) => !c.precisaLogin && !c.pausada);
  const credencialConserto: { conserto?: IdConserto; fazer?: string } = temConta
    ? { conserto: "credenciais" }
    : contas.length
      ? { fazer: t("nenhuma conta com login neste computador: entre de novo numa delas (reveza contas conectar <email>)", "no account signed in on this computer: sign in again on one of them (reveza contas conectar <email>)") }
      : { fazer: t("conecte uma conta neste computador: reveza contas conectar <email>", "connect an account on this computer: reveza contas conectar <email>") };
  try {
    const blob = await d.cred.ler(PRINCIPAL);
    const o = oauth(blob);
    // a conta que a nuvem mandou está para chegar (o agente acabou de subir, ou a troca vem na próxima busca): aviso,
    // não falha; o conserto (pedir a troca agora) segue valendo
    const esperando = (ponte?.credencial as { esperandoConta?: unknown } | undefined)?.esperandoConta === true;
    if (!o.accessToken && esperando) {
      add(
        "credenciais",
        t("Credencial em uso", "Credential in use"),
        "aviso",
        t(`nenhum login em ${d.cred.nome(PRINCIPAL)}; esperando a conta que a nuvem mandou chegar`, `no login in ${d.cred.nome(PRINCIPAL)}; waiting for the account the cloud sent to arrive`),
        credencialConserto,
      );
    } else if (!o.accessToken) {
      add("credenciais", t("Credencial em uso", "Credential in use"), "falha", t(`nenhum login em ${d.cred.nome(PRINCIPAL)}`, `no login in ${d.cred.nome(PRINCIPAL)}`), credencialConserto);
    }
    else {
      const falta = expiraEm(blob) - d.agora();
      const perfil = await d.api.perfil(o.accessToken);
      const quem = perfil.perfil?.email ?? (perfil.status ? t(`perfil respondeu ${perfil.status}`, `profile responded ${perfil.status}`) : t("sem rede para conferir o perfil", "no network to check the profile"));
      // dentro da validade e recusado: o login foi revogado (vencido, a API recusa sempre: não diz nada)
      const recusado = falta > 0 && (perfil.status === 401 || perfil.status === 403);
      // vencido e sem renovação: o assistente não consegue usá-lo de jeito nenhum
      const morto = falta <= 0 && !o.refreshToken;
      // com o login guardado (0.32.0), quem renova é o agente, e não as sessões
      const guardado = !!estado.guardado && estado.guardado.conta === estado.ativa;
      add(
        "credenciais",
        t("Credencial em uso", "Credential in use"),
        morto ? "falha" : falta > 0 && !recusado ? "ok" : "aviso",
        t(
          `${quem}; token ${falta > 0 ? `vence em ${Math.round(falta / 60)} min` : morto ? "vencido e sem conserto pelas sessões" : guardado ? "vencido (o agente guarda este login e o renova quando a nuvem confirmar a conta)" : "vencido (as sessões renovam na próxima chamada)"}`,
          `${quem}; token ${falta > 0 ? `expires in ${Math.round(falta / 60)} min` : morto ? "expired and the sessions cannot fix it" : guardado ? "expired (the agent holds this login and renews it once the cloud confirms the account)" : "expired (the sessions renew it on the next call)"}`,
        ),
        morto
          ? credencialConserto
          : recusado
            ? { fazer: t("o login em uso foi recusado: entre de novo nessa conta pelo painel (Contas, Entrar de novo)", "the login in use was refused: sign in again to that account from the panel (Accounts, Sign in again)") }
            : guardado
              ? { fazer: t("confira se este computador está falando com a nuvem: o agente renova o login na busca seguinte", "check that this computer is talking to the cloud: the agent renews the login on its next poll") }
              : { fazer: t("nada a fazer agora: a próxima chamada das sessões renova o login", "nothing to do right now: the sessions' next call renews the login") },
      );
    }
  } catch (e) {
    add("credenciais", t("Credencial em uso", "Credential in use"), "falha", t(`não consegui ler: ${(e as Error).message}`, `I could not read: ${(e as Error).message}`), {
      fazer: t(
        "o chaveiro do sistema não respondeu: destrave-o (ou reinicie a sessão do usuário) e confira de novo",
        "the system keychain did not respond: unlock it (or restart the user session) and check again",
      ),
    });
  }

  // No Windows, o assistente pode guardar o login no Gerenciador de Credenciais, e aí a troca pelo arquivo não vale
  if ((d.sistema ?? sistemaAtual()) === "windows") {
    if (loginNoGerenciadorDoWindows(d.c.home)) {
      add(
        "login-windows",
        t("Onde o assistente guarda o login", "Where the assistant keeps its sign-in"),
        "falha",
        t(
          "no Gerenciador de Credenciais do Windows (recurso novo, que liga aos poucos): o Reveza ainda troca só o arquivo de credenciais, e as trocas deste computador não valem nas sessões",
          "in Windows Credential Manager (a new feature, being turned on gradually): Reveza still switches only the credentials file, so this computer's switches do not reach the sessions",
        ),
        {
          fazer: t(
            "o suporte ao Gerenciador de Credenciais vem numa versão do Reveza; até lá, neste computador, as sessões ficam na conta do login do assistente (troque à mão com /login, se precisar)",
            "Credential Manager support is coming in a Reveza version; until then, on this computer the sessions stay on the assistant's signed-in account (switch by hand with /login if needed)",
          ),
        },
      );
    } else {
      add("login-windows", t("Onde o assistente guarda o login", "Where the assistant keeps its sign-in"), "ok", t("no arquivo de credenciais, que o Reveza troca", "in the credentials file, which Reveza switches"));
    }
  }

  const semLogin: string[] = [];
  for (const c of contas) if (!(await d.cred.ler(c.pasta).catch(() => null)) && c.id !== estado.ativa) semLogin.push(c.email);
  const precisam = contas.filter((c) => c.precisaLogin).map((c) => c.email);
  add(
    "contas",
    t("Contas", "Accounts"),
    !contas.length ? "aviso" : semLogin.length || precisam.length ? "aviso" : "ok",
    !contas.length
      ? t("nenhuma conta conectada", "no account connected") + (doAgy ? t(` (só ${doAgy} do agy)`, ` (only ${doAgy} agy)`) : "")
      : t(`${contas.length} conta(s)`, `${contas.length} account(s)`) +
          (doAgy ? t(`; ${doAgy} do agy`, `; ${doAgy} agy`) : "") +
          (precisam.length ? t(`; precisam entrar de novo: ${precisam.join(", ")}`, `; need to sign in again: ${precisam.join(", ")}`) : "") +
          (semLogin.length ? t(`; sem login guardado: ${semLogin.join(", ")}`, `; no login stored: ${semLogin.join(", ")}`) : ""),
    // com a nuvem, o Corrigir traz do cofre o login de quem entrou de novo em outro computador (09/11/2026: a VPS seguia
    // acusando contas que o Paulo tinha acabado de reconectar no Mac mini, e o Corrigir não mexia nelas); o texto dele diz
    // quais voltaram e quais ainda pedem login. Conserto e o que fazer não andam juntos: o painel mostraria só o que fazer.
    nuvem && (precisam.length || semLogin.length)
      ? { conserto: "contas" as const }
      : {
          fazer: !contas.length
            ? nuvem
              ? t(
                  "as contas chegam pela nuvem quando ela atribuir uma a este computador; para uma nova: Contas, Conectar, no painel",
                  "the accounts arrive through the cloud when it assigns one to this computer; for a new one: Accounts, Connect account, in the panel",
                )
              : t("conecte uma conta: reveza contas conectar <email>", "connect an account: reveza contas conectar <email>")
            : t(
                "entre de novo nessas contas pelo painel (Contas, Entrar de novo) ou com reveza contas conectar <email>",
                "sign in again to these accounts from the panel (Accounts, Sign in again) or with reveza contas conectar <email>",
              ),
        },
  );

  try {
    const k = await lerChave(d.guarda);
    // quem já está na instalação sem a chave não sai do lugar com `reveza ligar`. Computador de fora não ouve a resposta: null
    const existe = !k && nuvem && d.impressaoDaInstalacao ? await d.impressaoDaInstalacao().then((x) => !!x, () => null) : null;
    add(
      "chaveiro",
      t("Chaveiro e cofre", "Keychain and vault"),
      d.guarda.aviso ? "aviso" : k ? "ok" : "aviso",
      t(
        `${d.guarda.tipo}${k ? ", chave do cofre presente" : ", sem a chave do cofre"}${d.guarda.aviso ? `. ${d.guarda.aviso}` : ""}`,
        `${d.guarda.tipo}${k ? ", vault key present" : ", no vault key"}${d.guarda.aviso ? `. ${d.guarda.aviso}` : ""}`,
      ),
      {
        fazer: !k
          ? existe !== null
            ? semAChave(existe)
            : t(
                "ligue este computador ao cofre pelo painel (Computadores, Ligar computador novo) ou com reveza ligar",
                "link this computer to the vault from the panel (Computers, Link new computer) or with reveza ligar",
              )
          : (d.guarda.aviso ?? undefined),
      },
    );
  } catch (e) {
    add("chaveiro", t("Chaveiro e cofre", "Keychain and vault"), "falha", t(`não consegui ler: ${(e as Error).message}`, `I could not read: ${(e as Error).message}`), {
      fazer: t(
        "o chaveiro do sistema não respondeu: destrave-o (ou reinicie a sessão do usuário) e confira de novo",
        "the system keychain did not respond: unlock it (or restart the user session) and check again",
      ),
    });
  }

  if (d.treino) {
    try {
      const c = await d.treino();
      if (c) r.push(c);
    } catch (e) {
      r.push(treinoQuebrou(e, d.agora()));
    }
  }

  if (d.registros) {
    const c = await d.registros().catch(() => registrosQuebraram());
    if (c) r.push(c);
  }

  let horaServidor: number | null = null;
  if (!nuvem) {
    add("nuvem", t("Nuvem", "Cloud"), "aviso", t("sem nuvem configurada: o agente decide sozinho neste computador", "no cloud set up: the agent decides by itself on this computer"), {
      fazer: t(
        "para ter o painel: rode o instalador com --com-nuvem (ou --ligar, para entrar numa instalação que já existe)",
        "to have the panel: run the installer with --com-nuvem (or --ligar, to join an installation that already exists)",
      ),
    });
  } else {
    horaServidor = await d.horaNuvem().catch(() => null);
    const online = (ponte?.nuvem as Record<string, unknown> | undefined)?.online;
    // a nuvem no ar que não deixou este computador entrar (0.34.6): religar o serviço não ajuda, e barrado ele ainda perde a espera
    const semEntrar = (ponte?.nuvem as Record<string, unknown> | undefined)?.semEntrar;
    add(
      "nuvem",
      t("Nuvem", "Cloud"),
      horaServidor !== null && online !== false ? "ok" : "falha",
      t(
        `${nuvem.url}${horaServidor === null ? " não responde" : " responde"}${semEntrar === "barrado" ? "; ela mandou este computador esperar para entrar (excesso de pedidos)" : semEntrar ? "; ela recusou este computador" : online === false ? "; o agente está sem falar com ela" : ""}`,
        `${nuvem.url}${horaServidor === null ? " is not responding" : " is responding"}${semEntrar === "barrado" ? "; it asked this computer to wait before signing in (too many requests)" : semEntrar ? "; it refused this computer" : online === false ? "; the agent is not talking to it" : ""}`,
      ),
      horaServidor === null
        ? { fazer: t("confira a internet deste computador; com ela funcionando, veja se o projeto no Supabase está ativo", "check this computer's internet; with it working, see whether the project on Supabase is active") }
        : semEntrar === "barrado"
          ? { fazer: t("espere: ele entra sozinho em alguns minutos. Religar o serviço só recomeça a espera", "wait: it gets in by itself in a few minutes. Restarting the service only starts the wait over") }
        : semEntrar
          ? { fazer: t("no painel, em Computadores, veja se este computador foi revogado; se foi, ele volta por Ligar computador novo", "in the panel, under Computers, see whether this computer was revoked; if so, it comes back through Link new computer") }
        : peloServico(t("no terminal deste computador, rode reveza doctor", "in this computer's terminal, run reveza doctor")),
    );
  }

  if (horaServidor !== null) {
    const desvio = Math.abs(horaServidor - d.agora());
    add(
      "relogio",
      t("Relógio", "Clock"),
      desvio <= 120 ? "ok" : "falha",
      t(
        `diferença de ${desvio} s para o servidor${desvio > 120 ? " (acerte o relógio: comandos expiram e o login confere a hora)" : ""}`,
        `${desvio} s off from the server${desvio > 120 ? " (fix the clock: commands expire and the login checks the time)" : ""}`,
      ),
      {
        fazer: t(
          "acerte a data e a hora do sistema (ligue o acerto automático pela internet); o Reveza não mexe nisso",
          "set the system date and time (turn on automatic time from the internet); Reveza does not touch this",
        ),
      },
    );
  } else {
    add("relogio", t("Relógio", "Clock"), "aviso", t("sem servidor para comparar", "no server to compare with"), {
      fazer: t("confere quando a nuvem responder", "checked once the cloud responds"),
    });
  }

  const minima = d.versaoMinimaCli ?? "2.1.0";
  const v = assistente;
  add(
    "assistente",
    t("Assistente de código", "Coding assistant"),
    !v ? "falha" : compararVersao(v, minima) >= 0 ? "ok" : "aviso",
    v
      ? t(
          `versão ${v}${compararVersao(v, minima) < 0 ? ` (o agente foi provado a partir da ${minima})` : ""}`,
          `version ${v}${compararVersao(v, minima) < 0 ? ` (the agent was tested from ${minima} on)` : ""}`,
        )
      : t(`não achei o programa em ${d.cli.binario()}`, `I could not find the program at ${d.cli.binario()}`),
    {
      fazer: v
        ? t(`atualize o assistente de código: claude update (ou ${INSTALAR_ASSISTENTE})`, `update the coding assistant: claude update (or ${instalarAssistenteEn()})`)
        : t(`instale o assistente de código: ${INSTALAR_ASSISTENTE}`, `install the coding assistant: ${instalarAssistenteEn()}`),
      ...(v ? { valor: v } : {}),
    },
  );
  return r;
}

export function textoDoctor(r: Conferencia[]): string {
  // as marcas têm a mesma largura nos dois idiomas, para as colunas seguirem alinhadas
  const marca: Record<Situacao, string> = idiomaAtual() === "en" ? { ok: "ok   ", aviso: "warn ", falha: "FAIL " } : { ok: "ok   ", aviso: "aviso", falha: "FALHA" };
  const linhas = r.map((c) => {
    const depois = c.consertado
      ? c.consertado.resultado === "corrigido"
        ? t(` → corrigido: ${c.consertado.texto}`, ` → fixed: ${c.consertado.texto}`)
        : t(` → não deu: ${c.consertado.texto}`, ` → not fixed: ${c.consertado.texto}`)
      : c.situacao !== "ok" && c.fazer
        ? t(` → o que fazer: ${c.fazer}`, ` → what to do: ${c.fazer}`)
        : c.situacao !== "ok" && c.conserto
          ? t(" → tem conserto: rode reveza doctor (sem --so-ver)", " → has a fix: run reveza doctor (without --so-ver)")
          : "";
    return `${marca[c.situacao]}  ${c.nome.padEnd(22)} ${c.detalhe}${depois}`;
  });
  const falhas = r.filter((c) => c.situacao === "falha").length;
  const avisos = r.filter((c) => c.situacao === "aviso").length;
  const corrigidos = r.filter((c) => c.consertado?.resultado === "corrigido").length;
  const naoDeu = r.filter((c) => c.consertado?.resultado === "nao_deu").length;
  linhas.push(
    "",
    falhas
      ? t(`${falhas} falha(s), ${avisos} aviso(s).`, `${falhas} failure(s), ${avisos} warning(s).`)
      : avisos
        ? t(`Tudo funcionando, com ${avisos} aviso(s).`, `Everything works, with ${avisos} warning(s).`)
        : t("Tudo certo.", "All good."),
  );
  if (corrigidos || naoDeu) linhas.push(t(`Conserto: ${corrigidos} corrigido(s), ${naoDeu} não deu.`, `Fix: ${corrigidos} fixed, ${naoDeu} not fixed.`));
  return linhas.join("\n");
}
