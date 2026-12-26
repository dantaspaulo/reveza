// O login do agy aberto pelo painel, e o que ele faz com a troca, com a conta removida e com os avisos (0.33.6). O que a pessoa faz à
// mão no agy fica em agy-login-a-mao.test.ts.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { ARQUIVO_TOKEN_AGY } from "../src/credenciais/agy.js";
import { REMOVIDAS_S } from "../src/agente.js";
import { importarContasAgy } from "../src/importar-agy.js";
import { LoginRecusado, type LoginAgy } from "../src/logins-agy.js";
import { contaEstacionada, NuvemFalsa } from "./falsos.js";
import { A, ativo, B, banco, cena, conta, contaDe, copias, cred, e, emUso, entrar, eventos, falhar, gravou, login, m, minutos, naConta, naNuvem, noCofre, preparar, proc, religar, remover, tokenEm, tr, trocarPara, Z } from "./mundo-agy.js";

describe("entrar de novo na conta em uso do agy", () => {
  for (const quais of [[A, B], [A]])
    test(`o login novo passa a valer na hora, e é ele que vai ao cofre (${quais.length === 1 ? "conta única" : "com outra conta"})`, async () => {
      await preparar({ quais });
      const l = await entrar(login("A2", A, 2), A);
      assert.equal(l.estado, "ok");
      assert.deepEqual({ ativo: tokenEm(ativo()), pasta: naConta(A), cofre: noCofre(A) }, { ativo: "A2", pasta: "A2", cofre: "A2" });
      await minutos(3);
      assert.deepEqual({ ativo: tokenEm(ativo()), pasta: naConta(A), cofre: noCofre(A) }, { ativo: "A2", pasta: "A2", cofre: "A2" });
      if (quais.length > 1) {
        await trocarPara(B);
        assert.equal(naConta(A), "A2", "a troca não grava o velho por cima");
        assert.equal(noCofre(A), "A2");
      }
    });

  test("o assistente tinha saído da conta: o arquivo ativo volta a ter login", async () => {
    await preparar({ quais: [A] });
    fs.rmSync(ativo());
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "A2");
  });

  test("o assistente tinha saído da conta, e o login esperou: vale quando entra", async () => {
    await preparar({ quais: [A] });
    fs.rmSync(ativo());
    let vezes = 0;
    await entrar(login("A2", A, 2), A, () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    assert.equal(tokenEm(ativo()), null, "preparo");
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A2");
  });

  test("a pessoa estava à mão numa conta fora da lista deste computador: o login feito agora vale, e o de lá fica numa cópia", async () => {
    await preparar();
    fs.writeFileSync(m.c.permitidas, `${A}\n${B}\n`);
    gravou(login("Z1", Z));
    await minutos(1);
    await entrar(login("A2", A, 2), A);
    assert.deepEqual({ ativo: tokenEm(ativo()), cofre: noCofre(A), copias: copias() }, { ativo: "A2", cofre: "A2", copias: ["Z1"] });
  });

  test("a conta pedia login: deixa de pedir", async () => {
    await preparar({ quais: [A] });
    contaDe(A)!.precisaLogin = true;
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "A2");
    assert.equal(contaDe(A)!.precisaLogin, false);
  });

  test("o login esperou o arquivo abrir: vale quando entra", async () => {
    await preparar();
    let vezes = 0;
    await entrar(login("A2", A, 2), A, () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    assert.equal(tokenEm(ativo()), "A1", "preparo: o de antes voltou");
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A2");
    assert.equal(noCofre(A), "A2");
  });

  test("a pessoa estava à mão em outra conta, e o login esperou: ela segue nessa, e o novo fica na pasta e no cofre", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    let vezes = 0;
    await entrar(login("A2", A, 2), A, () => falhar("readFileSync", (p) => p === ativo() && ++vezes <= 1));
    await minutos(2);
    assert.deepEqual({ ativo: tokenEm(ativo()), a: naConta(A), copias: copias() }, { ativo: "X1", a: "A2", copias: [] });
    await trocarPara(B, 6);
    assert.deepEqual({ a: naConta(A), cofreA: noCofre(A), copias: copias() }, { a: "A2", cofreA: "A2", copias: ["X1"] });
  });

  test("a pessoa estava à mão em outra conta: o login feito agora vale, e o que estava lá fica numa cópia", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "A2");
    assert.deepEqual(copias(), ["X1"]);
  });

  test("a pessoa estava à mão numa conta conhecida, e o ciclo ainda não viu: ela segue nessa, e o novo fica na pasta e no cofre", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    gravou(login("B9", B, 3));
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "B9");
    await minutos(5); // a conta que saiu por fora espera antes de voltar ao cofre
    assert.equal(emUso(), B);
    assert.equal(naConta(A), "A2");
    assert.equal(noCofre(A), "A2");
  });

  test("sem conseguir guardar a cópia do que estava lá, o novo não toma o lugar", async () => {
    await preparar();
    gravou(login("X1", null));
    await minutos(1);
    falhar("writeFileSync", (p) => p.includes(`${path.sep}copias${path.sep}`), "ENOSPC");
    await entrar(login("A2", A, 2), A);
    assert.equal(tokenEm(ativo()), "X1");
    assert.equal(naConta(A), "A2");
  });

  test("o login do arquivo não diz o e-mail, e o novo ainda não vale: a troca sabe de quem é cada um", async () => {
    await preparar({ quais: [B, A] });
    await trocarPara(A);
    const preso = falhar("openSync", (p) => p.startsWith(ativo()), "ENOSPC");
    await entrar(login("A2", A, 2), A);
    await minutos(1);
    assert.equal(eventos(/não sabe de que conta/).length, 0);
    preso.soltar();
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A2");
  });

  test("não deu para gravar na hora: o ciclo põe para valer depois, sem reclamar todo minuto", async () => {
    await preparar();
    const preso = { agora: false };
    falhar("openSync", (p) => preso.agora && p.startsWith(ativo()), "ENOSPC");
    await entrar(login("A2", A, 2), A, () => void (preso.agora = true));
    await minutos(3);
    assert.equal(tokenEm(ativo()), "A1");
    assert.ok(m.log.linhas.filter((x) => /login novo.*não entrou em uso/.test(x)).length === 1);
    preso.agora = false;
    await minutos(1);
    assert.equal(tokenEm(ativo()), "A2");
  });

  test("o que ficou só na pasta (uma importação, a 0.33.5) passa a valer sozinho, e a troca não o apaga", async () => {
    await preparar();
    e().principalAgy = e().loginsAgy = undefined;
    religar();
    await cred.gravar(contaDe(A)!.pasta, login("A2", A, 2));
    await minutos(2);
    assert.equal(tokenEm(ativo()), "A2");
    assert.equal(noCofre(A), "A2");
    await cred.gravar(contaDe(A)!.pasta, login("A3", A, 3));
    banco.atribuirAgy("pc-1", naNuvem(B), "chegou a 99%");
    await m.agente.busca(); // a troca vem antes do ciclo
    assert.equal(naConta(A), "A3");
  });

  test("um login mais velho na pasta não toma o lugar do que está em uso", async () => {
    await preparar();
    gravou(login("A2", A, 5, "rA1"));
    await minutos(1);
    await cred.gravar(contaDe(A)!.pasta, login("A0", A, 1));
    await minutos(2);
    assert.equal(tokenEm(ativo()), "A2");
    await trocarPara(B);
    assert.equal(naConta(A), "A2");
    assert.deepEqual(copias(), []);
  });
});

