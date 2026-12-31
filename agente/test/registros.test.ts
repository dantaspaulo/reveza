// Segredo nos registros (0.34.7): a busca acha cada tipo e diz só quantos e de que tipo; o valor, um pedaço dele, o nome do
// arquivo e a mensagem do sistema não aparecem em lugar nenhum. As chaves daqui são de mentira e montadas em pedaços: a
// trava do repositório público procura os mesmos formatos.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { conferirRegistros, procurarSegredo, PROCURAR_COM_ACHADO_S, PROCURAR_S, registrosQuebraram } from "../src/registros.js";
import { doctor, type Conferencia, type DepsDoctor } from "../src/doctor.js";
import { REGISTROS_ESPERA_MS } from "../src/agente.js";
import { executarCli, type Ambiente } from "../src/cli.js";
import { carregarEstado } from "../src/estado.js";
import { usarIdioma } from "../src/i18n.js";
import { GuardaFalsa } from "../src/cofre/guarda.js";
import { CredenciaisFalsas } from "../src/credenciais/falsa.js";
import { ApiFalsa, CliFalsa, ExecutorFalso, montar, pastaTemporaria, RelogioFalso, T0, type Montado } from "./falsos.js";

let tmp: ReturnType<typeof pastaTemporaria> | null = null;
let m: Montado | null = null;
afterEach(() => {
  m?.limpar();
  m = null;
  tmp?.limpar();
  tmp = null;
  usarIdioma("pt-BR");
});

const SESSAO = "0e2cefe7-3def-404d-af89-650daef3c52a";
const LETRAS = "Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4zAb3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z";
const HEX = "0123456789abcdef0123456789abcdef01234567";
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (papel: string) => ["eyJ" + LETRAS.slice(0, 20), b64({ role: papel, iss: "x", ref: "y" }), LETRAS.slice(0, 43)].join(".");

/** Com hífen e sublinhado logo no começo: várias chaves de verdade têm, e um padrão que não os aceita perde a chave inteira. */
const MISTO = "Ab3-dEf6_hIj9-kLm2nOp5_qRs8tUv1wXy4zAb3dEf6hIj9kLm2nOp5qRs8tUv1w";

/** Chaves de mentira de cada tipo: o nome do tipo e o valor. */
const CADA: [string, string][] = [
  ["login do assistente (acesso)", "sk-ant" + "-oat01-" + MISTO],
  ["login do assistente (renovação)", "sk-ant" + "-ort01-" + MISTO],
  ["chave de API do assistente", "sk-ant" + "-api03-" + MISTO],
  ["chave de API do assistente", "sk-ant" + "-sid01-" + MISTO],
  ["chave da OpenAI ou parecida", "sk-" + "proj-" + MISTO],
  ["chave da OpenAI ou parecida", "sk-" + "svcacct-" + MISTO],
  ["chave da OpenAI ou parecida", "sk-" + "admin-" + MISTO],
  ["chave da OpenAI ou parecida", "sk-" + "or-v1-" + HEX + HEX.slice(0, 24)],
  ["chave da OpenAI ou parecida", "sk-" + HEX],
  ["chave do GitHub", "ghp" + "_" + LETRAS.slice(0, 36)],
  ["chave do GitHub", "ghs" + "_1234567_" + LETRAS],
  ["chave do GitHub", "github" + "_pat_" + LETRAS],
  ["chave do GitLab", "glpat" + "-" + MISTO.slice(0, 26)],
  ["chave do Supabase", "sbp" + "_" + HEX],
  ["chave do Supabase", "sb_" + "secret_" + MISTO.slice(0, 31)],
  ["sessão ou chave assinada (JWT)", jwt("service_role")],
  ["chave privada", "-----BEGIN " + "RSA PRIVATE KEY-----\n" + LETRAS],
  ["chave da AWS", "AKIA" + "ABCDEFGH12345678"],
  ["chave do Google", "AIza" + MISTO.slice(0, 35)],
  ["chave do Google", "ya29" + "." + MISTO],
  ["chave do Google", "1//0" + MISTO],
  ["chave do Google", "GOCSPX" + "-" + MISTO.slice(0, 28)],
  ["chave do Slack ou do Discord", "xoxb" + "-1234567890-" + LETRAS],
  ["chave do Slack ou do Discord", "hooks.slack.com" + "/services/T0123ABCD/B0123ABCD/" + LETRAS.slice(0, 24)],
  ["chave do Slack ou do Discord", "discord.com/api" + "/webhooks/123456789/" + MISTO],
  ["robô do Telegram", "123456789" + ":AA" + MISTO.slice(0, 33)],
  ["chave do npm", "npm" + "_" + LETRAS.slice(0, 36)],
  ["chave da Vercel ou da Cloudflare", "vcp" + "_" + LETRAS],
  ["chave da Vercel ou da Cloudflare", "cfat" + "_" + LETRAS],
  ["chave do Stripe", "sk_" + "live_" + LETRAS],
  ["chave do Stripe", "whsec" + "_" + LETRAS.slice(0, 32)],
  ["código ou chave do Reveza", "rvzc" + "_" + MISTO],
];

