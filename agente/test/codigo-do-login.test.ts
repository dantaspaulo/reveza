// O código do login colado no painel (0.34.5): cifrado para o computador que abriu aquele login, e nunca no que se guarda da saída.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { CodigoDoLogin, ROTULO } from "../src/codigo-do-login.js";
import { cifrarComoOPainel as cifrar, montar } from "./falsos.js";

const CODIGO = "AbCdEf123456_xyz-789#estado-Qw9876543210";
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");

describe("CodigoDoLogin", () => {
  test("o cifrado para este login abre; o de outro login, o estragado e o de um ponto fora da curva, não", async () => {
    const a = new CodigoDoLogin("a1");
    const outro = new CodigoDoLogin("a1");
    const env = await cifrar(a.chave, "a1", CODIGO);
    assert.ok(!env.includes(CODIGO.slice(0, 10)));
    assert.equal(a.abrir(` ${env}\n`), CODIGO);
    assert.equal(outro.abrir(env), null, "a chave é de cada login");
    assert.equal(a.abrir(await cifrar(a.chave, "b2", CODIGO)), null, "cifrado com o número de outro login");
    const p = env.split(".");
    const trocar = (i: number, v: string) => p.map((x, j) => (j === i ? v : x)).join(".");
    const mudado = Buffer.from(p[3]!, "base64url");
    mudado[0]! ^= 1;
    for (const ruim of [
      trocar(3, b64(mudado)),
      trocar(3, ""),
      trocar(3, b64(Buffer.alloc(8))),
      trocar(2, ""),
      trocar(1, b64(Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]))),
      trocar(1, ""),
      `${ROTULO}.`,
      `${ROTULO}.x`,
    ]) {
      assert.equal(a.abrir(ruim), null, ruim.slice(0, 60));
    }
  });

  test("o código aberto, de um painel ou terminal que não cifra, passa como veio", () => {
    assert.equal(new CodigoDoLogin("a1").abrir(`  ${CODIGO} `), CODIGO);
    assert.equal(new CodigoDoLogin("a1").abrir(""), "");
  });

  test("limpar: o código sai inteiro, em pedaço, dentro de um endereço e com cor no meio; o resto da linha fica", () => {
    const c = new CodigoDoLogin("a1");
    assert.equal(c.limpar(`antes ${CODIGO}`), `antes ${CODIGO}`, "o que não se colou não some");
    c.abrir(CODIGO);
    c.abrir("4/0AbC-dEf_123456");
    const [codigo, estado] = CODIGO.split("#") as [string, string];
    assert.equal(c.limpar(`erro em ${CODIGO}.`), "erro em ….");
    assert.equal(c.limpar(`código ${codigo} recusado`), "código … recusado");
    assert.equal(c.limpar(`estado ${estado}`), "estado …");
    assert.equal(c.limpar("GET /token?code=4%2F0AbC-dEf_123456&x=1"), "GET /token?code=…&x=1");
    assert.equal(c.limpar("code=4%2f0AbC-dEf_123456, ou só 0AbC-dEf_123456"), "code=4%2f…, ou só …");
    assert.equal(c.limpar(`\x1b[31m${codigo}\x1b[0m#${estado}`), "…");
    assert.equal(c.limpar(`\x1b[1m${CODIGO.slice(0, 9)}\x1b[0m${CODIGO.slice(9)}`), "…");
    // um pedaço que começa outro não deixa o resto do maior à mostra
    const parecidos = new CodigoDoLogin("a1");
    parecidos.abrir("abcd1234#abcd1234EFGH");
    assert.equal(parecidos.limpar("estado abcd1234EFGH"), "estado …");
    // colado como aparece na barra de endereço, e o programa repete o código de verdade
    const daBarra = new CodigoDoLogin("a1");
    daBarra.abrir("https://exemplo.com/volta?code=4%2F0AbC-dEf_123456&state=x");
    assert.equal(daBarra.limpar("falhou com 4/0AbC-dEf_123456 (4%2F0AbC-dEf_123456)"), "falhou com … (…)");
    daBarra.abrir("50%-desconto");
    assert.equal(daBarra.limpar("era 50%-desconto"), "era …", "o que não é endereço válido também se lembra");
    // o que é curto demais para ser um código (colado por engano) não estraga as mensagens seguintes
    const engano = new CodigoDoLogin("a1");
    engano.abrir("a");
    assert.equal(engano.limpar("exchange failed, try again"), "exchange failed, try again");
    // o pedaço curto não leva embora palavra comum da mensagem
    const curto = new CodigoDoLogin("a1");
    curto.abrir("login#ok");
    assert.equal(curto.limpar("o login não terminou: ok"), "o login não terminou: ok");
  });
});

