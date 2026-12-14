// 0.28.0: a mesma conta em dois computadores, cada um com o próprio login dela (0067 e 0068).
// A = segura o login comum da conta; B = tem o login próprio dela; C = terceiro, sem nada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banco } from './apoio.mjs';

const CIFRADO = Buffer.alloc(48, 7).toString('base64');
const NONCE = Buffer.alloc(12, 9).toString('base64');

async function preparar() {
  const b = await banco();
  const admin = { id: await b.usuario('admin', 'admin@exemplo.com'), aal: 'aal2' };
  const A = await b.computador('mini');
  const B = await b.computador('air');
  const C = await b.computador('vps');
  await b.config('auto', true);
  await b.config('modo', 'limiar');
  await b.config('troca', 95);
  const X = await b.conta(A, 'max@exemplo.com', 5);
  const Y = await b.conta(A, 'folga@exemplo.com', 5);
  const Z = await b.conta(A, 'outra@exemplo.com', 5);
  return { b, admin, A, B, C, X, Y, Z };
}

const trocar = (b, admin, pc, conta) => b.rpc(admin, 'painel_trocar_agora', { p_computador: pc.pc, p_conta: conta });
const gravarProprio = (b, pc, conta, anterior = 0) => b.rpc(pc, 'agente_gravar_login_proprio', {
  p_conta: conta, p_cifrado: CIFRADO, p_nonce: NONCE, p_versao_anterior: anterior,
  p_expira_em: new Date(Date.now() + 8 * 3600e3).toISOString(),
});
const linhas = (b, conta) => b.sql(
  "select computador_id, login_proprio, teto_manual from public.atribuicao where conta_id = $1 order by login_proprio", [conta]);

test('N1: sem login próprio, a conta em uso em outro computador segue recusada e o painel ganha a dica de entrar', async () => {
  const { b, admin, A, B, C, X } = await preparar();
  assert.equal((await trocar(b, admin, A, X)).ok, true);
  for (const pc of [B, C]) {
    const r = await trocar(b, admin, pc, X);
    assert.equal(r.ok, false);
    assert.equal(r.erro, 'a conta está em uso em outro computador', 'o texto de antes (o painel velho reconhece)');
    assert.equal(r.entrar_aqui, true, 'o painel novo oferece o Entrar neste computador');
    assert.notEqual(await b.atribuida(pc), X);
  }
  assert.equal(await b.atribuida(A), X, 'o primeiro não mudou');
});

test('N2: com login próprio válido, a escolha à mão põe a conta nos dois e a decisão não desfaz', async () => {
  const { b, admin, A, B, X } = await preparar();
  assert.equal((await trocar(b, admin, A, X)).ok, true);
  const g = await gravarProprio(b, B, X);
  assert.equal(g.ok, true, g.erro);
  const r = await trocar(b, admin, B, X);
  assert.equal(r.ok, true, r.erro);
  const l = await linhas(b, X);
  assert.equal(l.length, 2);
  assert.deepEqual(l.map((x) => [x.computador_id, x.login_proprio]), [[A.pc, false], [B.pc, true]]);
  assert.equal(l[1].teto_manual, true, 'a escolha à mão de B ganha a marca da 0.27.0');
  const [aud] = await b.sql("select detalhes from public.auditoria where acao='trocar' order by em desc limit 1");
  assert.equal(aud.detalhes.login_proprio, true);
  await b.sql("update public.atribuicao set decidido_em = now() - interval '1 hour'");
  await b.sql('select public.decidir()');
  assert.equal(await b.atribuida(A), X);
  assert.equal(await b.atribuida(B), X);
  const [{ n }] = await b.sql("select count(*)::int n from public.contas where id = $1 and precisa_login", [X]);
  assert.equal(n, 0);
});

