// O segundo provedor (0056/0057): a mesma pessoa tem conta do Claude e do agy com o mesmo e-mail, e o mesmo
// computador roda os dois ao mesmo tempo. A nuvem decide um passe por provedor: a atribuição, a troca e o
// limite de um nunca tocam o outro.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

const B64 = (n, v) => Buffer.alloc(n, v).toString("base64");

// O computador diz à nuvem o que roda (agente_ola, p_provedores; 0.25.0). Sem dizer (agente antigo): só o Claude.
async function declarar(b, pc, provedores) {
  return b.rpc(pc, "agente_ola", { p_versao: "9.9.9", p_provedores: provedores });
}

// Os casos abaixo são de um computador que roda os dois (o agy instalado e declarado).
async function cenario() {
  const b = await banco();
  const pc = await b.computador();
  await declarar(b, pc, "{claude,agy}");
  await b.config("auto", true);
  await b.config("modo", "limiar");
  await b.config("aviso", 90);
  await b.config("troca", 95);
  return { b, pc };
}

/** Conta do agy: registro sem organização, plano nem nível (o e-mail vem do token dele). */
async function contaAgy(b, pc, email, pct5 = 10, bytes = 3) {
  const r = await b.rpc(pc, "agente_registrar_conta", {
    p_email: email, p_organizacao: null, p_plano: null, p_nivel: null,
    p_cifrado: B64(40, bytes), p_nonce: B64(12, bytes + 1), p_provedor: "agy",
  });
  assert.equal(r.ok, true, `registrar a conta do agy ${email}: ${r.erro ?? ""}`);
  await b.sql(
    `insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
     values ($1, 'five_hour', $2, now() + interval '3 hours', now(), 'api')
     on conflict (conta_id, tipo) do update set pct = excluded.pct, lido_em = now()`,
    [r.conta_id, pct5],
  );
  return r.conta_id;
}

async function usar(b, pc, conta, provedor) {
  await b.sql(
    "insert into public.atribuicao (computador_id, provedor, conta_id, motivo, decidido_em) values ($1, $2, $3, 'teste', now() - interval '1 hour')",
    [pc.pc, provedor, conta],
  );
}

async function atribuida(b, pc, provedor) {
  const [l] = await b.sql("select conta_id from public.atribuicao where computador_id = $1 and provedor = $2", [pc.pc, provedor]);
  return l?.conta_id ?? null;
}

async function pct(b, conta, valor) {
  await b.sql(
    `insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
     values ($1, 'five_hour', $2, now() + interval '2 hours', now(), 'api')
     on conflict (conta_id, tipo) do update set pct = excluded.pct, reset_em = excluded.reset_em, lido_em = now()`,
    [conta, valor],
  );
}

test("mesmo e-mail nos dois provedores: duas contas, dois cofres, nenhuma sobrescreve a outra", async () => {
  const b = await banco();
  const pc = await b.computador();
  const email = "pessoa@exemplo.com";

  const claude = await b.conta(pc, email, 10);
  const agy = await contaAgy(b, pc, email, 20, 7);
  assert.notEqual(agy, claude, "a conta do agy é outra linha, com o mesmo e-mail");

  const linhas = await b.sql("select id, provedor from public.contas where email = $1 order by provedor", [email]);
  assert.deepEqual(linhas.map((l) => l.provedor), ["agy", "claude"]);

  // registrar o agy de novo atualiza a conta do agy; o cofre do Claude fica intacto
  const deNovo = await contaAgy(b, pc, email, 25, 8);
  assert.equal(deNovo, agy);
  const [{ n }] = await b.sql("select count(*)::int as n from public.contas where email = $1", [email]);
  assert.equal(n, 2);
  const [cofreClaude] = await b.sql("select encode(cifrado, 'base64') as cifrado from public.cofre where conta_id = $1", [claude]);
  assert.equal(cofreClaude.cifrado, B64(40, 1), "o login do Claude não foi tocado pelo registro do agy");
  const [cofreAgy] = await b.sql("select encode(cifrado, 'base64') as cifrado from public.cofre where conta_id = $1", [agy]);
  assert.equal(cofreAgy.cifrado, B64(40, 8));
});

