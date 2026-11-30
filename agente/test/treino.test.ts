// Treino de incêndio (0.24.0, item 12): antes de precisar, provar que a troca anda neste computador. A chave do cofre
// é a da instalação (pela impressão) e o lugar dos logins grava, lê e apaga um login de mentira numa entrada só do
// treino. Nunca toca o login em uso nem o de outra conta, nunca renova nada. Tudo com credenciais e guarda falsas.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { treinar, TREINO_S, type DepsTreino } from "../src/treino.js";
import { doctor, type DepsDoctor } from "../src/doctor.js";
import { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import { CredenciaisSombra } from "../src/credenciais/sombra.js";
import { novaChave } from "../src/cofre/cifra.js";
import { impressaoDaChave } from "../src/ligar.js";
import type { Blob } from "../src/credenciais/blob.js";
import { ApiFalsa, blob, CliFalsa, montar, pastaTemporaria, T0, type Montado } from "./falsos.js";
import { GuardaFalsa } from "../src/cofre/guarda.js";
import { LogMemoria } from "../src/util/log.js";

let tmp: ReturnType<typeof pastaTemporaria> | null = null;
let m: Montado | null = null;
afterEach(() => {
  m?.limpar();
  m = null;
  tmp?.limpar();
  tmp = null;
});

/** Credenciais que anotam toda entrada tocada (ler, gravar, apagar). */
class CredEspia extends CredenciaisFalsas {
  tocadas: string[] = [];
  naoApaga = false;
  devolveOutro = false;
  override async ler(entrada: string): Promise<Blob | null> {
    this.tocadas.push(entrada);
    const v = await super.ler(entrada);
    return this.devolveOutro && v ? { claudeAiOauth: { ...v.claudeAiOauth!, accessToken: "outro" } } : v;
  }
  override async gravar(entrada: string, b: Blob): Promise<void> {
    this.tocadas.push(entrada);
    return super.gravar(entrada, b);
  }
  override async apagar(entrada: string): Promise<void> {
    this.tocadas.push(entrada);
    if (!this.naoApaga) return super.apagar(entrada);
  }
}

function deps(extra: Partial<DepsTreino> = {}): DepsTreino & { cred: CredEspia; pasta: string } {
  tmp ??= pastaTemporaria();
  const k = novaChave();
  const cred = new CredEspia();
  cred.d.set("principal", blob("EM-USO"));
  cred.d.set(path.join(tmp.c.contas, "a"), blob("CONTA-A"));
  return {
    cred,
    chave: async () => k,
    impressaoDaInstalacao: async () => impressaoDaChave(k),
    pasta: path.join(tmp.c.base, "treino-de-incendio"),
    agora: () => T0,
    ...extra,
  } as DepsTreino & { cred: CredEspia; pasta: string };
}

describe("treino de incêndio", () => {
  test("F1: chave da instalação e o lugar dos logins grava, lê e apaga: ok, e o login de treino não fica", async () => {
    const d = deps();
    const r = await treinar(d);
    assert.equal(r.id, "treino");
    assert.equal(r.situacao, "ok", r.detalhe);
    assert.match(r.detalhe, /chave do cofre é a da instalação/);
    assert.match(r.detalhe, /grava, lê e apaga/);
    assert.equal(d.cred.agora(d.pasta), undefined, "o login de treino saiu");
    assert.equal(r.fazer, undefined);
  });

  test("F2: a chave daqui não é a da instalação: falha, com o que fazer", async () => {
    const r = await treinar(deps({ impressaoDaInstalacao: async () => "f".repeat(32) }));
    assert.equal(r.situacao, "falha");
    assert.match(r.detalhe, /chave do cofre deste computador não é a da instalação/);
    assert.match(r.fazer ?? "", /reveza ligar/);
  });

  test("F2b: a nuvem não respondeu a impressão agora: não é falha, e diz que não conferiu", async () => {
    const r = await treinar(deps({ impressaoDaInstalacao: async () => null }));
    assert.equal(r.situacao, "ok");
    assert.match(r.detalhe, /chave do cofre não conferida/);
    const r2 = await treinar(deps({ impressaoDaInstalacao: async () => { throw new Error("rede"); } }));
    assert.equal(r2.situacao, "ok");
    assert.match(r2.detalhe, /chave do cofre não conferida/);
  });

  test("F3: o lugar dos logins recusa gravar (chaveiro trancado): falha, com o que fazer", async () => {
    const d = deps();
    d.cred.falharGravacao = true;
    const r = await treinar(d);
    assert.equal(r.situacao, "falha");
    assert.match(r.detalhe, /não aceitou gravar/);
    assert.match(r.fazer ?? "", /destrave o chaveiro/);
    assert.doesNotMatch(r.detalhe, /grava, lê e apaga/, "não diz que deu certo");
  });

  test("F3b: grava, mas a leitura volta outra coisa: falha", async () => {
    const d = deps();
    d.cred.devolveOutro = true;
    const r = await treinar(d);
    assert.equal(r.situacao, "falha");
    assert.match(r.detalhe, /não voltou igual/);
    assert.doesNotMatch(r.detalhe, /grava, lê e apaga/, "não diz que deu certo");
  });

  test("F4: o login de treino não saiu: aviso (o nome é fixo, o próximo treino reaproveita)", async () => {
    const d = deps();
    d.cred.naoApaga = true;
    const r = await treinar(d);
    assert.equal(r.situacao, "aviso");
    assert.match(r.detalhe, /não saiu/);
  });

  test("F5: só a entrada do treino é tocada: o login em uso e o das contas ficam como estavam", async () => {
    const d = deps();
    await treinar(d);
    assert.ok(d.cred.tocadas.length >= 3);
    for (const e of d.cred.tocadas) assert.equal(e, d.pasta, `tocou ${e}`);
    assert.equal(d.cred.token("principal"), "EM-USO");
    assert.equal(d.cred.token(path.join(tmp!.c.contas, "a")), "CONTA-A");
    // a pasta do treino nunca é a de uma conta nem a principal
    assert.ok(!d.pasta.startsWith(tmp!.c.contas));
  });

  test("F6: sem a chave do cofre (instalação sem nuvem): só o lugar dos logins entra no treino", async () => {
    const r = await treinar(deps({ chave: async () => null, impressaoDaInstalacao: async () => null }));
    assert.equal(r.situacao, "ok");
    assert.doesNotMatch(r.detalhe, /chave do cofre/);
    assert.match(r.detalhe, /grava, lê e apaga/);
  });

  test("F8: o login de mentira nunca aparece no que o treino diz", async () => {
    for (const extra of [{}, { impressaoDaInstalacao: async () => "f".repeat(32) }] as Partial<DepsTreino>[]) {
      const d = deps(extra);
      const r = await treinar(d);
      assert.doesNotMatch(JSON.stringify(r), /treino-nao-e-login/);
    }
    const d = deps();
    d.cred.devolveOutro = true;
    assert.doesNotMatch(JSON.stringify(await treinar(d)), /treino-nao-e-login|outro/);
  });

  test("modo sombra: o treino não grava nada (a troca também não), e diz isso", async () => {
    const base = new CredenciaisFalsas();
    const sombra = new CredenciaisSombra(base, new LogMemoria());
    const r = await treinar(deps({ cred: sombra }));
    assert.equal(r.situacao, "ok");
    assert.match(r.detalhe, /modo sombra/);
    assert.equal(sombra.bloqueadas, 0, "nem tentou gravar");
    assert.equal(base.gravacoes.length, 0);
  });

  test("o doctor mostra o último treino quando há um", async () => {
    tmp = pastaTemporaria();
    const base: DepsDoctor = {
      c: tmp.c,
      cred: new CredenciaisFalsas(),
      guarda: new GuardaFalsa(),
      cli: new CliFalsa(),
      api: new ApiFalsa(),
      statusServico: async () => ({ instalado: true, rodando: true, detalhe: "rodando" }),
      ponte: async () => ({ nuvem: { online: true }, cofre: true }),
      nuvemConfigurada: async () => null,
      horaNuvem: async () => null,
      agora: () => T0,
    };
    assert.equal((await doctor(base)).find((c) => c.id === "treino"), undefined, "sem treino, sem linha");
    assert.equal((await doctor({ ...base, treino: async () => null })).find((c) => c?.id === "treino"), undefined, "ainda sem treino");
    assert.ok((await doctor({ ...base, treino: async () => null })).every((c) => c && typeof c === "object"));
    const c = { id: "treino", nome: "Treino de troca", situacao: "falha" as const, detalhe: "x", fazer: "y" };
    const r = await doctor({ ...base, treino: async () => c });
    assert.deepEqual(r.find((x) => x.id === "treino"), c);
    // o treino que estourou vira falha com o motivo, sem derrubar o doctor
    const r2 = await doctor({ ...base, treino: async () => { throw new Error("quebrou"); } });
    assert.equal(r2.find((x) => x.id === "treino")?.situacao, "falha");
  });
});

describe("treino no agente: uma vez por dia, só com calma", () => {
  test("F7: roda uma vez, não repete no mesmo dia, espera a calma e volta 24 h depois", async () => {
    let n = 0;
    const c = { id: "treino", nome: "Treino de troca", situacao: "ok" as const, detalhe: "ok" };
    m = await montar({ treino: async () => { n++; return c; } });
    const a = m.agente;
    a.talvezTreinar();
    await a.esperar();
    assert.equal(n, 1);
    assert.deepEqual(a.ultimoTreino(), c);
    a.talvezTreinar();
    await a.esperar();
    assert.equal(n, 1, "não repete no mesmo dia");
    m.relogio.t += TREINO_S;
    const calmo = a.momentoCalmo.bind(a);
    a.momentoCalmo = () => false;
    a.talvezTreinar();
    await a.esperar();
    assert.equal(n, 1, "espera a calma");
    a.momentoCalmo = calmo;
    a.talvezTreinar();
    await a.esperar();
    assert.equal(n, 2);
  });

  test("o resultado e a hora do treino sobrevivem ao reinício (no estado)", async () => {
    const c = { id: "treino", nome: "Treino de troca", situacao: "aviso" as const, detalhe: "d" };
    m = await montar({ treino: async () => c });
    m.agente.talvezTreinar();
    await m.agente.esperar();
    assert.deepEqual(m.agente.estado.treinoUltimo, c);
    assert.equal(m.agente.estado.treinoEm, m.relogio.t);
  });

  test("o treino que estoura não derruba o agente e vira falha", async () => {
    m = await montar({ treino: async () => { throw new Error("quebrou"); } });
    m.agente.talvezTreinar();
    await m.agente.esperar();
    assert.equal(m.agente.ultimoTreino()?.situacao, "falha");
  });

  test("sem treino nas dependências (testes antigos), nada roda", async () => {
    m = await montar();
    m.agente.talvezTreinar();
    await m.agente.esperar();
    assert.equal(m.agente.ultimoTreino(), null);
  });
});
