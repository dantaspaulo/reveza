// O provedor agy (v1): o login dele no blob, a credencial em arquivo de token, o parser do /usage, a CLI e a
// troca de conta pelo mesmo Trocador do Claude. Nada aqui roda agy de verdade: executor falso e pastas temporárias.

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { ApiAgy, emailDoUsoAgy, extrairJson, janelasDoUsoAgy } from "../src/api-agy.js";
import { acharBinarioAgy, AgyCli } from "../src/agycli.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { CredenciaisAgyArquivo } from "../src/credenciais/agy.js";
import {
  comLoginDe,
  expiraEmDe,
  hashTokenDe,
  oauthDe,
  soLoginDe,
  temRenovacaoDe,
  type Blob,
} from "../src/credenciais/blob.js";
import { carregarEstado, estadoInicial, novaConta, provedorDe } from "../src/estado.js";
import { novoTrocadorAgy } from "../src/montagem-agy.js";
import type { Perfil } from "../src/anthropic.js";
import type { Executor, OpcoesIniciar, OpcoesRodar, Processo, Resultado } from "../src/util/executor.js";
import { LogMemoria } from "../src/util/log.js";
import { ExecutorFalso, pastaTemporaria, ProcessoFalso, RelogioFalso, T0 } from "./falsos.js";

/** O arquivo de token do agy como ele é observado: {auth_method, token:{...}}, com a validade em ISO. */
function blobAgy(tok: string, expiraEmS = 3600, agora = T0, extra: Record<string, unknown> = {}): Blob {
  return {
    auth_method: "oauth",
    token: {
      access_token: tok,
      refresh_token: "r-" + tok,
      token_type: "Bearer",
      expiry: new Date((agora + expiraEmS) * 1000).toISOString(),
    },
    ...extra,
  } as Blob;
}

const USO_JSON = {
  email: "a@exemplo.com",
  groups: [
    {
      name: "gemini",
      buckets: [
        { id: "gemini-5h", remaining_fraction: 0.25, resets_at: "2027-01-15T05:00:00.000Z" },
        { id: "gemini-weekly", remaining_fraction: 0.9 },
      ],
    },
  ],
};

/**
 * A forma REAL do agy 1.5.20, capturada no servidor em 30/11/2026: os buckets moram em
 * `command.data.groups[].buckets[]`, o reset vem em `reset_time` e NÃO há e-mail em campo nenhum.
 */
const USO_JSON_REAL = {
  conversation_id: "",
  status: "SUCCESS",
  response: "Gemini Models\tWeekly Limit Remaining\t31%\t2026-12-04T05:41:13Z\n",
  usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            { id: "gemini-weekly", name: "Weekly Limit Remaining", remaining_fraction: 0.31, reset_time: "2026-12-04T05:41:13Z" },
            { id: "gemini-5h", name: "Five Hour Limit Remaining", remaining_fraction: 0.94, reset_time: "2026-11-30T09:46:58Z" },
          ],
        },
        {
          name: "Claude and GPT models",
          buckets: [
            { id: "claude-weekly", name: "Weekly Limit Remaining", remaining_fraction: 1, reset_time: "2026-12-07T05:05:42Z" },
            { id: "claude-5h", name: "Five Hour Limit Remaining", remaining_fraction: 1, reset_time: "2026-11-30T10:05:42Z" },
          ],
        },
      ],
    },
  },
};

