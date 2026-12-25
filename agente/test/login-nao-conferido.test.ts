// O login recém-feito que não se leu na hora de conferir (0.33.3). Quem acabava de entrar numa conta com o cofre de senhas do
// computador sem responder lia "O login não terminou", e a pasta era apagada: no Linux e no Windows, com o login dentro. Agora a
// pasta espera, com o pedido anotado, e a conferência se repete com as mesmas regras do fim do login.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import fsMutavel, * as fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import { aadConta, aadProprio, cifrarLogin, decifrarLogin } from "../src/cofre/cifra.js";
import { abrirCofre } from "../src/posse.js";
import { ARQUIVO_TOKEN_AGY } from "../src/credenciais/agy.js";
import { CredenciaisArquivo } from "../src/credenciais/arquivo.js";
import { EntradaIlegivel, type Blob } from "../src/credenciais/blob.js";
import type { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import { PRINCIPAL, type Credenciais } from "../src/credenciais/tipos.js";
import { lerChave } from "../src/ligar.js";
import { REMOVIDAS_S } from "../src/agente.js";
import { CONFERIR_PRESO_S, Logins, type Login } from "../src/logins.js";
import { LOGIN_A_CONFERIR as PEDIDO } from "../src/troca.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, ProcessoFalso, T0, uuidDaOrg, type Montado } from "./falsos.js";

const H = 3600;
let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());

const e = () => m.agente.estado;
const contaDe = (email: string) => Object.values(e().contas).find((c) => c.email === email);
const renovacaoDe = (b: Blob | null | undefined) => (b?.claudeAiOauth?.refreshToken as string | undefined) ?? null;
const guardado = (pasta: string) => renovacaoDe(m.cred.agora(pasta));
const login = (tok: string, horas: number) => blob(tok, true, horas * H, T0);
const eventos = (trecho: RegExp) => e().eventos.filter((x) => trecho.test(x.texto));
const registros = (email: string) => banco.chamadas.filter((c) => c.fn === "registrarConta" && c.args[0] === email).length;

async function preparar() {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem });
  banco.agora = () => m.relogio.agora();
  await ativaEm(m, "A", 10);
  m.cred.d.set(PRINCIPAL, login("A1", 48));
  await m.agente.esperar();
  await m.agente.busca();
  await m.agente.esperar();
}

/** As entradas que não respondem: a leitura comum diz "vazio", como a do macOS, e a estrita diz que não leu. */
const mudas = new Map<string, { quando: (n: number) => boolean; erro: Error; n: number }>();
function calar(entrada: string, { quando = () => true, erro = new Error("o chaveiro não respondeu") }: { quando?: (n: number) => boolean; erro?: Error } = {}) {
  const cred = m.cred as CredenciaisFalsas & { lerEstrito?: (x: string) => Promise<Blob | null> };
  if (!cred.lerEstrito) {
    mudas.clear();
    const ler = m.cred.ler.bind(m.cred);
    cred.ler = async (x) => (mudas.has(x) && mudas.get(x)!.quando(mudas.get(x)!.n + 1) ? null : ler(x));
    cred.lerEstrito = async (x) => {
      const q = mudas.get(x);
      if (q && q.quando(++q.n)) throw q.erro;
      return ler(x);
    };
  }
  mudas.set(entrada, { quando, erro, n: 0 });
  return () => void mudas.delete(entrada);
}

/** Um minuto: a busca e o ciclo, com o que eles deixam rodando. */
async function minutos(n: number) {
  for (let i = 0; i < n; i++) {
    m.relogio.t += 61;
    await m.agente.busca();
    await m.agente.ciclo();
    await m.agente.esperar();
  }
}

/** Entra numa conta, e o login acaba com o cofre sem responder. `entrou`: o login que ficou na pasta (null: nenhum). */
async function entrarMudo(pedido: string | null, entrou: Blob | null, { cancelar = false, proprio, deNovo }: { cancelar?: boolean; proprio?: string; deNovo?: string } = {}) {
  if (proprio ?? deNovo) {
    banco.comandos.push({ id: 900, acao: proprio ? "entrar_proprio" : "entrar_de_novo", corpo: { conta_id: proprio ?? deNovo, email: pedido }, pc: "pc-1", estado: "pendente" });
    await m.agente.busca();
    await m.agente.emEspera;
  } else m.agente.logins.iniciar(pedido);
  const l = [...m.agente.logins.mapa.values()].at(-1)!;
  const proc = m.cli.logins.at(-1)!.proc;
  const falar = calar(l.pasta);
  if (entrou) m.cred.d.set(l.pasta, entrou);
  proc.emitir("Paste code here if prompted >");
  if (cancelar) assert.equal(m.agente.logins.cancelar(l.id).ok, true);
  else proc.fim(0);
  await l.concluido;
  await m.agente.esperar();
  return { l, falar };
}

/** O agente religou: a lista de logins da memória se perde, e fica o que está no disco. */
function religar() {
  const a = m.agente as unknown as { logins: Logins; loginTerminou: (l: Login, id: string | null) => Promise<void> };
  a.logins = new Logins(m.agente.trocador, m.cred, m.cli, m.relogio, (l, id) => a.loginTerminou(l, id), (id) => m.agente.bloqueioProprio(id));
}

/** O agente morre no meio de um login, sem ver o fim dele, e religa. */
function morrerNoMeio() {
  for (const l of m.agente.logins.mapa.values()) if (l.proc.vivo) l.estado = "erro"; // quem vigiava o login morreu junto
  religar();
}

/** A pasta não sai do disco (no Windows, outro programa com o arquivo aberto), nem o login que está nela. */
function prender(pasta: string) {
  const { rmSync } = fsMutavel;
  const apagar = m.cred.apagar.bind(m.cred);
  let tentativas = 0;
  m.cred.apagar = async (x) => void (x !== pasta && (await apagar(x)));
  fsMutavel.rmSync = (alvo, opcoes) => {
    if (alvo !== pasta) return rmSync(alvo, opcoes);
    tentativas++;
    throw Object.assign(new Error("EBUSY: resource busy or locked, rmdir"), { code: "EBUSY" });
  };
  syncBuiltinESMExports();
  const soltar = () => {
    m.cred.apagar = apagar;
    fsMutavel.rmSync = rmSync;
    syncBuiltinESMExports();
  };
  return { soltar, tentativas: () => tentativas };
}

async function noCofreComum(letra: string, tok: string) {
  const c = banco.conta(`${letra.toLowerCase()}@exemplo.com`);
  const { cifrado, nonce } = cifrarLogin((await lerChave(m.guarda))!, aadConta(c.id, 5), blob(tok, true, 2 * H, m.relogio.agora()));
  c.cofre = { cifrado, nonce, versao: 5, expira_em: null };
  return c.id;
}

