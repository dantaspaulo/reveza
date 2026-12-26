// De quem é o login que está no arquivo ativo do agy (0.33.6). O agy tem um arquivo de login só e, nas versões 1.5, não diz de que
// conta ele é. Quem entrava à mão numa conta que o Reveza não conhecia deixava ali um login que ele seguia contando como o da conta
// de antes, e a troca seguinte o gravava na pasta dela, por cima do login certo, e de lá para o cofre.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { ARQUIVO_TOKEN_AGY } from "../src/credenciais/agy.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { REMOVIDAS_S } from "../src/agente.js";
import { A, ativo, B, banco, cena, conta, contaDe, contasDe, copias, cred, declarado, e, emUso, entrar, eventos, falhar, gravou, letra, login, m, minutos, naConta, noCofre, noCofreFica, preparar, religar, remover, subidas, tokenEm, tr, trocarPara, Z } from "./mundo-agy.js";

describe("a pessoa entrou à mão no agy", () => {
  test("numa conta que o Reveza não conhece: a troca não põe o login dela na conta de antes, nem no cofre dela", async () => {
    await preparar();
    gravou(login("Z1", Z));
    await minutos(1);
    await trocarPara(B);
    assert.deepEqual(
      { emUso: emUso(), ativo: tokenEm(ativo()), pastaA: naConta(A), cofreA: noCofre(A), pastaZ: naConta(Z), cofreZ: noCofre(Z) },
      { emUso: B, ativo: "B1", pastaA: "A1", cofreA: "A1", pastaZ: "Z1", cofreZ: "Z1" },
    );
    assert.equal(eventos(/z@conta\.exemplo.*entrou no rodízio/).length, 1);
    assert.deepEqual(copias(), []);
  });

  test("sem a nuvem mandar nada, ela segue em uso, e a conta de antes volta ao cofre", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    gravou(login("Z1", Z));
    await minutos(3);
    assert.equal(emUso(), Z);
    assert.equal(tokenEm(ativo()), "Z1");
    assert.equal(naConta(Z), "Z1", "guardado já, e não só na troca");
    assert.equal(noCofre(A), "A1");
    assert.equal(m.agente.posseAgy!.ocupada(contaDe(A)!.id), false);
  });

  test("numa conta que já está aqui, com um login novo: é ela que passa a valer, e o novo fica com ela", async () => {
    await preparar({ quais: [A, B, "c@conta.exemplo"] });
    banco.atribuirAgy("pc-1", null);
    gravou(login("B9", B, 2));
    await minutos(1);
    assert.equal(emUso(), B);
    await trocarPara("c@conta.exemplo");
    assert.deepEqual({ a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B) }, { a: "A1", b: "B9", cofreA: "A1", cofreB: "B9" });
  });

  test("na própria conta em uso: o login novo é dela, e sobe ao cofre", async () => {
    await preparar();
    gravou(login("A9", A, 3));
    await minutos(2);
    assert.equal(emUso(), A);
    assert.equal(tokenEm(ativo()), "A9", "o da pasta, que é o de antes, não volta por cima");
    assert.equal(noCofre(A), "A9");
    await trocarPara(B);
    assert.equal(naConta(A), "A9");
  });

  for (const [como, email] of [["o arquivo não diz o e-mail", null], ["o e-mail pode ter ficado de uma troca da 0.33.5", A]] as const)
    test(`${como}: ninguém é gravado por cima, uma cópia fica guardada, e o aviso é um só`, async () => {
      await preparar({ quais: [B, A] });
      // a troca de antes mudava o login e deixava o resto do arquivo: o e-mail da conta que saiu ficava nele
      gravou(login("B1", A));
      await minutos(1);
      gravou(login("X1", email));
      await minutos(3);
      assert.equal(emUso(), B);
      assert.equal(tokenEm(ativo()), "X1", "a pessoa segue no login dela");
      religar();
      await minutos(2);
      await trocarPara(A);
      assert.deepEqual(
        { ativo: tokenEm(ativo()), a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B), copias: copias() },
        { ativo: "A1", a: "A1", b: "B1", cofreA: "A1", cofreB: "B1", copias: ["X1"] },
      );
      assert.equal(eventos(/não sabe de que conta/).length, 1);
      assert.equal(Object.keys(e().contas).length, 2, "nenhuma conta nova");
    });

  test("a sessão da conta de antes tinha renovado o login: o renovado fica com ela", async () => {
    await preparar();
    gravou(login("A2", A, 2, "rA1"));
    await minutos(1);
    gravou(login("X1", null, 3));
    await minutos(1);
    await trocarPara(B);
    assert.equal(naConta(A), "A2");
    assert.equal(noCofre(A), "A2");
  });

  test("sem conseguir guardar a cópia, não troca: o login dela não some", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    const cheio = falhar("writeFileSync", (p) => p.includes(`${path.sep}copias${path.sep}`), "ENOSPC");
    await trocarPara(B, 2);
    assert.equal(tokenEm(ativo()), "X1");
    assert.equal(naConta(A), "A1");
    assert.equal(emUso(), A);
    cheio.soltar();
    await minutos(3);
    assert.equal(tokenEm(ativo()), "B1");
    assert.deepEqual(copias(), ["X1"]);
  });

  test("sem se saber de quem é, ele segue no arquivo até a troca, mesmo que o da conta em uso vença depois", async () => {
    await preparar();
    await entrar(login("A5", A, 5), A);
    gravou(login("X1", null, 2));
    await minutos(3);
    assert.deepEqual({ ativo: tokenEm(ativo()), a: naConta(A) }, { ativo: "X1", a: "A5" });
  });

  test("a cópia ficou guardada e a troca falhou: a próxima tentativa não faz outra", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    const preso = falhar("openSync", (p) => p.startsWith(ativo()), "ENOSPC");
    await trocarPara(B, 6);
    assert.equal(tokenEm(ativo()), "X1");
    preso.soltar();
    await minutos(3);
    assert.equal(tokenEm(ativo()), "B1");
    assert.deepEqual(copias(), ["X1"]);
  });

  test("a pasta da conta de antes não se lê: a mudança espera, e segue depois sem recomeçar", async () => {
    await preparar();
    gravou(login("A2", A, 2, "rA1"));
    await minutos(1);
    const muda = falhar("readFileSync", (p) => p === path.join(contaDe(A)!.pasta, ARQUIVO_TOKEN_AGY));
    gravou(login("X1", null, 3));
    await minutos(8);
    assert.equal(m.log.linhas.filter((x) => /espero ele responder/.test(x)).length, 1);
    assert.deepEqual(copias(), ["A2"], "o último login visto fica à parte");
    assert.equal(eventos(/não sabe de que conta/).length, 1);
    muda.soltar();
    await trocarPara(B);
    assert.equal(tokenEm(ativo()), "B1");
    assert.deepEqual(copias().sort(), ["A2", "X1"]);
  });

  test("a pasta da conta em uso não se lê na hora da troca: o login dela fica numa cópia, e a troca sai", async () => {
    await preparar();
    falhar("readFileSync", (p) => p === path.join(contaDe(A)!.pasta, ARQUIVO_TOKEN_AGY));
    await trocarPara(B);
    assert.equal(tokenEm(ativo()), "B1");
    assert.deepEqual(copias(), ["A1"]);
  });

  for (const email of [Z, null])
    test(`bem no meio da troca (${email ? "conta nova" : "sem e-mail"}): ela recomeça, e nenhum dos dois logins vai para a conta errada`, async () => {
      await preparar();
      let vezes = 0;
      cena.noUso = () => void (vezes++ === 0 && gravou(login("Z1", email)));
      await m.relogio.avancar(400_000); // a leitura da em uso venceu: a troca faz uma antes de sair
      vezes = 0;
      await trocarPara(B, 6);
      assert.equal(tokenEm(ativo()), "B1");
      assert.equal(naConta(A), "A1");
      assert.equal(noCofre(A), "A1");
      if (email) assert.equal(naConta(Z), "Z1");
      else assert.deepEqual(copias(), ["Z1"]);
    });

  for (const [email, manda] of [[Z, B], [null, B], [B, B], [B, A]] as const)
    test(`sem conta em uso no estado (o arquivo ${email ? `diz ${email}` : "não diz o e-mail"}, a nuvem manda ${manda}): o que estava lá vai para uma cópia`, async () => {
      await preparar({ quais: [] });
      await conta(A);
      await conta(B);
      gravou(login("X1", email, 9)); // de outra vida do computador: o e-mail pode ser o de uma troca antiga
      await trocarPara(manda, 3);
      assert.equal(tokenEm(ativo()), `${letra(manda)}1`);
      assert.deepEqual({ copias: copias(), a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B) }, { copias: ["X1"], a: "A1", b: "B1", cofreA: "A1", cofreB: "B1" });
      assert.equal(contaDe(Z), undefined);
    });

  test("o arquivo estava vazio, e a pessoa entrou enquanto a troca renovava a outra: o login dela não some", async () => {
    await preparar();
    fs.rmSync(ativo());
    await cred.gravar(contaDe(B)!.pasta, login("B1", B, 0.1));
    let vezes = 0;
    cena.noUso = () => void (vezes++ === 0 && gravou(login("Z1", Z)));
    await trocarPara(B, 6);
    assert.equal(vezes > 0, true, "preparo");
    assert.equal(naConta(Z), "Z1");
    assert.equal(tokenEm(ativo()), "B1");
  });

  for (const [como, email] of [["fora da lista deste computador", Z], ["com um e-mail que não é um", "z <z@conta.exemplo>"]] as const)
    test(`numa conta ${como}: ela não entra no rodízio nem na nuvem, e o login fica guardado`, async () => {
      await preparar();
      fs.writeFileSync(m.c.permitidas, `${A}\n${B}\nz <z@conta.exemplo>\n`);
      gravou(login("Z1", email));
      await minutos(2);
      await trocarPara(B);
      assert.equal(contaDe(email), undefined);
      assert.equal(banco.chamadas.filter((c) => c.fn === "registrarConta" && c.args[0] === email).length, 0);
      assert.deepEqual({ a: naConta(A), copias: copias() }, { a: "A1", copias: ["Z1"] });
      const dir = path.join(m.c.base, "copias");
      assert.match(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]!), "utf8"), /"id_token_email":"[^"]*z@conta\.exemplo/, "a cópia diz de quem é");
      assert.equal(eventos(/lista de contas deste computador/).length, 1);
    });

  test("com a nuvem fora do ar: nada se mistura, e a conta nova sobe quando ela volta", async () => {
    await preparar();
    banco.foraDoAr = true;
    gravou(login("Z1", Z));
    await minutos(2);
    assert.equal(naConta(Z), "Z1");
    assert.equal(naConta(A), "A1");
    banco.foraDoAr = false;
    await minutos(7);
    assert.equal(noCofre(Z), "Z1");
    assert.equal(noCofre(A), "A1");
  });

  test("e voltou à conta de antes: cada uma segue com o seu login", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    gravou(login("Z1", Z));
    await minutos(1);
    religar();
    gravou(login("A9", A, 2));
    await minutos(1);
    assert.equal(emUso(), A);
    assert.equal(naConta(Z), "Z1");
    assert.equal(noCofre(Z), "Z1");
    await trocarPara(B);
    assert.equal(naConta(A), "A9");
  });

  test("o login novo de uma conta daqui vai já para a pasta dela, e sobe, mesmo com o agente religado no meio", async () => {
    await preparar();
    religar();
    gravou(login("A9", A, 3));
    await minutos(2);
    assert.equal(naConta(A), "A9");
    assert.equal(noCofre(A), "A9");
    religar();
    gravou(login("Z1", Z, 4));
    await minutos(1);
    assert.equal(naConta(A), "A9");
  });

  test("a troca de sempre não manda o mesmo login ao cofre outra vez", async () => {
    await preparar();
    const antes = subidas(B);
    await trocarPara(B, 4);
    assert.equal(emUso(), B);
    assert.equal(subidas(B), antes);
  });

  test("um computador que vem da 0.33.5 com outra conta no arquivo: na dúvida, ninguém é gravado por cima", async () => {
    await preparar();
    gravou(login("Z1", Z));
    e().principalAgy = e().loginsAgy = undefined;
    religar();
    await minutos(1);
    await trocarPara(B);
    assert.deepEqual({ a: naConta(A), copias: copias() }, { a: "A1", copias: ["Z1"] });
    gravou(login("Z2", B, 9, "rZ1")); // a sessão da Z, ainda aberta, renova o login dela
    await minutos(2);
    assert.deepEqual({ ativo: tokenEm(ativo()), b: naConta(B), cofreB: noCofre(B) }, { ativo: "B1", b: "B1", cofreB: "B1" });
    assert.equal(eventos(/não sabe de que conta/).length, 1, "o aviso é o da primeira vez");
  });

  test("um computador que vem da 0.33.5 com o arquivo vazio: os logins guardados contam como vistos desde a primeira troca", async () => {
    await preparar();
    fs.rmSync(ativo());
    e().principalAgy = e().loginsAgy = undefined;
    religar();
    await trocarPara(B);
    await entrar(login("A5", A, 2), A);
    gravou(login("A2", B, 9, "rA1")); // uma sessão antiga da A
    await minutos(5);
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B) }, { emUso: B, a: "A5", b: "B1", cofreA: "A5", cofreB: "B1" });
  });

  test("o disco encheu bem na hora de guardar a conta nova: nada pela metade, e ela entra depois", async () => {
    await preparar();
    const cheio = falhar("openSync", (p) => p.startsWith(m.c.contasAgy), "ENOSPC");
    gravou(login("Z1", Z));
    const pastas = fs.readdirSync(m.c.contasAgy).length;
    await minutos(2);
    assert.equal(contaDe(Z), undefined);
    assert.equal(fs.readdirSync(m.c.contasAgy).length, pastas);
    assert.equal(tokenEm(ativo()), "Z1");
    cheio.soltar();
    await minutos(1);
    assert.equal(naConta(Z), "Z1");
  });

  test("a conta que chegou do cofre tem nome: o login à mão nela é dela, e não de outra igual", async () => {
    await preparar();
    noCofreFica(B, "B1");
    delete e().contas[contaDe(B)!.id];
    await trocarPara(B, 2);
    assert.equal(emUso(), B, "a nuvem disse o e-mail, e é o nome dela");
    gravou(login("B9", B, 3));
    await minutos(2);
    assert.equal(contasDe(B).length, 1);
    assert.equal(noCofre(B), "B9");
  });

  test("um agy que diz o e-mail no /usage: a conta que chega do cofre não é a que está em uso", async () => {
    await preparar();
    cena.noUso = () => ({ email: A });
    noCofreFica(B, "B1", 5);
    delete e().contas[contaDe(B)!.id];
    await trocarPara(B, 1);
    assert.equal(naConta(A), "A1", "o login da que chegou não vai para a pasta da que estava em uso");
    assert.equal(tokenEm(ativo()), "B1");
  });

  test("e voltou à conta de onde a troca saiu: o arquivo diz de quem é, e o login novo é dela", async () => {
    await preparar();
    await trocarPara(B);
    assert.equal(declarado(), B, "o e-mail do arquivo acompanha o login");
    gravou(login("A9", A, 3));
    await minutos(1);
    assert.equal(emUso(), A);
    await trocarPara(B);
    assert.deepEqual({ ativo: tokenEm(ativo()), a: naConta(A), b: naConta(B), cofreA: noCofre(A), copias: copias() }, { ativo: "B1", a: "A9", b: "B1", cofreA: "A9", copias: [] });
  });

  test("duas vezes na mesma conta, com uma troca do Reveza no meio: a segunda também é dela", async () => {
    await preparar();
    gravou(login("Z1", Z));
    await minutos(1);
    await trocarPara(A);
    gravou(login("Z5", Z, 3));
    await minutos(1);
    assert.equal(emUso(), Z);
    assert.equal(naConta(Z), "Z5");
    assert.deepEqual(copias(), []);
  });

  test("a conta de destino sem nome: o arquivo não fica com o e-mail da de antes", async () => {
    await preparar();
    contaDe(B)!.email = "";
    await tr().trocar(contaDe("")!.id, "teste");
    assert.equal(tokenEm(ativo()), "B1");
    assert.equal(declarado(), undefined);
  });

  test("a conta que chegou do cofre sem nome (0.33.5) ganha o que a nuvem diz", async () => {
    await preparar();
    contaDe(A)!.email = contaDe(B)!.email = "";
    await minutos(1);
    assert.equal(emUso(), A, "a em uso, sem esperar uma troca");
    await trocarPara(B);
    gravou(login("B9", B, 3));
    await minutos(2);
    assert.equal(contasDe(B).length, 1);
    assert.equal(noCofre(B), "B9");
  });

  test("numa conta parada que chegou do cofre sem nome (0.33.5): ela não entra duas vezes, e o login é dela quando a nuvem a manda", async () => {
    await preparar();
    contaDe(B)!.email = "";
    gravou(login("B9", B, 3));
    await minutos(3);
    assert.deepEqual({ contas: Object.keys(e().contas).length, a: naConta(A), avisos: eventos(/não sabe de que conta/).length }, { contas: 2, a: "A1", avisos: 1 });
    await trocarPara(B);
    assert.deepEqual({ emUso: emUso(), ativo: tokenEm(ativo()), pasta: naConta(B), cofre: noCofre(B) }, { emUso: B, ativo: "B9", pasta: "B9", cofre: "B9" });
    gravou(login("Z1", Z));
    await minutos(1);
    assert.equal(emUso(), Z, "com todas de nome sabido, a nova entra");
  });
});

