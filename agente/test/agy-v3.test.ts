// O provedor agy (v3): a conta do agy entra na nuvem (registro com o provedor, 0054), a nuvem decide por ele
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
import { carregarEstado, estadoInicial } from "../src/estado.js";
import { lerChave } from "../src/ligar.js";
import { novoTrocadorAgy } from "../src/montagem-agy.js";
import { PosseCofre } from "../src/posse.js";
import type { Executor, Resultado } from "../src/util/executor.js";
import { LogMemoria } from "../src/util/log.js";
import { BancoFalso, ExecutorFalso, NuvemFalsa, ProcessoFalso, RelogioFalso, T0, montar, pastaTemporaria, type Montado } from "./falsos.js";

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
  async function palco() {
    banco = new BancoFalso();
    banco.config = { ...banco.config, auto: true }; // a nuvem desta instalação troca sozinha (a falsa nasce com auto desligado)
    const nuvem = new NuvemFalsa(banco, "pc-1");
    m = await montar({ nuvem, exec: execUso(USO_JSON) });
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
    m.agente.posseAgy!.posses.set(a.id, "uso");
    await m.agente.relatarUso(true);
    const janelas = banco.janelas.filter((j) => j.conta_id === a.contaId);
    assert.ok(janelas.some((j) => j.tipo === "five_hour" && j.pct === 98), "a janela do agy chegou à nuvem");
  });
});
