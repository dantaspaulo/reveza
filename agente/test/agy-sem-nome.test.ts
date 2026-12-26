// 0.33.8: Entrar de novo na conta do agy que está aqui sem nome, e a cópia do login que não se sabe de quem é.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { ARQUIVO_TOKEN_AGY } from "../src/credenciais/agy.js";
import { oauthDe, type Blob } from "../src/credenciais/blob.js";
import { provedorDe } from "../src/estado.js";
import type { LoginAgy } from "../src/logins-agy.js";
import { A, ativo, B, cena, conta, contaDe, contasDe, copias, cred, e, emUso, falhar, gravou, login, m, minutos, naConta, naNuvem, noCofre, preparar, proc, religar, tokenEm, tr, trocarPara, Z } from "./mundo-agy.js";

describe("Entrar de novo numa conta que está aqui sem nome (chegou do cofre até a 0.33.5)", () => {
  /** A B fica sem nome aqui; a nuvem sabe qual é. */
  async function semNome(quais = [A, B]) {
    await preparar({ quais });
    const c = contaDe(B)!;
    Object.assign(c, { email: "", precisaLogin: true, erro: "sem login guardado" });
    return c;
  }
  /** O clique no painel, que manda a conta e o e-mail dela. */
  const pedir = (corpo: Record<string, unknown>, acao = "entrar_de_novo_agy") => m.agente.executar({ id: 1, acao, corpo });
  const abertos = () => [...m.agente.loginsAgy.mapa.values()].filter((l) => l.estado === "aguardando").length;
  /** O login que o painel pediu chega ao arquivo. */
  async function chegou(b: Blob, antes?: () => void) {
    const l = [...m.agente.loginsAgy.mapa.values()].at(-1)!;
    gravou(b);
    antes?.();
    proc.fim(0);
    await l.concluido;
    await m.agente.esperar();
    return l;
  }

  for (const pedeLogin of [true, false])
    for (const diz of [B, null])
      test(`${pedeLogin ? "pedindo login" : "sem pedir login"}, e ${diz ? "o arquivo" : "só o /usage"} diz o e-mail: o login entra nela, com o nome`, async () => {
        const c = await semNome();
        if (!pedeLogin) Object.assign(c, { precisaLogin: false, erro: null });
        const r = await pedir({ email: B, conta_id: naNuvem(B) });
        assert.equal(r.status, 200, JSON.stringify(r.corpo));
        if (!diz) cena.noUso = () => ({ email: tokenEm(ativo()) === "B5" ? B : null });
        await chegou(login("B5", diz, 2));
        cena.noUso = null;
        assert.deepEqual(
          { nome: c.email, contas: Object.keys(e().contas).length, pedeLogin: c.precisaLogin, pasta: naConta(B), cofre: noCofre(B), emUso: emUso(), ativo: tokenEm(ativo()) },
          { nome: B, contas: 2, pedeLogin: false, pasta: "B5", cofre: "B5", emUso: A, ativo: "A1" },
        );
        gravou(login("Z1", Z));
        await minutos(1);
        assert.equal(emUso(), Z, "e quem entra à mão numa conta desconhecida volta a ter dono");
      });

  test("ninguém diz de quem é o login que chegou: a palavra do pedido não basta, e ela segue sem nome, com o que tinha", async () => {
    const c = await semNome();
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    await chegou(login("Z1", null, 2));
    assert.deepEqual({ nome: c.email, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), cofre: noCofre(B), ativo: tokenEm(ativo()) }, { nome: "", pasta: "B1", cofre: "B1", ativo: "A1" });
    assert.equal(tokenEm(path.join(contasDe("").find((x) => x !== c)!.pasta, ARQUIVO_TOKEN_AGY)), "Z1", "ele entra como uma conta à parte");
  });

  test("só o /usage diz que o login é de outra conta: ela entra como nova, e a sem nome segue como estava", async () => {
    const c = await semNome();
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    cena.noUso = () => ({ email: tokenEm(ativo()) === "Z1" ? Z : null });
    await chegou(login("Z1", null, 2));
    cena.noUso = null;
    assert.deepEqual({ nome: c.email, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), z: naConta(Z), cofreB: noCofre(B), cofreZ: noCofre(Z) }, { nome: "", pasta: "B1", z: "Z1", cofreB: "B1", cofreZ: "Z1" });
  });

  for (const naNuvemTambem of [true, false])
    test(`a pessoa já a conectou de novo, e há duas daqui para a mesma conta${naNuvemTambem ? "" : " (a nova ainda fora da nuvem)"}: o login entra na que tem nome`, async () => {
      const c = await semNome();
      const nova = tr().registrar({ accountUuid: null, email: B, orgUuid: null, org: null, orgTipo: null, tier: null }, tr().novaPasta(), null);
      if (naNuvemTambem) e().contas[nova]!.contaId = naNuvem(B);
      const r = await pedir({ email: B, conta_id: naNuvem(B) });
      assert.equal(r.status, 200, JSON.stringify(r.corpo));
      await chegou(login("B5", B, 2));
      assert.deepEqual({ nome: c.email, pasta: naConta(B), contas: Object.keys(e().contas).length }, { nome: "", pasta: "B5", contas: 3 });
    });

  test("com o e-mail de outra conta do agy daqui: recusa, e nada muda", async () => {
    const c = await semNome();
    const r = await pedir({ email: A.toUpperCase(), conta_id: naNuvem(B) });
    assert.equal(r.status, 409);
    assert.match(String((r.corpo as { erro?: string }).erro), /a@conta\.exemplo já é o e-mail de outra conta do agy/);
    assert.deepEqual({ nome: c.email, abertos: abertos(), ativo: tokenEm(ativo()), pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)) }, { nome: "", abertos: 0, ativo: "A1", pasta: "B1" });
  });

  test("o mesmo e-mail numa conta do Claude daqui não atrapalha", async () => {
    const c = await semNome();
    const id = m.agente.trocador.registrar({ accountUuid: "u-b", email: B, orgUuid: "o-b", org: null, orgTipo: null, tier: null }, m.agente.trocador.novaPasta(), null);
    e().contas[id]!.contaId = "22222222-2222-4222-8222-222222222222";
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    await chegou(login("B5", B, 2));
    assert.deepEqual({ nome: c.email, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), doClaude: e().contas[id]!.pasta !== c.pasta }, { nome: B, pasta: "B5", doClaude: true });
  });

  for (const [como, acaba] of [
    ["a pessoa cancelou", async (l: LoginAgy) => void (m.agente.loginsAgy.cancelar(l.id), await l.concluido)],
    ["a pessoa entrou em outra conta", async () => void (await chegou(login("Z1", Z)))],
    ["o login não terminou", async (l: LoginAgy) => void (proc.fim(1), await l.concluido)],
  ] as const)
    test(`${como}: ela segue sem nome, com o login que tinha`, async () => {
      const c = await semNome();
      assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
      await acaba([...m.agente.loginsAgy.mapa.values()].at(-1)!);
      await m.agente.esperar();
      assert.deepEqual({ nome: c.email, contas: Object.keys(e().contas).length, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), ativo: tokenEm(ativo()) }, { nome: "", contas: 2, pasta: "B1", ativo: "A1" });
    });

  test("no meio do login, outra conta daqui ganhou esse e-mail: ele vai para ela, e não ficam duas com o mesmo nome", async () => {
    const c = await semNome();
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    const outra = tr().registrar({ accountUuid: null, email: B, orgUuid: null, org: null, orgTipo: null, tier: null }, tr().novaPasta(), null);
    await chegou(login("B5", B, 2));
    assert.deepEqual({ nome: c.email, quantas: contasDe(B).length, pasta: tokenEm(path.join(e().contas[outra]!.pasta, ARQUIVO_TOKEN_AGY)) }, { nome: "", quantas: 1, pasta: "B5" });
  });

  for (const religou of [false, true])
    test(`o login esperou o arquivo abrir${religou ? ", com o agente religado no meio" : ""}: entra nela`, async () => {
      const c = await semNome();
      assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
      let vezes = 0;
      await chegou(login("B5", B, 2), () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
      assert.equal(c.email, "", "preparo: ainda à espera");
      if (religou) for (const k of ["mapa", "aConferir", "fins"] as const) (m.agente.loginsAgy as unknown as Record<string, Map<string, unknown>>)[k]!.clear();
      await minutos(1);
      assert.deepEqual({ nome: c.email, contas: Object.keys(e().contas).length, pasta: naConta(B), cofre: noCofre(B) }, { nome: B, contas: 2, pasta: "B5", cofre: "B5" });
    });

  for (const diz of [B, null]) test(`o login esperou, e a pasta dela já tem outro mais novo: o mais novo fica${diz ? "" : ", e o que não diz de quem é ganha uma cópia"}`, async () => {
    const c = await semNome();
    Object.assign(c, { precisaLogin: false, erro: null });
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    let vezes = 0;
    await chegou(login("B5", diz, 2), () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    await cred.gravar(c.pasta, login("B7", null, 6));
    await minutos(1);
    assert.deepEqual({ contas: Object.keys(e().contas).length, pasta: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), copias: copias() }, { contas: 2, pasta: "B7", copias: diz ? [] : ["B5"] });
  });

  test("ele não diz de quem é, e a cópia não se grava: ele espera, e só sai com ela feita", async () => {
    Object.assign(await semNome(), { precisaLogin: false, erro: null });
    assert.equal((await pedir({ email: B, conta_id: naNuvem(B) })).status, 200);
    let vezes = 0;
    await chegou(login("B5", null, 2), () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    await cred.gravar(contasDe("")[0]!.pasta, login("B7", null, 6));
    const cheio = falhar("writeFileSync", (p) => p.includes(`${path.sep}copias${path.sep}`), "ENOSPC");
    const esperam = () => fs.readdirSync(path.join(m.c.base, "login-agy-guardado")).length;
    await minutos(2);
    assert.deepEqual({ copias: copias(), esperam: esperam() }, { copias: [], esperam: 1 });
    cheio.soltar();
    await minutos(1);
    assert.deepEqual({ copias: copias(), esperam: esperam() }, { copias: ["B5"], esperam: 0 });
  });

  for (const [como, preparo, corpo] of [
    ["com o número de uma conta que tem outro nome", () => undefined, () => ({ email: Z, conta_id: naNuvem(A) })],
    ["com o número de uma do Claude, também sem nome", () => {
      const doClaude = m.agente.trocador.registrar({ accountUuid: "u-c", email: null, orgUuid: "o-c", org: null, orgTipo: null, tier: null }, m.agente.trocador.novaPasta(), null);
      Object.assign(e().contas[doClaude]!, { email: "", contaId: "11111111-1111-4111-8111-111111111111" });
    }, () => ({ email: Z, conta_id: "11111111-1111-4111-8111-111111111111" })],
    ["sem número, e com uma sem nome que a nuvem ainda não conhece", () => void Object.assign(contasDe("")[0]!, { contaId: null }), () => ({ email: Z })],
  ] as const)
    test(`Conectar uma conta nova ${como}: ela entra como nova, e ninguém perde o login`, async () => {
      const c = await semNome();
      preparo();
      assert.equal((await pedir(corpo(), "conectar_agy")).status, 200);
      await chegou(login("Z1", Z, 2));
      assert.deepEqual(
        { z: naConta(Z), a: naConta(A), semNome: tokenEm(path.join(c.pasta, ARQUIVO_TOKEN_AGY)), nome: c.email, doAgy: Object.values(e().contas).filter((x) => provedorDe(x) === "agy").length },
        { z: "Z1", a: "A1", semNome: "B1", nome: "", doAgy: 3 },
      );
    });

  test("a conta que tem nome segue com o dela, seja qual for o do pedido; e sem e-mail nenhum o pedido é recusado", async () => {
    await semNome();
    assert.equal((await pedir({ email: Z, conta_id: naNuvem(A) })).status, 200);
    assert.equal([...m.agente.loginsAgy.mapa.values()].at(-1)!.email, A);
    await chegou(login("A2", A, 2));
    for (const email of [undefined, "", "sem arroba"]) assert.equal((await pedir({ email, conta_id: naNuvem(B) })).status, 400);
    assert.deepEqual({ contas: Object.keys(e().contas).length, abertos: abertos() }, { contas: 2, abertos: 0 });
  });
});

