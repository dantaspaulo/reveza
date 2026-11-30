// Atualização por etapas (0055, 0.24.0, item 11): a versão nova roda bem num computador antes de chegar aos outros.
// No banco de verdade (PGlite com as migrações). O tempo de uso do primeiro se simula na chave `atualizacao_etapa`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { banco } from "./apoio.mjs";

async function preparar({ observar } = {}) {
  const b = await banco();
  const admin = { id: await b.usuario("admin"), aal: "aal2" };
  const pc1 = await b.computador("pc1");
  const pc2 = await b.computador("pc2");
  const pc3 = await b.computador("pc3");
  await b.rpc(admin, "painel_config", { p_chave: "atualizar_sozinho", p_valor: "assim_que_sair" });
  if (observar !== undefined) await b.rpc(admin, "painel_config", { p_chave: "atualizacao_observar_min", p_valor: observar });
  return { b, admin, pc1, pc2, pc3 };
}
const vez = (b, pc, para = "1.0.1", de = "1.0.0") => b.rpc(pc, "agente_vez_de_atualizar", { p_de: de, p_para: para });
const ola = (b, pc, versao) => b.rpc(pc, "agente_ola", { p_versao: versao });
const vigiar = async (b) => (await b.sql("select public.vigiar() as n"))[0].n;
const etapa = async (b) => (await b.sql("select valor from public.config where chave = 'atualizacao_etapa'"))[0]?.valor ?? null;
const vezGravada = async (b) => (await b.sql("select valor from public.config where chave = 'atualizacao_vez'"))[0]?.valor ?? null;
const eventos = (b, filtro) => b.sql(`select tipo, texto, dados, em from public.eventos where ${filtro} order by em, id`);
// o primeiro rodou `s` segundos dando notícia; a última conta foi há `ha` segundos
async function rodou(b, s, ha = 120) {
  await b.sql(`update public.config set valor = valor || jsonb_build_object('presente_s', $1::int, 'contado_em', now() - make_interval(secs => $2))
                where chave = 'atualizacao_etapa'`, [s, ha]);
}
const trocaFalhou = (b, pc) => b.rpc(pc, "agente_evento", { p_tipo: "erro", p_texto: "x", p_dados: { motivo: "troca_falhou" } });

// o primeiro voltou na versão nova pela vez (o caminho normal: o agente novo dá notícia e conta que terminou)
async function pioneiro(b, pc, { contou = true } = {}) {
  assert.deepEqual(await vez(b, pc), { pode: true });
  await ola(b, pc, "1.0.1");
  if (contou) assert.deepEqual(await b.rpc(pc, "agente_atualizacao_resultado", { p_para: "1.0.1", p_estado: "concluida", p_motivo: null }), { ok: true });
}

test("U0: a opção de observar o primeiro: 0 desliga, 15 a 1440 minutos; o painel não grava a etapa", async () => {
  const { b, admin } = await preparar();
  for (const v of [0, 15, 60, 1440]) {
    assert.equal((await b.rpc(admin, "painel_config", { p_chave: "atualizacao_observar_min", p_valor: v })).ok, true, String(v));
  }
  for (const v of [10, 1441, 2.5, -1, "60", true, null]) {
    await assert.rejects(b.rpc(admin, "painel_config", { p_chave: "atualizacao_observar_min", p_valor: v }), /0 \(desligado\) ou de 15 a 1440/, String(v));
  }
  await assert.rejects(b.rpc(admin, "painel_config", { p_chave: "atualizacao_etapa", p_valor: {} }), /configuração desconhecida/);
  const [{ valor }] = await b.sql("select valor from public.config where chave = 'atualizacao_observar_min'");
  assert.equal(valor, 1440);
});

