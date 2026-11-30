// 0053: o conselheiro de contas lê da nuvem os ciclos da semana de cada conta e as horas com falta de conta
// (`painel_conselho_contas`). A conta das semanas fica na nuvem (são dezenas de milhares de pontos), o conselho fica no
// painel. A leitura do histórico pode vir falsa: um ponto que destoa dos dois vizinhos é ruído, fica fora do pico e da
// virada, e é contado. Ver docs/ARQUITETURA.md, conselheiro de contas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

async function cenario() {
  const b = await banco();
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const leitor = { id: await b.usuario("leitura", "leitor@exemplo.com"), aal: "aal2" };
  const pc = await b.computador("mini");
  const conta = await b.conta(pc, "a@exemplo.com");
  return { b, admin, leitor, pc, conta };
}

// Série de leituras da semana (p7) de uma conta: começa `horasAtras` horas antes da hora cheia de agora, um ponto a
// cada `passo` minutos; null em p7 é uma leitura sem a semana. Devolve o horário de cada ponto.
async function serie(b, conta, p7, { horasAtras = 72, passo = 5, p5 = [] } = {}) {
  const linhas = await b.sql(
    `insert into public.uso_historico (conta_id, em, p5, p7)
     select $1, date_trunc('hour', now()) - make_interval(hours => $2) + make_interval(mins => ((u.i - 1) * $3)::int),
            case when jsonb_typeof($5::jsonb -> (u.i::int - 1)) = 'number' then ($5::jsonb ->> (u.i::int - 1))::numeric end,
            case when jsonb_typeof(u.v) = 'number' then u.v::text::numeric end
       from jsonb_array_elements($4::jsonb) with ordinality as u(v, i)
     returning em`,
    [conta, horasAtras, passo, JSON.stringify(p7), JSON.stringify(p5)],
  );
  return linhas.map((l) => new Date(l.em).toISOString());
}

const conselho = (b, quem, desde = null) => b.rpc(quem, "painel_conselho_contas", { p_desde: desde });
const iso = (t) => new Date(t).toISOString();
const daConta = (r, conta) => r.ciclos.filter((c) => c.conta_id === conta);

test("leitura falsa de 0 alternada com a verdadeira: sem virada falsa, o pico fica e o ruído é contado", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [90, 92, 94, 96, 98, 99, 99, 0, 99, 0, 99, 0, 99, 99, 99]);
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.equal(ciclos.length, 1, "os zeros falsos não abrem ciclo novo");
  assert.equal(Number(ciclos[0].pico), 99);
  assert.equal(ciclos[0].ruido, 5);
  assert.equal(ciclos[0].pontos, 10, "pontos são só os limpos");
  assert.equal(ciclos[0].aberto, true);
  assert.equal(ciclos[0].corte, "inicio");
});

test("99 velho alternado depois da virada: o ciclo velho termina na última leitura verdadeira e o novo não herda 99", async () => {
  const { b, admin, conta } = await cenario();
  const em = await serie(b, conta, [95, 97, 99, 99, 99, 99, 99, 14, 99, 15, 99, 16, 99, 17, 17, 18, 18, 19, 19, 20, 20]);
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.equal(ciclos.length, 2);
  const [velho, novo] = ciclos;
  assert.equal(Number(velho.pico), 99);
  assert.equal(iso(velho.fim), em[6], "fim na última leitura verdadeira antes da queda");
  assert.equal(velho.ruido, 6, "as alternadas entre a virada e a leitura firme contam como ruído do ciclo velho");
  assert.equal(velho.aberto, false);
  assert.equal(Number(novo.pico), 20, "o ciclo novo não herda o 99 velho");
  assert.equal(iso(novo.inicio), em[13]);
  assert.equal(novo.corte, "queda");
  assert.equal(novo.ruido, 0);
  assert.equal(novo.aberto, true);
});