describe("o cofre de senhas não responde na hora em que o login acaba", () => {
  test("nada é apagado, o texto diz o que houve, e a conta entra sozinha quando ele responde", async () => {
    await preparar();
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60));
    assert.equal(l.estado, "erro");
    assert.match(l.mensagem, /cofre de senhas/);
    assert.match(l.mensagem, /[Nn]ão precisa entrar de novo/);
    assert.doesNotMatch(l.mensagem, /não terminou/);
    assert.ok(fs.existsSync(l.pasta), "a pasta fica");
    assert.equal(guardado(l.pasta), "r-B7", "com o login dentro");
    await minutos(3);
    assert.equal(contaDe("b@exemplo.com"), undefined, "sem ler, não entra");
    falar();
    await minutos(1);
    const b = contaDe("b@exemplo.com")!;
    assert.equal(b.pasta, l.pasta);
    assert.equal(b.precisaLogin, false);
    assert.equal(l.estado, "ok");
    assert.match(l.mensagem, /b@exemplo\.com.*conectada/);
    assert.equal(registros("b@exemplo.com"), 1, "e chega à nuvem uma vez");
    assert.equal(fs.existsSync(path.join(l.pasta, PEDIDO)), false, "a anotação sai da pasta da conta");
    await minutos(2);
    assert.equal(eventos(/b@exemplo\.com.*(conectada|entrou de novo)/).length, 1, "uma vez só");
  });

  test("ele não responde por horas: nada some, e quem olha o registro vê um aviso só", async () => {
    await preparar();
    const { l } = await entrarMudo("b@exemplo.com", login("B7", 60));
    const linhas = m.log.linhas.length;
    await minutos(30);
    assert.equal(guardado(l.pasta), "r-B7");
    assert.ok(fs.existsSync(path.join(l.pasta, PEDIDO)));
    assert.equal(eventos(/cofre de senhas/).length, 1);
    assert.equal(m.log.linhas.slice(linhas).filter((x) => /cofre de senhas|b@exemplo/.test(x)).length, 0);
  });

  for (const religou of [false, true]) {
    test(`ele responde, e não havia login${religou ? " (o agente religou no meio)" : ""}: a pasta sai, e quem pediu fica sabendo`, async () => {
      await preparar();
      const { l, falar } = await entrarMudo("b@exemplo.com", null);
      assert.ok(fs.existsSync(l.pasta));
      if (religou) religar();
      falar();
      await minutos(1);
      assert.equal(fs.existsSync(l.pasta), false);
      assert.match(m.agente.logins.mapa.get(l.id)!.mensagem, /não terminou/);
      assert.equal(eventos(/b@exemplo\.com não terminou/).length, 1);
      assert.equal(contaDe("b@exemplo.com"), undefined);
    });
  }

  test("com o cofre respondendo, o login que não terminou segue limpando a pasta na hora", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    calar("nenhuma");
    m.cli.logins.at(-1)!.proc.fim(1);
    await l.concluido;
    assert.match(l.mensagem, /não terminou/);
    assert.equal(fs.existsSync(l.pasta), false);
  });

  test("cancelado: não vira erro novo, e a pasta sai calada, com login ou sem: a conta não aparece horas depois", async () => {
    await preparar();
    const vazia = await entrarMudo("b@exemplo.com", null, { cancelar: true });
    assert.equal(vazia.l.mensagem, "Cancelado.");
    const cheia = await entrarMudo("c@exemplo.com", login("C7", 60), { cancelar: true });
    assert.equal(eventos(/cofre de senhas/).length, 0);
    vazia.falar();
    cheia.falar();
    await minutos(1);
    assert.equal(fs.existsSync(vazia.l.pasta), false);
    assert.equal(vazia.l.mensagem, "Cancelado.");
    assert.equal(eventos(/não terminou/).length, 0);
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.equal(guardado(cheia.l.pasta), null);
    assert.equal(fs.existsSync(cheia.l.pasta), false);
    assert.equal(cheia.l.mensagem, "Cancelado.");
  });

  test("cancelado, e ainda não conferido: a arrumação das pastas não toca nele", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    m.cred.d.set(l.pasta, login("C7", 60));
    const proc = m.cli.logins.at(-1)!.proc;
    proc.terminar = () => undefined; // o programa do login demora a sair
    m.agente.logins.cancelar(l.id);
    fs.rmSync(path.join(l.pasta, PEDIDO)); // sem a anotação no disco, vale a memória
    await m.agente.trocador.arrumarPastas(m.agente.logins.pastas());
    assert.equal(contaDe("c@exemplo.com"), undefined, "quem entrou não é quem se pediu");
    proc.fim(1);
    await l.concluido;
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.deepEqual(m.agente.logins.pastas(), new Set());
  });

  test("entrou com outro e-mail: a conta errada não entra, nem pela arrumação das pastas", async () => {
    await preparar();
    const { l, falar } = await entrarMudo("b@exemplo.com", login("C7", 60));
    falar();
    await m.agente.trocador.arrumarPastas(m.agente.logins.pastas());
    assert.equal(contaDe("c@exemplo.com"), undefined, "a arrumação não a adota antes da conferência");
    await minutos(1);
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.equal(guardado(l.pasta), null);
    assert.equal(fs.existsSync(l.pasta), false);
    assert.match(l.mensagem, /c@exemplo\.com/);
  });

  test("sem disco para a anotação, vale a memória: a arrumação das pastas não o adota", async () => {
    await preparar();
    const { l, falar } = await entrarMudo("b@exemplo.com", login("C7", 60));
    fs.rmSync(path.join(l.pasta, PEDIDO));
    falar();
    await m.agente.trocador.arrumarPastas(m.agente.logins.pastas());
    assert.equal(contaDe("c@exemplo.com"), undefined);
    await minutos(1);
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.equal(fs.existsSync(l.pasta), false);
  });

  for (const religou of [false, true]) {
    test(`a conta errada, e a pasta dela não sai do disco${religou ? " (o agente religa no meio)" : ""}: ela não entra, e a pasta sai quando der`, async () => {
      await preparar();
      const l = m.agente.logins.iniciar("b@exemplo.com");
      m.cred.d.set(l.pasta, login("C7", 60));
      const preso = prender(l.pasta);
      try {
        m.cli.logins.at(-1)!.proc.fim(0);
        await l.concluido;
        assert.match(l.mensagem, /entrou como c@exemplo\.com/);
        if (religou) religar();
        await minutos(3);
        assert.equal(preso.tentativas(), 4, "uma no fim do login, e uma por minuto");
        assert.equal(contaDe("c@exemplo.com"), undefined);
        assert.equal(guardado(l.pasta), "r-C7");
      } finally {
        preso.soltar();
      }
      await minutos(1);
      assert.equal(contaDe("c@exemplo.com"), undefined);
      assert.equal(guardado(l.pasta), null);
      assert.equal(fs.existsSync(l.pasta), false);
      assert.equal(eventos(/descartado/).length, 1);
    });
  }

  test("não havia login, e a pasta não sai do disco: o que aparecer nela depois não entra", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    const preso = prender(l.pasta);
    try {
      m.cli.logins.at(-1)!.proc.fim(1);
      await l.concluido;
      assert.match(l.mensagem, /não terminou/);
      m.cred.d.set(l.pasta, login("C7", 60));
      await minutos(2);
      assert.equal(contaDe("c@exemplo.com"), undefined);
    } finally {
      preso.soltar();
    }
    await minutos(1);
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.equal(guardado(l.pasta), null);
    assert.equal(fs.existsSync(l.pasta), false);
  });

  for (const proprio of [false, true]) {
    test(`cancelado durante a conferência: ${proprio ? "o próprio " : ""}não entra`, async () => {
      await preparar();
      const contaId = await noCofreComum("B", "B1");
      const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60), proprio ? { proprio: contaId } : {});
      const perfil = m.api.perfil.bind(m.api);
      m.api.perfil = async (tok: string) => {
        if (tok === "B7") m.agente.logins.cancelar(l.id);
        return perfil(tok);
      };
      falar();
      await minutos(1);
      assert.equal(contaDe("b@exemplo.com"), undefined);
      assert.equal(guardado(l.pasta), null);
      assert.equal(fs.existsSync(l.pasta), false);
      assert.equal(l.mensagem, "Cancelado.");
    });
  }

  test("sem e-mail pedido, entra a conta que vier", async () => {
    await preparar();
    const { falar } = await entrarMudo(null, login("D7", 60));
    falar();
    await minutos(1);
    assert.ok(contaDe("d@exemplo.com"));
  });

  test("a conta já existia e pedia login: volta a valer com a pasta nova, e a antiga sai", async () => {
    await preparar();
    const b = contaEstacionada(m, "B", 5);
    const antiga = e().contas[b]!.pasta;
    m.cred.d.set(antiga, login("B1", 80));
    Object.assign(e().contas[b]!, { precisaLogin: true, erro: "o login venceu" });
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60));
    assert.equal(e().contas[b]!.pasta, antiga);
    falar();
    await minutos(1);
    assert.equal(e().contas[b]!.pasta, l.pasta);
    assert.equal(e().contas[b]!.precisaLogin, false);
    assert.equal(guardado(antiga), null);
  });

  test("a API não diz de quem é o login na hora: mesmo caminho, com as mesmas regras", async () => {
    await preparar();
    m.api.semRede = true;
    const l = m.agente.logins.iniciar("b@exemplo.com");
    m.cred.d.set(l.pasta, login("C7", 60));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    assert.match(l.mensagem, /não consegui ler o perfil/);
    m.api.semRede = false;
    await minutos(1);
    assert.equal(contaDe("c@exemplo.com"), undefined, "a conta errada não entra por esse caminho");
    assert.equal(fs.existsSync(l.pasta), false);
    // sem a API para dizer (o acesso venceu na espera), vale o que o assistente anotou na pasta
    m.api.semRede = true;
    const l2 = m.agente.logins.iniciar("d@exemplo.com");
    m.cred.d.set(l2.pasta, login("D7", 60));
    fs.writeFileSync(path.join(l2.pasta, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: "acc-D", organizationUuid: uuidDaOrg("D"), emailAddress: "d@exemplo.com" } }));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l2.concluido;
    assert.equal(contaDe("d@exemplo.com"), undefined);
    await minutos(1);
    assert.equal(contaDe("d@exemplo.com")?.pasta, l2.pasta);
  });
});