describe("blob do agy", () => {
  test("soLoginDe fica só com token e auth_method; comLoginDe troca o login e preserva o resto do arquivo", () => {
    const ativo = blobAgy("A1", 3600, T0, { instalacao: { id: 7 }, outraChave: "da-maquina" });
    assert.deepEqual(Object.keys(soLoginDe(ativo, "agy")).sort(), ["auth_method", "token"]);
    const novo = comLoginDe(ativo, blobAgy("B1"), "agy");
    assert.equal(oauthDe(novo, "agy").accessToken, "B1");
    assert.deepEqual(novo.instalacao, { id: 7 }, "o que é da máquina/instalação fica, como o mcpOAuth no Claude");
    assert.equal(novo.outraChave, "da-maquina");
    // e o do Claude não muda: as chaves dele seguem as de sempre
    assert.deepEqual(Object.keys(soLoginDe({ claudeAiOauth: { accessToken: "x" }, organizationUuid: "o", mcpOAuth: {} }, "claude")).sort(), [
      "claudeAiOauth",
      "organizationUuid",
    ]);
  });

  test("oauthDe lê access/refresh e a validade ISO do token do agy", () => {
    const b = blobAgy("A1", 3600);
    assert.equal(oauthDe(b, "agy").accessToken, "A1");
    assert.equal(temRenovacaoDe(b, "agy"), true);
    assert.equal(expiraEmDe(b, "agy"), T0 + 3600);
    assert.equal(hashTokenDe(b, "agy"), hashTokenDe(blobAgy("A1", 3600), "agy"));
    assert.notEqual(hashTokenDe(b, "agy"), hashTokenDe(blobAgy("A2", 3600), "agy"));
    assert.equal(expiraEmDe({}, "agy"), 0);
    assert.equal(temRenovacaoDe({ token: { access_token: "x" } }, "agy"), false);
  });
});

describe("estado: o provedor da conta", () => {
  test("conta sem o campo lê como claude; a do agy grava o campo", () => {
    const perfil: Perfil = { accountUuid: "acc", email: "a@exemplo.com", orgUuid: "org", org: null, orgTipo: null, tier: null };
    const doClaude = novaConta("1", perfil, "/tmp/x", T0);
    assert.equal("provedor" in doClaude, false, "a conta do Claude fica como sempre ficou no estado");
    assert.equal(provedorDe(doClaude), "claude");
    const doAgy = novaConta("2", perfil, "/tmp/y", T0, "agy");
    assert.equal(doAgy.provedor, "agy");
    assert.equal(provedorDe(doAgy), "agy");
    assert.equal(provedorDe(null), "claude");
  });

  test("um estado.json de antes do agy (sem provedor em nenhuma conta) carrega igual", () => {
    const tmp = pastaTemporaria();
    try {
      const antigo = {
        ...estadoInicial(),
        contas: {
          x1: { ...novaConta("x1", { accountUuid: "a", email: "a@exemplo.com", orgUuid: "o", org: null, orgTipo: null, tier: null }, "/tmp/x", T0) },
        },
      };
      fs.mkdirSync(tmp.c.base, { recursive: true });
      fs.writeFileSync(tmp.c.estado, JSON.stringify(antigo));
      const lido = carregarEstado(tmp.c.estado);
      assert.equal(provedorDe(lido.contas.x1), "claude");
    } finally {
      tmp.limpar();
    }
  });
});

describe("credencial do agy em arquivo", () => {
  let tmp: ReturnType<typeof pastaTemporaria>;
  afterEach(() => tmp?.limpar());

  test("grava e lê a principal e a da conta, no arquivo de token, modo 600", async () => {
    tmp = pastaTemporaria();
    const cred = new CredenciaisAgyArquivo(tmp.c.principalAgyDir);
    assert.equal(cred.nome(PRINCIPAL), path.join(tmp.c.principalAgyDir, "antigravity-oauth-token"));
    await cred.gravar(PRINCIPAL, blobAgy("A1"));
    assert.deepEqual(await cred.ler(PRINCIPAL), blobAgy("A1"));
    if (process.platform !== "win32") assert.equal(fs.statSync(cred.nome(PRINCIPAL)).mode & 0o777, 0o600);
    const pasta = path.join(tmp.c.contasAgy, "c1");
    await cred.gravar(pasta, blobAgy("B1"));
    assert.equal(oauthDe((await cred.ler(pasta))!, "agy").accessToken, "B1");
    assert.equal(await cred.lerEstrito(path.join(tmp.c.contasAgy, "nada")), null);
    await cred.apagar(pasta);
    assert.equal(await cred.ler(pasta), null);
  });
});

