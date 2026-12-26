// A língua dos alertas que saem pelos canais: a da instalação (alertas_pendentes devolve `idioma`).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as alertas from "../alertas/index.ts";
import { idiomaDe, motivoEmIngles, textoDoEvento, textos } from "../_comum/i18n.ts";

function supabaseFalso(rotas) {
  const chamadas = [];
  const f = async (url, init = {}) => {
    const corpo = init.body && typeof init.body === "string" ? (() => { try { return JSON.parse(init.body); } catch { return init.body; } })() : init.body;
    chamadas.push({ url, metodo: init.method ?? "GET", corpo, headers: init.headers ?? {} });
    for (const [padrao, resp] of rotas) {
      if (url.includes(padrao)) {
        const r = typeof resp === "function" ? resp(corpo, init) : resp;
        return new Response(JSON.stringify(r.body ?? r), { status: r.status ?? 200 });
      }
    }
    return new Response(JSON.stringify({ message: "nao esperado " + url }), { status: 500 });
  };
  return { amb: { url: "https://ref.supabase.co", anon: "anon", servico: "SERVICO", fetch: f }, chamadas };
}
const jwt = (carga) => {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "HS256" })}.${b(carga)}.assinatura`;
};
const req = (url, init = {}) => new Request(url, init);

test("idiomaDe: en e en-US viram inglês; o resto, pt-BR", () => {
  for (const v of ["en", "en-US", "EN"]) assert.equal(idiomaDe(v), "en", v);
  for (const v of ["pt-BR", "pt", "fr", "", null, undefined, 3]) assert.equal(idiomaDe(v), "pt-BR", String(v));
});

test("em pt-BR o texto do evento é o original, sem recompor", () => {
  const e = { tipo: "troca", texto: "Troca: a@exemplo.com → b@exemplo.com (chegou a 95%).", dados: { motivo: "chegou a 95%" } };
  assert.equal(textoDoEvento(e, "pt-BR"), e.texto);
  assert.equal(textoDoEvento(e, undefined), e.texto);
  assert.equal(textoDoEvento({ tipo: "alerta", texto: "  texto estranho  ", dados: { motivo: "sem_livre" } }, "pt-BR"), "  texto estranho  ");
});

test("em inglês: a troca vem do texto e dos dados", () => {
  const ev = (texto, motivo) => ({ tipo: "troca", texto, dados: { motivo, computador: "c", de: "d", para: "p" } });
  assert.equal(textoDoEvento(ev("Troca: a@exemplo.com → b@exemplo.com (chegou a 95%).", "chegou a 95%"), "en"),
    "Switch: a@exemplo.com → b@exemplo.com (reached 95%).");
  assert.equal(textoDoEvento(ev("Troca: nenhuma → b@exemplo.com (computador sem conta).", "computador sem conta"), "en"),
    "Switch: none → b@exemplo.com (computer without an account).");
  assert.equal(textoDoEvento(ev("Troca: a@exemplo.com → b@exemplo.com (a sessão bateu o limite).", "a sessão bateu o limite"), "en"),
    "Switch: a@exemplo.com → b@exemplo.com (the session hit the limit).");
  assert.equal(textoDoEvento(ev("Troca: a@exemplo.com → b@exemplo.com (motivo novo).", "motivo novo"), "en"),
    "Switch: a@exemplo.com → b@exemplo.com (motivo novo).", "motivo que não se conhece segue como veio");
  assert.equal(textoDoEvento(ev("formato que ninguém previu", "x"), "en"), "formato que ninguém previu", "sem como montar: o texto original");
  assert.equal(motivoEmIngles("pedido pelo painel"), "requested from the panel");
  assert.equal(motivoEmIngles("constructor"), "constructor");
  assert.equal(motivoEmIngles("parado: cedeu a conta a um computador no limite"), "idle: gave its account to a computer at the limit");
  assert.equal(motivoEmIngles("recebeu a conta de um computador parado"), "got the account of an idle computer");
  assert.equal(motivoEmIngles("fora do ar: cedeu a conta a um computador no limite"), "offline: gave its account to a computer at the limit");
  assert.equal(motivoEmIngles("recebeu a conta de um computador fora do ar"), "got the account of an offline computer");
  // 0.26.0 (0062)
  assert.equal(motivoEmIngles("a conta em uso passou do limite da semana dela"), "the account in use passed its weekly limit");
  assert.equal(motivoEmIngles("a conta em uso está fora da agenda dela"), "the account in use is outside its schedule");
});

test("em inglês: limite, sem conta livre, computador parado e conta que precisa entrar", () => {
  assert.equal(textoDoEvento({ tipo: "limite", texto: "Uma sessão bateu o limite.", dados: {} }, "en"), "A session hit the limit.");
  assert.equal(textoDoEvento({ tipo: "alerta", texto: "Nenhuma conta livre para trocar.", dados: { motivo: "sem_livre" } }, "en"),
    "No free account to switch to.");
  // 0070: a folga reservada a um projeto
  const reservada = (reservadas, projetos) => textoDoEvento({ tipo: "alerta", texto: "x", dados: { motivo: "sem_livre", reservadas, projetos } }, "en");
  assert.equal(reservada(4, "Alfa"),
    "No free account to switch to. 4 accounts with room are reserved for a project (Alfa): take one of them out of the project in the panel so this computer can use it.");
  assert.equal(reservada(1, "Alfa"),
    "No free account to switch to. 1 account with room is reserved for a project (Alfa): take it out of the project in the panel so this computer can use it.");
  for (const [n, p] of [[0, "Alfa"], ["4", "Alfa"], [2, ""], [2, null]]) assert.equal(reservada(n, p), "No free account to switch to.");
  // 0072: as conversas do projeto rodam aqui, fora da conta dele
  const fora = (dados) => textoDoEvento({ tipo: "alerta", texto: "x", dados: { motivo: "sem_livre", reservadas: 2, projetos: "Alfa", ...dados } }, "en");
  assert.equal(fora({ fora: "Alfa / Site" }),
    "No free account to switch to. There is an account with room in the project (Alfa), but the conversations of Alfa / Site are running on this computer's account instead of the project's: close and reopen the program they run in.");
  for (const f of ["", null, 3]) assert.match(fora({ fora: f }), /2 accounts with room are reserved/);
  assert.equal(fora({ fora: "Alfa", reservadas: 0 }), "No free account to switch to.");
  assert.equal(textoDoEvento({ tipo: "alerta", texto: "O computador Mac mini não dá notícia desde 13/10 09:15.", dados: { motivo: "computador_parado" } }, "en"),
    "Computer Mac mini hasn't checked in since Oct 13, 09:15.");
  assert.equal(textoDoEvento({ tipo: "alerta", texto: "a@exemplo.com precisa entrar de novo.", dados: { motivo: "precisa_login" } }, "en"),
    "a@exemplo.com needs to sign in again.");
  assert.equal(textoDoEvento({ tipo: "alerta", texto: "outro formato", dados: { motivo: "precisa_login" } }, "en"),
    "An account needs to sign in again.");
});

test("0.34.0, em inglês: o login perto de acabar, uma conta ou várias", () => {
  const aviso = (contas) => textoDoEvento({ tipo: "alerta", texto: "x", dados: { motivo: "login_vence", contas } }, "en");
  const a = { conta: "1", email: "a@exemplo.com", prazo: 1, situacao: "antes", desde_txt: "28/12 09:05", ate_txt: "31/12 09:05" };
  assert.equal(aviso([a]),
    "The sign-in for a@exemplo.com is about to expire: it may stop working from Dec 28, 09:05 on, and it ends on Dec 31, 09:05. Sign in to it again under Accounts.");
  assert.match(aviso([{ ...a, situacao: "ja" }]), /it may stop working at any time, and it ends on Dec 31, 09:05\./);
  assert.match(aviso([{ ...a, situacao: "passou" }]), /its date passed on Dec 31, 09:05, and it may stop working at any time\./);
  assert.equal(aviso([{ ...a, situacao: "ja" }, { ...a, email: "b@exemplo.com" }, { ...a, email: "c@exemplo.com", situacao: "passou" }]),
    "The sign-ins for 3 accounts are about to expire. Sign in to them again under Accounts. When each may stop working:\n"
    + "a@exemplo.com: at any time now (ends on Dec 31, 09:05)\nb@exemplo.com: from Dec 28, 09:05 on\nc@exemplo.com: at any time (its date passed on Dec 31, 09:05)");
  const demais = textoDoEvento({ tipo: "alerta", texto: "x", dados: { motivo: "login_vence", total: 9, contas: [a] } }, "en");
  assert.match(demais, /^The sign-ins for 9 accounts are about to expire\. .*:\na@exemplo\.com: from Dec 28, 09:05 on\nand 8 more$/s);
  for (const torto of [undefined, null, [], "x", [null], [{ email: "a@exemplo.com" }]]) {
    assert.equal(aviso(torto), "An account's sign-in is about to expire. Sign in to it again under Accounts.");
  }
  // em português, o texto da nuvem sai como ela escreveu
  assert.equal(textoDoEvento({ tipo: "alerta", texto: "O login de…", dados: { motivo: "login_vence", contas: [a] } }, "pt-BR"), "O login de…");
});

test("0.28.1, em inglês: as conversas de projeto fora da conta dele e a troca pedida que não saiu", async () => {
  const { readFileSync } = await import("node:fs");
  const ler = (nome) => readFileSync(new URL(`../../migracoes/${nome}`, import.meta.url), "utf8");
  const fora = (texto) => textoDoEvento({ tipo: "alerta", texto, dados: { motivo: "fora_da_trilha" } }, "en");
  assert.equal(fora("As conversas de Alfa / Site no computador Mac estão na conta do computador, e não na do projeto: o programa em que elas rodam abriu sem o lançador do Reveza. Feche e abra de novo esse programa."),
    "The conversations of Alfa / Site on computer Mac are running on the computer's account instead of the project's: the program they run in opened without the Reveza launcher. Close and reopen that program.");
  assert.match(fora("outro formato"), /^The conversations of a project on a computer are running/);
  const saiu = (texto, porque) => textoDoEvento({ tipo: "alerta", texto, dados: { motivo: "troca_pedida_saiu", porque } }, "en");
  assert.equal(saiu("A troca pedida de Mac para a@exemplo.com não aconteceu em 30 minutos: x", "venceu"),
    "The requested switch of Mac to a@exemplo.com didn't happen in 30 minutes: the account wasn't released in time. Check that the computer is on and whether a project session is still open on it, then ask again.");
  assert.equal(saiu("A troca pedida de Mac para a@exemplo.com não aconteceu: conta pausada.", "recusada"),
    "The requested switch of Mac to a@exemplo.com didn't happen: the account can no longer be used on that computer. Check it in the panel.");
  assert.match(saiu("outro formato", "recusada"), /^A requested account switch didn't happen/);
  // o texto que a nuvem grava é o que este arquivo lê
  assert.match(ler("0072_fora_da_trilha.sql"), /As conversas de %s no computador %s estão na conta do computador, /);
  assert.match(ler("0071_troca_pedida.sql"), /A troca pedida de %s para %s não aconteceu/);
});

test("em inglês: a troca que não firmou, nas três formas do texto", () => {
  const ev = (texto) => ({ tipo: "alerta", texto, dados: { motivo: "troca_falhou" } });
  assert.equal(textoDoEvento(ev("No computador Mac do escritório, a troca para outra@exemplo.com não firmou: a conta em uso continua uma@exemplo.com. Confira no painel."), "en"),
    "On computer Mac do escritório, the switch to outra@exemplo.com didn't take: the account in use is still uma@exemplo.com. Check the panel.");
  assert.equal(textoDoEvento(ev("No computador Mac de casa, a troca para outra@exemplo.com não firmou. Confira no painel."), "en"),
    "On computer Mac de casa, the switch to outra@exemplo.com didn't take. Check the panel.");
  assert.equal(textoDoEvento(ev("No computador Mac de casa, uma troca de conta não firmou. Confira no painel."), "en"),
    "On computer Mac de casa, an account switch didn't take. Check the panel.");
});

test("em inglês: a atualização que falhou, da nuvem, da publicação e do computador", () => {
  const ev = (texto, dados) => ({ tipo: "alerta", texto, dados: { motivo: "atualizacao_falhou", ...dados } });
  assert.equal(textoDoEvento(ev("A atualização da nuvem para a 0.5.0 parou: x. Nada ficou pela metade.", { parte: "nuvem", para: "0.5.0", erro: "timeout" }), "en"),
    "The cloud update to 0.5.0 stopped: timeout. Nothing was left half done (each migration applies fully or not at all); the cloud stays on the previous version, and the computers wait.");
  assert.match(textoDoEvento(ev("A publicação das funções e do painel da 0.5.0 em Mac mini não terminou em 45 minutos: x", { parte: "publicacao", para: "0.5.0" }), "en"),
    /^Publishing the functions and the panel of 0\.5\.0 on computer Mac mini didn't finish in 45 minutes: /);
  assert.match(textoDoEvento(ev("A publicação das funções e do painel da 0.5.0 em um computador não deu certo: falhou. O painel", { parte: "publicacao", para: "0.5.0", erro: "falhou" }), "en"),
    /^Publishing the functions and the panel of 0\.5\.0 on a computer didn't work: falhou\. The previous panel stays online; /);
  assert.match(textoDoEvento(ev("A atualização sozinha de Mac mini para a 0.5.0 não terminou: os outros", { para: "0.5.0", computador: "c" }), "en"),
    /^The automatic update of Mac mini to 0\.5\.0 didn't finish\. /);
  assert.match(textoDoEvento(ev("A atualização sozinha de um computador para a 0.5.0 não deu certo e ele voltou para a anterior: os outros", { para: "0.5.0", erro: "x" }), "en"),
    /^The automatic update of a computer to 0\.5\.0 failed and rolled back to the previous version\. /);
});

test("em inglês: a etapa da atualização (0.24.0): o primeiro teve problema", () => {
  const ev = (texto, dados) => ({ tipo: "alerta", texto, dados: { motivo: "atualizacao_falhou", parte: "etapa", para: "0.5.0", ...dados } });
  const fim = "Os outros computadores não vão se atualizar sozinhos até alguém conferir e escolher Retomar (Computadores, Atualizar).";
  const espera = "The other computers won't update on their own until someone checks and chooses Resume (Computers, Update).";
  assert.equal(textoDoEvento(ev(`A 0.5.0 rodou primeiro em Mac mini e teve problema: uma troca de conta não firmou nele em 30/11 10:05. ${fim}`,
    { razao: "troca_falhou", erro: "uma troca de conta não firmou nele em 30/11 10:05" }), "en"),
    `0.5.0 ran first on computer Mac mini and had a problem: an account switch didn't take on it on Nov 30, 10:05. ${espera}`);
  assert.equal(textoDoEvento(ev(`A 0.5.0 rodou primeiro em um computador e teve problema: ele voltou para a 0.4.9. ${fim}`,
    { razao: "voltou", erro: "ele voltou para a 0.4.9" }), "en"),
    `0.5.0 ran first on a computer and had a problem: it went back to 0.4.9. ${espera}`);
  // dado de outra versão (razão que este texto não conhece, sem a hora): o genérico, nunca "undefined"
  assert.equal(textoDoEvento(ev("qualquer", { razao: "nova", erro: "x" }), "en"),
    `0.5.0 ran first on a computer and had a problem. ${espera}`);
  assert.equal(textoDoEvento(ev("qualquer", { razao: "troca_falhou", erro: "sem hora" }), "en"),
    `0.5.0 ran first on a computer and had a problem: an account switch didn't take on it. ${espera}`);
  assert.equal(textoDoEvento(ev("qualquer", { razao: "voltou", erro: "ele voltou para a versão anterior" }), "en"),
    `0.5.0 ran first on a computer and had a problem: it went back to the previous version. ${espera}`);
});

