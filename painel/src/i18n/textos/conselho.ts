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
      erroCadastro:
        "Não deu para ler o cadastro de projetos, que o conselheiro usa para proteger as contas presas a um projeto. Tente de novo em instantes.",
      desatualizado: "Não deu para atualizar a leitura: o conselho abaixo é a leitura de {hora}.",
      lidaEm: "Leitura de {hora}.",
      tentar: "Tentar de novo",
      nuvemAntiga: "Atualize a nuvem para ver o conselheiro de contas (ele chegou na versão 0.23.1).",
      semPlano: "Plano não informado",
      semContas: "Nenhuma conta para aconselhar.",
      selo: {
        comprar: "Comprar mais",
        reativar: "Reativar",
        apertado: "Sem folga",
        sobra: "Pode sobrar",
        sobraEmEspera: "Sobra em espera",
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
        um: "A semana mais cheia equivaleu a pelo menos {n} conta cheia; a mediana, {mediana}.",
        outros:
          "A semana mais cheia equivaleu a pelo menos {n} contas cheias; a mediana, {mediana}.",
      },
      precisa: {
        um: "Com 15% de folga, o grupo precisa de 1 conta.",
        outros: "Com 15% de folga, o grupo precisa de {n} contas.",
      },
      peloMenosLimite: "Alguma conta chegou ao limite numa semana perto da mais cheia: o uso real pode ter sido maior.",
      peloMenosRemocao:
        "Uma conta removida levou junto o histórico de uso: as semanas de antes da remoção podem ter sido maiores.",
      apertado: "Ainda não vale comprar (não faltou conta e nenhuma semana passou de 90%), mas não há folga: acompanhe.",
      apertadoComFalta:
        "Ainda não vale comprar (nenhuma semana passou de 90%, e a falta de conta dos últimos 14 dias não basta para dizer comprar), mas não há folga: acompanhe.",
      reservas: {
        um: "1 conta de reserva entra sozinha quando falta outra.",
        outros: "{n} contas de reserva entram sozinhas quando falta outra.",
      },
      reativarFolga: {
        um: "Para ter folga, dá para reativar 1 das contas à parte.",
        outros: "Para ter folga, dá para reativar {n} das contas à parte.",
      },
      reativar: {
        um: "Antes de comprar, reative 1 das contas à parte (pausada ou que precisa entrar de novo).",
        outros: "Antes de comprar, reative {n} das contas à parte (pausadas ou que precisam entrar de novo).",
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
      porCheia: "A semana mais cheia passou de 90% das contas em uso (ativas e de reserva).",
      sobram: "Parecem sobrar: {contas}.",
      emDia: "O número de contas está de acordo com o uso.",
      bloqueio: {
        faltaRecente: "Pode haver conta sobrando, mas faltou conta nos últimos 14 dias: por isso não sugerimos tirar nenhuma.",
        semanasFora: "Pode haver conta sobrando, mas só sugerimos tirar com pelo menos 3 das 4 semanas com leitura boa.",
        remocaoRecente:
          "Pode haver conta sobrando, mas uma conta foi removida nas últimas 4 semanas: só sugerimos tirar outra quando as 4 semanas forem de depois da remoção.",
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
      erroCadastro:
        "Could not read the project list, which the advisor uses to protect accounts tied to a project. Try again in a moment.",
      desatualizado: "Could not refresh the reading: the advice below is from the reading of {hora}.",
      lidaEm: "Read on {hora}.",
      tentar: "Try again",
      nuvemAntiga: "Update the cloud to see the account advisor (it arrived in version 0.23.1).",
      semPlano: "Plan not reported",
      semContas: "No accounts to advise on.",
      selo: {
        comprar: "Buy more",
        reativar: "Bring back",
        apertado: "No headroom",
        sobra: "May have spare",
        sobraEmEspera: "Spare on hold",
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
        um: "The busiest week used the equivalent of at least {n} full account; the median, {mediana}.",
        outros:
          "The busiest week used the equivalent of at least {n} full accounts; the median, {mediana}.",
      },
      precisa: {
        um: "With 15% headroom, the group needs 1 account.",
        outros: "With 15% headroom, the group needs {n} accounts.",
      },
      peloMenosLimite: "Some account hit its limit in a week close to the busiest one: the real usage may have been higher.",
      peloMenosRemocao: "A removed account took its usage history with it: the weeks before the removal may have been busier.",
      apertado: "Not worth buying yet (no shortage and no week above 90%), but there is no headroom: keep an eye on it.",
      apertadoComFalta:
        "Not worth buying yet (no week above 90%, and the account shortage of the last 14 days is not enough to suggest buying), but there is no headroom: keep an eye on it.",
      reservas: {
        um: "1 reserve account steps in on its own when another runs out.",
        outros: "{n} reserve accounts step in on their own when another runs out.",
      },
      reativarFolga: {
        um: "For some headroom, you can bring back 1 of the accounts set aside.",
        outros: "For some headroom, you can bring back {n} of the accounts set aside.",
      },
      reativar: {
        um: "Before buying, bring back 1 of the accounts set aside (paused or needing to sign in again).",
        outros: "Before buying, bring back {n} of the accounts set aside (paused or needing to sign in again).",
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
      porCheia: "The busiest week went over 90% of the accounts in use (active and reserve).",
      sobram: "These seem spare: {contas}.",
      emDia: "The number of accounts matches the usage.",
      bloqueio: {
        faltaRecente: "There may be a spare account, but no account was free in the last 14 days: so we suggest removing none.",
        semanasFora: "There may be a spare account, but we only suggest removing one with at least 3 of the 4 weeks well read.",
        remocaoRecente:
          "There may be a spare account, but an account was removed in the last 4 weeks: we only suggest removing another once all 4 weeks come after the removal.",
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
