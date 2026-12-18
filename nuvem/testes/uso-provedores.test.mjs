// 0073 e 0074 (0.30.0): o uso dos outros assistentes (OpenAI pelo Codex, Gemini pelo Antigravity) numa tabela própria,
// e o uso do período inteiro numa chamada só para o painel (antes: uma página de 1.000 linhas por vez, 32 páginas em
// 90 dias, cada uma com a regra de membro linha a linha, perto do limite de 8 s do papel do painel).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { banco } from "./apoio.mjs";

const FUNCOES = readFileSync(new URL("../migracoes/0074_uso_provedores_funcoes.sql", import.meta.url), "utf8");
const TABELA = readFileSync(new URL("../migracoes/0073_uso_provedores.sql", import.meta.url), "utf8");
const agora = Date.now();
const hora = (h = 1) => new Date(Math.floor((agora - h * 3_600_000) / 3_600_000) * 3_600_000).toISOString();
const LINHA = { hora: hora(), provedor: "openai", projeto: "proj", pasta: "~/Code/proj", modelo: "gpt-6.1-terra",
  respostas: 3, entrada: 10, saida: 20, cache_escrita: 0, cache_leitura: 40, usd: 0.5 };

test("0073 não é reaplicável e 0074 é (só funções), e 0074 roda duas vezes sem erro", async () => {
  assert.match(TABELA, /^-- reaplicável: não/m);
  assert.match(FUNCOES, /^-- reaplicável: sim/m);
  const b = await banco();
  await b.db.exec(FUNCOES);
  await b.db.exec(FUNCOES);
});

test("o computador grava o uso de outro provedor; o reenvio troca o número (não soma)", async () => {
  const b = await banco();
  const pc = await b.computador();
  const r = await b.rpc(pc, "agente_relatar_uso_provedores", { p_linhas: [LINHA] });
  assert.equal(r.ok, true);
  await b.rpc(pc, "agente_relatar_uso_provedores", { p_linhas: [{ ...LINHA, respostas: 5, entrada: 11 }] });
  const linhas = await b.sql("select provedor, modelo, respostas, entrada::int, computador_id = $1 as meu from public.uso_provedores",
    [pc.pc]);
  assert.deepEqual(linhas, [{ provedor: "openai", modelo: "gpt-6.1-terra", respostas: 5, entrada: 11, meu: true }]);
});

test("lote com a mesma chave duas vezes soma, sem derrubar o lote", async () => {
  const b = await banco();
  const pc = await b.computador();
  const r = await b.rpc(pc, "agente_relatar_uso_provedores", {
    p_linhas: [LINHA, { ...LINHA, respostas: 2 }, { ...LINHA, provedor: "gemini", modelo: "gemini-4-hydrogen" }],
  });
  assert.equal(r.ok, true);
  const linhas = await b.sql("select provedor, respostas from public.uso_provedores order by provedor");
  assert.deepEqual(linhas, [{ provedor: "gemini", respostas: 3 }, { provedor: "openai", respostas: 5 }]);
});

test("claude, provedor estranho e hora fora da janela não entram (o claude vai pela tabela de sempre)", async () => {
  const b = await banco();
  const pc = await b.computador();
  await b.rpc(pc, "agente_relatar_uso_provedores", {
    p_linhas: [
      { ...LINHA, provedor: "claude" },
      { ...LINHA, provedor: "Open AI; drop" },
      { ...LINHA, hora: new Date(agora - 401 * 86_400_000).toISOString() },
      { ...LINHA, hora: new Date(agora + 3 * 3_600_000).toISOString() },
      { ...LINHA, entrada: -5 },
    ],
  });
  assert.deepEqual(await b.sql("select count(*)::int n from public.uso_provedores"), [{ n: 0 }]);
});

test("lote grande demais é recusado; quem não é computador não grava", async () => {
  const b = await banco();
  const pc = await b.computador();
  await assert.rejects(b.rpc(pc, "agente_relatar_uso_provedores", { p_linhas: Array(1001).fill(LINHA) }), /linhas inválidas/);
  const leitor = { id: await b.usuario("admin", "a@exemplo.com"), aal: "aal2" };
  await assert.rejects(b.rpc(leitor, "agente_relatar_uso_provedores", { p_linhas: [LINHA] }));
});

