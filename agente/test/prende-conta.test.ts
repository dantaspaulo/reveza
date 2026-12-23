// O que prendia conta ou login (0.31.0): a troca que falha soltava a conta em uso, a posse que não se soltava ficava só
// na memória, a chamada à nuvem sem prazo parava a busca, o login vencido que não renova voltava sem fim ao assistente, e
// a conta que renova, mas não deixa ler o uso, passava a pedir login.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { aadConta, cifrarLogin } from "../src/cofre/cifra.js";
import { lerChave } from "../src/ligar.js";
import { abrirCofre } from "../src/posse.js";
import { buscarComPrazo, rpcSupabase } from "../src/nuvem/supabase.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { loginRespondeu, tipoDaRecusa } from "../src/recusa.js";
import { ERRO_LOGIN_VENCIDO, LOGIN_MORTO, PEDIR_LOGIN_APOS_S } from "../src/troca.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, type Montado } from "./falsos.js";

/** O assistente respondeu com o login daquela pasta. */
const ok = { codigo: 0, saida: '{"type":"result","subtype":"success","is_error":false,"result":"ok"}', erro: "" };
const SO_MCP = { mcpOAuth: { servidor: { accessToken: "mcp-da-maquina" } } };
let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());
const e = () => m.agente.estado;
const chamadas = (fn: string, contaId: string) => banco.chamadas.filter((c) => c.fn === fn && c.args[0] === contaId).length;
const eventos = (re: RegExp) => e().eventos.filter((x) => re.test(x.texto)).length;

async function gravarNoCofre(contaId: string, tok: string, versao: number, validadeS: number) {
  const k = (await lerChave(m.guarda))!;
  const { cifrado, nonce } = cifrarLogin(k, aadConta(contaId, versao), blob(tok, true, validadeS, m.relogio.agora()));
  banco.contas.get(contaId)!.cofre = { cifrado, nonce, versao, expira_em: new Date((m.relogio.agora() + validadeS) * 1000).toISOString() };
}

async function preparar() {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem });
  banco.agora = () => m.relogio.agora();
  const a = await ativaEm(m, "A", 10);
  await m.agente.esperar();
  await m.agente.busca();
  return { a, aId: e().contas[a]!.contaId! };
}

async function noCofre(contaId: string) {
  const c = banco.contas.get(contaId)!;
  return abrirCofre((await lerChave(m.guarda))!, contaId, c.email, c.cofre!)?.claudeAiOauth?.accessToken;
}

/** A nuvem fora do ar só para estas chamadas, enquanto `fn` roda. */
async function semRedeEm(funcoes: ("soltarPosse" | "devolverCofre")[], fn: () => Promise<unknown>) {
  for (const f of funcoes) {
    nuvem[f] = (async () => {
      throw new ErroNuvem("fetch failed", true);
    }) as never;
  }
  await fn();
  for (const f of funcoes) delete (nuvem as Partial<NuvemFalsa>)[f];
}

/** Uma conta parada deste computador, com o mesmo login no cofre. */
async function parada(letra: string, validadeS = 28_800) {
  const contaId = banco.conta(`${letra.toLowerCase()}@exemplo.com`).id;
  await gravarNoCofre(contaId, `${letra}1`, 3, validadeS);
  const id = contaEstacionada(m, letra, 5, { contaId });
  e().contas[id]!.versaoCofre = 3;
  m.cred.d.set(e().contas[id]!.pasta, blob(`${letra}1`, true, validadeS, m.relogio.agora()));
  return { id, contaId };
}

/** Com um defeito no prazo, a chamada nunca termina: o teste falha pelo nome, em vez de parar o arquivo inteiro. */
const PRESA = "a chamada não terminou no prazo do teste";
const noMaximo = <T>(p: Promise<T>, ms = 5_000): Promise<T> => {
  let relogio: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, recusar) => {
    relogio = setTimeout(() => recusar(new Error(PRESA)), ms);
  });
  return Promise.race([p, limite]).finally(() => clearTimeout(relogio));
};
const terminouSozinha = (x: unknown) => (x as Error).message !== PRESA;