describe("parser do /usage do agy", () => {
  test("buckets gemini-5h e gemini-weekly viram five_hour/seven_day com % = (1 − fração) × 100", () => {
    const j = janelasDoUsoAgy(USO_JSON);
    assert.deepEqual(
      j.map((x) => [x.tipo, x.pct]),
      [
        ["five_hour", 75],
        ["seven_day", 10],
      ],
    );
    assert.equal(j[0]!.resetEm, Math.floor(Date.parse("2027-01-15T05:00:00.000Z") / 1000));
    assert.equal(emailDoUsoAgy(USO_JSON), "a@exemplo.com");
  });

  test("a forma real do agy 1.5.20 (command.data.groups) lê os buckets e o reset_time, e não traz e-mail", () => {
    const j = janelasDoUsoAgy(USO_JSON_REAL);
    assert.deepEqual(
      j.map((x) => [x.tipo, x.pct]),
      [
        ["five_hour", 6],
        ["seven_day", 69],
      ],
    );
    assert.equal(j[0]!.resetEm, Math.floor(Date.parse("2026-11-30T09:46:58Z") / 1000));
    assert.equal(j[1]!.resetEm, Math.floor(Date.parse("2026-12-04T05:41:13Z") / 1000));
    assert.equal(emailDoUsoAgy(USO_JSON_REAL), null, "o /usage real não devolve e-mail: a identidade vem do hash do token");
  });

  test("formato inesperado falha com erro claro, sem inventar número", () => {
    assert.throws(() => janelasDoUsoAgy({ buckets: [{ id: "gemini-5h", remaining_fraction: 0.5 }] }), /gemini-weekly.*formato inesperado/);
    assert.throws(
      () => janelasDoUsoAgy({ buckets: [{ id: "gemini-5h", remaining_fraction: 1.5 }, { id: "gemini-weekly", remaining_fraction: 0.5 }] }),
      /fração restante válida/,
    );
    assert.throws(() => janelasDoUsoAgy({ outra: "coisa" }), /formato inesperado/);
  });

  test("extrairJson acha o objeto no meio da saída", () => {
    assert.deepEqual(extrairJson(`avisos do agy\n${JSON.stringify(USO_JSON)}\nfim`), USO_JSON);
    assert.throws(() => extrairJson("sem json nenhum"), /não trouxe JSON/);
  });

  test("ApiAgy lê perfil e uso pelo executor", async () => {
    const exec = new ExecutorFalso();
    exec.responder = () => ({ codigo: 0, saida: JSON.stringify(USO_JSON), erro: "" });
    const api = new ApiAgy(exec, "/falso/agy");
    const p = await api.perfil("token-qualquer");
    assert.equal(p.status, 200);
    assert.equal(p.perfil?.email, "a@exemplo.com");
    const u = await api.uso("token-qualquer");
    assert.equal(u.janelas?.length, 2);
    assert.ok(exec.chamadas[0]!.argv.includes("/usage"));
  });
});

describe("CLI do agy", () => {
  test("renovar roda o /usage na pasta da conta, com o armazenamento em arquivo forçado", async () => {
    const exec = new ExecutorFalso();
    const vistos: { argv: string[]; op?: OpcoesRodar }[] = [];
    const cli = new AgyCli({
      rodar: async (argv: string[], op?: OpcoesRodar) => {
        vistos.push({ argv, op });
        return exec.responder(argv);
      },
      iniciar: (_argv: string[] = [], _op: OpcoesIniciar = {}): Processo => new ProcessoFalso(),
    }, "/falso/agy");
    await cli.renovar("/conta/x", 0);
    assert.ok(vistos[0]!.argv.includes("/usage"));
    assert.equal(vistos[0]!.op?.cwd, "/conta/x");
    assert.equal(vistos[0]!.op?.env?.GEMINI_FORCE_FILE_STORAGE, "true");
    assert.equal(cli.binario(), "/falso/agy");
  });

  test("achar o binário: PATH primeiro, ~/.local/bin por último", () => {
    assert.equal(acharBinarioAgy({ PATH: "" }, "/home/x", "linux"), path.join("/home/x", ".local", "bin", "agy"));
  });

  test("atualizar pelo Reveza segue não suportado; o login (v4) roda o programa puro", async () => {
    const exec = new ExecutorFalso();
    const cli = new AgyCli(exec, "/falso/agy");
    // na v1 o login lançava "não suportado"; desde a v4 ele existe (logins-agy.ts) e é o agy puro, sem subcomando
    const proc = cli.login("/conta/x", null);
    assert.ok(proc);
    assert.deepEqual(exec.iniciados[0]!.argv, ["/falso/agy"]);
    const r = await cli.atualizar();
    assert.equal(r.codigo, 1);
    assert.match(r.erro, /não suportada no agy \(v1\)/);
  });
});

