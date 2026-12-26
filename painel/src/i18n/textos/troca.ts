import { secao } from "../secao"

export default secao({
  pt: {
    troca: {
      descricao:
        "Quando e para qual conta cada computador passa. Quem decide é a nuvem, a cada minuto e na hora em que chega uso novo ou uma sessão bate no limite.",
      auto: {
        titulo: "Troca automática",
        ligada: "Ligada: a nuvem escolhe a conta de cada computador pelas regras abaixo.",
        desligada: "Desligada: cada computador fica na conta que está. Só computador sem conta recebe uma.",
        rotulo: "Ligar a troca automática",
      },
      modo: {
        titulo: "Modo",
        descricao: "Quando passar para a próxima conta.",
        valendo: "Valendo",
        limite:
          "Fica na conta até ela chegar a 100% (ou uma sessão ser barrada pelo limite) e só então passa para a próxima livre.",
        limiar:
          "Avisa quando a conta passa de {aviso} e troca ao chegar a {troca}, antes de alguma sessão ser barrada.",
        rodizio:
          "Troca de tempos em tempos (a cada {intervalo}, variando um pouco) para espalhar o uso. A troca aos {troca} continua valendo como rede de segurança.",
      },
      limiares: {
        titulo: "Limiares",
        descricao: "Valem para a maior janela da conta (5 horas, semana ou semana do modelo).",
        aviso: "Aviso",
        avisoDica: "Acima disso a conta em uso gera um aviso, e as outras deixam de ser escolhidas.",
        troca: "Troca",
        trocaDica: "Ao chegar aqui, a nuvem passa o computador para a próxima conta livre.",
        trocaNoLimite: "No modo só no limite, a troca é aos 100%.",
      },
      rodizio: {
        titulo: "Rodízio",
        intervalo: "Trocar a cada",
        faixa: "O horário varia um pouco, de {min} a {max}. Cerca de {n} trocas por dia.",
        proxima: "Próxima troca do rodízio {quando}",
        ordem: "Para qual conta",
        aleatoria: "Sorteada",
        aleatoriaDica: "Uma conta livre qualquer, abaixo do aviso.",
        menor_uso: "A menos usada",
        menor_usoDica: "A conta livre com a menor janela cheia.",
      },
      ordem: {
        titulo: "Ordem de preferência",
        descricao:
          "A nuvem escolhe de cima para baixo entre as contas livres: abaixo do aviso, fora de outro computador, dentro da agenda e do teto. A conta de reserva só entra quando nenhuma outra estiver livre.",
        subir: "Subir {conta}",
        descer: "Descer {conta}",
        reserva: "Reserva",
        pausada: "pausada",
      },
      agenda: {
        titulo: "Agenda e teto por conta",
        descricao: "Horários em que cada conta pode ser escolhida e o máximo da semana que ela pode gastar.",
        editar: "Editar",
        semTeto: "sem teto",
        fuso: "Fuso da agenda",
      },
      criticas: {
        titulo: "Sessões críticas",
        descricao:
          "Para o que não pode parar (monitoramento, correção, atendimento). Quando todas as contas passam do gatilho, as sessões comuns esperam e só as críticas seguem, gastando o que sobra. Nenhuma conta fica parada esperando.",
        ligar: "Segurar as sessões comuns quando faltar folga",
        ligarDica: "Desligado, todas as sessões seguem até as contas acabarem.",
        gatilho: "Gatilho",
        gatilhoDica: "Quando nenhuma conta estiver abaixo disto, só as críticas seguem. Quando uma conta voltar a ter folga, as comuns voltam sozinhas.",
        agora: "Agora só as críticas seguem",
        comoMarcar: "Como marcar uma sessão",
        naSessao: "Dentro da sessão, digite:",
        naRotina: "Em rotinas abertas por script, ponha isto antes do comando:",
        noTerminal: "Ou, no terminal do computador, com o id da sessão:",
      },
      prioridade: {
        titulo: "Prioridade dos projetos",
        descricao:
          "Cada projeto pode ter prioridade alta, normal ou baixa (em Projetos). Quando as contas estão curtas, as conversas dos projetos de prioridade baixa esperam primeiro, para sobrar conta para os outros, e as de prioridade alta nunca esperam por essa regra. Enquanto todos os projetos forem de prioridade normal, nada muda.",
        gatilho: "Gatilho da prioridade baixa",
        gatilhoDica:
          "As conversas dos projetos de prioridade baixa esperam quando nenhuma conta estiver abaixo deste uso, e continuam sozinhas quando uma conta volta a ter folga. Com as sessões críticas ligadas, elas também esperam sempre que as comuns esperarem.",
      },
      aproveitar: {
        titulo: "Sobra que vai renovar",
        descricao:
          "A semana de cada conta renova num dia diferente, e o que sobra quando ela renova se perde. Com isto ligado, na hora de trocar o Reveza escolhe primeiro, entre as contas livres, a que renova a semana logo e ainda tem folga. A conta preferida deste computador continua primeiro e a de reserva continua por último. A opção passa na frente da sua ordem das contas e da troca dentro da mesma organização (que poupa o reenvio das conversas abertas).",
        ligar: "Usar primeiro a conta que vai renovar",
        ligarDica: "Desligado, a escolha segue a ordem de sempre.",
        horas: "Renova em até",
        horasValor: "{n} h",
        horasDica:
          "Só entra a conta que renova a semana dentro deste prazo e ainda está pelo menos 20 pontos abaixo do ponto de troca (e do teto da semana dela, se houver), para não trocar de novo logo depois. Se duas entrarem, vem a que renova antes.",
      },
      ajustes: {
        titulo: "Mais ajustes",
        espera: "Espera mínima entre trocas",
        esperaDica: "Do mesmo computador, para não trocar à toa. Não vale quando uma sessão bate no limite.",
        intervalo: "Tempo de atualização",
        intervaloDica:
          "De quanto em quanto tempo cada computador conversa com a nuvem: manda o uso, recebe a troca e os pedidos do painel. Menor responde mais rápido; maior faz menos pedidos.",
        retomar: "Retomar sozinho sessões de terminal",
        retomarDica:
          "Quando uma sessão sem tela parar no limite, o computador a roda de novo na conta nova, em até 2 horas. Ela continua com a configuração padrão do assistente neste computador, não com as opções com que foi aberta.",
        cederDormindo: "Emprestar a conta de um computador fora do ar",
        cederDormindoDica:
          "Quando um computador dorme, desliga ou fica sem rede, a conta com folga dele vai para um computador que chegou ao limite e não tem outra livre. Ela só sai depois que o login guardado dele vence, em geral de 2 a 8 horas depois da última notícia: antes disso, ele pode estar em uso sem falar com a nuvem. Se ele acordar sozinho e renovar o login, demora mais, ou não sai. Quando ele voltar, a nuvem manda outra conta para ele. Com esta opção desligada, a conta espera por ele.",
        cederDormindoAviso:
          "Ligado, quem renova o login é o Reveza, e não as sessões. Ao acordar o computador, a primeira mensagem pode pedir login por alguns segundos: mande de novo. Se o Reveza parar num computador, ou a nuvem ficar horas sem responder, as sessões dele pedem login quando o acesso vencer: entre com /login.",
        segundos: "{n} s",
      },
      custo:
        "Trocar muito custa: cada troca faz a sessão aberta reler a conversa inteira na conta nova, porque o cache de uma conta não passa para outra. Limiares altos e rodízio espaçado gastam menos.",
      salvar: {
        pendente: "Alterações não salvas",
        salvo: "Troca automática salva",
      },
    },
  },
  en: {
    troca: {
      descricao:
        "When and to which account each computer switches. The cloud decides, every minute and whenever new usage arrives or a session hits the limit.",
      auto: {
        titulo: "Auto switch",
        ligada: "On: the cloud picks each computer's account using the rules below.",
        desligada: "Off: each computer stays on its current account. Only a computer without one gets an account.",
        rotulo: "Turn auto switch on",
      },
      modo: {
        titulo: "Mode",
        descricao: "When to move to the next account.",
        valendo: "Active",
        limite:
          "Stays on the account until it reaches 100% (or a session is blocked by the limit) and only then moves to the next free one.",
        limiar: "Warns when the account passes {aviso} and switches at {troca}, before any session gets blocked.",
        rodizio:
          "Switches from time to time (every {intervalo}, varying a bit) to spread usage. The switch at {troca} still works as a safety net.",
      },
      limiares: {
        titulo: "Thresholds",
        descricao: "They apply to the account's fullest window (5 hours, week or model week).",
        aviso: "Warning",
        avisoDica: "Above this, the account in use raises a warning and the others stop being chosen.",
        troca: "Switch",
        trocaDica: "When it gets here, the cloud moves the computer to the next free account.",
        trocaNoLimite: "In only-at-the-limit mode, the switch happens at 100%.",
      },
      rodizio: {
        titulo: "Rotation",
        intervalo: "Switch every",
        faixa: "The time varies a bit, from {min} to {max}. About {n} switches per day.",
        proxima: "Next rotation switch {quando}",
        ordem: "To which account",
        aleatoria: "Random",
        aleatoriaDica: "Any free account below the warning.",
        menor_uso: "Least used",
        menor_usoDica: "The free account with the emptiest window.",
      },
      ordem: {
        titulo: "Preference order",
        descricao:
          "The cloud chooses top to bottom among free accounts: below the warning, not on another computer, within schedule and cap. The backup account only comes in when no other is free.",
        subir: "Move {conta} up",
        descer: "Move {conta} down",
        reserva: "Backup",
        pausada: "paused",
      },
      agenda: {
        titulo: "Schedule and cap per account",
        descricao: "Hours when each account can be chosen and the most of the week it can spend.",
        editar: "Edit",
        semTeto: "no cap",
        fuso: "Schedule time zone",
      },
      criticas: {
        titulo: "Critical sessions",
        descricao:
          "For what can't stop (monitoring, fixes, support). When every account passes the trigger, regular sessions wait and only critical ones keep going, using what is left. No account sits idle waiting.",
        ligar: "Hold regular sessions when room runs out",
        ligarDica: "Off, every session keeps going until the accounts run out.",
        gatilho: "Trigger",
        gatilhoDica: "When no account is below this, only critical sessions run. When an account has room again, regular ones come back on their own.",
        agora: "Only critical sessions are running now",
        comoMarcar: "How to mark a session",
        naSessao: "Inside the session, type:",
        naRotina: "In routines started by a script, put this before the command:",
        noTerminal: "Or, in the computer's terminal, with the session id:",
      },
      prioridade: {
        titulo: "Project priority",
        descricao:
          "Each project can have high, normal or low priority (in Projects). When accounts run short, conversations of low priority projects wait first, so other projects keep an account, and high priority ones never wait because of this rule. While every project has normal priority, nothing changes.",
        gatilho: "Low priority trigger",
        gatilhoDica:
          "Conversations of low priority projects wait when no account is below this usage, and resume on their own when an account has headroom again. With critical sessions on, they also wait whenever regular ones do.",
      },
      aproveitar: {
        titulo: "Leftover about to renew",
        descricao:
          "Each account's week renews on a different day, and whatever is left when it renews is lost. With this on, when switching Reveza first picks, among the free accounts, the one whose week renews soon and still has room. This computer's preferred account still comes first and the reserve account still comes last. The option goes ahead of your account order and of switching within the same organization (which spares resending open conversations).",
        ligar: "Use the account about to renew first",
        ligarDica: "Off, the choice follows the usual order.",
        horas: "Renews within",
        horasValor: "{n} h",
        horasDica:
          "Only an account whose week renews within this window and is still at least 20 points below the switch point (and below its own weekly cap, if any) counts, so it doesn't switch again right after. If two qualify, the one that renews first comes first.",
      },
      ajustes: {
        titulo: "More settings",
        espera: "Minimum wait between switches",
        esperaDica: "For the same computer, to avoid pointless switching. Doesn't apply when a session hits the limit.",
        intervalo: "Update interval",
        intervaloDica:
          "How often each computer talks to the cloud: sends usage, receives the switch and the panel's requests. Shorter answers faster; longer makes fewer requests.",
        retomar: "Resume terminal sessions on their own",
        retomarDica:
          "When a headless session stops at the limit, the computer runs it again on the new account, within 2 hours. It continues with the assistant's default settings on this computer, not with the options it was started with.",
        cederDormindo: "Lend the account of a computer that is offline",
        cederDormindoDica:
          "When a computer sleeps, shuts down or loses its connection, its account with room goes to a computer that hit the limit and has no other free one. It only leaves after the login held for that computer expires, usually 2 to 8 hours after it was last seen: before that, it may be in use without reaching the cloud. If it wakes up on its own and renews the login, it takes longer, or does not leave. When it comes back, the cloud sends it another account. With this option off, the account waits for it.",
        cederDormindoAviso:
          "On, Reveza renews the login instead of the sessions. When the computer wakes up, the first message may ask you to sign in for a few seconds: send it again. If Reveza stops on a computer, or the cloud does not answer for hours, its sessions ask you to sign in once their access expires: use /login.",
        segundos: "{n} s",
      },
      custo:
        "Switching a lot costs: each switch makes the open session reread the whole conversation on the new account, because one account's cache doesn't carry over. High thresholds and spaced rotation spend less.",
      salvar: {
        pendente: "Unsaved changes",
        salvo: "Auto switch saved",
      },
    },
  },
})
