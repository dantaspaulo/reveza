// O OpenBot volta ligado ao lançador depois do reinício do Mac (0.29.0). Tudo com um Mac de mentira e pastas
// temporárias: nenhum teste fecha, abre ou lê o OpenBot de verdade.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  passoReabrir,
  lerOpcao,
  gravarOpcao,
  codigoDoBoot,
  segundosDoEtime,
  processoDoPs,
  filhosFora,
  chaveDoAmbiente,
  eventoDoBanco,
  comandoOpenbot,
  estadoDaChaveNoOpenBot,
  MacReal,
  type MacOpenBot,
  type OpcoesReabrir,
  type ProcessoOpenBot,
  type UltimoEvento,
} from "../src/reabrir-openbot.js";
import { pastaTemporaria } from "./falsos.js";

const LANC = "/Users/x/.reveza/lancador/claude";
const T = 1_800_000_000;

class MacFalso implements MacOpenBot {
  t = T;
  uptime = 120;
  bootLido: string | null = "0a1b2c3d";
  lancador = true;
  chaveLd: string | null = null;
  setenvs = 0;
  proc: ProcessoOpenBot | null = { pid: 577, idadeS: 40 };
  /** quando o processo abriu, no relógio do falso (a idade anda com ele) */
  private abriuEm = T - 40;
  chave: "igual" | "outra" | "sem" | null = "sem";
  filhos: number | null = 0;
  evento: UltimoEvento | null = { sequencia: 100, em: T - 200 };
  fechados: number[] = [];
  /** o OpenBot sai quando recebe o pedido de fechar */
  fechaSozinho = true;
  abertos = 0;
  abreComChave: "igual" | "sem" = "igual";
  abreOk = true;
  aoEsperar: (() => void) | null = null;

  agora() {
    return this.t;
  }
  uptimeS() {
    return this.uptime;
  }
  async esperar(ms: number) {
    this.t += ms / 1000;
    this.uptime += ms / 1000;
    const f = this.aoEsperar;
    if (f) f();
  }
  async boot() {
    return this.bootLido;
  }
  lancadorOk() {
    return this.lancador;
  }
  async chaveLaunchd() {
    return this.chaveLd;
  }
  async definirChave() {
    this.setenvs++;
    this.chaveLd = LANC;
    return true;
  }
  async processo() {
    return this.proc ? { pid: this.proc.pid, idadeS: this.t - this.abriuEm } : null;
  }
  idade(s: number) {
    this.abriuEm = this.t - s;
    if (this.proc) this.proc.idadeS = s;
  }
  async chaveNoProcesso(pid: number) {
    return this.proc?.pid === pid ? this.chave : null;
  }
  async filhosTrabalhando() {
    return this.filhos;
  }
  async ultimoEvento() {
    return this.evento;
  }
  fechar(pid: number) {
    this.fechados.push(pid);
    if (this.fechaSozinho) this.proc = null;
    return true;
  }
  async abrir() {
    this.abertos++;
    if (!this.abreOk) return false;
    this.proc = { pid: 9000 + this.abertos, idadeS: 0 };
    this.abriuEm = this.t;
    this.chave = this.abreComChave;
    return true;
  }
}

let tmp: ReturnType<typeof pastaTemporaria> | null = null;
afterEach(() => {
  tmp?.limpar();
  tmp = null;
});

function montar(extra: Partial<OpcoesReabrir> = {}, ligar = true) {
  tmp = pastaTemporaria();
  const mac = (extra.mac as MacFalso | undefined) ?? new MacFalso();
  const avisos: { tipo: string; texto: string }[] = [];
  if (ligar) gravarOpcao(tmp.dir, true, "0.29.0");
  const o: OpcoesReabrir = {
    base: tmp.dir,
    lancador: LANC,
    versao: "0.29.0",
    sistema: "macos",
    sombra: false,
    mac,
    avisar: (tipo, texto) => avisos.push({ tipo, texto }),
    ...extra,
  };
  return { o, mac, avisos, base: tmp.dir };
}

const marca = (base: string, boot = "0a1b2c3d") => path.join(base, "openbot", `cedo-${boot}`);

