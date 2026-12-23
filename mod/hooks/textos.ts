// Os textos do mod nos dois idiomas, português (o padrão) e inglês. Mesmo contrato do instalador e do agente:
// t("português", "english"). O idioma é o da instalação, lido do ~/.reveza/instalacao.json no começo da sessão
// (register.ts); sem o arquivo, sem o campo, ou com qualquer erro, segue em português.
//
// Os nomes de comando (/compact, /rewind), as flags, os subcomandos (reveza contas conectar) e as chaves da ponte
// continuam como estão: são o que a pessoa digita e o que o agente espera.

export type Idioma = 'pt-BR' | 'en'

let atual: Idioma = 'pt-BR'

/** Aceita "en", "en-US", "pt", "pt-BR"; qualquer outra coisa (ou nada) fica no português. */
export function normalizarIdioma(i: unknown): Idioma {
  return /^en\b/i.test(String(i ?? '')) ? 'en' : 'pt-BR'
}

export function usarIdioma(i: unknown): Idioma {
  atual = normalizarIdioma(i)
  return atual
}

export function idiomaAtual(): Idioma {
  return atual
}

/** O mesmo contrato, no idioma pedido (um teste, ou um idioma que não o da sessão). */
export function emIdioma(i: Idioma, pt: string, en: string): string {
  return i === 'en' ? en : pt
}

export function t(pt: string, en: string): string {
  return emIdioma(atual, pt, en)
}

/**
 * O idioma que a instalação escolheu (instalacao.json, gravado pelo instalador). Sem o arquivo, sem o campo ou com
 * JSON inválido, português: é o padrão das instalações antigas e o dos testes.
 */
export async function idiomaDaInstalacao(ler: (caminho: string) => Promise<string>, raiz: string): Promise<Idioma> {
  try {
    const inst = JSON.parse(await ler(`${raiz}/instalacao.json`)) as { idioma?: unknown }
    return normalizarIdioma(inst?.idioma)
  } catch {
    return 'pt-BR'
  }
}

export type Textos = {
  estados: Record<string, string>
  janelas: Record<string, string>
  renova: (h: string) => string
  semLeitura: string
  soNoLimite: string
  rodizio: string
  limiar: (aviso: number, troca: number) => string
  trocaLigada: (modo: string) => string
  trocaDesligada: string
  sombra: string
  semNuvem: string
  semContas: string
  agenteForaDoAr: string
  contaEmUso: (nome: string, cinco: string) => string
  contaOutra: string
  contaMudou: (email: string) => string
  descricao: string
  retomada: string
  foraDoAr: string
  criticas: {
    status: (gatilho: number) => string
    marca: string
    recusaPrompt: (gatilho: number) => string
    recusaAcao: (gatilho: number) => string
    comecou: (gatilho: number) => string
    voltou: string
    retomada: string
    virouCritica: string
    virouComum: string
    resumo: (ligada: boolean, gatilho: number, segurar: boolean, critica: boolean) => string
  }
  /** A espera pela prioridade baixa do projeto da sessão (0.22.4); a retomada usa o texto das críticas. */
  prioridade: {
    status: (gatilho: number) => string
    recusaPrompt: (gatilho: number) => string
    recusaAcao: (gatilho: number) => string
    comecou: (gatilho: number) => string
    /** O fim da espera: por folga, ou porque o projeto deixou de ser baixa (não dá para dizer qual). */
    voltou: string
    /** A linha do /reveza (0.31.0); `esta`: a própria sessão está em espera. */
    resumo: (gatilho: number, esta: boolean) => string
  }
  toasts: {
    limite: string
    contexto: string
    semAgente: string
    troca: string
    semModelo: (modelo: string) => string
    modeloPadrao: (modelo: string) => string
    outraConta: string
    atrasada: string
    naoPegou: (email: string) => string
  }
}