describe("uma sessão do agy que ficou aberta regravou o login dela no arquivo ativo", () => {
  /** A sessão da B renova o login antigo. `email`: ela regrava o arquivo inteiro, ou só o login, e fica o e-mail que estava lá. */
  const regravou = (email: string | null) => gravou(login("B2", email, 9, "rB1"));

  for (const email of [A, B, null])
    test(`de uma conta já removida (o arquivo ${email ? `diz ${email}` : "não diz o e-mail"}): ela não volta, e ninguém recebe o login`, async () => {
      await preparar();
      await trocarPara(B);
      remover(B);
      await trocarPara(A);
      m.relogio.t += REMOVIDAS_S;
      await minutos(1);
      assert.equal(contaDe(B), undefined, "preparo");
      regravou(email);
      await minutos(3);
      assert.deepEqual(
        { ativo: tokenEm(ativo()), a: naConta(A), cofreA: noCofre(A), contas: Object.keys(e().contas).length, copias: copias() },
        { ativo: "A1", a: "A1", cofreA: "A1", contas: 1, copias: ["B2"] },
      );
      regravou(email);
      await minutos(1);
      assert.deepEqual({ ativo: tokenEm(ativo()), copias: copias(), avisos: eventos(/entrou à mão|já vale/).length }, { ativo: "A1", copias: ["B2"], avisos: 0 });
      regravou(email);
      await entrar(login("A5", A, 1), A);
      assert.equal(tokenEm(ativo()), "A5");
    });

  test("de uma conta removida que voltou à lista com o mesmo login: é dela", async () => {
    await preparar();
    await trocarPara(B);
    remover(B);
    await trocarPara(A);
    m.relogio.t += REMOVIDAS_S;
    await minutos(1);
    assert.equal(contaDe(B), undefined, "preparo");
    await conta(B);
    regravou(A);
    await minutos(5);
    assert.deepEqual({ a: naConta(A), cofreA: noCofre(A), b: naConta(B), emUso: emUso() }, { a: "A1", cofreA: "A1", b: "B2", emUso: A });
    assert.equal(eventos(/não sabe de que conta/).length, 0);
  });

  test("um login anotado enquanto a lista dos vistos se monta não some dela", async () => {
    await preparar();
    e().loginsAgy = undefined;
    const lendo = tr()["loginsVistos"]();
    e().loginsAgy = { outro: contaDe(B)!.id };
    assert.equal(await lendo, e().loginsAgy);
    assert.deepEqual(Object.values(e().loginsAgy!), [contaDe(B)!.id, contaDe(A)!.id, contaDe(B)!.id]);
  });

  for (const email of [A, B])
    test(`de uma conta parada que ganhou outro login (o arquivo diz ${email}): o novo dela fica, e a conta que a nuvem manda volta`, async () => {
      await preparar();
      await trocarPara(B);
      await trocarPara(A);
      await entrar(login("B5", B, 2), B);
      regravou(email);
      await minutos(5);
      assert.deepEqual(
        { emUso: emUso(), ativo: tokenEm(ativo()), a: naConta(A), b: naConta(B), cofreA: noCofre(A), cofreB: noCofre(B) },
        { emUso: A, ativo: "A1", a: "A1", b: "B5", cofreA: "A1", cofreB: "B5" },
      );
    });

  test("de uma conta parada cuja pasta não se lê agora: a em uso não recebe o login", async () => {
    await preparar();
    await trocarPara(B);
    await trocarPara(A);
    const muda = falhar("readFileSync", (p) => p === path.join(contaDe(B)!.pasta, ARQUIVO_TOKEN_AGY));
    regravou(A);
    await minutos(1);
    muda.soltar();
    await minutos(4);
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B), cofreA: noCofre(A) }, { emUso: A, a: "A1", b: "B2", cofreA: "A1" });
  });

  test("de uma conta parada que ganhou outro login, com a pasta que não se lê agora: o novo não se perde", async () => {
    await preparar();
    await trocarPara(B);
    await trocarPara(A);
    await entrar(login("B5", B, 2), B);
    const muda = falhar("readFileSync", (p) => p === path.join(contaDe(B)!.pasta, ARQUIVO_TOKEN_AGY));
    regravou(A);
    await minutos(1);
    muda.soltar();
    await minutos(4);
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B), cofreB: noCofre(B) }, { emUso: A, a: "A1", b: "B5", cofreB: "B5" });
  });

  test("da própria conta em uso, com a pasta que não se lê agora: quando ela abre, ele volta a valer", async () => {
    await preparar({ quais: [A] });
    const muda = falhar("readFileSync", (p) => p === path.join(contaDe(A)!.pasta, ARQUIVO_TOKEN_AGY));
    e().principalAgy = undefined;
    gravou(login("A2", A, 9, "rA1"));
    await minutos(1);
    const ehDela = async () => tr().principalEhDe(contaDe(A)!.id, await cred.ler(PRINCIPAL));
    assert.equal(await ehDela(), false, "sem a pasta, não se sabe se há outro mais novo");
    muda.soltar();
    await minutos(1);
    assert.equal(await ehDela(), true);
  });

  test("de uma conta parada com a pasta vazia: o login volta para ela", async () => {
    await preparar();
    await trocarPara(B);
    await trocarPara(A);
    fs.rmSync(path.join(contaDe(B)!.pasta, ARQUIVO_TOKEN_AGY));
    regravou(A);
    await minutos(5);
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B) }, { emUso: A, a: "A1", b: "B2" });
  });

  test("da própria conta em uso, refeita há pouco: o novo volta ao arquivo, e segue no cofre", async () => {
    await preparar({ quais: [A] });
    await entrar(login("A2", A, 2), A);
    gravou(login("A1b", A, 9, "rA1"));
    await minutos(3);
    assert.deepEqual({ ativo: tokenEm(ativo()), pasta: naConta(A), cofre: noCofre(A) }, { ativo: "A2", pasta: "A2", cofre: "A2" });
    assert.equal(eventos(/já vale no agy/).length, 1, "um evento, o do login");
    gravou(login("A1c", A, 9, "rA1"));
    assert.equal(await tr().principalEhDe(contaDe(A)!.id, await cred.ler(PRINCIPAL)), false, "o velho não sobe ao cofre");
  });

  test("os logins vistos não crescem para sempre", async () => {
    await preparar();
    e().loginsAgy = { ...Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`m${i}`, "x"])), ...e().loginsAgy };
    await trocarPara(B);
    const vistos = Object.entries(e().loginsAgy!);
    assert.equal(vistos.length, 200);
    assert.deepEqual(vistos.at(-1)![1], contaDe(B)!.id);
  });
});