describe("reabrir o OpenBot depois do reinício: quando fecha", () => {
  test("R1: OpenBot novo, sem a chave e sem nada começado: fecha uma vez e reabre com a chave", async () => {
    const { o, mac, avisos, base } = montar();
    const r = await passoReabrir(o);
    assert.deepEqual(mac.fechados, [577]);
    assert.equal(mac.abertos, 1);
    assert.equal(mac.setenvs, 1);
    assert.match(r, /reabri/);
    assert.ok(fs.existsSync(marca(base)));
    assert.match(fs.readFileSync(marca(base), "utf8"), /reveza 0\.29\.0/);
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0]!.tipo, "info");
    // o passo seguinte, com o OpenBot novo já com a chave, não faz nada
    const r2 = await passoReabrir(o);
    assert.deepEqual(mac.fechados, [577]);
    assert.equal(mac.abertos, 1);
    assert.match(r2, /com a chave/);
  });

  test("R2: aberto há mais de 5 min: não fecha e avisa uma vez só por boot e processo", async () => {
    const { o, mac, avisos } = montar();
    // só a idade barra: o Mac ligado há menos de 10 min (e há mais tempo que o processo) e o último evento do banco
    // anterior à abertura, para o teste não passar por outra condição
    mac.uptime = 450;
    mac.evento = { sequencia: 100, em: T - 1000 };
    mac.idade(301);
    await passoReabrir(o);
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0]!.tipo, "aviso");
    assert.match(avisos[0]!.texto, /mais de 5 minutos/);
    // o aviso não promete que ninguém vai fechar: diz o que fazer
    assert.match(avisos[0]!.texto, /feche e abra/i);
    // outro processo (reaberto à mão, ainda sem a chave) ganha o seu aviso
    mac.proc = { pid: 700, idadeS: 400 };
    mac.idade(400);
    await passoReabrir(o);
    assert.equal(avisos.length, 2);
  });

  test("R2b: o aviso dado fica no disco: o agente religado não repete", async () => {
    const { o, mac, avisos } = montar();
    mac.idade(301);
    await passoReabrir(o);
    await passoReabrir({ ...o });
    assert.equal(avisos.length, 1);
  });

  test("R3: Mac ligado há mais de 10 min: não fecha", async () => {
    const { o, mac, avisos } = montar();
    mac.uptime = 601;
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
    assert.equal(avisos[0]?.tipo, "aviso");
  });

  test("R4: processo de conversa rodando (claude, codex): não fecha", async () => {
    const { o, mac } = montar();
    mac.filhos = 1;
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
    mac.filhos = null; // sem leitura dos processos
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
  });

  test("R5: caso de 16/12: aos 70 s já houve a reconciliação (evento aos 65 s) e não fecha; aos 30 s fecha", async () => {
    const a = montar();
    a.mac.idade(70);
    a.mac.evento = { sequencia: 101, em: a.mac.t - 5 };
    await passoReabrir(a.o);
    assert.deepEqual(a.mac.fechados, []);
    tmp?.limpar();
    const b = montar();
    b.mac.idade(30);
    b.mac.evento = { sequencia: 100, em: b.mac.t - 30 - 60 };
    await passoReabrir(b.o);
    assert.deepEqual(b.mac.fechados, [577]);
  });

  test("R5b: evento colado na abertura (menos de 5 s antes) conta como começado", async () => {
    const { o, mac } = montar();
    mac.idade(20);
    mac.evento = { sequencia: 100, em: mac.t - 20 - 3 };
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
  });

  test("R6: evento novo entre as duas conferências: não fecha", async () => {
    const { o, mac } = montar();
    let n = 0;
    mac.aoEsperar = () => {
      if (++n === 1) mac.evento = { sequencia: 101, em: mac.evento!.em };
    };
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
  });

  test("R6b: conversa que nasce entre as duas conferências: não fecha", async () => {
    const { o, mac } = montar();
    let n = 0;
    mac.aoEsperar = () => {
      if (++n === 1) mac.filhos = 1;
    };
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
  });

  test("R7: código do boot sem leitura: não fecha", async () => {
    const { o, mac } = montar();
    mac.bootLido = null;
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
  });

  test("R8: banco do OpenBot sem leitura: não fecha", async () => {
    const { o, mac } = montar();
    mac.evento = null;
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
  });

  test("R9: a marca deste boot já existe (vazia, do outro roteiro): não fecha", async () => {
    const { o, mac, base } = montar();
    fs.mkdirSync(path.join(base, "openbot"), { recursive: true });
    fs.writeFileSync(marca(base), "");
    const r = await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
    assert.match(r, /outro/);
  });

  test("R10: dois passos ao mesmo tempo: só um fecha", async () => {
    const { o, mac } = montar();
    const mac2 = new MacFalso();
    mac.fechaSozinho = false;
    mac2.fechaSozinho = false;
    await Promise.all([passoReabrir(o), passoReabrir({ ...o, mac: mac2 })]);
    assert.equal(mac.fechados.length + mac2.fechados.length, 1);
  });

  test("R11: a marca não se cria por outro motivo: não fecha e avisa", async () => {
    const { o, mac, avisos, base } = montar();
    // a pasta da opção existe, mas a marca não cabe nela: no lugar do arquivo há uma pasta
    fs.mkdirSync(marca(base), { recursive: true });
    fs.writeFileSync(path.join(marca(base), "x"), "");
    const r = await passoReabrir(o);
    assert.deepEqual(mac.fechados, []);
    assert.match(r, /outro|marca/);
    void avisos;
  });

  // EEXIST de uma pasta conta como "existe": tanto faz, ninguém fecha; agora o erro de verdade. A pasta sem gravação
  // pelo chmod só vale no Mac e no Linux: o Windows ignora esses bits (e o passo nem roda lá, R13).
  test("R11b: a marca não se grava (pasta sem permissão): não fecha e avisa com erro", { skip: process.platform === "win32" && "o Windows ignora os bits do chmod; o passo só roda no Mac (R13)" }, async () => {
    const b = montar();
    const pasta = path.join(b.base, "openbot");
    fs.chmodSync(pasta, 0o500);
    try {
      await passoReabrir(b.o);
    } finally {
      fs.chmodSync(pasta, 0o700);
    }
    assert.deepEqual(b.mac.fechados, []);
    assert.ok(b.avisos.some((a) => a.tipo === "erro" && /marca/.test(a.texto)));
  });
});