async function voltas(n: number, passoMs = 15_000) {
  for (let i = 0; i < n; i++) {
    await m.relogio.avancar(passoMs);
    await m.agente.busca();
  }
}

describe("a troca que falha não solta a conta em uso", () => {
  test("a nuvem mandou outra conta que não entra: a em uso segue com este computador, e outro não a pega", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    m.cred.d.set(e().contas[b.id]!.pasta, blob("B1", false, 28_800, m.relogio.agora())); // sem renovação: não entra
    banco.contas.get(b.contaId)!.cofre = null;
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await voltas(20); // 5 min, mais que os 2 min da posse
    assert.equal(e().ativa, a, "a troca não aconteceu");
    assert.equal(banco.donoDaPosse(aId), "pc-1");
    const outro = await new NuvemFalsa(banco, "pc-2").pegarPosse(aId, "leitura", 60);
    assert.equal(outro.ok, false, "outro computador renovaria o login que as sessões daqui usam");
  });

  test("a posse que não vem da nuvem também conta como troca que falhou, sem uma chamada por busca", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    await new NuvemFalsa(banco, "pc-2").pegarPosse(b.contaId, "leitura", 600);
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const antes = chamadas("pegarPosse", aId);
    await voltas(20);
    assert.equal(e().ativa, a);
    assert.equal(banco.donoDaPosse(aId), "pc-1");
    const vezes = chamadas("pegarPosse", aId) - antes;
    assert.ok(vezes >= 4 && vezes <= 8, `uma a cada 45 s, mais ou menos: ${vezes}`);
  });

  test("o login renovado pelas sessões enquanto a troca não firma sobe ao cofre", async () => {
    const { aId } = await preparar();
    const b = await parada("B");
    await new NuvemFalsa(banco, "pc-2").pegarPosse(b.contaId, "leitura", 6000);
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await voltas(12);
    const antes = banco.contas.get(aId)!.cofre!.versao;
    m.cred.d.set("principal", blob("A2", true, 28_800, m.relogio.agora()));
    await m.agente.ciclo();
    await voltas(6);
    assert.equal(banco.contas.get(aId)!.cofre!.versao, antes + 1);
  });

  test("a nuvem voltou atrás: a conta em uso pega de novo a posse de uso, a que a busca renova", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    await new NuvemFalsa(banco, "pc-2").pegarPosse(b.contaId, "leitura", 6000);
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await voltas(4);
    assert.equal(banco.posse.get(aId)!.motivo, "renovacao");
    banco.atribuir("pc-1", aId, "a de antes serve");
    await voltas(1);
    assert.equal(banco.posse.get(aId)!.motivo, "uso");
    assert.equal(m.agente.posse!.posses.get(a), "uso");
    await voltas(12);
    assert.equal(banco.donoDaPosse(aId), "pc-1");
  });

  test("a nuvem deu a conta em uso a outro computador: este não a segura", async () => {
    const { aId } = await preparar();
    const b = await parada("B");
    await new NuvemFalsa(banco, "pc-3").pegarPosse(b.contaId, "leitura", 6000);
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    banco.atribuir("pc-2", aId, "pedido pelo painel");
    await voltas(12);
    assert.equal(banco.donoDaPosse(aId), null, "a posse venceu, e o outro computador pode pegá-la");
  });

  test("a conta em uso só atribuída a outro computador ainda manda ao cofre o login renovado aqui; com ele já nela, não vale mais", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    await new NuvemFalsa(banco, "pc-3").pegarPosse(b.contaId, "leitura", 6000);
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    banco.atribuir("pc-2", aId, "pedido pelo painel");
    await voltas(1); // a nuvem já recusou segurar a conta aqui
    const antes = banco.contas.get(aId)!.cofre!.versao;
    m.cred.d.set("principal", blob("A2", true, 40_000, m.relogio.agora()));
    await m.agente.ciclo();
    await voltas(4);
    assert.equal(banco.contas.get(aId)!.cofre!.versao, antes + 1, "a posse daqui ainda não venceu: o cofre recebe o login novo");
    await m.relogio.avancar(130_000);
    assert.equal((await new NuvemFalsa(banco, "pc-2").pegarPosse(aId, "uso", 6000)).ok, true);
    await voltas(1);
    banco.atribuir("pc-2", null);
    await voltas(1);
    assert.equal(m.agente.posse!.temPosse(a), false, "outro computador está com ela");
  });

  test("a troca que para num erro (o chaveiro recusou gravar) também segura a conta em uso", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const gravar = m.cred.gravar.bind(m.cred);
    m.cred.gravar = async (onde, login) => {
      if (onde === "principal") throw new Error("o chaveiro recusou");
      return gravar(onde, login);
    };
    await voltas(1);
    assert.equal(banco.posse.get(aId)!.motivo, "renovacao", "segura na mesma busca do erro, sem esperar a tentativa seguinte");
    await voltas(19); // 5 min ao todo, mais que os 2 min da posse
    assert.equal(e().ativa, a);
    assert.equal(banco.donoDaPosse(aId), "pc-1");
  });

  test("conta em uso que pede login não fica segura: alguém pode entrar nela de novo em outro computador", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    await new NuvemFalsa(banco, "pc-3").pegarPosse(b.contaId, "leitura", 6000);
    e().contas[a]!.precisaLogin = true;
    banco.atribuir("pc-1", b.contaId, "a de antes pede login");
    await voltas(12);
    assert.equal(banco.donoDaPosse(aId), null);
  });
});

