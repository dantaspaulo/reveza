// A sessão do computador na nuvem (0.34.6). Em 31/12/2026 a renovação caiu numa página de "excesso de pedidos" da
// proteção do Supabase; a biblioteca largou a sessão, e o agente seguiu chamando como visitante ("permission denied"), sem
// trocar de conta e sem se atualizar, até alguém religar o serviço. Aqui o transporte de verdade fala com uma nuvem de mentira.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { ESPERA_LOGIN_MAX_MS, ESPERA_LOGIN_MS, rpcSupabase } from "../src/nuvem/supabase.js";
import { ErroNuvem, LOGIN_BARRADO, LOGIN_RECUSADO } from "../src/nuvem/tipos.js";
import { ativaEm, BancoFalso, montar, NuvemFalsa, type Montado } from "./falsos.js";

const CHAVE = "chave-publica";
const PAGINA = "<!doctype html><html><title>Access denied</title><body>Error 1015 You are being rate limited</body></html>";
type Modo = "ok" | "pagina" | "recusa" | "fora" | "erro-500";

class NuvemDeMentira {
  senha: Modo = "ok";
  renovar: Modo = "ok";
  /** O `retry-after` da página. */
  esperar: string | null = null;
  logins = 0;
  renovacoes = 0;
  chamadas = 0;
  visitante = 0;
  /** As funções respondem a página, com o login no ar. */
  paginaNasFuncoes: [status: number, corpo: string] | null = null;
  private serie = 0;
  private vivos = new Set<string>();
  private srv = http.createServer((q, r) => void this.atender(q, r));
  url = "";

