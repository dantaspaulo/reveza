// 0070 e 0072: as conversas de um projeto que rodam na conta do computador, fora da trilha dele. O caso: o computador
// reiniciou, o programa que abre as conversas abriu antes da configuração do lançador, e nenhuma entrou na trilha do
// projeto. As contas do projeto ficaram paradas, as gerais acabaram, e a nuvem não dizia nada (ou mandava tirar a conta
// do projeto, que não é o conserto).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { banco } from "./apoio.mjs";

const PASTA = "~/Code/alfa";

async function cenario({ contas = 1, livre = 10, modo = "ligado", pctAtual = 40 } = {}) {
  const b = await banco();
  await b.config("auto", true);
  await b.config("modo", "limiar");
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador("mini");
  const atual = await b.conta(pc, "atual@exemplo.com", pctAtual);
  await b.sql(`insert into public.atribuicao (computador_id, conta_id, motivo, decidido_em)
               values ($1, $2, 'teste', now() - interval '1 hour')`, [pc.pc, atual]);
  const doProjeto = [];
  for (let i = 1; i <= contas; i++) doProjeto.push(await b.conta(pc, `projeto${i}@exemplo.com`, livre));
  const p = await projeto(b, admin, "Alfa", doProjeto, PASTA, modo);
  await passouOTempo(b);
  return { b, admin, pc, atual, doProjeto, p };
}

async function projeto(b, admin, nome, contas, pasta, modo = "ligado") {
  const r = await b.rpc(admin, "painel_unidade", { p_id: null, p_campos: { nome, modo, contas, pastas: [{ tipo: "pasta", padrao: pasta }] } });
  assert.equal(r.ok, true, r.erro);
  return r.id;
}

// a última mudança no projeto ficou para trás
const passouOTempo = (b) => b.sql("update public.auditoria set em = em - interval '40 minutes'");

const conversa = (b, pc, pasta, contas, min = 1) =>
  b.sql(`insert into public.sessoes (id, computador_id, pasta, inicio, fim, contas)
         values (gen_random_uuid()::text, $1, $2, now() - interval '2 hours', now() - make_interval(mins => $3), $4::uuid[])`,
  [pc.pc, pasta, min, contas]);

const fora = (b, pc) => b.sql("select nome, conversas from public.rvz_fora_da_trilha($1)", [pc.pc]);
const vigiar = (b) => b.sql("select public.vigiar()");
const avisos = (b, motivo = "fora_da_trilha") =>
  b.sql("select texto, dados from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = $1 order by id", [motivo]);

test("conversa do projeto na conta do computador, com conta do projeto livre: um aviso só, com o que fazer", async () => {
  const { b, pc, atual, p } = await cenario();
  await conversa(b, pc, `${PASTA}/api`, [atual]);
  await conversa(b, pc, PASTA, [atual]);
  await conversa(b, pc, "~/Code/outra", [atual]);
  await vigiar(b);
  await vigiar(b);
  const [a, ...resto] = await avisos(b);
  assert.equal(resto.length, 0, "um aviso por projeto e computador a cada 6 horas");
  assert.deepEqual(a.dados, { motivo: "fora_da_trilha", computador: pc.pc, empresa: p, projeto: "Alfa", conversas: 2 });
  assert.equal(
    a.texto,
    "As conversas de Alfa no computador mini estão na conta do computador, e não na do projeto: o programa em que elas rodam abriu sem o lançador do Reveza. Feche e abra de novo esse programa.",
  );
  // passadas as 6 horas e ainda fora, avisa de novo
  await b.sql("update public.eventos set em = em - interval '7 hours'");
  await vigiar(b);
  assert.equal((await avisos(b)).length, 2);
});

test("a conversa do projeto bate o limite na conta do computador: o aviso de falta de conta diz que ela está fora da do projeto", async () => {
  const { b, pc, atual } = await cenario({ pctAtual: 99 });
  await conversa(b, pc, PASTA, [atual]);
  const r = await b.rpc(pc, "agente_limite", { p_conta: atual, p_sessao: null });
  assert.equal(r.ok, true);
  assert.equal(await b.atribuida(pc), atual, "a conta do projeto continua reservada a ele");
  const [a, ...resto] = await avisos(b, "sem_livre");
  assert.equal(resto.length, 0);
  assert.deepEqual(a.dados, { motivo: "sem_livre", computador: pc.pc, reservadas: 1, projetos: "Alfa", fora: "Alfa" });
  assert.equal(
    a.texto,
    "Nenhuma conta livre para trocar. Há conta com folga no projeto (Alfa), mas as conversas de Alfa estão na conta deste computador, e não na do projeto: feche e abra de novo o programa em que elas rodam.",
  );
});

test("sem conversa do projeto, o aviso de falta de conta segue mandando tirar a conta do projeto", async () => {
  const { b, pc, atual } = await cenario({ pctAtual: 99 });
  await conversa(b, pc, "~/Code/outra", [atual]);
  await b.rpc(pc, "agente_limite", { p_conta: atual, p_sessao: null });
  const [a] = await avisos(b, "sem_livre");
  assert.equal("fora" in a.dados, false);
  assert.match(a.texto, /1 conta com folga está reservada para projeto \(Alfa\): tire-a do projeto/);
});