describe("reabrir o OpenBot: quando não faz nada", () => {
  test("R12: opção desligada: nem a chave", async () => {
    const { o, mac } = montar({}, false);
    assert.match(await passoReabrir(o), /desligad/);
    gravarOpcao(o.base, false, "0.29.0");
    await passoReabrir(o);
    assert.equal(mac.setenvs, 0);
    assert.deepEqual(mac.fechados, []);
  });

  test("R13: Windows, Linux e modo sombra: nada", async () => {
    for (const extra of [{ sistema: "windows" as const }, { sistema: "linux" as const }, { sombra: true }]) {
      const { o, mac } = montar(extra);
      await passoReabrir(o);
      assert.equal(mac.setenvs, 0);
      assert.deepEqual(mac.fechados, []);
      tmp?.limpar();
    }
  });

  test("R14: lançador ausente: sem chave e sem fechar", async () => {
    const { o, mac, avisos } = montar();
    mac.lancador = false;
    await passoReabrir(o);
    await passoReabrir(o);
    assert.equal(mac.setenvs, 0);
    assert.deepEqual(mac.fechados, []);
    assert.equal(avisos.length, 1);
  });

  test("R15: a chave do launchd só se põe quando falta ou difere", async () => {
    const { o, mac } = montar();
    mac.chave = "igual";
    mac.chaveLd = LANC;
    await passoReabrir(o);
    assert.equal(mac.setenvs, 0);
    mac.chaveLd = "/outro/claude";
    await passoReabrir(o);
    assert.equal(mac.setenvs, 1);
  });

  test("R20: OpenBot já com a chave, ou fechado: nada", async () => {
    const { o, mac } = montar();
    mac.chave = "igual";
    assert.match(await passoReabrir(o), /com a chave/);
    mac.proc = null;
    assert.match(await passoReabrir(o), /OpenBot fechado|sem OpenBot/);
    assert.deepEqual(mac.fechados, []);
    assert.equal(mac.abertos, 0);
  });
});