test("os textos fixos: pt-BR por padrão, inglês na instalação em inglês", () => {
  assert.equal(textos("pt-BR").tituloResumo, "Reveza AI · resumo do dia");
  assert.equal(textos("en").tituloResumo, "Reveza AI · Daily summary");
  assert.equal(textos(undefined).testeCanal, "Se chegou, o canal está certo.");
  assert.equal(textos("en").testeCanal, "If you got this, the channel is set up correctly.");
});

test("resumo do dia em inglês: número en-US e 'no reading'", () => {
  const r = { usd: 1234.5, trocas: 3, agentes: 7, contas: [{ email: "a@exemplo.com", pct: 42.4 }, { email: "b@exemplo.com", pct: null }] };
  const t = alertas.textoResumo(r, "en");
  assert.match(t, /^Today: US\$ 1,234\.50 equivalent cost, 3 switches, 7 agents\./);
  assert.match(t, /a@exemplo\.com: 42%/);
  assert.match(t, /b@exemplo\.com: no reading/);
  assert.match(alertas.textoResumo(r), /US\$ 1\.234,50 equivalentes/, "sem idioma, o português de sempre");
});

test("enviarPendentes: idioma en manda o texto em inglês ao Telegram e ao webhook; evento, tipo, dados e id não mudam", async () => {
  const { amb, chamadas } = supabaseFalso([
    ["rpc/alertas_pendentes", {
      idioma: "en",
      eventos: [{ id: 7, tipo: "troca", texto: "Troca: a@exemplo.com → b@exemplo.com (chegou a 100%).", dados: { motivo: "chegou a 100%", computador: "c1" } }],
      canais: [{ id: "t1", canal: "telegram", destino: { chat_id: "99" }, tem_segredo: true, eventos: ["troca"] }],
      webhooks: [{ id: "w1", url: "https://n8n.exemplo.com/hook", eventos: ["troca"] }],
    }],
    ["servico_segredo_alerta", "TOKEN-BOT"],
    ["servico_segredo_webhook", "s"],
    ["api.telegram.org", { ok: true }],
    ["n8n.exemplo.com", { ok: true }],
  ]);
  const r = await alertas.enviarPendentes(amb, amb.fetch);
  assert.deepEqual(r, { eventos: 1, envios: 2 });
  const tg = chamadas.find((c) => c.url.includes("api.telegram.org"));
  assert.equal(tg.corpo.text, "Reveza AI\nSwitch: a@exemplo.com → b@exemplo.com (reached 100%).");
  const wh = chamadas.find((c) => c.url.includes("n8n.exemplo.com"));
  assert.deepEqual(Object.keys(wh.corpo), ["evento", "tipo", "texto", "dados", "id"]);
  assert.equal(wh.corpo.evento, "troca");
  assert.equal(wh.corpo.tipo, "troca");
  assert.equal(wh.corpo.id, 7);
  assert.deepEqual(wh.corpo.dados, { motivo: "chegou a 100%", computador: "c1" });
  assert.equal(wh.corpo.texto, "Switch: a@exemplo.com → b@exemplo.com (reached 100%).");
});

