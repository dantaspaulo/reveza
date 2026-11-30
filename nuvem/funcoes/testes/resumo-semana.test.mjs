// 0.24.0 (itens 10 e 13): o resumo da semana que sai às segundas e o texto em inglês do aviso de uso estranho.
// E1 a E3 são o mapa de falhas do desenho: segunda manda, outro dia não; só ao canal que marcou; a falha do resumo da
// semana não desfaz o do dia; a nuvem antiga (sem a função) não é chamada quando nenhum canal marcou; os textos.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as alertas from "../alertas/index.ts";
import { textoDoEvento, textos } from "../_comum/i18n.ts";

const SEGREDO_CRON = "c".repeat(64);
const SEGUNDA = new Date("2026-11-30T00:00:20Z");
const TERCA = new Date("2026-12-01T00:00:20Z");
const DIA = { usd: 10, trocas: 1, agentes: 0, contas: [] };
const SEMANA = {
  usd: 1234.5, usd_antes: 900, trocas: 12,
  projetos: [{ projeto: "app", usd: 1000 }, { projeto: "", usd: 234.5 }],
  avisos: { sem_livre: 2, uso_estranho: 1, motivo_novo: 3 },
};
const tg = (id, eventos) => ({ id, canal: "telegram", destino: { chat_id: id }, tem_segredo: true, eventos });

function supabaseFalso({ canais, semana = SEMANA, idioma = "pt-BR" }) {
  const chamadas = [];
  const f = async (url, init = {}) => {
    const corpo = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    chamadas.push({ url, corpo });
    const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (url.includes("rpc/resumo_dia")) return ok(DIA);
    if (url.includes("rpc/resumo_semana")) return semana === null ? new Response('{"message":"não existe"}', { status: 404 }) : ok(semana);
    if (url.includes("rpc/alertas_pendentes")) return ok({ idioma, eventos: [], canais, webhooks: [] });
    if (url.includes("servico_segredo_alerta")) return ok("TOKEN");
    if (url.includes("api.telegram.org")) return ok({ ok: true });
    return new Response('{"message":"nao esperado"}', { status: 500 });
  };
  return { f, chamadas };
}

async function resumo(agora, opcoes) {
  const { f, chamadas } = supabaseFalso(opcoes);
  const amb = { url: "https://ref.supabase.co", anon: "anon", servico: "SERVICO", fetch: f, agora: () => agora };
  const r = await alertas.tratar(new Request("https://x", {
    method: "POST", headers: { "x-reveza-cron": SEGREDO_CRON }, body: JSON.stringify({ acao: "resumo" }),
  }), amb, SEGREDO_CRON);
  const enviadas = chamadas.filter((c) => c.url.includes("api.telegram.org")).map((c) => [c.corpo.chat_id, c.corpo.text.split("\n")[0]]);
  return { status: r.status, corpo: await r.json(), chamadas, enviadas };
}

test("E1: na segunda, o resumo da semana vai só aos canais que marcaram, além do resumo do dia", async () => {
  const canais = [tg("1", ["resumo_dia", "resumo_semana"]), tg("2", ["resumo_dia"]), tg("3", ["resumo_semana"]), tg("4", ["troca"])];
  const r = await resumo(SEGUNDA, { canais });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { ok: true, envios: 4 });
  assert.deepEqual(r.enviadas.sort(), [
    ["1", "Reveza AI · resumo da semana"], ["1", "Reveza AI · resumo do dia"],
    ["2", "Reveza AI · resumo do dia"], ["3", "Reveza AI · resumo da semana"],
  ]);
  assert.equal(r.chamadas.filter((c) => c.url.includes("rpc/resumo_semana")).length, 1, "lê o resumo da semana uma vez só");
});

test("E2: em outro dia, nada da semana (nem a leitura)", async () => {
  const canais = [tg("1", ["resumo_dia", "resumo_semana"]), tg("3", ["resumo_semana"])];
  const r = await resumo(TERCA, { canais });
  assert.deepEqual(r.corpo, { ok: true, envios: 1 });
  assert.deepEqual(r.enviadas, [["1", "Reveza AI · resumo do dia"]]);
  assert.equal(r.chamadas.some((c) => c.url.includes("rpc/resumo_semana")), false);
});

test("E2b: na segunda sem canal que marcou, a função da semana nem é chamada (a nuvem antiga não a tem)", async () => {
  const r = await resumo(SEGUNDA, { canais: [tg("2", ["resumo_dia"])], semana: null });
  assert.deepEqual(r.corpo, { ok: true, envios: 1 });
  assert.equal(r.chamadas.some((c) => c.url.includes("rpc/resumo_semana")), false);
});

test("E2c: o resumo da semana que falha não desfaz o do dia, e a falha aparece na resposta", async () => {
  const r = await resumo(SEGUNDA, { canais: [tg("1", ["resumo_dia", "resumo_semana"])], semana: null });
  assert.equal(r.status, 500);
  assert.equal(r.corpo.ok, false);
  assert.equal(r.corpo.envios, 1);
  assert.match(r.corpo.erro, /resumo da semana/);
  assert.deepEqual(r.enviadas, [["1", "Reveza AI · resumo do dia"]]);
});