test('N3/N4: com o login próprio, B usa o próprio mesmo sozinho; o login comum segue livre só para a escolha à mão', async () => {
  const { b, admin, A, B, C, X } = await preparar();
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await trocar(b, admin, B, X)).ok, true);
  assert.deepEqual((await linhas(b, X)).map((x) => [x.computador_id, x.login_proprio]), [[B.pc, true]]);
  assert.equal((await trocar(b, admin, A, X)).ok, true, 'A pega o login comum, que ninguém segura');
  const r = await trocar(b, admin, C, X);
  assert.equal(r.ok, false, 'C sem login próprio: o comum já está com A');
  assert.equal(r.entrar_aqui, true);
});

test('N5: o rodízio nunca compartilha (rvz_atribuir, candidatas, decidir, cessão, API e a adoção do olá)', async () => {
  const { b, admin, A, B, C, X } = await preparar();
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await trocar(b, admin, B, X)).ok, true);
  // só B (com o próprio) usa X: nada automático põe X em outro
  await b.sql("select public.rvz_atribuir($1, $2, 'teste')", [C.pc, X]);
  assert.notEqual(await b.atribuida(C), X);
  const cands = await b.sql("select conta_id from public.rvz_candidatas($1, 'preferencia', 'claude')", [C.pc]);
  assert.ok(!cands.some((c) => c.conta_id === X));
  // C também com login próprio: o automático segue sem compartilhar
  assert.equal((await gravarProprio(b, C, X)).ok, true);
  await b.sql("select public.rvz_atribuir($1, $2, 'teste')", [C.pc, X]);
  assert.notEqual(await b.atribuida(C), X, 'nem com login próprio o automático compartilha');
  await b.sql("update public.atribuicao set decidido_em = now() - interval '1 hour'");
  await b.sql('select public.decidir()');
  const [{ n }] = await b.sql('select count(*)::int n from public.atribuicao where conta_id = $1', [X]);
  assert.equal(n, 1);
  // a API segue recusando conta em uso em outro computador
  const api = await b.rpc('servico', 'api_trocar', { p_user: admin.id, p_computador: A.pc, p_conta: X });
  assert.equal(api.ok, false);
  // olá do computador novo com a conta local X: não adota conta que já está em uso
  const D = await b.computador('novo');
  await b.rpc(D, 'agente_ola', { p_versao: '0.28.0', p_conta_local: 'max@exemplo.com' });
  assert.notEqual(await b.atribuida(D), X);
});

// O palco da cessão (conta-parada-cede.test.mjs): o mini bateu o limite na "cheia", a VPS está parada há horas na
// "boa", a "meio" está cheia e sem dono. Sem nada a mais, a VPS cede a "boa" ao mini.
async function palcoCessao(compartilhada) {
  const b = await banco();
  const admin = { id: await b.usuario('admin', 'admin@exemplo.com'), aal: 'aal2' };
  await b.config('auto', true);
  await b.config('modo', 'limiar');
  const mini = await b.computador('mini');
  const vps = await b.computador('vps');
  const air = await b.computador('air');
  for (const pc of [mini, vps, air]) {
    await b.sql("update public.computadores set ligado_desde = now() - interval '3 hours' where id = $1", [pc.pc]);
  }
  const cheia = await b.conta(mini, 'cheia@exemplo.com', 100);
  const boa = await b.conta(mini, 'boa@exemplo.com', 0);
  await b.conta(mini, 'meio@exemplo.com', 100);
  await b.sql('delete from public.posse');
  const usar = (pc, conta) => b.sql(`insert into public.atribuicao (computador_id, conta_id, motivo, decidido_em)
     values ($1, $2, 'chegou a 99%', now() - interval '1 hour')
     on conflict (computador_id, provedor) do update set conta_id = excluded.conta_id, decidido_em = excluded.decidido_em`,
  [pc.pc, conta]);
  await usar(mini, cheia);
  await usar(vps, boa);
  for (const [i, p5] of [0, 0, 0].entries()) {
    await b.sql("insert into public.uso_historico (conta_id, em, p5, p7) values ($1, now() - $2::interval, $3, 17)",
      [boa, `${25 - i * 10} minutes`, p5]);
  }
  await b.sql(`insert into public.sessoes (id, computador_id, inicio, fim, contas)
     values (gen_random_uuid()::text, $1, now() - interval '2 hours', now() - interval '2 minutes', $2::uuid[])`, [mini.pc, [cheia]]);
  if (compartilhada) {
    assert.equal((await gravarProprio(b, air, boa)).ok, true);
    assert.equal((await trocar(b, admin, air, boa)).ok, true, 'o AIR usa a boa junto, pelo login próprio');
  }
  await b.rpc(mini, 'agente_limite', { p_conta: cheia, p_sessao: null });
  return { b, mini, vps, air, boa };
}

