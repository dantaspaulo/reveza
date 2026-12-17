// 0071: a troca à mão pedida enquanto a conta ainda está na trilha de um projeto. O caso: a pessoa desliga o projeto,
// tira a conta dele e manda usar agora; a trilha ainda está com a conta (o agente a pede por mais 10 minutos e a nuvem só
// soltava 10 minutos depois), o painel recusava, mandava tirar do projeto a conta que já tinha saído, e o pedido se
// perdia. Agora o pedido espera a trilha soltar e a nuvem o faz sozinha; a trilha que não serve mais solta antes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { banco } from "./apoio.mjs";

const RECUSA = "a conta é só de projetos separados ou está na trilha de um projeto";

// a troca automática desligada deixa ver só o que a pessoa pediu; os testes que precisam dela ligam
async function cenario({ auto = false } = {}) {
  const b = await banco();
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador("mini");
  await b.config("auto", auto);
  await b.config("modo", "limiar");
  const atual = await b.conta(pc, "atual@exemplo.com", 40);
  await usar(b, pc, atual);
  return { b, admin, pc, atual };
}

const usar = (b, pc, conta) =>
  b.sql(`insert into public.atribuicao (computador_id, conta_id, motivo, decidido_em)
         values ($1, $2, 'teste', now() - interval '1 hour')
         on conflict (computador_id, provedor) do update set conta_id = excluded.conta_id, motivo = excluded.motivo,
                                                             decidido_em = excluded.decidido_em`, [pc.pc, conta]);

async function projeto(b, admin, nome, contas) {
  const r = await b.rpc(admin, "painel_unidade", { p_id: null, p_campos: { nome, modo: "ligado", contas } });
  assert.equal(r.ok, true, r.erro);
  const [{ id }] = await b.sql("select id from public.empresas where nome = $1", [nome]);
  return id;
}

async function mudar(b, admin, id, campos) {
  const r = await b.rpc(admin, "painel_unidade", { p_id: id, p_campos: campos });
  assert.equal(r.ok, true, r.erro);
}

const pedir = (b, pc, ids) => b.rpc(pc, "agente_trilhas", { p_empresas: `{${ids.join(",")}}` });
const trocar = (b, admin, pc, conta) => b.rpc(admin, "painel_trocar_agora", { p_computador: pc.pc, p_conta: conta });
const decidir = (b) => b.sql("select public.decidir()");
// o último pedido da trilha ficou para trás, como se o tempo tivesse passado
const semPedido = (b, minutos, emp = null) =>
  b.sql(`update public.atribuicao_trilhas set pedida_em = now() - make_interval(mins => $1) where $2::uuid is null or empresa_id = $2`, [minutos, emp]);
const trilha = async (b, pc, emp) =>
  (await b.sql("select conta_id from public.atribuicao_trilhas where computador_id = $1 and empresa_id = $2", [pc.pc, emp]))[0]?.conta_id ?? null;
const pedidos = (b) => b.sql("select computador_id, conta_id, user_id from public.trocas_pedidas order by pedida_em");
const alertas = (b) =>
  b.sql("select texto, dados from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'troca_pedida_saiu' order by id");

/** Uma conta que a trilha do projeto pegou; depois o projeto é desligado e a conta sai dele. */
async function presaNaTrilha(b, admin, pc, nome = "Alfa", email = "presa@exemplo.com", pct = 10) {
  const conta = await b.conta(pc, email, pct);
  const p = await projeto(b, admin, nome, [conta]);
  const r = await pedir(b, pc, [p]);
  assert.equal(r.trilhas.find((t) => t.empresa === p)?.conta_id, conta, "a trilha pegou a conta do projeto");
  await mudar(b, admin, p, { modo: "desligado" });
  await mudar(b, admin, p, { contas: [] });
  return { conta, p };
}