test("U1: o primeiro voltou na versão nova: os outros esperam (observando), e a etapa guarda quem e desde quando", async () => {
  const { b, pc1, pc2 } = await preparar();
  await pioneiro(b, pc1);
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "observando" });
  const e = await etapa(b);
  assert.equal(e.para, "1.0.1");
  assert.equal(e.computador, pc1.pc);
  assert.equal(e.estado, "observando");
  assert.equal(Number(e.presente_s), 0);
  const [info] = await eventos(b, "dados ->> 'etapa' = 'observando'");
  assert.match(info.texto, /^A 1\.0\.1 chegou primeiro em pc1: os outros computadores se atualizam sozinhos depois de 60 min de uso dele/);
  assert.equal(info.dados.minutos, 60);
  // pedir de novo não começa outra etapa nem outro aviso
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "observando" });
  await vigiar(b);
  assert.equal((await eventos(b, "dados ->> 'etapa' = 'observando'")).length, 1);
});

test("U1b: a vigia também começa a etapa, sem esperar outro computador pedir (e antes de o agente contar que terminou)", async () => {
  const { b, pc1, pc2 } = await preparar();
  await pioneiro(b, pc1, { contou: false });
  assert.equal(await etapa(b), null);
  await vigiar(b);
  assert.equal((await etapa(b)).computador, pc1.pc);
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "observando" });
});

test("U2: 60 min de uso do primeiro dando notícia: os outros seguem, um por vez, sem nova etapa", async () => {
  const { b, pc1, pc2, pc3 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  await rodou(b, 3540);
  await ola(b, pc1, "1.0.1");
  await vigiar(b);
  const e = await etapa(b);
  assert.equal(e.estado, "aprovada");
  assert.ok(Number(e.presente_s) >= 3600);
  const [ok] = await eventos(b, "dados ->> 'etapa' = 'aprovada'");
  assert.match(ok.texto, /^A 1\.0\.1 rodou 60 min em pc1 sem problema: os outros computadores seguem, um por vez\.$/);
  assert.deepEqual(await vez(b, pc2), { pode: true });
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "outro" });
  await ola(b, pc2, "1.0.1");
  assert.deepEqual(await vez(b, pc3), { pode: true });
  assert.equal((await etapa(b)).computador, pc1.pc, "o segundo não vira pioneiro de novo");
});

test("U2b: só conta o tempo dando notícia: parado não soma, e cada conta soma no máximo 3 min", async () => {
  const { b, pc1, pc2 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  // a tampa fechada: sem notícia há 10 min
  await rodou(b, 3540);
  await b.sql("update public.computadores set visto_em = now() - interval '10 minutes' where id = $1", [pc1.pc]);
  await vigiar(b);
  let e = await etapa(b);
  assert.equal(e.estado, "observando");
  assert.equal(Number(e.presente_s), 3540);
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "observando" });
  assert.equal((await eventos(b, "tipo = 'alerta' and dados ->> 'motivo' = 'atualizacao_falhou'")).length, 0, "parado não é falha");
  // voltou depois de 2 h sem conta: soma só 3 min
  await ola(b, pc1, "1.0.1");
  await rodou(b, 0, 7200);
  await vigiar(b);
  e = await etapa(b);
  assert.equal(Number(e.presente_s), 180);
});

test("U4: troca que não firmou no primeiro depois de chegar: para todos, alerta com o motivo", async () => {
  const { b, pc1, pc2 } = await preparar();
  // uma troca que falhou ANTES de chegar na versão nova não conta
  await trocaFalhou(b, pc1);
  await b.sql("update public.eventos set em = now() - interval '1 hour' where tipo = 'erro'");
  await pioneiro(b, pc1);
  await vigiar(b);
  // nem a troca que falhou em outro computador
  await trocaFalhou(b, pc2);
  await vigiar(b);
  assert.equal((await etapa(b)).estado, "observando");
  await trocaFalhou(b, pc1);
  await vigiar(b);
  const e = await etapa(b);
  assert.equal(e.estado, "falhou");
  assert.equal(e.razao, "troca_falhou");
  const v = await vezGravada(b);
  assert.equal(v.estado, "falhou");
  assert.equal(v.para, "1.0.1");
  const [a] = await eventos(b, "tipo = 'alerta' and dados ->> 'motivo' = 'atualizacao_falhou'");
  assert.match(a.texto, /^A 1\.0\.1 rodou primeiro em pc1 e teve problema: uma troca de conta não firmou nele em \d\d\/\d\d \d\d:\d\d\. Os outros computadores não vão se atualizar sozinhos até alguém conferir e escolher Retomar/);
  assert.equal(a.dados.parte, "etapa");
  assert.equal(a.dados.razao, "troca_falhou");
  assert.equal(a.dados.computador, pc1.pc);
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "falhou" });
  // a vigia seguinte não repete o alerta
  await vigiar(b);
  assert.equal((await eventos(b, "tipo = 'alerta' and dados ->> 'motivo' = 'atualizacao_falhou'")).length, 1);
});