test("registro sem provedor segue sendo do Claude, mesmo com a conta do agy do mesmo e-mail no caminho", async () => {
  const b = await banco();
  const pc = await b.computador();
  const email = "pessoa@exemplo.com";
  const agy = await contaAgy(b, pc, email, 20, 7);
  const claude = await b.conta(pc, email, 10);
  assert.notEqual(claude, agy);
  const [l] = await b.sql("select provedor from public.contas where id = $1", [claude]);
  assert.equal(l.provedor, "claude");
});

test("decidir: o computador sem conta ganha uma de cada provedor", async () => {
  const { b, pc } = await cenario();
  const claude = await b.conta(pc, "a@exemplo.com", 30);
  const agy1 = await contaAgy(b, pc, "g1@exemplo.com", 40);
  const agy2 = await contaAgy(b, pc, "g2@exemplo.com", 20);
  await b.sql("select public.decidir()");
  assert.equal(await atribuida(b, pc, "claude"), claude);
  assert.equal(await atribuida(b, pc, "agy"), agy2, "a do agy é a melhor livre do agy");
  void agy1;
});

test("decidir: a conta do agy cheia troca só no agy; a do Claude fica", async () => {
  const { b, pc } = await cenario();
  const claude = await b.conta(pc, "a@exemplo.com", 10);
  const agy1 = await contaAgy(b, pc, "g1@exemplo.com", 97);
  const agy2 = await contaAgy(b, pc, "g2@exemplo.com", 5);
  await usar(b, pc, claude, "claude");
  await usar(b, pc, agy1, "agy");
  await b.sql("select public.decidir()");
  assert.equal(await atribuida(b, pc, "agy"), agy2);
  assert.equal(await atribuida(b, pc, "claude"), claude, "a atribuição do Claude não se mexeu");
});

test("decidir: a conta do Claude cheia troca só no Claude; a do agy fica", async () => {
  const { b, pc } = await cenario();
  const claude1 = await b.conta(pc, "a@exemplo.com", 97);
  const claude2 = await b.conta(pc, "c@exemplo.com", 5);
  const agy = await contaAgy(b, pc, "g1@exemplo.com", 10);
  await usar(b, pc, claude1, "claude");
  await usar(b, pc, agy, "agy");
  await b.sql("select public.decidir()");
  assert.equal(await atribuida(b, pc, "claude"), claude2);
  assert.equal(await atribuida(b, pc, "agy"), agy, "a atribuição do agy não se mexeu");
});

test("decidir: pausar a conta do agy em uso tira só ela de uso", async () => {
  const { b, pc } = await cenario();
  const claude = await b.conta(pc, "a@exemplo.com", 10);
  const agy1 = await contaAgy(b, pc, "g1@exemplo.com", 10);
  const agy2 = await contaAgy(b, pc, "g2@exemplo.com", 30);
  await usar(b, pc, claude, "claude");
  await usar(b, pc, agy1, "agy");
  await b.sql("update public.contas set pausada = true where id = $1", [agy1]);
  await b.sql("select public.decidir()");
  assert.equal(await atribuida(b, pc, "agy"), agy2);
  assert.equal(await atribuida(b, pc, "claude"), claude);
});

test("agente_limite do agy troca só o agy; o do Claude troca só o Claude", async () => {
  const { b, pc } = await cenario();
  const claude1 = await b.conta(pc, "a@exemplo.com", 10);
  const claude2 = await b.conta(pc, "c@exemplo.com", 5);
  const agy1 = await contaAgy(b, pc, "g1@exemplo.com", 10);
  const agy2 = await contaAgy(b, pc, "g2@exemplo.com", 5);
  await usar(b, pc, claude1, "claude");
  await usar(b, pc, agy1, "agy");

  await b.rpc(pc, "agente_limite", { p_conta: agy1 });
  assert.equal(await atribuida(b, pc, "agy"), agy2, "o limite do agy trocou a conta do agy");
  assert.equal(await atribuida(b, pc, "claude"), claude1, "e a do Claude ficou");

  await b.rpc(pc, "agente_limite", { p_conta: claude1 });
  assert.equal(await atribuida(b, pc, "claude"), claude2, "o limite do Claude trocou a conta do Claude");
  assert.equal(await atribuida(b, pc, "agy"), agy2, "e a do agy ficou");
});