describe("o código no login do Claude", () => {
  let m: Awaited<ReturnType<typeof montar>>;
  afterEach(() => m?.limpar());
  const abrir = async () => {
    const l = m.agente.logins.iniciar("b@exemplo.com");
    return { l, proc: m.cli.logins[m.cli.logins.length - 1]!.proc };
  };

  test("pelo painel: a resposta do Entrar traz a chave, e o cifrado chega aberto só ao programa do login", async () => {
    m = await montar();
    const pedido = m.agente.executar({ id: 1, acao: "conectar", corpo: { email: "b@exemplo.com" } });
    const proc = m.cli.logins[m.cli.logins.length - 1]!.proc;
    proc.emitir("If the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&state=y");
    const { login_id, chave_codigo } = (await pedido).corpo as { login_id: string; chave_codigo: string };
    const env = await cifrar(chave_codigo, login_id, CODIGO);
    const p = m.agente.executar({ id: 2, acao: "codigo_login", corpo: { login_id, codigo: env } });
    proc.emitir(`Paste code here if prompted > Invalid code ${CODIGO}`);
    const r = await p;
    assert.deepEqual(proc.escrito, [`${CODIGO}\n`]);
    assert.deepEqual(r, { status: 200, corpo: { ok: true, resposta: "Invalid code …" } });
    // recusado: a pessoa cola outro, que vai com outra chave efêmera
    const segundo = m.agente.executar({ id: 3, acao: "codigo_login", corpo: { login_id, codigo: await cifrar(chave_codigo, login_id, "outroCodigo#outroEstado") } });
    proc.emitir("ok");
    await segundo;
    assert.equal(proc.escrito[1], "outroCodigo#outroEstado\n");
  });

  test("o cifrado que não abre: nada vai ao programa, a recusa diz o que fazer, e o login segue aberto", async () => {
    m = await montar();
    const { l, proc } = await abrir();
    const r = await m.agente.logins.enviarCodigo(l.id, `${ROTULO}.a.b.c`);
    assert.equal(r.ok, false);
    assert.match(r.erro ?? "", /não consegui abrir o código/);
    assert.deepEqual(proc.escrito, []);
    assert.equal(l.estado, "aguardando");
    // com o login já acabado (ou o agente religado, que tem outra chave), o motivo é esse
    proc.fim(1);
    await l.concluido;
    assert.match((await m.agente.logins.enviarCodigo(l.id, `${ROTULO}.a.b.c`)).erro ?? "", /já terminou/);
  });

  test("o que a nuvem não consegue mais conferir, o computador confere: uma linha só, e o código do e-mail não vai ao login", async () => {
    m = await montar();
    const { l, proc } = await abrir();
    const r = m.agente.logins.codigo(l.id, await cifrar(l.codigo.chave, l.id, "123 456"));
    assert.match(r.erro ?? "", /código de verificação do e-mail/);
    assert.match(m.agente.logins.codigo(l.id, await cifrar(l.codigo.chave, l.id, "abc\ndef")).erro ?? "", /uma linha só/);
    assert.match(m.agente.logins.codigo(l.id, await cifrar(l.codigo.chave, l.id, " ")).erro ?? "", /código vazio/);
    assert.deepEqual(proc.escrito, []);
  });

  test("o login que falha não guarda o código repetido na saída: nem na mensagem, nem na ponte, nem numa linha comprida", async () => {
    m = await montar();
    const comprido = `${"a1B2".repeat(90)}#${"z9".repeat(20)}`;
    for (const [colado, linha] of [
      [CODIGO, `Couldn't log in with ${CODIGO}`],
      [CODIGO, `Couldn't log in with ${CODIGO.split("#")[0]}`],
      [comprido, `Couldn't log in with ${comprido}`],
    ] as const) {
      const { l, proc } = await abrir();
      assert.deepEqual(m.agente.logins.codigo(l.id, colado), { ok: true });
      proc.emitir(linha);
      proc.fim(1);
      await l.concluido;
      assert.equal(l.estado, "erro");
      assert.match(l.mensagem, /não terminou\. Couldn't log in with …/);
      const visto = JSON.stringify([l.saida, m.agente.logins.publico()]);
      for (const p of colado.split("#")) assert.ok(!visto.includes(p.slice(0, 40)), "sobrou pedaço do código");
    }
  });
});