test('N5b: a cessão nunca entrega conta que está em dois computadores', async () => {
  const sem = await palcoCessao(false);
  assert.equal(await sem.b.atribuida(sem.mini), sem.boa, 'o palco cede sem o compartilhamento');
  const com = await palcoCessao(true);
  assert.notEqual(await com.b.atribuida(com.mini), com.boa, 'com a boa em dois computadores, não cede');
  assert.equal(await com.b.atribuida(com.vps), com.boa, 'a VPS segue na boa');
  assert.equal(await com.b.atribuida(com.air), com.boa, 'o AIR segue na boa');
});

test('N6: a linha do login próprio nunca dá a posse do login comum', async () => {
  const { b, admin, A, B, C, X } = await preparar();
  assert.equal((await trocar(b, admin, A, X)).ok, true);
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await trocar(b, admin, B, X)).ok, true);
  const pegar = (pc, motivo) => b.rpc(pc, 'agente_pegar_posse', { p_conta: X, p_motivo: motivo });
  assert.equal((await pegar(A, 'uso')).ok, true, 'A segura o comum');
  await b.sql("update public.posse set expira_em = now() - interval '1 minute' where conta_id = $1", [X]);
  for (const m of ['uso', 'leitura', 'renovacao', 'login']) {
    const r = await pegar(B, m);
    assert.equal(r.ok, false, `B não pega a posse (${m}) nem com a de A vencida`);
  }
  assert.equal((await pegar(C, 'leitura')).ok, false, 'C não lê a conta que A segura');
  assert.equal((await pegar(A, 'leitura')).ok, true, 'A lê a própria conta: a linha própria de B não atrapalha');
  // A sai de X: só B (próprio) fica; C pode ler pelo login comum
  await b.sql("update public.posse set expira_em = now() - interval '1 minute' where conta_id = $1", [X]);
  await b.sql("select public.rvz_atribuir($1, null, 'teste')", [A.pc]);
  assert.equal((await pegar(C, 'leitura')).ok, true);
});

test('N7: o uso relatado por quem tem o login próprio conta, sem posse; quem não tem nada segue fora', async () => {
  const { b, B, C, X } = await preparar();
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  const janela = (pct) => [{ conta_id: X, tipo: 'five_hour', pct, reset_em: new Date(Date.now() + 3600e3).toISOString() }];
  assert.equal((await b.rpc(B, 'agente_relatar_uso', { p_janelas: janela(42) })).gravadas, 1);
  assert.equal((await b.rpc(C, 'agente_relatar_uso', { p_janelas: janela(77) })).gravadas, 0);
  const [j] = await b.sql("select pct from public.uso_janelas where conta_id = $1 and tipo = 'five_hour'", [X]);
  assert.equal(Number(j.pct), 42);
});