test("o caso inteiro: projeto desligado, conta tirada, o pedido espera e a troca sai quando a trilha solta", async () => {
  const { b, admin, pc, atual } = await cenario();
  const { conta, p } = await presaNaTrilha(b, admin, pc);

  const r = await trocar(b, admin, pc, conta);
  // ok falso e o texto de antes: o painel que não conhece o `pendente` nunca mostra uma troca que não aconteceu
  assert.equal(r.ok, false);
  assert.equal(r.erro, RECUSA);
  assert.equal(r.pendente, true);
  assert.equal(r.projeto, "Alfa");
  assert.ok(Date.parse(r.ate) > Date.now() + 25 * 60_000, "vale 30 minutos");
  assert.equal(r.espera, undefined, "o nome interno da espera não sai para fora");
  assert.equal(await b.atribuida(pc), atual);
  assert.deepEqual(await pedidos(b), [{ computador_id: pc.pc, conta_id: conta, user_id: admin.id }]);
  const [a] = await b.sql("select user_id, alvo, detalhes from public.auditoria where acao = 'trocar_pendente'");
  assert.equal(a.user_id, admin.id);
  assert.equal(a.alvo, conta);
  assert.equal(a.detalhes.computador, pc.pc);

  // a trilha ainda é pedida (processo vivo, ou os 10 minutos do agente): ninguém tira o login da sessão
  await pedir(b, pc, [p]);
  await decidir(b);
  assert.equal(await trilha(b, pc, p), conta);
  assert.equal(await b.atribuida(pc), atual);
  assert.equal((await pedidos(b)).length, 1, "o pedido segue esperando");

  // o agente para de pedir: a trilha solta em 2 minutos e a conta vai para o computador na mesma volta
  await semPedido(b, 3);
  const depois = await pedir(b, pc, []);
  assert.deepEqual(depois.trilhas, []);
  assert.equal(await b.atribuida(pc), conta);
  const [l] = await b.sql("select motivo, teto_manual, teto_manual_ate from public.atribuicao where computador_id = $1", [pc.pc]);
  assert.equal(l.motivo, "pedido pelo painel");
  assert.equal(l.teto_manual, true, "a escolha à mão vale como a feita na hora");
  assert.ok(l.teto_manual_ate);
  assert.deepEqual(await pedidos(b), []);
  const [ev] = await b.sql("select dados from public.eventos where tipo = 'troca' order by id desc limit 1");
  assert.equal(ev.dados.para, conta);
  assert.equal(ev.dados.de, atual);
  assert.equal(ev.dados.motivo, "pedido pelo painel");
  // quem chamou foi o computador; quem trocou foi a pessoa
  const [au] = await b.sql("select user_id, alvo, detalhes from public.auditoria where acao = 'trocar'");
  assert.equal(au.user_id, admin.id);
  assert.equal(au.alvo, conta);
  assert.ok(au.detalhes.pedida_em);
  assert.equal((await alertas(b)).length, 0);
  await decidir(b);
  assert.equal(await b.atribuida(pc), conta, "a volta seguinte não desfaz");
});

test("sem a palavra do agente, a trilha desligada segue com os 10 minutos, e a decisão de cada minuto cumpre o pedido", async () => {
  const { b, admin, pc, atual } = await cenario();
  const { conta, p } = await presaNaTrilha(b, admin, pc);
  assert.equal((await trocar(b, admin, pc, conta)).pendente, true);
  // 5 minutos sem pedido pode ser a chamada que falhou, com a sessão viva: só o silêncio não tira o login dela
  await semPedido(b, 5);
  await decidir(b);
  assert.equal(await trilha(b, pc, p), conta);
  assert.equal(await b.atribuida(pc), atual);
  await semPedido(b, 11);
  await decidir(b);
  assert.equal(await trilha(b, pc, p), null);
  assert.equal(await b.atribuida(pc), conta);
  assert.deepEqual(await pedidos(b), []);
});