/** Onde um valor aparece num registro: solto, em variável, em JSON, em JSON dentro de texto, em endereço, em comando e no fim do arquivo. */
const ONDE: [string, (v: string) => string][] = [
  ["solto", (v) => linha(`o valor ${v} fim`)],
  ["variável", (v) => linha(`export X_TOKEN=${v}`)],
  ["entre aspas simples", (v) => linha(`x('${v}')`)],
  ["JSON", (v) => linha(`{"valor":"${v}","outro":1}`)],
  ["JSON dentro de texto", (v) => linha(`{"texto":"linha\\n${v}\\nfim \\"x\\""}`)],
  ["endereço", (v) => linha(`https://a.exemplo/x?t=${v}&u=1`)],
  ["endereço escapado", (v) => linha(`https://a.exemplo/x?t=%22${v}%22`)],
  ["cor de terminal", (v) => linha(`\u001b[32m${v}\u001b[0m`)],
  ["cor de terminal escapada no JSON", (v) => linha(`{"t":"\\u001b[1;32m${v}\\u001b[0m"}`)],
  ["sinal escapado no JSON", (v) => linha(`{"t":"x\\u003d${v}\\u0026y=1"}`)],
  ["cabeçalho", (v) => linha(`-H "Authorization: Bea` + `rer ${v}" -H "x: y"`)],
  ["fim da frase", (v) => linha(`é ${v}.`)],
  ["fim do arquivo", (v) => `é ${v}`],
];

const GIT = CADA.find(([x]) => x === "chave do GitHub")![1];

function pasta(): string {
  tmp ??= pastaTemporaria();
  fs.mkdirSync(tmp.c.logs, { recursive: true });
  return tmp.c.logs;
}
const gravar = (nome: string, texto: string | Buffer) => fs.writeFileSync(path.join(pasta(), nome), texto);
const linha = (x: string) => `2026-12-31 10:00:00 [info] ${x}\n`;

/** Nenhum pedaço de 8 letras do valor aparece no texto, nem o nome do arquivo, nem o id da sessão. */
function nadaDe(valor: string, texto: string) {
  for (let i = 0; i + 8 <= valor.length; i += 4) {
    const p = valor.slice(i, i + 8);
    if (/^[\w./+-]+$/.test(p)) assert.ok(!texto.includes(p), `apareceu um pedaço do valor: ${p}`);
  }
  assert.ok(!texto.includes(SESSAO) && !texto.includes("retomada-") && !texto.includes(".log"), "o nome do arquivo não sai");
}