describe("enquanto o login esperava, a conta seguiu", () => {
  test("alguém entrou de novo nela: vale o login emitido por último, e o que esperou sai", async () => {
    await preparar();
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 50));
    const l2 = m.agente.logins.iniciar("b@exemplo.com");
    m.cred.d.set(l2.pasta, login("B8", 60));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l2.concluido;
    await m.agente.esperar();
    falar();
    await minutos(1);
    const b = contaDe("b@exemplo.com")!;
    assert.equal(b.pasta, l2.pasta);
    assert.equal(guardado(b.pasta), "r-B8");
    assert.equal(fs.existsSync(l.pasta), false);
    assert.equal(guardado(l.pasta), null);
  });

  test("a pasta da conta é que não responde: o que esperava segue esperando, e nada sai", async () => {
    await preparar();
    const b = contaEstacionada(m, "B", 5);
    m.cred.d.set(e().contas[b]!.pasta, login("B8", 60));
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 50));
    const falarB = calar(e().contas[b]!.pasta);
    falar();
    await minutos(2);
    assert.equal(guardado(l.pasta), "r-B7");
    assert.equal(guardado(e().contas[b]!.pasta), "r-B8");
    falarB();
    await minutos(1);
    assert.equal(guardado(e().contas[b]!.pasta), "r-B8");
    assert.equal(fs.existsSync(l.pasta), false);
  });

  test("outro computador entrou nela depois: o cofre fica com o mais novo, e este também", async () => {
    await preparar();
    const contaId = await noCofreComum("B", "B9");
    const b = contaEstacionada(m, "B", 5, { contaId });
    Object.assign(e().contas[b]!, { precisaLogin: true, versaoCofre: 4 });
    const { falar } = await entrarMudo("b@exemplo.com", blob("B7", true, H, T0));
    falar();
    // só a conferência: a busca, se passasse antes, já traria o do cofre
    await m.agente.logins.conferirDeNovo();
    assert.equal(e().contas[b]!.precisaLogin, false);
    assert.equal(guardado(e().contas[b]!.pasta), "r-B9");
    const c = banco.contas.get(contaId)!.cofre!;
    const chave = (await lerChave(m.guarda))!;
    assert.equal(renovacaoDe(abrirCofre(chave, contaId, "b@exemplo.com", c)), "r-B9");
  });

  test("com o cofre respondendo, quem entra de novo troca o login na hora, vença ele quando vencer", async () => {
    await preparar();
    const b = contaEstacionada(m, "B", 5);
    m.cred.d.set(e().contas[b]!.pasta, login("B8", 80));
    const l = m.agente.logins.iniciar("b@exemplo.com");
    m.cred.d.set(l.pasta, login("B9", 60));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    assert.equal(e().contas[b]!.pasta, l.pasta);
    assert.equal(guardado(l.pasta), "r-B9");
  });

  test("um login à espera que dá erro não segura os outros", async () => {
    await preparar();
    const errado = await entrarMudo("b@exemplo.com", login("C7", 60));
    const certo = await entrarMudo("d@exemplo.com", login("D7", 60));
    errado.falar();
    certo.falar();
    const apagar = m.cred.apagar.bind(m.cred);
    m.cred.apagar = async (x) => {
      if (x === errado.l.pasta) throw new Error("não apagou");
      return apagar(x);
    };
    await assert.rejects(m.agente.logins.conferirDeNovo(), /não apagou/);
    assert.equal(contaDe("d@exemplo.com")?.pasta, certo.l.pasta);
    m.cred.apagar = apagar;
    await m.agente.logins.conferirDeNovo();
    assert.equal(guardado(errado.l.pasta), null, "e o que deu erro é tentado de novo");
    assert.equal(contaDe("c@exemplo.com"), undefined);
  });

  test("a conferência de um deles não termina nunca: os outros se conferem, e a dele não começa de novo por cima", async () => {
    await preparar();
    const preso = await entrarMudo("b@exemplo.com", login("B7", 60));
    const outro = await entrarMudo("c@exemplo.com", login("C7", 60));
    const quem = m.agente.trocador.identidade.bind(m.agente.trocador);
    let soltar = () => undefined as void;
    let perguntas = 0;
    m.agente.trocador.identidade = async (b) => {
      if (renovacaoDe(b) !== "r-B7") return quem(b);
      perguntas++;
      await new Promise<void>((r) => (soltar = r));
      return quem(b);
    };
    preso.falar();
    outro.falar();
    const volta = m.agente.logins.conferirDeNovo();
    volta.catch(() => undefined);
    for (let i = 0; i < CONFERIR_PRESO_S / 60 + 1; i++) await m.relogio.avancar(60_000);
    await assert.rejects(volta, /b@exemplo\.com não terminou em 10 min/);
    assert.ok(contaDe("c@exemplo.com"));
    assert.ok(m.agente.logins.pastas().has(preso.l.pasta));
    await m.agente.logins.conferirDeNovo();
    assert.equal(perguntas, 1);
    soltar();
    await m.relogio.avancar(0);
    assert.equal(contaDe("b@exemplo.com")?.pasta, preso.l.pasta, "o que voltou depois ainda vale");
    assert.equal(m.agente.logins.pastas().size, 0);
  });

  test("a conta daqui tem um login mais velho: entra o que esperou", async () => {
    await preparar();
    const b = contaEstacionada(m, "B", 5);
    m.cred.d.set(e().contas[b]!.pasta, login("B8", 40));
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60));
    falar();
    await minutos(1);
    assert.equal(e().contas[b]!.pasta, l.pasta);
  });
});