test("painel_trocar_agora do agy não expulsa o Claude do mesmo computador, nem o contrário", async () => {
  const { b, pc } = await cenario();
  const admin = { id: await b.usuario("admin"), aal: "aal2" };
  const claude1 = await b.conta(pc, "a@exemplo.com", 10);
  const claude2 = await b.conta(pc, "c@exemplo.com", 20);
  const agy1 = await contaAgy(b, pc, "g1@exemplo.com", 10);
  const agy2 = await contaAgy(b, pc, "g2@exemplo.com", 20);
  await usar(b, pc, claude1, "claude");
  await usar(b, pc, agy1, "agy");

  const r1 = await b.rpc(admin, "painel_trocar_agora", { p_computador: pc.pc, p_conta: agy2 });
  assert.equal(r1.ok, true, r1.erro ?? "");
  assert.equal(await atribuida(b, pc, "agy"), agy2);
  assert.equal(await atribuida(b, pc, "claude"), claude1, "o Claude segue na conta dele");

  const r2 = await b.rpc(admin, "painel_trocar_agora", { p_computador: pc.pc, p_conta: claude2 });
  assert.equal(r2.ok, true, r2.erro ?? "");
  assert.equal(await atribuida(b, pc, "claude"), claude2);
  assert.equal(await atribuida(b, pc, "agy"), agy2, "o agy segue na conta dele");
});

test("agente_ola devolve as duas atribuições e renova a posse de uso das duas", async () => {
  const { b, pc } = await cenario();
  const claude = await b.conta(pc, "a@exemplo.com", 10);
  const agy = await contaAgy(b, pc, "g1@exemplo.com", 10);
  await usar(b, pc, claude, "claude");
  await usar(b, pc, agy, "agy");
  // posse de uso das duas, vencida: a busca renova as duas
  for (const conta of [claude, agy]) {
    await b.sql(
      "insert into public.posse (conta_id, computador_id, motivo, expira_em) values ($1, $2, 'uso', now() - interval '1 minute')",
      [conta, pc.pc],
    );
  }
  const r = await b.rpc(pc, "agente_ola", { p_versao: "9.9.9" });
  assert.equal(r.atribuicao.conta_id, claude);
  assert.equal(r.atribuicao_agy.conta_id, agy);
  const posses = await b.sql(
    "select conta_id from public.posse where computador_id = $1 and motivo = 'uso' and expira_em > now() order by conta_id",
    [pc.pc],
  );
  assert.deepEqual(new Set(posses.map((p) => p.conta_id)), new Set([claude, agy]), "as duas posses de uso renovadas");
});

test("a migração 0056 sobre dados de antes: contas viram 'claude' e a atribuição ganha a chave nova sem perder a conta", async () => {
  const b = await banco({ ate: "0055" });
  const pc = await b.computador();
  const claude = await b.conta(pc, "a@exemplo.com", 10);
  await b.sql("insert into public.atribuicao (computador_id, conta_id, motivo) values ($1, $2, 'teste')", [pc.pc, claude]);
  await b.migrarDe("0056");
  const [c] = await b.sql("select provedor from public.contas where id = $1", [claude]);
  assert.equal(c.provedor, "claude");
  const [a] = await b.sql("select conta_id, provedor from public.atribuicao where computador_id = $1", [pc.pc]);
  assert.equal(a.conta_id, claude);
  assert.equal(a.provedor, "claude");
  // e a segunda linha, do outro provedor, cabe no mesmo computador
  await b.sql("insert into public.atribuicao (computador_id, provedor, conta_id, motivo) values ($1, 'agy', null, 'teste')", [pc.pc]);
  const [{ n }] = await b.sql("select count(*)::int as n from public.atribuicao where computador_id = $1", [pc.pc]);
  assert.equal(n, 2);
});

// ---------------------------------------------------------------- 0.25.0: só quem tem o agy recebe conta do agy