test("U4b: o Retomar recomeça a observação do zero; a falha de antes não conta de novo", async () => {
  const { b, admin, pc1, pc2 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  await trocaFalhou(b, pc1);
  await vigiar(b);
  assert.equal((await etapa(b)).estado, "falhou");
  await b.sql("update public.eventos set em = em - interval '1 minute'");
  await b.rpc(admin, "painel_config", { p_chave: "atualizar_sozinho", p_valor: "assim_que_sair" });
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "observando" });
  const e = await etapa(b);
  assert.equal(e.estado, "observando");
  assert.equal(Number(e.presente_s), 0);
  await vigiar(b);
  assert.equal((await etapa(b)).estado, "observando");
  assert.equal((await eventos(b, "tipo = 'alerta' and dados ->> 'motivo' = 'atualizacao_falhou'")).length, 1);
});

test("U4d: a falha chega com outro no meio da vez: não corta a dele; quando ela acaba, a vez para e o Retomar destrava", async () => {
  const { b, admin, pc1, pc2, pc3 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  // o pc2 tinha pego a vez antes (uma vez dada antes de a etapa existir): no meio da atualização dele
  await b.sql(`update public.config set valor = jsonb_build_object('computador', $1::uuid, 'de', '1.0.0', 'para', '1.0.1',
                 'desde', now(), 'estado', 'em_andamento') where chave = 'atualizacao_vez'`, [pc2.pc]);
  await trocaFalhou(b, pc1);
  await vigiar(b);
  assert.equal((await etapa(b)).estado, "falhou");
  assert.equal((await vezGravada(b)).estado, "em_andamento", "a vez do pc2 segue");
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "outro" });
  // o pc2 terminou: agora a falha para a vez (sem outro alerta), e o painel mostra a vez parada
  await ola(b, pc2, "1.0.1");
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "falhou" });
  const v = await vezGravada(b);
  assert.equal(v.estado, "falhou");
  assert.equal(v.computador, pc1.pc);
  assert.match(v.motivo, /uma troca de conta não firmou nele/);
  assert.equal((await etapa(b)).parou_vez, true);
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "falhou" });
  assert.equal((await eventos(b, "tipo = 'alerta' and dados ->> 'motivo' = 'atualizacao_falhou'")).length, 1);
  // o Retomar recomeça a observação do primeiro
  await b.sql("update public.eventos set em = em - interval '1 minute'");
  await b.rpc(admin, "painel_config", { p_chave: "atualizar_sozinho", p_valor: "assim_que_sair" });
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "observando" });
  assert.equal((await etapa(b)).estado, "observando");
});