test('N8: o cofre próprio é só de quem grava, com versão, e nunca mexe no cofre comum', async () => {
  const { b, admin, A, B, X, Y } = await preparar();
  const [antes] = await b.sql('select versao, cifrado from public.cofre where conta_id = $1', [X]);
  assert.equal((await gravarProprio(b, B, X)).versao, 1);
  assert.equal((await gravarProprio(b, B, X, 0)).ok, false, 'versão anterior errada');
  assert.equal((await gravarProprio(b, B, X, 1)).versao, 2);
  const proprios = await b.sql('select computador_id from public.cofre_proprio where conta_id = $1', [X]);
  assert.deepEqual(proprios.map((p) => p.computador_id), [B.pc], 'só a linha de quem gravou');
  const [depois] = await b.sql('select versao, cifrado from public.cofre where conta_id = $1', [X]);
  assert.equal(depois.versao, antes.versao);
  assert.deepEqual(depois.cifrado, antes.cifrado);
  // conta em uso aqui pelo login comum (posse viva): não vira própria por baixo (sem a posse, N18)
  assert.equal((await trocar(b, admin, A, Y)).ok, true);
  assert.equal((await b.rpc(A, 'agente_pegar_posse', { p_conta: Y, p_motivo: 'uso' })).ok, true);
  assert.equal((await gravarProprio(b, A, Y)).ok, false);
  // membro nem anônimo leem ou gravam a tabela
  await assert.rejects(b.como('anon', 'select * from public.cofre_proprio'));
  const leitor = { id: await b.usuario('leitura', 'l@exemplo.com'), aal: 'aal2' };
  const vistos = await b.como(leitor, 'select * from public.cofre_proprio').catch(() => []);
  assert.equal(vistos.length, 0);
  await assert.rejects(gravarProprio(b, leitor, X), 'só computador grava');
});

test('N9: o login próprio que cai tira só aquele computador da conta, sem marcar a conta para todos', async () => {
  const { b, admin, A, B, X } = await preparar();
  assert.equal((await trocar(b, admin, A, X)).ok, true);
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await trocar(b, admin, B, X)).ok, true);
  const r = await b.rpc(B, 'agente_marcar_login_proprio', { p_conta: X, p_precisa: true });
  assert.equal(r.ok, true, r.erro);
  assert.notEqual(await b.atribuida(B), X, 'B saiu da conta');
  assert.equal(await b.atribuida(A), X, 'A segue');
  const [c] = await b.sql('select precisa_login from public.contas where id = $1', [X]);
  assert.equal(c.precisa_login, false);
  const t = await trocar(b, admin, B, X);
  assert.equal(t.ok, false, 'login próprio caído vale como sem login próprio');
  assert.equal(t.entrar_aqui, true);
  // o Entrar de novo grava por cima e volta a valer
  const [{ versao }] = await b.sql('select versao from public.cofre_proprio where conta_id = $1 and computador_id = $2', [X, B.pc]);
  assert.equal((await gravarProprio(b, B, X, Number(versao))).ok, true);
  assert.equal((await trocar(b, admin, B, X)).ok, true);
  // o marcar antigo, chamado por quem só tem o login próprio, não derruba a conta de todos
  const m = await b.rpc(B, 'agente_marcar_login', { p_conta: X, p_precisa: true });
  assert.equal(m.ok, true);
  const [c2] = await b.sql('select precisa_login from public.contas where id = $1', [X]);
  assert.equal(c2.precisa_login, false);
  assert.equal(await b.atribuida(A), X);
});

test('N10: o painel lê os logins próprios sem o cifrado', async () => {
  const { b, B, X } = await preparar();
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  const leitor = { id: await b.usuario('leitura', 'l2@exemplo.com'), aal: 'aal2' };
  const lista = await b.rpc(leitor, 'painel_logins_proprios');
  assert.equal(lista.length, 1);
  assert.equal(lista[0].conta_id, X);
  assert.equal(lista[0].computador_id, B.pc);
  assert.equal(lista[0].precisa_login, false);
  assert.ok(lista[0].expira_em);
  assert.equal(lista[0].cifrado, undefined);
  assert.equal(lista[0].nonce, undefined);
  await assert.rejects(b.rpc('anon', 'painel_logins_proprios'));
  await assert.rejects(b.rpc(B, 'painel_logins_proprios'), 'computador não é membro');
});

