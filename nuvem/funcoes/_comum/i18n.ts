// Os textos dos alertas que saem pelos canais, em português e em inglês. A nuvem grava o texto do evento em português
// (SQL); a língua do alerta é a da instalação (config `idioma`, que a 0026 devolve em alertas_pendentes). Os dados do
// evento trazem ids, não nomes: para o inglês, o nome do computador e o e-mail da conta saem do texto original.
export type Idioma = "pt-BR" | "en";

export interface EventoTexto { tipo: string; texto: string; dados?: Record<string, any> | null }

/** "en" e "en-US" viram inglês; qualquer outra coisa (ou nada) fica no português, o padrão. */
export function idiomaDe(valor: unknown): Idioma {
  return /^en\b/i.test(String(valor ?? "")) ? "en" : "pt-BR";
}

/** O motivo da troca (texto da nuvem, em português) em inglês; o que não se conhece segue como veio. */
export function motivoEmIngles(motivo: string): string {
  const m = motivo.trim();
  const chegou = /^chegou a (\d+(?:[.,]\d+)?)%$/.exec(m);
  if (chegou) return `reached ${chegou[1]}%`;
  const mapa: Record<string, string> = {
    "a sessão bateu o limite": "the session hit the limit",
    "rodízio do dia": "rotation",
    "pedido pelo painel": "requested from the panel",
    "pedido pela API": "requested through the API",
    "computador sem conta": "computer without an account",
    "conta que já estava no computador": "account already on the computer",
    "parado: cedeu a conta a um computador no limite": "idle: gave its account to a computer at the limit",
    "recebeu a conta de um computador parado": "got the account of an idle computer",
    "fora do ar: cedeu a conta a um computador no limite": "offline: gave its account to a computer at the limit",
    "recebeu a conta de um computador fora do ar": "got the account of an offline computer",
    "a conta em uso passou do limite da semana dela": "the account in use passed its weekly limit",
    "a conta em uso está fora da agenda dela": "the account in use is outside its schedule",
  };
  return Object.hasOwn(mapa, m) ? mapa[m]! : m;
}

// "05/10 14:30" (DD/MM, como a nuvem grava) vira "Oct 5, 14:30": em inglês DD/MM seria lido como MM/DD.
function dataEmIngles(data: string): string {
  const m = /^(\d{1,2})\/(\d{1,2}) (\d{1,2}:\d{2})$/.exec(data.trim());
  const meses = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mes = m ? meses[Number(m[2]) - 1] : undefined;
  return m && mes ? `${mes} ${Number(m[1])}, ${m[3]}` : data;
}

const nomeDoPc = (nome: string) => (nome === "um computador" ? "a computer" : `computer ${nome}`);

const MENSAGENS_ATUALIZACAO = {
  sozinha: (nome: string, para: string) =>
    `The automatic update of ${nome} to ${para} didn't finish. The other computers won't update on their own until someone checks and turns the option back on.`,
  voltou: (nome: string, para: string) =>
    `The automatic update of ${nome} to ${para} failed and rolled back to the previous version. The other computers won't update on their own until someone checks and turns the option back on.`,
};