/** Os textos no idioma pedido (por padrão, o da sessão). Sempre no momento do uso: o idioma só existe depois do import. */
export function textos(i: Idioma = atual): Textos {
  const o = (pt: string, en: string) => emIdioma(i, pt, en)
  return {
    estados: {
      ativa: o('em uso', 'in use'),
      proxima: o('próxima', 'next'),
      livre: o('livre', 'free'),
      esgotada: o('esgotada', 'exhausted'),
      pausada: o('pausada', 'paused'),
      precisa_login: o('precisa entrar de novo', 'needs to sign in again'),
      sem_leitura: o('sem leitura', 'no reading'),
    },
    janelas: {
      five_hour: o('5 horas', '5 hours'),
      seven_day: o('Semana', 'Week'),
      seven_day_opus: o('Semana, modelo maior', 'Week, larger model'),
      seven_day_sonnet: o('Semana, modelo médio', 'Week, medium model'),
    },
    renova: (h: string) => o(` (renova ${h})`, ` (resets ${h})`),
    semLeitura: o('sem leitura ainda', 'no reading yet'),
    soNoLimite: o('só no limite', 'only at the limit'),
    rodizio: o('rodízio ao longo do dia', 'rotation throughout the day'),
    limiar: (aviso: number, troca: number) => o(`aviso em ${aviso}%, troca em ${troca}%`, `warning at ${aviso}%, switch at ${troca}%`),
    trocaLigada: (modo: string) => o(`Troca automática ligada (${modo}).`, `Auto switch is on (${modo}).`),
    trocaDesligada: o('Troca automática desligada.', 'Auto switch is off.'),
    sombra: o('Agente em modo sombra: só observa e registra o que faria.', 'Agent in shadow mode: it only watches and records what it would do.'),
    semNuvem: o('Sem falar com a nuvem agora: a conta atual fica.', "Can't reach the cloud right now: staying on the current account."),
    semContas: o('Nenhuma conta conectada. No terminal: reveza contas conectar <email>', 'No account connected. In the terminal: reveza contas conectar <email>'),
    agenteForaDoAr: o('Reveza: agente fora do ar', 'Reveza: agent is down'),
    contaEmUso: (nome: string, cinco: string) => o(`conta ${nome}${cinco ? ` · ${cinco}` : ''}`, `account ${nome}${cinco ? ` · ${cinco}` : ''}`),
    contaOutra: o('Reveza: esta sessão está noutra conta (fora da troca)', 'Reveza: this session is on another account (outside the switching)'),
    contaMudou: (email: string) => o(`Reveza: agora na conta ${email}`, `Reveza: now on account ${email}`),
    descricao: o('Reveza AI: a conta em uso, o uso de cada conta e o estado do agente', "Reveza AI: the account in use, each account's usage and the agent's state"),
    retomada: o(
      'A conta anterior bateu o limite de uso e o Reveza trocou de conta. Continue a tarefa de onde parou.',
      'The previous account hit its usage limit and Reveza switched accounts. Continue the task from where you left off.',
    ),
    foraDoAr: o(
      'O agente do Reveza está fora do ar. No terminal: reveza servico instalar (ou reveza rodar), e depois reveza doctor.',
      'The Reveza agent is down. In the terminal: reveza servico instalar (or reveza rodar), then reveza doctor.',
    ),
    criticas: {
      status: gatilho => o(`Reveza: em espera (contas acima de ${gatilho}%, só as sessões críticas seguem)`, `Reveza: on hold (accounts above ${gatilho}%, only critical sessions run)`),
      marca: o('crítica', 'critical'),
      recusaPrompt: gatilho =>
        o(
          `Reveza: todas as contas passaram de ${gatilho}% e só as sessões críticas seguem agora. Esta sessão espera até uma conta ter folga e volta sozinha; mande de novo depois. Para esta seguir, /reveza critica.`,
          `Reveza: every account is above ${gatilho}% and only critical sessions run now. This session waits until an account has headroom and comes back on its own; send it again then. To keep this one going, /reveza critica.`,
        ),
      recusaAcao: gatilho =>
        o(
          `O Reveza pôs esta sessão em espera: todas as contas passaram de ${gatilho}% e o que sobra fica para as sessões críticas. Pare agora, sem tentar outra ferramenta, e diga em uma linha onde parou. A sessão continua sozinha quando uma conta tiver folga.`,
          `Reveza put this session on hold: every account is above ${gatilho}% and what is left is kept for critical sessions. Stop now, without trying another tool, and say in one line where you stopped. The session continues on its own when an account has headroom.`,
        ),
      comecou: gatilho =>
        o(
          `Reveza: todas as contas passaram de ${gatilho}%. Esta sessão fica em espera e só as críticas seguem (/reveza critica marca esta).`,
          `Reveza: every account is above ${gatilho}%. This session waits and only critical ones run (/reveza critica marks this one).`,
        ),
      voltou: o('Reveza: uma conta voltou a ter folga e esta sessão voltou.', 'Reveza: an account has headroom again and this session is back.'),
      retomada: o(
        'O Reveza tinha posto esta sessão em espera porque as contas estavam sem folga. Agora há folga de novo: continue a tarefa de onde parou.',
        'Reveza had put this session on hold because the accounts had no headroom. There is headroom again: continue the task from where you left off.',
      ),
      virouCritica: o(
        'Esta sessão agora é crítica: quando as contas ficarem sem folga, ela segue e as comuns esperam. /reveza critica de novo desmarca.',
        'This session is now critical: when the accounts run out of headroom, it keeps going and regular ones wait. /reveza critica again unmarks it.',
      ),
      virouComum: o(
        'Esta sessão voltou a ser comum: quando as contas ficarem sem folga, ela espera junto com as outras.',
        'This session is regular again: when the accounts run out of headroom, it waits with the others.',
      ),
      resumo: (ligada, gatilho, segurar, critica) =>
        ligada
          ? o(
              `Sessões críticas: ligadas, gatilho em ${gatilho}%${segurar ? ' (agora só as críticas seguem)' : ''}. Esta sessão: ${critica ? 'crítica' : 'comum'} (/reveza critica muda).`,
              `Critical sessions: on, trigger at ${gatilho}%${segurar ? ' (only critical ones run now)' : ''}. This session: ${critica ? 'critical' : 'regular'} (/reveza critica changes it).`,
            )
          : o(
              `Sessões críticas: desligadas (o painel liga, em Troca automática). Esta sessão: ${critica ? 'crítica' : 'comum'}.`,
              `Critical sessions: off (turn them on in the panel, under Automatic switching). This session: ${critica ? 'critical' : 'regular'}.`,
            ),
    },
    prioridade: {
      status: gatilho =>
        o(
          `Reveza: em espera (contas acima de ${gatilho}%, projeto de prioridade baixa)`,
          `Reveza: on hold (accounts above ${gatilho}%, low priority project)`,
        ),
      recusaPrompt: gatilho =>
        o(
          `Reveza: todas as contas passaram de ${gatilho}% e as sessões dos projetos de prioridade baixa esperam primeiro, para sobrar folga aos outros. Esta sessão espera até uma conta ter folga e volta sozinha; mande de novo depois. Para esta seguir, /reveza critica.`,
          `Reveza: every account is above ${gatilho}% and sessions of low priority projects wait first, so the others keep some headroom. This session waits until an account has headroom and comes back on its own; send it again then. To keep this one going, /reveza critica.`,
        ),
      recusaAcao: gatilho =>
        o(
          `O Reveza pôs esta sessão em espera: todas as contas passaram de ${gatilho}% e o projeto dela tem prioridade baixa, então o que sobra fica para os outros projetos. Pare agora, sem tentar outra ferramenta, e diga em uma linha onde parou. A sessão continua sozinha quando uma conta tiver folga.`,
          `Reveza put this session on hold: every account is above ${gatilho}% and its project has low priority, so what is left is kept for the other projects. Stop now, without trying another tool, and say in one line where you stopped. The session continues on its own when an account has headroom.`,
        ),
      comecou: gatilho =>
        o(
          `Reveza: todas as contas passaram de ${gatilho}%. O projeto desta sessão tem prioridade baixa: ela fica em espera e as outras seguem (/reveza critica marca esta).`,
          `Reveza: every account is above ${gatilho}%. This session's project has low priority: it waits and the others run (/reveza critica marks this one).`,
        ),
      voltou: o('Reveza: esta sessão saiu da espera e voltou.', 'Reveza: this session is off hold and back.'),
      resumo: (gatilho, esta) =>
        o(
          `Projetos de prioridade baixa: em espera até uma conta ficar abaixo de ${gatilho}%.${esta ? ' Esta sessão está em espera (/reveza critica faz ela seguir).' : ''}`,
          `Low priority projects: on hold until an account drops below ${gatilho}%.${esta ? ' This session is on hold (/reveza critica keeps it going).' : ''}`,
        ),
    },
    toasts: {
      limite: o(
        'A conversa passou do limite: rode /rewind, volte algumas mensagens e rode /compact (ou comece outra sessão).',
        'The conversation is over the limit: run /rewind, go back a few messages and run /compact (or start another session).',
      ),
      contexto: o(
        'A conversa passou do contexto que esta conta usa sem crédito extra: rode /compact (ou comece outra sessão). Trocar de conta não resolve.',
        'The conversation is larger than the context this account gets without extra usage: run /compact (or start another session). Switching accounts won\'t help.',
      ),
      semAgente: o(
        'Limite da conta atingido e o agente do Reveza está fora do ar: a sessão espera o reset.',
        'Account limit reached and the Reveza agent is down: the session will wait for the reset.',
      ),
      troca: o(
        'Limite da conta atingido. Assim que o Reveza trocar de conta, a sessão continua sozinha.',
        'Account limit reached. As soon as Reveza switches accounts, the session continues on its own.',
      ),
      semModelo: modelo =>
        o(
          `Esta conta não roda o ${modelo} sem créditos de uso. O Reveza troca de conta e a sessão continua sozinha; sem outra conta livre em 2 minutos, ela segue no modelo padrão.`,
          `This account can't run ${modelo} without usage credits. Reveza switches accounts and the session continues on its own; with no other free account within 2 minutes, it goes on with the default model.`,
        ),
      modeloPadrao: modelo =>
        o(
          `Nenhuma conta livre roda o ${modelo} agora: a sessão segue no modelo padrão.`,
          `No free account can run ${modelo} right now: the session goes on with the default model.`,
        ),
      outraConta: o(
        'Esta sessão usa outra conta, não a que o Reveza põe em uso (por exemplo, a do app de desktop, que tem login próprio). O Reveza não troca a conta dela: espere a janela renovar ou continue no terminal.',
        "This session uses another account, not the one Reveza puts in use (for example, the desktop app's, which has its own sign-in). Reveza does not switch its account: wait for the window to reset or carry on in the terminal.",
      ),
      atrasada: o(
        'Esta sessão ainda estava na conta anterior. O Reveza já trocou de conta: em instantes a sessão continua sozinha na conta em uso.',
        'This session was still on the previous account. Reveza has already switched accounts: in a moment the session continues on its own on the account in use.',
      ),
      naoPegou: email =>
        o(
          `Esta sessão continua na conta ${email}, que bateu o limite, e não pegou a troca do Reveza. Feche e abra esta sessão para ela entrar na conta em uso (se for o app de desktop, que tem login próprio, troque a conta nele).`,
          `This session is still on ${email}, which hit its limit, and did not pick up Reveza's switch. Close and reopen this session so it moves to the account in use (if it is the desktop app, which has its own sign-in, switch the account there).`,
        ),
    },
  }
}