describe("removeram a conta no painel com um login dela à espera", () => {
  const remover = async (contaId: string, email: string) => {
    banco.contas.delete(contaId);
    banco.removidas.push({ conta_id: contaId, email });
    m.relogio.t += REMOVIDAS_S + 1;
    await m.agente.esquecerRemovidas();
  };

  for (const religou of [false, true]) {
    test(`ela não volta sozinha${religou ? ", mesmo com o agente religado no meio" : ""}; o login de outra conta entra`, async () => {
      await preparar();
      const contaId = banco.conta("b@exemplo.com").id;
      const b = contaEstacionada(m, "B", 5, { contaId });
      e().contas[b]!.precisaLogin = true;
      const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60));
      const outra = await entrarMudo("d@exemplo.com", login("D7", 60));
      if (religou) religar();
      await remover(contaId, "b@exemplo.com");
      assert.equal(contaDe("b@exemplo.com"), undefined);
      falar();
      outra.falar();
      await minutos(3);
      assert.equal(contaDe("b@exemplo.com"), undefined);
      assert.equal(registros("b@exemplo.com"), 0);
      assert.equal(guardado(l.pasta), null, "o login dela sai do computador");
      assert.equal(fs.existsSync(l.pasta), false);
      assert.ok(contaDe("d@exemplo.com"));
    });
  }

  test("a pasta dela não sai do disco (no Windows, outro programa com ela aberta): o login à espera sai antes, e ela sai depois", async () => {
    await preparar();
    const contaId = banco.conta("b@exemplo.com").id;
    const b = contaEstacionada(m, "B", 5, { contaId });
    fs.mkdirSync(e().contas[b]!.pasta, { recursive: true });
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60));
    const { soltar } = prender(e().contas[b]!.pasta);
    await remover(contaId, "b@exemplo.com");
    falar();
    await minutos(1);
    assert.ok(e().contas[b], "a pasta dela ainda está presa");
    assert.equal(fs.existsSync(l.pasta), false, "e o login que esperava não entrou");
    soltar();
    m.relogio.t += REMOVIDAS_S + 1;
    await m.agente.esquecerRemovidas();
    assert.equal(contaDe("b@exemplo.com"), undefined);
  });

  test("o login era da mesma pessoa noutra organização: esse não sai", async () => {
    await preparar();
    const contaId = banco.conta("b@exemplo.com").id;
    contaEstacionada(m, "B", 5, { contaId });
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60));
    fs.writeFileSync(path.join(l.pasta, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: "acc-B", organizationUuid: uuidDaOrg("Z"), emailAddress: "b@exemplo.com" } }));
    await remover(contaId, "b@exemplo.com");
    falar();
    await minutos(1);
    assert.equal(contaDe("b@exemplo.com")?.pasta, l.pasta);
  });

  for (const religou of [false, true]) {
    test(`ela nem estava neste computador${religou ? " (o agente religa no meio)" : ""}: o Entrar de novo dela também não a traz de volta`, async () => {
      await preparar();
      const contaId = await noCofreComum("B", "B1");
      const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60), { deNovo: contaId });
      if (religou) religar();
      await remover(contaId, "b@exemplo.com");
      falar();
      await minutos(2);
      assert.equal(contaDe("b@exemplo.com"), undefined);
      assert.equal(registros("b@exemplo.com"), 0);
      assert.equal(fs.existsSync(l.pasta), false);
    });
  }

  test("a lista das removidas não se leu: sem a posse dela, o login não volta ao cofre com outro número", async () => {
    await preparar();
    const contaId = await noCofreComum("B", "B1");
    const b = contaEstacionada(m, "B", 5, { contaId });
    e().contas[b]!.precisaLogin = true;
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60));
    const { contasRemovidas, pegarPosse } = nuvem;
    nuvem.contasRemovidas = async () => Promise.reject(new Error("sem internet"));
    // como a 0068: a posse de uma conta que não existe dá erro
    nuvem.pegarPosse = async (id, ...resto) => (banco.contas.has(id) ? pegarPosse.call(nuvem, id, ...resto) : Promise.reject(new Error("foreign key")));
    banco.contas.delete(contaId);
    banco.removidas.push({ conta_id: contaId, email: "b@exemplo.com" });
    falar();
    await m.agente.logins.conferirDeNovo();
    await m.agente.esperar();
    assert.equal(e().contas[b]?.pasta, l.pasta);
    assert.equal(registros("b@exemplo.com"), 0);
    nuvem.contasRemovidas = contasRemovidas;
    await m.agente.esquecerRemovidas(true);
    assert.equal(contaDe("b@exemplo.com"), undefined);
  });

  test("a remoção é de agora, e o cofre voltou a responder: ela vem antes de o login entrar", async () => {
    await preparar();
    const contaId = banco.conta("b@exemplo.com").id;
    contaEstacionada(m, "B", 5, { contaId });
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60));
    await minutos(1);
    banco.contas.delete(contaId);
    banco.removidas.push({ conta_id: contaId, email: "b@exemplo.com" });
    falar();
    await minutos(1);
    assert.equal(contaDe("b@exemplo.com"), undefined);
    assert.equal(registros("b@exemplo.com"), 0);
    assert.equal(guardado(l.pasta), null);
  });

  for (const terminal of [false, true]) test(`ela saiu antes, e a pessoa a conectou de novo (${terminal ? "terminal" : "painel"}): esse login entra`, async () => {
    await preparar();
    const contaId = banco.conta("b@exemplo.com").id;
    contaEstacionada(m, "B", 5, { contaId });
    banco.contas.delete(contaId);
    banco.removidas.push({ conta_id: contaId, email: "b@exemplo.com" });
    if (terminal) m.agente.alvoPonte().conectar({ email: "b@exemplo.com" });
    else {
      banco.comandos.push({ id: 900, acao: "conectar", corpo: { email: "b@exemplo.com" }, pc: "pc-1", estado: "pendente" });
      await m.agente.busca();
      await m.agente.emEspera;
    }
    const l = [...m.agente.logins.mapa.values()].at(-1)!;
    const falar = calar(l.pasta);
    m.cred.d.set(l.pasta, login("B7", 60));
    await m.agente.esperar();
    m.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    await minutos(1);
    falar();
    await minutos(1);
    assert.equal(contaDe("b@exemplo.com")?.pasta, l.pasta);
    assert.notEqual(contaDe("b@exemplo.com")?.contaId, contaId);
  });

  test("a conta está em uso aqui: ela espera a troca, e o login também", async () => {
    await preparar();
    const a = contaDe("a@exemplo.com")!;
    const { l } = await entrarMudo("a@exemplo.com", login("A7", 60));
    await remover(a.contaId!, "a@exemplo.com");
    assert.ok(contaDe("a@exemplo.com"));
    assert.notEqual(l.mensagem, "Cancelado.");
  });

  test("o login próprio dela também não volta", async () => {
    await preparar();
    const contaId = await noCofreComum("X", "X9");
    contaEstacionada(m, "X", 10, { contaId });
    const { l, falar } = await entrarMudo("x@exemplo.com", blob("X7", true, 60 * H, T0), { proprio: contaId });
    await remover(contaId, "x@exemplo.com");
    falar();
    await minutos(2);
    assert.equal(contaDe("x@exemplo.com"), undefined);
    assert.equal(guardado(l.pasta), null);
    assert.equal(banco.proprios.has(`${contaId}|pc-1`), false);
  });
});

describe("o login só deste computador", () => {
  async function semProprio() {
    await preparar();
    const xId = await noCofreComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    return { x, xId };
  }
  const abrir = async (xId: string) => {
    const p = banco.proprios.get(`${xId}|pc-1`)!;
    return renovacaoDe(decifrarLogin((await lerChave(m.guarda))!, aadProprio(xId, "pc-1", p.versao), p.cifrado, p.nonce));
  };
  function soProprio(xId: string) {
    assert.equal(registros("x@exemplo.com"), 0, "nunca vai ao registro comum");
    assert.equal(banco.contas.get(xId)!.cofre!.versao, 5, "nem ao cofre comum");
  }

  for (const religou of [false, true]) {
    test(`espera e entra como próprio, nunca como comum${religou ? ", mesmo com o agente religado no meio" : ""}`, async () => {
      const { x, xId } = await semProprio();
      const { l, falar } = await entrarMudo("x@exemplo.com", blob("X7", true, 60 * H, T0), { proprio: xId });
      if (religou) religar();
      await minutos(2);
      soProprio(xId);
      assert.equal(e().contas[x]!.proprio, undefined);
      falar();
      await m.agente.trocador.arrumarPastas(m.agente.logins.pastas());
      assert.notEqual(e().contas[x]!.pasta, l.pasta, "a arrumação das pastas não o adota como comum");
      await minutos(1);
      soProprio(xId);
      assert.equal(e().contas[x]!.proprio, true);
      assert.equal(e().contas[x]!.pasta, l.pasta);
      assert.equal(await abrir(xId), "r-X7");
      assert.equal(fs.existsSync(path.join(l.pasta, PEDIDO)), false);
    });
  }

  test("o login comum guardado aqui vence depois: o próprio, que é outro login, entra do mesmo jeito", async () => {
    const { x, xId } = await semProprio();
    m.cred.d.set(e().contas[x]!.pasta, blob("X1", true, 90 * H, T0));
    const { l, falar } = await entrarMudo("x@exemplo.com", blob("X7", true, 60 * H, T0), { proprio: xId });
    falar();
    await m.agente.logins.conferirDeNovo();
    assert.equal(e().contas[x]!.proprio, true);
    assert.equal(e().contas[x]!.pasta, l.pasta);
  });

  test("na hora de conferir, a conta estava numa leitura de segundos: o login segue à espera, e entra depois", async () => {
    const { x, xId } = await semProprio();
    const { l, falar } = await entrarMudo("x@exemplo.com", blob("X7", true, 60 * H, T0), { proprio: xId });
    falar();
    m.agente.posse!.naMao(x, "leitura", m.relogio.agora());
    await m.agente.logins.conferirDeNovo();
    assert.equal(guardado(l.pasta), "r-X7", "o login não é jogado fora");
    assert.equal(e().contas[x]!.proprio, undefined);
    m.agente.posse!.posses.delete(x);
    await m.agente.logins.conferirDeNovo();
    assert.equal(e().contas[x]!.proprio, true);
    assert.equal(e().contas[x]!.pasta, l.pasta);
  });

  test("a conta segue ocupada por horas: o login fica guardado, e quem pediu fica sabendo, uma vez", async () => {
    const { x, xId } = await semProprio();
    const { l, falar } = await entrarMudo("x@exemplo.com", blob("X7", true, 60 * H, T0), { proprio: xId });
    falar();
    m.agente.posse!.naMao(x, "leitura", m.relogio.agora());
    for (let i = 0; i < 10; i++) {
      assert.equal(eventos(/segue ocupada neste computador/).length, i < 7 ? 0 : 1, `${i * 30} min`);
      await m.agente.logins.conferirDeNovo();
      m.relogio.t += 1800;
    }
    assert.match(l.mensagem, /segue ocupada neste computador/);
    assert.equal(guardado(l.pasta), "r-X7");
    m.agente.posse!.posses.delete(x);
    await m.agente.logins.conferirDeNovo();
    assert.equal(e().contas[x]!.proprio, true);
  });

  test("a anotação não abre quando o agente religa: ninguém o adota como comum, e ele entra quando ela abre", async () => {
    const { x, xId } = await semProprio();
    const { l, falar } = await entrarMudo("x@exemplo.com", blob("X7", true, 60 * H, T0), { proprio: xId });
    const nota = path.join(l.pasta, PEDIDO);
    const texto = fs.readFileSync(nota);
    fs.rmSync(nota);
    fs.mkdirSync(nota); // não se abre: aqui, é uma pasta
    religar();
    falar();
    await minutos(7);
    soProprio(xId);
    assert.equal(e().contas[x]!.proprio, undefined);
    assert.equal(guardado(l.pasta), "r-X7");
    assert.equal(eventos(/o pedido dele não abre/).length, 1, "avisa uma vez, depois de 5 min");
    fs.rmdirSync(nota);
    fs.writeFileSync(nota, texto);
    await minutos(1);
    soProprio(xId);
    assert.equal(e().contas[x]!.proprio, true);
  });

  test("a anotação abre, e não vale: ninguém o adota como comum, nem com o e-mail que está nela", async () => {
    const { x, xId } = await semProprio();
    const { l, falar } = await entrarMudo("x@exemplo.com", blob("X7", true, 60 * H, T0), { proprio: xId });
    const nota = path.join(l.pasta, PEDIDO);
    const certa = JSON.parse(fs.readFileSync(nota, "utf8")) as Record<string, unknown>;
    falar();
    for (const errada of [[], 7, { ...certa, proprio: {} }, { ...certa, proprio: "x" }, { ...certa, proprio: { contaId: "a b" } }, { ...certa, proprio: { contaId: xId, organizacaoId: 7 } },
      { ...certa, email: "--x" }, { ...certa, email: 7 }, { ...certa, id: "" }, { ...certa, iniciadaEm: null }]) {
      fs.writeFileSync(nota, JSON.stringify(errada));
      religar();
      await minutos(1);
      assert.equal(e().contas[x]!.proprio, undefined, JSON.stringify(errada));
      assert.equal(guardado(l.pasta), "r-X7");
    }
    soProprio(xId);
  });

  test("a conta passou a ser usada pelo login comum na espera: não vira própria, e diz o motivo", async () => {
    const { x, xId } = await semProprio();
    const { l, falar } = await entrarMudo("x@exemplo.com", blob("X7", true, 60 * H, T0), { proprio: xId });
    religar();
    e().ativa = x;
    falar();
    await m.agente.logins.conferirDeNovo();
    assert.equal(e().contas[x]!.proprio, undefined);
    assert.equal(fs.existsSync(l.pasta), false);
    assert.equal(eventos(/Login próprio de x@exemplo\.com não ficou/).length, 1);
    soProprio(xId);
  });

  test("a API não disse de quem é: o próprio também não entra como comum", async () => {
    const { x, xId } = await semProprio();
    m.agente.logins.iniciar("x@exemplo.com", { contaId: xId, organizacaoId: null, bloqueio: (id) => m.agente.bloqueioProprio(id) });
    const l = [...m.agente.logins.mapa.values()].at(-1)!;
    m.cred.d.set(l.pasta, blob("X7", true, 60 * H, T0));
    m.api.semRede = true;
    m.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    m.api.semRede = false;
    await minutos(1);
    soProprio(xId);
    assert.equal(e().contas[x]!.proprio, true);
  });
});