test("ponto isolado lá em cima no meio do ciclo fica fora do pico", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [29, 30, 99, 31, 31]);
  const [ciclo, ...resto] = daConta(await conselho(b, admin), conta);
  assert.equal(resto.length, 0);
  assert.equal(Number(ciclo.pico), 31);
  assert.equal(ciclo.ruido, 1);
});

test("virada extra no meio da semana: cada queda abre um ciclo, com o pico de cada um", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [50, 52, 54, 56, 58, 60, 60, 2, 3, 4, 6, 10, 15, 20, 25, 30, 30, 1, 2, 3, 3, 4, 4, 5]);
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => Number(c.pico)), [60, 30, 5]);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio", "queda", "queda"]);
  assert.deepEqual(ciclos.map((c) => c.aberto), [false, false, true]);
});

test("queda de menos da metade do pico (46 para 30) não é virada", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [40, 41, 42, 43, 44, 45, 46, 30, 31, 32, 33, 34, 35, 36]);
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.equal(ciclos.length, 1);
  assert.equal(Number(ciclos[0].pico), 46);
});

test("buraco de mais de 24 h sem leitura abre ciclo novo, marcado como buraco; 23 h não", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [40, 41, 42, 43], { horasAtras: 100 });
  await serie(b, conta, [44, 45, 46, 47], { horasAtras: 70 }); // 30 h depois da última
  await serie(b, conta, [48, 49, 50], { horasAtras: 46 }); // menos de 24 h depois da última
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => Number(c.pico)), [43, 50]);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio", "buraco"]);
});

test("leitura sem a semana (p7 nulo) não conta como ponto nem quebra o ciclo", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [10, 11, null, 12, 13]);
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.equal(ciclos.length, 1);
  assert.equal(ciclos[0].pontos, 4);
  assert.equal(ciclos[0].ruido, 0);
});

test("horas no limite: a 5 pontos do teto da conta (100 sem teto); horas da janela de 5 h em 95 ou mais", async () => {
  const { b, admin, pc, conta } = await cenario();
  const outra = await b.conta(pc, "b@exemplo.com");
  await b.sql("update public.contas set teto_semana = 80 where id = $1", [conta]);
  const valores = [70, 72, 74, 75, 76, 78, 80, 80, 80, 80];
  // de 20 em 20 min a partir da hora cheia: o 75 cai aos 60 min, na 2ª hora; 75 ou mais na 2ª, 3ª e 4ª horas
  await serie(b, conta, valores, { passo: 20, p5: [10, 20, 30, 96, 97, 40, 50, 60, 70, 75] });
  await serie(b, outra, valores, { passo: 20 });
  const r = await conselho(b, admin);
  const [comTeto] = daConta(r, conta);
  const [semTeto] = daConta(r, outra);
  assert.equal(comTeto.horas_no_limite, 3, "75 ou mais com teto 80, em 3 horas distintas");
  assert.equal(semTeto.horas_no_limite, 0, "sem teto, o limite é 95");
  assert.equal(comTeto.horas_5h_no_limite, 1, "96 e 97 na mesma hora contam uma");
});

test("ponto isolado na janela de 5 h não conta hora no limite", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [10, 10, 10, 10, 10], { passo: 20, p5: [20, 21, 98, 22, 23] });
  const [ciclo] = daConta(await conselho(b, admin), conta);
  assert.equal(ciclo.horas_5h_no_limite, 0);
});

