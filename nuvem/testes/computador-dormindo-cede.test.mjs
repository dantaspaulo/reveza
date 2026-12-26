// Computador fora do ar cede a conta com folga (0076, 0.32.0), desligado de fábrica. O caso: um notebook que dorme
// segura por dias uma conta com folga, e outro computador bate no limite sem conta livre. A nuvem só passa adiante o
// login que o agente do dono avisou estar guardado fora do alcance das sessões (a marca na linha da atribuição), porque
// quem acorda com o login à mão o renova antes de falar com a nuvem e derruba o de quem recebeu.
//
// E só depois que esse login venceu (0077, 0.33.9): sem notícia, a nuvem não sabe se o computador dorme ou se segue em uso
// sem falar com ela (o serviço parou, ou a rede até ela caiu). Até o login vencer, as sessões dele ainda podem usá-lo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { banco } from "./apoio.mjs";

const CEDEU = "fora do ar: cedeu a conta a um computador no limite";
const RECEBEU = "recebeu a conta de um computador fora do ar";

async function usar(b, pc, conta, motivo = "chegou a 99%", ha = "1 hour") {
  await b.sql(`insert into public.atribuicao (computador_id, conta_id, motivo, decidido_em)
               values ($1, $2, $3, now() - $4::interval)
               on conflict (computador_id, provedor) do update set conta_id = excluded.conta_id, motivo = excluded.motivo,
                                                         decidido_em = excluded.decidido_em`, [pc.pc, conta, motivo, ha]);
}

async function posse(b, pc, conta) {
  await b.sql(`insert into public.posse (conta_id, computador_id, motivo, expira_em) values ($1, $2, 'uso', now() + interval '2 minutes')
               on conflict (conta_id) do update set computador_id = excluded.computador_id, expira_em = excluded.expira_em`, [conta, pc.pc]);
}

async function versaoDoCofre(b, conta) {
  const [l] = await b.sql("select versao from public.cofre where conta_id = $1", [conta]);
  return l ? Number(l.versao) : null;
}

let ordem = 0;
async function marcar(b, pc, conta, sim = true, extra = {}) {
  return b.rpc(pc, "agente_login_guardado", { p_conta: conta, p_versao: extra.versao ?? await versaoDoCofre(b, conta),
    p_guardado: sim, p_ordem: extra.ordem ?? ++ordem });
}

async function marca(b, pc) {
  const [l] = await b.sql("select guardado_versao v, guardado_em em from public.atribuicao where computador_id = $1", [pc.pc]);
  return l?.v === null || l?.v === undefined ? null : Number(l.v);
}

async function sessao(b, pc, min, contas = []) {
  await b.sql(`insert into public.sessoes (id, computador_id, inicio, fim, contas)
               values (gen_random_uuid()::text, $1, now() - interval '9 hours', now() - $2::interval, $3::uuid[])`,
    [pc.pc, `${min} minutes`, contas]);
}

async function versao(b, pc, v) {
  await b.sql("update public.computadores set versao = $2 where id = $1", [pc.pc, v]);
}

// O computador saiu do ar há `min` minutos: a última notícia, a última leitura da conta dele e a posse, vencida.
async function dormir(b, pc, conta, min) {
  await b.sql("update public.computadores set visto_em = now() - $2::interval where id = $1", [pc.pc, `${min} minutes`]);
  await b.sql("update public.uso_janelas set lido_em = now() - $2::interval where conta_id = $1", [conta, `${min + 1} minutes`]);
  await b.sql("delete from public.posse where conta_id = $1", [conta]);
}

// O login do cofre (o mesmo que as sessões do dono têm) vence daqui a `quando`, ou venceu, com o sinal de menos.
async function vencer(b, conta, quando) {
  await b.sql("update public.cofre set expira_em = now() + $2::interval where conta_id = $1", [conta, quando]);
}

async function semana(b, conta, pct, reset = "3 days") {
  await b.sql(`insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
               values ($1, 'seven_day', $2, now() + $3::interval, now(), 'api')
               on conflict (conta_id, tipo) do update set pct = excluded.pct, reset_em = excluded.reset_em, lido_em = now()`, [conta, pct, reset]);
}

async function eventos(b, tipo, motivo) {
  const [{ n }] = await b.sql("select count(*)::int n from public.eventos where tipo = $1 and dados ->> 'motivo' = $2", [tipo, motivo]);
  return n;
}

async function linha(b, pc) {
  const [l] = await b.sql("select conta_id, motivo, versao from public.atribuicao where computador_id = $1", [pc.pc]);
  return l ?? null;
}

// O mini trabalha na "cheia", que encheu; o note guardou o login da "folga" e saiu do ar há `min` minutos. O login dela venceu.
async function palco({ ligada = true, min = 20, marcado = true, auto = true, pctFolga = 5, vence = "-30 minutes", ate = null } = {}) {
  const b = await banco({ ate });
  await b.config("auto", auto);
  await b.config("modo", "limiar");
  if (ligada !== null) await b.config("ceder_dormindo", ligada);
  const mini = await b.computador("mini");
  const note = await b.computador("note");
  await versao(b, note, "0.32.0");
  const cheia = await b.conta(mini, "cheia@exemplo.com", 100);
  const folga = await b.conta(mini, "folga@exemplo.com", pctFolga);
  await b.sql("delete from public.posse");
  await usar(b, mini, cheia);
  await usar(b, note, folga);
  await semana(b, folga, 10);
  await sessao(b, mini, 2, [cheia]);
  await posse(b, note, folga);
  const resposta = marcado ? await marcar(b, note, folga) : null;
  await dormir(b, note, folga, min);
  await vencer(b, folga, vence);
  return { b, mini, note, cheia, folga, resposta };
}

