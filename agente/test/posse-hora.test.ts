// A posse tem hora (0.33.0). A nuvem dá a posse por 2 minutos e a renova a cada busca, só a da conta atribuída. O agente
// guardava que "tem a posse" sem dizer até quando: depois de dormir, ou de alguém trocar a conta por fora dele, ele seguia
// renovando um login que já podia ser de outro computador, e os dois ficavam com um login morto. E a faxina da partida
// soltava a conta mesmo quando a devolução caía por rede, deixando no cofre o login de antes.
//
// O provedor de mentira gira o token como o de verdade: `queimas` conta quem tentou renovar com um token já girado.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { aadConta, cifrarLogin, decifrarLogin } from "../src/cofre/cifra.js";
import type { Blob } from "../src/credenciais/blob.js";
import { lerChave } from "../src/ligar.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, type Montado } from "./falsos.js";

let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());

const e = () => m.agente.estado;
const posse = () => m.agente.posse!;
const pasta = (id: string) => e().contas[id]!.pasta;
const chamadas = (fn: string, contaId: string) => banco.chamadas.filter((c) => c.pc === "pc-1" && c.fn === fn && c.args[0] === contaId).length;
const renovacaoDe = (b: Blob | null | undefined) => (b?.claudeAiOauth?.refreshToken as string | undefined) ?? null;
const semRede = async () => {
  throw new ErroNuvem("fetch failed", true);
};

/** O token de renovação que vale de cada conta, e quem tentou com um que já girou. */
let vivos: Map<string, string>;
let queimas: string[];

function girar(b: Blob | null | undefined, quem: string): Blob | null {
  const r = renovacaoDe(b);
  const letra = (r ?? "").slice(2, 3);
  if (!r || vivos.get(letra) !== r) {
    queimas.push(`${quem}: ${r}`);
    return null;
  }
  const novo = blob(`${letra}${Number(r.slice(3)) + 1}`, true, 8 * 3600, m.relogio.agora());
  vivos.set(letra, renovacaoDe(novo)!);
  return { ...b, claudeAiOauth: novo.claudeAiOauth } as Blob;
}

async function gravarNoCofre(contaId: string, b: Blob, versao: number) {
  const { cifrado, nonce } = cifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, versao), b);
  banco.contas.get(contaId)!.cofre = { cifrado, nonce, versao, expira_em: new Date(b.claudeAiOauth!.expiresAt as number).toISOString() };
}

async function noCofre(contaId: string): Promise<Blob> {
  const c = banco.contas.get(contaId)!.cofre!;
  return decifrarLogin((await lerChave(m.guarda))!, aadConta(contaId, c.versao), c.cifrado, c.nonce);
}

async function preparar() {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem });
  banco.agora = () => m.relogio.agora();
  vivos = new Map([["A", "r-A1"], ["B", "r-B1"], ["C", "r-C1"]]);
  queimas = [];
  m.cli.aoRenovar = (onde) => {
    const novo = girar(m.cred.agora(onde), "pc-1");
    if (!novo) return { codigo: 1, saida: "", erro: "OAuth token has expired. Please run /login" };
    m.cred.d.set(onde, novo);
    return { codigo: 0, saida: "ok", erro: "" };
  };
  const a = await ativaEm(m, "A", 10);
  await m.agente.esperar();
  await m.agente.busca();
  await m.agente.esperar();
  return { a, aId: e().contas[a]!.contaId! };
}

/** Uma conta parada deste computador, com o mesmo login no cofre. */
async function parada(letra: string, validadeS = 8 * 3600) {
  const contaId = banco.conta(`${letra.toLowerCase()}@exemplo.com`).id;
  const login = blob(`${letra}1`, true, validadeS, m.relogio.agora());
  await gravarNoCofre(contaId, login, 3);
  const id = contaEstacionada(m, letra, 5, { contaId });
  e().contas[id]!.versaoCofre = 3;
  m.cred.d.set(pasta(id), login);
  return { id, contaId };
}

async function voltas(n: number, passoS = 15) {
  for (let i = 0; i < n; i++) {
    m.relogio.t += passoS;
    await m.agente.busca();
    await m.agente.esperar();
  }
}

