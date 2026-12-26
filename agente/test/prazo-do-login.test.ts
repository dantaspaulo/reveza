// 0.34.0: o login do Claude acaba de 27 a 30 dias depois de a pessoa entrar, e ninguém avisava. A data está no login guardado
// (refreshTokenExpiresAt): o agente manda só ela à nuvem (agente_login_ate, 0078), com a versão do cofre de onde a leu.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { hashToken, soLoginDe, type Blob } from "../src/credenciais/blob.js";
import { NuvemRpc } from "../src/nuvem/rpc.js";
import { ErroNuvem } from "../src/nuvem/tipos.js";
import { fimDoLogin, PRAZO_RECUO_S, PRAZO_SEM_FUNCAO_S } from "../src/prazo-do-login.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, T0, type Montado } from "./falsos.js";

const DIA = 86_400_000;
const FIM = T0 * 1000 + 20 * DIA;
const comFim = (b: Blob, ms: unknown): Blob => ({ ...b, claudeAiOauth: { ...b.claudeAiOauth, refreshTokenExpiresAt: ms } }) as Blob;

let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());
type Linha = { conta_id: string; versao: string; ate: string };
const envios = () => banco.chamadas.filter((c) => c.fn === "loginAte").map((c) => c.args[0] as Linha[]);
const passo = () => m.agente.prazoDoLogin!.passo();
const conta = (id: string) => m.agente.estado.contas[id]!;

async function preparar(opcoes: { sombra?: boolean } = {}) {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem, ...opcoes });
  banco.agora = () => m.relogio.agora();
}

/** Uma conta parada, com o login no cofre na versão dada, e a data do fim dele na pasta (se houver). */
function parada(letra: string, fim: unknown = FIM, versao = 3): string {
  const c = banco.conta(`${letra.toLowerCase()}@exemplo.com`);
  c.cofre = { cifrado: Buffer.alloc(40), nonce: Buffer.alloc(12), versao, expira_em: null };
  const id = contaEstacionada(m, letra, 10, { contaId: c.id });
  conta(id).versaoCofre = versao;
  if (fim !== undefined) m.cred.d.set(conta(id).pasta, comFim(m.cred.agora(conta(id).pasta)!, fim));
  return id;
}

test("a data do login: só um número em milissegundos dos nossos tempos; o resto é não saber", () => {
  assert.equal(fimDoLogin(comFim(blob("A1"), FIM)), FIM);
  for (const ruim of [undefined, null, 0, -1, "", String(FIM), new Date(FIM).toISOString(), FIM / 1000, FIM * 1000, NaN, Infinity, {}, [], true]) {
    assert.equal(fimDoLogin(comFim(blob("A1"), ruim)), null, String(ruim));
  }
  for (const sem of [null, undefined, {}, { claudeAiOauth: null }, blob("A1")]) assert.equal(fimDoLogin(sem as Blob), null);
});