async function limite(b, pc, conta) {
  return b.rpc(pc, "agente_limite", { p_conta: conta, p_sessao: null });
}

// Ninguém mudou de conta.
async function nadaMudou({ b, mini, note, cheia, folga }, oque) {
  assert.equal(await b.atribuida(mini), cheia, oque);
  assert.equal(await b.atribuida(note), folga, oque);
}

test("em uso sem falar com a nuvem (o serviço parou, ou a rede até ela caiu): fica com a conta enquanto o login dela vale", async () => {
  // a pessoa segue trabalhando no note, e a nuvem não vê nada: a marca já estava de pé, e a última sessão é de antes
  for (const min of [16, 61, 5 * 60]) {
    const p = await palco({ min, vence: "2 hours" });
    await limite(p.b, p.mini, p.cheia);
    await p.b.sql("select public.decidir()");
    await nadaMudou(p, `${min} min sem notícia`);
    assert.notEqual(await marca(p.b, p.note), null, "a marca segue de pé: quem segura é o login que ainda vale");
    assert.equal(await eventos(p.b, "alerta", "sem_livre"), 1, "quem encheu recebe o aviso de sempre");
    assert.equal(await eventos(p.b, "aviso", "dormindo_sem_guarda"), 0, "e o painel não culpa a marca, que está de pé");
  }
});

test("numa nuvem que já está na 0076, a conta de quem está em uso saía; com a 0077 por cima, fica, e a marca de pé não se perde", async () => {
  const antes = await palco({ vence: "2 hours", ate: "0076" });
  await limite(antes.b, antes.mini, antes.cheia);
  assert.equal(await antes.b.atribuida(antes.mini), antes.folga, "o defeito: a conta saiu da mão de quem trabalhava");
  assert.equal(await antes.b.atribuida(antes.note), null);
  const p = await palco({ vence: "2 hours", ate: "0076" });
  const v = await marca(p.b, p.note);
  await p.b.migrarDe("0077");
  assert.equal(await marca(p.b, p.note), v);
  await limite(p.b, p.mini, p.cheia);
  await nadaMudou(p, "com a 0077");
  await vencer(p.b, p.folga, "-16 minutes");
  await p.b.sql("select public.decidir()");
  assert.equal(await p.b.atribuida(p.mini), p.folga, "vencido o login, a mesma marca serve");
});

test("o notebook que dorme há dois dias empresta: o login dele venceu na primeira noite", async () => {
  const p = await palco({ min: 2 * 24 * 60, vence: "-40 hours" });
  await limite(p.b, p.mini, p.cheia);
  assert.equal(await p.b.atribuida(p.mini), p.folga);
  assert.equal(await p.b.atribuida(p.note), null);
});

test("o login venceu há 16 min, a conta sai; há 14, ainda não (a folga é da diferença entre os relógios); sem saber quando vence, nunca", async () => {
  const sim = await palco({ min: 5 * 60, vence: "-16 minutes" });
  await limite(sim.b, sim.mini, sim.cheia);
  assert.equal(await sim.b.atribuida(sim.mini), sim.folga);
  for (const vence of ["-14 minutes", "0 minutes", null]) {
    const nao = await palco({ min: 5 * 60, vence });
    await limite(nao.b, nao.mini, nao.cheia);
    await nadaMudou(nao, `vence: ${vence}`);
    assert.equal(await eventos(nao.b, "aviso", "dormindo_sem_guarda"), 0);
  }
  // e o mesmo computador, na hora em que o login passa da folga, cede na decisão seguinte, sem ninguém pedir
  const p = await palco({ min: 5 * 60, vence: "1 hour" });
  await p.b.sql("select public.decidir()");
  await nadaMudou(p, "falta 1 h");
  await vencer(p.b, p.folga, "-16 minutes");
  await p.b.sql("select public.decidir()");
  assert.equal(await p.b.atribuida(p.mini), p.folga);
});

test("o caso de 12/12: fora do ar há 20 min, com o login guardado e já vencido, cede a conta a quem bateu o limite", async () => {
  const p = await palco();
  assert.equal(p.resposta.ok, true, JSON.stringify(p.resposta));
  await limite(p.b, p.mini, p.cheia);
  assert.equal(await p.b.atribuida(p.mini), p.folga);
  assert.equal((await linha(p.b, p.mini)).motivo, RECEBEU);
  const doador = await linha(p.b, p.note);
  assert.equal(doador.conta_id, null, "o dono fica sem conta");
  assert.equal(doador.motivo, CEDEU);
  assert.equal(await marca(p.b, p.mini), null, "a marca não acompanha a conta");
  assert.equal(await marca(p.b, p.note), null);
  assert.equal(await eventos(p.b, "alerta", "sem_livre"), 0);
  await p.b.sql("select public.decidir()");
  assert.equal(await p.b.atribuida(p.note), null, "fora do ar, não ganha outra");
  assert.equal(await p.b.atribuida(p.mini), p.folga, "e quem recebeu fica com ela");
});

