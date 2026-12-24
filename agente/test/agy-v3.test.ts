// O provedor agy (v3): a conta do agy entra na nuvem (registro com o provedor, 0057), a nuvem decide por ele
// e o agente obedece — com precedência da nuvem sobre a decisão local, e o ciclo local intacto quando a nuvem
// não atribui (ou é de antes da v3). Tudo com fakes e pastas temporárias: nenhum agy de verdade roda aqui.

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Perfil } from "../src/anthropic.js";
import { ClaudeJson } from "../src/claudejson.js";
import { aadConta, cifrarLoginDe, decifrarLoginDe, novaChave } from "../src/cofre/cifra.js";
import { oauthDe, type Blob } from "../src/credenciais/blob.js";
import { CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { folgaAbaixo } from "../src/criticas.js";
import { carregarEstado, estadoInicial, novaConta } from "../src/estado.js";
import { lerChave } from "../src/ligar.js";
import { novoTrocadorAgy } from "../src/montagem-agy.js";
import { NuvemRpc } from "../src/nuvem/rpc.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { PosseCofre } from "../src/posse.js";
import type { Executor, Resultado } from "../src/util/executor.js";
import { LogMemoria } from "../src/util/log.js";
import { BancoFalso, ExecutorFalso, NuvemFalsa, ProcessoFalso, RelogioFalso, T0, ativaEm, contaEstacionada, montar, pastaTemporaria, type Montado } from "./falsos.js";

/** O arquivo de token do agy como ele é observado (o mesmo formato dos testes da v1/v2). */
function blobAgy(tok: string, expiraEmS = 3600, agora = T0): Blob {
  const token: Record<string, unknown> = {};
  token["access" + "_token"] = tok;
  token["refresh" + "_token"] = `r${tok}`;
  token["token" + "_type"] = "Bearer";
  token["expiry"] = new Date((agora + expiraEmS) * 1000).toISOString();
  return { auth_method: "oauth", token } as Blob;
}

const perfilDe = (email: string): Perfil => ({ accountUuid: null, email, orgUuid: null, org: null, orgTipo: null, tier: null });

const USO_JSON = {
  email: "a@exemplo.com",
  groups: [
    {
      name: "gemini",
      buckets: [
        { id: "gemini-5h", remaining_fraction: 0.25 },
        { id: "gemini-weekly", remaining_fraction: 0.9 },
      ],
    },
  ],
};

function execUso(uso: unknown): Executor {
  return {
    rodar: async (): Promise<Resultado> => ({ codigo: 0, saida: JSON.stringify(uso), erro: "" }),
    iniciar: () => new ProcessoFalso(),
  };
}

describe("registro do agy na nuvem (posse)", () => {
  let tmp: ReturnType<typeof pastaTemporaria>;
  afterEach(() => tmp?.limpar());

  async function montarPosseAgy() {
    tmp = pastaTemporaria();
    const relogio = new RelogioFalso();
    const estado = estadoInicial();
    const trocador = novoTrocadorAgy({ estado, c: tmp.c, exec: new ExecutorFalso(), relogio, log: new LogMemoria(), salvar: () => undefined });
    const cred = new CredenciaisAgyArquivo(tmp.c.principalAgyDir);
    const pasta = trocador.novaPasta();
    const id = trocador.registrar(perfilDe("a@exemplo.com"), pasta, blobAgy("A1", 3600, relogio.agora()));
    await cred.gravar(pasta, blobAgy("A1", 3600, relogio.agora()));
    const banco = new BancoFalso();
    const chave = novaChave();
    const posse = new PosseCofre(
      () => estado,
      trocador,
      cred,
      new NuvemFalsa(banco),
      () => chave,
      new ClaudeJson(relogio, false, new LogMemoria()),
      relogio,
      new LogMemoria(),
      () => undefined,
    );
    return { estado, trocador, cred, id, banco, chave, posse };
  }

  test("registrarNaNuvem registra a conta do agy com o provedor dela, e o cofre abre com o carimbo", async () => {
    const m = await montarPosseAgy();
    assert.equal(await m.posse.registrarNaNuvem(m.id), true);
    const c = m.estado.contas[m.id]!;
    assert.ok(c.contaId, "a conta local ganhou o contaId da nuvem");
    const nuvem = m.banco.contas.get(c.contaId!)!;
    assert.equal(nuvem.provedor, "agy", "a conta da nuvem é do provedor agy");
    assert.equal(c.versaoCofre, nuvem.cofre!.versao);
    const aberto = decifrarLoginDe(m.chave, aadConta(c.contaId!, nuvem.cofre!.versao), nuvem.cofre!.cifrado, nuvem.cofre!.nonce);
    assert.equal(aberto.provedor, "agy");
    assert.equal(oauthDe(aberto.login, "agy").accessToken, "A1");
    const chamadas = m.banco.chamadas.filter((x) => x.fn === "registrarConta");
    assert.equal(chamadas.at(-1)!.args[3], "agy", "a chamada levou p_provedor = 'agy'");
  });

  test("o mesmo e-mail nos dois provedores vira duas contas na nuvem, sem uma tomar o lugar da outra", async () => {
    const m = await montarPosseAgy();
    const doClaude = m.banco.conta("a@exemplo.com", null, "claude");
    assert.equal(await m.posse.registrarNaNuvem(m.id), true);
    const c = m.estado.contas[m.id]!;
    assert.notEqual(c.contaId, doClaude.id);
    assert.equal(m.banco.contas.get(doClaude.id)!.cofre, null, "a conta do Claude não recebeu o login do agy");
  });
});

describe("estado v3: a atribuição do agy vinda da nuvem", () => {
  test("estado de antes da v3 (sem atribuicaoContaAgy) carrega, e o campo vale vazio", () => {
    const pasta = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "reveza-estado-v3-"));
    try {
      const caminho = path.join(pasta, "estado.json");
      const antigo = { ...estadoInicial(), nuvem: { computadorId: "pc-1", atribuicaoVersao: 3, atribuicaoConta: "conta-x" } };
      fs.writeFileSync(caminho, JSON.stringify(antigo));
      const lido = carregarEstado(caminho);
      assert.equal(lido.nuvem.atribuicaoConta, "conta-x", "o que havia segue valendo");
      assert.ok(lido.nuvem.atribuicaoContaAgy == null, "sem o campo, a atribuição do agy é vazia: o ciclo local decide");
    } finally {
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  });
});

