// O provedor agy (v2): ativa por provedor no estado, a vista da decisão, o cofre/posse com o carimbo do
// provedor, a importação da pasta de tokens e o ciclo do agy no agente. Tudo com fakes e pastas temporárias:
// nenhum agy de verdade roda aqui.

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Perfil } from "../src/anthropic.js";
import { ClaudeJson } from "../src/claudejson.js";
import { aadConta, cifrarLogin, cifrarLoginDe, decifrarLogin, decifrarLoginDe, novaChave } from "../src/cofre/cifra.js";
// (cifrarLogin/decifrarLogin são os nomes de sempre, do Claude; os *De são os que sabem o provedor)
import { oauthDe, type Blob } from "../src/credenciais/blob.js";
import { CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { aplicarVistaDoProvedor, decidir, vistaDoProvedor } from "../src/decisao.js";
import { carregarEstado, estadoInicial, novaConta, salvarEstado, type EstadoLocal } from "../src/estado.js";
import { importarContasAgy } from "../src/importar-agy.js";
import { novoTrocadorAgy } from "../src/montagem-agy.js";
import { PosseCofre } from "../src/posse.js";
import type { Executor, OpcoesIniciar, OpcoesRodar, Processo, Resultado } from "../src/util/executor.js";
import { LogMemoria } from "../src/util/log.js";
import { BancoFalso, ExecutorFalso, NuvemFalsa, ProcessoFalso, RelogioFalso, T0, montar, pastaTemporaria } from "./falsos.js";

/** O arquivo de token do agy como ele é observado (o mesmo formato do teste da v1). */
function blobAgy(tok: string, expiraEmS = 3600, agora = T0, extra: Record<string, unknown> = {}): Blob {
  const token: Record<string, unknown> = {};
  token["access" + "_token"] = tok;
  token["refresh" + "_token"] = `r${tok}`;
  token["token" + "_type"] = "Bearer";
  token["expiry"] = new Date((agora + expiraEmS) * 1000).toISOString();
  return { auth_method: "oauth", token, ...extra } as Blob;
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

/** Executor do agy de mentira: toda chamada responde o JSON do /usage dado. */
function execUso(uso: unknown): Executor {
  return {
    rodar: async (): Promise<Resultado> => ({ codigo: 0, saida: JSON.stringify(uso), erro: "" }),
    iniciar: (): Processo => new ProcessoFalso(),
  };
}

describe("estado v2: ativa por provedor", () => {
  let tmp: ReturnType<typeof pastaTemporaria>;
  afterEach(() => tmp?.limpar());

  test("estado legado (sem nenhum campo do agy) carrega: ativa do Claude vale, a do agy é null", async () => {
    tmp = pastaTemporaria();
    const antigo: EstadoLocal = {
      ...estadoInicial(),
      ativa: "c1",
      contas: { c1: novaConta("c1", { ...perfilDe("a@exemplo.com"), accountUuid: "acc", orgUuid: "org" }, "/tmp/x", T0) },
    };
    fs.mkdirSync(tmp.c.base, { recursive: true });
    fs.writeFileSync(tmp.c.estado, JSON.stringify(antigo));
    const lido = carregarEstado(tmp.c.estado);
    assert.equal(lido.ativa, "c1");
    assert.equal(lido.ativaAgy ?? null, null);

    const relogio = new RelogioFalso();
    const trocadorAgy = novoTrocadorAgy({ estado: lido, c: tmp.c, exec: new ExecutorFalso(), relogio, log: new LogMemoria(), salvar: () => undefined });
    assert.equal(trocadorAgy.ativaAtual, null, "sem campo no estado, a ativa do agy é nenhuma");
    trocadorAgy.ativaAtual = "g1";
    assert.equal(lido.ativaAgy, "g1");
    assert.equal(lido.ativa, "c1", "mexer na ativa do agy não toca na do Claude");
    assert.equal(trocadorAgy.trocadaEmAtual, 0);
    assert.equal(trocadorAgy.versaoAtual, 0);
  });

  test("a vista do provedor decide só com as contas dele, com os mesmos limiares", () => {
    const estado = estadoInicial();
    const claudeAtiva = novaConta("c1", { ...perfilDe("c@exemplo.com"), accountUuid: "a", orgUuid: "o" }, "/tmp/c", T0);
    Object.assign(claudeAtiva, { janelas: [{ tipo: "five_hour", pct: 10, resetEm: T0 + 3600 }], lidoEm: T0, fonte: "api" });
    estado.contas.c1 = claudeAtiva;
    estado.ativa = "c1";
    const agyAtiva = novaConta("g1", perfilDe("a@exemplo.com"), "/tmp/g1", T0, "agy");
    Object.assign(agyAtiva, { janelas: [{ tipo: "five_hour", pct: 98, resetEm: T0 + 3600 }], lidoEm: T0, fonte: "api" });
    const agyLivre = novaConta("g2", perfilDe("b@exemplo.com"), "/tmp/g2", T0, "agy");
    Object.assign(agyLivre, { janelas: [{ tipo: "five_hour", pct: 5, resetEm: T0 + 3600 }], lidoEm: T0, fonte: "api" });
    estado.contas.g1 = agyAtiva;
    estado.contas.g2 = agyLivre;
    estado.ativaAgy = "g1";

    const vista = vistaDoProvedor(estado, "agy");
    assert.deepEqual(Object.keys(vista.contas).sort(), ["g1", "g2"]);
    assert.equal(vista.ativa, "g1");
    assert.deepEqual(decidir(vista, T0), ["trocar", "g2"], "a do agy em 98% troca para a livre dele, com o limiar de sempre (95)");
    // e a decisão do Claude sobre o estado de verdade segue a dele: 10%, nada a fazer
    assert.deepEqual(decidir(estado, T0), ["nada", null]);
    aplicarVistaDoProvedor(estado, vista, "agy");
  });
});

describe("cofre v2: o login do agy com o carimbo do provedor", () => {
  test("ida e volta preserva o token do agy e diz o provedor; o resto do arquivo não vai junto", () => {
    const k = novaChave();
    const b = blobAgy("A1", 3600, T0, { instalacao: { id: 7 } });
    const { cifrado, nonce } = cifrarLoginDe(k, aadConta("conta-g", 1), b, "agy");
    const volta = decifrarLoginDe(k, aadConta("conta-g", 1), cifrado, nonce);
    assert.equal(volta.provedor, "agy");
    assert.equal(oauthDe(volta.login, "agy").accessToken, "A1");
    assert.equal(oauthDe(volta.login, "agy").refreshToken, "rA1");
    assert.deepEqual(Object.keys(volta.login).sort(), ["auth_method", "token"], "só o login do agy, sem o que é da máquina");
    // a leitura de sempre também abre o cifrado do agy e devolve o login dele
    assert.equal(oauthDe(decifrarLogin(k, aadConta("conta-g", 1), cifrado, nonce), "agy").accessToken, "A1");
  });

  test("o cifrado do Claude não ganha carimbo, e o cofre antigo (sem carimbo) abre como claude", () => {
    const k = novaChave();
    const b: Blob = { claudeAiOauth: { accessToken: "C1", refreshToken: "rC1", expiresAt: (T0 + 3600) * 1000 }, organizationUuid: "org", mcpOAuth: { x: 1 } };
    const { cifrado, nonce } = cifrarLogin(k, aadConta("conta-c", 1), b);
    const volta = decifrarLoginDe(k, aadConta("conta-c", 1), cifrado, nonce);
    assert.equal(volta.provedor, "claude", "sem carimbo dentro do cifrado, é do Claude (cofre de antes da v2)");
    assert.equal(volta.login.claudeAiOauth?.accessToken, "C1");
    assert.deepEqual(Object.keys(volta.login).sort(), ["claudeAiOauth", "organizationUuid"]);
  });
});

describe("posse v2: conta do agy no cofre", () => {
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
    const contaNuvem = banco.conta("a@exemplo.com");
    estado.contas[id]!.contaId = contaNuvem.id;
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
    return { estado, trocador, cred, id, banco, contaNuvem, chave, posse, relogio };
  }

  test("devolver sobe o token do agy cifrado com o carimbo, e ele abre de volta inteiro", async () => {
    const m = await montarPosseAgy();
    const p = await m.posse.pegar(m.id, "renovacao");
    assert.ok(p.ok);
    assert.equal(await m.posse.devolver(m.id), true);
    const cofre = m.banco.contas.get(m.contaNuvem.id)!.cofre!;
    assert.ok(cofre, "o cofre da nuvem falsa recebeu o login");
    const aberto = decifrarLoginDe(m.chave, aadConta(m.contaNuvem.id, cofre.versao), cofre.cifrado, cofre.nonce);
    assert.equal(aberto.provedor, "agy");
    assert.equal(oauthDe(aberto.login, "agy").accessToken, "A1");
    assert.equal(oauthDe(aberto.login, "agy").refreshToken, "rA1", "o token de renovação do agy sobrevive ao cofre");
  });

  test("conta do agy em uso: o login renovado dela sobe; o de uma conta desconhecida, não", async () => {
    const m = await montarPosseAgy();
    assert.ok((await m.posse.pegar(m.id, "renovacao")).ok);
    m.estado.ativaAgy = m.id;
    await m.cred.gravar("principal", blobAgy("Z1", 7200, m.relogio.agora()));
    assert.equal(await m.posse.devolver(m.id), false);
    assert.equal(m.banco.contas.get(m.contaNuvem.id)!.cofre, null, "nada subiu no nome da conta");
    const renovado = blobAgy("A2", 7200, m.relogio.agora()) as unknown as { token: Record<string, unknown> };
    renovado.token["refresh" + "_token"] = "rA1"; // no agy, renovar não muda o token de renovação
    await m.cred.gravar("principal", renovado as unknown as Blob);
    assert.equal(await m.posse.devolver(m.id), true);
    const cofre = m.banco.contas.get(m.contaNuvem.id)!.cofre!;
    const aberto = decifrarLoginDe(m.chave, aadConta(m.contaNuvem.id, cofre.versao), cofre.cifrado, cofre.nonce);
    assert.equal(oauthDe(aberto.login, "agy").accessToken, "A2");
  });

  test("sincronizar põe a cópia mais nova do cofre na pasta da conta do agy", async () => {
    const m = await montarPosseAgy();
    // a cópia local é velha; a do cofre é um token novo da mesma conta
    const novo = blobAgy("A9", 7200, m.relogio.agora());
    const { cifrado, nonce } = cifrarLoginDe(m.chave, aadConta(m.contaNuvem.id, 3), novo, "agy");
    const cofre = { cifrado, nonce, versao: 3, expira_em: null };
    assert.equal(await m.posse.sincronizar(m.id, cofre), false);
    const naPasta = await m.cred.ler(m.estado.contas[m.id]!.pasta);
    assert.equal(oauthDe(naPasta, "agy").accessToken, "A9");
    assert.equal(m.estado.contas[m.id]!.versaoCofre, 3);
  });

  test("um cifrado com carimbo de outro provedor não entra na pasta da conta do agy", async () => {
    const m = await montarPosseAgy();
    const doClaude: Blob = { claudeAiOauth: { accessToken: "C1", refreshToken: "rC1", expiresAt: (T0 + 7200) * 1000 }, organizationUuid: "org" };
    const { cifrado, nonce } = cifrarLogin(m.chave, aadConta(m.contaNuvem.id, 3), doClaude);
    const cofre = { cifrado, nonce, versao: 3, expira_em: null };
    assert.equal(await m.posse.sincronizar(m.id, cofre), false);
    const naPasta = await m.cred.ler(m.estado.contas[m.id]!.pasta);
    assert.equal(oauthDe(naPasta, "agy").accessToken, "A1", "a pasta segue com o token dela");
    assert.equal(m.estado.contas[m.id]!.versaoCofre, null);
  });
});

describe("importação da pasta de tokens do agy", () => {
  let tmp: ReturnType<typeof pastaTemporaria>;
  afterEach(() => tmp?.limpar());

  test("cada arquivo vira uma conta em contas-agy; repetir não duplica", async () => {
    tmp = pastaTemporaria();
    const relogio = new RelogioFalso();
    const estado = estadoInicial();
    const exec = execUso(USO_JSON);
    const trocador = novoTrocadorAgy({ estado, c: tmp.c, exec, relogio, log: new LogMemoria(), salvar: () => undefined });
    const cred = new CredenciaisAgyArquivo(tmp.c.principalAgyDir);
    // a conta A é a ativa agora (o /usage responde por ela: o e-mail dela é descoberto)
    await cred.gravar(PRINCIPAL, blobAgy("A1", 3600, relogio.agora()));

    const origem = fs.mkdtempSync(path.join(tmp.dir, "tokens-"));
    fs.writeFileSync(path.join(origem, "ativa.json"), JSON.stringify(blobAgy("A1", 3600, relogio.agora())));
    fs.writeFileSync(path.join(origem, "b@exemplo.com"), JSON.stringify(blobAgy("B1", 3600, relogio.agora())));
    fs.writeFileSync(path.join(origem, "copia-da-b"), JSON.stringify(blobAgy("B1", 3600, relogio.agora())));
    fs.writeFileSync(path.join(origem, "semnome"), JSON.stringify(blobAgy("D1", 3600, relogio.agora(), { id_token_email: "d@exemplo.com" })));
    fs.writeFileSync(path.join(origem, "leiame.txt"), "não sou um token");

    const rel = await importarContasAgy({ de: origem, estado, trocador, cred, salvar: () => undefined });
    const porArquivo = Object.fromEntries(rel.contas.map((c) => [c.arquivo, c]));
    assert.equal(porArquivo["ativa.json"]!.resultado, "nova");
    assert.equal(porArquivo["ativa.json"]!.email, "a@exemplo.com", "o e-mail da ativa vem do /usage");
    assert.equal(porArquivo["b@exemplo.com"]!.resultado, "nova");
    assert.equal(porArquivo["b@exemplo.com"]!.email, "b@exemplo.com", "o nome do arquivo sendo um e-mail vira o nome da conta");
    assert.equal(porArquivo["copia-da-b"]!.resultado, "ja-existe", "o mesmo token não entra duas vezes");
    assert.equal(porArquivo["semnome"]!.resultado, "nova");
    assert.equal(porArquivo["semnome"]!.email, "d@exemplo.com", "o e-mail vem do id_token_email que o próprio arquivo declara");
    assert.ok(rel.avisos.some((a) => a.includes("leiame.txt")), "arquivo que não é token vira aviso, não conta");
    const contas = Object.values(estado.contas).filter((c) => c.provedor === "agy");
    assert.equal(contas.length, 3);
    assert.ok(contas.every((c) => c.pasta.startsWith(tmp.c.contasAgy)), "as pastas ficam em contas-agy");
    assert.equal(oauthDe(await cred.ler(contas.find((c) => c.email === "b@exemplo.com")!.pasta), "agy").accessToken, "B1");

    const rel2 = await importarContasAgy({ de: origem, estado, trocador, cred, salvar: () => undefined });
    assert.ok(rel2.contas.every((c) => c.resultado === "ja-existe"), "importar de novo não cria conta nova");
    assert.equal(Object.values(estado.contas).filter((c) => c.provedor === "agy").length, 3);
  });
});

describe("ciclo do agy no agente", () => {
  test("a conta do agy em 98% troca para a livre dele, sem tocar na ativa do Claude", async () => {
    const usoAlto = {
      email: "a@exemplo.com",
      groups: [
        {
          name: "gemini",
          buckets: [
            { id: "gemini-5h", remaining_fraction: 0.02 },
            { id: "gemini-weekly", remaining_fraction: 0.9 },
          ],
        },
      ],
    };
    const exec = new ExecutorFalso();
    exec.responder = () => ({ codigo: 0, saida: JSON.stringify(usoAlto), erro: "" });
    const m = await montar({ exec });
    try {
      const tr = m.agente.trocadorAgy;
      const cred = new CredenciaisAgyArquivo(m.c.principalAgyDir);
      const agora = m.relogio.agora();
      await cred.gravar(PRINCIPAL, blobAgy("A1", 3600, agora));
      const pastaA = tr.novaPasta();
      const a = tr.registrar(perfilDe("a@exemplo.com"), pastaA, blobAgy("A1", 3600, agora));
      await cred.gravar(pastaA, blobAgy("A1", 3600, agora));
      const pastaB = tr.novaPasta();
      const b = tr.registrar(perfilDe("b@exemplo.com"), pastaB, blobAgy("B1", 3600, agora));
      await cred.gravar(pastaB, blobAgy("B1", 3600, agora));
      Object.assign(m.agente.estado.contas[b]!, {
        janelas: [
          { tipo: "five_hour", pct: 5, resetEm: agora + 3600 },
          { tipo: "seven_day", pct: 5, resetEm: agora + 86400 },
        ],
        lidoEm: agora,
        fonte: "api",
      });
      tr.ultimaLeitura[b] = agora; // a leitura dela está fresca: o ciclo não a relê agora
      m.agente.estado.ativaAgy = a; // a A já estava em uso (adotá-la agora contaria como troca e ligaria a espera entre trocas)

      await m.agente.cicloAgy();

      assert.equal(m.agente.estado.ativaAgy, b, "o ciclo trocou a conta do agy");
      assert.equal(m.agente.estado.ativa, null, "a ativa do Claude não foi tocada");
      assert.equal(m.agente.estado.contas[a]!.provedor, "agy");
      assert.equal(oauthDe(await cred.ler(PRINCIPAL), "agy").accessToken, "B1", "o token ativo agora é o da conta nova");
    } finally {
      m.limpar();
    }
  });
});