test("com o login vencido, 16 min fora do ar cede; 14 min não", async () => {
  const sim = await palco({ min: 16 });
  await limite(sim.b, sim.mini, sim.cheia);
  assert.equal(await sim.b.atribuida(sim.mini), sim.folga);
  const nao = await palco({ min: 14 });
  await limite(nao.b, nao.mini, nao.cheia);
  await nadaMudou(nao, "14 min");
  assert.equal(await eventos(nao.b, "alerta", "sem_livre"), 1, "segue o alerta de sempre");
});

test("desligada (falsa, ausente ou com valor estranho), nada cede e nenhuma marca sobe", async () => {
  for (const valor of [false, null, "true", 1]) {
    const p = await palco({ ligada: valor });
    assert.equal(p.resposta.ok, false, String(valor));
    assert.equal(p.resposta.erro, "desligado");
    assert.equal(await marca(p.b, p.note), null);
    // mesmo com a marca de quando estava ligada
    await p.b.sql("update public.atribuicao set guardado_versao = $2, guardado_em = now() where computador_id = $1",
      [p.note.pc, await versaoDoCofre(p.b, p.folga)]);
    await limite(p.b, p.mini, p.cheia);
    await nadaMudou(p, String(valor));
    assert.equal(await eventos(p.b, "alerta", "sem_livre"), 1);
    assert.equal(await eventos(p.b, "aviso", "dormindo_sem_guarda"), 0, "nem o aviso novo");
    const [{ pode }] = await p.b.sql("select public.rvz_pode_ceder_dormindo($1, $2, $3, $4) pode", [p.note.pc, p.folga, p.mini.pc, p.cheia]);
    assert.equal(pode, false, "a condição sozinha também diz não");
  }
});

test("a configuração nasce desligada, só aceita verdadeiro ou falso, e só o administrador muda", async () => {
  const b = await banco();
  const [{ n }] = await b.sql("select count(*)::int n from public.config where chave = 'ceder_dormindo' and valor = 'true'::jsonb");
  assert.equal(n, 0);
  const [{ r }] = await b.sql("select public.rvz_ceder_dormindo_ligado() r");
  assert.equal(r, false);
  const admin = { id: await b.usuario("admin"), aal: "aal2" };
  await b.rpc(admin, "painel_config", { p_chave: "ceder_dormindo", p_valor: true });
  assert.equal((await b.sql("select public.rvz_ceder_dormindo_ligado() r"))[0].r, true);
  await assert.rejects(b.rpc(admin, "painel_config", { p_chave: "ceder_dormindo", p_valor: "sim" }), /verdadeiro ou falso/);
  await b.rpc(admin, "painel_config", { p_chave: "ceder_dormindo", p_valor: false });
  assert.equal((await b.sql("select public.rvz_ceder_dormindo_ligado() r"))[0].r, false);
  const leitor = { id: await b.usuario("leitura"), aal: "aal2" };
  await assert.rejects(b.rpc(leitor, "painel_config", { p_chave: "ceder_dormindo", p_valor: true }));
  assert.equal((await b.sql("select public.rvz_ceder_dormindo_ligado() r"))[0].r, false);
});

test("quem não pode ceder: cada motivo, sozinho, segura a conta com o dono", async () => {
  const casos = {
    "sem a marca": (p) => p.b.sql("update public.atribuicao set guardado_versao = null where computador_id = $1", [p.note.pc]),
    "o login do cofre ainda vale": (p) => vencer(p.b, p.folga, "1 minute"),
    "sem saber quando o login do cofre vence": (p) => vencer(p.b, p.folga, null),
    "marca de outra versão do cofre": (p) => p.b.sql("update public.cofre set versao = versao + 1 where conta_id = $1", [p.folga]),
    "sessão há 45 min": (p) => sessao(p.b, p.note, 45, [p.folga]),
    "limite há 30 min": (p) => p.b.sql(`insert into public.eventos (em, tipo, texto, dados)
        values (now() - interval '30 minutes', 'limite', 'teste', jsonb_build_object('computador', $1::text, 'conta', $2::text))`, [p.note.pc, p.folga]),
    "escolhida à mão no painel há 2 h": (p) => p.b.sql("update public.atribuicao set motivo = 'pedido pelo painel', decidido_em = now() - interval '2 hours' where computador_id = $1", [p.note.pc]),
    "escolhida pela API há 23 h": (p) => p.b.sql("update public.atribuicao set motivo = 'pedido pela API', decidido_em = now() - interval '23 hours' where computador_id = $1", [p.note.pc]),
    "login próprio": async (p) => {
      await p.b.sql("insert into public.cofre_proprio (conta_id, computador_id, cifrado, nonce, versao) values ($1, $2, decode(repeat('ab', 20), 'hex'), decode(repeat('cd', 12), 'hex'), 1)", [p.folga, p.note.pc]);
      await p.b.sql("update public.atribuicao set login_proprio = true where computador_id = $1", [p.note.pc]);
      assert.notEqual(await marca(p.b, p.note), null, "a marca segue de pé: quem segura é o login próprio");
    },
    "sessão de projeto segurava a conta quando saiu do ar": (p) => p.b.sql(`update public.atribuicao set segura_unidades = array[gen_random_uuid()],
        segura_ate = now() - interval '18 minutes' where computador_id = $1`, [p.note.pc]),
    revogado: (p) => p.b.sql("update public.computadores set revogado = true where id = $1", [p.note.pc]),
    "conta pausada": (p) => p.b.sql("update public.contas set pausada = true where id = $1", [p.folga]),
    "conta sem login": (p) => p.b.sql("update public.contas set precisa_login = true where id = $1", [p.folga]),
    "conta cheia na semana": (p) => p.b.sql("update public.uso_janelas set pct = 95 where conta_id = $1 and tipo = 'seven_day'", [p.folga]),
    "acima do limite da semana dela": (p) => p.b.sql("update public.contas set teto_semana = 10 where id = $1", [p.folga]),
    "sem o modelo de quem pede": (p) => p.b.sql("insert into public.contas_sem_modelo (conta_id, computador_id, modelo, ate) values ($1, $2, 'opus', now() + interval '1 hour')", [p.folga, p.mini.pc]),
    "sem leitura de quando saiu do ar": (p) => p.b.sql("update public.uso_janelas set lido_em = now() - interval '3 hours' where conta_id = $1", [p.folga]),
    "só a leitura das 5 h é daquela hora": (p) => p.b.sql("update public.uso_janelas set lido_em = now() - interval '3 hours' where conta_id = $1 and tipo = 'seven_day'", [p.folga]),
    "só a leitura da semana é daquela hora": (p) => p.b.sql("update public.uso_janelas set lido_em = now() - interval '3 hours' where conta_id = $1 and tipo = 'five_hour'", [p.folga]),
    "voltou para uma versão de antes, com a marca de pé": (p) => versao(p.b, p.note, "0.31.0"),
    "sem versão conhecida": (p) => versao(p.b, p.note, ""),
    "posse viva de outro": async (p) => posse(p.b, await p.b.computador("terceiro"), p.folga),
    "quem pede está parado": (p) => p.b.sql("delete from public.sessoes where computador_id = $1", [p.mini.pc]),
    "troca automática desligada": (p) => p.b.config("auto", false),
  };
  for (const [nome, estragar] of Object.entries(casos)) {
    const p = await palco();
    await estragar(p);
    await p.b.sql("select public.decidir()");
    await nadaMudou(p, nome);
  }
  // o mesmo palco, sem estragar nada, cede: é a prova de que cada caso acima falhou pelo motivo dele
  const p = await palco();
  await p.b.sql("select public.decidir()");
  assert.equal(await p.b.atribuida(p.mini), p.folga);
});