describe("a troca do agy com um login aberto pelo painel", () => {
  const abrir = () => m.agente.loginsAgy.iniciar(Z);
  /** Tempo de sobra para o login pedido tirar o arquivo do lugar, se ninguém o segurar. */
  const folga = () => new Promise((r) => setTimeout(r, 50));

  test("o ciclo espera a leitura de uso, e o login pedido no meio só mexe no arquivo depois dela", async () => {
    await preparar({ uso: 99 });
    let pedido: Promise<LoginAgy> | null = null;
    let arquivo: string | null = "não olhou";
    cena.noUso = async () => {
      pedido ??= abrir();
      await folga();
      arquivo = tokenEm(ativo());
      return {};
    };
    await m.relogio.avancar(400_000);
    await m.agente.cicloAgy();
    const l = await pedido!;
    assert.notEqual(arquivo, null, "a leitura vê o arquivo da conta em uso, e não o vazio do login");
    // e a decisão, que vem depois, não troca de conta por baixo do login aberto
    const emUsoAntes = emUso();
    e().nuvem.atribuicaoContaAgy = null;
    await m.agente.agirAgy();
    assert.equal(emUso(), emUsoAntes);
    assert.equal(tokenEm(ativo()), null, "o arquivo segue vazio, à espera do login");
    m.agente.loginsAgy.cancelar(l.id);
    await l.concluido;
    await m.agente.agirAgy();
    assert.notEqual(emUso(), emUsoAntes, "com o login encerrado, a troca sai");
  });

  test("a leitura pedida pelo painel também tem a vez dela", async () => {
    await preparar();
    let pedido: Promise<LoginAgy> | null = null;
    let arquivo: string | null = null;
    cena.noUso = async () => {
      pedido ??= abrir();
      await folga();
      arquivo = tokenEm(ativo());
    };
    await m.agente.lerUsoConta(contaDe(A)!.id, true);
    await pedido!;
    assert.equal(arquivo, "A1");
    assert.equal(tokenEm(ativo()), null);
  });

  test("uma sessão do agy aberta enquanto o pedido esperava a vez: ele não tira o arquivo dela", async () => {
    await preparar();
    let pedido: Promise<unknown> | null = null;
    cena.noUso = () => {
      pedido ??= abrir().catch((x: unknown) => x);
      cena.sessaoAberta = true;
    };
    await m.agente.lerUsoConta(contaDe(A)!.id, true);
    const r = (await pedido) as unknown;
    assert.ok(r instanceof LoginRecusado);
    assert.match(r.message, /sessão do agy aberta/);
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("dois cliques em Conectar no painel: o segundo diz que já há um login, e não uma falha interna", async () => {
    await preparar();
    const rs = await Promise.all([1, 2].map((id) => m.agente.executar({ id, acao: "conectar_agy", corpo: { email: Z } })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
    assert.match(JSON.stringify(rs), /já há um login do agy em andamento/);
  });

  test("dois pedidos ao mesmo tempo: só um abre, e o arquivo de antes não se perde", async () => {
    await preparar();
    const r = await Promise.allSettled([abrir(), abrir()]);
    assert.deepEqual(r.map((x) => x.status), ["fulfilled", "rejected"]);
    assert.match(String((r[1] as PromiseRejectedResult).reason), /já há um login do agy em andamento/);
    proc.fim(0);
    await (r[0] as PromiseFulfilledResult<LoginAgy>).value.concluido;
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("o rodízio que venceu nesse meio não perde a vez: sai quando o login termina", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    e().nuvem.atribuicaoContaAgy = null;
    e().config.modo = "rodizio";
    const venceu = (e().proximoRodizioAgyEm = m.relogio.agora() - 1);
    const l = await abrir();
    await m.agente.agirAgy();
    assert.equal(e().proximoRodizioAgyEm, venceu);
    m.agente.loginsAgy.cancelar(l.id);
    await l.concluido;
    await m.agente.agirAgy();
    assert.equal(emUso(), B);
  });

  test("com ele aberto, o login guardado não entra no arquivo; e o ciclo não o põe onde a pessoa saiu da conta", async () => {
    await preparar();
    const valer = (quando: "agora" | "ciclo") => tr().geral.com(() => tr().valerDaPasta(contaDe(A)!.id, quando));
    const l = await abrir();
    await valer("agora");
    assert.equal(tokenEm(ativo()), null);
    m.agente.loginsAgy.cancelar(l.id);
    await l.concluido;
    assert.equal(tokenEm(ativo()), "A1");
    fs.rmSync(ativo());
    await valer("ciclo");
    assert.equal(tokenEm(ativo()), null);
    await valer("agora");
    assert.equal(tokenEm(ativo()), "A1");
  });

  test("a conferência de logo depois da troca não mexe no login que nasce", async () => {
    await preparar();
    await trocarPara(B);
    const l = await abrir();
    cena.noUso = () => ({ email: A });
    gravou(login("A7", A, 7));
    await tr().conferirTroca(contaDe(B)!.id, contaDe(A)!.id, 1);
    assert.equal(tokenEm(ativo()), "A7");
    assert.equal(naConta(A), "A1");
    m.agente.loginsAgy.cancelar(l.id);
    await l.concluido;
  });

  test("a nuvem mandou outra conta, e o login abriu enquanto a posse vinha: a troca espera", async () => {
    await preparar();
    const nuvem = m.agente["d"].nuvem as NuvemFalsa;
    const pegar = nuvem.pegarPosse.bind(nuvem);
    let l: LoginAgy | null = null;
    nuvem.pegarPosse = async (...a: Parameters<typeof pegar>) => {
      if (a[0] === naNuvem(B)) l ??= await abrir();
      return pegar(...a);
    };
    banco.atribuirAgy("pc-1", naNuvem(B), "chegou a 99%");
    await m.agente.busca();
    assert.ok(l, "preparo: o login abriu no meio");
    assert.equal(emUso(), A);
    assert.equal(m.log.linhas.filter((x) => /^\[erro\].*login do agy aberto/.test(x)).length, 0, "esperar não é erro");
    assert.equal(tokenEm(ativo()), null);
    m.agente.loginsAgy.cancelar((l as LoginAgy).id);
    await (l as LoginAgy).concluido;
    assert.equal(tokenEm(ativo()), "A1", "o de antes volta inteiro");
    await minutos(3);
    assert.equal(emUso(), B);
    assert.equal(naConta(A), "A1");
  });

  test("a leitura de uso e a conferência pedidas nesse meio não tocam no login que nasce", async () => {
    await preparar();
    const l = await abrir();
    gravou(login("Z1", Z));
    const antes = JSON.stringify(contaDe(A)!.janelas);
    let rodou = 0;
    cena.noUso = () => void rodou++;
    await m.agente.lerUsoConta(contaDe(A)!.id, true);
    await tr().conferirPrincipal();
    assert.equal(rodou, 0);
    assert.equal(JSON.stringify(contaDe(A)!.janelas), antes);
    assert.equal(emUso(), A);
    proc.fim(0);
    await l.concluido;
    assert.equal(naConta(Z), "Z1");
    assert.equal(tokenEm(ativo()), "A1");
  });
});

describe("conta do agy removida no painel", () => {
  test("o login dela sai do disco com a pasta, e a posse também; as outras ficam", async () => {
    await preparar();
    const { id, pasta } = contaDe(B)!;
    const solta = path.join(m.c.contasAgy, "pasta-antiga");
    await cred.gravar(solta, login("V1", "velha@conta.exemplo"));
    m.agente.posseAgy!.naMao(id, "leitura", m.relogio.agora());
    remover(B);
    await m.agente.esquecerRemovidas(true);
    assert.equal(e().contas[id], undefined);
    assert.equal(fs.existsSync(pasta), false);
    assert.equal(m.agente.posseAgy!.ocupada(id), false);
    assert.equal(naConta(A), "A1");
    assert.equal(tokenEm(path.join(solta, ARQUIVO_TOKEN_AGY)), "V1", "pasta que já não está na lista não se apaga");
    assert.equal(eventos(/b@conta\.exemplo saiu do Reveza pelo painel/).length, 1);
  });

  test("a que está em uso no agy espera a troca, como a do Claude", async () => {
    await preparar();
    const { id, pasta } = contaDe(A)!;
    remover(A);
    await m.agente.esquecerRemovidas(true);
    assert.ok(e().contas[id], "ainda em uso");
    assert.equal(emUso(), A);
    await trocarPara(B);
    m.relogio.t += REMOVIDAS_S;
    await minutos(1);
    assert.equal(e().contas[id], undefined);
    assert.equal(fs.existsSync(pasta), false);
    assert.equal(tokenEm(ativo()), "B1");
  });

  test("a mesma pessoa nos dois assistentes: só sai a que foi removida", async () => {
    await preparar();
    const doClaude = contaEstacionada(m, "B", 10, { contaId: "conta-b-claude" });
    remover(B);
    await m.agente.esquecerRemovidas(true);
    assert.ok(e().contas[doClaude]);
    assert.equal(contaDe(B), undefined);
  });

  for (const de of ["agy", "claude"] as const)
    test(`a pasta presa por outro programa (${de}): uma linha no registro, e não uma por volta, e ela sai quando dá`, async () => {
      await preparar();
      const id = de === "agy" ? contaDe(B)!.id : contaEstacionada(m, "B", 10, { contaId: "conta-b-claude" });
      const { pasta, contaId } = e().contas[id]!;
      fs.mkdirSync(pasta, { recursive: true });
      banco.contas.delete(contaId!);
      banco.removidas.push({ conta_id: contaId!, email: B });
      const presa = falhar("rmSync", (p) => p === pasta, "EBUSY");
      const linhas = () => m.log.linhas.filter((x) => /ainda não saiu daqui/.test(x)).length;
      for (let i = 0; i < 4; i++) await m.agente.esquecerRemovidas(true);
      assert.equal(linhas(), 1);
      presa.soltar();
      await m.agente.esquecerRemovidas(true);
      assert.equal(e().contas[id], undefined);
      assert.equal(fs.existsSync(pasta), false);
    });
});

describe("os avisos do agy", () => {
  for (const tok of ["B2", "B1"])
    test(`entrar de novo numa conta parada que nunca teve leitura (${tok === "B1" ? "com o mesmo login" : "com um login novo"}): ela deixa de pedir login`, async () => {
      await preparar();
      Object.assign(contaDe(B)!, { precisaLogin: true, erro: "sem login guardado", janelas: [], lidoEm: null });
      await entrar(login(tok, B, 2), B);
      await minutos(1);
      assert.equal(contaDe(B)!.precisaLogin, false);
      assert.equal(contaDe(B)!.erro, null);
      assert.equal(tokenEm(ativo()), "A1", "e a em uso é a mesma");
    });

  test("importar de novo o login de uma conta que pedia login: ela deixa de pedir", async () => {
    await preparar();
    Object.assign(contaDe(B)!, { precisaLogin: true, erro: "sem login guardado" });
    const de = path.join(m.c.base, "tokens");
    fs.mkdirSync(de);
    fs.writeFileSync(path.join(de, "b"), JSON.stringify(login("B2", B, 2)));
    await importarContasAgy({ de, estado: e(), trocador: tr(), cred, salvar: () => undefined });
    assert.equal(naConta(B), "B2");
    assert.equal(contaDe(B)!.precisaLogin, false);
    assert.equal(contaDe(B)!.erro, null);
  });

  test("sem conta livre e sem a posse da em uso ao mesmo tempo: um aviso de cada", async () => {
    await preparar({ quais: [A], uso: 100 });
    banco.atribuirAgy("pc-1", null);
    await new NuvemFalsa(banco, "pc-2").pegarPosse(naNuvem(A), "leitura", 60_000);
    m.agente.posseAgy!.posses.clear();
    await new NuvemFalsa(banco, "pc-2").pegarPosse(naNuvem(A), "leitura", 60_000);
    e().eventos.length = 0;
    await minutos(6);
    assert.equal(eventos(/não deu a posse/).length, 1);
    assert.equal(eventos(/Nenhuma conta do agy livre/).length, 1);
  });

  test("a posse da conta em uso voltou e faltou de novo: outro aviso", async () => {
    await preparar({ quais: [A] });
    const outro = new NuvemFalsa(banco, "pc-2");
    const faltou = async () => {
      banco.posse.delete(naNuvem(A));
      m.agente.posseAgy!.posses.clear();
      await outro.pegarPosse(naNuvem(A), "leitura", 60_000);
      await minutos(3);
      return eventos(/não deu a posse/).length;
    };
    e().eventos.length = 0;
    assert.equal(await faltou(), 1);
    await outro.soltarPosse(naNuvem(A));
    await minutos(2);
    assert.equal(m.agente.posseAgy!.temPosseDeUso(contaDe(A)!.id), true, "preparo: a posse voltou");
    assert.equal(await faltou(), 2);
  });

  test("a em uso sem a posse, a nuvem mandou outra, e a pessoa voltou à mão: outro aviso", async () => {
    await preparar();
    banco.atribuirAgy("pc-1", null);
    banco.posse.delete(naNuvem(A));
    m.agente.posseAgy!.posses.clear();
    await minutos(2);
    assert.equal(eventos(/não deu a posse/).length, 1, "preparo");
    await trocarPara(B);
    banco.atribuirAgy("pc-1", null);
    gravou(login("A1", A));
    await minutos(3);
    assert.equal(emUso(), A);
    assert.equal(eventos(/não deu a posse/).length, 2);
  });
});