// Um texto em inglês por tipo de evento e motivo; devolve null quando não dá para montar (o texto original vale).
function emIngles(e: EventoTexto): string | null {
  const d = e.dados ?? {};
  const texto = String(e.texto ?? "");
  if (e.tipo === "limite") return "A session hit the limit.";
  if (e.tipo === "troca") {
    const m = /^Troca: (.+) → (.+) \((.+)\)\.$/s.exec(texto);
    if (!m) return null;
    const conta = (c: string) => (c === "nenhuma" ? "none" : c);
    const motivo = typeof d.motivo === "string" && d.motivo ? d.motivo : m[3]!;
    return `Switch: ${conta(m[1]!)} → ${conta(m[2]!)} (${motivoEmIngles(motivo)}).`;
  }
  if (e.tipo !== "alerta") return null;
  switch (d.motivo) {
    case "sem_livre": {
      const inicio = "No free account to switch to.";
      // 0070: a folga que existe e está reservada a um projeto (a nuvem de antes não manda os campos)
      if (typeof d.reservadas !== "number" || d.reservadas < 1 || typeof d.projetos !== "string" || !d.projetos) return inicio;
      // as conversas do projeto estão aqui, mas fora da conta dele: o conserto é reabrir o programa
      if (typeof d.fora === "string" && d.fora) {
        return `${inicio} There is an account with room in the project (${d.projetos}), but the conversations of ${d.fora} are running on this computer's account instead of the project's: close and reopen the program they run in.`;
      }
      return d.reservadas === 1
        ? `${inicio} 1 account with room is reserved for a project (${d.projetos}): take it out of the project in the panel so this computer can use it.`
        : `${inicio} ${d.reservadas} accounts with room are reserved for a project (${d.projetos}): take one of them out of the project in the panel so this computer can use it.`;
    }
    case "fora_da_trilha": {
      const m = /^As conversas de (.+) no computador (.+) estão na conta do computador, /s.exec(texto);
      const onde = m ? `The conversations of ${m[1]} on computer ${m[2]}` : "The conversations of a project on a computer";
      return `${onde} are running on the computer's account instead of the project's: the program they run in opened without the Reveza launcher. Close and reopen that program.`;
    }
    case "troca_pedida_saiu": {
      const m = /^A troca pedida de (.+) para (\S+) não aconteceu/s.exec(texto);
      const qual = m ? `The requested switch of ${m[1]} to ${m[2]}` : "A requested account switch";
      return d.porque === "venceu"
        ? `${qual} didn't happen in 30 minutes: the account wasn't released in time. Check that the computer is on and whether a project session is still open on it, then ask again.`
        : `${qual} didn't happen: the account can no longer be used on that computer. Check it in the panel.`;
    }
    case "folga_acabando": {
      const pct = typeof d.pct === "number" ? ` (${Math.round(d.pct)}%)` : "";
      const inicio = typeof d.email === "string" && d.email
        ? (typeof d.pct === "number" ? `Running low: only ${d.email} still has room${pct}.` : `Running low: only ${d.email} may have room (no reading right now).`)
        : "Running low: no account has room right now.";
      const proxima = typeof d.proxima_email === "string" && d.proxima_email && typeof d.libera_txt === "string" && d.libera_txt
        ? ` Next to free up: ${d.proxima_email} on ${dataEmIngles(d.libera_txt)}.`
        : "";
      return inicio + proxima;
    }
    case "computador_parado": {
      const m = /^O computador (.+) não dá notícia desde (.+)\.$/s.exec(texto);
      if (!m) return "A computer has stopped checking in.";
      return `Computer ${m[1]} hasn't checked in since ${dataEmIngles(m[2]!)}.`;
    }
    case "precisa_login": {
      const m = /^(.+) precisa entrar de novo\.$/s.exec(texto);
      return m ? `${m[1]} needs to sign in again.` : "An account needs to sign in again.";
    }
    case "login_vence": {
      // 0078: até quando vale o login de cada conta; as datas vêm prontas, no fuso da instalação
      const ok = (v: unknown): v is string => typeof v === "string" && v !== "";
      const contas = (Array.isArray(d.contas) ? d.contas : []).filter((c: any) => c && ok(c.email) && ok(c.desde_txt) && ok(c.ate_txt));
      if (!contas.length) return "An account's sign-in is about to expire. Sign in to it again under Accounts.";
      const frase = (c: any) => c.situacao === "passou"
        ? `its date passed on ${dataEmIngles(c.ate_txt)}, and it may stop working at any time`
        : c.situacao === "ja"
          ? `it may stop working at any time, and it ends on ${dataEmIngles(c.ate_txt)}`
          : `it may stop working from ${dataEmIngles(c.desde_txt)} on, and it ends on ${dataEmIngles(c.ate_txt)}`;
      const curta = (c: any) => c.situacao === "passou"
        ? `at any time (its date passed on ${dataEmIngles(c.ate_txt)})`
        : c.situacao === "ja" ? `at any time now (ends on ${dataEmIngles(c.ate_txt)})` : `from ${dataEmIngles(c.desde_txt)} on`;
      const total = typeof d.total === "number" && d.total > contas.length ? d.total : contas.length;
      const faltam = total > contas.length ? `\nand ${total - contas.length} more` : "";
      return total === 1
        ? `The sign-in for ${contas[0].email} is about to expire: ${frase(contas[0])}. Sign in to it again under Accounts.`
        : `The sign-ins for ${total} accounts are about to expire. Sign in to them again under Accounts. When each may stop working:\n${contas.map((c: any) => `${c.email}: ${curta(c)}`).join("\n")}${faltam}`;
    }
    case "uso_estranho": {
      const fora = "It may be use outside Reveza (website, app or another computer without it).";
      const ok = (v: unknown) => typeof v === "string" && v !== "";
      if (!ok(d.email) || typeof d.pontos !== "number" || !ok(d.de_txt) || !ok(d.ate_txt)) {
        return `An account's usage went up with no reply through Reveza. ${fora}`;
      }
      return `Account ${d.email} went up ${d.pontos} points in the 5-hour window between ${dataEmIngles(d.de_txt)} and ${dataEmIngles(d.ate_txt)} with no reply through Reveza. ${fora}`;
    }
    case "troca_falhou": {
      const completa = /^No computador (.+?), a troca para (.+?) não firmou: a conta em uso continua (.+)\. Confira no painel\.$/s.exec(texto);
      if (completa) {
        return `On computer ${completa[1]}, the switch to ${completa[2]} didn't take: the account in use is still ${completa[3]}. Check the panel.`;
      }
      const sem = /^No computador (.+?), a troca para (.+?) não firmou\. Confira no painel\.$/s.exec(texto);
      if (sem) return `On computer ${sem[1]}, the switch to ${sem[2]} didn't take. Check the panel.`;
      const generica = /^No computador (.+?), uma troca de conta não firmou\. Confira no painel\.$/s.exec(texto);
      return generica ? `On computer ${generica[1]}, an account switch didn't take. Check the panel.` : null;
    }
    case "atualizacao_falhou": {
      const para = typeof d.para === "string" && d.para ? d.para : "?";
      if (d.parte === "etapa") {
        // 0.24.0: a versão nova rodou primeiro num computador e teve problema; o nome vem do texto, a hora do erro
        const m = /^A \S+ rodou primeiro em (.+?) e teve problema:/s.exec(texto);
        const nome = m ? nomeDoPc(m[1]!) : "a computer";
        const erro = typeof d.erro === "string" ? d.erro : "";
        let causa = "";
        if (d.razao === "troca_falhou") {
          const h = /em (\d{1,2}\/\d{1,2} \d{1,2}:\d{2})$/.exec(erro);
          causa = h ? `: an account switch didn't take on it on ${dataEmIngles(h[1]!)}` : ": an account switch didn't take on it";
        } else if (d.razao === "voltou") {
          const v = /para a (\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(erro);
          causa = v ? `: it went back to ${v[1]}` : ": it went back to the previous version";
        }
        return `${para} ran first on ${nome} and had a problem${causa}. The other computers won't update on their own until someone checks and chooses Resume (Computers, Update).`;
      }
      if (d.parte === "nuvem") {
        const erro = typeof d.erro === "string" && d.erro ? d.erro : "no reason given";
        return `The cloud update to ${para} stopped: ${erro}. Nothing was left half done (each migration applies fully or not at all); the cloud stays on the previous version, and the computers wait.`;
      }
      if (d.parte === "publicacao") {
        const m = /^A publicação das funções e do painel da \S+ em (.+?) não (?:terminou em 45 minutos|deu certo):/s.exec(texto);
        const nome = m ? nomeDoPc(m[1]!) : "a computer";
        const espera = "the computers won't update on their own until someone asks again (Update the cloud).";
        if (typeof d.erro === "string") {
          const erro = d.erro || "no reason given";
          return `Publishing the functions and the panel of ${para} on ${nome} didn't work: ${erro}. The previous panel stays online; ${espera}`;
        }
        return `Publishing the functions and the panel of ${para} on ${nome} didn't finish in 45 minutes: ${espera}`;
      }
      const m = /^A atualização sozinha de (.+?) para a (\S+) não (terminou|deu certo)/s.exec(texto);
      const nome = m ? (m[1] === "um computador" ? "a computer" : m[1]!) : "a computer";
      const versao = typeof d.para === "string" && d.para ? d.para : m ? m[2]! : "?";
      return (m && m[3] === "deu certo" ? MENSAGENS_ATUALIZACAO.voltou : MENSAGENS_ATUALIZACAO.sozinha)(nome, versao);
    }
  }
  return null;
}

/**
 * O texto do evento na língua da instalação. Em português devolve o texto que a nuvem gravou, sem recompor (o
 * comportamento de sempre, byte a byte). Em inglês monta a mensagem pelo tipo e pelos dados e, se não souber montar,
 * cai no texto original.
 */
export function textoDoEvento(e: EventoTexto, idioma: unknown): string {
  if (idiomaDe(idioma) !== "en") return e.texto;
  try {
    return emIngles(e) ?? e.texto;
  } catch {
    return e.texto;
  }
}

/** Os textos fixos que a função de alertas escreve (título do resumo, testes de canal, resumo do dia). */
export function textos(idioma: unknown) {
  const en = idiomaDe(idioma) === "en";
  return {
    tituloResumo: en ? "Reveza AI · Daily summary" : "Reveza AI · resumo do dia",
    tituloTeste: en ? "Reveza AI · test" : "Reveza AI · teste",
    testeCanal: en ? "If you got this, the channel is set up correctly." : "Se chegou, o canal está certo.",
    testePush: en ? "If you got this, the notification is set up correctly." : "Se chegou, a notificação está certa.",
    testeWebhook: en ? "If you got this, the webhook is set up correctly." : "Se chegou, o webhook está certo.",
    semLeitura: en ? "no reading" : "sem leitura",
    resumo: (usd: string, trocas: number, agentes: number, contas: string) => en
      ? `Today: US$ ${usd} equivalent cost, ${trocas} ${trocas === 1 ? "switch" : "switches"}, ${agentes} ${agentes === 1 ? "agent" : "agents"}.\n${contas}`
      : `Hoje: US$ ${usd} equivalentes, ${trocas} troca(s), ${agentes} agente(s).\n${contas}`,
    local: en ? "en-US" : "pt-BR",
    // o resumo da semana (0054): às segundas, aos canais que marcaram `resumo_semana`
    tituloSemana: en ? "Reveza AI · Weekly summary" : "Reveza AI · resumo da semana",
    semana: (usd: string, antes: string, trocas: number) => en
      ? `Last 7 days: US$ ${usd} equivalent cost (the 7 days before: US$ ${antes}), ${trocas} ${trocas === 1 ? "switch" : "switches"}.`
      : `Últimos 7 dias: US$ ${usd} equivalentes (os 7 dias antes: US$ ${antes}), ${trocas} troca(s).`,
    projetosTitulo: en ? "Projects that cost the most:" : "Projetos que mais custaram:",
    semProjeto: en ? "(no project)" : "(sem projeto)",
    avisosTitulo: en ? "Alerts this week:" : "Avisos da semana:",
    semAvisos: en ? "No alerts this week." : "Nenhum aviso na semana.",
    motivos: (en
      ? { sem_livre: "no free account", folga_acabando: "running low", precisa_login: "account needs to sign in",
          computador_parado: "computer stopped checking in", troca_falhou: "switch that didn't take",
          atualizacao_falhou: "failed update", uso_estranho: "unusual use", login_vence: "sign-in expiring",
          trilha_sem_conta: "project with no free account", principal_segura: "account held by a project session",
          principal_de_outro: "computer on another computer's project account",
          fora_da_trilha: "project conversations outside its account", troca_pedida_saiu: "requested switch that didn't happen" }
      : { sem_livre: "falta de conta livre", folga_acabando: "folga acabando", precisa_login: "conta sem login",
          computador_parado: "computador parado", troca_falhou: "troca que não firmou",
          atualizacao_falhou: "atualização que falhou", uso_estranho: "uso estranho", login_vence: "login vencendo",
          trilha_sem_conta: "projeto sem conta livre", principal_segura: "conta presa por sessão de projeto",
          principal_de_outro: "computador na conta do projeto de outro",
          fora_da_trilha: "conversas de projeto fora da conta dele", troca_pedida_saiu: "troca pedida que não aconteceu" }) as Record<string, string>,
    vejaUso: en
      ? "Possible wasted spend (frequent routines, conversations that re-read too much) is on the Usage screen of the panel."
      : "O possível gasto à toa (rotina que roda muitas vezes, conversa que relê demais) está na tela Uso do painel.",
  };
}
