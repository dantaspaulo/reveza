// A leitura de uso das contas ESTACIONADAS do agy (a correção da limitação provada no servidor em
// 30/11/2026): o /usage do agy responde sempre pela credencial ativa, então a estacionada NÃO lê pela API —
// a leitura dela é local (as janelas guardadas, com os resets vencidos zerados pelo relógio), e as leituras
// de verdade dela acontecem nas bordas da troca: a final ao sair e a inicial ao entrar. Nada aqui roda agy
// de verdade: o executor falso responde o /usage pela conta que está na principal, como o agy de verdade.

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { oauthDe, type Blob } from "../src/credenciais/blob.js";
import { CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { decidir, estadoDaConta, pctEfetivo, vistaDoProvedor } from "../src/decisao.js";
import { estadoInicial } from "../src/estado.js";
import { novoTrocadorAgy } from "../src/montagem-agy.js";
import type { Trocador } from "../src/troca.js";
import type { Perfil } from "../src/anthropic.js";
import type { Executor, Processo, Resultado } from "../src/util/executor.js";
import { LogMemoria } from "../src/util/log.js";
import { ExecutorFalso, ProcessoFalso, RelogioFalso, T0, montar, pastaTemporaria } from "./falsos.js";

/** O arquivo de token do agy como ele é observado (o mesmo formato dos testes da v1/v2). */
function blobAgy(tok: string, expiraEmS = 3600, agora = T0): Blob {
  return {
    auth_method: "oauth",
    token: {
      access_token: tok,
      refresh_token: "r-" + tok,
      token_type: "Bearer",
      expiry: new Date((agora + expiraEmS) * 1000).toISOString(),
    },
  } as Blob;
}

const perfilDe = (email: string): Perfil => ({ accountUuid: null, email, orgUuid: null, org: null, orgTipo: null, tier: null });

interface UsoFalso {
  email: string;
  cinco: number;
  semana: number;
}

/**
 * Um agy de mentira FIEL ao de verdade: o /usage responde pela conta que está na PRINCIPAL na hora da
 * chamada (é esse o comportamento provado no servidor), com os números de `usos` por token ativo.
 */
function execPelaPrincipal(cred: CredenciaisAgyArquivo, usos: Record<string, UsoFalso>) {
  const chamadas: string[][] = [];
  const exec: Executor = {
    rodar: async (argv: string[]): Promise<Resultado> => {
      chamadas.push(argv);
      if (!argv.includes("/usage")) return { codigo: 0, saida: "", erro: "" };
      const tok = oauthDe(await cred.ler(PRINCIPAL), "agy").accessToken;
      const u = tok ? usos[tok] : undefined;
      if (!u) return { codigo: 1, saida: "", erro: "sem uso falso para o token ativo" };
      const corpo = {
        email: u.email,
        groups: [
          {
            name: "gemini",
            buckets: [
              { id: "gemini-5h", remaining_fraction: 1 - u.cinco / 100, resets_at: new Date((T0 + 3600) * 1000).toISOString() },
              { id: "gemini-weekly", remaining_fraction: 1 - u.semana / 100 },
            ],
          },
        ],
      };
      return { codigo: 0, saida: JSON.stringify(corpo), erro: "" };
    },
    iniciar: (): Processo => new ProcessoFalso(),
  };
  return { exec, chamadas };
}

/** Cadastra uma conta do agy no Trocador, com o token dela guardado na pasta dela. */
async function registrarAgy(trocador: Trocador, cred: CredenciaisAgyArquivo, email: string, tok: string, agora: number): Promise<string> {
  const pasta = trocador.novaPasta();
  const id = trocador.registrar(perfilDe(email), pasta, blobAgy(tok, 3600, agora));
  await cred.gravar(pasta, blobAgy(tok, 3600, agora));
  return id;
}

describe("leitura das estacionadas do agy", () => {
  let tmp: ReturnType<typeof pastaTemporaria>;
  afterEach(() => tmp?.limpar());

  function montarTrocador(usos: Record<string, UsoFalso>) {
    tmp = pastaTemporaria();
    const relogio = new RelogioFalso();
    const cred = new CredenciaisAgyArquivo(tmp.c.principalAgyDir);
    const { exec, chamadas } = execPelaPrincipal(cred, usos);
    const estado = estadoInicial();
    const trocador = novoTrocadorAgy({ estado, c: tmp.c, exec, relogio, log: new LogMemoria(), salvar: () => undefined });
    return { relogio, cred, chamadas, estado, trocador, agora: relogio.agora() };
  }

  test("estacionada com leitura antiga mantém os números dela e não chama o programa", async () => {
    const { cred, chamadas, estado, trocador, agora } = montarTrocador({
      A1: { email: "a@exemplo.com", cinco: 99, semana: 99 },
      B1: { email: "b@exemplo.com", cinco: 98, semana: 98 },
    });
    await cred.gravar(PRINCIPAL, blobAgy("A1", 3600, agora));
    const a = await registrarAgy(trocador, cred, "a@exemplo.com", "A1", agora);
    const b = await registrarAgy(trocador, cred, "b@exemplo.com", "B1", agora);
    estado.ativaAgy = a;
    // a leitura guardada da B é da última vez em que ela foi a ativa, uma hora atrás
    Object.assign(estado.contas[b]!, {
      janelas: [
        { tipo: "five_hour", pct: 30, resetEm: agora + 3600 },
        { tipo: "seven_day", pct: 40, resetEm: agora + 86400 },
      ],
      lidoEm: agora - 3600,
      fonte: "api",
    });

    await trocador.lerUso(b);

    const cb = estado.contas[b]!;
    assert.deepEqual(
      cb.janelas.map((j) => j.pct),
      [30, 40],
      "os números dela — não os 99 que o /usage responderia pela ativa",
    );
    assert.equal(cb.lidoEm, agora, "a leitura local renova o lidoEm: com os resets conferidos pelo relógio, ela segue valendo para a decisão");
    assert.equal(chamadas.length, 0, "o programa do agy não foi chamado para ler uma estacionada");

    // a ativa, essa sim, lê pelo /usage normalmente
    await trocador.lerUso(a);
    assert.equal(chamadas.length, 1);
    assert.deepEqual(
      estado.contas[a]!.janelas.map((j) => j.pct),
      [99, 99],
    );
  });

  test("estacionada com o reset vencido: a janela volta a 0% pelo relógio, a outra fica", async () => {
    const { cred, chamadas, estado, trocador, agora } = montarTrocador({
      A1: { email: "a@exemplo.com", cinco: 10, semana: 10 },
      B1: { email: "b@exemplo.com", cinco: 10, semana: 10 },
    });
    await cred.gravar(PRINCIPAL, blobAgy("A1", 3600, agora));
    const a = await registrarAgy(trocador, cred, "a@exemplo.com", "A1", agora);
    const b = await registrarAgy(trocador, cred, "b@exemplo.com", "B1", agora);
    estado.ativaAgy = a;
    Object.assign(estado.contas[b]!, {
      janelas: [
        { tipo: "five_hour", pct: 80, resetEm: agora - 10 }, // o reset das 5 horas já passou
        { tipo: "seven_day", pct: 40, resetEm: agora + 86400 }, // o da semana, ainda não
      ],
      lidoEm: agora - 7200,
      fonte: "api",
    });

    await trocador.lerUso(b);

    const cb = estado.contas[b]!;
    assert.deepEqual(
      cb.janelas.map((j) => j.pct),
      [0, 40],
      "a janela vencida zerou pelo relógio; a que ainda corre segue com o número guardado",
    );
    assert.equal(pctEfetivo(cb, agora), 40);
    assert.equal(cb.lidoEm, agora);
    assert.equal(chamadas.length, 0);
  });

  test("estacionada sem leitura continua sem leitura — e a decisão não a escolhe como se estivesse em 0%", async () => {
    const { cred, chamadas, estado, trocador, agora } = montarTrocador({
      A1: { email: "a@exemplo.com", cinco: 10, semana: 10 },
      B1: { email: "b@exemplo.com", cinco: 10, semana: 10 },
    });
    await cred.gravar(PRINCIPAL, blobAgy("A1", 3600, agora));
    const a = await registrarAgy(trocador, cred, "a@exemplo.com", "A1", agora);
    const b = await registrarAgy(trocador, cred, "b@exemplo.com", "B1", agora);
    estado.ativaAgy = a;
    // a B nunca foi lida: nenhuma janela, nenhum lidoEm (é como ela sai do cadastro)

    await trocador.lerUso(b);

    const cb = estado.contas[b]!;
    assert.deepEqual(cb.janelas, [], "nenhum número foi inventado nem copiado da ativa");
    assert.equal(cb.lidoEm, null, "segue sem leitura");
    assert.equal(pctEfetivo(cb, agora), null);
    assert.equal(chamadas.length, 0);

    // a ativa estourou e a única outra conta é a sem leitura: a decisão faz com ela o que já faz com a
    // conta sem leitura do Claude — não a trata como livre; diz "sem livre" e espera o reset
    Object.assign(estado.contas[a]!, {
      janelas: [{ tipo: "five_hour", pct: 100, resetEm: agora + 3600 }],
      lidoEm: agora,
      fonte: "api",
    });
    const vista = vistaDoProvedor(estado, "agy");
    assert.equal(estadoDaConta(vista, b, agora), "sem_leitura");
    assert.deepEqual(decidir(vista, agora), ["sem_livre", null]);
  });

  test("num ciclo do agy, a estacionada sem leitura não recebe os números da ativa", async () => {
    const usoModerado = {
      email: "a@exemplo.com",
      groups: [
        {
          name: "gemini",
          buckets: [
            { id: "gemini-5h", remaining_fraction: 0.5 },
            { id: "gemini-weekly", remaining_fraction: 0.9 },
          ],
        },
      ],
    };
    const exec = new ExecutorFalso();
    exec.responder = () => ({ codigo: 0, saida: JSON.stringify(usoModerado), erro: "" });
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
      m.agente.estado.ativaAgy = a; // a A já estava em uso; a B nunca foi lida

      await m.agente.cicloAgy();

      assert.deepEqual(m.agente.estado.contas[b]!.janelas, [], "a estacionada segue sem leitura depois do ciclo");
      assert.equal(m.agente.estado.contas[b]!.lidoEm, null);
      assert.ok(m.agente.estado.contas[a]!.janelas.length > 0, "a ativa leu pelo /usage no ciclo");
      assert.equal(m.agente.estado.ativaAgy, a, "ninguém trocou: a ativa está em 50% e a outra não é candidata");
    } finally {
      m.limpar();
    }
  });

  test("a troca grava a leitura final da que sai e a inicial da que entra", async () => {
    const { cred, estado, trocador, agora } = montarTrocador({
      A1: { email: "a@exemplo.com", cinco: 88, semana: 10 },
      B1: { email: "b@exemplo.com", cinco: 7, semana: 3 },
    });
    await cred.gravar(PRINCIPAL, blobAgy("A1", 3600, agora));
    const a = (await trocador.conferirPrincipal())!;
    assert.ok(a, "a conta ativa é adotada");
    const b = await registrarAgy(trocador, cred, "b@exemplo.com", "B1", agora);
    // leituras velhas dos dois lados: é contra elas que a prova lê
    Object.assign(estado.contas[a]!, {
      janelas: [{ tipo: "five_hour", pct: 10, resetEm: agora + 3600 }],
      lidoEm: agora - 7200,
      fonte: "api",
    });
    Object.assign(estado.contas[b]!, {
      janelas: [{ tipo: "five_hour", pct: 55, resetEm: agora + 3600 }],
      lidoEm: agora - 7200,
      fonte: "api",
    });

    const r = await trocador.trocar(b, "teste");
    assert.ok(r.ok, r.erro);

    assert.deepEqual(
      estado.contas[a]!.janelas.map((j) => [j.tipo, j.pct]),
      [
        ["five_hour", 88],
        ["seven_day", 10],
      ],
      "a que sai levou a leitura de quando ainda era a ativa — não os 10% de duas horas atrás",
    );
    assert.equal(estado.contas[a]!.lidoEm, agora);
    assert.deepEqual(
      estado.contas[b]!.janelas.map((j) => [j.tipo, j.pct]),
      [
        ["five_hour", 7],
        ["seven_day", 3],
      ],
      "a que entra foi lida logo depois de virar a ativa — não ficou com os 55% congelados de estacionada",
    );
    assert.equal(estado.contas[b]!.lidoEm, agora);
    assert.equal(oauthDe(await cred.ler(PRINCIPAL), "agy").accessToken, "B1", "a troca em si firmou");
  });
});