describe("o que sobe", () => {
  test("todas as contas de uma vez, só com a conta, a versão do cofre e a data: nada do login", async () => {
    await preparar();
    const a = parada("A");
    const b = parada("B", FIM + DIA, 7);
    await passo();
    assert.deepEqual(envios(), [[
      { conta_id: conta(a).contaId, versao: "3", ate: new Date(FIM).toISOString() },
      { conta_id: conta(b).contaId, versao: "7", ate: new Date(FIM + DIA).toISOString() },
    ]]);
    assert.doesNotMatch(JSON.stringify(banco.chamadas), /A1|B1|r-/, "nem o acesso nem a renovação");
  });

  test("não repete na busca seguinte; a cada versão do cofre diz de novo, com a data igual (renovou) ou nova (entrou de novo)", async () => {
    await preparar();
    const a = parada("A");
    for (let i = 0; i < 3; i++) await passo();
    assert.equal(envios().length, 1);
    // renovou: a versão anda, a data não
    banco.contas.get(conta(a).contaId!)!.cofre!.versao = 4;
    conta(a).versaoCofre = 4;
    for (let i = 0; i < 3; i++) await passo();
    assert.deepEqual(envios()[1], [{ conta_id: conta(a).contaId, versao: "4", ate: new Date(FIM).toISOString() }]);
    assert.equal(envios().length, 2);
    // entrou de novo
    banco.contas.get(conta(a).contaId!)!.cofre!.versao = 5;
    conta(a).versaoCofre = 5;
    m.cred.d.set(conta(a).pasta, comFim(blob("A2"), FIM + 25 * DIA));
    await passo();
    assert.equal(envios().length, 3);
    assert.equal(banco.loginAte.get(conta(a).contaId!), FIM + 25 * DIA);
  });

  test("a cópia velha não vale; quando a versão certa chega aqui, a data vai, mesmo que seja a mesma de antes", async () => {
    await preparar();
    const a = parada("A");
    banco.contas.get(conta(a).contaId!)!.cofre!.versao = 9; // outro computador entrou de novo
    await passo();
    await passo();
    assert.equal(envios().length, 1, "não insiste com a mesma cópia");
    assert.equal(banco.loginAte.size, 0);
    conta(a).versaoCofre = 9;
    await passo();
    assert.equal(envios().length, 2);
    assert.equal(banco.loginAte.get(conta(a).contaId!), FIM);
  });

  test("sem data no login: nada sobe, e a conta não é lida de novo a cada busca", async () => {
    await preparar();
    const a = parada("A", null);
    parada("B", 0);
    parada("C", "2030-01-01");
    let leituras = 0;
    const ler = m.agente.posse!.loginQueVale.bind(m.agente.posse);
    m.agente.posse!.loginQueVale = (id) => (leituras++, ler(id));
    for (let i = 0; i < 4; i++) await passo();
    assert.deepEqual(envios(), []);
    assert.equal(leituras, 3);
    conta(a).versaoCofre = 4;
    await passo();
    assert.equal(leituras, 4, "login novo, leitura nova");
  });

  test("mais contas do que a nuvem aceita por pedido: vão em partes, e a que falhou é a única que se repete", async () => {
    await preparar();
    const LOTE = 200; // o que a 0078 aceita
    const n = 2 * LOTE + 1;
    for (let i = 0; i < n; i++) parada(`A${i}x`);
    const de = nuvem.loginAte.bind(nuvem);
    let pedidos = 0;
    nuvem.loginAte = async (l) => {
      assert.ok(l.length <= LOTE, "a nuvem recusa a lista inteira");
      if (++pedidos === 2) throw new Error("fetch failed");
      return de(l);
    };
    await passo();
    assert.equal(banco.loginAte.size, LOTE);
    m.relogio.t += PRAZO_RECUO_S + 1;
    await passo();
    assert.equal(banco.loginAte.size, n);
    assert.equal(envios().flat().length, n, "nenhuma foi duas vezes");
  });

  test("ficam de fora: a do Antigravity, a que pede login, o login próprio, a que não está na nuvem", async () => {
    await preparar();
    conta(parada("A")).provedor = "agy";
    conta(parada("B")).precisaLogin = true;
    conta(parada("C")).proprio = true;
    conta(parada("D")).contaId = null;
    conta(parada("E")).versaoCofre = null;
    await passo();
    assert.deepEqual(envios(), []);
  });
});

/** A conta A em uso, com o login no cofre na versão 3; a pasta e a principal com o que for dado. */
async function emUso(naPasta: Blob, naPrincipal: Blob): Promise<{ id: string; contaId: string }> {
  await preparar();
  const id = await ativaEm(m, "A", 10);
  await m.agente.esperar(); // a conta nova entra na nuvem
  const c = banco.conta("a@exemplo.com");
  assert.equal(conta(id).contaId, c.id);
  c.cofre!.versao = conta(id).versaoCofre = 3;
  m.cred.d.set(conta(id).pasta, naPasta);
  m.cred.d.set("principal", naPrincipal);
  return { id, contaId: c.id };
}
/** O chaveiro que não responde: a leitura comum diz "vazio", e a estrita diz que não leu. */
function calar(entrada: string): () => void {
  const cred = m.cred as typeof m.cred & { lerEstrito?: (x: string) => Promise<Blob | null> };
  const ler = m.cred.ler.bind(m.cred);
  let mudo = true;
  cred.ler = async (x) => (mudo && x === entrada ? null : ler(x));
  cred.lerEstrito = async (x) => {
    if (mudo && x === entrada) throw new Error("o chaveiro não respondeu");
    return ler(x);
  };
  return () => void (mudo = false);
}
const datas = () => envios().flat().map((l) => Date.parse(l.ate));

