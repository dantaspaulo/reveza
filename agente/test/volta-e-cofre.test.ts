// 0.34.7, duas regras da chave do cofre:
// - `reveza cofre iniciar` só cria a chave quando a nuvem RESPONDE que a instalação não tem nenhuma. Em 31/12/2026 o login
//   barrado (429) era lido como "não há chave", e uma segunda dividiria o cofre.
// - o computador revogado que ainda tem a chave volta por `reveza ligar` com um acesso novo do painel, como um computador
//   novo: código na tela dele, digitado num computador que já está dentro. Ter a chave não vale de atalho.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { executarCli, type Ambiente } from "../src/cli.js";
import { impressaoDaChave, pedirParaEntrar } from "../src/ligar.js";
import { GuardaFalsa, SEGREDO_COFRE } from "../src/cofre/guarda.js";
import { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import { ErroNuvem, LOGIN_BARRADO, LOGIN_RECUSADO } from "../src/nuvem/tipos.js";
import { ApiFalsa, BancoFalso, CliFalsa, ExecutorFalso, NuvemFalsa, pastaTemporaria, RelogioFalso, T0 } from "./falsos.js";

let tmp: ReturnType<typeof pastaTemporaria>;
let banco: BancoFalso;
beforeEach(() => {
  tmp = pastaTemporaria();
  banco = new BancoFalso();
});
afterEach(() => tmp.limpar());

type Pc = Ambiente & { saidas: string[]; erros: string[]; guarda: GuardaFalsa; nuvem: NuvemFalsa; relogio: RelogioFalso };

function computador(id: string, extra: Partial<Ambiente> = {}): Pc {
  const saidas: string[] = [];
  const erros: string[] = [];
  const guarda = new GuardaFalsa();
  const nuvem = new NuvemFalsa(banco, id);
  return {
    c: tmp.c, sistema: "macos", exec: new ExecutorFalso(), relogio: new RelogioFalso(),
    saida: (t) => saidas.push(t), erro: (t) => erros.push(t), perguntar: async () => "",
    env: { REVEZA_PORTA: "1" }, script: "/app/cli.js",
    fabricas: { cred: () => new CredenciaisFalsas(), guarda: async () => guarda, api: () => new ApiFalsa(), cli: () => new CliFalsa(), nuvem: async () => nuvem },
    saidas, erros, guarda, nuvem, ...extra,
  } as Pc;
}
const chave = (n: number) => Buffer.alloc(32, n);
const comChave = async (pc: Pc, n: number) => pc.guarda.gravar(SEGREDO_COFRE, chave(n).toString("base64"));

const barrado = () => new ErroNuvem("login do computador barrado pela nuvem (excesso de pedidos 429); espero e entro sozinho", true, LOGIN_BARRADO);

describe("cofre iniciar: na dúvida, não cria", () => {
  const falhas: [string, () => Error][] = [
    ["o login barrado (429)", barrado],
    ["sem rede", () => new ErroNuvem("fetch failed", true)],
    ["a nuvem respondendo 503", () => new ErroNuvem("agente_registrar: a nuvem respondeu 503", true)],
    ["a função que a nuvem recém-criada ainda não enxerga", () => new ErroNuvem("Could not find the function public.agente_registrar in the schema cache", false, "PGRST202")],
    ["um erro que não é da nuvem", () => new Error("x")],
  ];
  for (const [nome, erro] of falhas) {
    test(`${nome} ao entrar: tenta 3 vezes em uns 2 minutos, não cria e diz o que fazer`, async () => {
      const pc = computador("pc-1");
      let vezes = 0;
      pc.nuvem.registrar = async () => { vezes++; throw erro(); };
      assert.equal(await executarCli(["cofre", "iniciar"], pc), 1);
      assert.equal(vezes, 3);
      assert.equal(pc.relogio.agora() - T0, 100);
      assert.equal(await pc.guarda.ler(SEGREDO_COFRE), null, "nenhuma chave foi criada");
      assert.match(pc.erros.join("\n"), /não criei outra\. Rode reveza cofre iniciar daqui a alguns minutos/);
      assert.equal(banco.cofreImpressao, null);
    });
  }

  test("entrou, mas a leitura da impressão da chave falhou: não cria", async () => {
    const pc = computador("pc-1");
    pc.nuvem.cofreImpressao = async () => { throw new ErroNuvem("fetch failed", true); };
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 1);
    assert.equal(await pc.guarda.ler(SEGREDO_COFRE), null);
  });

  test("barrado e logo depois liberado: cria uma só, com a impressão na nuvem", async () => {
    const pc = computador("pc-1");
    const registrar = pc.nuvem.registrar.bind(pc.nuvem);
    let vezes = 0;
    pc.nuvem.registrar = async (n: string) => { if (++vezes < 3) throw barrado(); return registrar(n); };
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 0, pc.erros.join("\n"));
    const k = Buffer.from((await pc.guarda.ler(SEGREDO_COFRE))!, "base64");
    assert.equal(banco.cofreImpressao, impressaoDaChave(k));
    assert.equal(pc.saidas.filter((x) => /tento de novo em (?:35|65) s/.test(x)).length, 2, "diz que está esperando");
    assert.match(pc.saidas.at(-1)!, /Chave do cofre criada/);
  });

  test("barrado e, quando a nuvem responde, a instalação já tem chave: não cria", async () => {
    banco.cofreImpressao = impressaoDaChave(chave(7));
    const pc = computador("pc-1");
    const registrar = pc.nuvem.registrar.bind(pc.nuvem);
    let vezes = 0;
    pc.nuvem.registrar = async (n: string) => { if (++vezes === 1) throw barrado(); return registrar(n); };
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 1);
    assert.equal(await pc.guarda.ler(SEGREDO_COFRE), null);
    // ele já entrou na instalação: `reveza ligar` diria "já entrou" e não resolveria
    assert.match(pc.erros.join("\n"), /já está na instalação, mas sem a chave do cofre.*--mostrar-frase.*--frase/);
  });

  test("computador novo numa instalação com chave: não cria nem espera", async () => {
    banco.cofreImpressao = impressaoDaChave(chave(7));
    banco.pendentes.add("pc-novo");
    const pc = computador("pc-novo");
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 1);
    assert.equal(pc.relogio.agora(), T0);
    assert.equal(await pc.guarda.ler(SEGREDO_COFRE), null);
    assert.match(pc.erros.join("\n"), /já tem a chave do cofre: este computador a recebe com `reveza ligar`/);
  });

  test("criou, mas a nuvem não registrou a impressão: fica com a chave e avisa", async () => {
    const pc = computador("pc-1");
    const impressao = pc.nuvem.cofreImpressao.bind(pc.nuvem);
    pc.nuvem.cofreImpressao = async (x) => { if (x) throw new ErroNuvem("fetch failed", true); return impressao(x); };
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 0);
    assert.ok(await pc.guarda.ler(SEGREDO_COFRE));
    assert.match(pc.saidas.join("\n"), /ainda não registrou esta chave.*não ligue outro computador/);
  });

  test("quem ficou sem a chave na primeira instalação ouve sempre o comando certo: reveza ligar e o doctor mandam rodar cofre iniciar", async () => {
    const pc = computador("pc-1");
    // o agente já se registrou sozinho; ainda não há chave nenhuma
    await pc.nuvem.registrar("x");
    assert.equal(await executarCli(["ligar"], pc), 1);
    assert.match(pc.erros.join("\n"), /ainda não tem chave do cofre: rode reveza cofre iniciar/);
    const doDoctor = async () => {
      await pc.guarda.gravar("computador", JSON.stringify({ url: "https://exemplo.supabase.co", chavePublica: "k", email: "pc@empresa.exemplo", senha: "s".repeat(64) }));
      pc.saidas.length = 0;
      await executarCli(["doctor", "--so-ver", "--json"], pc);
      return (JSON.parse(pc.saidas.join("\n")) as { id: string; fazer?: string }[]).find((x) => x.id === "chaveiro")!.fazer!;
    };
    assert.match(await doDoctor(), /rode reveza cofre iniciar/);
    banco.cofreImpressao = impressaoDaChave(chave(7));
    pc.erros.length = 0;
    assert.equal(await executarCli(["ligar"], pc), 1);
    assert.match(pc.erros.join("\n"), /--mostrar-frase.*--frase/);
    assert.match(await doDoctor(), /--mostrar-frase.*--frase/);
    pc.nuvem.cofreImpressao = async () => { throw new ErroNuvem("agente_cofre_impressao: só computador", false, "42501"); };
    assert.match(await doDoctor(), /Ligar computador novo.*reveza ligar/, "computador de fora, ou sem resposta: o caminho de sempre");
  });

  test("acesso revogado, vencido ou recusado: não cria, não insiste e diz como voltar", async () => {
    for (const e of [
      new ErroNuvem("login do computador recusado: User is banned", false, LOGIN_RECUSADO),
      new ErroNuvem("agente_registrar: computador revogado", false, "42501"),
      new ErroNuvem("agente_registrar: código de acesso vencido: crie outro no painel", false, "42501"),
      new ErroNuvem("agente_registrar: acesso sem registro: crie outro no painel", false, "42501"),
    ]) {
      const pc = computador("pc-1");
      let vezes = 0;
      pc.nuvem.registrar = async () => { vezes++; throw e; };
      assert.equal(await executarCli(["cofre", "iniciar"], pc), 1, e.message);
      assert.equal(vezes, 1, e.message);
      assert.equal(await pc.guarda.ler(SEGREDO_COFRE), null);
      assert.match(pc.erros.join("\n"), /não aceita mais o acesso deste computador.*Ligar computador novo.*--ligar/);
    }
  });

  test("não deu para ler o acesso da nuvem (o chaveiro lançou): não cria", async () => {
    const pc = computador("pc-1");
    pc.fabricas!.nuvem = async () => { throw new Error("o chaveiro não respondeu"); };
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 1);
    assert.equal(await pc.guarda.ler(SEGREDO_COFRE), null);
  });

  test("a instalação usa a nuvem, mas o acesso sumiu daqui (chaveiro fechado lê vazio): não cria; sem nuvem na instalação, cria", async () => {
    const pc = computador("pc-1");
    pc.fabricas!.nuvem = async () => null;
    fs.mkdirSync(tmp.c.base, { recursive: true });
    const arq = path.join(tmp.c.base, "instalacao.json");
    fs.writeFileSync(arq, JSON.stringify({ versao: "0.34.6", nuvem: { url: "https://exemplo.supabase.co" } }));
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 1);
    assert.equal(await pc.guarda.ler(SEGREDO_COFRE), null);
    assert.match(pc.erros.join("\n"), /esta instalação usa a nuvem/);
    fs.writeFileSync(arq, JSON.stringify({ versao: "0.34.6", nuvem: null }));
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 0);
    assert.ok(await pc.guarda.ler(SEGREDO_COFRE));
  });

  test("quem já tem a chave nem pergunta à nuvem", async () => {
    const pc = computador("pc-1");
    await comChave(pc, 7);
    pc.nuvem.registrar = async () => { throw barrado(); };
    assert.equal(await executarCli(["cofre", "iniciar"], pc), 0);
    assert.equal(await pc.guarda.ler(SEGREDO_COFRE), chave(7).toString("base64"));
    assert.equal(pc.relogio.agora(), T0);
  });
});

