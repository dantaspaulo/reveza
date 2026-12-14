// 0062 (0.26.0): a regra da própria conta vale também para a conta em uso. Antes, o limite da semana (`teto_semana`) e a
// agenda só filtravam a ESCOLHA: a conta que passava do limite já em uso seguia nela até o gatilho de troca (uma conta
// com limite de 50% chegou a 94%). Com a troca automática ligada, a conta em uso fora da regra dela sai, depois da
// espera entre trocas, para a melhor livre abaixo do gatilho; sem outra, fica e avisa (só no painel). A troca à mão
// (painel e API) recusa a conta fora da regra, senão a decisão a desfaria na volta seguinte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

const TETO = "a conta em uso passou do limite da semana dela";
const AGENDA = "a conta em uso está fora da agenda dela";
// faixa que nunca vale: de 00:00 até 00:00, todos os dias
const NUNCA = [{ dias: [1, 2, 3, 4, 5, 6, 7], de: "00:00", ate: "00:00" }];

async function cenario({ auto = true } = {}) {
  const b = await banco();
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador("mini");
  await b.config("auto", auto);
  await b.config("modo", "limiar");
  await b.config("aviso", 90);
  await b.config("troca", 95);
  return { b, admin, pc };
}

// A semana da conta: uso e em quantas horas renova (negativo: já renovou, com a leitura de antes do reset).
async function semana(b, conta, pct, horas = 48) {
  await b.sql(`insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
               values ($1, 'seven_day', $2, now() + make_interval(secs => ($3::numeric * 3600)::int),
                       case when $3::numeric < 0 then now() + make_interval(secs => ($3::numeric * 3600)::int) - interval '1 hour' else now() end, 'api')
               on conflict (conta_id, tipo) do update set pct = excluded.pct, reset_em = excluded.reset_em, lido_em = excluded.lido_em`,
  [conta, pct, horas]);
}

const teto = (b, conta, valor) => b.sql("update public.contas set teto_semana = $2 where id = $1", [conta, valor]);
const agenda = (b, conta, faixas) => b.sql("update public.contas set agenda = $2::jsonb where id = $1", [conta, JSON.stringify(faixas)]);

async function usar(b, pc, conta, { provedor = "claude", ha = "1 hour" } = {}) {
  await b.sql(
    `insert into public.atribuicao (computador_id, provedor, conta_id, motivo, decidido_em)
     values ($1, $2, $3, 'teste', now() - $4::interval)`,
    [pc.pc, provedor, conta, ha],
  );
}

async function atribuida(b, pc, provedor = "claude") {
  const [l] = await b.sql("select conta_id from public.atribuicao where computador_id = $1 and provedor = $2", [pc.pc, provedor]);
  return l?.conta_id ?? null;
}

async function ultimaTroca(b) {
  const [l] = await b.sql("select dados from public.eventos where tipo = 'troca' order by id desc limit 1");
  return l?.dados ?? null;
}

const avisos = (b) => b.sql("select texto, dados from public.eventos where tipo = 'aviso' and dados ? 'regra' order by id");
const decidir = (b) => b.sql("select public.decidir()");

// A em uso com limite de 50% e a semana em 60%; outra livre, quase sem uso.
async function duas(b, pc, { ha = "1 hour" } = {}) {
  const a = await b.conta(pc, "a@exemplo.com", 10);
  const livre = await b.conta(pc, "b@exemplo.com", 5);
  await semana(b, a, 60);
  await semana(b, livre, 10);
  await teto(b, a, 50);
  await usar(b, pc, a, { ha });
  return { a, livre };
}

test("passou do limite da semana em uso: sai para a livre, com o motivo do limite", async () => {
  const { b, pc } = await cenario();
  const { livre } = await duas(b, pc);
  await decidir(b);
  assert.equal(await atribuida(b, pc), livre);
  assert.equal((await ultimaTroca(b)).motivo, TETO);
});