describe("troca de conta do agy pelo Trocador", () => {
  let tmp: ReturnType<typeof pastaTemporaria>;
  afterEach(() => tmp?.limpar());

  /** Executor do agy de mentira: o /usage responde o JSON; a renovação regrava o token da pasta com validade nova. */
  function execAgy(aoRenovar?: (pasta: string) => void) {
    const chamadas: string[][] = [];
    const exec: Executor = {
      rodar: async (argv: string[], op: OpcoesRodar = {}): Promise<Resultado> => {
        chamadas.push(argv);
        if (argv.includes("/usage")) {
          aoRenovar?.(op.cwd ?? "");
          return { codigo: 0, saida: JSON.stringify(USO_JSON), erro: "" };
        }
        return { codigo: 0, saida: "", erro: "" };
      },
      iniciar: (): Processo => new ProcessoFalso(),
    };
    return { exec, chamadas };
  }

  test("troca o token ativo, guarda o mais novo da que sai e preserva o resto do arquivo ativo", async () => {
    tmp = pastaTemporaria();
    const relogio = new RelogioFalso();
    const { exec } = execAgy();
    const estado = estadoInicial();
    const trocador = novoTrocadorAgy({ estado, c: tmp.c, exec, relogio, log: new LogMemoria(), salvar: () => undefined });
    assert.equal(trocador.provedor, "agy");
    const cred = new CredenciaisAgyArquivo(tmp.c.principalAgyDir);

    // a conta A está ativa, com um campo da máquina no arquivo ativo que não pode sumir na troca
    await cred.gravar(PRINCIPAL, blobAgy("A1", 3600, relogio.agora(), { outraChave: "da-maquina" }));
    const a = (await trocador.conferirPrincipal())!;
    assert.ok(a, "a conta ativa do agy é adotada pelo e-mail do /usage");
    assert.equal(estado.contas[a]!.provedor, "agy");
    assert.ok(estado.contas[a]!.pasta.startsWith(tmp.c.contasAgy), "a pasta da conta do agy fica em contas-agy");

    // a conta B, estacionada: token guardado na pasta dela e leitura de uso fresca (dispensa a conferência)
    const perfilB: Perfil = { accountUuid: null, email: "b@exemplo.com", orgUuid: null, org: null, orgTipo: null, tier: null };
    const pastaB = trocador.novaPasta();
    const b = trocador.registrar(perfilB, pastaB, blobAgy("B1", 3600, relogio.agora()));
    await cred.gravar(pastaB, blobAgy("B1", 3600, relogio.agora()));
    Object.assign(estado.contas[b]!, { janelas: [{ tipo: "five_hour", pct: 5, resetEm: relogio.agora() + 3600 }], lidoEm: relogio.agora(), fonte: "api" });

    const r = await trocador.trocar(b, "teste");
    assert.ok(r.ok, r.erro);
    const ativo = await cred.ler(PRINCIPAL);
    assert.equal(oauthDe(ativo, "agy").accessToken, "B1");
    assert.equal(ativo!.outraChave, "da-maquina", "o resto do arquivo ativo do agy fica na troca");
    assert.equal(oauthDe(await cred.ler(estado.contas[a]!.pasta), "agy").accessToken, "A1", "o token mais novo da que sai volta para a pasta dela");
    // v2: a ativa é por provedor — a troca do agy mexe em `ativaAgy` e NÃO toca na ativa do Claude
    assert.equal(estado.ativaAgy, b);
    assert.equal(estado.ativa, null);
  });

  test("sem e-mail no /usage (agy 1.5.x), a principal é adotada pelo hash do token", async () => {
    tmp = pastaTemporaria();
    const relogio = new RelogioFalso();
    const exec: Executor = {
      rodar: async (argv: string[]): Promise<Resultado> =>
        argv.includes("/usage") ? { codigo: 0, saida: JSON.stringify(USO_JSON_REAL), erro: "" } : { codigo: 0, saida: "", erro: "" },
      iniciar: (): Processo => new ProcessoFalso(),
    };
    const estado = estadoInicial();
    const trocador = novoTrocadorAgy({ estado, c: tmp.c, exec, relogio, log: new LogMemoria(), salvar: () => undefined });
    const cred = new CredenciaisAgyArquivo(tmp.c.principalAgyDir);

    // a conta já cadastrada (pela importação da pasta de tokens, sem e-mail descoberto), com o token dela
    // guardado — o arquivo dela declara o e-mail (id_token_email), como nos arquivos reais do agy
    const perfil: Perfil = { accountUuid: null, email: "", orgUuid: null, org: null, orgTipo: null, tier: null };
    const pasta = trocador.novaPasta();
    const id = trocador.registrar(perfil, pasta, blobAgy("A1", 3600, relogio.agora()));
    await cred.gravar(pasta, blobAgy("A1", 3600, relogio.agora(), { id_token_email: "dona@exemplo.com" }));
    // na principal está o mesmo login, mas com o token de ACESSO já renovado (girou sozinho): o de renovação é o mesmo
    const girado: Blob = {
      auth_method: "oauth",
      token: { access_token: "A2", refresh_token: "r-A1", token_type: "Bearer", expiry: new Date((relogio.agora() + 3600) * 1000).toISOString() },
    };
    await cred.gravar(PRINCIPAL, girado);

    const achada = await trocador.conferirPrincipal();
    assert.equal(achada, id, "a adoção casa pelo token de renovação, sem depender do e-mail do /usage nem do acesso girado");
    assert.equal(estado.ativaAgy, id);
    assert.equal(estado.contas[id]!.email, "dona@exemplo.com", "o nome da conta vem do id_token_email do arquivo dela");
    assert.equal(Object.keys(estado.contas).length, 1, "nenhuma conta nova foi criada");
  });

  test("renovar uma conta estacionada do agy: a validade do token avança e o Trocador aceita", async () => {
    tmp = pastaTemporaria();
    const relogio = new RelogioFalso();
    const cred = new CredenciaisAgyArquivo(tmp.c.principalAgyDir);
    // a "renovação" do agy falso: rodar o /usage na pasta regrava o token dela vencido por um novo
    const { exec } = execAgy((pasta) => {
      if (pasta) fs.writeFileSync(path.join(pasta, "antigravity-oauth-token"), JSON.stringify(blobAgy("C2", 3600, relogio.agora())));
    });
    const estado = estadoInicial();
    const trocador = novoTrocadorAgy({ estado, c: tmp.c, exec, relogio, log: new LogMemoria(), salvar: () => undefined });
    const perfilC: Perfil = { accountUuid: null, email: "c@exemplo.com", orgUuid: null, org: null, orgTipo: null, tier: null };
    const pastaC = trocador.novaPasta();
    const c = trocador.registrar(perfilC, pastaC, blobAgy("C1", -60, relogio.agora()));
    await cred.gravar(pastaC, blobAgy("C1", -60, relogio.agora())); // vencido há 1 min
    const r = await trocador.renovarSeguro(c);
    assert.equal(r, true);
    assert.equal(oauthDe(await cred.ler(pastaC), "agy").accessToken, "C2");
  });
});
