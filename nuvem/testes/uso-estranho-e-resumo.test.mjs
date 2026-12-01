// 0054 (0.24.0, itens 13 e 10): o aviso de uso estranho (a conta gasta sem resposta do Reveza) e o resumo da semana.
// Os dois só avisam: nada troca conta nem apaga dado, e canal antigo não ganha evento novo sozinho. N1 a N9 e R1 a R3 são
// o mapa de falhas do desenho (trabalho do agente, DESENHO-0240.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { banco } from "./apoio.mjs";

async function cenario(opcoes) {
  const b = await banco(opcoes);
  await b.config("fuso", "UTC");
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador("mini");
  return { b, admin, pc };
}

/** O início da hora H (a hora cheia de agora menos 2 h), como o banco vê. */
async function horaH(b) {
  const [{ h }] = await b.sql("select date_trunc('hour', now()) - interval '2 hours' as h");
  return new Date(h);
}

/** Leituras da janela de 5 h: [minutos depois do início de H (negativo: em H-1), pct]. */
async function leituras(b, conta, pontos) {
  const h = await horaH(b);
  await b.sql("delete from public.uso_historico where conta_id = $1", [conta]);
  for (const [min, p5] of pontos) {
    await b.sql("insert into public.uso_historico (conta_id, em, p5, p7) values ($1, $2, $3, 10)",
      [conta, new Date(h.getTime() + min * 60_000).toISOString(), p5]);
  }
}

const SUBIDA = [[-50, 20], [-40, 20], [-30, 20], [10, 35], [20, 35], [30, 35]];

async function respostas(b, pc, conta, horas, n = 5) {
  const h = await horaH(b);
  await b.sql(`insert into public.uso_tokens (hora, conta_id, computador_id, projeto, modelo, respostas, usd)
               values ($1, $2, $3, 'app', 'opus', $4, 1)`,
              [new Date(h.getTime() + horas * 3_600_000).toISOString(), conta, pc.pc, n]);
}

const avisos = (b) => b.sql(`select texto, dados from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'uso_estranho'`);

test("N1: a conta sobe 15 pontos sem resposta do Reveza: um aviso com e-mail e pontos, que diz 'pode ser'", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "fora@exemplo.com", 20);
  await leituras(b, conta, SUBIDA);
  await b.sql("select public.vigiar()");
  const a = await avisos(b);
  assert.equal(a.length, 1);
  assert.equal(a[0].dados.conta, conta);
  assert.equal(a[0].dados.email, "fora@exemplo.com");
  assert.equal(Number(a[0].dados.pontos), 15);
  assert.match(a[0].texto, /fora@exemplo\.com/);
  assert.match(a[0].texto, /Pode ser uso fora do Reveza/);
});

test("N10 (0.25.0): a conta do agy não gera aviso (as respostas dele não passam pelo Reveza)", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "fora@exemplo.com", 20);
  await b.sql("update public.contas set provedor = 'agy' where id = $1", [conta]);
  await leituras(b, conta, SUBIDA);
  await b.sql("select public.vigiar()");
  assert.equal((await avisos(b)).length, 0);
});

test("N2: com resposta do Reveza na hora, na anterior ou na seguinte, nada", async () => {
  for (const horas of [-1, 0, 1]) {
    const { b, pc } = await cenario();
    const conta = await b.conta(pc, "usada@exemplo.com", 20);
    await leituras(b, conta, SUBIDA);
    await respostas(b, pc, conta, horas);
    await b.sql("select public.vigiar()");
    assert.deepEqual(await avisos(b), [], `resposta na hora ${horas}`);
  }
});

test("N2b: resposta de outra conta não conta como uso desta", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "fora@exemplo.com", 20);
  const outra = await b.conta(pc, "outra@exemplo.com", 20);
  await leituras(b, conta, SUBIDA);
  await respostas(b, pc, outra, 0);
  await b.sql("select public.vigiar()");
  assert.equal((await avisos(b)).length, 1);
});