test("dentro da espera entre trocas fica; passada a espera, sai", async () => {
  const { b, pc } = await cenario();
  const { a, livre } = await duas(b, pc, { ha: "10 seconds" });
  await decidir(b);
  assert.equal(await atribuida(b, pc), a, "a espera entre trocas vale");
  await b.sql("update public.atribuicao set decidido_em = now() - interval '1 hour'");
  await decidir(b);
  assert.equal(await atribuida(b, pc), livre);
});

test("sem outra livre: fica e avisa uma vez em 5 horas, sem porcentagem", async () => {
  const { b, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 10);
  await b.conta(pc, "p@exemplo.com", 5, { pausada: true });
  await semana(b, a, 60);
  await teto(b, a, 50);
  await usar(b, pc, a);
  await decidir(b);
  assert.equal(await atribuida(b, pc), a);
  await decidir(b);
  const l = await avisos(b);
  assert.equal(l.length, 1, "um aviso só");
  assert.equal(l[0].dados.regra, "teto");
  assert.equal(l[0].dados.conta, a);
  assert.equal(l[0].dados.computador, pc.pc);
  assert.equal(l[0].dados.pct, undefined, "sem pct: o painel não pode mostrar 'chegou a 0%'");
});

test("troca automática desligada: fica, sem aviso", async () => {
  const { b, pc } = await cenario({ auto: false });
  const { a } = await duas(b, pc);
  await decidir(b);
  assert.equal(await atribuida(b, pc), a);
  assert.equal((await avisos(b)).length, 0);
});

test("semana já renovada, com a leitura de antes acima do limite: fica (a semana renovada conta zero)", async () => {
  const { b, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 10);
  await b.conta(pc, "b@exemplo.com", 5);
  await semana(b, a, 60, -1);
  await teto(b, a, 50);
  await usar(b, pc, a);
  await decidir(b);
  assert.equal(await atribuida(b, pc), a);
});

test("sem livre abaixo do gatilho: fica (nunca troca para uma acima do gatilho); a reserva serve", async () => {
  const { b, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 10);
  await b.conta(pc, "q@exemplo.com", 97);
  await semana(b, a, 60);
  await teto(b, a, 50);
  await usar(b, pc, a);
  await decidir(b);
  assert.equal(await atribuida(b, pc), a);
  const r = await b.conta(pc, "r@exemplo.com", 5, { reserva: true });
  await decidir(b);
  assert.equal(await atribuida(b, pc), r);
  assert.equal((await ultimaTroca(b)).motivo, TETO);
});

test("acima do gatilho e do limite: o ramo do gatilho decide, como antes", async () => {
  const { b, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 96);
  const livre = await b.conta(pc, "b@exemplo.com", 5);
  await semana(b, a, 60);
  await teto(b, a, 50);
  await usar(b, pc, a);
  await decidir(b);
  assert.equal(await atribuida(b, pc), livre);
  assert.equal((await ultimaTroca(b)).motivo, "chegou a 95%");
});

test("nunca vai para outra conta também acima do limite dela", async () => {
  const { b, pc } = await cenario();
  const { a } = await duas(b, pc);
  const outra = await b.conta(pc, "c@exemplo.com", 1);
  await semana(b, outra, 80);
  await teto(b, outra, 70);
  await b.sql("update public.contas set pausada = true where email = 'b@exemplo.com'");
  await decidir(b);
  assert.equal(await atribuida(b, pc), a, "a única livre também passou do limite dela");
});

test("fora da agenda em uso: sai para a livre, com o motivo da agenda", async () => {
  const { b, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 10);
  const livre = await b.conta(pc, "b@exemplo.com", 5);
  await agenda(b, a, NUNCA);
  await usar(b, pc, a);
  await decidir(b);
  assert.equal(await atribuida(b, pc), livre);
  assert.equal((await ultimaTroca(b)).motivo, AGENDA);
});

test("fora da agenda sem outra livre: fica e avisa com a regra da agenda", async () => {
  const { b, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 10);
  await b.conta(pc, "p@exemplo.com", 5, { pausada: true });
  await agenda(b, a, NUNCA);
  await usar(b, pc, a);
  await decidir(b);
  assert.equal(await atribuida(b, pc), a);
  const l = await avisos(b);
  assert.equal(l.length, 1);
  assert.equal(l[0].dados.regra, "agenda");
});