test("faltas de conta por hora: sem_livre e trilha_sem_conta, só na janela; os outros alertas ficam fora", async () => {
  const { b, admin } = await cenario();
  const alerta = (motivo, horas) => b.sql(
    `insert into public.eventos (em, tipo, texto, dados)
     values (date_trunc('hour', now()) - make_interval(hours => $2) + interval '10 minutes', 'alerta', 'x',
             jsonb_build_object('motivo', $1::text))`, [motivo, horas]);
  await alerta("sem_livre", 5);
  await alerta("sem_livre", 5);
  await alerta("trilha_sem_conta", 5);
  await alerta("trilha_sem_conta", 30);
  await alerta("precisa_login", 5);
  await alerta("sem_livre", 24 * 40); // fora dos 28 dias
  const r = await conselho(b, admin);
  assert.equal(r.faltas.length, 2);
  const [antiga, recente] = r.faltas;
  assert.deepEqual([antiga.sem_livre, antiga.trilha_sem_conta], [0, 1]);
  assert.deepEqual([recente.sem_livre, recente.trilha_sem_conta], [2, 1]);
  assert.ok(new Date(antiga.hora) < new Date(recente.hora));
  assert.equal(new Date(recente.hora).getUTCMinutes(), 0, "agrupado pela hora cheia");
});

test("janela: nulo vale 28 dias, mais velho que 42 dias é cortado, futuro devolve vazio", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [10, 11, 12], { horasAtras: 24 * 100 });
  await serie(b, conta, [50, 51, 52], { horasAtras: 24 * 40 });
  await serie(b, conta, [80, 81, 82], { horasAtras: 24 * 5 });
  const agora = Date.now();
  const dia = 86400e3;

  const padrao = await conselho(b, admin);
  assert.deepEqual(daConta(padrao, conta).map((c) => Number(c.pico)), [82]);
  assert.ok(Math.abs(new Date(padrao.desde) - (agora - 28 * dia)) < 60e3, "desde nulo vale 28 dias");
  assert.ok(Math.abs(new Date(padrao.agora) - agora) < 60e3);

  const longe = await conselho(b, admin, new Date(agora - 200 * dia).toISOString());
  assert.ok(Math.abs(new Date(longe.desde) - (agora - 42 * dia)) < 60e3, "corta em 42 dias");
  const picos = daConta(longe, conta).map((c) => Number(c.pico));
  assert.ok(!picos.includes(12), "a leitura de 100 dias atrás fica fora");
  assert.equal(Math.max(...picos), 82);
  assert.ok(picos.includes(52), "a de 40 dias atrás entra");

  const futuro = await conselho(b, admin, new Date(agora + dia).toISOString());
  assert.deepEqual(futuro.ciclos, []);
  assert.deepEqual(futuro.faltas, []);
});

test("várias contas: ciclos separados por conta, nunca misturados", async () => {
  const { b, admin, pc, conta } = await cenario();
  const outra = await b.conta(pc, "b@exemplo.com");
  await serie(b, conta, [10, 12, 14]);
  await serie(b, outra, [70, 69, 68]);
  const r = await conselho(b, admin);
  assert.equal(Number(daConta(r, conta)[0].pico), 14);
  assert.equal(Number(daConta(r, outra)[0].pico), 70);
  assert.equal(r.ciclos.length, 2);
});

test("membro de leitura lê; computador e quem não é membro não leem nada", async () => {
  const { b, leitor, pc, conta } = await cenario();
  await serie(b, conta, [10, 11, 12]);
  await b.sql(`insert into public.eventos (tipo, texto, dados) values ('alerta', 'x', '{"motivo": "sem_livre"}')`);
  const lido = await conselho(b, leitor);
  assert.equal(lido.ciclos.length, 1);
  assert.equal(lido.faltas.length, 1);

  const estranho = { id: await b.usuario(null, "fora@exemplo.com"), aal: "aal2" };
  for (const quem of [pc, estranho]) {
    const r = await conselho(b, quem);
    assert.deepEqual(r.ciclos, [], "as regras de leitura valem dentro da função");
    assert.deepEqual(r.faltas, []);
  }
});

test("anon não chama o conselheiro", async () => {
  const { b } = await cenario();
  await assert.rejects(b.como("anon", "select public.painel_conselho_contas(null)"), /permission denied/);
});