describe("o agente religa com um login à espera", () => {
  test("o pedido volta do disco: o e-mail pedido ainda vale", async () => {
    await preparar();
    const certo = await entrarMudo("b@exemplo.com", login("B7", 60));
    const errado = await entrarMudo("d@exemplo.com", login("C7", 60));
    religar();
    certo.falar();
    errado.falar();
    await m.agente.trocador.arrumarPastas(m.agente.logins.pastas());
    for (const email of ["b@exemplo.com", "c@exemplo.com"]) assert.equal(contaDe(email), undefined, "a arrumação não passa na frente da conferência");
    await minutos(1);
    assert.equal(contaDe("b@exemplo.com")?.pasta, certo.l.pasta);
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.equal(fs.existsSync(errado.l.pasta), false);
  });

  test("em sombra, o login que espera é do outro agente: nada muda nele", async () => {
    m = await montar({ sombra: true });
    const onde = path.join(m.c.contas, "do-outro");
    fs.mkdirSync(onde, { recursive: true });
    m.cred.d.set(onde, login("C7", 60));
    fs.writeFileSync(path.join(onde, PEDIDO), JSON.stringify({ id: "x", email: "b@exemplo.com", iniciadaEm: T0, proprio: null }));
    m.relogio.t += 61;
    await m.agente.ciclo();
    await m.agente.esperar();
    assert.equal(guardado(onde), "r-C7");
    assert.ok(fs.existsSync(path.join(onde, PEDIDO)));
    assert.equal(Object.keys(e().contas).length, 0);
  });

  test("cancelado antes de religar: segue cancelado, e calado", async () => {
    await preparar();
    const antes = await entrarMudo("b@exemplo.com", null, { cancelar: true });
    const depois = await entrarMudo("d@exemplo.com", null);
    m.agente.logins.cancelar(depois.l.id);
    religar();
    antes.falar();
    depois.falar();
    await minutos(1);
    assert.equal(fs.existsSync(antes.l.pasta), false);
    assert.equal(fs.existsSync(depois.l.pasta), false);
    assert.equal(eventos(/não terminou/).length, 0);
    assert.deepEqual([...m.agente.logins.mapa.values()].map((l) => l.mensagem), ["Cancelado.", "Cancelado."]);
  });

  test("a anotação sobrou numa pasta que já é de uma conta: só ela sai", async () => {
    await preparar();
    const b = contaEstacionada(m, "B", 5);
    const onde = e().contas[b]!.pasta;
    fs.writeFileSync(path.join(onde, PEDIDO), JSON.stringify({ id: "x", email: "b@exemplo.com", iniciadaEm: T0, proprio: null }));
    religar();
    await m.agente.logins.conferirDeNovo(); // só ela: o ciclo também registraria a conta, mais tarde
    assert.equal(fs.existsSync(path.join(onde, PEDIDO)), false);
    assert.equal(guardado(onde), "r-B1");
    assert.equal(eventos(/entrou de novo/).length, 0);
    const [l] = m.agente.logins.publico();
    assert.deepEqual([l!.estado, l!.mensagem], ["ok", "b@exemplo.com conectada."], "a lista de logins não segue dizendo que deu erro");
    assert.ok(e().contas[b]!.contaId, "e o que faltava depois de ela entrar é feito");
  });
});