describe("a nuvem decide pelo agy: precedência sobre o ciclo local", () => {
  let m: Montado;
  let banco: BancoFalso;
  afterEach(() => m?.limpar());

  /** Duas contas do agy neste computador: A em uso a 98%, B livre a 5% — localmente, o ciclo trocaria para B. */
  /** `uso`: o que o /usage responde; sem o e-mail (agy 1.5.x), a conta em uso se conhece pelo login. */
  async function palco(temAgy = true, uso: unknown = USO_JSON) {
    banco = new BancoFalso();
    banco.config = { ...banco.config, auto: true }; // a nuvem desta instalação troca sozinha (a falsa nasce com auto desligado)
    const nuvem = new NuvemFalsa(banco, "pc-1");
    m = await montar({ nuvem, exec: execUso(uso), temAgy: () => temAgy });
    banco.agora = () => m.relogio.agora();
    const tr = m.agente.trocadorAgy;
    const cred = new CredenciaisAgyArquivo(m.c.principalAgyDir);
    const agora = m.relogio.agora();
    const semear = async (letra: string, email: string, pct: number) => {
      const pasta = tr.novaPasta();
      const id = tr.registrar(perfilDe(email), pasta, blobAgy(`${letra}1`, 3600, agora));
      await cred.gravar(pasta, blobAgy(`${letra}1`, 3600, agora));
      const daNuvem = banco.conta(email, null, "agy");
      Object.assign(m.agente.estado.contas[id]!, {
        contaId: daNuvem.id,
        versaoCofre: 2,
        janelas: [
          { tipo: "five_hour", pct, resetEm: agora + 3600 },
          { tipo: "seven_day", pct, resetEm: agora + 86400 },
        ],
        lidoEm: agora,
        fonte: "api",
      });
      tr.ultimaLeitura[id] = agora; // leitura fresca: o ciclo não relê agora
      return { id, contaId: daNuvem.id };
    };
    const a = await semear("A", "a@exemplo.com", 98);
    const b = await semear("B", "b@exemplo.com", 5);
    m.agente.estado.ativaAgy = a.id;
    await cred.gravar(PRINCIPAL, blobAgy("A1", 3600, agora));
    return { a, b, cred };
  }

  // 0.25.0: a nuvem dá conta do agy só a quem diz que roda o agy; e o computador sem o agy não mexe em nada dele.
  test("a busca diz à nuvem o que o computador roda: com o agy, os dois; sem ele, só o Claude", async () => {
    for (const [tem, esperado] of [[true, ["claude", "agy"]], [false, ["claude"]]] as const) {
      await palco(tem);
      await m.agente.busca();
      const ola = banco.chamadas.filter((c) => c.fn === "ola").at(-1);
      assert.deepEqual(ola?.args[4], esperado);
      m.limpar();
    }
  });

  test("sem o agy no computador, a atribuição do agy não é aplicada e o ciclo do agy não troca", async () => {
    const { a, b } = await palco(false);
    banco.atribuirAgy("pc-1", b.contaId, "decisão da nuvem");
    await m.agente.busca();
    assert.equal(m.agente.estado.ativaAgy, a.id, "a atribuição do agy ficou sem efeito");
    assert.ok(![...banco.posse.entries()].some(([conta, p]) => conta === b.contaId && p.pc === "pc-1"), "nem pegou a posse");
    await m.agente.cicloAgy();
    assert.equal(m.agente.estado.ativaAgy, a.id, "o ciclo local (A a 98%, B a 5%) também não trocou");
  });

  test("com atribuição da nuvem, o ciclo local não troca — nem com a ativa a 98%", async () => {
    const { a } = await palco();
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    assert.equal(m.agente.estado.nuvem.atribuicaoContaAgy, a.contaId);
    await m.agente.cicloAgy();
    assert.equal(m.agente.estado.ativaAgy, a.id, "a nuvem mandou ficar: o ciclo local não trocou");
  });

  test("a nuvem atribui a outra conta: a busca troca o agy para ela", async () => {
    const { a, b, cred } = await palco();
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    assert.equal(m.agente.estado.ativaAgy, a.id);
    // a conta B já mora aqui e o cofre dela na nuvem está na mesma versão da cópia local
    const chave = (await lerChave(m.guarda))!;
    const agora = m.relogio.agora();
    const { cifrado, nonce } = cifrarLoginDe(chave, aadConta(b.contaId, 2), blobAgy("B1", 3600, agora), "agy");
    banco.contas.get(b.contaId)!.cofre = { cifrado, nonce, versao: 2, expira_em: null };
    banco.atribuirAgy("pc-1", b.contaId, "chegou a 99%");
    await m.agente.busca();
    assert.equal(m.agente.estado.nuvem.atribuicaoContaAgy, b.contaId);
    assert.equal(m.agente.estado.ativaAgy, b.id, "o Trocador do agy obedeceu à atribuição da nuvem");
    assert.equal(oauthDe(await cred.ler(PRINCIPAL), "agy").accessToken, "B1", "o token ativo agora é o da conta nova");
    assert.equal(banco.posse.get(b.contaId)!.motivo, "uso", "a posse de uso da conta nova é deste computador");
  });

  test("0.31.0: a conta nova do agy não entra; a em uso segue com este computador", async () => {
    const { a, b } = await palco();
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    await new NuvemFalsa(banco, "pc-2").pegarPosse(b.contaId, "leitura", 6000);
    banco.atribuirAgy("pc-1", b.contaId, "chegou a 99%");
    // 5 min, mais que os 2 min da posse
    for (let i = 0; i < 20; i++) {
      await m.relogio.avancar(15_000);
      await m.agente.busca();
    }
    assert.equal(m.agente.estado.ativaAgy, a.id, "a troca não aconteceu");
    const outro = await new NuvemFalsa(banco, "pc-2").pegarPosse(a.contaId, "leitura", 60);
    assert.equal(outro.ok, false, "outro computador renovaria o login que o agy daqui usa");
  });

  test("0.31.0: a troca do agy que para num erro também segura a em uso; a posse sem confirmação é pedida de novo", async () => {
    const { a, b } = await palco();
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    const posse = m.agente.posseAgy!;
    const soltar = NuvemFalsa.prototype.soltarPosse;
    NuvemFalsa.prototype.soltarPosse = async () => {
      throw new Error("fetch failed");
    };
    await posse.soltar(a.id).catch(() => undefined);
    NuvemFalsa.prototype.soltarPosse = soltar;
    assert.equal(posse.temPosse(a.id), false);
    await m.agente.busca();
    assert.equal(posse.temPosse(a.id), true);
    banco.atribuirAgy("pc-1", b.contaId, "chegou a 99%");
    m.agente.trocadorAgy.trocar = async () => {
      throw new Error("o disco recusou gravar");
    };
    for (let i = 0; i < 20; i++) {
      await m.relogio.avancar(15_000);
      await m.agente.busca();
      if (i === 0) assert.equal(banco.posse.get(a.contaId)!.motivo, "renovacao", "segura na mesma busca do erro");
    }
    assert.equal(banco.donoDaPosse(a.contaId), "pc-1");
  });

  test("0.31.0: a conta do agy que não entrou não fica na mão só na memória, nem é solta sem o login subir", async () => {
    const { a, b } = await palco();
    // a nuvem guarda a mesma versão que este computador conhece: a primeira devolução já entra
    const cifra = cifrarLoginDe((await lerChave(m.guarda))!, aadConta(b.contaId, 2), blobAgy("B1", 3600, m.relogio.agora()), "agy");
    banco.contas.get(b.contaId)!.cofre = { ...cifra, versao: 2, expira_em: new Date((m.relogio.agora() + 3600) * 1000).toISOString() };
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    const posse = m.agente.posseAgy!;
    banco.atribuirAgy("pc-1", b.contaId, "chegou a 99%");
    m.agente.trocadorAgy.trocar = async () => {
      throw new Error("o disco recusou gravar");
    };
    await m.relogio.avancar(15_000);
    await m.agente.busca();
    assert.equal(posse.temPosse(b.id), false);
    assert.equal(banco.donoDaPosse(b.contaId), null);
    m.agente.trocadorAgy.trocar = async () => ({ ok: false, erro: "a conferência não respondeu" });
    const devolver = NuvemFalsa.prototype.devolverCofre;
    NuvemFalsa.prototype.devolverCofre = async () => {
      throw new Error("fetch failed");
    };
    await m.relogio.avancar(61_000);
    await m.agente.busca();
    NuvemFalsa.prototype.devolverCofre = devolver;
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1");
    banco.atribuirAgy("pc-1", a.contaId, "a de antes serve");
    await m.relogio.avancar(15_000);
    await m.agente.busca();
    assert.equal(banco.donoDaPosse(b.contaId), null);
  });

  test("0.31.0: a conta do agy que não entrou e não pode subir ao cofre não conta como na mão, nem na segunda tentativa", async () => {
    const { a, b } = await palco();
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    const posse = m.agente.posseAgy!;
    posse.semEscrita = () => "a chave do cofre deste computador não é a da instalação";
    let vezes = 0;
    m.agente.trocadorAgy.trocar = async () => {
      vezes++;
      return { ok: false, erro: "a conferência não respondeu" };
    };
    banco.atribuirAgy("pc-1", b.contaId, "chegou a 99%");
    for (const n of [1, 2]) {
      await m.relogio.avancar(61_000);
      await m.agente.busca();
      assert.equal(vezes, n);
      assert.equal(posse.temPosse(b.id), false, `tentativa ${n}`);
    }
  });

  test("0.31.0: a troca do agy que não entra espera 1 minuto para tentar de novo, como a do Claude", async () => {
    const { a, b } = await palco();
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    banco.atribuirAgy("pc-1", b.contaId, "chegou a 99%");
    const trocar = m.agente.trocadorAgy.trocar.bind(m.agente.trocadorAgy);
    for (const jeito of [
      async () => ({ ok: false, erro: "a conferência não respondeu" }),
      async () => {
        throw new Error("o disco recusou gravar");
      },
    ]) {
      let vezes = 0;
      m.agente.trocadorAgy.trocar = async () => {
        vezes++;
        return jeito();
      };
      await m.relogio.avancar(61_000);
      // 9 buscas em 2 min
      for (let i = 0; i < 9; i++) {
        await m.agente.busca();
        await m.relogio.avancar(15_000);
      }
      assert.ok(vezes >= 2 && vezes <= 3, `em 2 min: ${vezes}`);
    }
    m.agente.trocadorAgy.trocar = trocar;
    await m.relogio.avancar(61_000);
    await m.agente.busca();
    assert.equal(m.agente.estado.ativaAgy, b.id, "passado o minuto, ela entra");
  });

  test("0.33.0: a posse da conta do agy tem hora: segue valendo com a busca, sem pedido novo, e depois de dormir não vale", async () => {
    const { a } = await palco();
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    const posse = m.agente.posseAgy!;
    const pedidos = () => banco.chamadas.filter((c) => c.fn === "pegarPosse" && c.args[0] === a.contaId).length;
    const antes = pedidos();
    for (let i = 0; i < 20; i++) {
      await m.relogio.avancar(15_000);
      await m.agente.busca();
    }
    assert.equal(posse.temPosseDeUso(a.id), true);
    assert.equal(pedidos(), antes);
    m.relogio.t += 1800; // dormiu
    assert.equal(posse.temPosse(a.id), false, "a nuvem pode já ter dado a conta a outro computador");
    await m.agente.busca();
    assert.equal(posse.temPosseDeUso(a.id), true, "acordou com a conta ainda daqui: pede a posse de novo");
    assert.equal(pedidos(), antes + 1);
  });

  test("0.33.0: a conta do agy trocada por fora do agente: a de antes volta ao cofre e é solta", async () => {
    const { a, b, cred } = await palco(true, { groups: USO_JSON.groups });
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    const posse = m.agente.posseAgy!;
    assert.equal(banco.donoDaPosse(a.contaId), "pc-1", "preparo: a conta em uso está com este computador");
    banco.atribuirAgy("pc-1", b.contaId, "a outra tem mais folga");
    await cred.gravar(PRINCIPAL, blobAgy("B1", 3600, m.relogio.agora()));
    await m.agente.cicloAgy();
    assert.equal(m.agente.estado.ativaAgy, b.id, "preparo: a mudança por fora foi vista");
    for (let i = 0; i < 5; i++) {
      await m.relogio.avancar(15_000);
      await m.agente.busca();
    }
    assert.equal(banco.donoDaPosse(a.contaId), null);
    assert.equal(posse.ocupada(a.id), false);
    assert.equal(posse.temPosseDeUso(b.id), true);
  });

  test("0.31.0: ao desligar, a parada do agy cujo login não subiu volta à lista na próxima partida; a faxina não a põe lá", async () => {
    const { b } = await palco();
    await m.agente.busca();
    const posse = m.agente.posseAgy!;
    const { devolverCofre, soltarPosse } = NuvemFalsa.prototype;
    const cai = async () => {
      throw new Error("fetch failed");
    };
    // a faxina da partida, com a rede caindo
    (m.agente as unknown as { possesLimpas: boolean }).possesLimpas = false;
    Object.assign(NuvemFalsa.prototype, { devolverCofre: cai, soltarPosse: cai });
    await m.relogio.avancar(15_000);
    await m.agente.busca();
    Object.assign(NuvemFalsa.prototype, { devolverCofre, soltarPosse });
    assert.equal(posse.ocupada(b.id), false);
    // o desligar, com a rede caindo no devolver
    assert.equal((await posse.pegar(b.id, "renovacao")).ok, true);
    NuvemFalsa.prototype.devolverCofre = cai;
    await m.agente.desligar();
    NuvemFalsa.prototype.devolverCofre = devolverCofre;
    assert.equal(banco.donoDaPosse(b.contaId), "pc-1");
    assert.notEqual(m.agente.estado.saidasPendentes?.[b.id], undefined);
  });

  test("0.31.0: a troca do agy que para num erro não segura o relato de uso", async () => {
    const { a, b } = await palco();
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    banco.atribuirAgy("pc-1", b.contaId, "chegou a 99%");
    m.agente.aplicarAtribuicaoAgy = async () => {
      throw new Error("o disco recusou gravar");
    };
    let relatos = 0;
    m.agente.relatarUso = async () => void relatos++;
    await m.relogio.avancar(15_000);
    await m.agente.busca();
    assert.equal(relatos, 1);
    assert.ok(m.log.linhas.some((l) => /o disco recusou gravar/.test(l)));
  });

  test("sem atribuição da nuvem, o ciclo local segue decidindo (a ativa a 98% troca para a livre)", async () => {
    const { b } = await palco();
    await m.agente.busca();
    assert.equal(m.agente.estado.nuvem.atribuicaoContaAgy, null);
    await m.agente.cicloAgy();
    assert.equal(m.agente.estado.ativaAgy, b.id, "sem a nuvem atribuir, vale a decisão local de sempre");
  });

  test("nuvem de antes da v3 (sem o campo no olá): o estado nem fica sabendo, e o ciclo local decide", async () => {
    const { a, b } = await palco();
    banco.semProvedor = true;
    banco.atribuirAgy("pc-1", a.contaId, "decisão da nuvem");
    await m.agente.busca();
    assert.ok(m.agente.estado.nuvem.atribuicaoContaAgy == null, "sem o campo, não há atribuição do agy para obedecer");
    await m.agente.cicloAgy();
    assert.equal(m.agente.estado.ativaAgy, b.id, "o ciclo local trocou, como na v2");
  });

  test("relatarUso inclui a conta do agy que está na mão deste computador", async () => {
    const { a } = await palco();
    banco.posse.set(a.contaId, { pc: "pc-1", motivo: "uso", expira: m.relogio.agora() + 120 });
    m.agente.posseAgy!.naMao(a.id, "uso", m.relogio.agora());
    await m.agente.relatarUso(true);
    const janelas = banco.janelas.filter((j) => j.conta_id === a.contaId);
    assert.ok(janelas.some((j) => j.tipo === "five_hour" && j.pct === 98), "a janela do agy chegou à nuvem");
  });
  // 0.25.0 (revisão do PR): o Corrigir contas passava pelas contas do agy com o login do Claude; sem achar o arquivo
  // do Claude na pasta delas, marcava "precisa entrar de novo" e avisava a nuvem.
  test("o Corrigir contas não mexe nas contas do agy", async () => {
    const { a, b } = await palco();
    await ativaEm(m, "C", 10);
    await m.agente.busca();
    for (const x of [a, b]) assert.equal(m.agente.estado.contas[x.id]!.precisaLogin, false, "antes do conserto");
    const r = await m.agente.consertarContas();
    for (const x of [a, b]) {
      assert.equal(m.agente.estado.contas[x.id]!.precisaLogin, false, `${x.id} segue com login`);
      assert.notEqual(banco.contas.get(x.contaId)!.precisaLogin, true, "a nuvem não ouve que o login dela morreu");
    }
    assert.doesNotMatch(r.texto, /a@exemplo\.com|b@exemplo\.com/);
  });
});