test("enviarPendentes: sem idioma na resposta (nuvem antiga) ou em pt-BR, o texto é o original", async () => {
  for (const idioma of [undefined, "pt-BR"]) {
    const { amb, chamadas } = supabaseFalso([
      ["rpc/alertas_pendentes", {
        ...(idioma ? { idioma } : {}),
        eventos: [{ id: 1, tipo: "limite", texto: "Uma sessão bateu o limite.", dados: {} }],
        canais: [{ id: "t1", canal: "telegram", destino: { chat_id: "99" }, tem_segredo: false, eventos: ["limite"] }],
        webhooks: [],
      }],
      ["api.telegram.org", { ok: true }],
    ]);
    await alertas.enviarPendentes(amb, amb.fetch);
    assert.equal(chamadas.find((c) => c.url.includes("api.telegram.org")).corpo.text, "Reveza AI\nUma sessão bateu o limite.");
  }
});

test("alertas: o resumo do dia sai com o título e o texto na língua da instalação", async () => {
  const segredoCron = "c".repeat(64);
  const resumo = { usd: 1234.5, trocas: 1, agentes: 2, contas: [{ email: "a@exemplo.com", pct: null }] };
  const { amb, chamadas } = supabaseFalso([
    ["rpc/resumo_dia", resumo],
    ["rpc/alertas_pendentes", { idioma: "en", eventos: [], canais: [{ id: "e1", canal: "email", destino: { de: "a@exemplo.com", para: "b@exemplo.com" }, tem_segredo: true, eventos: ["resumo_dia"] }], webhooks: [] }],
    ["servico_segredo_alerta", "re_chave"],
    ["api.resend.com", { id: "x" }],
  ]);
  const r = await alertas.tratar(req("https://x", { method: "POST", headers: { "x-reveza-cron": segredoCron }, body: JSON.stringify({ acao: "resumo" }) }), amb, segredoCron);
  assert.deepEqual(await r.json(), { ok: true, envios: 1 });
  const mail = chamadas.find((c) => c.url.includes("api.resend.com"));
  assert.equal(mail.corpo.subject, "Reveza AI · Daily summary");
  assert.match(mail.corpo.text, /^Today: US\$ 1,234\.50 equivalent cost, 1 switch, 2 agents\.\na@exemplo\.com: no reading$/);
});