test("E3d: todo motivo de alerta que as migrações emitem tem texto no resumo, nos dois idiomas (nunca o identificador cru)", async () => {
  // revisão da 0.24.0: `trilha_sem_conta` (e outros) saíam crus no resumo da semana
  const { readdirSync, readFileSync } = await import("node:fs");
  const pasta = new URL("../../migracoes/", import.meta.url);
  const motivos = new Set();
  for (const f of readdirSync(pasta).filter((n) => n.endsWith(".sql"))) {
    const sql = readFileSync(new URL(f, pasta), "utf8");
    for (const m of sql.matchAll(/rvz_evento\('alerta',[\s\S]{0,700}?'motivo', '([a-z_]+)'/g)) motivos.add(m[1]);
  }
  assert.ok(motivos.has("trilha_sem_conta") && motivos.has("uso_estranho") && motivos.size >= 8, [...motivos].join(" "));
  for (const motivo of motivos) {
    for (const idioma of ["pt-BR", "en"]) {
      const t = alertas.textoResumoSemana({ usd: 0, usd_antes: 0, trocas: 0, projetos: [], avisos: { [motivo]: 1 } }, idioma);
      assert.doesNotMatch(t, new RegExp(`\\b${motivo}\\b`), `${motivo} em ${idioma}`);
    }
  }
});

test("E3: o texto do resumo da semana em pt e em en, com projeto sem nome e motivo desconhecido", async () => {
  const pt = alertas.textoResumoSemana(SEMANA, "pt-BR");
  assert.equal(pt, [
    "Últimos 7 dias: US$ 1.234,50 equivalentes (os 7 dias antes: US$ 900,00), 12 troca(s).",
    "Projetos que mais custaram:",
    "- app: US$ 1.000,00",
    "- (sem projeto): US$ 234,50",
    "Avisos da semana: falta de conta livre 2, uso estranho 1, motivo_novo 3.",
    "O possível gasto à toa (rotina que roda muitas vezes, conversa que relê demais) está na tela Uso do painel.",
  ].join("\n"));
  const en = alertas.textoResumoSemana({ ...SEMANA, trocas: 1 }, "en");
  assert.match(en, /^Last 7 days: US\$ 1,234\.50 equivalent cost \(the 7 days before: US\$ 900\.00\), 1 switch\.\n/);
  assert.match(en, /- \(no project\): US\$ 234\.50/);
  assert.match(en, /Alerts this week: no free account 2, unusual use 1, motivo_novo 3\./);
  assert.doesNotMatch(en, /[ãçéêõá]/i, "nada de português no inglês");
  const vazio = alertas.textoResumoSemana({ usd: 0, usd_antes: 0, trocas: 0, projetos: [], avisos: {} }, "pt-BR");
  assert.equal(vazio.split("\n").length, 3);
  assert.match(vazio, /Nenhum aviso na semana\./);
  assert.doesNotMatch(vazio, /Projetos que mais custaram/);
  assert.match(alertas.textoResumoSemana({}, "en"), /US\$ 0\.00 equivalent cost .*0 switches/, "resposta vazia não quebra");
  assert.equal(textos("en").tituloSemana, "Reveza AI · Weekly summary");
});

test("E3b: o aviso de uso estranho em inglês sai dos dados; em pt, o texto da nuvem como veio", () => {
  const ev = {
    tipo: "alerta",
    texto: "A conta a@exemplo.com subiu 15 pontos na janela de 5 h entre 30/11 10:00 e 30/11 12:00 sem nenhuma resposta pelo Reveza. Pode ser uso fora do Reveza (site, aplicativo ou outro computador sem ele).",
    dados: { motivo: "uso_estranho", conta: "c1", email: "a@exemplo.com", pontos: 15, de_txt: "30/11 10:00", ate_txt: "30/11 12:00" },
  };
  assert.equal(textoDoEvento(ev, "pt-BR"), ev.texto);
  assert.equal(textoDoEvento(ev, "en"),
    "Account a@exemplo.com went up 15 points in the 5-hour window between Nov 30, 10:00 and Nov 30, 12:00 with no reply through Reveza. It may be use outside Reveza (website, app or another computer without it).");
  const generico = "An account's usage went up with no reply through Reveza. It may be use outside Reveza (website, app or another computer without it).";
  assert.equal(textoDoEvento({ ...ev, dados: { motivo: "uso_estranho" } }, "en"), generico);
  // Faltando só uma das datas (dado de uma versão diferente), o genérico, nunca "between undefined".
  for (const falta of ["de_txt", "ate_txt", "email", "pontos"]) {
    const dados = { ...ev.dados };
    delete dados[falta];
    assert.equal(textoDoEvento({ ...ev, dados }, "en"), generico, `sem ${falta}`);
  }
});

test("E3c: o aviso de uso estranho vai ao canal que marcou o evento uso_estranho (a chave vem do motivo)", () => {
  assert.equal(alertas.chaveDoEvento({ id: 1, tipo: "alerta", texto: "x", dados: { motivo: "uso_estranho" } }), "uso_estranho");
});