test("a escolha à mão de ontem não segura para sempre, e a trava de projeto que já tinha vencido também não", async () => {
  const p = await palco();
  await p.b.sql(`update public.atribuicao set motivo = 'pedido pelo painel', decidido_em = now() - interval '25 hours',
                 segura_unidades = array[gen_random_uuid()], segura_ate = now() - interval '3 hours' where computador_id = $1`, [p.note.pc]);
  await limite(p.b, p.mini, p.cheia);
  assert.equal(await p.b.atribuida(p.mini), p.folga);
});

test("fora do ar há dois dias, sem leitura nova: a janela que renovou vale zero, e a da semana segue valendo", async () => {
  const p = await palco();
  await dormir(p.b, p.note, p.folga, 2 * 24 * 60);
  await p.b.sql("update public.uso_janelas set pct = 97, reset_em = now() - interval '40 hours' where conta_id = $1 and tipo = 'five_hour'", [p.folga]);
  await limite(p.b, p.mini, p.cheia);
  assert.equal(await p.b.atribuida(p.mini), p.folga);
  const cheia = await palco();
  await dormir(cheia.b, cheia.note, cheia.folga, 2 * 24 * 60);
  await cheia.b.sql("update public.uso_janelas set pct = 91 where conta_id = $1 and tipo = 'seven_day'", [cheia.folga]);
  await limite(cheia.b, cheia.mini, cheia.cheia);
  await nadaMudou(cheia, "a semana em 91% não tem folga");
});

test("sem a marca, avisa no painel por que a conta não veio, uma vez por hora; sem folga, não avisa", async () => {
  const p = await palco({ marcado: false });
  await limite(p.b, p.mini, p.cheia);
  await p.b.sql("select public.decidir()");
  await nadaMudou(p, "sem a marca");
  assert.equal(await eventos(p.b, "aviso", "dormindo_sem_guarda"), 1);
  await p.b.sql("update public.eventos set em = em - interval '61 minutes'");
  await p.b.sql("select public.decidir()");
  assert.equal(await eventos(p.b, "aviso", "dormindo_sem_guarda"), 2);
  // o de versão antiga, que nem conhece a marca, também é dito
  const antigo = await palco({ marcado: false });
  await versao(antigo.b, antigo.note, "0.31.0");
  await limite(antigo.b, antigo.mini, antigo.cheia);
  assert.equal(await eventos(antigo.b, "aviso", "dormindo_sem_guarda"), 1);
  const sem = await palco({ marcado: false });
  await sem.b.sql("update public.uso_janelas set pct = 95 where conta_id = $1 and tipo = 'seven_day'", [sem.folga]);
  await limite(sem.b, sem.mini, sem.cheia);
  assert.equal(await eventos(sem.b, "aviso", "dormindo_sem_guarda"), 0, "a conta também não serviria");
});