describe("de onde a data sai: do login que vale, o que sobe ao cofre", () => {
  /** O empréstimo ligado (0.32.0): só a pasta tem o login inteiro. */
  const emprestimo = (id: string, acessos: Blob[]) =>
    void (m.agente.estado.guardado = {
      conta: id, desde: T0, marca: "de_pe", privada: false, acessos: acessos.map((b) => hashToken(b)!), girados: [], subida: null, versao: 3,
      atribuicao: null, renovadoEm: null, ordem: 1,
    });

  test("com o empréstimo ligado, as sessões sem a renovação e sem a data: sai da pasta dela", async () => {
    const semNada = blob("A1", false);
    const { id, contaId } = await emUso(comFim(blob("A1"), FIM), semNada);
    emprestimo(id, [semNada]);
    await passo();
    assert.deepEqual(envios(), [[{ conta_id: contaId, versao: "3", ate: new Date(FIM).toISOString() }]]);
  });

  test("com o empréstimo ligado, o renovado na pasta que ainda não chegou às sessões: sai da pasta dela", async () => {
    const { id } = await emUso(comFim(blob("A2"), FIM), blob("A1", false));
    emprestimo(id, [blob("A1", false)]);
    await passo();
    assert.deepEqual(datas(), [FIM]);
  });

  test("a pessoa entrou de novo à mão na conta em uso: a do login que ela fez, e não a da pasta", async () => {
    await emUso(comFim(blob("A1"), FIM), comFim(blob("A2"), FIM + 20 * DIA));
    await passo();
    assert.deepEqual(datas(), [FIM + 20 * DIA]);
  });

  test("a pasta tem um login que acaba depois, e as sessões e o cofre seguem com o de antes: a do que está em uso", async () => {
    await emUso(comFim(blob("A2"), FIM + 20 * DIA), comFim(blob("A1"), FIM));
    await passo();
    assert.deepEqual(datas(), [FIM]);
  });

  test("o login em uso está sem a data: vale a da pasta, se for o mesmo login; de outro, não", async () => {
    await emUso(comFim(blob("A1"), FIM), blob("A1"));
    await passo();
    assert.deepEqual(datas(), [FIM]);
    m.limpar();
    await emUso(comFim(blob("A1"), FIM), blob("A2"));
    await passo();
    await passo();
    assert.deepEqual(datas(), []);
  });

  test("o login em uso não se lê: a data da pasta não vai no lugar dele, e a dele vai depois", async () => {
    await emUso(comFim(blob("A1"), FIM), comFim(blob("A2"), FIM + 20 * DIA));
    const falar = calar("principal");
    await passo();
    falar();
    await passo();
    assert.deepEqual(datas(), [], "nem a da pasta, nem de novo a cada busca");
    m.relogio.t += PRAZO_RECUO_S + 1;
    await passo();
    assert.deepEqual(datas(), [FIM + 20 * DIA]);
  });

  test("nas sessões está outra conta, ou um login que não é inteiro: nada vai no nome desta, e tenta de novo depois", async () => {
    await emUso(comFim(blob("A1"), FIM), comFim(blob("C1"), FIM + DIA));
    await passo();
    assert.deepEqual(datas(), []);
    m.cred.d.set("principal", comFim(blob("A3", false), FIM + 2 * DIA));
    m.relogio.t += PRAZO_RECUO_S + 1;
    await passo();
    assert.deepEqual(datas(), []);
    m.cred.d.set("principal", comFim(blob("A3"), FIM + 3 * DIA));
    m.relogio.t += PRAZO_RECUO_S + 1;
    await passo();
    assert.deepEqual(datas(), [FIM + 3 * DIA]);
  });

  test("a conta parada que não se lê: não é a mesma coisa que sem data, e vai depois", async () => {
    await preparar();
    const falar = calar(conta(parada("A")).pasta);
    await passo();
    falar();
    m.relogio.t += PRAZO_RECUO_S + 1;
    await passo();
    assert.deepEqual(datas(), [FIM]);
  });

  test("a conta parada com um login que não é inteiro: sem data", async () => {
    await preparar();
    const a = parada("A");
    m.cred.d.set(conta(a).pasta, comFim(blob("A1", false), FIM));
    await passo();
    assert.deepEqual(envios(), []);
  });

  test("a data viaja no login que vai ao cofre: o computador que o recebe também a tem", () => {
    assert.equal(fimDoLogin(soLoginDe(comFim(blob("A1"), FIM), "claude")), FIM);
  });
});