test("a soltura antes da hora é só da trilha que não serve mais", async () => {
  const { b, admin, pc } = await cenario();
  const boa = await b.conta(pc, "boa@exemplo.com", 10);
  const outra = await b.conta(pc, "outra@exemplo.com", 60);
  const p = await projeto(b, admin, "Alfa", [boa, outra]);
  await pedir(b, pc, [p]);
  assert.equal(await trilha(b, pc, p), boa);
  // projeto ligado e conta dele: os 10 minutos de sempre, mesmo com o agente sem pedir
  await semPedido(b, 9);
  await pedir(b, pc, []);
  assert.equal(await trilha(b, pc, p), boa);
  // a conta saiu do projeto ligado: não serve mais
  await mudar(b, admin, p, { contas: [outra] });
  await semPedido(b, 1);
  await pedir(b, pc, []);
  assert.equal(await trilha(b, pc, p), boa, "menos de 2 minutos: o agente pode ter acabado de religar");
  await semPedido(b, 3);
  // a lista cheia (50) não prova que falta alguma
  await pedir(b, pc, Array.from({ length: 50 }, () => randomUUID()));
  assert.equal(await trilha(b, pc, p), boa);
  await pedir(b, pc, []);
  assert.equal(await trilha(b, pc, p), null);
  // de volta, com a conta que serve: 11 minutos sem pedido solta como antes
  await pedir(b, pc, [p]);
  assert.equal(await trilha(b, pc, p), outra);
  await semPedido(b, 11);
  await pedir(b, pc, []);
  assert.equal(await trilha(b, pc, p), null);
});

test("a trilha que outro projeto ligado divide não solta antes da hora", async () => {
  const { b, admin, pc } = await cenario();
  const conta = await b.conta(pc, "dividida@exemplo.com", 10);
  const x = await projeto(b, admin, "Alfa", [conta]);
  const y = await projeto(b, admin, "Beta", [conta]);
  await pedir(b, pc, [x]);
  await b.sql("update public.atribuicao_trilhas set unidades = array[$1, $2]::uuid[]", [x, y]);
  await mudar(b, admin, x, { modo: "desligado" });
  await semPedido(b, 5);
  await pedir(b, pc, []);
  assert.equal(await trilha(b, pc, x), conta, "pode haver sessão do Beta neste login");
  await semPedido(b, 11);
  await pedir(b, pc, []);
  assert.equal(await trilha(b, pc, x), null);
});

test("o pedido vence em 30 minutos e sai com um aviso, sem trocar nada", async () => {
  const { b, admin, pc, atual } = await cenario();
  const { conta, p } = await presaNaTrilha(b, admin, pc);
  await trocar(b, admin, pc, conta);
  await b.sql("update public.trocas_pedidas set ate = now() - interval '1 second'");
  await pedir(b, pc, [p]);
  await decidir(b);
  assert.deepEqual(await pedidos(b), []);
  assert.equal(await b.atribuida(pc), atual);
  const avisos = await alertas(b);
  assert.equal(avisos.length, 1, "um aviso só");
  assert.deepEqual(avisos[0].dados, { motivo: "troca_pedida_saiu", porque: "venceu", computador: pc.pc, conta });
  assert.equal(avisos[0].texto,
    "A troca pedida de mini para presa@exemplo.com não aconteceu em 30 minutos: a conta não ficou livre a tempo. Confira se o computador está ligado e se ainda há sessão de projeto aberta nele, e peça de novo.");
  await semPedido(b, 11);
  await decidir(b);
  assert.equal(await b.atribuida(pc), atual, "vencido não volta");
});

test("conta reservada de verdade: a recusa de sempre, sem pedido", async () => {
  const { b, admin, pc, atual } = await cenario();
  const livre = await b.conta(pc, "livre@exemplo.com", 10);
  const emTrilha = await b.conta(pc, "emtrilha@exemplo.com", 5);
  const p = await projeto(b, admin, "Alfa", [livre, emTrilha]);
  await pedir(b, pc, [p]);
  assert.equal(await trilha(b, pc, p), emTrilha);
  for (const conta of [livre, emTrilha])
    assert.deepEqual(await trocar(b, admin, pc, conta), { ok: false, erro: RECUSA, projeto: "Alfa" });
  assert.deepEqual(await pedidos(b), []);
  assert.equal(await b.atribuida(pc), atual);
  assert.equal((await b.sql("select count(*)::int n from public.auditoria where acao like 'trocar%'"))[0].n, 0);
});

test("conta na trilha de outro computador: recusa, sem pedido; e a API segue recusando", async () => {
  const { b, admin, pc } = await cenario();
  const { conta } = await presaNaTrilha(b, admin, pc);
  const outro = await b.computador("outro");
  assert.deepEqual(await trocar(b, admin, outro, conta), { ok: false, erro: RECUSA, projeto: "Alfa" });
  const api = await b.rpc("servico", "api_trocar", { p_user: admin.id, p_computador: pc.pc, p_conta: conta });
  assert.deepEqual(api, { ok: false, erro: RECUSA });
  assert.deepEqual(await pedidos(b), []);
});

