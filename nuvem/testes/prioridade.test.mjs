// 0052: prioridade por projeto (alta, normal ou baixa). Com as contas curtas, a sessão de prioridade baixa espera antes;
// a de alta nunca espera por essa regra. Aqui fica o lado da nuvem: a coluna, a chave `prioridade_gatilho`, o que o
// computador recebe (`agente_prioridades`) e a escrita do painel (`painel_prioridade`). Quem espera decide o agente.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

async function cenario({ ate = null } = {}) {
  const b = await banco({ ate });
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const leitor = { id: await b.usuario("leitura", "leitor@exemplo.com"), aal: "aal2" };
  const mini = await b.computador("mini");
  const air = await b.computador("air");
  return { b, admin, leitor, mini, air };
}

async function criar(b, admin, campos) {
  const r = await b.rpc(admin, "painel_unidade", { p_id: null, p_campos: campos });
  assert.equal(r.ok, true, r.erro);
  return r.id;
}

const pasta = (padrao, computador = null) => ({ tipo: "pasta", padrao, computador });
const secao = (padrao, computador) => ({ tipo: "secao", padrao, computador });
const prioridade = (b, quem, id, valor) => b.rpc(quem, "painel_prioridade", { p_empresa: id, p_prioridade: valor });
const lista = (b, pc) => b.rpc(pc, "agente_prioridades");
const porId = (l) => Object.fromEntries(l.projetos.map((p) => [p.id, p.prioridade]));
const contar = async (b, sql, params = []) => (await b.sql(`select count(*)::int n from ${sql}`, params))[0].n;

// ------------------------------------------------------------------------------------------- o que o computador recebe

test("nenhum projeto com prioridade diferente de normal: a lista vem vazia", async () => {
  const { b, admin, mini } = await cenario();
  assert.deepEqual(await lista(b, mini), { projetos: [], regras: [], computador_id: mini.pc });
  const x = await criar(b, admin, { nome: "Alfa", pastas: [pasta("~/Code/alfa")] });
  assert.deepEqual(await lista(b, mini), { projetos: [], regras: [], computador_id: mini.pc });
  // normal escrito também é normal
  assert.equal((await prioridade(b, admin, x, "normal")).ok, true);
  assert.deepEqual(await lista(b, mini), { projetos: [], regras: [], computador_id: mini.pc });
});

test("projeto baixa: vêm todos os projetos daqui com a prioridade e as regras de todos (a mais específica decide)", async () => {
  const { b, admin, mini } = await cenario();
  const rotinas = await criar(b, admin, { nome: "Rotinas", pastas: [pasta("~/Code")] });
  const cliente = await criar(b, admin, { nome: "Cliente", pastas: [pasta("~/Code/cliente")] });
  await prioridade(b, admin, rotinas, "baixa");
  const l = await lista(b, mini);
  assert.deepEqual(porId(l), { [rotinas]: "baixa", [cliente]: "normal" });
  assert.deepEqual(l.projetos.find((p) => p.id === rotinas).nome, "Rotinas");
  assert.deepEqual(l.regras.map((r) => [r.tipo, r.padrao, r.empresa]).sort(),
    [["pasta", "~/Code", rotinas], ["pasta", "~/Code/cliente", cliente]].sort());
});

test("projeto alta sozinho também manda a lista (a alta muda quem espera quando as críticas estão ligadas)", async () => {
  const { b, admin, mini } = await cenario();
  const x = await criar(b, admin, { nome: "Produção", pastas: [pasta("~/Code/prod")] });
  await prioridade(b, admin, x, "alta");
  assert.deepEqual(porId(await lista(b, mini)), { [x]: "alta" });
});

test("subprojeto sem prioridade segue o projeto; o que tem a própria vale a própria", async () => {
  const { b, admin, mini } = await cenario();
  const pai = await criar(b, admin, { nome: "Testes", pastas: [pasta("~/Code/testes")] });
  const segue = await criar(b, admin, { nome: "Segue", pai, pastas: [pasta("~/Code/testes/segue")] });
  const proprio = await criar(b, admin, { nome: "Próprio", pai, pastas: [pasta("~/Code/testes/proprio")] });
  await prioridade(b, admin, pai, "baixa");
  await prioridade(b, admin, proprio, "normal");
  const l = await lista(b, mini);
  assert.deepEqual(porId(l), { [pai]: "baixa", [segue]: "baixa", [proprio]: "normal" });
  assert.equal(l.projetos.find((p) => p.id === segue).nome, "Testes / Segue");
  // um subprojeto alta num projeto normal também manda a lista
  await prioridade(b, admin, pai, "normal");
  await prioridade(b, admin, proprio, "alta");
  assert.deepEqual(porId(await lista(b, mini)), { [pai]: "normal", [segue]: "normal", [proprio]: "alta" });
  // e o subprojeto que volta a seguir o projeto
  await prioridade(b, admin, proprio, null);
  assert.deepEqual(await lista(b, mini), { projetos: [], regras: [], computador_id: mini.pc });
});