describe("a posse que a nuvem não soltou", () => {
  test("rede caindo na hora de soltar: a leitura seguinte pede a posse de novo e traz o login mais novo do cofre", async () => {
    await preparar();
    const b = await parada("B");
    const posse = m.agente.posse!;
    const soltar = nuvem.soltarPosse.bind(nuvem);
    nuvem.soltarPosse = async () => {
      throw new ErroNuvem("fetch failed", true);
    };
    assert.equal(await posse.com(b.id, "leitura", async () => true), true);
    nuvem.soltarPosse = soltar;
    assert.equal(posse.temPosse(b.id), false, "o que a nuvem não confirmou não conta como posse na mão");
    // outro computador ficou com a conta, renovou o login dela e a devolveu
    banco.posse.delete(b.contaId);
    await gravarNoCofre(b.contaId, "B9", 4, 40_000);
    const antes = chamadas("pegarPosse", b.contaId);
    const lido = await posse.com(b.id, "leitura", async () => m.cred.token(e().contas[b.id]!.pasta));
    assert.equal(chamadas("pegarPosse", b.contaId), antes + 1);
    assert.equal(lido, "B9", "com a cópia velha, este computador queimaria o login do outro");
    assert.equal(banco.donoDaPosse(b.contaId), null, "e solta no fim");
  });

  test("a busca seguinte solta o que ficou, sem mandar o login de novo ao cofre", async () => {
    await preparar();
    const b = await parada("B");
    const soltar = nuvem.soltarPosse.bind(nuvem);
    nuvem.soltarPosse = async () => {
      throw new ErroNuvem("fetch failed", true);
    };
    await m.agente.posse!.com(b.id, "leitura", async () => true);
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1");
    nuvem.soltarPosse = soltar;
    const subidas = chamadas("devolverCofre", b.contaId);
    await m.agente.busca();
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(chamadas("devolverCofre", b.contaId), subidas);
    assert.equal(m.agente.posse!.ocupada(b.id), false, "sai da lista de saída");
  });

  test("a que saiu de uso subiu ao cofre e não se soltou: fica na lista até a nuvem confirmar", async () => {
    const { a, aId } = await preparar();
    const b = await parada("B");
    const soltar = nuvem.soltarPosse.bind(nuvem);
    nuvem.soltarPosse = async () => {
      throw new ErroNuvem("fetch failed", true);
    };
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await voltas(4);
    assert.equal(e().ativa, b.id);
    assert.equal(m.agente.posse!.ocupada(a), true);
    nuvem.soltarPosse = soltar;
    await voltas(1);
    assert.equal(m.agente.posse!.ocupada(a), false);
    assert.equal(banco.donoDaPosse(aId), null);
  });
});