test('N11: o pedido de Entrar neste computador vai pela fila, só do administrador e só para conta que existe', async () => {
  const { b, admin, B, X } = await preparar();
  const r = await b.rpc(admin, 'painel_comando', { p_computador: B.pc, p_acao: 'entrar_proprio',
    p_corpo: { conta_id: X, email: 'max@exemplo.com' } });
  assert.equal(r.ok, true);
  const [cmd] = await b.sql('select acao, corpo from public.comandos where id = $1', [r.id]);
  assert.equal(cmd.acao, 'entrar_proprio');
  await assert.rejects(b.rpc(admin, 'painel_comando', { p_computador: B.pc, p_acao: 'entrar_proprio',
    p_corpo: { conta_id: '00000000-0000-0000-0000-000000000000', email: 'max@exemplo.com' } }));
  await assert.rejects(b.rpc(admin, 'painel_comando', { p_computador: B.pc, p_acao: 'entrar_proprio',
    p_corpo: { conta_id: X, email: 'outra@exemplo.com' } }), 'e-mail que não é o da conta');
  const leitor = { id: await b.usuario('leitura', 'l3@exemplo.com'), aal: 'aal2' };
  await assert.rejects(b.rpc(leitor, 'painel_comando', { p_computador: B.pc, p_acao: 'entrar_proprio',
    p_corpo: { conta_id: X, email: 'max@exemplo.com' } }));
});

test('N12: reaplicar 0067 e 0068 preserva o cofre próprio e as linhas; o índice segue segurando o login comum', async () => {
  const { b, admin, A, B, X } = await preparar();
  assert.equal((await trocar(b, admin, A, X)).ok, true);
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await trocar(b, admin, B, X)).ok, true);
  await b.migrarDe('0067');
  assert.deepEqual((await linhas(b, X)).map((x) => [x.computador_id, x.login_proprio]), [[A.pc, false], [B.pc, true]]);
  const [{ n }] = await b.sql('select count(*)::int n from public.cofre_proprio');
  assert.equal(n, 1);
  // duas linhas do login comum da mesma conta: o banco recusa
  const C = await b.computador('vps');
  await assert.rejects(b.sql("insert into public.atribuicao (computador_id, provedor, conta_id, motivo) values ($1, 'claude', $2, 'x')", [C.pc, X]));
  // a marca não se põe à mão sem o login próprio
  const D = await b.computador('d');
  await b.sql("insert into public.atribuicao (computador_id, provedor, conta_id, motivo) values ($1, 'claude', null, 'x')", [D.pc]);
  await assert.rejects(b.sql("update public.atribuicao set conta_id = $2, login_proprio = true where computador_id = $1", [D.pc, X]));
});

test('N13: o Entrar de novo do login comum segue funcionando com a conta também em outro computador pelo próprio', async () => {
  const { b, admin, A, B, X } = await preparar();
  assert.equal((await trocar(b, admin, A, X)).ok, true);
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await trocar(b, admin, B, X)).ok, true);
  const reg = (pc) => b.rpc(pc, 'agente_registrar_conta', {
    p_email: 'max@exemplo.com', p_organizacao: 'Org', p_plano: 'max', p_nivel: '5x', p_cifrado: CIFRADO, p_nonce: NONCE,
  });
  assert.equal((await reg(A)).ok, true, 'A (login comum) entra de novo');
  const rb = await reg(B);
  assert.equal(rb.ok, false, 'B (login próprio) nunca grava no cofre comum');
});

// Revisão do desenho (conselheiro, 14/12): a existência da linha em cofre_proprio decide qual login o computador usa
// para a conta; o precisa_login dela só diz se dá para usar. Caída, a linha continua mandando.
const marcarProprio = (b, pc, conta, precisa) => b.rpc(pc, 'agente_marcar_login_proprio', { p_conta: conta, p_precisa: precisa });
const pausar = (b, ...contas) => b.sql('update public.contas set pausada = true where id = any($1::uuid[])', [contas]);