describe("a posse que o agente lembra tem hora", () => {
  test("dormiu, e a conta em uso foi dada à mão a outro computador, que a renovou: nada daqui renova o login dela", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    m.relogio.t += 6 * 3600; // dormiu; o acesso de A venceu
    // o painel deu A ao outro computador e B a este; o outro pegou A pelo cofre e a renovou
    banco.atribuir("pc-1", b.contaId, "pedido pelo painel");
    banco.atribuir("pc-2", aId, "pedido pelo painel");
    const outro = new NuvemFalsa(banco, "pc-2");
    const p = await outro.pegarPosse(aId, "uso", 6 * 3600);
    assert.equal(p.ok, true, "preparo: a posse daqui venceu na nuvem");
    await gravarNoCofre(aId, girar(await noCofre(aId), "pc-2")!, p.cofre!.versao + 1);
    // acordou: a troca para B acontece, e as leituras das paradas seguem
    await voltas(1);
    assert.equal(e().ativa, b.id);
    assert.equal(posse().temPosse(a), false, "a posse que ele lembra é de antes de dormir");
    for (let i = 0; i < 30; i++) {
      m.relogio.t += 15;
      await m.agente.ciclo();
      await m.agente.busca();
      await m.agente.esperar();
    }
    assert.deepEqual(queimas, [], "o login de A é do outro computador agora");
    assert.equal(e().contas[a]!.precisaLogin, false);
    assert.equal(renovacaoDe(await noCofre(aId)), "r-A2", "o cofre segue com o do outro computador");
  });

  test("a posse vence na hora: antes dela vale, depois não, para a leitura, a renovação e o relato de uso", async () => {
    const { a } = await preparar();
    m.relogio.t += 119;
    assert.equal(posse().temPosse(a), true);
    assert.equal(posse().temPosseDeUso(a), true);
    m.relogio.t += 1;
    assert.equal(posse().temPosse(a), false);
    assert.equal(posse().temPosseDeUso(a), false);
    assert.equal(posse().motivoNaMao(a), undefined);
  });

  test("a hora conta do pedido, não da resposta: a nuvem que demora não alonga a posse", async () => {
    await preparar();
    const b = await parada("B");
    const pegar = nuvem.pegarPosse.bind(nuvem);
    nuvem.pegarPosse = async (...args) => {
      const r = await pegar(...args);
      m.relogio.t += 50;
      return r;
    };
    await posse().pegar(b.id, "renovacao", 60);
    nuvem.pegarPosse = pegar;
    assert.equal(posse().temPosse(b.id), true);
    m.relogio.t += 10;
    assert.equal(posse().temPosse(b.id), false);
    assert.equal(banco.donoDaPosse(b.contaId), null, "na nuvem também venceu");
  });

  test("com a busca de sempre, a posse da conta em uso segue valendo, sem pedido novo", async () => {
    const { a, aId } = await preparar();
    const antes = chamadas("pegarPosse", aId);
    await voltas(60, 10);
    assert.equal(posse().temPosseDeUso(a), true);
    assert.equal(chamadas("pegarPosse", aId), antes);
    assert.equal(banco.donoDaPosse(aId), "pc-1");
  });

  test("a nuvem fora do ar por 3 minutos: na volta, a posse é pedida uma vez e segue", async () => {
    const { a, aId } = await preparar();
    banco.foraDoAr = true;
    await voltas(12);
    assert.equal(posse().temPosse(a), false, "a nuvem já a deixou vencer");
    banco.foraDoAr = false;
    const antes = chamadas("pegarPosse", aId);
    await voltas(4);
    assert.equal(chamadas("pegarPosse", aId), antes + 1);
    assert.equal(posse().temPosseDeUso(a), true);
    assert.equal(e().ativa, a);
  });

  test("a resposta da busca não ressuscita a posse que já venceu aqui: ela é pedida de novo, com o cofre conferido", async () => {
    const { a, aId } = await preparar();
    m.relogio.t += 600;
    posse().usoRenovado(aId, m.relogio.agora());
    assert.equal(posse().temPosse(a), false);
    const antes = chamadas("pegarPosse", aId);
    await voltas(1);
    assert.equal(chamadas("pegarPosse", aId), antes + 1);
  });

  test("quem segura a conta em uso enquanto a troca não firma a perde quando para de pedir", async () => {
    const { a } = await preparar();
    assert.equal(await posse().segurar(a, 0), true);
    assert.equal(posse().motivoNaMao(a), "renovacao");
    m.relogio.t += 121;
    assert.equal(posse().temPosse(a), false);
  });

  test("a nuvem já mandou outra, e a em uso é registrada de novo: ela não é solta debaixo das sessões", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    assert.equal(e().ativa, a, "preparo: a que a nuvem mandou ainda não entrou");
    const soltas = chamadas("soltarPosse", aId);
    assert.equal(await posse().registrarNaNuvem(a), true);
    assert.equal(chamadas("soltarPosse", aId), soltas);
    assert.equal(banco.donoDaPosse(aId), "pc-1");
    assert.equal(posse().temPosse(a), true);
    assert.equal(posse().temPosseDeUso(a), false, "na nuvem ela já não é a de uso, a que a busca renova");
  });
});