test("projeto que não roda neste computador e regra presa a outro computador ficam fora", async () => {
  const { b, admin, mini, air } = await cenario();
  const so = await criar(b, admin, { nome: "Só no air", computadores: [air.pc], pastas: [pasta("~/Code/air")] });
  const todos = await criar(b, admin, { nome: "Todos", pastas: [pasta("~/Code/todos"), pasta("~/Code/so-air", air.pc),
                                                                 secao("loja", mini.pc)] });
  await prioridade(b, admin, so, "baixa");
  assert.deepEqual(await lista(b, mini), { projetos: [], regras: [], computador_id: mini.pc },
    "o único baixa não roda no mini");
  await prioridade(b, admin, todos, "baixa");
  const noMini = await lista(b, mini);
  assert.deepEqual(porId(noMini), { [todos]: "baixa" });
  assert.deepEqual(noMini.regras.map((r) => r.padrao).sort(), ["loja", "~/Code/todos"]);
  const noAir = await lista(b, air);
  assert.deepEqual(porId(noAir), { [so]: "baixa", [todos]: "baixa" });
  assert.deepEqual(noAir.regras.map((r) => r.padrao).sort(), ["~/Code/air", "~/Code/so-air", "~/Code/todos"]);
});

test("a prioridade não depende do modo do projeto (separar contas é outra escolha)", async () => {
  const { b, admin, mini } = await cenario();
  const x = await criar(b, admin, { nome: "Desligado", modo: "desligado", pastas: [pasta("~/Code/x")] });
  await prioridade(b, admin, x, "baixa");
  const l = await lista(b, mini);
  assert.deepEqual(porId(l), { [x]: "baixa" });
  assert.deepEqual(l.regras.map((r) => r.padrao), ["~/Code/x"]);
  // a lista das trilhas de hoje não muda por causa da prioridade
  const e = await b.rpc(mini, "agente_empresas");
  assert.deepEqual(e.regras, []);
});

test("só o computador lê a lista", async () => {
  const { b, admin, leitor } = await cenario();
  await assert.rejects(b.rpc(admin, "agente_prioridades"), /só computador/);
  await assert.rejects(b.rpc(leitor, "agente_prioridades"), /só computador/);
  await assert.rejects(b.como("anon", "select public.agente_prioridades()"), /permission denied/);
});

test("a função interna da prioridade herdada não é chamada de fora", async () => {
  const { b, admin, mini } = await cenario();
  const x = await criar(b, admin, { nome: "Alfa" });
  await assert.rejects(b.como(mini, "select public.rvz_prioridade_de($1)", [x]), /permission denied/);
  await assert.rejects(b.como(admin, "select public.rvz_prioridade_de($1)", [x]), /permission denied/);
  await assert.rejects(b.como("anon", "select public.rvz_prioridade_de($1)", [x]), /permission denied/);
});

// ----------------------------------------------------------------------------------------------- a escrita do painel

test("painel: o administrador muda a prioridade; a mudança fica na auditoria e no registro, uma vez", async () => {
  const { b, admin } = await cenario();
  const x = await criar(b, admin, { nome: "Alfa" });
  const antes = await contar(b, "public.eventos where tipo = 'info'");
  const r = await prioridade(b, admin, x, "baixa");
  assert.deepEqual(r, { ok: true, mudou: true });
  assert.equal((await b.sql("select prioridade from public.empresas where id = $1", [x]))[0].prioridade, "baixa");
  assert.equal(await contar(b, "public.eventos where tipo = 'info'"), antes + 1);
  const [ev] = await b.sql("select texto, dados from public.eventos where tipo = 'info' order by id desc limit 1");
  assert.match(ev.texto, /Alfa/);
  assert.deepEqual(ev.dados, { prioridade_mudou: true, empresa: x, nome: "Alfa", antes: null, depois: "baixa" });
  assert.equal(await contar(b, "public.auditoria where acao = 'prioridade' and alvo = $1", [x]), 1);
  // a mesma de novo: nada muda, nada se registra
  assert.deepEqual(await prioridade(b, admin, x, "baixa"), { ok: true, mudou: false });
  assert.equal(await contar(b, "public.eventos where tipo = 'info'"), antes + 1);
  assert.equal(await contar(b, "public.auditoria where acao = 'prioridade' and alvo = $1", [x]), 1);
});

test("painel: valor fora da lista, projeto que não existe e projeto de cima sem prioridade são recusados", async () => {
  const { b, admin } = await cenario();
  const x = await criar(b, admin, { nome: "Alfa" });
  const sub = await criar(b, admin, { nome: "Sub", pai: x });
  for (const v of ["urgente", "", "BAIXA", " baixa"]) {
    await assert.rejects(prioridade(b, admin, x, v), /alta, normal ou baixa/, JSON.stringify(v));
  }
  await assert.rejects(prioridade(b, admin, x, null), /subprojeto/);
  await assert.rejects(prioridade(b, admin, "00000000-0000-0000-0000-000000000001", "baixa"), /projeto desconhecido/);
  await assert.rejects(prioridade(b, admin, null, "baixa"), /projeto desconhecido/);
  assert.deepEqual(await prioridade(b, admin, sub, null), { ok: true, mudou: false });
  assert.equal((await b.sql("select count(*)::int n from public.empresas where prioridade is not null"))[0].n, 0);
});