describe("a posse sem confirmação não perde login nem conta", () => {
  test("nem a devolução nem o soltar passaram: na busca seguinte o login sobe antes de a conta ser solta", async () => {
    await preparar();
    const b = await parada("B");
    const posse = m.agente.posse!;
    await posse.pegar(b.id, "renovacao");
    m.cred.d.set(e().contas[b.id]!.pasta, blob("B2", true, 40_000, m.relogio.agora()));
    await semRedeEm(["devolverCofre", "soltarPosse"], async () => {
      assert.equal(await posse.devolver(b.id).catch(() => false), false);
      await posse.soltar(b.id).catch(() => undefined);
    });
    assert.equal(await noCofre(b.contaId), "B1");
    await voltas(1);
    assert.equal(await noCofre(b.contaId), "B2", "o cofre com o login de antes daria uma conta morta a quem a pegasse");
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(posse.ocupada(b.id), false);
  });

  test("renovada depois de subir e sem o soltar confirmado: o login mais novo também sobe", async () => {
    await preparar();
    const b = await parada("B");
    const posse = m.agente.posse!;
    await posse.pegar(b.id, "renovacao");
    assert.equal(await posse.devolver(b.id), true);
    m.cred.d.set(e().contas[b.id]!.pasta, blob("B2", true, 40_000, m.relogio.agora()));
    posse.renovadas.add(b.id);
    await semRedeEm(["soltarPosse"], () => posse.soltar(b.id).catch(() => undefined));
    await voltas(1);
    assert.equal(await noCofre(b.contaId), "B2");
    assert.equal(banco.donoDaPosse(b.contaId), null);
  });

  test("a conta que voltou a ser a em uso antes da confirmação pega a posse de novo", async () => {
    const { a, aId } = await preparar();
    const posse = m.agente.posse!;
    await semRedeEm(["soltarPosse"], () => posse.soltar(a).catch(() => undefined));
    assert.equal(posse.temPosse(a), false);
    await voltas(1);
    assert.equal(posse.temPosse(a), true, "sem a posse, o login renovado não subiria e o uso não seria relatado");
    assert.equal(banco.donoDaPosse(aId), "pc-1");
  });
});