describe("quando não dá", () => {
  test("a nuvem de antes não tem a função: uma linha no registro, e só tenta de novo em 1 h", async () => {
    await preparar();
    parada("A");
    banco.loginAteErro = new ErroNuvem("Could not find the function public.agente_login_ate", false, "PGRST202");
    await passo();
    m.relogio.t += PRAZO_SEM_FUNCAO_S - 1;
    await passo();
    assert.equal(envios().length, 1);
    m.relogio.t += 2;
    await passo();
    assert.equal(envios().length, 2);
    banco.loginAteErro = null; // a nuvem se atualizou
    m.relogio.t += PRAZO_SEM_FUNCAO_S + 1;
    await passo();
    assert.equal(banco.loginAte.size, 1);
  });

  test("a rede caiu no envio: nada se perde, e tenta de novo depois", async () => {
    await preparar();
    parada("A");
    banco.loginAteErro = new Error("fetch failed");
    await passo();
    await passo();
    assert.equal(envios().length, 1, "não insiste a cada busca");
    banco.loginAteErro = null;
    m.relogio.t += PRAZO_RECUO_S + 1;
    await passo();
    assert.equal(banco.loginAte.size, 1);
  });

  test("o chaveiro não respondeu numa conta: as outras vão agora, e ela depois", async () => {
    await preparar();
    const a = parada("A");
    const b = parada("B");
    const ler = m.agente.posse!.loginQueVale.bind(m.agente.posse);
    let falhas = 0;
    m.agente.posse!.loginQueVale = (id) => (id === a && falhas++ < 1 ? Promise.reject(new Error("trancado")) : ler(id));
    await passo();
    assert.deepEqual(envios().map((l) => l.map((x) => x.conta_id)), [[conta(b).contaId]]);
    await passo();
    assert.equal(falhas, 1, "o chaveiro trancado não é perguntado a cada busca");
    m.relogio.t += PRAZO_RECUO_S + 1;
    await passo();
    assert.deepEqual(envios().map((l) => l.map((x) => x.conta_id)), [[conta(b).contaId], [conta(a).contaId]]);
  });

  test("a versão do cofre muda no meio da leitura: a data lida não vai com a versão errada", async () => {
    await preparar();
    const a = parada("A");
    const ler = m.agente.posse!.loginQueVale.bind(m.agente.posse);
    m.agente.posse!.loginQueVale = async (id) => {
      const r = await ler(id);
      conta(a).versaoCofre = 4;
      return r;
    };
    await passo();
    assert.deepEqual(envios(), []);
  });

  test("dois passos ao mesmo tempo mandam uma vez; em sombra, nada", async () => {
    await preparar();
    parada("A");
    await Promise.all([passo(), passo(), passo()]);
    assert.equal(envios().length, 1);
    await m.limpar();
    await preparar({ sombra: true });
    assert.equal(m.agente.prazoDoLogin, null);
  });
});

test("a busca do agente manda a data sozinha", async () => {
  await preparar();
  parada("A");
  await m.agente.busca();
  await m.agente.esperar();
  assert.equal(envios().length, 1);
  assert.equal(banco.loginAte.size, 1);
});

test("a chamada à nuvem: os nomes que a 0078 espera, e a resposta torta não quebra", async () => {
  const chamadas: { fn: string; args: Record<string, unknown> }[] = [];
  let resposta: unknown = { ok: true, aceitas: 1 };
  const n = new NuvemRpc({ chamar: async (fn: string, args: Record<string, unknown>) => (chamadas.push({ fn, args }), resposta) } as never);
  const linha = { conta_id: "x", versao: "3", ate: new Date(FIM).toISOString() };
  assert.deepEqual(await n.loginAte([linha]), { ok: true });
  assert.deepEqual(chamadas, [{ fn: "agente_login_ate", args: { p_lista: [linha] } }]);
  resposta = {};
  assert.deepEqual(await n.loginAte([linha]), { ok: false });
});

test("a nuvem respondeu sem dizer que aceitou: não conta como mandada, e vai de novo depois", async () => {
  await preparar();
  parada("A");
  const de = nuvem.loginAte.bind(nuvem);
  nuvem.loginAte = async (l) => (await de(l), { ok: false });
  await passo();
  nuvem.loginAte = de;
  m.relogio.t += PRAZO_RECUO_S + 1;
  await passo();
  assert.equal(envios().length, 2);
});