test("sem login guardado, esperar não adianta: recusa na hora", async () => {
  const { b, admin, pc } = await cenario();
  const { conta } = await presaNaTrilha(b, admin, pc);
  await b.sql("delete from public.cofre where conta_id = $1", [conta]);
  assert.deepEqual(await trocar(b, admin, pc, conta), { ok: false, erro: "conta sem login guardado" });
  assert.deepEqual(await pedidos(b), []);
});

// a conta muda enquanto o pedido espera: nada é atribuído, e o aviso diz por quê
const NO_MEIO = [
  ["esgotada", "conta esgotada: espere a janela renovar",
    (b, { conta }) => b.sql("update public.uso_janelas set pct = 100 where conta_id = $1", [conta])],
  ["sem login", "conta pausada ou sem login",
    (b, { conta }) => b.sql("update public.contas set precisa_login = true where id = $1", [conta])],
  ["pausada", "conta pausada ou sem login",
    (b, { conta }) => b.sql("update public.contas set pausada = true where id = $1", [conta])],
  ["em uso em outro computador", "a conta está em uso em outro computador",
    async (b, { conta }) => {
      const outro = await b.computador("outro");
      await b.sql("delete from public.atribuicao_trilhas");
      await usar(b, outro, conta);
    }],
  ["reservada de novo", RECUSA, (b, { conta, p, admin }) => mudar(b, admin, p, { modo: "ligado", contas: [conta] })],
];
for (const [nome, erro, muda] of NO_MEIO) {
  test(`a conta ficou ${nome} no meio da espera: não atribui, e o pedido sai com aviso`, async () => {
    const { b, admin, pc, atual } = await cenario();
    const { conta, p } = await presaNaTrilha(b, admin, pc);
    assert.equal((await trocar(b, admin, pc, conta)).pendente, true);
    await muda(b, { conta, p, admin });
    await semPedido(b, 11);
    await decidir(b);
    await decidir(b);
    assert.equal(await b.atribuida(pc), atual);
    assert.deepEqual(await pedidos(b), []);
    const avisos = await alertas(b);
    assert.equal(avisos.length, 1);
    assert.deepEqual(avisos[0].dados, { motivo: "troca_pedida_saiu", porque: "recusada", computador: pc.pc, conta, erro });
    assert.equal(avisos[0].texto, `A troca pedida de mini para presa@exemplo.com não aconteceu: ${erro}.`);
  });
}

test("uma sessão de projeto segura a conta em uso: o pedido espera ela também", async () => {
  const { b, admin, pc, atual } = await cenario();
  const { conta } = await presaNaTrilha(b, admin, pc);
  assert.equal((await trocar(b, admin, pc, conta)).pendente, true);
  const g = await projeto(b, admin, "Gama", [atual]);
  await usar(b, pc, atual);
  await b.sql("update public.atribuicao set segura_ate = now() + interval '5 minutes', segura_unidades = array[$1]::uuid[] where computador_id = $2",
    [g, pc.pc]);
  await semPedido(b, 11);
  await decidir(b);
  assert.equal(await b.atribuida(pc), atual);
  assert.equal((await pedidos(b)).length, 1, "segue esperando");
  await b.sql("update public.atribuicao set segura_ate = now() - interval '1 minute'");
  await decidir(b);
  assert.equal(await b.atribuida(pc), conta);
});