describe("a troca que não firma não deixa posse esquecida nem login para trás", () => {
  /** Troca o `trocar` por um que para num erro; `antes` roda primeiro. */
  function trocaQuePara(erro = "o chaveiro recusou", antes: () => Promise<unknown> = async () => undefined) {
    const trocar = m.agente.trocador.trocar;
    m.agente.trocador.trocar = async () => {
      await antes();
      throw new Error(erro);
    };
    return () => (m.agente.trocador.trocar = trocar);
  }

  test("a troca que para num erro: a conta que não entrou não fica na mão só na memória", async () => {
    const { a } = await preparar();
    const b = await parada("B");
    const posse = m.agente.posse!;
    const volta = trocaQuePara();
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await voltas(1);
    volta();
    banco.atribuir("pc-1", null);
    await voltas(2);
    assert.equal(e().ativa, a);
    assert.equal(posse.temPosse(b.id), false, "dois computadores poderiam renovar o mesmo login");
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(posse.ocupada(b.id), false);
  });

  test("a troca que para num erro espera 1 minuto para tentar de novo, e o erro segue no registro", async () => {
    await preparar();
    const b = await parada("B");
    let vezes = 0;
    trocaQuePara("o chaveiro recusou", async () => vezes++);
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await voltas(9);
    assert.ok(vezes >= 2 && vezes <= 3, `em pouco mais de 2 min: ${vezes}`);
    assert.ok(m.log.linhas.some((l) => /o chaveiro recusou/.test(l)));
  });

  test("o erro que vem depois de a conta entrar não solta a que passou a ser a em uso", async () => {
    await preparar();
    const b = await parada("B");
    const trocar = m.agente.trocador.trocar.bind(m.agente.trocador);
    m.agente.trocador.trocar = async (...args) => {
      await trocar(...args);
      throw new Error("o disco encheu");
    };
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await voltas(1);
    assert.equal(e().ativa, b.id);
    assert.equal(m.agente.posse!.temPosseDeUso(b.id), true);
    assert.equal(chamadas("soltarPosse", b.contaId), 0);
  });

  test("a troca não firmou e o login não subiu: a conta só é solta depois de ele subir", async () => {
    await preparar();
    const b = await parada("B");
    m.agente.trocador.trocar = async (id: string) => {
      m.cred.d.set(e().contas[id]!.pasta, blob("B2", true, 40_000, m.relogio.agora())); // renovada no caminho
      return { ok: false, erro: "a conferência não respondeu" };
    };
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await semRedeEm(["devolverCofre"], () => voltas(1));
    assert.equal(await noCofre(b.contaId), "B1");
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1", "com o cofre velho, quem a pegasse receberia um login que já não renova");
    banco.atribuir("pc-1", null);
    await voltas(1);
    assert.equal(await noCofre(b.contaId), "B2");
    assert.equal(banco.donoDaPosse(b.contaId), null);
  });

  test("a troca não firmou e a chave daqui não é a da instalação: a conta não conta como na mão, nem é pedida sem parar", async () => {
    await preparar();
    const b = await parada("B");
    banco.cofreImpressao = "f".repeat(32);
    banco.config = { ...banco.config, cofre_impressao: "f".repeat(32) };
    await voltas(1);
    m.agente.trocador.trocar = async () => ({ ok: false, erro: "a conferência não respondeu" });
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    await voltas(1);
    const posse = m.agente.posse!;
    assert.equal(posse.temPosse(b.id), false, "a posse vence na nuvem em 2 min, e o agente seguiria renovando sem ela");
    await voltas(6); // a segunda tentativa, 1 minuto depois, também não firma
    assert.equal(chamadas("pegarPosse", b.contaId), 2);
    assert.equal(posse.temPosse(b.id), false);
    banco.atribuir("pc-1", null);
    const pedidas = chamadas("pegarPosse", b.contaId);
    await voltas(12);
    assert.equal(posse.temPosse(b.id), false);
    assert.equal(chamadas("pegarPosse", b.contaId), pedidas);
    assert.equal(banco.donoDaPosse(b.contaId), null, "outro computador pode ficar com ela");
    assert.equal(chamadas("devolverCofre", b.contaId), 0);
  });

  test("a troca não firmou e o cofre já tem o login mais novo: solta na hora, sem subir nada", async () => {
    await preparar();
    const b = await parada("B");
    await gravarNoCofre(b.contaId, "B9", 3, 90_000); // a mesma versão daqui, com o vencimento de um login posterior
    m.agente.trocador.trocar = async () => ({ ok: false, erro: "a conferência não respondeu" });
    banco.atribuir("pc-1", b.contaId, "a outra tem mais folga");
    const subidas = chamadas("devolverCofre", b.contaId);
    await voltas(1);
    assert.equal(banco.donoDaPosse(b.contaId), null);
    assert.equal(chamadas("devolverCofre", b.contaId), subidas);
  });

  test("ao desligar, a parada cujo login não subiu segue na mão e volta à lista na próxima partida", async () => {
    await preparar();
    const b = await parada("B");
    await m.agente.posse!.pegar(b.id, "renovacao");
    m.cred.d.set(e().contas[b.id]!.pasta, blob("B2", true, 40_000, m.relogio.agora()));
    await semRedeEm(["devolverCofre"], () => m.agente.desligar());
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1");
    assert.notEqual(e().saidasPendentes?.[b.id], undefined, "o estado guarda a saída");
  });

  test("a rede caindo na faxina da partida não põe as contas paradas na lista de saída", async () => {
    await preparar();
    const b = await parada("B");
    m.agente.posse!.posses.delete(b.id);
    (m.agente as unknown as { possesLimpas: boolean }).possesLimpas = false;
    await semRedeEm(["devolverCofre", "soltarPosse"], () => voltas(1));
    assert.equal(e().saidasPendentes?.[b.id], undefined);
    assert.equal(m.agente.posse!.ocupada(b.id), false);
  });
});