describe("o computador revogado que volta", () => {
  /** O computador pede; quando o código aparece, `naTela` roda (a pessoa no outro computador), e depois o relógio segue. */
  async function pedir(pc: Pc, naTela: (codigo: string) => Promise<void>): Promise<number> {
    const dormir = pc.relogio.dormir.bind(pc.relogio);
    let vez = 0;
    pc.relogio.dormir = async (ms) => {
      if (vez++ === 0) {
        const codigo = /^ {4}([A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4})$/m.exec(pc.saidas.join("\n"))?.[1];
        assert.ok(codigo, pc.saidas.join("\n"));
        await naTela(codigo);
      }
      banco.agora = () => pc.relogio.agora();
      await dormir(ms ?? 0);
    };
    return executarCli(["ligar"], pc);
  }

  async function instalacao(n = 7) {
    const dentro = computador("pc-dentro");
    await comChave(dentro, n);
    banco.cofreImpressao = impressaoDaChave(chave(n));
    // o acesso novo que o painel criou para ele: pendente, como o de um computador novo
    banco.pendentes.add("pc-volta");
    const volta = computador("pc-volta");
    return { dentro, volta };
  }

  test("tem a chave e um acesso novo: mostra o código, e só entra depois de digitado num computador que já está dentro", async () => {
    const { dentro, volta } = await instalacao();
    await comChave(volta, 7);
    const saida = await pedir(volta, async (codigo) => {
      assert.ok(banco.pendentes.has("pc-volta"), "com o código na tela, ainda está de fora");
      assert.equal(await executarCli(["ligar", codigo], dentro), 0, dentro.erros.join("\n"));
    });
    assert.equal(saida, 0, volta.erros.join("\n"));
    assert.ok(!banco.pendentes.has("pc-volta"));
    assert.equal(await volta.guarda.ler(SEGREDO_COFRE), chave(7).toString("base64"));
    assert.deepEqual([...volta.guarda.d.keys()], [SEGREDO_COFRE], "a mesma chave: nada guardado à parte");
    assert.match(volta.saidas.join("\n"), /recebeu a chave do cofre[\s\S]*reveza servico instalar/);
  });

  test("quem tem a chave e não está voltando nem chega a pedir", async () => {
    const { volta } = await instalacao();
    await comChave(volta, 7);
    await assert.rejects(pedirParaEntrar(volta.guarda, volta.nuvem, { aoMostrarCodigo: () => assert.fail("mostrou o código"), dormir: async () => undefined }), /já tem a chave do cofre/);
    assert.equal(banco.pedidos.size, 0);
  });

  test("ninguém digitou o código: não entra, e nada muda aqui", async () => {
    const { volta } = await instalacao();
    await comChave(volta, 7);
    assert.equal(await pedir(volta, async () => undefined), 1);
    assert.match(volta.erros.join("\n"), /o pedido venceu/);
    assert.ok(banco.pendentes.has("pc-volta"));
    assert.equal(await volta.guarda.ler(SEGREDO_COFRE), chave(7).toString("base64"));
  });

  test("recusado no outro computador: não entra", async () => {
    const { dentro, volta } = await instalacao();
    await comChave(volta, 7);
    assert.equal(await pedir(volta, async () => void (await dentro.nuvem.ligacaoRecusar("pc-volta", "recusado_na_tela"))), 1);
    assert.match(volta.erros.join("\n"), /foi recusado na tela/);
    assert.ok(banco.pendentes.has("pc-volta"));
  });

  test("com a chave de outra instalação: não entra nem na segunda tentativa, e a chave daqui fica como estava", async () => {
    const { dentro, volta } = await instalacao();
    await comChave(volta, 9);
    await volta.guarda.gravar("computador", "acesso novo");
    volta.fabricas!.nuvem = async () => ((await volta.guarda.ler("computador")) ? volta.nuvem : null);
    assert.equal(await pedir(volta, async (codigo) => void (await executarCli(["ligar", codigo], dentro))), 1);
    assert.match(volta.erros.join("\n"), /de outra instalação do Reveza, e as duas não se misturam/);
    assert.match(volta.erros.join("\n"), /Se você não usa mais a de antes, apague os itens "Reveza AI" do chaveiro[^(]*\(sem chaveiro, a pasta ~\/\.reveza\/segredos/);
    // a nuvem já deu a chave por entregue: com o acesso guardado, a próxima tentativa (ou o serviço, ao religar) entraria com a chave errada
    assert.deepEqual([...volta.guarda.d], [[SEGREDO_COFRE, chave(9).toString("base64")]]);
    assert.equal(await executarCli(["ligar"], volta), 1);
    assert.ok(banco.pendentes.has("pc-volta"), "não se registrou como computador desta");
  });

  test("com a chave de outra instalação e o chaveiro que não deixa tirar o acesso: diz os dois", async () => {
    const { dentro, volta } = await instalacao();
    await comChave(volta, 9);
    await volta.guarda.gravar("computador", "acesso novo");
    volta.guarda.apagar = async () => undefined; // o chaveiro recusa calado
    assert.equal(await pedir(volta, async (codigo) => void (await executarCli(["ligar", codigo], dentro))), 1);
    assert.match(volta.erros.join("\n"), /de outra instalação do Reveza[\s\S]*Não consegui tirar do chaveiro o acesso novo/);
  });

  test("acesso de outra nuvem: recusa antes de gastar o código, que é de uso único", async () => {
    const { volta } = await instalacao();
    await comChave(volta, 7);
    fs.mkdirSync(tmp.c.base, { recursive: true });
    const arq = path.join(tmp.c.base, "instalacao.json");
    const acesso = { url: "https://exemplo.supabase.co", chavePublica: "k", email: "pc@empresa.exemplo", senha: "s".repeat(64) };
    await volta.guarda.gravar("computador", JSON.stringify(acesso));
    fs.writeFileSync(arq, JSON.stringify({ nuvem: { url: "https://outra.supabase.co" } }));
    assert.equal(await executarCli(["ligar"], volta), 1);
    assert.match(volta.erros.join("\n"), /de outra instalação do Reveza/);
    assert.equal(banco.pedidos.size, 0);
    fs.writeFileSync(arq, JSON.stringify({ nuvem: { url: acesso.url } }));
    assert.equal(await pedir(volta, async () => undefined), 1);
    assert.equal(banco.pedidos.size, 1, "a mesma nuvem: pede");
  });

  test("o --ligar do instalador com um acesso de outra instalação: o acesso daqui fica, que o computador ainda usa", async () => {
    const { volta } = await instalacao();
    fs.mkdirSync(tmp.c.base, { recursive: true });
    const daqui = JSON.stringify({ url: "https://exemplo.supabase.co", chavePublica: "k", email: "pc@empresa.exemplo", senha: "s".repeat(64) });
    fs.writeFileSync(path.join(tmp.c.base, "instalacao.json"), JSON.stringify({ nuvem: { url: "https://exemplo.supabase.co" } }));
    const entrar = (url: string, ...mais: string[]) => {
      volta.env.REVEZA_SENHA = "n".repeat(64);
      return executarCli(["nuvem", "entrar", "--url", url, "--chave-publica", "k", "--email", "novo@empresa.exemplo", ...mais], volta);
    };
    const guardado = async () => JSON.parse((await volta.guarda.ler("computador"))!) as { url: string; email: string };
    await comChave(volta, 7);
    await volta.guarda.gravar("computador", daqui);
    assert.equal(await entrar("https://outra.supabase.co", "--para-ligar"), 1);
    assert.match(volta.erros.join("\n"), /de outra instalação do Reveza/);
    assert.equal(await volta.guarda.ler("computador"), daqui);
    // a mesma instalação: o acesso novo entra
    assert.equal(await entrar("https://exemplo.supabase.co", "--para-ligar"), 0);
    assert.equal((await guardado()).email, "novo@empresa.exemplo");
    // a nuvem nova criada pelo instalador (sem --para-ligar), e o computador sem a chave, seguem como antes
    assert.equal(await entrar("https://outra.supabase.co"), 0);
    assert.equal((await guardado()).url, "https://outra.supabase.co");
    await volta.guarda.apagar(SEGREDO_COFRE);
    assert.equal(await entrar("https://terceira.supabase.co", "--para-ligar"), 0);
    assert.equal((await guardado()).url, "https://terceira.supabase.co");
  });

  test("com o acesso antigo (revogado): recusa e diz o caminho, sem mostrar código nem pedir nada", async () => {
    const { volta } = await instalacao();
    await comChave(volta, 7);
    for (const e of [new ErroNuvem("agente_registrar: computador revogado", false, "42501"), new ErroNuvem("login do computador recusado: User is banned", false, LOGIN_RECUSADO)]) {
      volta.nuvem.registrar = async () => { throw e; };
      volta.saidas.length = volta.erros.length = 0;
      assert.equal(await executarCli(["ligar"], volta), 1);
      assert.match(volta.erros.join("\n"), /Ligar computador novo.*--ligar/);
      assert.deepEqual(volta.saidas, []);
    }
    assert.equal(banco.pedidos.size, 0);
  });

  test("barrado ou sem rede não vira pedido de entrada", async () => {
    const { volta } = await instalacao();
    await comChave(volta, 7);
    for (const e of [barrado(), new ErroNuvem("fetch failed", true), new ErroNuvem("agente_registrar: permission denied for function", false, "42501")]) {
      volta.nuvem.registrar = async () => { throw e; };
      assert.equal(await executarCli(["ligar"], volta), 1);
      assert.ok(volta.erros.at(-1)!.includes(e.message), volta.erros.at(-1));
    }
    assert.equal(banco.pedidos.size, 0);
    assert.deepEqual(volta.saidas, []);
  });

  test("enquanto pede para voltar, não libera ninguém: o código se digita em outro computador", async () => {
    const { volta } = await instalacao();
    await comChave(volta, 7);
    assert.equal(await executarCli(["ligar", "AAAA-BBBB-CCCC"], volta), 1);
    assert.match(volta.erros.join("\n"), /ainda está pedindo para voltar/);
    assert.equal(banco.pedidos.size, 0);
  });

  test("o acesso novo com a chave não se dá entrada sozinho: pedir de novo depois de um pedido vencido é recusado pela nuvem", async () => {
    const { volta } = await instalacao();
    await comChave(volta, 7);
    assert.equal(await pedir(volta, async () => undefined), 1);
    assert.equal(await executarCli(["ligar"], volta), 1);
    assert.match(volta.erros.at(-1)!, /já pediu para entrar uma vez/);
    assert.ok(banco.pendentes.has("pc-volta"));
  });
});