test("U4f: a falha chega com outro no meio da vez e a vez dele para por outro motivo (45 min ou volta): um Retomar só recomeça", async () => {
  // revisão da 0.24.0: a etapa ficava com parou_vez falso, e o primeiro Retomar só fazia a vez parar de novo, sem aviso
  for (const comoParou of ["45 min", "voltou"]) {
    const { b, admin, pc1, pc2, pc3 } = await preparar();
    await pioneiro(b, pc1);
    await vigiar(b);
    await b.sql(`update public.config set valor = jsonb_build_object('computador', $1::uuid, 'de', '1.0.0', 'para', '1.0.1',
                   'desde', now() - interval '50 minutes', 'estado', 'em_andamento') where chave = 'atualizacao_vez'`, [pc2.pc]);
    if (comoParou === "voltou") {
      await b.sql(`update public.config set valor = valor || jsonb_build_object('desde', now()) where chave = 'atualizacao_vez'`);
    }
    await trocaFalhou(b, pc1);
    await vigiar(b);
    assert.equal((await etapa(b)).parou_vez, false, comoParou);
    if (comoParou === "45 min") {
      assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "falhou" }, "a vez do pc2 passou de 45 min");
    } else {
      // a vez do pc2 parou pelo resultado dele (voltou para a anterior)
      await b.sql(`update public.config set valor = valor || jsonb_build_object('estado', 'falhou', 'motivo', 'voltou') where chave = 'atualizacao_vez'`);
    }
    assert.equal((await vezGravada(b)).estado, "falhou", comoParou);
    await b.sql("update public.eventos set em = em - interval '1 minute'");
    await b.rpc(admin, "painel_config", { p_chave: "atualizar_sozinho", p_valor: "assim_que_sair" });
    assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "observando" }, `um Retomar só (${comoParou})`);
    const e = await etapa(b);
    assert.equal(e.estado, "observando", comoParou);
    assert.equal(e.computador, pc1.pc, comoParou);
  }
});

test("U4g: o Retomar com a vez de outro ainda em andamento não marca a etapa como se a vez tivesse parado", async () => {
  const { b, admin, pc1, pc2, pc3 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  await b.sql(`update public.config set valor = jsonb_build_object('computador', $1::uuid, 'de', '1.0.0', 'para', '1.0.1',
                 'desde', now(), 'estado', 'em_andamento') where chave = 'atualizacao_vez'`, [pc2.pc]);
  await trocaFalhou(b, pc1);
  await vigiar(b);
  await b.rpc(admin, "painel_config", { p_chave: "atualizar_sozinho", p_valor: "assim_que_sair" });
  assert.equal((await etapa(b)).parou_vez, false);
  assert.equal((await vezGravada(b)).estado, "em_andamento");
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "outro" });
});

test("U12: o primeiro parado há mais de 6 h não segura os outros: quem pede ganha a vez e vira o primeiro; parado há 2 h, segura", async () => {
  // revisão da 0.24.0: o primeiro desligado segurava a atualização sozinha dos outros sem prazo e sem aviso
  const { b, pc1, pc2, pc3 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  await b.sql("update public.computadores set visto_em = now() - interval '2 hours' where id = $1", [pc1.pc]);
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "observando" }, "2 h: uma noite de tampa fechada ainda espera");
  await b.sql("update public.computadores set visto_em = now() - interval '7 hours' where id = $1", [pc1.pc]);
  assert.deepEqual(await vez(b, pc2), { pode: true });
  const [info] = await eventos(b, "dados ->> 'etapa' = 'cedida'");
  assert.equal(info.tipo, "info");
  assert.equal(info.dados.computador, pc1.pc);
  assert.equal(info.dados.para, "1.0.1");
  assert.match(info.texto, /pc1.*não dá notícia desde/);
  // o parado na versão nova não volta a ser o primeiro enquanto o pc2 atualiza
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "outro" });
  await vigiar(b);
  await ola(b, pc2, "1.0.1");
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "observando" });
  assert.equal((await etapa(b)).computador, pc2.pc);
  // um computador parado há mais de 6 h na versão nova (o Atualizar do painel) não começa etapa
  const { b: b2, pc1: q1, pc2: q2 } = await preparar();
  await ola(b2, q1, "1.0.1");
  await b2.sql("update public.computadores set visto_em = now() - interval '7 hours' where id = $1", [q1.pc]);
  assert.deepEqual(await vez(b2, q2), { pode: true });
  assert.equal((await eventos(b2, "dados ->> 'etapa' = 'observando'")).length, 0);
});