test("revisão: o aviso da regra não cala o aviso de uso alto da mesma conta", async () => {
  const { b, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 10);
  await b.conta(pc, "p@exemplo.com", 5, { pausada: true });
  await semana(b, a, 60);
  await teto(b, a, 50);
  await usar(b, pc, a);
  await decidir(b);
  assert.equal((await avisos(b)).length, 1, "o aviso da regra saiu");
  // a pessoa sobe o limite; a conta segue e chega a 92% nas 5 horas
  await teto(b, a, 95);
  await b.sql("update public.uso_janelas set pct = 92, lido_em = now() where conta_id = $1 and tipo = 'five_hour'", [a]);
  await decidir(b);
  const altos = await b.sql("select dados from public.eventos where tipo = 'aviso' and dados ? 'pct' and dados ->> 'conta' = $1", [a]);
  assert.equal(altos.length, 1, "o aviso de uso alto sai mesmo com o da regra nas últimas 5 horas");
});

test("revisão: a conta sem reserva entre o aviso e o gatilho vem antes da reserva", async () => {
  const { b, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 10);
  const q = await b.conta(pc, "q@exemplo.com", 92);
  await b.conta(pc, "r@exemplo.com", 5, { reserva: true });
  await semana(b, a, 60);
  await teto(b, a, 50);
  await usar(b, pc, a);
  await decidir(b);
  assert.equal(await atribuida(b, pc), q);
});

test("passe do agy: a conta do agy no limite sai para outra do agy; a do Claude fica", async () => {
  const { b, pc } = await cenario();
  await b.rpc(pc, "agente_ola", { p_versao: "9.9.9", p_provedores: "{claude,agy}" });
  const c = await b.conta(pc, "a@exemplo.com", 10);
  const g1 = await b.conta(pc, "g1@exemplo.com", 10, { provedor: "agy" });
  const g2 = await b.conta(pc, "g2@exemplo.com", 5, { provedor: "agy" });
  await semana(b, g1, 60);
  await teto(b, g1, 50);
  await usar(b, pc, c);
  await usar(b, pc, g1, { provedor: "agy" });
  await decidir(b);
  assert.equal(await atribuida(b, pc, "agy"), g2);
  assert.equal(await atribuida(b, pc, "claude"), c);
});

test("trilha: a conta da trilha que passa do limite da semana troca dentro da trilha", async () => {
  const { b, admin, pc } = await cenario();
  const r = await b.rpc(admin, "painel_empresa", { p_id: null, p_campos: { nome: "Alfa", separar: true } });
  const x = r.id;
  const a = await b.conta(pc, "a@exemplo.com", 10);
  const a2 = await b.conta(pc, "a2@exemplo.com", 20);
  const c = await b.conta(pc, "c@exemplo.com", 5);
  await b.rpc(admin, "painel_conta_empresas", { p_conta: a, p_lista: [x] });
  await b.rpc(admin, "painel_conta_empresas", { p_conta: a2, p_lista: [x] });
  await usar(b, pc, c);
  const pedir = () => b.rpc(pc, "agente_trilhas", { p_empresas: `{${x}}` });
  const trilha = async () =>
    (await b.sql("select conta_id from public.atribuicao_trilhas where computador_id = $1 and empresa_id = $2", [pc.pc, x]))[0]?.conta_id;
  await pedir();
  assert.equal(await trilha(), a);
  await semana(b, a, 60);
  await teto(b, a, 50);
  await pedir();
  assert.equal(await trilha(), a, "dentro da espera entre trocas fica");
  await b.sql("update public.atribuicao_trilhas set decidido_em = now() - interval '1 hour'");
  await pedir();
  assert.equal(await trilha(), a2);
  assert.equal((await ultimaTroca(b)).motivo, TETO);
  assert.equal(await atribuida(b, pc), c, "a principal não muda");
});