test("só membro lê a tabela nova; a leitura direta nunca grava", async () => {
  const b = await banco();
  const pc = await b.computador();
  await b.rpc(pc, "agente_relatar_uso_provedores", { p_linhas: [LINHA] });
  const leitor = { id: await b.usuario("leitura", "l@exemplo.com"), aal: "aal2" };
  const estranho = { id: await b.usuario(null, "x@exemplo.com"), aal: "aal2" };
  assert.equal((await b.como(leitor, "select count(*)::int n from public.uso_provedores"))[0].n, 1);
  assert.equal((await b.como(estranho, "select count(*)::int n from public.uso_provedores"))[0].n, 0);
  await assert.rejects(b.como("anon", "select count(*) from public.uso_provedores"));
  await assert.rejects(b.como(leitor, "delete from public.uso_provedores"));
});

test("a regra de membro roda uma vez por consulta (initplan) no uso, nas sessões e na tabela nova", async () => {
  const b = await banco();
  const regras = await b.sql(`select tablename, qual from pg_policies where policyname = 'membro_le'
    and tablename in ('uso_tokens', 'sessoes', 'uso_provedores') order by tablename`);
  assert.equal(regras.length, 3);
  for (const r of regras) assert.match(r.qual, /SELECT rvz_eh_membro\(\)/i, `${r.tablename}: ${r.qual}`);
});

test("painel_uso devolve o Claude e os outros provedores do período, numa chamada só", async () => {
  const b = await banco();
  const pc = await b.computador();
  const a = await b.conta(pc, "a@exemplo.com");
  await b.rpc(pc, "agente_relatar_tokens", { p_linhas: [{ hora: hora(2), conta_id: a, projeto: "proj", pasta: "", modelo: "claude-opus-5-5",
    respostas: 4, entrada: 1, saida: 2, cache_escrita: 3, cache_leitura: 4, usd: 1.25, agentes: 1 }] });
  await b.rpc(pc, "agente_relatar_uso_provedores", { p_linhas: [LINHA, { ...LINHA, hora: hora(30 * 24), modelo: "velho" }] });
  const admin = { id: await b.usuario("admin", "a@exemplo.com"), aal: "aal2" };
  const r = await b.rpc(admin, "painel_uso", { p_de: new Date(agora - 7 * 86_400_000).toISOString(), p_ate: new Date(agora + 86_400_000).toISOString() });
  assert.equal(r.versao, 1);
  assert.deepEqual(r.colunas, ["hora", "conta_id", "computador_id", "projeto", "pasta", "modelo", "respostas", "entrada",
    "saida", "cache_escrita", "cache_leitura", "usd", "agentes", "provedor"]);
  const linhas = r.linhas.map((l) => Object.fromEntries(r.colunas.map((c, i) => [c, l[i]])));
  linhas.sort((x, y) => x.provedor.localeCompare(y.provedor));
  assert.equal(linhas.length, 2, "a linha de 30 dias atrás fica fora do período");
  assert.equal(linhas[0].provedor, "claude");
  assert.equal(linhas[0].conta_id, a);
  assert.equal(Number(linhas[0].usd), 1.25);
  assert.equal(linhas[0].agentes, 1);
  assert.equal(linhas[1].provedor, "openai");
  assert.equal(linhas[1].conta_id, null);
  assert.equal(linhas[1].modelo, "gpt-6.1-terra");
  assert.equal(Number(linhas[1].cache_leitura), 40);
  assert.equal(new Date(linhas[1].hora).toISOString(), LINHA.hora);
});

test("painel_uso: quem não é membro é recusado; período acima de 400 dias, também", async () => {
  const b = await banco();
  const estranho = { id: await b.usuario(null, "x@exemplo.com"), aal: "aal2" };
  const periodo = { p_de: new Date(agora - 86_400_000).toISOString(), p_ate: new Date(agora).toISOString() };
  await assert.rejects(b.rpc(estranho, "painel_uso", periodo), /sem permissão/);
  await assert.rejects(b.rpc("anon", "painel_uso", periodo));
  const leitor = { id: await b.usuario("leitura", "l@exemplo.com"), aal: "aal1" };
  await assert.rejects(b.rpc(leitor, "painel_uso", { p_de: new Date(agora - 401 * 86_400_000).toISOString(), p_ate: periodo.p_ate }),
    /período/);
  const r = await b.rpc(leitor, "painel_uso", periodo);
  assert.deepEqual(r.linhas, []);
});

test("apagar o computador apaga o uso dele dos outros provedores", async () => {
  const b = await banco();
  const pc = await b.computador();
  await b.rpc(pc, "agente_relatar_uso_provedores", { p_linhas: [LINHA] });
  await b.sql("delete from public.computadores where id = $1", [pc.pc]);
  assert.deepEqual(await b.sql("select count(*)::int n from public.uso_provedores"), [{ n: 0 }]);
});