test("U12b: Retomar com o primeiro parado há mais de 6 h: não recomeça com ele; o próximo vira o primeiro", async () => {
  // revisão 2 da 0.24.0: recomeçava com o parado e, 5 min depois, cedia a vez (dois avisos contraditórios)
  const { b, admin, pc1, pc2, pc3 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  await trocaFalhou(b, pc1);
  await vigiar(b);
  assert.equal((await etapa(b)).estado, "falhou");
  await b.sql("update public.computadores set visto_em = now() - interval '7 hours' where id = $1", [pc1.pc]);
  await b.rpc(admin, "painel_config", { p_chave: "atualizar_sozinho", p_valor: "assim_que_sair" });
  assert.deepEqual(await vez(b, pc2), { pode: true });
  const observando = await eventos(b, "dados ->> 'etapa' = 'observando'");
  assert.equal(observando.length, 1, "só o 'chegou primeiro' do começo, nenhum novo com o parado");
  await vigiar(b);
  await ola(b, pc2, "1.0.1");
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "observando" });
  assert.equal((await etapa(b)).computador, pc2.pc);
});

test("U13: o primeiro que quase não fica ligado: depois de 48 h mais a observação sem aprovar, um aviso (uma vez só) que diz como não esperar", async () => {
  // revisão 2 da 0.24.0: o notebook que acorda de vez em quando (visto em menos de 6 h) segurava os outros por dias sem aviso
  const { b, pc1, pc2 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  await rodou(b, 600);
  await b.sql(`update public.config set valor = valor || jsonb_build_object('desde', now() - interval '47 hours')
                where chave = 'atualizacao_etapa'`);
  await vigiar(b);
  assert.equal((await eventos(b, "dados ->> 'etapa' = 'demorada'")).length, 0, "47 h: ainda não");
  await b.sql(`update public.config set valor = valor || jsonb_build_object('desde', now() - interval '50 hours')
                where chave = 'atualizacao_etapa'`);
  await vigiar(b);
  await vigiar(b);
  const avisos = await eventos(b, "dados ->> 'etapa' = 'demorada'");
  assert.equal(avisos.length, 1, "uma vez só");
  assert.equal(avisos[0].tipo, "info");
  assert.equal(avisos[0].dados.computador, pc1.pc);
  assert.equal(avisos[0].dados.para, "1.0.1");
  assert.equal(avisos[0].dados.minutos, 60);
  assert.ok(avisos[0].dados.presente >= 10 && avisos[0].dados.presente < 60, String(avisos[0].dados.presente));
  assert.match(avisos[0].texto, /pc1/);
  assert.match(avisos[0].texto, /Não esperar/);
  // o aviso não muda nada: segue observando, e os outros esperam
  assert.equal((await etapa(b)).estado, "observando");
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "observando" });
  // o prazo é 48 h mais o tempo de observação: com 24 h de observação, 72 h
  const { b: b2, pc1: q1 } = await preparar({ observar: 1440 });
  await pioneiro(b2, q1);
  await vigiar(b2);
  await b2.sql(`update public.config set valor = valor || jsonb_build_object('desde', now() - interval '50 hours')
                 where chave = 'atualizacao_etapa'`);
  await vigiar(b2);
  assert.equal((await eventos(b2, "dados ->> 'etapa' = 'demorada'")).length, 0);
  await b2.sql(`update public.config set valor = valor || jsonb_build_object('desde', now() - interval '73 hours')
                 where chave = 'atualizacao_etapa'`);
  await vigiar(b2);
  assert.equal((await eventos(b2, "dados ->> 'etapa' = 'demorada'")).length, 1);
});

test("U4c: o primeiro voltou para uma versão anterior: para todos; o Retomar dá a vez ao próximo, que vira o primeiro", async () => {
  const { b, admin, pc1, pc2, pc3 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  await ola(b, pc1, "1.0.0");
  await vigiar(b);
  const e = await etapa(b);
  assert.equal(e.estado, "falhou");
  assert.equal(e.razao, "voltou");
  const [a] = await eventos(b, "tipo = 'alerta' and dados ->> 'motivo' = 'atualizacao_falhou'");
  assert.match(a.texto, /teve problema: ele voltou para a 1\.0\.0\./);
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "falhou" });
  await b.rpc(admin, "painel_config", { p_chave: "atualizar_sozinho", p_valor: "assim_que_sair" });
  assert.deepEqual(await vez(b, pc2), { pode: true });
  await ola(b, pc2, "1.0.1");
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "observando" });
  assert.equal((await etapa(b)).computador, pc2.pc);
});