describe("o agente para no meio de um login", () => {
  test("o próprio, que já tinha entrado: entra como próprio, e nunca como comum", async () => {
    await preparar();
    const xId = await noCofreComum("X", "X9");
    banco.comandos.push({ id: 900, acao: "entrar_proprio", corpo: { conta_id: xId, email: "x@exemplo.com" }, pc: "pc-1", estado: "pendente" });
    await m.agente.busca();
    await m.agente.emEspera;
    const l = [...m.agente.logins.mapa.values()].at(-1)!;
    morrerNoMeio();
    m.cred.d.set(l.pasta, login("X7", 60));
    await m.agente.trocador.arrumarPastas(m.agente.logins.pastas());
    assert.equal(contaDe("x@exemplo.com"), undefined, "a arrumação das pastas não o adota como comum");
    await minutos(2);
    assert.equal(contaDe("x@exemplo.com")?.proprio, true);
    assert.equal(contaDe("x@exemplo.com")?.pasta, l.pasta);
    assert.equal(registros("x@exemplo.com"), 0);
    assert.equal(banco.contas.get(xId)!.cofre!.versao, 5);
  });

  test("entrou na conta errada: ela não entra", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    morrerNoMeio();
    m.cred.d.set(l.pasta, login("C7", 60));
    await minutos(2);
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.equal(fs.existsSync(l.pasta), false);
    assert.equal(eventos(/entrou como c@exemplo\.com; descartado/).length, 1);
  });

  test("a pessoa ainda estava no navegador: o login dela entra quando acaba", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    morrerNoMeio();
    await minutos(5);
    assert.ok(fs.existsSync(l.pasta));
    assert.match(String(m.agente.logins.publico().at(-1)!.mensagem), /religou no meio do login de b@exemplo\.com/);
    assert.equal(eventos(/não terminou/).length, 0);
    m.cred.d.set(l.pasta, login("B7", 60));
    await minutos(1);
    assert.equal(contaDe("b@exemplo.com")?.pasta, l.pasta);
    assert.equal(fs.existsSync(path.join(l.pasta, PEDIDO)), false);
  });

  test("ela não terminou: em 15 min a pasta sai, e um aviso pede para entrar de novo", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    morrerNoMeio();
    await minutos(20);
    assert.equal(fs.existsSync(l.pasta), false);
    assert.equal(eventos(/não terminou: entre de novo/).length, 1);
  });

  test("ela já entrou de novo: o que ficou no meio sai calado", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    morrerNoMeio();
    const l2 = m.agente.logins.iniciar("b@exemplo.com");
    m.cred.d.set(l2.pasta, login("B8", 60));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l2.concluido;
    await minutos(20);
    assert.equal(fs.existsSync(l.pasta), false);
    assert.equal(eventos(/não terminou/).length, 0);
    assert.equal(contaDe("b@exemplo.com")?.pasta, l2.pasta);
  });

  test("cancelado antes de ele parar: não entra", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    const { proc } = m.cli.logins.at(-1)!;
    proc.fins.length = 0; // o agente para antes de ver o fim
    m.agente.logins.cancelar(l.id);
    m.cred.d.set(l.pasta, login("B7", 60));
    morrerNoMeio();
    await minutos(2);
    assert.equal(contaDe("b@exemplo.com"), undefined);
    assert.equal(guardado(l.pasta), null);
    assert.equal(eventos(/não terminou/).length, 0);
  });

  test("com ele rodando, a conferência não toca no login em andamento, e a anotação sai quando a conta entra", async () => {
    await preparar();
    const l = m.agente.logins.iniciar("b@exemplo.com");
    assert.ok(fs.existsSync(path.join(l.pasta, PEDIDO)), "o pedido fica no disco desde o começo");
    assert.equal(m.agente.logins.esperando(), false);
    for (let i = 0; i < 3; i++) await m.agente.logins.conferirDeNovo();
    assert.equal(l.estado, "aguardando");
    assert.equal(m.agente.logins.mapa.get(l.id), l);
    m.cred.d.set(l.pasta, login("B7", 60));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    assert.equal(contaDe("b@exemplo.com")?.pasta, l.pasta);
    assert.equal(l.esperou, undefined);
    assert.equal(fs.existsSync(path.join(l.pasta, PEDIDO)), false);
  });

  test("o fim do login tropeçou depois de a conta entrar: o que faltava se repete, uma vez", async () => {
    await preparar();
    const feitos: string[] = [];
    let falha = true;
    const logins = new Logins(m.agente.trocador, m.cred, m.cli, m.relogio, async (_l, id) => {
      if (falha) throw new Error("disco cheio");
      feitos.push(id!);
    }, () => null);
    const l = logins.iniciar("b@exemplo.com");
    m.cred.d.set(l.pasta, login("B7", 60));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    const b = contaDe("b@exemplo.com")!;
    assert.equal(b.pasta, l.pasta);
    falha = false;
    for (let i = 0; i < 3; i++) await logins.conferirDeNovo();
    assert.deepEqual(feitos, [b.id]);
    assert.equal(l.estado, "ok");
    assert.equal(l.esperou, true);
    assert.equal(logins.mapa.get(l.id), l, "é o mesmo login, e não outro no lugar dele");
  });

  test("o cofre não apagou o login da conta errada: ela não entra, o login deixa de dizer que aguarda, e sai depois", async () => {
    await preparar();
    const apagar = m.cred.apagar.bind(m.cred);
    m.cred.apagar = async () => Promise.reject(new Error("o chaveiro não respondeu"));
    const l = m.agente.logins.iniciar("b@exemplo.com");
    m.cred.d.set(l.pasta, login("C7", 60));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l.concluido;
    await minutos(2);
    assert.equal(l.estado, "erro");
    assert.doesNotMatch(l.mensagem, /religou/);
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.equal(guardado(l.pasta), "r-C7");
    m.cred.apagar = apagar;
    await minutos(1);
    assert.equal(contaDe("c@exemplo.com"), undefined);
    assert.equal(guardado(l.pasta), null);
    assert.equal(eventos(/descartado/).length, 1);
  });
});

describe("o acesso venceu enquanto o login esperava", () => {
  async function vencido() {
    await preparar();
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 2));
    fs.writeFileSync(path.join(l.pasta, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: "acc-B", organizationUuid: uuidDaOrg("B"), emailAddress: "b@exemplo.com" } }));
    m.relogio.t += 3 * H;
    falar();
    const tentativas = () => m.cli.renovacoes.filter((x) => x === l.pasta).length;
    return { l, tentativas };
  }

  test("ele renova: a conta entra com o login novo", async () => {
    const { l } = await vencido();
    m.cli.aoRenovar = (pasta) => void (pasta === l.pasta && m.cred.d.set(pasta, blob("B8", true, 8 * H, m.relogio.agora())));
    await minutos(1);
    assert.equal(contaDe("b@exemplo.com")?.pasta, l.pasta);
    assert.equal(guardado(l.pasta), "r-B8");
  });

  test("não renova agora: não entra sem prova, tenta de 30 em 30 min, e em 3 horas pede para entrar de novo, uma vez", async () => {
    const { l, tentativas } = await vencido();
    await minutos(10);
    assert.equal(contaDe("b@exemplo.com"), undefined, "o que está no cofre não é trocado por um login sem prova");
    assert.equal(tentativas(), 2);
    assert.equal(eventos(/venceu antes de eu conseguir conferir/).length, 0);
    for (let i = 0; i < 8; i++) {
      m.relogio.t += 1801;
      await m.agente.logins.conferirDeNovo();
    }
    assert.equal(eventos(/venceu antes de eu conseguir conferir/).length, 1);
    assert.match(l.mensagem, /entre de novo/);
    assert.equal(guardado(l.pasta), "r-B7", "nada é apagado");
    const n = tentativas();
    await minutos(30);
    assert.equal(tentativas(), n, "depois disso, uma vez por dia");
  });

  test("o assistente diz que ele morreu: avisa já, e a pasta sai quando a pessoa entra de novo", async () => {
    const { l } = await vencido();
    m.cli.aoRenovar = () => ({ codigo: 1, saida: '{"loggedIn": false}', erro: "" });
    await minutos(1);
    assert.equal(eventos(/venceu antes de eu conseguir conferir/).length, 1);
    assert.equal(guardado(l.pasta), "r-B7");
    const l2 = m.agente.logins.iniciar("b@exemplo.com");
    m.cred.d.set(l2.pasta, blob("B9", true, 8 * H, m.relogio.agora()));
    m.cli.logins.at(-1)!.proc.fim(0);
    await l2.concluido;
    await minutos(1);
    assert.equal(contaDe("b@exemplo.com")?.pasta, l2.pasta);
    assert.equal(fs.existsSync(l.pasta), false);
    assert.equal(guardado(l.pasta), null);
  });

  test("o cofre emudece no meio da renovação: o \"sem login\" do assistente não conta", async () => {
    const { l } = await vencido();
    let falar = () => undefined as void;
    m.cli.aoRenovar = () => {
      falar = calar(l.pasta);
      return { codigo: 1, saida: '{"loggedIn": false}', erro: "" };
    };
    await minutos(1);
    assert.equal(eventos(/venceu antes de eu conseguir conferir/).length, 0);
    falar();
    m.cli.aoRenovar = (pasta) => void m.cred.d.set(pasta, blob("B8", true, 8 * H, m.relogio.agora()));
    await minutos(1);
    assert.equal(guardado(contaDe("b@exemplo.com")!.pasta), "r-B8", "e tenta já no minuto seguinte");
  });
});

test("a entrada da pasta existe, e não há acesso nela: não é um login, e não espera para sempre", async () => {
  await preparar();
  const { l, falar } = await entrarMudo("b@exemplo.com", { mcpOAuth: { exemplo: { x: 1 } } } as unknown as Blob);
  falar();
  await minutos(1);
  assert.equal(fs.existsSync(l.pasta), false);
  assert.match(l.mensagem, /não terminou/);
});