describe("a conta trocada por fora do agente", () => {
  /** A principal passa a ter o login de B sem o agente trocar (o login novo gravado e não relido, ou um /login à mão). */
  function porFora() {
    m.cred.d.set("principal", blob("B1", true, 8 * 3600, m.relogio.agora()));
  }

  test("a nuvem já queria a nova: a de antes volta ao cofre com o último login dela e é solta", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    // as sessões renovaram A pouco antes, e este login ainda não subiu
    m.cred.d.set("principal", girar(m.cred.agora("principal"), "sessão")!);
    await m.agente.ciclo();
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    porFora();
    await m.agente.ciclo();
    assert.equal(e().ativa, b.id, "preparo: a mudança por fora foi vista");
    await voltas(4);
    assert.equal(renovacaoDe(await noCofre(aId)), "r-A2", "quem pegar a conta recebe o login que ainda renova");
    assert.equal(banco.donoDaPosse(aId), null);
    assert.equal(posse().ocupada(a), false, "nem na memória ela segue com este computador");
    assert.equal(posse().temPosseDeUso(b.id), true);
  });

  test("a pasta da que saiu já tem um login mais novo que o último visto: ele não é trocado pelo velho", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    // uma sessão renovou A no meio da troca, que copiou o novo para a pasta, gravou o de B e não conseguiu reler
    m.cred.d.set(pasta(a), girar(m.cred.agora("principal"), "sessão")!);
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    porFora();
    await m.agente.ciclo();
    assert.equal(e().ativa, b.id, "preparo: a mudança por fora foi vista");
    assert.equal(renovacaoDe(m.cred.agora(pasta(a))), "r-A2");
    await voltas(4);
    assert.equal(renovacaoDe(await noCofre(aId)), "r-A2");
    assert.equal(banco.donoDaPosse(aId), null);
  });

  test("a nuvem ainda quer a de antes: a busca a repõe, e ela segue com este computador, fora da lista de saída", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    porFora();
    await m.agente.ciclo();
    assert.equal(e().ativa, b.id);
    await voltas(8);
    assert.equal(e().ativa, a);
    assert.equal(posse().temPosseDeUso(a), true);
    assert.equal(banco.donoDaPosse(aId), "pc-1");
    assert.equal(e().saidasPendentes?.[a], undefined);
    assert.equal(posse().ocupada(b.id), false, "e a que entrou por fora volta ao cofre");
  });

  test("em modo sombra, a mudança por fora não mexe em lista nenhuma", async () => {
    banco = new BancoFalso();
    nuvem = new NuvemFalsa(banco, "pc-1");
    m = await montar({ nuvem, sombra: true });
    banco.agora = () => m.relogio.agora();
    const a = await ativaEm(m, "A", 10, banco.conta("a@exemplo.com").id);
    porFora();
    await m.agente.trocador.conferirPrincipal();
    assert.equal(e().saidasPendentes?.[a], undefined);
  });
});