describe("duas sessões do agy sem dono, que se alternam no arquivo ativo", () => {
  /** Cada uma já saiu do arquivo uma vez, com uma cópia; as duas seguem abertas. */
  async function duas() {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    await trocarPara(B);
    gravou(login("Y1", null));
    await minutos(1);
    await trocarPara(A);
    assert.deepEqual(copias().sort(), ["X1", "Y1"], "preparo");
  }
  const renova = async (quem: string, n: number) => {
    gravou(login(`${quem}${n}`, null, 2, `r${quem}1`));
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A1", `a ${quem} saiu do arquivo`);
  };

  test("cada renovação delas não deixa outra cópia, nem depois de religar", async () => {
    await duas();
    for (let n = 2; n < 5; n++) {
      await renova("X", n);
      await renova("Y", n);
      if (n === 3) religar();
    }
    assert.deepEqual(copias().sort(), ["X1", "Y1"]);
  });

  for (const [como, estraga] of [
    ["a pessoa apagou a cópia", (arq: string) => fs.rmSync(arq)],
    ["a cópia não abre", (arq: string) => fs.writeFileSync(arq, "{")],
  ] as const)
    test(`${como} de uma delas: ela ganha outra, e as que existem ficam como estão`, async () => {
      await duas();
      const dir = path.join(m.c.base, "copias");
      const daX = fs.readdirSync(dir).map((n) => path.join(dir, n)).find((p) => tokenEm(p) === "X1")!;
      estraga(daX);
      const antes = Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), "utf8")]));
      await renova("Y", 2);
      await renova("X", 2);
      await renova("X", 3);
      const depois = Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), "utf8")]));
      const novas = Object.keys(depois).filter((n) => !(n in antes));
      assert.deepEqual(novas.map((n) => oauthDe(JSON.parse(depois[n]!) as Blob, "agy").accessToken), ["X2"]);
      for (const n of Object.keys(antes)) assert.equal(depois[n], antes[n], n);
    });

  test("a pasta das cópias não se lista: a troca sai, com a cópia feita", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    fs.mkdirSync(path.join(m.c.base, "copias"));
    const mudo = falhar("readdirSync", (p) => p.endsWith("copias"));
    await trocarPara(B);
    mudo.soltar();
    assert.deepEqual({ ativo: tokenEm(ativo()), copias: copias() }, { ativo: "B1", copias: ["X1"] });
  });
});
