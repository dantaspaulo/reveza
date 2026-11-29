import { secao } from "../secao"

// 0.23.1 (item 8): o cartão do conselheiro de contas, na tela Contas.
export default secao({
  pt: {
    conselho: {
      titulo: "Conselheiro de contas",
      descricao:
        "Sugestões a partir das últimas 4 semanas de uso, por tipo de plano. São só sugestões: o Reveza não muda nada sozinho por causa delas.",
      carregando: "Lendo as últimas semanas de uso...",
      erro: "Não deu para ler o uso das últimas semanas. Tente de novo em instantes.",
      tentar: "Tentar de novo",
      nuvemAntiga: "Atualize a nuvem para ver o conselheiro de contas (ele chegou na versão 0.23.1).",
      semPlano: "Plano não informado",
      semContas: "Nenhuma conta para aconselhar.",
      selo: {
        comprar: "Comprar mais",
        sobra: "Pode sobrar",
        emDia: "Em dia",
        poucaLeitura: "Pouca leitura",
        irregular: "Leitura irregular",
        parado: "Sem uso",
      },
      ativas: { zero: "Nenhuma conta ativa.", um: "1 conta ativa.", outros: "{n} contas ativas." },
      cheia: {
        um: "A semana mais cheia equivaleu a {n} conta cheia; a mediana, {mediana}.",
        outros: "A semana mais cheia equivaleu a {n} contas cheias; a mediana, {mediana}.",
      },
      cheiaPeloMenos: {
        um: "A semana mais cheia equivaleu a pelo menos {n} conta cheia (alguma conta chegou ao limite); a mediana, {mediana}.",
        outros:
          "A semana mais cheia equivaleu a pelo menos {n} contas cheias (alguma conta chegou ao limite); a mediana, {mediana}.",
      },
      precisa: {
        um: "Com 15% de folga, o grupo precisa de 1 conta.",
        outros: "Com 15% de folga, o grupo precisa de {n} contas.",
      },
      comprar: {
        um: "Vale comprar mais 1 conta deste plano.",
        outros: "Vale comprar mais {n} contas deste plano.",
      },
      comprarPeloMenos: {
        um: "Vale comprar pelo menos mais 1 conta deste plano.",
        outros: "Vale comprar pelo menos mais {n} contas deste plano.",
      },
      porFalta: {
        um: "Faltou conta em 1 dia dos últimos 14.",
        outros: "Faltou conta em {n} dias dos últimos 14.",
      },
      porCheia: "A semana mais cheia passou de 90% das contas ativas.",
      sobram: "Parecem sobrar: {contas}.",
      emDia: "O número de contas está de acordo com o uso.",
      bloqueio: {
        faltaRecente: "Pode haver conta sobrando, mas faltou conta nos últimos 14 dias: por isso não sugerimos tirar nenhuma.",
        semanasFora: "Pode haver conta sobrando, mas só sugerimos tirar com pelo menos 3 das 4 semanas com leitura boa.",
      },
      poucaLeitura: {
        um: "Ainda há pouca leitura: falta 1 dia para o primeiro conselho.",
        outros: "Ainda há pouca leitura: faltam {n} dias para o primeiro conselho.",
      },
      irregularGrupo: "A leitura deste grupo veio irregular nas últimas semanas: sem conselho por enquanto.",
      parado: "Sem contas ativas e sem uso nas últimas 4 semanas.",
      irregulares: {
        um: "1 semana de uma conta com leitura irregular ficou fora da conta.",
        outros: "{n} semanas de conta com leitura irregular ficaram fora da conta.",
      },
      semanas: "Semanas, da mais antiga à mais recente, em contas cheias: {lista}.",
      semanaFora: "fora",
      semLeitura: "Sem leitura suficiente para entrar no conselho: {contas}.",
      protegidas: "Presas a um projeto separado, nunca sugeridas para tirar: {contas}.",
      aParte: "À parte: {contas}.",
      estado: {
        pausada: "pausada",
        reserva: "reserva",
        entrar_de_novo: "precisa entrar de novo",
        removida: "saindo do Reveza",
      },
      faltaSemGrupo: {
        um: "Faltou conta em 1 dia dos últimos 14, mas o aviso não diz de qual plano. Por isso o conselheiro não sugere compra pela falta nem tirar conta.",
        outros:
          "Faltou conta em {n} dias dos últimos 14, mas o aviso não diz de qual plano. Por isso o conselheiro não sugere compra pela falta nem tirar conta.",
      },
    },
  },
  en: {
    conselho: {
      titulo: "Account advisor",
      descricao:
        "Suggestions from the last 4 weeks of usage, by plan type. They are only suggestions: Reveza changes nothing on its own because of them.",
      carregando: "Reading the last weeks of usage...",
      erro: "Could not read the usage of the last weeks. Try again in a moment.",
      tentar: "Try again",
      nuvemAntiga: "Update the cloud to see the account advisor (it arrived in version 0.23.1).",
      semPlano: "Plan not reported",
      semContas: "No accounts to advise on.",
      selo: {
        comprar: "Buy more",
        sobra: "May have spare",
        emDia: "On track",
        poucaLeitura: "Little data",
        irregular: "Irregular readings",
        parado: "No usage",
      },
      ativas: { zero: "No active accounts.", um: "1 active account.", outros: "{n} active accounts." },
      cheia: {
        um: "The busiest week used the equivalent of {n} full account; the median, {mediana}.",
        outros: "The busiest week used the equivalent of {n} full accounts; the median, {mediana}.",
      },
      cheiaPeloMenos: {
        um: "The busiest week used the equivalent of at least {n} full account (some account hit its limit); the median, {mediana}.",
        outros:
          "The busiest week used the equivalent of at least {n} full accounts (some account hit its limit); the median, {mediana}.",
      },
      precisa: {
        um: "With 15% headroom, the group needs 1 account.",
        outros: "With 15% headroom, the group needs {n} accounts.",
      },
      comprar: {
        um: "Consider buying 1 more account of this plan.",
        outros: "Consider buying {n} more accounts of this plan.",
      },
      comprarPeloMenos: {
        um: "Consider buying at least 1 more account of this plan.",
        outros: "Consider buying at least {n} more accounts of this plan.",
      },
      porFalta: {
        um: "No account was free on 1 day of the last 14.",
        outros: "No account was free on {n} days of the last 14.",
      },
      porCheia: "The busiest week went over 90% of the active accounts.",
      sobram: "These seem spare: {contas}.",
      emDia: "The number of accounts matches the usage.",
      bloqueio: {
        faltaRecente: "There may be a spare account, but no account was free in the last 14 days: so we suggest removing none.",
        semanasFora: "There may be a spare account, but we only suggest removing one with at least 3 of the 4 weeks well read.",
      },
      poucaLeitura: {
        um: "Not enough data yet: 1 day left until the first advice.",
        outros: "Not enough data yet: {n} days left until the first advice.",
      },
      irregularGrupo: "This group's readings were irregular in the last weeks: no advice for now.",
      parado: "No active accounts and no usage in the last 4 weeks.",
      irregulares: {
        um: "1 week of an account with irregular readings was left out.",
        outros: "{n} account weeks with irregular readings were left out.",
      },
      semanas: "Weeks, oldest to newest, in full accounts: {lista}.",
      semanaFora: "out",
      semLeitura: "Not enough readings to be advised on: {contas}.",
      protegidas: "Bound to a separate project, never suggested for removal: {contas}.",
      aParte: "Set aside: {contas}.",
      estado: {
        pausada: "paused",
        reserva: "reserve",
        entrar_de_novo: "needs to sign in again",
        removida: "leaving Reveza",
      },
      faltaSemGrupo: {
        um: "No account was free on 1 day of the last 14, but the alert does not say which plan. So the advisor suggests neither buying because of it nor removing accounts.",
        outros:
          "No account was free on {n} days of the last 14, but the alert does not say which plan. So the advisor suggests neither buying because of it nor removing accounts.",
      },
    },
  },
})