describe("Linux e Windows: o login é um arquivo na própria pasta", () => {
  /** O agente com as credenciais em arquivo, de verdade; quem não abre é o arquivo do login novo. */
  async function comArquivos() {
    m = await montar();
    const cred = new CredenciaisArquivo(m.c.principalDir);
    const recusadas = new Set<string>();
    const ler = cred.ler.bind(cred);
    const estrita = cred.lerEstrito.bind(cred);
    cred.ler = async (x) => (recusadas.has(x) ? null : ler(x));
    cred.lerEstrito = async (x) => {
      if (recusadas.has(x)) throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
      return estrita(x);
    };
    const feitos: string[] = [];
    const logins = new Logins(m.agente.trocador, cred, m.cli, m.relogio, async (_l, id) => void (id && feitos.push(id)), () => null);
    return { cred, recusadas, logins, feitos };
  }

  for (const sistema of ["linux", "win32"]) {
    test(`o arquivo não abre na hora (${sistema}): ele fica no disco, e a conta entra depois`, async () => {
      const original = Object.getOwnPropertyDescriptor(process, "platform")!;
      Object.defineProperty(process, "platform", { value: sistema });
      try {
        const { cred, recusadas, logins, feitos } = await comArquivos();
        const l = logins.iniciar("b@exemplo.com");
        const arquivo = path.join(l.pasta, ".credentials.json");
        await cred.gravar(l.pasta, login("B7", 60));
        recusadas.add(l.pasta);
        m.cli.logins.at(-1)!.proc.fim(0);
        await l.concluido;
        assert.ok(fs.existsSync(arquivo), "o login não foi apagado");
        recusadas.clear();
        await logins.conferirDeNovo();
        assert.equal(contaDe("b@exemplo.com")?.pasta, l.pasta);
        assert.equal(feitos.length, 1);
        assert.ok(fs.existsSync(arquivo));
      } finally {
        Object.defineProperty(process, "platform", original);
      }
    });
  }

  test("um arquivo cortado não é um login: não terminou, e a pasta sai", async () => {
    const { logins } = await comArquivos();
    const l = logins.iniciar("b@exemplo.com");
    fs.writeFileSync(path.join(l.pasta, ".credentials.json"), '{"claudeAiOauth": {"acc');
    m.cli.logins.at(-1)!.proc.fim(1);
    await l.concluido;
    assert.match(l.mensagem, /não terminou/);
    assert.equal(fs.existsSync(l.pasta), false);
  });
});

for (const proprio of [false, true]) {
  test(`o login que o assistente deixou num arquivo vai ao chaveiro antes de a pasta ser da conta${proprio ? " (próprio)" : ""}`, async () => {
    await preparar();
    const contaId = await noCofreComum("B", "B1");
    const b = contaEstacionada(m, "B", 5, { contaId });
    e().contas[b]!.precisaLogin = true;
    const vezes: [string, boolean][] = [];
    const bruta: Credenciais = m.cred;
    bruta.recolher = async (pasta) => {
      vezes.push([pasta, e().contas[b]!.pasta === pasta]);
      throw new Error("o chaveiro não gravou");
    };
    const { l, falar } = await entrarMudo("b@exemplo.com", login("B7", 60), proprio ? { proprio: contaId } : {});
    assert.deepEqual(vezes, []);
    falar();
    await minutos(1);
    assert.deepEqual(vezes, [[l.pasta, false]]);
    assert.equal(e().contas[b]!.pasta, l.pasta, "sem gravar no chaveiro, o arquivo vale do mesmo jeito");
  });
}

describe("a pasta antiga só sai com o login novo guardado", () => {
  async function comConta(proprio: boolean) {
    await preparar();
    const xId = await noCofreComum("X", "X9");
    const x = contaEstacionada(m, "X", 10, { contaId: xId });
    e().contas[x]!.precisaLogin = !proprio;
    const antiga = e().contas[x]!.pasta;
    const l = m.agente.logins.iniciar("x@exemplo.com", proprio ? { contaId: xId, organizacaoId: null, bloqueio: () => null } : null);
    m.cred.d.set(l.pasta, blob("X7", true, 60 * H, T0));
    return { x, antiga, l, fim: async () => (m.cli.logins.at(-1)!.proc.fim(0), await l.concluido, await m.agente.esperar()) };
  }

  for (const proprio of [false, true]) {
    test(`o novo emudece entre a conferência e a troca (${proprio ? "próprio" : "comum"}): a conta não muda de pasta`, async () => {
      const { x, antiga, l, fim } = await comConta(proprio);
      let emudeceu = false;
      const perfil = m.api.perfil.bind(m.api);
      m.api.perfil = async (tok: string) => {
        const r = await perfil(tok);
        if (tok === "X7") emudeceu = true;
        return r;
      };
      const falar = calar(l.pasta, { quando: () => emudeceu });
      await fim();
      assert.equal(e().contas[x]!.pasta, antiga);
      assert.equal(guardado(antiga), "r-X1", "o login de antes fica");
      assert.equal(e().contas[x]!.proprio, undefined);
      falar();
      await minutos(1);
      assert.equal(e().contas[x]!.pasta, l.pasta);
      assert.equal(guardado(antiga), null, "conferido, o de antes sai");
    });

    test(`o novo some entre a conferência e a troca (${proprio ? "próprio" : "comum"}): a conta fica como estava`, async () => {
      const { x, antiga, l, fim } = await comConta(proprio);
      const perfil = m.api.perfil.bind(m.api);
      m.api.perfil = async (tok: string) => {
        const r = await perfil(tok);
        if (tok === "X7") m.cred.d.delete(l.pasta);
        return r;
      };
      await fim();
      assert.equal(e().contas[x]!.pasta, antiga);
      assert.equal(guardado(antiga), "r-X1");
      assert.equal(e().contas[x]!.precisaLogin, !proprio);
      assert.match(l.mensagem, /não terminou/);
    });
  }

  /** A conta B pedindo login, com `daLista` na pasta dela, e uma sobra com outro login dela. */
  async function pedindoLogin(daLista: Blob, daSobra: Blob) {
    m = await montar();
    await ativaEm(m, "A", 10);
    const b = contaEstacionada(m, "B", 5);
    m.cred.d.set(e().contas[b]!.pasta, daLista);
    e().contas[b]!.precisaLogin = true;
    const sobra = path.join(m.c.contas, "sobra");
    fs.mkdirSync(sobra);
    m.cred.d.set(sobra, daSobra);
    return { b, antiga: e().contas[b]!.pasta, sobra, varrer: () => m.agente.trocador.arrumarPastas(new Set()) };
  }
  const copias = () => {
    const onde = path.join(m.c.base, "copias");
    return fs.existsSync(onde) ? fs.readdirSync(onde).map((n) => renovacaoDe(JSON.parse(fs.readFileSync(path.join(onde, n), "utf8")) as Blob)) : [];
  };

  test("a arrumação das pastas: a da conta que pede login não responde, e nenhuma das duas sai", async () => {
    const { b, antiga, sobra, varrer } = await pedindoLogin(login("B1", 40), login("B2", 60));
    const falar = calar(antiga);
    await varrer();
    assert.equal(e().contas[b]!.pasta, antiga);
    assert.equal(guardado(antiga), "r-B1");
    assert.equal(guardado(sobra), "r-B2");
    falar();
    await varrer();
    assert.equal(e().contas[b]!.pasta, sobra);
    assert.equal(e().contas[b]!.precisaLogin, false);
    assert.equal(guardado(antiga), null);
    assert.deepEqual(copias(), [], "o que saiu era mais velho: nada a guardar");
  });

  test("o login que sai vence depois do que entra: fica numa cópia à parte, e sem ela nada sai", async () => {
    const { b, antiga, sobra, varrer } = await pedindoLogin(login("B2", 60), login("B1", 40));
    const onde = path.join(m.c.base, "copias");
    fs.writeFileSync(onde, "não é uma pasta");
    await varrer();
    assert.equal(e().contas[b]!.pasta, antiga);
    assert.equal(guardado(antiga), "r-B2");
    fs.rmSync(onde);
    await varrer();
    assert.equal(e().contas[b]!.pasta, sobra);
    assert.deepEqual(copias(), ["r-B2"]);
  });
});