describe("reabrir o OpenBot: quando dá errado no meio", () => {
  test("R16: não fecha em 60 s: não força; se fechar depois (até 10 min), abre de novo", async () => {
    const { o, mac, avisos } = montar();
    mac.fechaSozinho = false;
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, [577]);
    assert.equal(mac.abertos, 0);
    assert.ok(avisos.some((a) => a.tipo === "erro" && /não fechou/.test(a.texto)));
    // fechou sozinho mais tarde
    mac.proc = null;
    mac.t += 120;
    await passoReabrir(o);
    assert.equal(mac.abertos, 1);
    assert.deepEqual(mac.fechados, [577]);
  });

  test("R16b: passou de 10 min: não abre o OpenBot que a pessoa fechou", async () => {
    const { o, mac } = montar();
    mac.fechaSozinho = false;
    await passoReabrir(o);
    mac.proc = null;
    mac.t += 700;
    await passoReabrir(o);
    assert.equal(mac.abertos, 0);
  });

  test("R17: o agente caiu entre o fechar e o abrir: o próximo agente abre", async () => {
    const { o, mac } = montar();
    mac.abreOk = false;
    await passoReabrir(o);
    assert.equal(mac.abertos, 1);
    // agente novo (o mesmo disco), OpenBot ainda fechado
    mac.abreOk = true;
    await passoReabrir({ ...o });
    assert.equal(mac.abertos, 2);
    assert.ok(mac.proc);
    // e não fecha de novo neste boot
    mac.chave = "sem";
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, [577]);
  });

  test("R18: reabriu e o novo veio sem a chave: erro, e não fecha de novo", async () => {
    const { o, mac, avisos } = montar();
    mac.abreComChave = "sem";
    await passoReabrir(o);
    assert.ok(avisos.some((a) => a.tipo === "erro" && /sem a chave/.test(a.texto)));
    await passoReabrir(o);
    assert.deepEqual(mac.fechados, [577]);
  });
});

describe("a opção e as leituras do Mac", () => {
  test("R19: ligar e desligar regravam o arquivo inteiro, com a versão; ilegível vale desligado", () => {
    tmp = pastaTemporaria();
    assert.equal(lerOpcao(tmp.dir), null);
    gravarOpcao(tmp.dir, true, "0.29.0");
    const arq = path.join(tmp.dir, "openbot", "reabrir.json");
    assert.deepEqual(JSON.parse(fs.readFileSync(arq, "utf8")), { ligado: true, versao: "0.29.0" });
    assert.deepEqual(lerOpcao(tmp.dir), { ligado: true, versao: "0.29.0" });
    gravarOpcao(tmp.dir, false, "0.29.0");
    assert.deepEqual(JSON.parse(fs.readFileSync(arq, "utf8")), { ligado: false, versao: "0.29.0" });
    assert.equal(fs.readdirSync(path.dirname(arq)).length, 1); // sem temporário largado
    fs.writeFileSync(arq, "{meio");
    assert.equal(lerOpcao(tmp.dir)?.ligado ?? false, false);
  });

  test("leituras: boot, etime, processo, filhos e evento", () => {
    assert.equal(codigoDoBoot("0A1B2C3D-0000-4000-8000-000000000000\n"), "0a1b2c3d");
    assert.equal(codigoDoBoot(""), null);
    assert.equal(codigoDoBoot("abc"), null);
    assert.equal(segundosDoEtime("04:54"), 294);
    assert.equal(segundosDoEtime("1:02:03"), 3723);
    assert.equal(segundosDoEtime("2-01:00:00"), 2 * 86400 + 3600);
    assert.equal(segundosDoEtime("x"), null);
    const exe = "/Applications/OpenBot.app/Contents/MacOS/OpenBot";
    const ps = `  12 01:00 /usr/sbin/cfprefsd\n  577 04:54 ${exe}\n  849 04:54 /Applications/OpenBot.app/Contents/Frameworks/OpenBot Helper.app/Contents/MacOS/OpenBot Helper\n`;
    assert.deepEqual(processoDoPs(ps, [exe]), { pid: 577, idadeS: 294 });
    assert.equal(processoDoPs("  12 01:00 /usr/sbin/cfprefsd\n", [exe]), null);
    const tabela = [
      `577 1 ${exe}`,
      "849 577 /Applications/OpenBot.app/Contents/Frameworks/OpenBot Helper.app/Contents/MacOS/OpenBot Helper",
      "4156 577 /Applications/OpenBot.app/Contents/Resources/cua-driver/darwin/arm64/cua-driver",
      "4170 577 /usr/bin/caffeinate",
    ].join("\n");
    assert.equal(filhosFora(tabela, 577, "/Applications/OpenBot.app"), 0);
    assert.equal(filhosFora(tabela + "\n7145 577 /Users/x/.local/bin/claude", 577, "/Applications/OpenBot.app"), 1);
    // neto também conta (uma conversa aberta por um ajudante)
    assert.equal(filhosFora(tabela + "\n9000 849 /Users/x/bin/codex", 577, "/Applications/OpenBot.app"), 1);
    // processo de outro pai não conta
    assert.equal(filhosFora(tabela + "\n9001 12 /Users/x/bin/codex", 577, "/Applications/OpenBot.app"), 0);
    assert.deepEqual(eventoDoBanco("4521|2026-12-17T12:17:33.000Z\n"), { sequencia: 4521, em: Date.parse("2026-12-17T12:17:33.000Z") / 1000 });
    assert.deepEqual(eventoDoBanco(""), { sequencia: 0, em: 0 });
    assert.equal(eventoDoBanco("lixo"), null);
  });

  test("R21: o ambiente do processo vira só sim ou não", () => {
    const linha = `/Applications/OpenBot.app/Contents/MacOS/OpenBot SEGREDO=sk-ant-xyz OPENBOT_CLAUDE_PATH=${LANC} HOME=/Users/x`;
    assert.equal(chaveDoAmbiente(linha, LANC), "igual");
    assert.equal(chaveDoAmbiente(linha.replace(LANC, "/outro"), LANC), "outra");
    assert.equal(chaveDoAmbiente("/Applications/OpenBot.app/Contents/MacOS/OpenBot SEGREDO=sk-ant-xyz", LANC), "sem");
    // nome parecido não engana
    assert.equal(chaveDoAmbiente(`X XOPENBOT_CLAUDE_PATH=${LANC}`, LANC), "sem");
    // pasta pessoal com espaço
    const comEspaco = "/Users/Nome Sobrenome/.reveza/lancador/claude";
    assert.equal(chaveDoAmbiente(`/Applications/OpenBot.app/Contents/MacOS/OpenBot OPENBOT_CLAUDE_PATH=${comEspaco} HOME=/Users/Nome Sobrenome`, comEspaco), "igual");
    assert.equal(chaveDoAmbiente(`/Applications/OpenBot.app/Contents/MacOS/OpenBot OPENBOT_CLAUDE_PATH=${comEspaco}`, comEspaco), "igual");
    // o lançador seguido de mais texto no mesmo valor não é o mesmo
    assert.equal(chaveDoAmbiente(`X OPENBOT_CLAUDE_PATH=${LANC}2 Y=1`, LANC), "outra");
  });
});