test("a escolha mais nova vale: outra troca, outro pedido ou a API tiram o que esperava, sem aviso", async () => {
  const { b, admin, pc } = await cenario();
  const livre = await b.conta(pc, "livre@exemplo.com", 20);
  const livre2 = await b.conta(pc, "livre2@exemplo.com", 20);
  const um = await presaNaTrilha(b, admin, pc, "Alfa", "um@exemplo.com");
  const dois = await presaNaTrilha(b, admin, pc, "Beta", "dois@exemplo.com");

  // outra troca, na hora
  await trocar(b, admin, pc, um.conta);
  assert.equal((await trocar(b, admin, pc, livre)).ok, true);
  assert.deepEqual(await pedidos(b), []);

  // outro pedido
  await trocar(b, admin, pc, um.conta);
  await trocar(b, admin, pc, dois.conta);
  assert.deepEqual((await pedidos(b)).map((x) => x.conta_id), [dois.conta]);

  // a API, depois do pedido (a linha da decisão é mais nova)
  const r = await b.rpc("servico", "api_trocar", { p_user: admin.id, p_computador: pc.pc, p_conta: livre2 });
  assert.equal(r.ok, true, r.erro);
  await semPedido(b, 11);
  await decidir(b);
  assert.equal(await b.atribuida(pc), livre2);
  assert.deepEqual(await pedidos(b), []);
  assert.equal((await alertas(b)).length, 0);
});

test("a recusa de outra conta não tira o pedido que espera, nem a troca da conta do agy", async () => {
  const { b, admin, pc } = await cenario();
  const { conta } = await presaNaTrilha(b, admin, pc);
  const cheia = await b.conta(pc, "cheia@exemplo.com", 100);
  await b.sql("update public.computadores set provedores = '{claude,agy}' where id = $1", [pc.pc]);
  const agy = await b.conta(pc, "agy@exemplo.com", 10, { provedor: "agy" });
  await trocar(b, admin, pc, conta);
  assert.equal((await trocar(b, admin, pc, cheia)).ok, false);
  assert.equal((await trocar(b, admin, pc, agy)).ok, true);
  assert.deepEqual((await pedidos(b)).map((x) => x.conta_id), [conta]);
});

test("quem pediu deixou de ser administrador, ou o computador saiu: o pedido sai sem trocar", async () => {
  for (const sai of [
    (b, admin) => b.sql("update public.membros set papel = 'leitura' where user_id = $1", [admin.id]),
    (b, admin) => b.sql("delete from public.membros where user_id = $1", [admin.id]),
    (b, admin, pc) => b.sql("update public.computadores set revogado = true where id = $1", [pc.pc]),
  ]) {
    const { b, admin, pc, atual } = await cenario();
    const { conta } = await presaNaTrilha(b, admin, pc);
    await trocar(b, admin, pc, conta);
    await sai(b, admin, pc);
    await b.sql("delete from public.atribuicao_trilhas");
    await decidir(b);
    assert.deepEqual(await pedidos(b), []);
    assert.equal(await b.atribuida(pc), atual);
    assert.equal((await alertas(b)).length, 0);
  }
});

test("o pedido sai antes da escolha automática: outro computador no limite não leva a conta pedida", async () => {
  const { b, admin, pc } = await cenario();
  const outro = await b.computador("outro");
  const cheia = await b.conta(outro, "cheia@exemplo.com", 100);
  await usar(b, outro, cheia);
  const { conta } = await presaNaTrilha(b, admin, pc);
  await trocar(b, admin, pc, conta);
  await b.config("auto", true);
  await semPedido(b, 11);
  await decidir(b);
  assert.equal(await b.atribuida(pc), conta);
  assert.notEqual(await b.atribuida(outro), conta);
});

test("a trilha passa para outra conta do projeto: a conta pedida vai para quem pediu na mesma busca", async () => {
  const { b, admin, pc } = await cenario();
  const x = await b.conta(pc, "x@exemplo.com", 10);
  const p = await projeto(b, admin, "Alfa", [x]);
  await pedir(b, pc, [p]);
  assert.equal(await trilha(b, pc, p), x);
  const y = await b.conta(pc, "y@exemplo.com", 20);
  await mudar(b, admin, p, { contas: [y] });
  const r = await trocar(b, admin, pc, x);
  assert.equal(r.pendente, true);
  await pedir(b, pc, [p]); // a sessão do projeto segue viva
  assert.equal(await trilha(b, pc, p), y);
  assert.equal(await b.atribuida(pc), x, "não fica livre à espera da próxima volta, que outro computador pode vencer");
  assert.equal((await pedidos(b)).length, 0);
});