test('N14: com o login próprio caído, a linha segue mandando: nem posse do comum nem gravação no cofre comum', async () => {
  const { b, B, X } = await preparar();
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await marcarProprio(b, B, X, true)).ok, true);
  const [antes] = await b.sql('select versao from public.cofre where conta_id = $1', [X]);
  for (const m of ['uso', 'leitura', 'renovacao', 'login']) {
    const r = await b.rpc(B, 'agente_pegar_posse', { p_conta: X, p_motivo: m });
    assert.equal(r.ok, false, `B não pega a posse (${m}) com o próprio caído`);
  }
  const rb = await b.rpc(B, 'agente_registrar_conta', {
    p_email: 'max@exemplo.com', p_organizacao: 'Org', p_plano: 'max', p_nivel: '5x', p_cifrado: CIFRADO, p_nonce: NONCE,
  });
  assert.equal(rb.ok, false, 'B nunca grava no cofre comum, nem com o próprio caído');
  const [depois] = await b.sql('select versao from public.cofre where conta_id = $1', [X]);
  assert.equal(depois.versao, antes.versao);
});

test('N15: login próprio caído e a conta livre: a decisão não dá a conta a quem não tem login nela (sem vai e vem)', async () => {
  const { b, A, B, X, Y, Z } = await preparar();
  await pausar(b, Y, Z);
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await marcarProprio(b, B, X, true)).ok, true);
  assert.notEqual(await b.atribuida(B), X, 'o marcar decide na hora sem devolver X a B');
  await b.sql('select public.decidir($1)', [B.pc]);
  assert.notEqual(await b.atribuida(B), X);
  const cands = await b.sql("select conta_id from public.rvz_candidatas($1, 'preferencia', 'claude')", [B.pc]);
  assert.ok(!cands.some((c) => c.conta_id === X), 'X fora das candidatas de B');
  const soc = await b.sql("select conta_id from public.rvz_socorro($1, 100, 'claude')", [B.pc]);
  assert.ok(!soc.some((c) => c.conta_id === X), 'X fora do socorro de B');
  const candsA = await b.sql("select conta_id from public.rvz_candidatas($1, 'preferencia', 'claude')", [A.pc]);
  assert.ok(candsA.some((c) => c.conta_id === X), 'para A (sem linha própria), X segue candidata pelo login comum');
});

test('N16: o login comum que cai não tira quem usa o login próprio válido, e a escolha à mão segue valendo para ele', async () => {
  const { b, admin, A, B, X, Y, Z } = await preparar();
  // uma quarta conta: com três computadores, Y e Z podem acabar as duas em uso depois do decidir
  const W = await b.conta(A, 'quarta@exemplo.com', 5);
  assert.equal((await trocar(b, admin, A, X)).ok, true);
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await trocar(b, admin, B, X)).ok, true);
  const m = await b.rpc(A, 'agente_marcar_login', { p_conta: X, p_precisa: true });
  assert.equal(m.ok, true);
  const [c] = await b.sql('select precisa_login from public.contas where id = $1', [X]);
  assert.equal(c.precisa_login, true, 'o comum caiu');
  await b.sql("update public.atribuicao set decidido_em = now() - interval '1 hour'");
  await b.sql('select public.decidir()');
  assert.notEqual(await b.atribuida(A), X, 'A, sem login, sai');
  assert.equal(await b.atribuida(B), X, 'B segue pelo próprio');
  const emUso = (await b.sql('select conta_id from public.atribuicao where conta_id is not null')).map((l) => l.conta_id);
  const livre = [Y, Z, W].find((c) => !emUso.includes(c));
  assert.ok(livre, 'sobra uma conta livre');
  const r1 = await trocar(b, admin, B, livre);
  assert.equal(r1.ok, true, `B sai de X à mão: ${r1.erro}`);
  const r = await trocar(b, admin, B, X);
  assert.equal(r.ok, true, `B volta a X à mão: ${r.erro}`);
  const r2 = await trocar(b, admin, A, X);
  assert.equal(r2.ok, false, 'A, só com o comum caído, segue sem poder');
});