describe("chamada à nuvem com prazo", () => {
  test("a nuvem que aceita a conexão e não responde: a chamada termina no prazo, como falta de rede", async () => {
    const mudo = http.createServer(() => undefined);
    await new Promise<void>((r) => mudo.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(mudo.address() as AddressInfo).port}`;
    try {
      const rpc = await rpcSupabase({ url, chavePublica: "publica", email: "pc@exemplo.com", senha: "s".repeat(40) }, false, 200);
      const inicio = Date.now();
      await assert.rejects(noMaximo(rpc.chamar("agente_ola", {})), (x: unknown) => x instanceof ErroNuvem && x.semRede);
      assert.ok(Date.now() - inicio < 10_000);
    } finally {
      mudo.closeAllConnections();
      mudo.close();
    }
  });

  test("a resposta que começa e para no meio também tem prazo; quem chama com o próprio sinal segue podendo cancelar", async () => {
    const meia = http.createServer((_q, r) => {
      r.writeHead(200, { "content-type": "application/json" });
      r.write("{");
    });
    await new Promise<void>((r) => meia.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(meia.address() as AddressInfo).port}`;
    try {
      const r = await buscarComPrazo(200)(url);
      await assert.rejects(noMaximo(r.text()), terminouSozinha);
      const c = new AbortController();
      const pedido = buscarComPrazo(60_000)(url, { signal: c.signal }).then((x) => x.text());
      c.abort();
      await assert.rejects(noMaximo(pedido), terminouSozinha);
    } finally {
      meia.closeAllConnections();
      meia.close();
    }
  });
});

describe("conta em uso vencida que não renova", () => {
  /** O login em uso venceu e nada o renova; o assistente não diz que ele morreu. */
  async function vencida() {
    const r = await preparar();
    await m.relogio.avancar(7_200_000);
    m.cli.aoRenovar = () => ({ codigo: 1, saida: "", erro: "serviço fora" });
    return r;
  }

  test("o mesmo login morto não volta à principal de 10 em 10 minutos; depois de 3 horas, a conta pede login", async () => {
    const { a, aId } = await vencida();
    m.api.recusados.add("A1");
    const antes = eventos(/^Pus /);
    let quando: number | null = null;
    const inicio = m.relogio.agora();
    for (let i = 0; i < 26 && quando === null; i++) {
      await m.relogio.avancar(601_000);
      await m.agente.ciclo();
      await m.agente.busca();
      if (e().contas[a]!.precisaLogin) quando = m.relogio.agora() - inicio;
    }
    assert.ok(eventos(/^Pus /) - antes <= 1, `repôs ${eventos(/^Pus /) - antes} vezes o mesmo login`);
    assert.ok(quando !== null && quando >= PEDIR_LOGIN_APOS_S, `pediu login depois de ${quando} s`);
    assert.equal(banco.contas.get(aId)!.precisaLogin, true, "a nuvem fica sabendo e manda outra conta");
    assert.ok(eventos(/venceu e não renovou agora/) <= 1, "um aviso por episódio");
    assert.equal(eventos(/não firmou/), 0, "não houve troca: o alerta dela pararia a atualização dos outros computadores");
  });

  test("o assistente saiu da conta: o login guardado volta uma vez, e só uma, enquanto não renovar", async () => {
    await vencida();
    const antes = eventos(/^Pus /);
    for (let i = 0; i < 6; i++) {
      m.cred.d.set("principal", SO_MCP); // o assistente apaga o login que não renova
      await m.agente.ciclo();
      await m.relogio.avancar(601_000);
      await m.agente.busca();
    }
    assert.equal(eventos(/^Pus /) - antes, 1);
  });

  test("o assistente responde com o login, mesmo vencido no relógio: ele volta sempre que faltar, e a conta não pede login", async () => {
    const { a } = await vencida();
    m.cli.aoRenovar = (_p, tentativa) => (tentativa === 1 ? ok : { codigo: 0, saida: '{"loggedIn":true}', erro: "" });
    const antes = eventos(/^Pus /);
    for (let i = 0; i < 22; i++) {
      m.cred.d.set("principal", SO_MCP);
      await m.agente.ciclo();
      await m.relogio.avancar(601_000);
      await m.agente.busca();
    }
    assert.ok(eventos(/^Pus /) - antes >= 3, `voltou ${eventos(/^Pus /) - antes} vezes`);
    assert.equal(e().contas[a]!.precisaLogin, false);
  });

  test("voltou a renovar: a conta volta na hora, com o login novo", async () => {
    const { a } = await vencida();
    m.api.recusados.add("A1");
    for (let i = 0; i < 4; i++) {
      await m.relogio.avancar(601_000);
      await m.agente.ciclo();
      await m.agente.busca();
    }
    m.cli.aoRenovar = (p) => m.cred.d.set(p, blob("A2", true, 28_800, m.relogio.agora()));
    await m.relogio.avancar(601_000);
    await m.agente.ciclo();
    await m.agente.busca();
    assert.equal(m.cred.token("principal"), "A2");
    assert.equal(e().contas[a]!.precisaLogin, false);
  });

  test("a troca para outra conta vencida que tropeçou na renovação segue como antes: as sessões ainda podem renovar", async () => {
    await preparar();
    const b = await parada("B", 60);
    await m.relogio.avancar(120_000);
    m.cli.aoRenovar = () => ({ codigo: 1, saida: "", erro: "serviço fora" });
    const r = await m.agente.trocador.trocar(b.id, "teste");
    assert.equal(r.ok, true, `não muda quem fica com a conta: ${r.erro ?? ""}`);
    assert.notEqual(r.erro, ERRO_LOGIN_VENCIDO);
  });
});