test("painel: quem só lê, administrador sem as duas etapas, computador e anônimo não mudam", async () => {
  const { b, admin, leitor, mini } = await cenario();
  const x = await criar(b, admin, { nome: "Alfa" });
  await assert.rejects(prioridade(b, leitor, x, "baixa"), /só administrador/);
  // as duas etapas são opcionais até alguém exigir (0009), como no resto do cadastro
  await b.config("exigir_duas_etapas", true);
  await assert.rejects(prioridade(b, { id: admin.id, aal: "aal1" }, x, "baixa"), /duas etapas/);
  await assert.rejects(prioridade(b, mini, x, "baixa"), /só administrador/);
  await assert.rejects(b.como("anon", "select public.painel_prioridade($1, 'baixa')", [x]), /permission denied/);
  assert.equal((await b.sql("select prioridade from public.empresas where id = $1", [x]))[0].prioridade, null);
});

test("a mudança de prioridade muda a revisão do cadastro (o editor aberto no painel percebe)", async () => {
  const { b, admin } = await cenario();
  const x = await criar(b, admin, { nome: "Alfa" });
  const rev = async () => (await b.rpc(admin, "painel_cadastro_revisao")).revisao;
  const antes = await rev();
  await prioridade(b, admin, x, "alta");
  assert.notEqual(await rev(), antes);
});

test("a coluna recusa valor fora da lista também por fora das funções", async () => {
  const { b, admin } = await cenario();
  const x = await criar(b, admin, { nome: "Alfa" });
  await assert.rejects(b.sql("update public.empresas set prioridade = 'urgente' where id = $1", [x]), /check/);
});

// ---------------------------------------------------------------------------------------------------- a configuração

test("painel: o gatilho da prioridade baixa vai de 30 a 95, número inteiro, gravado já normalizado", async () => {
  const { b, admin, leitor } = await cenario();
  assert.equal((await b.rpc(admin, "painel_config", { p_chave: "prioridade_gatilho", p_valor: 75 })).ok, true);
  await b.como(admin, "select public.painel_config('prioridade_gatilho', '60.0'::jsonb)");
  const [l] = await b.sql("select valor::text as v from public.config where chave = 'prioridade_gatilho'");
  assert.equal(l.v, "60");
  for (const v of [29, 96, 70.5, "75", true, null]) {
    await assert.rejects(b.rpc(admin, "painel_config", { p_chave: "prioridade_gatilho", p_valor: v }), /30 a 95/, JSON.stringify(v));
  }
  await assert.rejects(b.rpc(leitor, "painel_config", { p_chave: "prioridade_gatilho", p_valor: 70 }));
  // as chaves de antes seguem aceitas
  assert.equal((await b.rpc(admin, "painel_config", { p_chave: "aproveitar_horas", p_valor: 72 })).ok, true);
  assert.equal((await b.rpc(admin, "painel_config", { p_chave: "criticas_gatilho", p_valor: 80 })).ok, true);
});

// ------------------------------------------------------------------------------------------- quem já usa e rodar de novo

test("nuvem em uso (até a 0051) com projetos: depois da 0052 todos são normais e a lista vem vazia", async () => {
  const { b, admin, mini } = await cenario({ ate: "0051" });
  const x = await criar(b, admin, { nome: "Alfa", pastas: [pasta("~/Code/alfa")] });
  await b.migrarDe("0052");
  assert.equal((await b.sql("select prioridade from public.empresas where id = $1", [x]))[0].prioridade, null);
  assert.deepEqual(await lista(b, mini), { projetos: [], regras: [], computador_id: mini.pc });
});

test("a 0052 rodada de novo sobre dados que já existem não muda nem apaga nada", async () => {
  const { b, admin, mini } = await cenario();
  const pai = await criar(b, admin, { nome: "Pai", pastas: [pasta("~/Code/pai")] });
  const sub = await criar(b, admin, { nome: "Sub", pai, pastas: [pasta("~/Code/pai/sub")] });
  const alta = await criar(b, admin, { nome: "Alta" });
  await prioridade(b, admin, pai, "baixa");
  await prioridade(b, admin, sub, "normal");
  await prioridade(b, admin, alta, "alta");
  await b.rpc(admin, "painel_config", { p_chave: "prioridade_gatilho", p_valor: 80 });
  const antes = await lista(b, mini);
  await b.migrarDe("0052");
  await b.migrarDe("0052");
  assert.deepEqual(await lista(b, mini), antes);
  const [c] = await b.sql("select valor::text v from public.config where chave = 'prioridade_gatilho'");
  assert.equal(c.v, "80");
});