test('N17: conta com a linha própria deste computador nunca vira conta de projeto dele', async () => {
  const { b, admin, B, X } = await preparar();
  const e = await b.rpc(admin, 'painel_empresa', { p_id: null, p_campos: { nome: 'Alfa' } });
  assert.equal(e.ok, true);
  await b.rpc(admin, 'painel_conta_empresas', { p_conta: X, p_lista: [e.id] });
  await b.rpc(admin, 'painel_empresa', { p_id: e.id, p_campos: { separar: true } });
  const cands = () => b.sql('select conta_id from public.rvz_candidatas_trilha($1, $2, 100, false)', [B.pc, e.id]);
  assert.ok((await cands()).some((c) => c.conta_id === X), 'sem a linha própria, X serve ao projeto em B');
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.ok(!(await cands()).some((c) => c.conta_id === X), 'com a linha própria, não');
  await b.sql("select public.rvz_atribuir_trilha($1, $2, $3, 'teste')", [B.pc, e.id, X]);
  const t = await b.sql('select conta_id from public.atribuicao_trilhas where computador_id = $1', [B.pc]);
  assert.ok(!t.some((x) => x.conta_id === X), 'nem atribuída direto');
});

test('N18: a primeira gravação do próprio com a linha comum sem posse vira própria; com a posse do comum, recusa', async () => {
  const { b, admin, B, X } = await preparar();
  assert.equal((await trocar(b, admin, B, X)).ok, true, 'B pega X pelo comum (ninguém segura)');
  assert.equal((await b.rpc(B, 'agente_pegar_posse', { p_conta: X, p_motivo: 'uso' })).ok, true);
  assert.equal((await gravarProprio(b, B, X)).ok, false, 'B usa X pelo comum agora: não vira própria por baixo');
  await b.sql("update public.posse set expira_em = now() - interval '1 minute' where conta_id = $1", [X]);
  const g = await gravarProprio(b, B, X);
  assert.equal(g.ok, true, g.erro);
  assert.deepEqual((await linhas(b, X)).map((x) => [x.computador_id, x.login_proprio]), [[B.pc, true]],
    'a linha de B passa a ser do login próprio');
});

test('N19: o login de outra organização (mesmo e-mail) não entra como próprio', async () => {
  const { b, admin, A, B } = await preparar();
  const ORG1 = '00000000-0000-4000-8000-000000000001';
  const ORG2 = '00000000-0000-4000-8000-000000000002';
  const W = await b.conta(A, 'org@exemplo.com', 5, {}, { organizacaoId: ORG1, accountUuid: 'acc-1' });
  const r = await b.rpc(admin, 'painel_comando', { p_computador: B.pc, p_acao: 'entrar_proprio',
    p_corpo: { conta_id: W, email: 'org@exemplo.com', organizacao_id: ORG2 } });
  const [cmd] = await b.sql('select corpo from public.comandos where id = $1', [r.id]);
  assert.equal(cmd.corpo.organizacao_id, ORG1, 'a nuvem põe a organização da conta no pedido (o painel não escolhe)');
  const grava = (org) => b.rpc(B, 'agente_gravar_login_proprio', {
    p_conta: W, p_cifrado: CIFRADO, p_nonce: NONCE, p_versao_anterior: 0, p_expira_em: null, p_organizacao_id: org,
  });
  assert.equal((await grava(ORG2)).ok, false, 'outra organização');
  const ok = await grava(ORG1);
  assert.equal(ok.ok, true, ok.erro);
});

test('N20: login próprio caído: a escolha à mão pede o Entrar de novo; a API não usa a linha própria', async () => {
  const { b, admin, B, X } = await preparar();
  assert.equal((await gravarProprio(b, B, X)).ok, true);
  assert.equal((await marcarProprio(b, B, X, true)).ok, true);
  const r = await trocar(b, admin, B, X);
  assert.equal(r.ok, false);
  assert.equal(r.erro, 'o login próprio deste computador caiu: entre de novo nele');
  assert.equal(r.entrar_aqui, true);
  const api = await b.rpc('servico', 'api_trocar', { p_user: admin.id, p_computador: B.pc, p_conta: X });
  assert.equal(api.ok, false, 'a API também não põe X em B sem login');
  assert.notEqual(await b.atribuida(B), X);
});