test("N3: a leitura velha alternando com a verdadeira não vira subida", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "alterna@exemplo.com", 20);
  await leituras(b, conta, [[-50, 20], [-40, 20], [-30, 20], [5, 20], [10, 20], [15, 100], [20, 20], [25, 100], [30, 20], [35, 20]]);
  await b.sql("select public.vigiar()");
  assert.deepEqual(await avisos(b), []);
});

test("N3b: só leituras que destoam dos vizinhos na hora H (maioria em 100) não contam: nada", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "alterna@exemplo.com", 20);
  await leituras(b, conta, [[-50, 20], [-40, 20], [-30, 20], [10, 100], [20, 20], [30, 100], [40, 20], [50, 100]]);
  await b.sql("select public.vigiar()");
  assert.deepEqual(await avisos(b), []);
});

test("N4: com menos de 3 leituras numa das horas, nada", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "pouca@exemplo.com", 20);
  await leituras(b, conta, [[-50, 20], [-40, 20], [-30, 20], [10, 35], [20, 35]]);
  await b.sql("select public.vigiar()");
  assert.deepEqual(await avisos(b), []);
  // e subida de 9 também não
  await leituras(b, conta, [[-50, 20], [-40, 20], [-30, 20], [10, 29], [20, 29], [30, 29]]);
  await b.sql("select public.vigiar()");
  assert.deepEqual(await avisos(b), []);
});

test("N5: computador ativo sem notícia depois de H+1 segura o julgamento; revogado ou parado há 8 dias, não", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "fora@exemplo.com", 20);
  await leituras(b, conta, SUBIDA);
  const outro = await b.computador("notebook");
  const h = await horaH(b);
  await b.sql("update public.computadores set visto_em = $2 where id = $1", [outro.pc, new Date(h.getTime() + 90 * 60_000).toISOString()]);
  await b.sql("select public.vigiar()");
  assert.deepEqual(await avisos(b), [], "o uso do notebook ainda pode chegar");
  await b.sql("update public.computadores set revogado = true where id = $1", [outro.pc]);
  const velho = await b.computador("velho");
  await b.sql("update public.computadores set visto_em = now() - interval '8 days' where id = $1", [velho.pc]);
  await b.sql("select public.vigiar()");
  assert.equal((await avisos(b)).length, 1);
});

test("N5b: notebook fechado desde antes de H-1 (há 3 dias) não segura; o que deu notícia dentro da janela e sumiu, segura", async () => {
  // revisão da 0.24.0: um notebook fechado por dias desligava o aviso de todas as contas (a hora pulada não volta)
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "fora@exemplo.com", 20);
  await leituras(b, conta, SUBIDA);
  const fechado = await b.computador("fechado");
  const h = await horaH(b);
  await b.sql("update public.computadores set visto_em = $2 where id = $1", [fechado.pc, new Date(h.getTime() - 61 * 60_000).toISOString()]);
  await b.sql("select public.vigiar()");
  assert.equal((await avisos(b)).length, 1, "fechado antes de H-1: não tem uso da janela a mandar");

  const c2 = await cenario();
  const conta2 = await c2.b.conta(c2.pc, "fora@exemplo.com", 20);
  await leituras(c2.b, conta2, SUBIDA);
  const sumiu = await c2.b.computador("sumiu");
  const h2 = await horaH(c2.b);
  await c2.b.sql("update public.computadores set visto_em = $2 where id = $1", [sumiu.pc, new Date(h2.getTime() - 30 * 60_000).toISOString()]);
  await c2.b.sql("select public.vigiar()");
  assert.deepEqual(await avisos(c2.b), [], "deu notícia em H-1 e sumiu: o uso dele de H-1 ainda pode chegar");

  // revisão 2: o caso do nome, de verdade (o de cima regrava a hora logo depois)
  const c3 = await cenario();
  const conta3 = await c3.b.conta(c3.pc, "fora@exemplo.com", 20);
  await leituras(c3.b, conta3, SUBIDA);
  const dias = await c3.b.computador("dias");
  await c3.b.sql("update public.computadores set visto_em = now() - interval '3 days' where id = $1", [dias.pc]);
  await c3.b.sql("select public.vigiar()");
  assert.equal((await avisos(c3.b)).length, 1, "fechado há 3 dias: não segura");
});