describe("a faxina da partida", () => {
  const partida = () => {
    posse().posses.clear();
    (m.agente as unknown as { possesLimpas: boolean }).possesLimpas = false;
  };

  /** O agente caiu com B na mão, com um login que renovou e não chegou ao cofre. */
  async function caiuComB() {
    await preparar();
    // o login de antes, perto de vencer: o renovado vence depois dele, e é assim que se sabe qual dos dois é o mais novo
    const b = await parada("B", 1800);
    await nuvem.pegarPosse(b.contaId, "renovacao", 600);
    m.cred.d.set(pasta(b.id), girar(m.cred.agora(pasta(b.id)), "pc-1")!);
    partida();
    return b;
  }

  test("a devolução cai por rede: a conta não é solta, e na volta da rede o login sobe antes", async () => {
    const b = await caiuComB();
    const c = await parada("C");
    await nuvem.pegarPosse(c.contaId, "renovacao", 600);
    const devolver = nuvem.devolverCofre.bind(nuvem);
    nuvem.devolverCofre = async (id, ...resto) => (id === b.contaId ? semRede() : devolver(id, ...resto));
    await voltas(1);
    assert.equal(chamadas("soltarPosse", b.contaId), 0, "solta agora, o cofre daria a outro computador um login que não renova");
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1");
    assert.equal(banco.donoDaPosse(c.contaId), null, "a que não falhou não espera por ela");
    assert.equal(posse().temPosse(b.id), false, "nem conta como posse na mão");
    nuvem.devolverCofre = devolver;
    await voltas(3);
    assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2");
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(e().saidasPendentes?.[b.id], undefined);
  });

  test("a rede que segue fora: tenta de novo com espaço, e não a cada busca", async () => {
    const b = await caiuComB();
    let vezes = 0;
    nuvem.devolverCofre = (async () => {
      vezes++;
      return semRede();
    }) as never;
    await voltas(24, 5); // 2 minutos
    delete (nuvem as Partial<NuvemFalsa>).devolverCofre;
    assert.ok(vezes >= 3 && vezes <= 5, `uma a cada 30 s: ${vezes}`);
    assert.equal(chamadas("soltarPosse", b.contaId), 0);
  });

  test("a nuvem que demora: a passada para na primeira, os 30 s contam do fim dela, e a seguinte começa pela que faltou", async () => {
    const b = await caiuComB();
    const c = await parada("C");
    await nuvem.pegarPosse(c.contaId, "renovacao", 600);
    const tentadas: string[] = [];
    nuvem.devolverCofre = (async (id: string) => {
      tentadas.push(id);
      m.relogio.t += 30; // o prazo inteiro da chamada
      return semRede();
    }) as never;
    await voltas(1, 5);
    assert.deepEqual(tentadas, [b.contaId], "as outras não seguram a busca, que ainda cuida da conta em uso");
    await voltas(1, 5);
    assert.equal(tentadas.length, 1);
    await voltas(1, 30);
    assert.deepEqual(tentadas, [b.contaId, c.contaId]);
  });

  test("a nuvem que não aceita a devolução por 10 minutos: a faxina desiste sem soltar, e a leitura das paradas sobe o login", async () => {
    const b = await caiuComB();
    let vezes = 0;
    nuvem.devolverCofre = (async () => {
      vezes++;
      return semRede();
    }) as never;
    await voltas(21, 30);
    const ate = vezes;
    assert.ok(ate >= 18, `insistiu os 10 minutos inteiros (${ate} vezes)`);
    await voltas(4, 30);
    assert.equal(vezes, ate, "a posse de antes já venceu na nuvem: não há o que soltar");
    assert.equal(chamadas("soltarPosse", b.contaId), 0);
    assert.equal(banco.donoDaPosse(b.contaId), null);
    delete (nuvem as Partial<NuvemFalsa>).devolverCofre;
    m.relogio.t += 300;
    await m.agente.ciclo();
    await m.agente.esperar();
    assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2");
  });

  test("o login daqui não se lê, ou a chave do cofre não carregou: a conta não é solta, e o login sobe quando der", async () => {
    for (const falha of ["chaveiro", "chave"] as const) {
      const b = await caiuComB();
      const cred = m.cred as unknown as { lerEstrito?: (entrada: string) => Promise<Blob | null> };
      const p = posse() as unknown as { chave: () => Buffer | null };
      const chave = p.chave;
      if (falha === "chave") p.chave = () => null;
      else {
        cred.lerEstrito = async (entrada) => {
          if (entrada === pasta(b.id)) throw new Error("o chaveiro não respondeu");
          return m.cred.ler(entrada);
        };
      }
      await voltas(1);
      assert.equal(chamadas("soltarPosse", b.contaId), 0, `${falha}: solta agora, o cofre daria o login de antes`);
      assert.equal(banco.donoDaPosse(b.contaId), "pc-1", falha);
      p.chave = chave;
      delete cred.lerEstrito;
      await voltas(3);
      assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2", falha);
      assert.equal(banco.donoDaPosse(b.contaId), null, falha);
      m.limpar();
    }
  });

  test("sem login renovável aqui, não há o que subir: a conta é solta já", async () => {
    const b = await caiuComB();
    m.cred.d.set(pasta(b.id), blob("", false, -60, m.relogio.agora()));
    await voltas(1);
    assert.equal(banco.donoDaPosse(b.contaId), null);
  });

  test("a versão do cofre andou sem o agente anotar: vale o login mais novo dos dois, e a conta é solta", async () => {
    const b = await caiuComB();
    banco.contas.get(b.contaId)!.cofre!.versao = 3;
    e().contas[b.id]!.versaoCofre = 2; // o estado gravado é o de antes da última subida
    await voltas(3);
    assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2");
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(posse().ocupada(b.id), false);
  });

  test("uma posse curta da mesma conta rodando na hora: a faxina não solta a conta debaixo dela", async () => {
    const b = await caiuComB();
    let segue!: () => void;
    const curta = posse().com(b.id, "leitura", () => new Promise<void>((r) => (segue = r)));
    for (let i = 0; i < 50 && !segue; i++) await new Promise((r) => setImmediate(r));
    await m.agente.busca();
    assert.equal(chamadas("soltarPosse", b.contaId), 0);
    segue();
    await curta;
    assert.equal(renovacaoDe(await noCofre(b.contaId)), "r-B2", "quem devolve e solta é a posse curta");
    assert.equal(banco.donoDaPosse(b.contaId), null);
  });
});