test("alertas: o teste de canal e de webhook saem na língua da instalação; a mensagem de erro da API segue em português", async () => {
  globalThis.Deno = { env: { get: () => undefined } };
  try {
    const token = jwt({ sub: "a1", aal: "aal2" });
    const base = [["/auth/v1/user", { id: "a1", email: "a@exemplo.com" }], ["servico_papel", "admin"]];
    const { amb, chamadas } = supabaseFalso([...base,
      ["rpc/alertas_pendentes", { idioma: "en", eventos: [], canais: [{ id: "t1", canal: "telegram", destino: { chat_id: "9" }, tem_segredo: false, eventos: [] }], webhooks: [] }],
      ["api.telegram.org", { ok: true }]]);
    const r = await alertas.tratar(req("https://x", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ acao: "testar", alerta_id: "t1" }) }), amb, "c".repeat(64));
    assert.equal(r.status, 200);
    assert.equal(chamadas.find((c) => c.url.includes("api.telegram.org")).corpo.text, "Reveza AI · test\nIf you got this, the channel is set up correctly.");

    const nao = supabaseFalso([...base, ["rpc/alertas_pendentes", { idioma: "en", eventos: [], canais: [], webhooks: [] }]]);
    const r404 = await alertas.tratar(req("https://x", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ acao: "testar", alerta_id: "nada" }) }), nao.amb, "c".repeat(64));
    assert.equal(r404.status, 404);
    assert.equal((await r404.json()).erro, "alerta desconhecido ou desligado");

    const w = supabaseFalso([...base,
      ["rpc/alertas_pendentes", { idioma: "en", eventos: [], canais: [], webhooks: [] }],
      ["rpc/servico_webhook", { id: "w1", url: "https://n8n.exemplo.com/hook", ativo: true, tem_segredo: true }],
      ["servico_segredo_webhook", "s"], ["n8n.exemplo.com", {}]]);
    const rw = await alertas.tratar(req("https://x", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ acao: "testar_webhook", webhook_id: "w1" }) }), w.amb, "c".repeat(64));
    assert.equal(rw.status, 200);
    const corpo = w.chamadas.find((c) => c.url.includes("n8n.exemplo.com")).corpo;
    assert.equal(corpo.texto, "If you got this, the webhook is set up correctly.");
    assert.equal(corpo.evento, "teste");
    assert.equal(corpo.tipo, "teste");
  } finally {
    delete globalThis.Deno;
  }
});

test("em inglês: a folga acabando (0032), com uma conta, sem nenhuma e sem leitura", () => {
  const ev = (dados) => ({ tipo: "alerta", texto: "Folga acabando: ...", dados: { motivo: "folga_acabando", ...dados } });
  const proxima = { proxima_email: "b@exemplo.com", libera_txt: "06/11 19:00" };
  assert.equal(textoDoEvento(ev({ email: "a@exemplo.com", pct: 32.4, ...proxima }), "en"),
    "Running low: only a@exemplo.com still has room (32%). Next to free up: b@exemplo.com on Nov 6, 19:00.");
  assert.equal(textoDoEvento(ev({ email: null, pct: null, ...proxima }), "en"),
    "Running low: no account has room right now. Next to free up: b@exemplo.com on Nov 6, 19:00.");
  assert.equal(textoDoEvento(ev({ email: "a@exemplo.com", pct: null, proxima_email: null, libera_txt: null }), "en"),
    "Running low: only a@exemplo.com may have room (no reading right now).");
  // em português vale o texto da nuvem, byte a byte
  assert.equal(textoDoEvento(ev({ email: "a@exemplo.com" }), "pt-BR"), "Folga acabando: ...");
});