test("N6: um aviso por conta a cada 24 h", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "fora@exemplo.com", 20);
  await leituras(b, conta, SUBIDA);
  await b.sql("select public.vigiar()");
  await b.sql("select public.vigiar()");
  assert.equal((await avisos(b)).length, 1);
  await b.sql("update public.eventos set em = now() - interval '23 hours' where dados ->> 'motivo' = 'uso_estranho'");
  await b.sql("select public.vigiar()");
  assert.equal((await avisos(b)).length, 1, "23 h depois, ainda não");
  await b.sql("update public.eventos set em = now() - interval '25 hours' where dados ->> 'motivo' = 'uso_estranho'");
  await b.sql("select public.vigiar()");
  assert.equal((await avisos(b)).length, 2, "25 h depois, de novo");
});

test("N7: conta saindo do Reveza não gera aviso", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "sai@exemplo.com", 20);
  await leituras(b, conta, SUBIDA);
  await b.sql("update public.contas set sai_em = now() + interval '5 minutes' where id = $1", [conta]);
  await b.sql("select public.vigiar()");
  assert.deepEqual(await avisos(b), []);
});

test("N8: o passo do uso estranho que falha vira erro da vigia e os outros seguem", async () => {
  const { b, pc } = await cenario();
  await b.conta(pc, "sem-login@exemplo.com", 20, { precisa_login: true });
  await b.sql(`create or replace function public.rvz_vigiar_uso_estranho() returns integer language plpgsql as $$
               begin raise exception 'uso estranho quebrado'; end $$`);
  await b.sql("select public.vigiar()");
  const erros = await b.sql("select texto from public.eventos where tipo = 'erro'");
  assert.equal(erros.length, 1);
  assert.match(erros[0].texto, /uso estranho quebrado/);
  const login = await b.sql("select 1 from public.eventos where dados ->> 'motivo' = 'precisa_login'");
  assert.equal(login.length, 1);
});

test("N9: canal antigo não ganha os eventos novos; canal novo salva com todas as chaves", async () => {
  const { b, admin } = await cenario({ ate: "0053" });
  await b.sql(`insert into public.alertas (canal, destino, eventos, criado_por) values ('telegram', '{"chat_id": "1"}', '{sem_livre,resumo_dia}', $1)`, [admin.id]);
  await b.migrarDe("0054");
  const [antigo] = await b.sql("select eventos from public.alertas");
  assert.deepEqual(antigo.eventos, ["sem_livre", "resumo_dia"]);
  const todas = ["sem_livre", "precisa_login", "computador_parado", "login_vence", "resumo_dia", "troca", "limite",
    "atualizacao_falhou", "troca_falhou", "folga_acabando", "uso_estranho", "resumo_semana"];
  await b.sql(`insert into public.alertas (canal, destino, eventos, criado_por) values ('telegram', '{"chat_id": "2"}', $1, $2)`, [todas, admin.id]);
  await assert.rejects(
    b.sql(`insert into public.alertas (canal, destino, eventos, criado_por) values ('telegram', '{"chat_id": "3"}', '{inventado}', $1)`, [admin.id]),
  );
  // a migração roda de novo sem mudar nada
  await b.migrarDe("0054");
  assert.equal((await b.sql("select 1 from public.alertas")).length, 2);
});