describe("a conta em uso que a nuvem não deixa na posse deste computador", () => {
  test("a posse faltou, voltou e faltou de novo: um aviso de cada vez, e nenhum repetido (0.33.8)", async () => {
    const { aId } = await preparar();
    const avisos = () => e().eventos.filter((x) => /não deu a posse/.test(x.texto)).length;
    const buscas = async (n: number) => {
      for (let i = 0; i < n; i++) {
        await m.relogio.avancar(5_000);
        await m.agente.busca();
        await m.agente.esperar();
      }
    };
    const faltou = async () => {
      // a nuvem mandou a conta para cá, e o computador de antes ainda não a soltou
      banco.posse.set(aId, { pc: "pc-2", motivo: "uso", expira: m.relogio.agora() + 60_000 });
      posse().posses.clear();
      await buscas(4);
      return avisos();
    };
    assert.equal(await faltou(), 1);
    // no pedido da própria busca, e logo em seguida ela se perde; e por outro caminho, sem a busca pedir
    for (const n of [1, 2]) {
      banco.posse.delete(aId);
      if (n === 2) await posse().pegar(e().ativa!, "uso");
      await buscas(1);
      assert.equal(posse().temPosseDeUso(e().ativa!), true, "preparo: a posse voltou");
      assert.equal(avisos(), n);
      assert.equal(await faltou(), n + 1);
    }
    // outra conta entrou em uso no meio, e a de antes voltou
    const a = e().ativa;
    e().ativa = null;
    await buscas(1);
    e().ativa = a;
    assert.equal(await faltou(), 4);
  });
});