test("vale o vencimento que o dono mandou junto com o login novo: renovou, a conta fica; o que ele mandou venceu, sai", async () => {
  const b64 = (n) => Buffer.alloc(n, 7).toString("base64");
  for (const [horas, sai] of [[8, false], [-1, true]]) {
    // o login de antes diz o contrário do novo: quem decidisse por ele erraria nos dois casos
    const p = await palco({ marcado: false, vence: sai ? "6 hours" : "-3 hours" });
    await p.b.sql("update public.computadores set visto_em = now() where id = $1", [p.note.pc]);
    await posse(p.b, p.note, p.folga);
    const r = await p.b.rpc(p.note, "agente_devolver_cofre", { p_conta: p.folga, p_cifrado: b64(40), p_nonce: b64(12),
      p_versao_anterior: await versaoDoCofre(p.b, p.folga), p_expira_em: new Date(Date.now() + horas * 3600_000).toISOString() });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal((await marcar(p.b, p.note, p.folga)).ok, true);
    await dormir(p.b, p.note, p.folga, 20);
    await limite(p.b, p.mini, p.cheia);
    assert.equal(await p.b.atribuida(p.mini), sai ? p.folga : p.cheia, `vence em ${horas} h`);
  }
});

test("quem bateu o limite e não tenta mais há 5 h não recebe a conta à toa; na tentativa seguinte, recebe na hora", async () => {
  for (const [ha, recebe] of [["4 hours 30 minutes", true], ["5 hours 30 minutes", false]]) {
    const p = await palco({ min: 7 * 60, vence: "1 hour" });
    await usar(p.b, p.mini, p.cheia, "chegou a 99%", "9 hours");
    await limite(p.b, p.mini, p.cheia);
    await nadaMudou(p, "o login ainda vale");
    // as sessões do mini pararam no limite, e o login de quem dorme venceu nesse meio tempo
    await p.b.sql("delete from public.sessoes where computador_id = $1", [p.mini.pc]);
    await p.b.sql("update public.eventos set em = now() - $2::interval where tipo = 'limite' and dados ->> 'computador' = $1", [p.mini.pc, ha]);
    await vencer(p.b, p.folga, "-16 minutes");
    await p.b.sql("select public.decidir()");
    assert.equal(await p.b.atribuida(p.mini), recebe ? p.folga : p.cheia, ha);
    if (recebe) continue;
    await nadaMudou(p, "ninguém ali pede conta");
    await limite(p.b, p.mini, p.cheia);
    assert.equal(await p.b.atribuida(p.mini), p.folga, "a tentativa seguinte");
  }
});

test("sem a marca e com o login ainda valendo, não avisa: a conta também não sairia com ela; vencido o login, avisa", async () => {
  const p = await palco({ marcado: false, vence: "3 hours" });
  await limite(p.b, p.mini, p.cheia);
  await p.b.sql("select public.decidir()");
  await nadaMudou(p, "sem a marca, login valendo");
  assert.equal(await eventos(p.b, "aviso", "dormindo_sem_guarda"), 0);
  await vencer(p.b, p.folga, "-16 minutes");
  await p.b.sql("select public.decidir()");
  await nadaMudou(p, "sem a marca, login vencido");
  assert.equal(await eventos(p.b, "aviso", "dormindo_sem_guarda"), 1);
});

test("o aviso da conta que não foi cedida não cala o de 90% da mesma conta", async () => {
  const p = await palco({ marcado: false });
  await limite(p.b, p.mini, p.cheia);
  assert.equal(await eventos(p.b, "aviso", "dormindo_sem_guarda"), 1);
  // o dono volta e usa a conta até 91%
  await p.b.rpc(p.note, "agente_ola", { p_versao: "0.32.0", p_conta_local: "folga@exemplo.com" });
  await p.b.sql("update public.uso_janelas set pct = 91, lido_em = now() where conta_id = $1 and tipo = 'five_hour'", [p.folga]);
  await p.b.sql("select public.decidir()");
  const [{ n }] = await p.b.sql("select count(*)::int n from public.eventos where tipo = 'aviso' and dados ->> 'conta' = $1 and dados ? 'pct'", [p.folga]);
  assert.equal(n, 1);
});

test("entre dois fora do ar, sai a conta com mais folga na semana; o outro fica como está", async () => {
  const p = await palco();
  const air = await p.b.computador("air");
  await versao(p.b, air, "0.33.1");
  const melhor = await p.b.conta(p.mini, "melhor@exemplo.com", 40);
  await p.b.sql("delete from public.posse");
  await usar(p.b, air, melhor);
  await semana(p.b, melhor, 2);
  await posse(p.b, air, melhor);
  assert.equal((await marcar(p.b, air, melhor)).ok, true);
  await dormir(p.b, air, melhor, 30);
  await vencer(p.b, melhor, "-1 hour");
  await limite(p.b, p.mini, p.cheia);
  assert.equal(await p.b.atribuida(p.mini), melhor, "2% da semana ganha de 10%, mesmo com mais uso nas 5 h");
  assert.equal(await p.b.atribuida(p.note), p.folga);
});

test("entre dois fora do ar, o que pode estar em uso não segura o outro: sai a conta do que tem o login vencido", async () => {
  const p = await palco();
  const air = await p.b.computador("air");
  await versao(p.b, air, "0.33.1");
  const melhor = await p.b.conta(p.mini, "melhor@exemplo.com", 1);
  await p.b.sql("delete from public.posse");
  await usar(p.b, air, melhor);
  await semana(p.b, melhor, 2);
  await posse(p.b, air, melhor);
  assert.equal((await marcar(p.b, air, melhor)).ok, true);
  await dormir(p.b, air, melhor, 30);
  await vencer(p.b, melhor, "4 hours");
  await limite(p.b, p.mini, p.cheia);
  assert.equal(await p.b.atribuida(p.mini), p.folga);
  assert.equal(await p.b.atribuida(air), melhor);
});