describe("segredo nos registros: a busca", () => {
  for (const [tipo, valor] of CADA) {
    test(`acha ${tipo} (${valor.slice(0, 7)}...) onde quer que apareça, uma vez só, e o valor não sai`, async () => {
      for (const [onde, escrever] of ONDE) {
        gravar(`retomada-${SESSAO}.log`, linha("agente 1.2.3 com nuvem") + escrever(valor));
        const b = await procurarSegredo(pasta());
        assert.deepEqual(b.achados, [{ tipo, n: 1 }], onde);
        const c = await conferirRegistros(pasta());
        assert.equal(c.situacao, "aviso", onde);
        assert.match(c.detalhe, /^1 valor\(es\) com cara de segredo/);
        assert.ok(c.detalhe.includes(`1 ${tipo}`), c.detalhe);
        assert.match(c.fazer!, /primeiro troque o que vazou/);
        assert.equal(c.conserto, undefined, "nada automático: quem troca o login é a pessoa");
        nadaDe(valor, JSON.stringify([b, c]));
      }
    });
  }

  test("o que se conhece pelo nome do campo, e não pelo formato", async () => {
    const v = MISTO.slice(0, 40);
    const casos: [string, string][] = [
      ["robô do Telegram", `curl https://api.telegram.org/bot${CADA.find(([x]) => x === "robô do Telegram")![1]}/sendMessage`],
      ["senha dentro de um endereço", "postgres" + `://pessoa:${v}@banco.empresa.dev:5432/x`],
      ["senha dentro de um endereço", "redis" + `://:${v}@fila.empresa.dev`],
      ["código de login", `https://a.exemplo/volta?` + `code=${v}`],
      ["código de login", `abri 'https://a.exemplo/volta?x=1&` + `code=${v}'`],
      ["campo de token ou de chave", `REFRESH_` + `TOKEN=${v}`],
      ["campo de token ou de chave", `"refresh` + `Token": "${v}"`],
      ["campo de token ou de chave", `{"texto":"{\\"refresh_` + `token\\": \\"${v}\\"}"}`],
      ["campo de token ou de chave", `https://a.exemplo/#access_` + `token=${v}&x=1`],
      ["campo de token ou de chave", `client_` + `secret: ${v}`],
      ["campo de token ou de chave", `x-api-` + `key: ${v}`],
      ["campo de token ou de chave", `curl -H 'X-Auth-` + `Token: ${v}'`],
      ["senha dentro de um endereço", "postgres" + "://pessoa:Ab$9&x*(" + `${v}@banco.empresa.dev/x`],
      // a que começa como uma porta: só o parâmetro depois do & mostra que é porta
      ["senha dentro de um endereço", "postgres" + "://pessoa:2026&" + `${v}@banco.empresa.dev/x`],
      ["acesso num cabeçalho", `authorization: Bea` + `rer ${v}`],
      ["acesso num cabeçalho", `Authorization: Ba` + `sic ${v.replace(/[-_]/g, "x")}==`],
    ];
    for (const [tipo, texto] of casos) {
      gravar("agente.log", linha(texto));
      const b = await procurarSegredo(pasta());
      assert.deepEqual(b.achados, [{ tipo, n: 1 }], texto);
      nadaDe(v, JSON.stringify(await conferirRegistros(pasta())));
    }
  });

  test("em inglês, sem marca do assistente", async () => {
    usarIdioma("en");
    gravar("agente.log", CADA.map(([, v]) => linha(v)).join(""));
    const c = await conferirRegistros(pasta());
    assert.match(c.detalhe, new RegExp(`^${CADA.length} value\\(s\\) that look like a secret`));
    assert.match(c.fazer!, /first replace what leaked/);
    assert.doesNotMatch(JSON.stringify(c), /claude|anthropic/i);
    for (const [, v] of CADA) nadaDe(v, JSON.stringify(c));
  });

  test("o que só parece: função da nuvem, código curto, code=true, a chave pública, e-mail e id de sessão não acusam", async () => {
    gravar(
      "agente.log",
      [
        "rvz_soltar_trilhas_paradas_do_computador falhou",
        "sk-" + "curta e sk-ant" + "-oat01-...",
        "https://a.exemplo/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e",
        "apikey " + jwt("anon"),
        "authorization: Bea" + "rer " + jwt("anon"),
        '"api_key": "sb_' + 'publishable_' + LETRAS + '"',
        '"refresh' + 'Token": "(guardado)"',
        "pessoa@empresa.exemplo entrou; sessão " + SESSAO,
        "https://projeto.supabase.exemplo/rest/v1/rpc/agente_ola respondeu 429",
        "bearer ausente",
        "commit aa2f99f0c1d2e3f405162738495a6b7c8d9e0f10",
        "task-" + HEX + " e risk-" + LETRAS,
        // endereço do próprio computador e de documentação
        "postgresql" + "://postgres:postgres@127.0.0.1:54322/postgres",
        "postgresql" + "://admin:Abc123456@localhost:5432/db",
        "postgres" + "://usuario:password@host:5432/db e mysql" + "://user:your_password_here@db.empresa.dev/x",
        "http" + "://localhost:3000?email=pessoa@empresa.exemplo",
        "AKIA" + "IOSFODNN7EXAMPLE",
        // o nome de uma variável, o caminho de um arquivo e uma data não são a chave
        "apiKey: process.env.MINHA_CHAVE_DE_API_NUMERO_2",
        "client_secret = ./segredos/2026/12/cliente-de-teste-1.json",
        "access_token: COLOQUE_AQUI_O_TOKEN_DA_SUA_CONTA",
        "accessTokenExpiresAt: 1767225600000",
        "bearer token authentication is required for this endpoint",
        // a senha que é uma variável ou está escondida
        "postgres" + "://pessoa:$DB_PASSWORD@banco.empresa.dev/x e redis" + "://pessoa:$(cat senha.txt)@fila.empresa.dev",
        "postgres" + "://pessoa:********@banco.empresa.dev/x",
        "redis" + "://convidado:convidado@fila.empresa.dev",
        "http" + "://portal.interno:3000&email=pessoa@empresa.dev",
        // o nome de uma sessão, o valor de exemplo, o caminho sem ponto na frente e o endereço de uma página
        '"sessionKey":"agent-' + SESSAO + '"',
        "authorization: Bea" + "rer 00000000-0000-0000-0000-000000000000",
        "api_key: src/config/ambientes/producao-2026.json",
        "https://loja.exemplo/sk" + "-camiseta_polo_masculina_azul_tamanho_g_2026",
      ].map(linha).join(""),
    );
    const c = await conferirRegistros(pasta());
    assert.equal(c.situacao, "ok", c.detalhe);
    assert.match(c.detalhe, /^nenhum segredo nos registros/);
    assert.equal(c.fazer, undefined);
  });

  test("o mesmo valor mil vezes, em dois arquivos e em dois formatos, conta um; valores diferentes contam cada um", async () => {
    const acesso = CADA[0]![1];
    gravar("agente.log", linha("o acesso " + acesso).repeat(1000) + linha('"access' + 'Token": "' + acesso + '"'));
    gravar("agente.log.1", linha("Bea" + "rer " + acesso));
    assert.deepEqual((await procurarSegredo(pasta())).achados, [{ tipo: "login do assistente (acesso)", n: 1 }]);
    gravar("agente.log.1", linha("o acesso " + acesso + "Z") + linha("git " + GIT));
    assert.deepEqual((await procurarSegredo(pasta())).achados, [{ tipo: "login do assistente (acesso)", n: 2 }, { tipo: "chave do GitHub", n: 1 }]);
  });

  test("o valor na divisa de dois pedaços lidos conta um só, em qualquer ponto do corte", async () => {
    const acesso = CADA[0]![1];
    const divisa = 256 * 1024;
    for (const recuo of [1, 10, 30, acesso.length - 1, acesso.length, acesso.length + 1]) {
      for (const enchimento of ["x".repeat(99) + "\n", "palavra "]) {
        const antes = enchimento.repeat(Math.ceil(divisa / enchimento.length)).slice(0, divisa - recuo - 1) + " ";
        gravar("agente.log", antes + acesso + " " + enchimento.repeat(3000));
        assert.deepEqual((await procurarSegredo(pasta())).achados, [{ tipo: "login do assistente (acesso)", n: 1 }], `recuo ${recuo}`);
      }
    }
  });

  test("a chave privada cortada na divisa, com o começo numa parte e o corpo na outra", async () => {
    const pem = CADA.find(([x]) => x === "chave privada")![1];
    const divisa = 256 * 1024;
    const antes = ("x".repeat(99) + "\n").repeat(Math.ceil(divisa / 100)).slice(0, divisa - 33) + "\n";
    gravar("agente.log", antes + pem + "\n" + "y\n".repeat(5000));
    assert.deepEqual((await procurarSegredo(pasta())).achados, [{ tipo: "chave privada", n: 1 }]);
  });

  test("texto em UTF-16, como o PowerShell grava", async () => {
    gravar("servico.log", Buffer.from("\ufeff" + linha("o acesso " + CADA[0]![1]), "utf16le"));
    assert.deepEqual((await procurarSegredo(pasta())).achados, [{ tipo: "login do assistente (acesso)", n: 1 }]);
  });

  test("registro maior que o teto: lê o fim, que é o mais novo, e diz quanto ficou de fora", async () => {
    const MB = 1024 ** 2;
    const enche = (x: string, n: number) => x.repeat(Math.ceil(n / x.length)).slice(0, n);
    gravar("agente.log", linha("o acesso " + CADA[0]![1]) + enche("x".repeat(99) + "\n", 3 * MB) + linha("git " + GIT));
    const b = await procurarSegredo(pasta(), { tetoBytes: MB });
    assert.deepEqual(b.achados, [{ tipo: "chave do GitHub", n: 1 }]);
    assert.equal(b.bytes, MB);
    assert.ok(b.deFora > 2 * MB);
    // o mais novo primeiro: o velho nem abre
    gravar("velho.log", linha("npm " + CADA.find(([x]) => x === "chave do npm")![1]));
    fs.utimesSync(path.join(pasta(), "velho.log"), 1000, 1000);
    let c = await conferirRegistros(pasta(), { tetoBytes: MB });
    assert.match(c.detalhe, /1 chave do GitHub \(1 arquivo\(s\), 1,0 MB; 2,0 MB mais antigos ficaram de fora\)/);
    // sem achado no que leu, mas sem ter lido tudo: não é "nenhum segredo"
    gravar("agente.log", enche("x".repeat(99) + "\n", 3 * MB));
    c = await conferirRegistros(pasta(), { tetoBytes: MB });
    assert.equal(c.situacao, "aviso", "o aviso de antes não some porque um registro novo encheu o teto");
    assert.match(c.detalhe, /^não li todos os registros deste computador; no que li não há segredo \(1 arquivo/);
    assert.match(c.fazer!, /apague os registros antigos/);
    gravar("agente.log", linha("o acesso " + CADA[0]![1]) + linha("git " + GIT));
    assert.equal((await procurarSegredo(pasta())).achados.length, 3, "sem o teto, acha os três");
  });

  test("passou do prazo: para, diz o que faltou e fica com o que já achou", async () => {
    gravar("agente.log", linha("o acesso " + CADA[0]![1]) + ("x".repeat(99) + "\n").repeat(20_000));
    let ms = 0;
    const b = await procurarSegredo(pasta(), { prazoMs: 10, agoraMs: () => ms, respirar: async () => void (ms += 6) });
    assert.deepEqual(b.achados, [{ tipo: "login do assistente (acesso)", n: 1 }]);
    assert.equal(b.bytes, 2 * 256 * 1024);
    assert.equal(b.deFora + b.bytes, fs.statSync(path.join(pasta(), "agente.log")).size);
    // o prazo que acabou antes do primeiro arquivo não é "ainda não há registros"
    ms = 0;
    const c = await conferirRegistros(pasta(), { prazoMs: 10, agoraMs: () => (ms += 11) });
    assert.equal(c.situacao, "aviso");
    assert.match(c.detalhe, /não li todos os registros.*0 arquivo\(s\), 0,0 MB; 1,9 MB mais antigos ficaram de fora/);
  });

  test("solta o processo entre os pedaços: o agente responde às sessões durante a busca", async () => {
    gravar("agente.log", "x".repeat(3 * 1024 ** 2));
    let voltas = 0;
    const b = await procurarSegredo(pasta(), { respirar: async () => void voltas++ });
    assert.equal(voltas, 12);
    assert.equal(b.bytes, 3 * 1024 ** 2);
  });

  test("um texto estranho não prende o agente: o pior caso de cada padrão custa pouco por pedaço", async () => {
    // tempo de processador, e não de relógio: o computador que roda os testes pode estar cheio
    const custo = async (x: string) => {
      gravar("agente.log", x.repeat(Math.ceil((512 * 1024) / x.length)));
      let menor = Infinity;
      for (let i = 0; i < 3; i++) {
        const antes = process.cpuUsage();
        await procurarSegredo(pasta());
        const u = process.cpuUsage(antes);
        menor = Math.min(menor, (u.user + u.system) / 1000);
      }
      return menor;
    };
    const pior = [
      "-eyJ", "eyJ-", "eyJ" + "a".repeat(12) + ".", ".eyJ" + "a".repeat(12), "eyJ" + "a".repeat(4000) + ".eyJ" + "a".repeat(8000) + "!", "-----BEGIN ", "-----BEGIN A PRIVATE KEY-----",
      "sk-", "-sk-", " sk-ant-", "rvz_-", " rvz_" + "a".repeat(210), "a://bb:", "abcdefghijklm://" + "b".repeat(60) + ":" + "c".repeat(400) + " ", "bearer ", "bearer " + "a".repeat(210) + " ",
      "1", "1:AA", "AKIA", "%", "%22", "\\\\n", "https://aa:" + "b".repeat(5), "access_token= ", "api_key" + " ".repeat(8), "?code=" + "a".repeat(210), "discord.com/api/webhooks/1",
      "[0m", "[1;1;1;1;1;1", "\\u003", "\\u003dsk-", "redis" + "://$&*(:$&*($&*(", "api-key: a/", "bearer aaaaaaaa",
      // o valor que só o último teste do filtro recusa: o do caminho de arquivo olha o texto inteiro antes, em cada repetição
      "api_key=a1b2c3" + "/".repeat(7900) + "process.env1 ", "api_key=a1b2c3" + "/a.".repeat(2600) + "process.env1 ", "api_key=a1b2c3/" + "a.".repeat(3900) + "process.env1 ",
    ];
    for (const x of pior) {
      const ms = await custo(x);
      assert.ok(ms < 400, `${JSON.stringify(x.slice(0, 20))}: ${Math.round(ms)} ms de processador em 512 KB`);
    }
  });

  test("o registro que encolhe no meio da leitura: o que não se leu fica em aviso, e o valor no fim do que se leu conta", async () => {
    const arq = path.join(pasta(), "agente.log");
    const cheio = (linha("nada aqui").repeat(20_000)).slice(0, 256 * 1024 - GIT.length - 1) + " " + GIT;
    assert.equal(cheio.length, 256 * 1024);
    fs.writeFileSync(arq, cheio + "x".repeat(400_000));
    let vez = 0;
    const o = { respirar: async () => { if (vez++ === 0) fs.truncateSync(arq, 256 * 1024); } };
    const b = await procurarSegredo(pasta(), o);
    assert.equal(b.deFora, 400_000);
    assert.deepEqual(b.achados, [{ tipo: "chave do GitHub", n: 1 }]);
    fs.writeFileSync(arq, linha("nada aqui").repeat(20_000));
    vez = 0;
    const c = await conferirRegistros(pasta(), o);
    assert.equal(c.situacao, "aviso");
    assert.match(c.detalhe, /^não li todos os registros/);
  });

  test("sem a pasta: ainda não há registros; pasta vazia também", async () => {
    tmp = pastaTemporaria();
    const c = await conferirRegistros(path.join(tmp.dir, "nao-existe"));
    assert.equal(c.situacao, "ok");
    assert.match(c.detalhe, /ainda não há registros/);
    assert.match((await conferirRegistros(pasta())).detalhe, /ainda não há registros/);
  });

  test("não segue atalho nem entra em pasta; o arquivo que não abre é contado sem o nome", async (ctx) => {
    tmp = pastaTemporaria();
    const fora = path.join(tmp.dir, "fora.txt");
    fs.writeFileSync(fora, linha("o acesso " + CADA[0]![1]));
    gravar("agente.log", linha("tudo certo"));
    fs.mkdirSync(path.join(pasta(), "dentro"));
    try {
      fs.symlinkSync(fora, path.join(pasta(), "atalho.log"));
    } catch {
      // Windows sem permissão de criar atalho
    }
    assert.equal((await conferirRegistros(pasta())).situacao, "ok");
    const abrir = fs.promises.open;
    gravar(`retomada-${SESSAO}.log`, linha("x"));
    ctx.mock.method(fs.promises, "open", async (p: fs.PathLike, ...r: []) => {
      if (String(p).includes(SESSAO)) throw Object.assign(new Error(`EACCES: permission denied, open '${String(p)}'`), { code: "EACCES" });
      return abrir(p, ...r);
    });
    const c = await conferirRegistros(pasta());
    assert.equal(c.situacao, "aviso");
    assert.match(c.detalhe, /não li todos.*1 arquivo\(s\) não abriram/);
    nadaDe("permission denied, open", JSON.stringify(c));
  });

  test("nenhum abriu, ou a pasta não se lê: aviso, sem a mensagem do sistema", async (ctx) => {
    gravar(`retomada-${SESSAO}.log`, linha("x"));
    const erro = Object.assign(new Error(`EACCES: '${path.join(pasta(), SESSAO)}'`), { code: "EACCES" });
    const m1 = ctx.mock.method(fs.promises, "open", async () => { throw erro; });
    let c = await conferirRegistros(pasta());
    assert.deepEqual(c, registrosQuebraram());
    assert.equal(c.situacao, "aviso");
    m1.mock.restore();
    ctx.mock.method(fs.promises, "readdir", async () => { throw erro; });
    c = await conferirRegistros(pasta());
    assert.deepEqual(c, registrosQuebraram());
    assert.doesNotMatch(JSON.stringify(c), /EACCES/);
    nadaDe("EACCES", JSON.stringify(c));
  });

  test("o registro que saiu da pasta no meio não é falha", async (ctx) => {
    gravar("agente.log", linha("x"));
    ctx.mock.method(fs.promises, "open", async () => { throw Object.assign(new Error("x"), { code: "ENOENT" }); });
    const b = await procurarSegredo(pasta());
    assert.equal(b.naoAbriram, 0);
    assert.equal((await conferirRegistros(pasta())).situacao, "ok");
  });
});

describe("segredo nos registros: o doctor e o agente", () => {
  const conferencia = (situacao: "ok" | "aviso"): Conferencia => ({ id: "registros", nome: "Registros", situacao, detalhe: `d ${situacao}` });

  function deps(extra: Partial<DepsDoctor> = {}): DepsDoctor {
    tmp ??= pastaTemporaria();
    return {
      c: tmp.c, cred: new CredenciaisFalsas(), guarda: new GuardaFalsa(), cli: new CliFalsa(), api: new ApiFalsa(),
      statusServico: async () => ({ instalado: true, rodando: true, detalhe: "rodando" }), ponte: async () => null,
      nuvemConfigurada: async () => null, horaNuvem: async () => null, agora: () => T0, sistema: "macos", ...extra,
    };
  }

  test("a conferência entra no doctor; sem busca ainda, não aparece; a que estoura vira aviso sem a mensagem", async () => {
    const acha = async (d: DepsDoctor) => (await doctor(d)).find((x) => x.id === "registros");
    assert.equal(await acha(deps()), undefined);
    assert.equal(await acha(deps({ registros: async () => null })), undefined);
    assert.deepEqual(await acha(deps({ registros: async () => conferencia("aviso") })), conferencia("aviso"));
    assert.deepEqual(await acha(deps({ registros: async () => { throw new Error("/casa/segredo"); } })), registrosQuebraram());
  });

  test("uma vez por dia, também sem momento calmo; com achado, de hora em hora; nunca dois ao mesmo tempo", async () => {
    let n = 0;
    let situacao: "ok" | "aviso" = "ok";
    m = await montar({ registros: async () => { n++; return conferencia(situacao); } });
    const a = m.agente;
    a.momentoCalmo = () => false;
    const passar = async (s: number) => {
      m!.relogio.t += s;
      a.talvezConferirRegistros();
      a.talvezConferirRegistros();
      await a.esperar();
    };
    await passar(0);
    assert.equal(n, 0, "o agente acabou de subir: espera 2 minutos");
    await passar(120);
    assert.equal(n, 1);
    assert.deepEqual(a.ultimosRegistros(), conferencia("ok"));
    await passar(PROCURAR_S - 1);
    assert.equal(n, 1, "não repete no mesmo dia");
    situacao = "aviso";
    await passar(1);
    assert.equal(n, 2);
    assert.ok(m.log.linhas.some((l) => l.includes("registros: d aviso")), "o achado vai ao registro, só com o que a conferência diz");
    await passar(PROCURAR_COM_ACHADO_S - 1);
    assert.equal(n, 2);
    situacao = "ok";
    await passar(1);
    assert.equal(n, 3, "com achado, procura de novo em 1 h: quem limpou não espera um dia");
    await passar(PROCURAR_COM_ACHADO_S);
    assert.equal(n, 3);
  });

  test("o ciclo é quem chama, sem nuvem também; a hora guardada no futuro (relógio que voltou) não prende a busca", async () => {
    let n = 0;
    m = await montar({ registros: async () => { n++; return conferencia("ok"); } });
    m.relogio.t += 200;
    await m.agente.ciclo();
    await m.agente.esperar();
    assert.equal(n, 1);
    m.agente.estado.registrosEm = m.relogio.t + 90 * 24 * 3600;
    await m.agente.ciclo();
    await m.agente.esperar();
    assert.equal(n, 2);
    assert.equal(m.agente.estado.registrosEm, m.relogio.t);
    // o relógio acertado para trás com o agente de pé: a hora em que ele subiu também ficou no futuro
    m.relogio.t -= 90 * 24 * 3600;
    await m.agente.ciclo();
    await m.agente.esperar();
    assert.equal(n, 3);
  });

  test("reveza doctor procura agora; --so-ver só lê o que o agente achou, sem procurar", async () => {
    gravar("agente.log", linha("o acesso " + CADA[0]![1]));
    const pelaLinha = async (...extra: string[]) => {
      const saidas: string[] = [];
      const guarda = new GuardaFalsa();
      await executarCli(["doctor", "--json", ...extra], {
        c: tmp!.c, sistema: "macos", exec: new ExecutorFalso(), relogio: new RelogioFalso(), saida: (x: string) => saidas.push(x), erro: () => undefined,
        perguntar: async () => "", env: { REVEZA_PORTA: "1" }, script: "/app/cli.js",
        fabricas: { cred: () => new CredenciaisFalsas(), guarda: async () => guarda, api: () => new ApiFalsa(), cli: () => new CliFalsa(), nuvem: async () => null },
      } as unknown as Ambiente);
      const texto = saidas.join("\n");
      assert.ok(!texto.includes(CADA[0]![1].slice(0, 20)));
      const c = (JSON.parse(texto) as Conferencia[]).find((x) => x.id === "registros");
      nadaDe(CADA[0]![1], JSON.stringify(c ?? null));
      return c;
    };
    assert.equal(await pelaLinha("--so-ver"), undefined, "o agente ainda não procurou");
    const estado = carregarEstado(tmp!.c.estado);
    estado.registrosUltimo = conferencia("ok");
    fs.writeFileSync(tmp!.c.estado, JSON.stringify(estado));
    assert.deepEqual(await pelaLinha("--so-ver"), conferencia("ok"));
    assert.match((await pelaLinha())!.detalhe, /^1 valor\(es\) com cara de segredo/);
  });

  test("não começa no meio de uma atualização", async () => {
    let n = 0;
    m = await montar({ registros: async () => { n++; return conferencia("ok"); } });
    m.relogio.t += 200;
    const antes = m.agente.atualizacaoPendente.bind(m.agente);
    m.agente.atualizacaoPendente = () => ({ para: "9.9.9" }) as unknown as ReturnType<typeof antes>;
    m.agente.talvezConferirRegistros();
    await m.agente.esperar();
    assert.equal(n, 0);
    m.agente.atualizacaoPendente = antes;
    m.agente.talvezConferirRegistros();
    await m.agente.esperar();
    assert.equal(n, 1);
  });

  test("o resultado sobrevive ao reinício, a busca que estoura vira aviso, e sem ela nada roda", async () => {
    m = await montar({ registros: async () => { throw new Error("/casa/segredo"); } });
    m.relogio.t += 200;
    m.agente.talvezConferirRegistros();
    await m.agente.esperar();
    assert.deepEqual(m.agente.estado.registrosUltimo, registrosQuebraram());
    assert.equal(m.agente.estado.registrosEm, m.relogio.t);
    assert.doesNotMatch(fs.readFileSync(m.c.estado, "utf8"), /casa\/segredo/);
    m.limpar();
    m = await montar();
    m.relogio.t += 200;
    m.agente.talvezConferirRegistros();
    await m.agente.esperar();
    assert.equal(m.agente.ultimosRegistros(), null);
  });

  test("o pedido à mão do painel (Rodar agora e Corrigir) procura na hora, e espera a que já estiver rodando", async () => {
    let n = 0;
    let soltar: () => void = () => undefined;
    const ordem: string[] = [];
    m = await montar({
      registros: () => { n++; return new Promise((ok) => (soltar = () => { ordem.push("busca"); ok(conferencia("aviso")); })); },
      diagnostico: async () => { ordem.push("diagnostico"); return { registros: m!.agente.ultimosRegistros() }; },
      consertar: async () => { ordem.push("conserto"); return { diagnostico: {}, resumo: "nada" }; },
    });
    const a = m.agente;
    m.relogio.t += 200;
    a.talvezConferirRegistros();
    const r1 = a.executar({ id: 1, acao: "diagnostico", corpo: {} });
    const r2 = a.executar({ id: 2, acao: "diagnostico", corpo: { corrigir: true } });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(ordem, []);
    soltar();
    const x = await r1;
    await r2;
    assert.equal(n, 1);
    assert.equal(ordem[0], "busca");
    assert.deepEqual((x.corpo as { diagnostico: unknown }).diagnostico, { registros: conferencia("aviso") });
    const r3 = a.executar({ id: 3, acao: "diagnostico", corpo: {} });
    await new Promise((r) => setImmediate(r));
    soltar();
    await r3;
    assert.equal(n, 2, "à mão, procura de novo no mesmo dia");
  });

  test("a busca que demora não segura o pedido do painel: em 5 s ele segue com o resultado de antes, e a busca termina depois", async () => {
    let soltar: () => void = () => undefined;
    let consertou = 0;
    m = await montar({
      registros: () => new Promise((ok) => (soltar = () => ok(conferencia("aviso")))),
      diagnostico: async () => ({ registros: m!.agente.ultimosRegistros() }),
      consertar: async () => { consertou++; return { diagnostico: {}, resumo: "nada" }; },
    });
    const r = m.agente.executar({ id: 1, acao: "diagnostico", corpo: { corrigir: true } });
    await m.relogio.avancar(REGISTROS_ESPERA_MS - 1);
    assert.equal(consertou, 0);
    await m.relogio.avancar(1);
    assert.equal((await r).status, 200);
    assert.equal(consertou, 1);
    soltar();
    await m.agente.esperar();
    assert.deepEqual(m.agente.ultimosRegistros(), conferencia("aviso"));
  });
});