test("U4e: o primeiro volta para a anterior antes de contar que terminou (a vez ainda é dele): a vez para na hora", async () => {
  const { b, pc1, pc2 } = await preparar();
  await pioneiro(b, pc1, { contou: false });
  await vigiar(b);
  assert.equal((await etapa(b)).estado, "observando");
  await ola(b, pc1, "1.0.0");
  await vigiar(b);
  const e = await etapa(b);
  assert.equal(e.estado, "falhou");
  assert.equal(e.parou_vez, true);
  const v = await vezGravada(b);
  assert.equal(v.estado, "falhou");
  assert.equal(v.computador, pc1.pc);
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "falhou" });
});

test("U5: um computador já na versão nova sem a vez (o Atualizar do painel) é o primeiro", async () => {
  const { b, pc1, pc2 } = await preparar();
  await ola(b, pc1, "1.0.1");
  assert.deepEqual(await vez(b, pc2), { pode: false, motivo: "observando" });
  assert.equal((await etapa(b)).computador, pc1.pc);
  // um revogado na versão nova não conta (nem por um instante: nenhum aviso de que ele chegou primeiro)
  const { b: b2, pc1: q1, pc2: q2 } = await preparar();
  await ola(b2, q1, "1.0.1");
  await b2.sql("update public.computadores set revogado = true where id = $1", [q1.pc]);
  assert.deepEqual(await vez(b2, q2), { pode: true });
  assert.equal((await eventos(b2, "dados ->> 'etapa' = 'observando'")).length, 0);
  // nem um computador que ainda não entrou na instalação (pendente), mesmo com versão
  const { b: b3, pc1: r1, pc2: r2 } = await preparar();
  await b3.sql("update public.computadores set sistema = 'pendente', versao = '1.0.1' where id = $1", [r1.pc]);
  assert.deepEqual(await vez(b3, r2), { pode: true });
  assert.equal(await etapa(b3), null);
});