describe("reveza openbot ligar | desligar | estado e a conferência do doctor", () => {
  function opcoes(mac = new MacFalso(), sistema: "macos" | "linux" | "windows" = "macos") {
    tmp = pastaTemporaria();
    return { base: tmp.dir, lancador: LANC, versao: "0.29.0", sistema, mac };
  }

  test("C1: ligar no macOS com o lançador grava a opção e põe a chave no launchd; avisa o OpenBot aberto sem a chave", async () => {
    const o = opcoes();
    const r = await comandoOpenbot("ligar", o);
    assert.equal(r.codigo, 0);
    assert.deepEqual(lerOpcao(o.base), { ligado: true, versao: "0.29.0" });
    assert.equal(o.mac.setenvs, 1);
    assert.match(r.texto, /ligad/);
    assert.match(r.texto, /feche e abra o OpenBot/i);
    // ligar não fecha nada: quem fecha é o agente, só logo depois de o Mac ligar
    assert.deepEqual(o.mac.fechados, []);
    // de novo, com a chave já no launchd e o OpenBot com ela: não repõe e não pede para reabrir
    o.mac.chave = "igual";
    const r2 = await comandoOpenbot("ligar", o);
    assert.equal(r2.codigo, 0);
    assert.equal(o.mac.setenvs, 1);
    assert.doesNotMatch(r2.texto, /feche e abra/i);
  });

  test("C2: ligar fora do macOS ou sem o lançador recusa sem gravar nada", async () => {
    for (const sistema of ["linux", "windows"] as const) {
      const o = opcoes(new MacFalso(), sistema);
      const r = await comandoOpenbot("ligar", o);
      assert.equal(r.codigo, 1);
      assert.equal(lerOpcao(o.base), null);
      assert.equal(o.mac.setenvs, 0);
    }
    const m = new MacFalso();
    m.lancador = false;
    const o = opcoes(m);
    const r = await comandoOpenbot("ligar", o);
    assert.equal(r.codigo, 1);
    assert.match(r.texto, /--atualizar/);
    assert.equal(lerOpcao(o.base), null);
    assert.equal(m.setenvs, 0);
  });

  test("C3: desligar grava desligado, não mexe no launchd e diz que a chave fica até o reinício", async () => {
    const o = opcoes();
    gravarOpcao(o.base, true, "0.29.0");
    o.mac.chaveLd = LANC;
    const r = await comandoOpenbot("desligar", o);
    assert.equal(r.codigo, 0);
    assert.equal(lerOpcao(o.base)?.ligado, false);
    assert.equal(o.mac.setenvs, 0);
    assert.match(r.texto, /reinici/);
    // o passo do agente com a opção desligada não faz nada
    const avisos: unknown[] = [];
    assert.equal(await passoReabrir({ ...o, sombra: false, avisar: (...x) => avisos.push(x) }), "opção desligada");
    assert.deepEqual(o.mac.fechados, []);
  });

  test("C4: estado mostra ligada ou desligada e a chave do OpenBot aberto; ação desconhecida é erro de uso", async () => {
    const o = opcoes();
    let r = await comandoOpenbot("estado", o);
    assert.equal(r.codigo, 0);
    assert.match(r.texto, /desligad/);
    gravarOpcao(o.base, true, "0.29.0");
    r = await comandoOpenbot(undefined, o);
    assert.equal(r.codigo, 0);
    assert.match(r.texto, /ligad/);
    assert.match(r.texto, /sem a ligação/);
    o.mac.chave = "igual";
    assert.match((await comandoOpenbot("estado", o)).texto, /ligado ao lançador/);
    o.mac.proc = null;
    assert.match((await comandoOpenbot("estado", o)).texto, /fechado/);
    assert.equal((await comandoOpenbot("abrir", o)).codigo, 2);
    // estado só lê: nem chave no launchd, nem fechar
    assert.equal(o.mac.setenvs, 0);
    assert.deepEqual(o.mac.fechados, []);
  });

  test("D1: a conferência do doctor só aparece com a opção ligada ou a chave no launchd, e com o OpenBot aberto", async () => {
    let o = opcoes(new MacFalso(), "linux");
    assert.equal(await estadoDaChaveNoOpenBot(o), null);
    o = opcoes();
    // opção nunca ligada e launchd sem o lançador: quem não usa a separação não vê nada
    assert.equal(await estadoDaChaveNoOpenBot(o), null);
    o.mac.chaveLd = LANC;
    assert.deepEqual(await estadoDaChaveNoOpenBot(o), { ligado: false, chave: "sem" });
    gravarOpcao(o.base, true, "0.29.0");
    o.mac.chave = "igual";
    assert.deepEqual(await estadoDaChaveNoOpenBot(o), { ligado: true, chave: "igual" });
    o.mac.proc = null;
    assert.equal(await estadoDaChaveNoOpenBot(o), null);
    // só lê
    assert.equal(o.mac.setenvs, 0);
  });
});