test("havendo conta livre ou computador ligado e parado, a de quem está fora do ar não sai", async () => {
  const livre = await palco();
  const nova = await livre.b.conta(livre.mini, "livre@exemplo.com", 20);
  await livre.b.sql("delete from public.posse");
  await limite(livre.b, livre.mini, livre.cheia);
  assert.equal(await livre.b.atribuida(livre.mini), nova);
  assert.equal(await livre.b.atribuida(livre.note), livre.folga);
  // a cessão de sempre (0047): um ligado e parado há horas, com conta do meio
  const p = await palco();
  const vps = await p.b.computador("vps");
  await p.b.sql("update public.computadores set ligado_desde = now() - interval '3 hours' where id = $1", [vps.pc]);
  const boa = await p.b.conta(p.mini, "boa@exemplo.com", 1);
  await p.b.conta(p.mini, "meio@exemplo.com", 100);
  await p.b.sql("delete from public.posse");
  await usar(p.b, vps, boa);
  for (const min of [25, 15, 5]) {
    await p.b.sql("insert into public.uso_historico (conta_id, em, p5, p7) values ($1, now() - $2::interval, 1, 17)", [boa, `${min} minutes`]);
  }
  await limite(p.b, p.mini, p.cheia);
  assert.equal(await p.b.atribuida(p.mini), boa);
  assert.equal(await p.b.atribuida(p.note), p.folga);
});

test("quem acorda entre a lista e a trava não perde a conta: com a linha presa, as condições valem de novo", async () => {
  const p = await palco();
  // o banco de teste tem uma conexão só: aqui, as condições dizem sim na contagem e na lista, e depois ele já acordou
  await p.b.sql("create sequence public.vez_do_teste");
  await p.b.sql("alter function public.rvz_pode_ceder_dormindo(uuid, uuid, uuid, uuid, boolean) rename to rvz_pode_de_verdade");
  await p.b.sql(`create function public.rvz_pode_ceder_dormindo(p1 uuid, p2 uuid, p3 uuid, p4 uuid, p5 boolean default true) returns boolean
    language plpgsql volatile as $$
    begin
      return public.rvz_pode_de_verdade(p1, p2, p3, p4, p5) and nextval('public.vez_do_teste') <= 2;
    end $$`);
  await limite(p.b, p.mini, p.cheia);
  await nadaMudou(p, "acordou no meio da decisão");
  const [{ n }] = await p.b.sql("select last_value::int n from public.vez_do_teste");
  assert.ok(n >= 3, `preparo: passou na contagem e na lista, e foi conferido de novo (${n} vezes)`);
});

test("dois no limite: só um leva a conta, e ninguém fica com a mesma", async () => {
  const p = await palco();
  const vps = await p.b.computador("vps");
  const cheia2 = await p.b.conta(p.mini, "cheia2@exemplo.com", 100);
  await p.b.sql("delete from public.posse");
  await usar(p.b, vps, cheia2);
  await sessao(p.b, vps, 1, [cheia2]);
  await p.b.sql("select public.decidir()");
  const donos = await p.b.sql("select computador_id from public.atribuicao where conta_id = $1", [p.folga]);
  assert.equal(donos.length, 1);
  const contas = [await p.b.atribuida(p.mini), await p.b.atribuida(vps)];
  assert.equal(contas.filter((c) => c === p.folga).length, 1);
  assert.equal(await p.b.atribuida(p.note), null);
});

test("quem acorda sem conta recebe uma livre no minuto seguinte; sem nenhuma, avisa só se alguém trabalha nele", async () => {
  const p = await palco();
  await limite(p.b, p.mini, p.cheia);
  const ola = await p.b.rpc(p.note, "agente_ola", { p_versao: "0.32.0", p_conta_local: "folga@exemplo.com" });
  assert.equal(ola.atribuicao, null, "a conta antiga é de outro, e a nuvem diz que ele está sem conta");
  await p.b.sql("delete from public.eventos");
  await p.b.sql("select public.decidir()");
  assert.equal(await p.b.atribuida(p.note), null);
  assert.equal(await eventos(p.b, "alerta", "sem_livre"), 0, "ninguém trabalha nele");
  await sessao(p.b, p.note, 1, []);
  await p.b.sql("select public.decidir()");
  await p.b.sql("select public.decidir()");
  assert.equal(await eventos(p.b, "alerta", "sem_livre"), 1, "uma vez por hora");
  // e o dele não cala o de outro computador que bate o limite na mesma hora
  await p.b.sql("update public.uso_janelas set pct = 100, lido_em = now() where conta_id = $1", [p.folga]);
  await limite(p.b, p.mini, p.folga);
  assert.equal(await p.b.atribuida(p.mini), p.folga, "não há outra");
  assert.equal(await eventos(p.b, "alerta", "sem_livre"), 2);
  // só ele precisa da conta nova (com dois precisando, leva o primeiro da ordem dos computadores, que aqui é sorteada)
  await p.b.sql("update public.uso_janelas set pct = 5, lido_em = now() where conta_id = $1", [p.folga]);
  const nova = await p.b.conta(p.mini, "nova@exemplo.com", 5);
  await p.b.sql("delete from public.posse");
  await p.b.sql("select public.decidir()");
  assert.equal(await p.b.atribuida(p.note), nova);
  assert.equal((await linha(p.b, p.note)).motivo, "computador sem conta");
});