test("um erro ao olhar as conversas não para a decisão nem some com o aviso", async () => {
  const { b, pc, atual } = await cenario({ pctAtual: 99 });
  await conversa(b, pc, PASTA, [atual]);
  await b.sql(`create or replace function public.rvz_fora_da_trilha(p_pc uuid)
               returns table (empresa_id uuid, nome text, conversas integer) language plpgsql stable as $$
               begin raise exception 'quebrou'; end $$`);
  const r = await b.rpc(pc, "agente_limite", { p_conta: atual, p_sessao: null });
  assert.equal(r.ok, true);
  const [a] = await avisos(b, "sem_livre");
  assert.equal(a.dados.reservadas, 1);
  // e na vigia: o passo novo falha sozinho, o resto roda
  await b.sql("update public.computadores set visto_em = now() - interval '10 minutes'");
  const outro = await b.computador("outro");
  await vigiar(b);
  assert.equal((await avisos(b, "computador_parado")).length, 1);
  assert.ok(outro.pc);
});

test("sem alarme falso: conversa na trilha, na conta do projeto, de outra pasta, parada, de antes da troca ou do futuro", async () => {
  const { b, admin, pc, atual, doProjeto, p } = await cenario({ contas: 2 });
  await conversa(b, pc, "~/Code/outra", [atual]); // não é do projeto
  await conversa(b, pc, "", [atual]); // sem pasta (agente antigo)
  await conversa(b, pc, PASTA, [doProjeto[0]]); // gastou só a conta do projeto
  await conversa(b, pc, PASTA, [atual], 11); // parou há mais de 10 minutos: a trilha já pode ter saído
  await conversa(b, pc, PASTA, [atual], -30); // relógio do computador adiantado
  assert.deepEqual(await fora(b, pc), []);
  // na trilha: a conversa antiga gastou a conta do computador antes de entrar nela
  await conversa(b, pc, PASTA, [atual, doProjeto[0]]);
  assert.equal((await fora(b, pc)).length, 1, "sem a trilha, ela conta");
  await b.rpc(pc, "agente_trilhas", { p_empresas: `{${p}}` });
  assert.deepEqual(await fora(b, pc), []);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 0);
  assert.ok(admin);
});

test("sem alarme falso: projeto desligado, em sombra, fora deste computador, sem conta com folga, ou a principal já é dele", async () => {
  const { b, admin, pc, atual, doProjeto, p } = await cenario();
  const outro = await b.computador("outro");
  await conversa(b, pc, PASTA, [atual]);
  const mudar = async (campos) => {
    const r = await b.rpc(admin, "painel_unidade", { p_id: p, p_campos: campos });
    assert.equal(r.ok, true, r.erro);
  };
  assert.equal((await fora(b, pc)).length, 1);
  await mudar({ modo: "desligado" });
  assert.deepEqual(await fora(b, pc), [], "desligado");
  await mudar({ modo: "sombra" });
  assert.deepEqual(await fora(b, pc), [], "em sombra");
  await mudar({ modo: "ligado", computadores: [outro.pc] });
  assert.deepEqual(await fora(b, pc), [], "só no outro computador");
  await mudar({ computadores: null });
  assert.equal((await fora(b, pc)).length, 1);
  await b.sql("update public.uso_janelas set pct = 97 where conta_id = $1", [doProjeto[0]]);
  assert.deepEqual(await fora(b, pc), [], "menos de 5 pontos de folga na conta do projeto");
  await b.sql("update public.uso_janelas set pct = 10 where conta_id = $1", [doProjeto[0]]);
  // a conta em uso é do projeto: a conversa está na conta certa, mesmo sem trilha
  await b.sql("insert into public.conta_empresas (conta_id, empresa_id) values ($1, $2)", [atual, p]);
  assert.deepEqual(await fora(b, pc), [], "a principal já é do projeto");
});

test("o Windows fica de fora (ainda não tem lançador), e o computador removido ou sem notícia também", async () => {
  const { b, pc, atual } = await cenario();
  await conversa(b, pc, PASTA, [atual]);
  await b.sql("update public.computadores set sistema = 'windows'");
  assert.deepEqual(await fora(b, pc), []);
  await b.sql("update public.computadores set sistema = 'macos', revogado = true");
  assert.deepEqual(await fora(b, pc), []);
  await b.sql("update public.computadores set revogado = false, visto_em = now() - interval '4 minutes'");
  await vigiar(b);
  assert.equal((await avisos(b)).length, 0);
});

test("nos 30 minutos depois de mexer no projeto não avisa; depois, se seguir fora, avisa", async () => {
  const { b, admin, pc, atual, doProjeto, p } = await cenario();
  await conversa(b, pc, PASTA, [atual]);
  assert.equal((await b.rpc(admin, "painel_unidade", { p_id: p, p_campos: { contas: doProjeto } })).ok, true);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 0, "as conversas de antes da mudança ainda não reabriram");
  await passouOTempo(b);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 1);
});