test("a função só lê (stable) e roda com o caminho de busca fixo", async () => {
  const { b } = await cenario();
  const [f] = await b.sql(`select provolatile, proconfig from pg_proc where proname = 'painel_conselho_contas'`);
  assert.equal(f.provolatile, "s");
  assert.ok((f.proconfig ?? []).some((c) => c.startsWith("search_path=public")), "search_path fixo");
});

test("a leitura de 41 dias atrás entra; a de 43, não", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [30, 31, 32], { horasAtras: 24 * 43 });
  await serie(b, conta, [60, 61, 62], { horasAtras: 24 * 41 });
  const r = await conselho(b, admin, new Date(Date.now() - 60 * 86400e3).toISOString());
  assert.deepEqual(daConta(r, conta).map((c) => Number(c.pico)), [62]);
});

// 0.23.1, versão 2 do desenho (revisão 1, achados 1, 5 e 6): a virada também pela hora conhecida da semana
// (`uso_janelas.reset_em` da `seven_day`, que se repete de 7 em 7 dias), a queda relativa ao pico (a conta leve também
// vira a semana) e as datas das contas removidas na janela.

// Uso subindo de 0 até `pico` em `n` leituras (uma semana de uma conta).
const subida = (n, pico) => Array.from({ length: n }, (_, i) => Math.round((pico * i) / (n - 1)));

// A virada da semana da conta, `horas` depois da hora cheia de agora (pode ser negativo ou fracionado).
const virada = (b, conta, horas) => b.sql(
  `insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
   values ($1, 'seven_day', 10, date_trunc('hour', now()) + make_interval(mins => $2::int), now(), 'api')
   on conflict (conta_id, tipo) do update set reset_em = excluded.reset_em`,
  [conta, Math.round(horas * 60)],
);

test("conta leve (pico 15): a queda relativa vira a semana, sem precisar da hora da virada", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [...subida(40, 15), ...subida(30, 6)], { horasAtras: 70, passo: 60 });
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => Number(c.pico)), [15, 6]);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio", "queda"]);
});

test("semanas alternando 15 e 40: cada virada corta, também a da semana leve", async () => {
  const { b, admin, conta } = await cenario();
  const p7 = [...subida(60, 15), ...subida(60, 40), ...subida(60, 15), ...subida(60, 5)];
  await serie(b, conta, p7, { horasAtras: 240, passo: 60 });
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => Number(c.pico)), [15, 40, 15, 5]);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio", "queda", "queda", "queda"]);
});

test("conta quase parada (pico 2): a hora da virada corta a semana onde a queda não aparece", async () => {
  const { b, admin, conta } = await cenario();
  const em = await serie(b, conta, [...subida(168, 2), ...subida(168, 1), ...subida(168, 1)], { horasAtras: 504, passo: 60 });
  await virada(b, conta, -0.5); // 7 e 14 dias antes: entre a 168ª e a 169ª leitura e entre a 336ª e a 337ª
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio", "ancora", "ancora"]);
  assert.deepEqual(ciclos.map((c) => Number(c.pico)), [2, 1, 1]);
  assert.deepEqual(ciclos.map((c) => c.pontos), [168, 168, 168]);
  assert.equal(iso(ciclos[1].inicio), em[168], "o ciclo começa na primeira leitura depois da hora da virada");
});

test("sem a hora da virada guardada, só a queda relativa: a conta quase parada fica num ciclo só", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [...subida(168, 2), ...subida(168, 1)], { horasAtras: 336, passo: 60 });
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio"]);
});