test("quem acorda com a conta já de outro não pega a posse dela para nada, nem baixa a marca", async () => {
  const p = await palco();
  await limite(p.b, p.mini, p.cheia);
  for (const motivo of ["uso", "leitura", "renovacao", "login"]) {
    const r = await p.b.rpc(p.note, "agente_pegar_posse", { p_conta: p.folga, p_motivo: motivo });
    assert.equal(r.ok, false, motivo);
    assert.equal(r.cofre, undefined, "e não recebe o login");
  }
  const baixa = await marcar(p.b, p.note, p.folga, false);
  assert.equal(baixa.ok, false, "sem a licença, ele não renova nem devolve o login às sessões");
  assert.match(baixa.erro, /não é mais deste computador/);
});

test("a marca: sobe com a versão do cofre e a posse; recusada, também baixa; baixada, a conta não sai", async () => {
  const p = await palco({ marcado: false, min: 0 });
  await posse(p.b, p.note, p.folga);
  const v = await versaoDoCofre(p.b, p.folga);
  assert.deepEqual(await marcar(p.b, p.note, p.folga, true, { ordem: 1000 }), { ok: true, erro: null, versao: v, ordem: 1000 });
  assert.equal(await marca(p.b, p.note), v);
  const velha = await marcar(p.b, p.note, p.folga, true, { versao: v - 1, ordem: 1001 });
  assert.equal(velha.ok, false);
  assert.equal(velha.versao, v, "diz a versão certa");
  assert.equal(await marca(p.b, p.note), null, "recusada, os dois lados sabem que não há marca");
  await marcar(p.b, p.note, p.folga, true, { ordem: 1002 });
  const baixa = await marcar(p.b, p.note, p.folga, false, { ordem: 1003 });
  assert.equal(baixa.ok, true);
  assert.equal(await marca(p.b, p.note), null);
  // o pedido de subir que se atrasou na rede chega depois da baixa: não vale
  const atrasado = await marcar(p.b, p.note, p.folga, true, { ordem: 1002 });
  assert.equal(atrasado.ok, false);
  assert.equal(atrasado.ordem, 1003);
  assert.equal(await marca(p.b, p.note), null, "a marca que ele já baixou não volta");
  await p.b.sql("delete from public.posse");
  const sem = await marcar(p.b, p.note, p.folga, true, { ordem: 1004 });
  assert.equal(sem.erro, "sem posse");
  await dormir(p.b, p.note, p.folga, 20);
  await limite(p.b, p.mini, p.cheia);
  await nadaMudou(p, "marca baixa");
});

test("a marca cai quando a conta do computador muda, e não volta com a conta", async () => {
  const p = await palco({ min: 0 });
  const outra = await p.b.conta(p.mini, "outra@exemplo.com", 5);
  await p.b.sql("select public.rvz_atribuir($1, $2, 'teste')", [p.note.pc, outra]);
  assert.equal(await marca(p.b, p.note), null);
  await p.b.sql("select public.rvz_atribuir($1, $2, 'teste')", [p.note.pc, p.folga]);
  assert.equal(await marca(p.b, p.note), null);
});

test("desligar a chave apaga todas as marcas na hora; ligar de novo não as traz, e as outras chaves não mexem nelas", async () => {
  const p = await palco();
  const admin = { id: await p.b.usuario("admin"), aal: "aal2" };
  const config = (chave, valor) => p.b.rpc(admin, "painel_config", { p_chave: chave, p_valor: valor });
  const [antes] = await p.b.sql("select versao from public.atribuicao where computador_id = $1", [p.note.pc]);
  await config("ceder_dormindo", true);
  await config("aproveitar_vencer", false);
  assert.notEqual(await marca(p.b, p.note), null);
  await config("ceder_dormindo", false);
  assert.equal(await marca(p.b, p.note), null);
  assert.deepEqual(await p.b.sql("select versao, guardado_em from public.atribuicao where computador_id = $1", [p.note.pc]),
    [{ versao: antes.versao, guardado_em: null }], "a atribuição é a mesma, sem número novo");
  await config("ceder_dormindo", true);
  await limite(p.b, p.mini, p.cheia);
  await nadaMudou(p, "ligada de novo, sem a marca");
  const [{ corpo }] = await p.b.sql("select prosrc corpo from pg_proc where proname = 'painel_config'");
  assert.match(corpo, /from public\.atribuicao where provedor = 'claude' order by computador_id for update/);
});

test("só o computador dono marca a conta dele: outro computador, o painel e quem não entrou não", async () => {
  const p = await palco({ marcado: false, min: 0 });
  const r = await marcar(p.b, p.mini, p.folga);
  assert.equal(r.ok, false);
  assert.equal(await marca(p.b, p.note), null);
  const admin = { id: await p.b.usuario("admin"), aal: "aal2" };
  await assert.rejects(marcar(p.b, admin, p.folga));
  await assert.rejects(p.b.como("anon", "select public.agente_login_guardado($1, 1, true, 1)", [p.folga]), /permission denied/);
  for (const f of ["rvz_ceder_dormindo(null, null, null, false)", "rvz_pode_ceder_dormindo(null, null, null, null)",
    "rvz_ceder_dormindo_ligado()", "rvz_pct_dormindo(null, null)", "rvz_serve_dormindo(null, null, null)"]) {
    for (const quem of [p.note, admin, "anon"]) {
      await assert.rejects(p.b.como(quem, `select public.${f}`), /permission denied/, f);
    }
  }
});