test("qualquer mudança no cadastro dos projetos conta: a pasta, as contas, o subprojeto e o projeto apagado", async () => {
  const { b, admin, pc, atual, doProjeto, p } = await cenario();
  await conversa(b, pc, PASTA, [atual]);
  const ok = async (fn, args) => assert.equal((await b.rpc(admin, fn, args)).ok, true, fn);
  const mudancas = [
    ["pasta", () => ok("painel_pasta_empresa", { p_tipo: "pasta", p_padrao: "~/Code/alfa-site", p_empresa: p })],
    ["contas", () => ok("painel_conta_empresas", { p_conta: doProjeto[0], p_lista: [p] })],
    ["subprojeto", () => ok("painel_empresa", { p_id: null, p_campos: { nome: "Site", pai: p } })],
    ["apagar", async () => ok("painel_empresa_apagar", { p_id: (await b.sql("select id from public.empresas where nome = 'Site'"))[0].id })],
  ];
  for (const [nome, mudar] of mudancas) {
    await passouOTempo(b);
    await mudar();
    await vigiar(b);
    assert.equal((await avisos(b)).length, 0, nome);
  }
  await passouOTempo(b);
  await vigiar(b);
  assert.equal((await avisos(b)).length, 1);
});

test("sem alarme falso: o projeto que aceita a conta do computador quando as dele acabam abre ali pelo próprio lançador", async () => {
  const { b, pc, atual, p } = await cenario();
  await conversa(b, pc, PASTA, [atual]);
  await b.sql("update public.empresas set so_contas_dela = false where id = $1", [p]);
  assert.deepEqual(await fora(b, pc), []);
  await b.sql("update public.empresas set so_contas_dela = true where id = $1", [p]);
  assert.equal((await fora(b, pc)).length, 1);
});

test("sem alarme falso: a conversa gastou a conta quando ela era do projeto, e só depois a conta virou a do computador", async () => {
  const { b, pc, atual } = await cenario();
  await conversa(b, pc, PASTA, [atual], 5);
  await b.sql("update public.atribuicao set decidido_em = now() - interval '2 minutes'");
  assert.deepEqual(await fora(b, pc), []);
  await conversa(b, pc, PASTA, [atual], 1);
  assert.equal((await fora(b, pc)).length, 1, "respondeu depois da troca: está mesmo na conta do computador");
});

test("com contas de outro projeto paradas, o aviso de falta de conta diz essas: são as que dá para liberar", async () => {
  const { b, admin, pc, atual } = await cenario({ pctAtual: 99 });
  await projeto(b, admin, "Beta", [await b.conta(pc, "b1@exemplo.com", 5), await b.conta(pc, "b2@exemplo.com", 5)], "~/Code/beta");
  await conversa(b, pc, PASTA, [atual]);
  await b.rpc(pc, "agente_limite", { p_conta: atual, p_sessao: null });
  const [a] = await avisos(b, "sem_livre");
  assert.deepEqual(a.dados, { motivo: "sem_livre", computador: pc.pc, reservadas: 2, projetos: "Beta" });
  assert.match(a.texto, /2 contas com folga estão reservadas para projeto \(Beta\)/);
});

test("cada projeto e cada computador tem o seu aviso", async () => {
  const { b, admin, pc, atual } = await cenario();
  const outro = await b.computador("outro");
  const dele = await b.conta(outro, "dele@exemplo.com", 20);
  await b.sql(`insert into public.atribuicao (computador_id, conta_id, motivo, decidido_em)
               values ($1, $2, 'teste', now() - interval '1 hour')`, [outro.pc, dele]);
  await projeto(b, admin, "Beta", [await b.conta(pc, "beta@exemplo.com", 5)], "~/Code/beta");
  await passouOTempo(b);
  await conversa(b, pc, PASTA, [atual]);
  await conversa(b, pc, "~/Code/beta", [atual]);
  await conversa(b, outro, PASTA, [dele]);
  await vigiar(b);
  const quais = (await avisos(b)).map((a) => [a.dados.projeto, a.dados.computador === pc.pc ? "mini" : "outro"].join(" em ")).sort();
  assert.deepEqual(quais, ["Alfa em mini", "Alfa em outro", "Beta em mini"]);
});

test("as funções novas não são chamadas por fora, e a 0072 roda duas vezes sem mudar nada", async () => {
  const { b, admin, pc } = await cenario();
  for (const quem of ["anon", admin, pc]) {
    await assert.rejects(b.como(quem, "select * from public.rvz_fora_da_trilha($1)", [pc.pc]), /permission denied/);
    await assert.rejects(b.como(quem, "select public.rvz_vigiar_fora_da_trilha()"), /permission denied/);
  }
  assert.match(readFileSync(new URL("../migracoes/0072_fora_da_trilha.sql", import.meta.url), "utf8"), /^-- reaplicável: sim/m);
  await b.migrarDe("0070");
  await vigiar(b);
});