test("queda perto da hora da virada (até 12 h, antes ou depois) é a mesma virada: um corte só", async () => {
  const { b, admin, pc, conta } = await cenario();
  // queda 1 h e meia ANTES da hora da virada (a hora guardada atrasada)
  await serie(b, conta, [...subida(50, 30), ...subida(50, 20)], { horasAtras: 100, passo: 60 });
  await virada(b, conta, -48.5 + 168);
  // leitura velha por 2 h DEPOIS da hora da virada, e só então a queda
  const outra = await b.conta(pc, "b@exemplo.com");
  const em = await serie(b, outra, [...subida(50, 30), 30, 30, ...subida(50, 20)], { horasAtras: 102, passo: 60 });
  await virada(b, outra, -52.5 + 168);
  const r = await conselho(b, admin);
  for (const c of [conta, outra]) {
    const ciclos = daConta(r, c);
    assert.deepEqual(ciclos.map((x) => x.corte), ["inicio", "queda"], `uma virada só (${c === conta ? "antes" : "depois"})`);
    assert.deepEqual(ciclos.map((x) => Number(x.pico)), [30, 20]);
  }
  const [velho, novo] = daConta(r, outra);
  assert.equal(iso(velho.fim), em[51], "as leituras velhas depois da hora da virada ficam no ciclo velho");
  assert.equal(iso(novo.inicio), em[52]);
});

test("hora da virada desmentida pelo dado (o uso segue subindo): não corta", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, subida(100, 40), { horasAtras: 100, passo: 60 });
  await virada(b, conta, -50.5 + 168); // no meio da subida: a hora guardada não é desta conta nesta semana
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio"]);
  assert.equal(Number(ciclos[0].pico), 40);
});

test("virada extra no meio da semana e a virada normal na hora guardada: dois cortes, nunca três", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [...subida(84, 30), ...subida(84, 25), ...subida(40, 10)], { horasAtras: 208, passo: 60 });
  await virada(b, conta, -40.5 + 168);
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => Number(c.pico)), [30, 25, 10]);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio", "queda", "queda"]);
});

test("buraco de mais de uma semana com duas horas de virada dentro: um corte só, sem leitura contada em dobro", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, Array(20).fill(0), { horasAtras: 400, passo: 60 });
  await serie(b, conta, Array(20).fill(0), { horasAtras: 40, passo: 60 });
  await virada(b, conta, -132.5 + 168); // viradas 132 h e meia e 300 h e meia atrás, as duas no buraco
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.deepEqual(ciclos.map((c) => c.corte), ["inicio", "ancora"]);
  assert.deepEqual(ciclos.map((c) => c.pontos), [20, 20]);
});

test("zeros falsos por 15 min numa conta leve não viram a semana", async () => {
  const { b, admin, conta } = await cenario();
  await serie(b, conta, [8, 9, 10, 11, 12, 0, 0, 0, 12, 13, 14, 15, 15, 15]);
  const ciclos = daConta(await conselho(b, admin), conta);
  assert.equal(ciclos.length, 1);
  assert.equal(Number(ciclos[0].pico), 15);
});

test("remoções: só as datas das contas removidas na janela, sem conta nem e-mail; quem não é membro não vê", async () => {
  const { b, admin, pc } = await cenario();
  await b.sql(
    `insert into public.contas_removidas (conta_id, email, removida_em, removida_por)
     values (gen_random_uuid(), 'saiu@exemplo.com', now() - interval '3 days', $1),
            (gen_random_uuid(), 'antiga@exemplo.com', now() - interval '50 days', $1)`,
    [admin.id],
  );
  const r = await conselho(b, admin);
  assert.equal(r.remocoes.length, 1, "só a de dentro da janela");
  assert.ok(Math.abs(new Date(r.remocoes[0]) - (Date.now() - 3 * 86400e3)) < 60e3);
  assert.ok(!JSON.stringify(r).includes("@exemplo.com"), "nenhum e-mail sai");
  assert.ok(!JSON.stringify(r).includes(admin.id), "nem quem removeu");
  const estranho = { id: await b.usuario(null, "fora@exemplo.com"), aal: "aal2" };
  for (const quem of [pc, estranho]) assert.deepEqual((await conselho(b, quem)).remocoes, []);
});
