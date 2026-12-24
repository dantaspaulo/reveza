// 0.33.0: a conferência da instalação e a configuração dos alertas falam com a internet sem prazo próprio. Um endereço que
// aceita a conexão e não responde as deixava paradas por 5 minutos (o prazo do Node), sem dizer nada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { acharChatTelegram, testar } from "../lib/alertas.mjs";
import { dnsPronto } from "../lib/dominio.mjs";
import { buscar, PRAZO_REDE_MS } from "../lib/rede.mjs";

/** Um servidor que aceita a conexão e nunca responde (`mudo`), ou que manda o começo da resposta e para (`metade`). */
async function servidor(jeito, usar) {
  const s = http.createServer((req, res) => {
    if (jeito === "metade") {
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"ok":');
    }
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  try {
    await usar(`http://127.0.0.1:${s.address().port}/`);
  } finally {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
}

test("o pedido tem prazo do começo ao fim da resposta", { timeout: 10_000 }, async () => {
  await servidor("mudo", async (url) => {
    const de = Date.now();
    await assert.rejects(buscar(url, {}, { prazoMs: 150 }), { name: "TimeoutError" });
    assert.ok(Date.now() - de < 5000);
  });
  await servidor("metade", async (url) => {
    const r = await buscar(url, {}, { prazoMs: 300 });
    assert.equal(r.status, 200);
    await assert.rejects(r.json(), { name: "TimeoutError" });
  });
  assert.ok(PRAZO_REDE_MS >= 10_000 && PRAZO_REDE_MS <= 30_000);
});

test("alertas e domínio passam o prazo ao pedido e dizem que não houve resposta", async () => {
  const vistos = [];
  const estourou = async (url, opcoes) => {
    vistos.push([String(url), opcoes?.signal instanceof AbortSignal]);
    throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  };
  const op = { fetch: estourou };
  for (const [canal, destino] of [["telegram", { chat_id: "1" }], ["email", { de: "a@exemplo.com", para: "b@exemplo.com" }], ["webhook", { url: "https://exemplo.com/x" }]]) {
    assert.deepEqual(await testar(canal, destino, "s", op), { ok: false, erro: "sem resposta do outro lado" }, canal);
  }
  await assert.rejects(acharChatTelegram("123456:" + "A".repeat(35), op));
  assert.equal(await dnsPronto("contas.exemplo.com", { tipo: "CNAME", valor: "x" }, op), false);
  assert.equal(vistos.length, 5);
  for (const [url, comPrazo] of vistos) assert.equal(comPrazo, true, url);
});

test("nenhum pedido do instalador sai sem prazo", () => {
  // a publicação do painel (vercel.mjs) manda arquivos, que numa rede lenta demoram: segue com o prazo do Node
  const liberados = new Set(["lib/rede.mjs", "lib/vercel.mjs"]);
  const base = new URL("../", import.meta.url);
  const arquivos = ["", "lib/"].flatMap((p) => readdirSync(new URL(p || ".", base)).filter((n) => n.endsWith(".mjs")).map((n) => p + n));
  assert.ok(arquivos.includes("instalar.mjs") && arquivos.includes("lib/alertas.mjs"));
  const soltos = arquivos
    .filter((a) => !liberados.has(a))
    .flatMap((a) => readFileSync(new URL(a, base), "utf8").split("\n").map((l, i) => [`${a}:${i + 1}`, l]))
    .filter(([, l]) => /\bfetch\(|\bawait f\(/.test(l) && !/^\s*(\/\/|\*)/.test(l))
    .map(([onde]) => onde);
  assert.deepEqual(soltos, []);
});