test("sombra: mostra a troca pelo limite da semana, sem trocar nada", async () => {
  const { b, admin, pc } = await cenario();
  const x = (await b.rpc(admin, "painel_empresa", { p_id: null, p_campos: { nome: "Alfa", modo: "sombra" } })).id;
  const a = await b.conta(pc, "a@exemplo.com", 5);
  const d = await b.conta(pc, "d@exemplo.com", 20);
  await b.rpc(admin, "painel_conta_empresas", { p_conta: a, p_lista: [x] });
  await b.rpc(admin, "painel_conta_empresas", { p_conta: d, p_lista: [x] });
  await b.rpc(admin, "painel_pasta_empresa", { p_tipo: "pasta", p_padrao: "~/Code/alfa", p_empresa: x });
  const agora = new Date().toISOString();
  await b.rpc(pc, "agente_relatar_tokens", {
    p_linhas: [],
    p_sessoes: [{ id: "s1", projeto: "p", inicio: agora, fim: agora, respostas: 1, tokens: 1, usd: 0, agentes: 0, contas: [], modelos: [], pasta: "~/Code/alfa/web" }],
  });
  const sombra = async () =>
    (await b.sql("select conta_id, motivo from public.trilhas_sombra where computador_id = $1 and empresa_id = $2", [pc.pc, x]))[0];
  await b.sql("select public.rvz_rodar_sombra()");
  assert.equal((await sombra()).conta_id, a);
  await semana(b, a, 60);
  await teto(b, a, 50);
  await b.sql("update public.trilhas_sombra set decidido_em = now() - interval '1 hour'");
  await b.sql("select public.rvz_rodar_sombra()");
  const l = await sombra();
  assert.equal(l.conta_id, d);
  assert.equal(l.motivo, "a conta passou do limite da semana dela");
  assert.equal((await b.sql("select count(*)::int n from public.atribuicao_trilhas"))[0].n, 0, "nenhuma trilha de verdade");
});

test("troca à mão: painel ignora o teto, API respeita e ambos recusam fora da agenda", async () => {
  const { b, admin, pc } = await cenario();
  const a = await b.conta(pc, "a@exemplo.com", 10);
  const g = await b.conta(pc, "g@exemplo.com", 10);
  const boa = await b.conta(pc, "b@exemplo.com", 5);
  await semana(b, a, 60);
  await teto(b, a, 50);
  await agenda(b, g, NUNCA);
  const painel = (conta) => b.rpc(admin, "painel_trocar_agora", { p_computador: pc.pc, p_conta: conta });
  const api = (conta) => b.rpc("servico", "api_trocar", { p_user: admin.id, p_computador: pc.pc, p_conta: conta });
  // A 0064 permite ultrapassar o teto só pela escolha explícita no painel; a API ainda respeita o teto.
  assert.equal((await painel(a)).ok, true);
  assert.deepEqual(await api(a), { ok: false, erro: "a conta passou do limite da semana dela: suba o limite para usar" });
  for (const trocar of [painel, api]) {
    assert.deepEqual(await trocar(g), { ok: false, erro: "a conta está fora da agenda dela agora" });
  }
  assert.equal((await painel(boa)).ok, true);
  assert.equal(await atribuida(b, pc), boa);
});

test("API alinhada ao painel: recusa a conta esgotada e a do agy num computador sem o agy", async () => {
  const { b, admin, pc } = await cenario();
  const cheia = await b.conta(pc, "a@exemplo.com", 100);
  const g = await b.conta(pc, "g@exemplo.com", 10, { provedor: "agy" });
  const api = (conta) => b.rpc("servico", "api_trocar", { p_user: admin.id, p_computador: pc.pc, p_conta: conta });
  assert.deepEqual(await api(cheia), { ok: false, erro: "conta esgotada: espere a janela renovar" });
  assert.deepEqual(await api(g), { ok: false, erro: "este computador não tem o AGY" });
});

test("segurança: a função da regra não abre para quem chama de fora (anon, membro, administrador)", async () => {
  const b = await banco();
  const admin = { id: await b.usuario("admin"), aal: "aal2" };
  const leitura = { id: await b.usuario("leitura") };
  for (const quem of ["anon", leitura, admin]) {
    await assert.rejects(b.como(quem, "select public.rvz_fora_da_regra(null)"), /permission denied/);
  }
});