describe("login que cai sozinho: o motivo fica registrado", () => {
  test("a recusa vira um tipo de uma lista fechada, sem nada da saída do assistente", () => {
    const casos: [string, string][] = [
      ["Failed to authenticate: OAuth session expired and could not be refreshed", "a sessão venceu e não renova"],
      ['{"error":"invalid_grant","refresh_token":"sk-ant-ort01-segredo"}', "token de renovação recusado"],
      ["OAuth token revoked", "login revogado"],
      ['{"loggedIn": false}', "sem login"],
      ["Please run /login", "sem login"],
      ["API Error: 401 invalid authentication credentials", "autenticação recusada"],
      ["Failed to refresh OAuth token: another Claude Code process is refreshing it", "outro processo renovando"],
      ["OAuth access token could not be refreshed: can't save to the macOS Keychain", "não gravou o login"],
      ["You've hit your session limit", "limite de uso"],
      ["fetch failed ENOTFOUND", "rede"],
    ];
    for (const [saida, tipo] of casos) assert.equal(tipoDaRecusa({ codigo: 1, saida, erro: "" }), tipo, saida);
    assert.equal(tipoDaRecusa({ codigo: 3, saida: "sk-ant-oat01-segredo", erro: "" }), "sem motivo conhecido (código 3)");
    assert.equal(tipoDaRecusa(undefined), "sem resposta");
  });

  test("a sessão que venceu e não renova conta como login morto; o tropeço de outro processo, não", () => {
    assert.ok(LOGIN_MORTO.test("OAuth session expired and could not be refreshed"));
    assert.ok(!LOGIN_MORTO.test("OAuth access token could not be refreshed: another Claude Code process is holding the refresh lock"));
    assert.ok(!LOGIN_MORTO.test("OAuth access token could not be refreshed: can't save to the macOS Keychain"));
  });

  test("o registro diz o motivo uma vez por episódio e nunca leva a saída", async () => {
    await preparar();
    const b = await parada("B", 60);
    await m.relogio.avancar(120_000);
    m.cli.aoRenovar = () => ({ codigo: 1, saida: "sk-ant-ort01-segredo invalid_grant", erro: "" });
    await m.agente.posse!.com(b.id, "leitura", () => m.agente.trocador.lerUso(b.id, true));
    await m.agente.posse!.com(b.id, "leitura", () => m.agente.trocador.lerUso(b.id, true));
    const linhas = m.log.linhas.filter((l) => /token de renovação recusado/.test(l));
    assert.equal(linhas.length, 1, m.log.linhas.join("\n"));
    assert.ok(!m.log.linhas.some((l) => /segredo/.test(l)));
  });
});