describe("um agy que diz o e-mail no /usage", () => {
  test("a conta à mão entra por ele, mesmo que o arquivo não diga nada", async () => {
    await preparar();
    cena.noUso = () => ({ email: Z });
    gravou(login("Z1", null));
    await minutos(1);
    assert.equal(naConta(Z), "Z1");
    assert.equal(naConta(A), "A1");
  });

  test("a pessoa entrou em outra no meio da resposta: ela não vale para o login de antes", async () => {
    await preparar();
    let vezes = 0;
    cena.noUso = () => {
      if (vezes++ === 0) gravou(login("Z1", Z));
      return { email: Z };
    };
    gravou(login("X1", null));
    await minutos(3);
    assert.equal(naConta(Z), "Z1");
    assert.equal(contasDe(Z).length, 1);
  });

  test("a pessoa entrou numa conta daqui no meio da resposta: o login de antes não vai para a pasta dela", async () => {
    await preparar();
    let vezes = 0;
    cena.noUso = () => {
      if (vezes++ === 0) gravou(login("B9", B, 2));
      return { email: B };
    };
    gravou(login("X1", null, 9));
    await minutos(8); // a nuvem manda a A de volta, e a B volta ao cofre
    assert.deepEqual({ emUso: emUso(), a: naConta(A), b: naConta(B), cofreB: noCofre(B) }, { emUso: A, a: "A1", b: "B9", cofreB: "B9" });
  });
});