describe("0.25.0: computador na versão nova com a nuvem de antes", () => {
  /** Uma nuvem de antes: o agente_ola dela não conhece p_provedores e responde como o PostgREST (PGRST202). */
  function nuvemDeAntes() {
    const chamadas: Record<string, unknown>[] = [];
    const rpc = {
      async chamar(funcao: string, args: Record<string, unknown>) {
        assert.equal(funcao, "agente_ola");
        chamadas.push(args);
        if ("p_provedores" in args) throw new ErroNuvem("agente_ola: Could not find the function", false, "PGRST202");
        return { computador_id: "pc-1", atribuicao: null, config: {}, comandos: [] };
      },
      async horaDoServidor() {
        return null;
      },
    };
    return { nuvem: new NuvemRpc(rpc), chamadas };
  }

  test("a busca segue sem o nome novo, e não insiste a cada busca", async () => {
    const { nuvem, chamadas } = nuvemDeAntes();
    const r = await nuvem.ola("0.25.0", null, null, null, ["claude", "agy"]);
    assert.equal(r.computador_id, "pc-1");
    assert.deepEqual(chamadas.map((a) => "p_provedores" in a), [true, false], "tentou com, e repetiu sem");
    await nuvem.ola("0.25.0", null, null, null, ["claude", "agy"]);
    assert.deepEqual(chamadas.map((a) => "p_provedores" in a), [true, false, false], "na hora seguinte, nem tenta");
  });

  // revisão do PR: o registro mandava p_provedor sempre; na nuvem de antes, até a conta do Claude não entrava
  test("registrar conta do Claude não manda o provedor (a nuvem de antes não o conhece; a nova assume o Claude)", async () => {
    const chamadas: [string, Record<string, unknown>][] = [];
    const rpc = {
      async chamar(funcao: string, args: Record<string, unknown>) {
        chamadas.push([funcao, args]);
        return { ok: true, conta_id: "c-1", versao: 1 };
      },
      async horaDoServidor() {
        return null;
      },
    };
    const nuvem = new NuvemRpc(rpc);
    const z = Buffer.from("x");
    await nuvem.registrarConta("a@exemplo.com", null, null, null, z, z, null, null, null);
    await nuvem.registrarConta("a@exemplo.com", null, null, null, z, z, null, null, null, "claude");
    await nuvem.registrarConta("g@exemplo.com", null, null, null, z, z, null, null, null, "agy");
    assert.deepEqual(
      chamadas.map(([f, a]) => [f, a.p_provedor ?? null]),
      [
        ["agente_registrar_conta", null],
        ["agente_registrar_conta", null],
        ["agente_registrar_conta", "agy"],
      ],
    );
    assert.ok(!("p_provedor" in chamadas[1]![1]));
  });

  test("outro erro da nuvem não é engolido", async () => {
    const rpc = {
      async chamar(): Promise<unknown> {
        throw new ErroNuvem("agente_ola: fora do ar", true, "503");
      },
      async horaDoServidor() {
        return null;
      },
    };
    await assert.rejects(new NuvemRpc(rpc).ola("0.25.0", null, null, null, ["claude"]), /fora do ar/);
  });
});