describe("conta que renova e não deixa ler o uso", () => {
  test("o assistente responde com o login, e a leitura recebe 403: nunca pede login", async () => {
    await preparar();
    const b = await parada("B");
    m.api.statusUso.B = 403;
    m.cli.aoRenovar = (_p, tentativa) => (tentativa === 1 ? ok : { codigo: 0, saida: '{"loggedIn":true}', erro: "" });
    for (let i = 0; i < 10; i++) {
      await m.agente.posse!.com(b.id, "leitura", () => m.agente.trocador.lerUso(b.id, true));
      await m.relogio.avancar(1_801_000);
    }
    assert.equal(e().contas[b.id]!.precisaLogin, false);
    assert.match(e().contas[b.id]!.erro ?? "", /403/);
  });

  test("a conta dada como caída volta a valer quando o assistente responde com ela, mesmo sem a leitura de uso", async () => {
    await preparar();
    const b = await parada("B");
    e().contas[b.id]!.precisaLogin = true;
    m.api.statusUso.B = 403;
    m.cli.aoRenovar = (_p, tentativa) => (tentativa === 1 ? ok : { codigo: 0, saida: '{"loggedIn":true}', erro: "" });
    await m.agente.posse!.com(b.id, "leitura", () => m.agente.trocador.lerUso(b.id, true));
    assert.equal(e().contas[b.id]!.precisaLogin, false);
  });

  test("renova de verdade a cada tentativa e a leitura segue recusada: uma renovação por leitura, e não pede login", async () => {
    await preparar();
    const b = await parada("B");
    m.api.statusUso.B = 401;
    let n = 1;
    // para de renovar na 10ª: com um laço, o teste falha na conta de renovações em vez de nunca terminar
    m.cli.aoRenovar = (p) => (n < 10 ? m.cred.d.set(p, blob(`B${++n}`, true, 28_800 + n, m.relogio.agora())) : { codigo: 1, saida: "", erro: "serviço fora" });
    const antes = m.cli.renovacoes.length;
    await m.agente.posse!.com(b.id, "leitura", () => m.agente.trocador.lerUso(b.id, true));
    assert.equal(m.cli.renovacoes.length - antes, 1, "sem laço de renovação");
    assert.equal(e().contas[b.id]!.precisaLogin, false);
    assert.match(e().contas[b.id]!.erro ?? "", /401/);
  });

  test("a leitura recusada com o login que não responde nem renova segue pedindo login depois de 3 horas", async () => {
    await preparar();
    const b = await parada("B");
    m.api.statusUso.B = 401;
    m.cli.aoRenovar = () => ({ codigo: 1, saida: "", erro: "serviço fora" });
    for (let i = 0; i < 8; i++) {
      await m.agente.posse!.com(b.id, "leitura", () => m.agente.trocador.lerUso(b.id, true));
      await m.relogio.avancar(1_801_000);
    }
    assert.equal(e().contas[b.id]!.precisaLogin, true);
  });

  test("bateu o limite de uso também é login vivo; resposta de erro qualquer, não", () => {
    assert.equal(loginRespondeu(ok), true);
    assert.equal(loginRespondeu({ codigo: 1, saida: '{"type":"result","is_error":true,"result":"You\'ve hit your weekly limit · resets 3pm"}', erro: "" }), true);
    assert.equal(loginRespondeu({ codigo: 1, saida: '{"type":"result","is_error":true,"result":"API Error: 500"}', erro: "" }), false);
    assert.equal(loginRespondeu({ codigo: 0, saida: '{"type":"result","is_error":true,"result":"API Error: 500"}', erro: "" }), false, "saiu com 0, mas a resposta é um erro");
    assert.equal(loginRespondeu({ codigo: 0, saida: '{"loggedIn":true}', erro: "" }), false);
    assert.equal(loginRespondeu(undefined), false);
  });
});