describe("a conta parada do agy", () => {
  function blobAgy(tok: string): Blob {
    const token: Record<string, unknown> = { expiry: new Date((T0 + 40 * H) * 1000).toISOString() };
    token["access" + "_token"] = tok;
    token["refresh" + "_token"] = `r${tok}`;
    return { auth_method: "oauth", token } as Blob;
  }

  test("o arquivo dela não abre: não pede para entrar de novo, e a leitura de antes não ganha hora nova", async () => {
    m = await montar({ exec: { rodar: async () => ({ codigo: 0, saida: "{}", erro: "" }), iniciar: () => new ProcessoFalso() } });
    const tr = m.agente.trocadorAgy;
    const onde = tr.novaPasta();
    const id = tr.registrar({ accountUuid: null, email: "y@agy.exemplo", orgUuid: null, org: null, orgTipo: null, tier: null }, onde, blobAgy("Y1"));
    Object.assign(e().contas[id]!, { lidoEm: T0, fonte: "api", janelas: [{ tipo: "five_hour", pct: 5, resetEm: T0 + H }] });
    const arquivo = path.join(onde, ARQUIVO_TOKEN_AGY);
    fs.mkdirSync(arquivo); // não se abre: aqui, é uma pasta
    m.relogio.t += 600;
    await tr.lerUso(id, true);
    assert.equal(e().contas[id]!.precisaLogin, false);
    assert.match(e().contas[id]!.erro ?? "", /não se leu agora/);
    assert.equal(e().contas[id]!.lidoEm, T0);
    fs.rmdirSync(arquivo);
    fs.writeFileSync(arquivo, JSON.stringify(blobAgy("Y1")));
    await tr.lerUso(id, true);
    assert.equal(e().contas[id]!.erro, null);
    assert.equal(e().contas[id]!.lidoEm, m.relogio.agora());
    // a que nunca teve leitura também perde o erro quando o arquivo volta a abrir
    Object.assign(e().contas[id]!, { lidoEm: null, janelas: [] });
    fs.rmSync(arquivo);
    fs.mkdirSync(arquivo);
    await tr.lerUso(id, true);
    assert.match(e().contas[id]!.erro ?? "", /não se leu agora/);
    fs.rmdirSync(arquivo);
    fs.writeFileSync(arquivo, JSON.stringify(blobAgy("Y1")));
    await tr.lerUso(id, true);
    assert.equal(e().contas[id]!.erro, null);
    fs.rmSync(arquivo);
    await tr.lerUso(id, true);
    assert.equal(e().contas[id]!.precisaLogin, true, "sem arquivo nenhum, pede login como sempre");
  });
});

describe("arquivo cortado não é cofre mudo", () => {
  async function saindo() {
    await preparar();
    const contaId = await noCofreComum("B", "B1");
    const id = contaEstacionada(m, "B", 5, { contaId });
    return { id, contaId };
  }

  test("a conta que sai de uso com o login cortado: não há o que devolver, e ela sai da lista", async () => {
    const { id, contaId } = await saindo();
    calar(e().contas[id]!.pasta, { erro: new EntradaIlegivel("entrada ilegível") });
    banco.posse.set(contaId, { pc: "pc-1", motivo: "uso", expira: m.relogio.agora() + 120 });
    m.agente.posse!.naMao(id, "uso", m.relogio.agora());
    m.agente.posse!.marcarParaSair(id);
    await minutos(1);
    assert.equal(m.agente.posse!.ocupada(id), false);
    assert.equal(banco.donoDaPosse(contaId), null);
    assert.equal(banco.contas.get(contaId)!.cofre!.versao, 5, "o cofre segue com a cópia dele");
  });

  test("o cofre mudo segue esperando, sem soltar", async () => {
    const { id, contaId } = await saindo();
    calar(e().contas[id]!.pasta);
    banco.posse.set(contaId, { pc: "pc-1", motivo: "uso", expira: m.relogio.agora() + 120 });
    m.agente.posse!.naMao(id, "uso", m.relogio.agora());
    m.agente.posse!.marcarParaSair(id);
    m.relogio.t += 15;
    await m.agente.busca();
    assert.equal(m.agente.posse!.ocupada(id), true);
  });

  test("a faxina da partida: o cortado solta, o mudo tenta de novo", async () => {
    const { id, contaId } = await saindo();
    for (const [erro, solta] of [[new Error("o chaveiro não respondeu"), false], [new EntradaIlegivel("entrada ilegível"), true]] as const) {
      const falar = calar(e().contas[id]!.pasta, { erro });
      banco.posse.set(contaId, { pc: "pc-1", motivo: "leitura", expira: m.relogio.agora() + 120 });
      assert.equal(await m.agente.posse!.limparDeAntes(id), solta);
      assert.equal(banco.donoDaPosse(contaId), solta ? null : "pc-1");
      falar();
    }
  });
});

describe("com o cofre mudo, uma linha no registro por episódio", () => {
  const linhas = (r: RegExp) => m.log.linhas.filter((x) => r.test(x)).length;

  test("a leitura de uma conta parada", async () => {
    await preparar();
    const contaId = await noCofreComum("B", "B1");
    const id = contaEstacionada(m, "B", 5, { contaId });
    const LINHA = /leitura de b@exemplo\.com com posse: o login guardado/;
    let falar = calar(e().contas[id]!.pasta);
    for (let i = 0; i < 10; i++) await m.agente.lerUsoConta(id, true);
    assert.equal(linhas(LINHA), 1);
    falar();
    await m.agente.lerUsoConta(id, true);
    falar = calar(e().contas[id]!.pasta);
    for (let i = 0; i < 3; i++) await m.agente.lerUsoConta(id, true);
    assert.equal(linhas(LINHA), 2, "respondeu e parou de novo: outro episódio");
    falar();
  });

  test("a conta que a nuvem mandou e não entra", async () => {
    await preparar();
    const contaId = await noCofreComum("B", "B1");
    const id = contaEstacionada(m, "B", 5, { contaId });
    e().trocadaEm = 0;
    const falar = calar(e().contas[id]!.pasta);
    banco.atribuir("pc-1", contaId, "a outra tem mais folga");
    const LINHA = /a conta atribuída \(b@exemplo\.com\) não entrou/;
    await minutos(8);
    assert.equal(linhas(LINHA), 1);
    falar();
    await minutos(2);
    assert.equal(e().ativa, id);
    // outro dia: volta para a A, e a B emudece de novo
    e().trocadaEm = 0;
    banco.atribuir("pc-1", banco.conta("a@exemplo.com").id, "volta");
    await minutos(2);
    assert.notEqual(e().ativa, id);
    e().trocadaEm = 0;
    const deNovo = calar(e().contas[id]!.pasta);
    banco.atribuir("pc-1", contaId, "a outra tem mais folga");
    await minutos(3);
    assert.equal(linhas(LINHA), 2, "outro episódio, outra linha");
    // a nuvem desiste dela no meio e a manda de novo, ainda muda: também é outro episódio
    banco.atribuir("pc-1", banco.conta("a@exemplo.com").id, "volta");
    await minutos(2);
    e().trocadaEm = 0;
    banco.atribuir("pc-1", contaId, "a outra tem mais folga");
    await minutos(3);
    assert.equal(linhas(LINHA), 3);
    // e outra conta, também muda, sem nada ter dado certo entre as duas
    const outra = contaEstacionada(m, "C", 5, { contaId: await noCofreComum("C", "C1") });
    calar(e().contas[outra]!.pasta);
    banco.atribuir("pc-1", e().contas[outra]!.contaId!, "a outra tem mais folga");
    await minutos(3);
    assert.equal(linhas(/a conta atribuída \(c@exemplo\.com\) não entrou/), 1);
    assert.equal(linhas(LINHA), 3);
    deNovo();
  });

  test("a conta que a nuvem mandou não está aqui, e a pasta dela é outra a cada tentativa", async () => {
    await preparar();
    const contaId = await noCofreComum("B", "B1");
    const gravar = m.cred.gravar.bind(m.cred);
    const pastas = new Set<string>();
    m.cred.gravar = async (x, b) => {
      if (x === PRINCIPAL || Object.values(e().contas).some((c) => c.pasta === x)) return gravar(x, b);
      pastas.add(x);
      throw new Error(`o chaveiro não gravou em ${path.basename(x)}`);
    };
    e().trocadaEm = 0;
    banco.atribuir("pc-1", contaId, "a outra tem mais folga");
    await minutos(6);
    assert.ok(pastas.size > 1, "senão, o texto do erro seria o mesmo");
    assert.equal(linhas(/a conta atribuída \(b@exemplo\.com\) não entrou/), 1);
  });
});