// 0.25.0 (revisão do PR): o Claude e o agy dividem a lista de contas do estado. O lado do Claude não pode escolher,
// ler nem achar pelo e-mail uma conta do agy.
describe("0.25.0: o lado do Claude não mexe nas contas do agy", () => {
  let m: Montado;
  afterEach(() => m?.limpar());

  async function semearAgy(letra: string, email: string, pct: number): Promise<string> {
    const tr = m.agente.trocadorAgy;
    const cred = new CredenciaisAgyArquivo(m.c.principalAgyDir);
    const agora = m.relogio.agora();
    const pasta = tr.novaPasta();
    const id = tr.registrar(perfilDe(email), pasta, blobAgy(`${letra}1`, 3600, agora));
    await cred.gravar(pasta, blobAgy(`${letra}1`, 3600, agora));
    Object.assign(m.agente.estado.contas[id]!, {
      janelas: [
        { tipo: "five_hour", pct, resetEm: agora + 3600 },
        { tipo: "seven_day", pct, resetEm: agora + 86400 },
      ],
      lidoEm: agora,
      fonte: "api",
    });
    return id;
  }

  test("sem nuvem, no aviso: a próxima do Claude não é a conta do agy, e ela não vira 'sem login'", async () => {
    m = await montar({ exec: execUso(USO_JSON) });
    const g = await semearAgy("G", "g@exemplo.com", 5);
    const a = await ativaEm(m, "A", 92); // acima do aviso (90), abaixo da troca (95)
    await m.agente.agir();
    assert.notEqual(m.agente.estado.proxima, g);
    assert.equal(m.agente.estado.contas[g]!.precisaLogin, false);
    assert.ok(!m.agente.estado.eventos.some((e) => e.texto.includes("g@exemplo.com")), "nenhum aviso cita a conta do agy");
    assert.equal(m.agente.estado.ativa, a);
  });

  test("o reconhecimento pelo perfil não atravessa o provedor (mesmo e-mail; perfil sem código de conta)", async () => {
    m = await montar({ exec: execUso(USO_JSON) });
    const c = await ativaEm(m, "A", 10);
    const email = m.agente.estado.contas[c]!.email;
    assert.equal(m.agente.trocadorAgy.contaDoPerfil(perfilDe(email)), null, "a principal do agy com esse e-mail não é a conta do Claude");
    const g = await semearAgy("G", email, 5);
    assert.equal(m.agente.trocadorAgy.contaDoPerfil(perfilDe(email)), g);
    // um perfil do Claude que veio sem o código da conta (null) não casa com a do agy, que não tem código
    assert.equal(m.agente.trocador.contaDoPerfil(perfilDe(email)), null);
  });

  test("sem nuvem, no Corrigir da credencial: sem outra conta do Claude, não entra a do agy", async () => {
    m = await montar({ exec: execUso(USO_JSON) });
    const g = await semearAgy("G", "g@exemplo.com", 5);
    const a = await ativaEm(m, "A", 10);
    m.cred.d.set("principal", { mcpOAuth: { servidor: { accessToken: "mcp-da-maquina" } } });
    m.agente.estado.contas[a]!.precisaLogin = true;
    const r = await m.agente.consertarCredencial();
    assert.equal(r.ok, false);
    assert.match(r.texto, /nenhuma conta livre/);
    assert.equal(m.cred.token("principal"), undefined, "o login do agy não vai para o lugar do Claude");
    assert.equal(m.agente.estado.ativa, a);
    assert.equal(m.agente.estado.contas[g]!.precisaLogin, false);
  });

  test("sem nuvem, na troca: o Claude cheio sem outra conta dele não vai para a do agy", async () => {
    m = await montar({ exec: execUso(USO_JSON) });
    const g = await semearAgy("G", "g@exemplo.com", 5);
    const a = await ativaEm(m, "A", 97);
    await m.agente.agir();
    assert.equal(m.agente.estado.ativa, a);
    assert.equal(m.cred.token("principal"), "A1");
    assert.equal(m.agente.estado.contas[g]!.precisaLogin, false);
    assert.equal(m.agente.estado.ativaAgy ?? null, null, "a do agy só muda pelo ciclo dela");
    assert.ok(!m.agente.estado.eventos.some((e) => e.texto.includes("g@exemplo.com")));
  });

  test("o mesmo e-mail nos dois assistentes: cada um acha a sua conta pelo e-mail", async () => {
    m = await montar({ exec: execUso(USO_JSON) });
    const g = await semearAgy("A", "a@exemplo.com", 5); // entra primeiro na lista
    const c = contaEstacionada(m, "A", 10);
    assert.equal(m.agente.trocador.contaPorEmail("a@exemplo.com"), c);
    assert.equal(m.agente.trocadorAgy.contaPorEmail(" A@exemplo.com "), g);
    // o que a CLI e a ponte mostram diz de qual assistente é cada conta
    const pub = m.agente.trocador.publico().contas as { id: string; provedor?: string }[];
    assert.equal(pub.find((x) => x.id === g)?.provedor, "agy");
    assert.equal(pub.find((x) => x.id === c)?.provedor, "claude");
  });

  test("as críticas e a prioridade do Claude contam só a folga das contas do Claude", () => {
    const e = estadoInicial();
    const claude = novaConta("c1", { ...perfilDe("c@exemplo.com"), accountUuid: "acc", orgUuid: "org" }, "/tmp/c", T0);
    Object.assign(claude, { janelas: [{ tipo: "five_hour", pct: 99, resetEm: T0 + 3600 }], lidoEm: T0, fonte: "api" });
    const agy = novaConta("g1", perfilDe("g@exemplo.com"), "/tmp/g", T0, "agy");
    Object.assign(agy, { janelas: [{ tipo: "five_hour", pct: 5, resetEm: T0 + 3600 }], lidoEm: T0, fonte: "api" });
    e.contas = { c1: claude, g1: agy };
    e.ativa = "c1";
    assert.equal(folgaAbaixo(e, T0, 75), false, "a folga do agy não solta as sessões do Claude");
    e.contas = { g1: agy };
    assert.equal(folgaAbaixo(e, T0, 75), true, "sem conta do Claude, nada a proteger (como sem conta nenhuma)");
  });
});