test("a conta do computador fora do ar passa pelas mesmas condições da conta livre (as duas regras não se afastam)", async () => {
  const p = await palco({ min: 0 });
  const comparar = async (nome, esperado) => {
    const [l] = await p.b.sql("select public.rvz_serve_principal($1, $2) a, public.rvz_serve_dormindo($1, $2, now()) b", [p.folga, p.mini.pc]);
    assert.deepEqual([l.a, l.b], [esperado, esperado], nome);
  };
  await p.b.sql("update public.uso_janelas set lido_em = now() where conta_id = $1", [p.folga]);
  await comparar("sem nada", true);
  const casos = {
    pausada: ["update public.contas set pausada = true where id = $1", "update public.contas set pausada = false where id = $1"],
    "sem login": ["update public.contas set precisa_login = true where id = $1", "update public.contas set precisa_login = false where id = $1"],
    "fora da agenda": [`update public.contas set agenda = '[{"dias": [], "de": "00:00", "ate": "00:00"}]'::jsonb where id = $1`, "update public.contas set agenda = '[]' where id = $1"],
    "limite da semana": ["update public.contas set teto_semana = 10 where id = $1", "update public.contas set teto_semana = null where id = $1"],
    "90% nas 5 h": ["update public.uso_janelas set pct = 90 where conta_id = $1 and tipo = 'five_hour'", "update public.uso_janelas set pct = 5 where conta_id = $1 and tipo = 'five_hour'"],
    "sem o modelo": [`insert into public.contas_sem_modelo (conta_id, computador_id, modelo, ate) select $1, id, 'opus', now() + interval '1 hour' from public.computadores where nome = 'mini'`,
      "delete from public.contas_sem_modelo where conta_id = $1"],
  };
  for (const [nome, [pôr, tirar]] of Object.entries(casos)) {
    await p.b.sql(pôr, [p.folga]);
    await comparar(nome, false);
    await p.b.sql(tirar, [p.folga]);
    await comparar(`${nome}, de volta`, true);
  }
  await p.b.sql("delete from public.cofre where conta_id = $1", [p.folga]);
  await comparar("sem cofre", false);
});

test("a cessão pede a trava das trocas e as linhas sem esperar (conferido no texto da função)", async () => {
  const p = await palco();
  const [{ r }] = await p.b.sql("select public.rvz_ceder_dormindo($1, $2, now(), true) r", [p.mini.pc, p.cheia]);
  assert.equal(r, true, "livre, cede");
  // a trava é por sessão do banco, e o PGlite tem uma só: aqui se confere que a função a pede sem esperar e só com doador
  const [{ corpo }] = await p.b.sql("select prosrc corpo from pg_proc where proname = 'rvz_ceder_dormindo'");
  assert.match(corpo, /for update of a, q skip locked/);
  assert.match(corpo, /if not pg_try_advisory_xact_lock\(778801\) then return null/);
  assert.match(corpo, /if v_vistos < v_doadores then return null/);
});

test("desligada, a nuvem decide igual à de antes da 0076, com o mesmo palco", async () => {
  const foto = async (ate) => {
    const b = await banco({ ate });
    await b.config("auto", true);
    const mini = await b.computador("mini");
    const note = await b.computador("note");
    const vps = await b.computador("vps");
    await b.sql("update public.computadores set ligado_desde = now() - interval '3 hours'");
    const nomes = new Map([[mini.pc, "mini"], [note.pc, "note"], [vps.pc, "vps"]]);
    const contas = {};
    for (const [email, pct] of [["cheia", 100], ["folga", 5], ["boa", 1], ["cheia2", 100]]) {
      contas[email] = await b.conta(mini, `${email}@exemplo.com`, pct);
      nomes.set(contas[email], email);
    }
    await b.sql("delete from public.posse");
    await usar(b, mini, contas.cheia);
    await usar(b, note, contas.folga);
    await usar(b, vps, contas.boa);
    await sessao(b, mini, 2, [contas.cheia]);
    await sessao(b, vps, 5, [contas.boa]);
    await dormir(b, note, contas.folga, 20);
    const passos = [];
    const olhar = async (nome) => {
      const atr = await b.sql("select computador_id, conta_id, motivo, versao from public.atribuicao order by computador_id");
      const ev = await b.sql("select tipo, texto from public.eventos order by id");
      passos.push({ nome, ev, atr: atr.map((a) => [nomes.get(a.computador_id), nomes.get(a.conta_id) ?? null, a.motivo, Number(a.versao)]).sort() });
    };
    await b.rpc(mini, "agente_limite", { p_conta: contas.cheia, p_sessao: null });
    await olhar("limite, sem doador ligado");
    await b.sql("delete from public.sessoes where computador_id = $1", [vps.pc]);
    for (const min of [25, 15, 5]) {
      await b.sql("insert into public.uso_historico (conta_id, em, p5, p7) values ($1, now() - $2::interval, 1, 17)", [contas.boa, `${min} minutes`]);
    }
    await b.sql("select public.decidir()");
    await olhar("o ligado e parado cede");
    await b.sql("update public.computadores set visto_em = now() where id = $1", [note.pc]);
    await b.rpc(note, "agente_ola", { p_versao: "0.31.0", p_conta_local: "folga@exemplo.com" });
    await b.sql("select public.decidir()");
    await olhar("o que dormia voltou");
    return passos;
  };
  assert.deepEqual(await foto(null), await foto("0075"));
});