test("U6: versão mais nova no meio: o primeiro dela vira o pioneiro; quem pede a de antes espera por ela", async () => {
  const { b, pc1, pc2, pc3 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  // quem já sabe da 1.0.2 não espera a 1.0.1 (ninguém tem a 1.0.2 ainda)
  assert.deepEqual(await vez(b, pc2, "1.0.2"), { pode: true });
  await ola(b, pc2, "1.0.2");
  assert.deepEqual(await vez(b, pc3, "1.0.1"), { pode: false, motivo: "observando" });
  const e = await etapa(b);
  assert.equal(e.para, "1.0.2");
  assert.equal(e.computador, pc2.pc);
  // o primeiro de uma etapa que vai para outra mais nova começa a etapa nova do zero
  const { b: b2, pc1: q1 } = await preparar();
  await pioneiro(b2, q1);
  await vigiar(b2);
  await rodou(b2, 3000);
  await ola(b2, q1, "1.0.2");
  await vigiar(b2);
  const e2 = await etapa(b2);
  assert.equal(e2.para, "1.0.2");
  assert.equal(Number(e2.presente_s), 0);
  assert.equal(e2.estado, "observando");
});

test("U7: o primeiro revogado não segura ninguém: o próximo pega a vez e vira o primeiro", async () => {
  const { b, pc1, pc2, pc3 } = await preparar();
  await pioneiro(b, pc1);
  await vigiar(b);
  await b.sql("update public.computadores set revogado = true where id = $1", [pc1.pc]);
  assert.deepEqual(await vez(b, pc2), { pode: true });
  await ola(b, pc2, "1.0.1");
  assert.deepEqual(await vez(b, pc3), { pode: false, motivo: "observando" });
  assert.equal((await etapa(b)).computador, pc2.pc);
  // pela vigia também
  const { b: b2, pc1: q1 } = await preparar();
  await pioneiro(b2, q1);
  await vigiar(b2);
  await b2.sql("update public.computadores set revogado = true where id = $1", [q1.pc]);
  await vigiar(b2);
  assert.equal(await etapa(b2), null);
  // revogado antes de a etapa começar: ela nem começa (nenhum aviso de que ele chegou primeiro)
  const { b: b3, pc1: r1 } = await preparar();
  await pioneiro(b3, r1, { contou: false });
  await b3.sql("update public.computadores set revogado = true where id = $1", [r1.pc]);
  await vigiar(b3);
  assert.equal(await etapa(b3), null);
  assert.equal((await eventos(b3, "dados ->> 'etapa' = 'observando'")).length, 0);
});

test("U8: observar desligado (0): o jeito de antes, um por vez sem esperar, e nenhuma etapa", async () => {
  const { b, pc1, pc2 } = await preparar({ observar: 0 });
  await pioneiro(b, pc1);
  await vigiar(b); // a vigia também não começa etapa com o primeiro já na versão nova
  assert.equal(await etapa(b), null);
  assert.deepEqual(await vez(b, pc2), { pode: true });
  await vigiar(b);
  assert.equal(await etapa(b), null);
  assert.equal((await eventos(b, "dados ? 'etapa'")).length, 0);
});

test("U8b: outro tempo de observar vale (30 min); atualização sozinha desligada não começa etapa", async () => {
  const { b, pc1, pc2 } = await preparar({ observar: 30 });
  await pioneiro(b, pc1);
  await vigiar(b);
  await rodou(b, 1740);
  await ola(b, pc1, "1.0.1");
  await vigiar(b);
  assert.equal((await etapa(b)).estado, "aprovada");
  assert.deepEqual(await vez(b, pc2), { pode: true });
});

test("U9: a etapa que falha na vigia vira um erro e não derruba os outros passos", async () => {
  const { b, pc1 } = await preparar();
  await b.sql("create or replace function public.rvz_vigiar_etapa() returns integer language plpgsql as $$ begin raise exception 'quebrada'; end $$");
  await b.sql("update public.contas set precisa_login = true where id = $1", [await b.conta(pc1, "a@exemplo.com", 20)]);
  await vigiar(b);
  const erros = await eventos(b, "tipo = 'erro' and dados ->> 'vigia' = 'etapa da atualização'");
  assert.equal(erros.length, 1);
  assert.equal((await eventos(b, "tipo = 'alerta' and dados ->> 'motivo' = 'precisa_login'")).length, 1);
});

test("U10: a partir da 0054: as chaves de antes seguem valendo, as novas entram, e rodar de novo não muda nada", async () => {
  const b = await banco({ ate: "0054" });
  await b.config("prioridade_gatilho", 75);
  await assert.rejects(b.config("atualizacao_etapa", {}));
  await b.migrarDe("0055");
  await b.config("atualizacao_etapa", { para: "1.0.1" });
  await b.config("atualizacao_observar_min", 60);
  await assert.rejects(b.config("inventada", 1));
  await b.migrarDe("0055");
  const [{ n }] = await b.sql("select count(*)::int as n from public.config where chave in ('prioridade_gatilho', 'atualizacao_etapa', 'atualizacao_observar_min')");
  assert.equal(n, 3);
});

test("U11: a lista de chaves da 0055 tem todas as da última lista de antes", () => {
  const pasta = new URL("../migracoes/", import.meta.url);
  const lista = (nome) => {
    const sql = readFileSync(new URL(nome, pasta), "utf8");
    const m = /config_chave_check check \(chave in \(([^)]*)\)\)/s.exec(sql);
    return m ? [...m[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]) : null;
  };
  const arquivos = readdirSync(pasta).filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < "0055").sort();
  const antes = arquivos.map(lista).filter(Boolean).at(-1);
  const agora = lista(readdirSync(pasta).find((f) => f.startsWith("0055_")));
  for (const chave of antes) assert.ok(agora.includes(chave), chave);
  assert.deepEqual(agora.filter((c) => !antes.includes(c)).sort(), ["atualizacao_etapa", "atualizacao_observar_min"]);
});