test("N9b: a lista de eventos da tela Alertas do painel é a mesma que a restrição mais nova aceita", () => {
  const pasta = new URL("../migracoes/", import.meta.url);
  const ultima = readdirSync(pasta).filter((n) => n.endsWith(".sql")).sort()
    .map((n) => readFileSync(new URL(n, pasta), "utf8"))
    .filter((s) => s.includes("add constraint alertas_eventos_check")).pop() ?? "";
  const lista = /alertas_eventos_check check \(eventos <@ array\[([^\]]+)\]/.exec(ultima)?.[1] ?? "";
  const aceitas = [...lista.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  const tela = readFileSync(new URL("../../painel/src/secoes/alertas.tsx", import.meta.url), "utf8");
  const bloco = /export const EVENTOS: EventoAlerta\[\] = \[([^\]]+)\]/.exec(tela)?.[1] ?? "";
  const naTela = [...bloco.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();
  assert.ok(aceitas.includes("uso_estranho") && aceitas.includes("resumo_semana"));
  assert.deepEqual(naTela, aceitas);
});

test("R1: resumo da semana sem uso: zeros e listas vazias", async () => {
  const { b } = await cenario();
  const [{ r }] = await b.sql("select public.resumo_semana() as r");
  assert.equal(Number(r.usd), 0);
  assert.equal(Number(r.usd_antes), 0);
  assert.equal(r.trocas, 0);
  assert.deepEqual(r.projetos, []);
  assert.deepEqual(r.avisos, {});
});

test("R2: resumo com uso, trocas e avisos da semana; 5 projetos, por custo; o de antes de 7 dias fica fora", async () => {
  const { b, pc } = await cenario();
  const conta = await b.conta(pc, "a@exemplo.com", 20);
  for (let i = 0; i < 7; i++) {
    await b.sql(`insert into public.uso_tokens (hora, conta_id, computador_id, projeto, modelo, respostas, usd)
                 values (date_trunc('hour', now()) - interval '1 day', $1, $2, $3, 'opus', 1, $4)`, [conta, pc.pc, `p${i}`, 10 + i]);
  }
  await b.sql(`insert into public.uso_tokens (hora, conta_id, computador_id, projeto, modelo, respostas, usd)
               values (date_trunc('hour', now()) - interval '10 days', $1, $2, 'velho', 'opus', 1, 50),
                      (date_trunc('hour', now()) - interval '20 days', $1, $2, 'antigo', 'opus', 1, 1000)`, [conta, pc.pc]);
  await b.sql("insert into public.eventos (tipo, texto, em) values ('troca', 'Troca: a → b (limite).', now() - interval '2 days'), ('troca', 'Troca: b → a (limite).', now() - interval '9 days')");
  await b.sql(`insert into public.eventos (tipo, texto, dados) values ('alerta', 'x', '{"motivo":"sem_livre"}'), ('alerta', 'y', '{"motivo":"sem_livre"}'),
               ('alerta', 'z', '{"motivo":"uso_estranho"}')`);
  await b.sql(`insert into public.eventos (tipo, texto, dados, em) values ('alerta', 'velho', '{"motivo":"sem_livre"}', now() - interval '8 days')`);
  const [{ r }] = await b.sql("select public.resumo_semana() as r");
  assert.equal(Number(r.usd), 10 + 11 + 12 + 13 + 14 + 15 + 16);
  assert.equal(Number(r.usd_antes), 50);
  assert.equal(r.trocas, 1);
  assert.deepEqual(r.projetos.map((p) => p.projeto), ["p6", "p5", "p4", "p3", "p2"]);
  assert.equal(Number(r.projetos[0].usd), 16);
  assert.deepEqual(r.avisos, { sem_livre: 2, uso_estranho: 1 });
});

test("R3: o resumo da semana é só do serviço (Edge Function e cron)", async () => {
  const { b, admin, pc } = await cenario();
  await assert.rejects(b.rpc("anon", "resumo_semana"));
  await assert.rejects(b.rpc(pc, "resumo_semana"));
  await assert.rejects(b.rpc(admin, "resumo_semana"));
  const r = await b.rpc("servico", "resumo_semana");
  assert.equal(r.trocas, 0);
});