describe("o lançador que a chave aponta", () => {
  // Dono e bits de permissão só existem no Mac e no Linux; no Windows o lançador nem é usado (R13).
  test("R14b: só vale arquivo executável da própria pessoa, que grupo e outros não gravam", { skip: process.platform === "win32" && "o Windows não tem dono nem bits de permissão como o Mac; o passo só roda no Mac (R13)" }, () => {
    tmp = pastaTemporaria();
    const arq = path.join(tmp.dir, "lancador", "claude");
    const exec = { rodar: async () => ({ codigo: 1, saida: "", erro: "" }) } as unknown as ConstructorParameters<typeof MacReal>[2];
    const mac = new MacReal(tmp.dir, arq, exec);
    assert.equal(mac.lancadorOk(), false, "sem o arquivo");
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, "#!/bin/sh\n", { mode: 0o755 });
    fs.chmodSync(arq, 0o755);
    assert.equal(mac.lancadorOk(), true);
    fs.chmodSync(arq, 0o775);
    assert.equal(mac.lancadorOk(), false, "grupo grava");
    fs.chmodSync(arq, 0o757);
    assert.equal(mac.lancadorOk(), false, "outros gravam");
    fs.chmodSync(arq, 0o644);
    assert.equal(mac.lancadorOk(), false, "não executa");
  });
});