test("as travas vêm na ordem do resto da nuvem, nenhuma à espera, e a que não deu solta as outras", async () => {
  const { b } = await cenario();
  const [{ prosrc }] = await b.sql("select prosrc from pg_proc where proname = 'rvz_cumprir_trocas_pedidas'");
  const codigo = prosrc.replace(/--.*$/gm, "");
  const onde = ["from public.computadores where not revogado order by id for update skip locked", "from public.atribuicao where computador_id = t.computador_id and provedor = 'claude' for update skip locked",
    "pg_try_advisory_xact_lock(778801)", "public.rvz_trocar_conferido("].map((s) => codigo.indexOf(s));
  assert.ok(onde.every((n) => n > 0), String(onde));
  assert.deepEqual([...onde].sort((a, c) => a - c), onde, "computadores, atribuição, decisão e só então a troca");
  for (const m of codigo.matchAll(/for update( of p)?( skip locked)?/g)) assert.ok(m[2], "nenhuma espera");
  assert.doesNotMatch(codigo, /[^_]pg_advisory_xact_lock|perform pg_advisory/);
  // sair de dentro das travas é sempre por erro, que as solta: o "continue" as seguraria até o fim da decisão
  const dentro = codigo.slice(onde[0], onde[3]);
  assert.doesNotMatch(dentro, /continue/);
});

test("um pedido com erro não derruba a decisão nem o pedido de outro computador", async () => {
  const { b, admin, pc, atual } = await cenario();
  const dois = await b.computador("dois");
  await usar(b, dois, await b.conta(dois, "atual2@exemplo.com", 40));
  const um = await presaNaTrilha(b, admin, pc, "Alfa", "um@exemplo.com");
  const outra = await presaNaTrilha(b, admin, dois, "Beta", "dois@exemplo.com");
  assert.equal((await trocar(b, admin, pc, um.conta)).pendente, true);
  assert.equal((await trocar(b, admin, dois, outra.conta)).pendente, true);
  await b.sql(`create function public.quebra() returns trigger language plpgsql as $$
    begin if new.conta_id = '${um.conta}' then raise exception 'quebrou de propósito'; end if; return new; end $$`);
  await b.sql("create trigger quebra before insert or update on public.atribuicao for each row execute function public.quebra()");
  await semPedido(b, 11);
  await decidir(b);
  assert.equal(await b.atribuida(dois), outra.conta);
  assert.equal(await b.atribuida(pc), atual);
  assert.deepEqual((await pedidos(b)).map((x) => x.conta_id), [um.conta], "o que deu erro fica para a próxima volta");
  await b.sql("drop trigger quebra on public.atribuicao");
  await decidir(b);
  assert.equal(await b.atribuida(pc), um.conta);
});

test("só administrador pede; a tabela e as funções de dentro não abrem para ninguém de fora", async () => {
  const { b, admin, pc } = await cenario();
  const { conta } = await presaNaTrilha(b, admin, pc);
  const leitor = { id: await b.usuario("leitura", "leitor@exemplo.com"), aal: "aal2" };
  for (const quem of [leitor, pc, { ...admin, id: leitor.id }]) await assert.rejects(trocar(b, quem, pc, conta));
  assert.deepEqual(await pedidos(b), []);
  await trocar(b, admin, pc, conta);
  for (const quem of ["anon", leitor, admin, pc]) {
    for (const sql of ["select * from public.trocas_pedidas", "delete from public.trocas_pedidas",
      `insert into public.trocas_pedidas (computador_id, conta_id, user_id) values ('${pc.pc}', '${conta}', '${admin.id}')`,
      "select public.rvz_cumprir_trocas_pedidas()", `select public.rvz_trocar_conferido('${pc.pc}', '${conta}')`,
      `select public.rvz_conferir_troca('${pc.pc}', '${conta}')`, `select public.rvz_reservada_a_projeto('${conta}')`])
      await assert.rejects(b.como(quem, sql), /permission denied/, sql);
  }
  assert.equal((await pedidos(b)).length, 1);
});

test("reaplicar a migração guarda o pedido que espera", async () => {
  const { b, admin, pc } = await cenario();
  const { conta } = await presaNaTrilha(b, admin, pc);
  await trocar(b, admin, pc, conta);
  await b.migrarDe("0071");
  assert.deepEqual((await pedidos(b)).map((x) => x.conta_id), [conta]);
});