test("computador que não declarou o agy (agente antigo ou sem o agy) não recebe conta do agy", async () => {
  const b = await banco();
  await b.config("auto", true);
  const pc = await b.computador();
  const claude = await b.conta(pc, "a@exemplo.com", 30);
  await contaAgy(b, pc, "g1@exemplo.com", 20);
  await b.sql("select public.decidir()");
  assert.equal(await atribuida(b, pc, "claude"), claude, "o Claude segue como sempre");
  assert.equal(await atribuida(b, pc, "agy"), null, "conta do agy só para quem tem o agy");
  const r = await b.rpc(pc, "agente_ola", { p_versao: "0.21.2" });
  assert.equal(r.atribuicao_agy, null);
  const [c] = await b.sql("select provedores from public.computadores where id = $1", [pc.pc]);
  assert.deepEqual(c.provedores, ["claude"], "a chamada sem p_provedores (agente antigo) não muda nada");
});

test("quem deixou de ter o agy solta a conta dele, e ela fica para quem tem", async () => {
  const b = await banco();
  await b.config("auto", true);
  const pc1 = await b.computador("pc1");
  const pc2 = await b.computador("pc2");
  await declarar(b, pc1, "{claude,agy}");
  const agy = await contaAgy(b, pc1, "g1@exemplo.com", 20);
  await b.sql("select public.decidir()");
  assert.equal(await atribuida(b, pc1, "agy"), agy);
  assert.equal(await atribuida(b, pc2, "agy"), null);
  await declarar(b, pc1, "{claude}");
  await declarar(b, pc2, "{claude,agy}");
  await b.sql("select public.decidir()");
  await b.sql("select public.decidir()");
  assert.equal(await atribuida(b, pc1, "agy"), null, "sem o agy, a atribuição dele sai");
  assert.equal(await atribuida(b, pc2, "agy"), agy, "e a conta vai para quem tem o agy");
});

test("agente_ola: provedor desconhecido não entra e o Claude fica sempre", async () => {
  const b = await banco();
  const pc = await b.computador();
  await declarar(b, pc, "{agy,lixo,agy}");
  const [c] = await b.sql("select provedores from public.computadores where id = $1", [pc.pc]);
  assert.deepEqual(c.provedores, ["claude", "agy"]);
});

test("falta de conta do agy não cala a do Claude, e o alerta do agy diz o provedor", async () => {
  const { b, pc } = await cenario();
  const claude = await b.conta(pc, "a@exemplo.com", 10);
  const agy = await contaAgy(b, pc, "g1@exemplo.com", 10);
  await usar(b, pc, claude, "claude");
  await usar(b, pc, agy, "agy");
  await pct(b, claude, 100);
  await pct(b, agy, 100);
  await b.sql("select public.decidir()");
  const alertas = await b.sql(
    "select coalesce(dados ->> 'provedor', 'claude') as provedor from public.eventos where tipo = 'alerta' and dados ->> 'motivo' = 'sem_livre' order by 1");
  assert.deepEqual(alertas.map((a) => a.provedor), ["agy", "claude"], "um alerta de cada provedor");
});

test("conselheiro de contas: só contas e faltas do Claude", async () => {
  const { b, pc } = await cenario();
  const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" };
  const claude = await b.conta(pc, "a@exemplo.com", 10);
  const agy = await contaAgy(b, pc, "g1@exemplo.com", 10);
  for (const conta of [claude, agy]) {
    await b.sql(
      `insert into public.uso_historico (conta_id, em, p5, p7)
       select $1, date_trunc('hour', now()) - interval '10 hours' + make_interval(mins => g * 5), 10, 20 + g
         from generate_series(0, 5) g`, [conta]);
  }
  for (const dados of [{ motivo: "sem_livre" }, { motivo: "sem_livre", provedor: "agy", computador: pc.pc }]) {
    await b.sql("insert into public.eventos (em, tipo, texto, dados) values (now() - interval '2 hours', 'alerta', 'x', $1::jsonb)",
      [JSON.stringify(dados)]);
  }
  const r = await b.rpc(admin, "painel_conselho_contas", { p_desde: null });
  assert.deepEqual([...new Set(r.ciclos.map((c) => c.conta_id))], [claude], "a conta do agy não entra nos ciclos");
  assert.equal(r.faltas.reduce((t, f) => t + f.sem_livre, 0), 1, "a falta do agy não conta como falta do Claude");
});
