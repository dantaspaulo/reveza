// Entrar de novo, pelo painel, numa conta que está em uso (0.34.0). O login novo ia só para a pasta da conta: as sessões e o cofre seguiam
// com o velho, e a troca seguinte gravava o velho por cima do novo. Com a data do fim do login na tela, o convite a entrar vem antes da
// hora, com a conta em uso. Agora ele vai para onde as sessões o leem: a principal, ou a trilha de um projeto.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { aadConta, cifrarLogin } from "../src/cofre/cifra.js";
import type { Blob } from "../src/credenciais/blob.js";
import type { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import { PRINCIPAL } from "../src/credenciais/tipos.js";
import { lerChave } from "../src/ligar.js";
import { abrirCofre } from "../src/posse.js";
import { ativaEm, BancoFalso, blob, contaEstacionada, montar, NuvemFalsa, T0, type Montado } from "./falsos.js";

const H = 3600;
const DIA = 86_400_000;
const EMPRESA = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
/** O fim do login velho e o do novo. */
const D1 = T0 * 1000 + 4 * DIA;
const D2 = T0 * 1000 + 30 * DIA;

let m: Montado;
let banco: BancoFalso;
let nuvem: NuvemFalsa;
afterEach(() => m?.limpar());

const e = () => m.agente.estado;
const contaDe = (letra: string) => Object.values(e().contas).find((c) => c.email === `${letra.toLowerCase()}@exemplo.com`)!;
const renovacao = (b: Blob | null | undefined) => (b?.claudeAiOauth?.refreshToken as string | undefined) ?? null;
const em = (entrada: string) => renovacao(m.cred.agora(entrada));
const login = (tok: string, horas: number, fim: number | null): Blob => {
  const b = blob(tok, true, horas * H, T0);
  return fim ? ({ ...b, claudeAiOauth: { ...b.claudeAiOauth, refreshTokenExpiresAt: fim } } as Blob) : b;
};
async function noCofre(letra: string) {
  const c = contaDe(letra);
  return renovacao(abrirCofre((await lerChave(m.guarda))!, c.contaId!, c.email, banco.contas.get(c.contaId!)!.cofre!));
}
const datas = () => banco.chamadas.filter((c) => c.fn === "loginAte").flatMap((c) => c.args[0] as { versao: string; ate: string }[]).map((l) => Date.parse(l.ate));

/** A conta A em uso, com o login velho (`A1`) na principal, no cofre e na pasta dela. */
async function preparar({ comData = true } = {}) {
  banco = new BancoFalso();
  nuvem = new NuvemFalsa(banco, "pc-1");
  m = await montar({ nuvem });
  banco.agora = () => m.relogio.agora();
  await ativaEm(m, "A", 10);
  const velho = login("A1", 6, comData ? D1 : null);
  m.cred.d.set(PRINCIPAL, { ...velho, mcpOAuth: { servidor: "x" } } as Blob);
  await m.agente.esperar();
  await m.agente.busca();
  await m.agente.esperar();
  m.cred.d.set(contaDe("A").pasta, velho);
  // a conferência de cada minuto: o último login visto da conta passa a ser este, que vence depois do novo (5 h), e não o de 1 h do `ativaEm`
  await m.agente.trocador.conferirPrincipal();
}

/** A pessoa entra de novo pelo painel, e o login acaba com `novo` na pasta dele. */
async function entrar(novo: Blob, email = "a@exemplo.com") {
  const l = m.agente.logins.iniciar(email);
  m.cred.d.set(l.pasta, novo);
  m.cli.logins.at(-1)!.proc.fim(0);
  await l.concluido;
  await m.agente.esperar();
  return l;
}

async function minutos(n: number) {
  for (let i = 0; i < n; i++) {
    m.relogio.t += 61;
    await m.agente.busca();
    await m.agente.ciclo();
    await m.agente.esperar();
  }
}

/** A entrada que não responde (o computador bloqueado), até a função devolvida ser chamada. */
function calar(entrada: string): () => void {
  const cred = m.cred as CredenciaisFalsas & { lerEstrito?: (x: string) => Promise<Blob | null> };
  const ler = m.cred.ler.bind(m.cred);
  let muda = true;
  cred.ler = async (x) => (muda && x === entrada ? null : ler(x));
  cred.lerEstrito = async (x) => {
    if (muda && x === entrada) throw new Error("o chaveiro não respondeu");
    return ler(x);
  };
  return () => void (muda = false);
}

/** Os logins guardados à parte. */
const copias = () => {
  const pasta = path.join(m.c.base, "copias");
  return !fs.existsSync(pasta) ? [] : fs.readdirSync(pasta).map((f) => renovacao(JSON.parse(fs.readFileSync(path.join(pasta, f), "utf8")) as Blob));
};

/** O Reveza troca para a conta B, e a A sai de uso. */
async function trocarParaB() {
  const b = contaEstacionada(m, "B", 5);
  assert.equal((await m.agente.trocador.trocar(b, "teste")).ok, true);
  assert.equal(em(PRINCIPAL), "r-B1");
}

describe("a conta em uso na principal", () => {
  test("o login novo vale na hora: nas sessões, na pasta dela e no cofre, com a data dele; o resto da principal fica", async () => {
    await preparar();
    await m.agente.prazoDoLogin!.passo();
    assert.deepEqual(datas(), [D1]);
    const l = await entrar(login("A2", 5, D2));
    assert.equal(l.estado, "ok");
    assert.equal(em(PRINCIPAL), "r-A2");
    assert.deepEqual((m.cred.agora(PRINCIPAL) as unknown as { mcpOAuth: unknown }).mcpOAuth, { servidor: "x" });
    assert.equal(contaDe("A").pasta, l.pasta);
    assert.equal(em(l.pasta), "r-A2");
    assert.equal(await noCofre("A"), "r-A2");
    await m.agente.prazoDoLogin!.passo();
    assert.deepEqual(datas(), [D1, D2]);
    assert.equal(e().ativa, contaDe("A").id, "ninguém trocou de conta");
  });

  test("a troca seguinte não põe o velho por cima do novo", async () => {
    await preparar();
    const l = await entrar(login("A2", 5, D2));
    await trocarParaB();
    assert.equal(em(l.pasta), "r-A2");
    await minutos(2);
    assert.equal(await noCofre("A"), "r-A2");
  });

  test("a pessoa sai para outra conta à mão logo depois: o último login visto dela é o novo", async () => {
    await preparar();
    const l = await entrar(login("A2", 5, D2)); // o acesso do velho vence depois do acesso do novo
    m.cred.d.set(PRINCIPAL, login("C1", 6, D1));
    await m.agente.trocador.conferirPrincipal();
    assert.equal(contaDe("A").pasta, l.pasta);
    assert.equal(em(l.pasta), "r-A2");
  });

  test("sem a data nos logins (assistente antigo), também", async () => {
    await preparar({ comData: false });
    const l = await entrar(login("A2", 5, null));
    assert.equal(em(PRINCIPAL), "r-A2");
    await trocarParaB();
    assert.equal(em(l.pasta), "r-A2");
  });

  test("a pessoa está em outra conta na principal: o login de lá não é tocado, e o novo fica na pasta da conta dele", async () => {
    await preparar();
    m.cred.d.set(PRINCIPAL, login("C1", 6, D1)); // entrou em outra conta à mão, e a conferência ainda não viu
    const l = await entrar(login("A2", 5, D2));
    assert.equal(em(PRINCIPAL), "r-C1");
    assert.equal(contaDe("A").pasta, l.pasta);
    assert.equal(em(l.pasta), "r-A2");
    // a conferência guarda na pasta o último login visto da conta que saiu: o velho vence depois, e não pode entrar por cima
    await m.agente.trocador.conferirPrincipal();
    assert.equal(e().ativa, contaDe("C").id);
    assert.equal(em(l.pasta), "r-A2");
  });

  test("o registro na nuvem falha logo depois: o login novo sobe na busca seguinte, sem esperar uma sessão renovar", async () => {
    await preparar();
    const registrar = nuvem.registrarConta.bind(nuvem);
    nuvem.registrarConta = async () => ({ ok: false, conta_id: null, versao: null, erro: "conta com outro computador agora; tente de novo em instantes" });
    await entrar(login("A2", 8, D2));
    assert.equal(em(PRINCIPAL), "r-A2");
    assert.equal(await noCofre("A"), "r-A1", "preparo: não subiu na hora");
    nuvem.registrarConta = registrar;
    await minutos(2);
    assert.equal(await noCofre("A"), "r-A2");
    assert.equal(datas().at(-1), D2);
  });

  test("não se sabe de quem é o login de lá (venceu, e a API não diz): sai com uma cópia, e o novo entra", async () => {
    await preparar();
    m.cred.d.set(PRINCIPAL, login("Z1", -1, null));
    m.api.recusados.add("Z1");
    await entrar(login("A2", 5, D2));
    assert.equal(em(PRINCIPAL), "r-A2");
    assert.deepEqual(copias(), ["r-Z1"], "nada se perde");
  });

  for (const falhas of [1, 2, 3]) {
    test(`a API falha ${falhas}x e volta, com outra conta na principal: o login dela, que ainda vale, fica lá`, async () => {
      await preparar();
      m.cred.d.set(PRINCIPAL, login("C1", 6, D1));
      const perfil = m.api.perfil.bind(m.api);
      let n = 0;
      m.api.perfil = async (token) => (token === "C1" && n++ < falhas ? { status: 0 } : perfil(token));
      const l = await entrar(login("A2", 5, D2));
      assert.equal(em(PRINCIPAL), "r-C1");
      assert.equal(em(l.pasta), "r-A2");
      await minutos(1);
      assert.equal(em(PRINCIPAL), "r-C1");
      assert.equal(contaDe("A").pasta, l.pasta, "o login que esperou entrou na conta dele");
      assert.equal(em(l.pasta), "r-A2");
    });
  }

  for (const como of ["não se lê", "não se grava"] as const) {
    test(`a principal ${como} na hora: nada muda, a conferência se repete, e ele entra, mesmo com o velho renovado no meio`, async () => {
      await preparar();
      const pasta = contaDe("A").pasta;
      let voltar: () => void;
      if (como === "não se lê") voltar = calar(PRINCIPAL);
      else {
        const gravar = m.cred.gravar.bind(m.cred);
        m.cred.gravar = async (x, b) => {
          if (x === PRINCIPAL) throw new Error("o chaveiro recusou");
          return gravar(x, b);
        };
        voltar = () => void (m.cred.gravar = gravar);
      }
      const l = await entrar(login("A2", 5, D2));
      assert.equal(l.estado, "erro");
      assert.match(l.mensagem, /[Nn]ão precisa entrar de novo/);
      assert.equal(contaDe("A").pasta, pasta, "a conta não muda de pasta pela metade");
      assert.equal(em(pasta), "r-A1");
      assert.equal(em(PRINCIPAL), "r-A1");
      assert.equal(em(l.pasta), "r-A2", "o login novo fica guardado");
      const linhas = () => m.log.linhas.filter((x) => /ainda não entrou em uso/.test(x)).length;
      await m.agente.logins.conferirDeNovo();
      await m.agente.logins.conferirDeNovo();
      assert.equal(linhas(), 1, "o registro não ganha uma linha por tentativa");
      // uma sessão renovou o velho: o acesso dele agora vence depois do novo, mas o login inteiro acaba antes
      m.cred.d.set(PRINCIPAL, login("A5", 9, D1));
      voltar();
      await minutos(1);
      assert.equal(contaDe("A").pasta, l.pasta);
      assert.equal(em(PRINCIPAL), "r-A2");
      assert.equal(await noCofre("A"), "r-A2");
    });
  }

  test("o que esperou foi feito antes do que está em uso: não entra por cima", async () => {
    await preparar();
    const voltar = calar(PRINCIPAL);
    const l = await entrar(login("A2", 9, D2 - 6 * DIA));
    voltar();
    m.cred.d.set(PRINCIPAL, login("A6", 5, D2)); // a pessoa entrou de novo à mão, no terminal, depois
    await minutos(1);
    assert.equal(em(PRINCIPAL), "r-A6");
    assert.equal(fs.existsSync(l.pasta), false);
  });

  test("os dois acabam a poucos dias um do outro: a data não diz qual é o mais novo, e fica o que renovou por último", async () => {
    // cada login nasce valendo de 27 a 30 dias: o de hoje pode acabar antes do de ontem, e o que morreu não renova (0.34.4)
    await preparar();
    const voltar = calar(PRINCIPAL);
    await entrar(login("A2", 9, D2 - 2 * DIA));
    voltar();
    m.cred.d.set(PRINCIPAL, login("A6", 5, D2));
    await minutos(1);
    assert.equal(em(PRINCIPAL), "r-A2");
  });

  test("o assistente está sem login: nada é gravado por cima do que a conferência de sempre cuida, e o novo não se perde", async () => {
    await preparar();
    m.cred.d.set(PRINCIPAL, { mcpOAuth: { servidor: "x" } } as unknown as Blob);
    const l = await entrar(login("A2", 5, D2));
    assert.equal(em(PRINCIPAL), null);
    assert.equal(contaDe("A").pasta, l.pasta);
    assert.equal(em(l.pasta), "r-A2");
    const b = contaEstacionada(m, "B", 5);
    await m.agente.trocador.geral.com(() => m.agente.trocador.trocarDentro(b, "teste"));
    assert.equal(em(l.pasta), "r-A2", "o último login visto da conta, que vence depois, não entra por cima");
  });

  test("a conta parada não mexe na principal", async () => {
    await preparar();
    const b = contaEstacionada(m, "B", 5);
    const gravacoes = m.cred.gravacoes.filter((x) => x === PRINCIPAL).length;
    const l = await entrar(login("B2", 5, D2), "b@exemplo.com");
    assert.equal(e().contas[b]!.pasta, l.pasta);
    assert.equal(em(PRINCIPAL), "r-A1");
    assert.equal(m.cred.gravacoes.filter((x) => x === PRINCIPAL).length, gravacoes);
  });
});

test("a conta de um projeto: o login novo vai para a trilha dele, e a saída da conta não o perde", async () => {
  await preparar();
  const b = banco.conta("b@exemplo.com");
  const { cifrado, nonce } = cifrarLogin((await lerChave(m.guarda))!, aadConta(b.id, 2), login("B1", 6, D1));
  b.cofre = { cifrado, nonce, versao: 2, expira_em: null };
  banco.empresas = [{ id: EMPRESA, nome: "Projeto Um" }];
  banco.regras = [{ tipo: "pasta", padrao: "~/projeto", empresa: EMPRESA }];
  banco.trilhas.set("pc-1", new Map([[EMPRESA, { conta: b.id, versao: 1, motivo: "teste" }]]));
  await m.agente.busca();
  const cwd = path.join(m.c.home, "projeto");
  fs.mkdirSync(cwd, { recursive: true });
  await m.agente.alvoPonte().trilha!({ cwd, pid: process.pid });
  const trilha = path.join(m.c.trilhas, EMPRESA);
  assert.equal(em(trilha), "r-B1", "preparo: a conta está no projeto");
  const l = await entrar(login("B2", 5, D2), "b@exemplo.com");
  assert.equal(em(trilha), "r-B2");
  assert.equal(em(PRINCIPAL), "r-A1");
  assert.equal(await noCofre("B"), "r-B2");
  await m.agente.prazoDoLogin!.passo();
  assert.ok(datas().includes(D2));
  const t = e().trilhas![EMPRESA]!;
  assert.equal(await m.agente.trocador.liberarTrilha(t, "teste"), contaDe("B").id);
  assert.equal(em(l.pasta), "r-B2");
});