  async abrir(): Promise<this> {
    await new Promise<void>((ok) => this.srv.listen(0, "127.0.0.1", ok));
    this.url = `http://127.0.0.1:${(this.srv.address() as AddressInfo).port}`;
    return this;
  }
  fechar(): void {
    this.srv.closeAllConnections();
    this.srv.close();
  }
  /** Os acessos entregues até agora deixam de valer. */
  derrubar(): void {
    this.vivos.clear();
  }
  private json(r: http.ServerResponse, codigo: number, corpo: unknown): void {
    r.writeHead(codigo, { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" });
    r.end(JSON.stringify(corpo));
  }
  private async atender(q: http.IncomingMessage, r: http.ServerResponse): Promise<void> {
    let pedido = "";
    for await (const x of q) pedido += String(x);
    const u = new URL(q.url!, "http://x");
    if (u.pathname === "/auth/v1/token") {
      const senha = u.searchParams.get("grant_type") === "password";
      if (senha) this.logins++;
      else this.renovacoes++;
      const modo = senha ? this.senha : this.renovar;
      if (modo === "pagina") {
        r.writeHead(429, { "content-type": "text/html; charset=UTF-8", ...(this.esperar ? { "retry-after": this.esperar } : {}) });
        return void r.end(PAGINA);
      }
      if (modo === "fora") return void q.socket.destroy();
      if (modo === "erro-500") return this.json(r, 503, { message: "Service unavailable" });
      const c = JSON.parse(pedido) as Record<string, string>;
      const certo = senha ? c.email === "pc@exemplo.com" && c.password === "s".repeat(40) : c.refresh_token === `volta-${this.serie}`;
      if (modo === "recusa" || !certo) return this.json(r, 400, { code: "invalid_credentials", message: "Invalid login credentials" });
      // o login leva um tempo: quem chama junto tem de esperar o mesmo
      await new Promise((x) => setTimeout(x, 20));
      const acesso = `acesso-${++this.serie}`;
      this.vivos.add(acesso);
      return this.json(r, 200, { access_token: acesso, refresh_token: `volta-${this.serie}`, token_type: "bearer", expires_in: 3600 });
    }
    this.chamadas++;
    if (this.paginaNasFuncoes !== null) {
      r.writeHead(this.paginaNasFuncoes[0], { "content-type": "text/html" });
      return void r.end(this.paginaNasFuncoes[1]);
    }
    const quem = String(q.headers.authorization ?? "").replace(/^Bearer /, "");
    if (quem === CHAVE || !quem) {
      this.visitante++;
      return this.json(r, 401, { code: "42501", message: "permission denied for function agente_ola", details: null, hint: null });
    }
    if (!this.vivos.has(quem)) return this.json(r, 401, { code: "PGRST301", message: "JWT expired", details: null, hint: null });
    this.json(r, 200, { ok: true });
  }
}

let n: NuvemDeMentira | undefined;
let m: Montado | undefined;
afterEach(() => {
  n?.fechar();
  m?.limpar();
  n = m = undefined;
});
/** O relógio da sessão. */
let agora = 0;
const HORA = 3_600_000;
const abrir = async () => {
  const nuvem = await new NuvemDeMentira().abrir();
  n = nuvem;
  agora = 1_000_000;
  const rpc = await rpcSupabase({ url: nuvem.url, chavePublica: CHAVE, email: "pc@exemplo.com", senha: "s".repeat(40) }, 5_000, () => agora);
  return { n: nuvem, chamar: () => rpc.chamar("agente_ola", {}) };
};
const falha = (re: RegExp, semRede: boolean, codigo?: string) => (x: unknown) =>
  x instanceof ErroNuvem && re.test(x.message) && x.semRede === semRede && x.codigo === codigo;
const barrado = falha(/excesso de pedidos/, true, LOGIN_BARRADO);
const SIM = { ok: true };

describe("a sessão do computador na nuvem", () => {
  test("renova antes de vencer, com a volta que recebeu, sem usar a senha de novo", async () => {
    const { n, chamar } = await abrir();
    assert.deepEqual(await chamar(), SIM);
    agora += HORA - 91_000;
    await chamar();
    assert.deepEqual([n.logins, n.renovacoes], [1, 0]);
    agora += 1_000;
    await chamar();
    assert.deepEqual([n.logins, n.renovacoes], [1, 1]);
    agora += HORA * 9; // dormiu
    assert.deepEqual(await chamar(), SIM);
    assert.deepEqual([n.logins, n.renovacoes, n.visitante], [1, 2, 0]);
  });

  test("31/12: a renovação volta uma página: o acesso que ainda vale segue em uso, e a volta não se perde", async () => {
    const { n, chamar } = await abrir();
    await chamar();
    n.renovar = "pagina";
    agora += HORA - 60_000;
    for (let i = 0; i < 5; i++) assert.deepEqual(await chamar(), SIM);
    assert.deepEqual([n.logins, n.renovacoes, n.visitante], [1, 1, 0], "uma batida só, e nenhuma chamada como visitante");
    n.renovar = "ok";
    agora += ESPERA_LOGIN_MS;
    await chamar();
    assert.deepEqual([n.logins, n.renovacoes], [1, 2]);
  });

  test("a renovação volta uma página e o acesso já venceu: tenta a senha; barrada também, recusa sem chamar", async () => {
    const { n, chamar } = await abrir();
    await chamar();
    n.renovar = n.senha = "pagina";
    agora += HORA + 1;
    const antes = n.chamadas;
    await assert.rejects(chamar(), barrado);
    assert.equal(n.chamadas, antes, "nenhuma chamada saiu sem sessão");
    agora += ESPERA_LOGIN_MS;
    n.renovar = "ok"; // só a senha segue barrada: a volta guardada resolve
    assert.deepEqual(await chamar(), SIM);
    assert.equal(n.visitante, 0);
  });

  test("a volta recusada de verdade sai, e a senha entra uma vez", async () => {
    const { n, chamar } = await abrir();
    await chamar();
    n.renovar = "recusa";
    agora += HORA;
    assert.deepEqual(await chamar(), SIM);
    assert.deepEqual([n.logins, n.renovacoes, n.visitante], [2, 1, 0]);
    agora += HORA;
    n.renovar = "ok";
    await chamar();
    assert.deepEqual([n.logins, n.renovacoes], [2, 2], "a volta nova vale");
  });

  test("a volta recusada com a senha barrada: ela não é usada outra vez", async () => {
    const { n, chamar } = await abrir();
    await chamar();
    n.renovar = "recusa";
    n.senha = "pagina";
    agora += HORA;
    await assert.rejects(chamar(), barrado);
    agora += ESPERA_LOGIN_MAX_MS;
    await assert.rejects(chamar(), barrado);
    assert.deepEqual([n.logins, n.renovacoes], [3, 1]);
  });

  test("dez chamadas juntas sem sessão fazem um login só", async () => {
    const { n, chamar } = await abrir();
    assert.deepEqual(await Promise.all(Array.from({ length: 10 }, chamar)), Array(10).fill(SIM));
    assert.equal(n.logins, 1);
  });

  test("dez chamadas juntas com o acesso derrubado renovam uma vez, e cada uma se repete", async () => {
    const { n, chamar } = await abrir();
    await chamar();
    n.derrubar();
    assert.deepEqual(await Promise.all(Array.from({ length: 10 }, chamar)), Array(10).fill(SIM));
    assert.deepEqual([n.logins, n.renovacoes, n.visitante], [1, 1, 0]);
  });

  test("barrado por excesso, espera cada vez mais sem bater, e volta sozinho", async () => {
    const { n, chamar } = await abrir();
    n.senha = "pagina";
    await Promise.all(Array.from({ length: 10 }, () => assert.rejects(chamar(), barrado)));
    await assert.rejects(chamar(), barrado);
    assert.equal(n.logins, 1, "na espera, nada sai do computador");
    let feitos = 1;
    for (const espera of [30, 60, 120, 240, 480, 600, 600].map((s) => s * 1000)) {
      agora += espera - 1;
      await assert.rejects(chamar(), barrado);
      assert.equal(n.logins, feitos, `bateu antes de ${espera} ms`);
      agora += 1;
      await assert.rejects(chamar(), barrado);
      assert.equal(n.logins, ++feitos, `não bateu depois de ${espera} ms`);
    }
    n.senha = "ok";
    agora += ESPERA_LOGIN_MAX_MS;
    assert.deepEqual(await chamar(), SIM);
    assert.equal(n.visitante, 0);
  });

  test("a nuvem diz quanto esperar: vale o que ela pede, até o teto; ilegível vale a espera daqui", async () => {
    const { n, chamar } = await abrir();
    n.senha = "pagina";
    n.esperar = "120";
    await assert.rejects(chamar(), barrado);
    agora += 119_999;
    await assert.rejects(chamar(), barrado);
    assert.equal(n.logins, 1);
    agora += 1;
    n.esperar = "999999";
    await assert.rejects(chamar(), barrado);
    assert.equal(n.logins, 2);
    agora += ESPERA_LOGIN_MAX_MS;
    n.esperar = "depois";
    await assert.rejects(chamar(), barrado);
    await assert.rejects(chamar(), barrado);
    assert.equal(n.logins, 3, "a espera daqui vale");
    agora += 120_000;
    n.senha = "ok";
    assert.deepEqual(await chamar(), SIM);
  });

  test("o relógio andou para trás durante a espera: ela não vira horas", async () => {
    const { n, chamar } = await abrir();
    n.senha = "pagina";
    await assert.rejects(chamar(), barrado);
    agora -= 3 * HORA;
    n.senha = "ok";
    assert.deepEqual(await chamar(), SIM);
  });

  test("a página que vem numa função, e não no login, conta como falta de rede e não vai inteira ao registro", async () => {
    const { n, chamar } = await abrir();
    for (const [status, corpo] of [[429, PAGINA], [429, "error code: 1015"], [429, ""], [403, PAGINA], [502, "error code: 502"]] as [number, string][]) {
      n.paginaNasFuncoes = [status, corpo];
      await assert.rejects(chamar(), (x: unknown) => x instanceof ErroNuvem && x.message === `agente_ola: a nuvem respondeu ${status}` && x.semRede, `${status} ${corpo.slice(0, 20)}`);
    }
  });

  test("a senha recusada não vira laço, diz o motivo e não passa por falta de rede", async () => {
    const { n, chamar } = await abrir();
    n.senha = "recusa";
    for (let i = 0; i < 5; i++) await assert.rejects(chamar(), falha(/Invalid login credentials/, false, LOGIN_RECUSADO));
    assert.equal(n.logins, 1);
  });

  for (const modo of ["fora", "erro-500"] as const) {
    test(`${modo}: não há espera, e a primeira chamada depois da volta já entra`, async () => {
      const { n, chamar } = await abrir();
      n.senha = modo;
      await assert.rejects(chamar(), falha(/login do computador/, true));
      n.senha = "ok";
      assert.deepEqual(await chamar(), SIM);
    });
  }
});

describe("o que o computador diz da nuvem quando não entrou", () => {
  const diz = () => {
    const e = m!.agente.publico() as unknown as { nuvem: { online: boolean | null; semEntrar: string | null } };
    return [e.nuvem.online, e.nuvem.semEntrar];
  };
  /** A busca falha com este erro: o que o computador diz, e o que diz depois de a nuvem voltar. */
  const com = async (erro: ErroNuvem, onde: "ola" | "relatarUso" = "ola") => {
    const nuvem = new NuvemFalsa(new BancoFalso(), "pc-1");
    m = await montar({ nuvem });
    await ativaEm(m, "A", 10);
    await m.agente.esperar();
    await m.agente.busca();
    assert.deepEqual(diz(), [true, null]);
    const alvo = (onde === "ola" ? nuvem : m.agente) as unknown as Record<string, unknown>;
    alvo[onde] = async () => {
      throw erro;
    };
    await m.agente.busca();
    const r = diz();
    delete alvo[onde];
    await m.agente.busca();
    assert.deepEqual(diz(), [true, null], "voltou");
    return r;
  };

  test("barrado por excesso: fora, e diz que é espera", async () => {
    assert.deepEqual(await com(new ErroNuvem("excesso de pedidos", true, LOGIN_BARRADO)), [false, "barrado"]);
  });
  test("login recusado: fora", async () => {
    assert.deepEqual(await com(new ErroNuvem("login do computador recusado", false, LOGIN_RECUSADO)), [false, "recusado"]);
  });
  test("a busca recusada por permissão: fora", async () => {
    assert.deepEqual(await com(new ErroNuvem("agente_ola: permission denied for function agente_ola", false, "42501")), [false, "recusado"]);
  });
  test("outra função recusada por permissão, com a busca respondida: segue no ar", async () => {
    assert.deepEqual(await com(new ErroNuvem("agente_relatar_uso: permission denied", false, "42501"), "relatarUso"), [true, null]);
  });
  test("a nuvem respondeu com outro erro: segue no ar, como antes", async () => {
    assert.deepEqual(await com(new ErroNuvem("agente_ola: erro no banco", false, "P0001")), [true, null]);
  });
});
