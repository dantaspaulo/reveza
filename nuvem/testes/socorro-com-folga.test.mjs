// 0066 (0.27.0): a troca de socorro só vai para conta com 5 pontos de folga. Registro de um computador em 14/12/2026:
// com o gatilho em 99, a conta em uso em 100% foi trocada por uma em 99%, que encheu em 1 minuto, e de novo por outra
// em 99%; cada troca cortou sessões. A 3ª opção (a em uso cheia, pausada ou sem login) aceitava qualquer conta abaixo
// de 100%; agora só abaixo de 95% (a FOLGA_DO_SOCORRO do agente). A 1ª e a 2ª opções (abaixo do aviso e abaixo do
// gatilho) não mudam. Vale também na trilha de projeto e na sombra dela.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

async function cenario({ aviso = 85, troca = 90 } = {}) {
  const b = await banco();
  await b.config("auto", true);
  await b.config("modo", "limiar");
  await b.config("aviso", aviso);
  await b.config("troca", troca);
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const pc = await b.computador("mini");
  return { b, admin, pc };
}

async function usar(b, pc, conta) {
  await b.sql(`insert into public.atribuicao (computador_id, conta_id, motivo, decidido_em)
               values ($1, $2, 'teste', now() - interval '1 hour')
               on conflict (computador_id, provedor) do update set conta_id = excluded.conta_id, motivo = excluded.motivo,
                                                         decidido_em = excluded.decidido_em`, [pc.pc, conta]);
}

async function pct(b, conta, valor) {
  await b.sql("update public.uso_janelas set pct = $2, lido_em = now() where conta_id = $1 and tipo = 'five_hour'", [conta, valor]);
}

async function motivo(b, pc) {
  const [l] = await b.sql("select motivo from public.atribuicao where computador_id = $1", [pc.pc]);
  return l?.motivo ?? null;
}

const semLivre = async (b) =>
  (await b.sql("select count(*)::int n from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'sem_livre'"))[0].n;

test("cheia a 100% e as outras em 99% (gatilho 99): fica, sem troca, e avisa que não há livre", async () => {
  const { b, pc } = await cenario({ aviso: 90, troca: 99 });
  const atual = await b.conta(pc, "atual@exemplo.com", 100);
  await b.conta(pc, "b@exemplo.com", 99);
  await b.conta(pc, "c@exemplo.com", 99.5);
  await usar(b, pc, atual);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), atual, "99% não é destino para a cheia: encheria em 1 minuto");
  assert.equal(await semLivre(b), 1);
  const [t] = await b.sql("select count(*)::int n from public.eventos where tipo = 'troca'");
  assert.equal(t.n, 0);
});

test("a sessão no limite também não vai para 99%", async () => {
  const { b, pc } = await cenario({ aviso: 90, troca: 99 });
  const atual = await b.conta(pc, "atual@exemplo.com", 40);
  await b.conta(pc, "b@exemplo.com", 99);
  await b.sql(`insert into public.atribuicao (computador_id, conta_id, motivo, decidido_em) values ($1, $2, 'teste', now())`, [pc.pc, atual]);
  const r = await b.rpc(pc, "agente_limite", { p_conta: atual, p_sessao: null });
  assert.equal(r.ok, true);
  assert.equal(await b.atribuida(pc), atual);
});

test("cheia com gatilho 90: a 96% fica de fora; a 93% recebe a troca", async () => {
  const { b, pc } = await cenario({ aviso: 85, troca: 90 });
  const atual = await b.conta(pc, "atual@exemplo.com", 100);
  const outra = await b.conta(pc, "outra@exemplo.com", 96);
  await usar(b, pc, atual);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), atual, "96% tem só 4 pontos de folga");
  await pct(b, outra, 93);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), outra);
  assert.equal(await motivo(b, pc), "chegou a 100%");
});

test("cheia com uma conta abaixo do gatilho: troca como antes (1ª e 2ª opções sem a folga nova)", async () => {
  const { b, pc } = await cenario({ aviso: 90, troca: 99 });
  const atual = await b.conta(pc, "atual@exemplo.com", 100);
  const outra = await b.conta(pc, "outra@exemplo.com", 98);
  await usar(b, pc, atual);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), outra, "98% está abaixo do gatilho 99: a 2ª opção, igual a antes");
});

test("o caso de 06/11: em uso parada em 100%, as outras acima do aviso e com folga real: troca para a de mais folga", async () => {
  const { b, pc } = await cenario({ aviso: 85, troca: 90 });
  const atual = await b.conta(pc, "atual@exemplo.com", 100);
  await b.conta(pc, "b@exemplo.com", 92);
  const c = await b.conta(pc, "c@exemplo.com", 87);
  await usar(b, pc, atual);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), c);
});

test("em uso pausada: a 3ª opção pede a mesma folga (97% fica de fora; 93% recebe)", async () => {
  const { b, pc } = await cenario({ aviso: 85, troca: 90 });
  const atual = await b.conta(pc, "atual@exemplo.com", 30);
  const outra = await b.conta(pc, "outra@exemplo.com", 97);
  await usar(b, pc, atual);
  await b.sql("update public.contas set pausada = true where id = $1", [atual]);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), atual);
  await pct(b, outra, 93);
  await b.sql("select public.decidir($1)", [pc.pc]);
  assert.equal(await b.atribuida(pc), outra);
});

test("trilha de projeto: a cheia só vai para conta do projeto com 5 pontos de folga", async () => {
  const { b, admin, pc } = await cenario({ aviso: 85, troca: 90 });
  const r = await b.rpc(admin, "painel_empresa", { p_id: null, p_campos: { nome: "Alfa", separar: true } });
  assert.equal(r.ok, true);
  const x = r.id;
  const a = await b.conta(pc, "a@exemplo.com", 10);
  const a2 = await b.conta(pc, "a2@exemplo.com", 97);
  const principal = await b.conta(pc, "p@exemplo.com", 5);
  for (const c of [a, a2]) {
    assert.equal((await b.rpc(admin, "painel_conta_empresas", { p_conta: c, p_lista: [x] })).ok, true);
  }
  await usar(b, pc, principal);
  const pedir = () => b.rpc(pc, "agente_trilhas", { p_empresas: `{${x}}` });
  const trilha = async () =>
    (await b.sql("select conta_id from public.atribuicao_trilhas where computador_id = $1 and empresa_id = $2", [pc.pc, x]))[0]
      ?.conta_id ?? null;
  await pedir();
  assert.equal(await trilha(), a);
  await pct(b, a, 100);
  await pedir();
  assert.equal(await trilha(), a, "97% tem só 3 pontos de folga: a trilha fica");
  await pct(b, a2, 93);
  await pedir();
  assert.equal(await trilha(), a2);
});

test("a escolha da trilha e a da sombra usam a mesma folga da principal", async () => {
  const b = await banco();
  const [{ trilha, sombra, principal }] = await b.sql(
    `select pg_get_functiondef('public.rvz_escolher_trilha(uuid,uuid,numeric,numeric,boolean)'::regprocedure) trilha,
            pg_get_functiondef('public.rvz_escolher_sombra(uuid,uuid,numeric,numeric,boolean)'::regprocedure) sombra,
            pg_get_functiondef('public.rvz_escolher(uuid,numeric,numeric,text)'::regprocedure) principal`);
  for (const [nome, corpo] of Object.entries({ trilha, sombra, principal })) {
    assert.match(corpo, /least\(p_ate, 95\)/, `${nome}: o socorro vai até 95%`);
  }
});
