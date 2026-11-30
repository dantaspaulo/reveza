// O mod nas sessões (instalarMod): o plugin vai pelo marketplace da pasta do programa. Desde a 0.24.0 (item 19) a
// pessoa pode ter adicionado antes o marketplace do GitHub com o mesmo nome (para a habilidade de instalar conversando):
// aí o instalador usa o marketplace que já existe, sem tirá-lo. Um `claude` de mentira no PATH responde como o de verdade
// respondeu em 30/11/2026 (2.1.332, numa configuração temporária).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { instalarMod } from "../lib/programa.mjs";

const NOME_TOMADO =
  '{"command":"install","outcome":"failed","plugin":"reveza","scope":"user","message":"Marketplace \\"reveza\\" is already added from a different source (github:dantaspaulo/reveza). To use this source instead, remove that marketplace first with /plugin marketplace remove reveza.","failureCode":"name_taken"}';

/** Um `claude` de mentira: anota cada chamada e responde pelo roteiro (padrão dos argumentos -> [código, saída]). */
function claudeFalso(roteiro) {
  const d = mkdtempSync(path.join(os.tmpdir(), "rvz-mod-"));
  const log = path.join(d, "chamadas");
  const casos = roteiro.map(([padrao, codigo, saida]) => `  *"${padrao}"*) printf '%s\\n' '${saida.replaceAll("'", "'\\''")}'; exit ${codigo};;`).join("\n");
  writeFileSync(
    path.join(d, "claude"),
    `#!/bin/sh\necho "$*" >> "${log}"\ncase "$*" in\n${casos}\n  *) exit 0;;\nesac\n`,
    { mode: 0o755 },
  );
  const env = { PATH: `${d}:/usr/bin:/bin`, HOME: d };
  return { env, chamadas: () => readFileSync(log, "utf8").trim().split("\n"), limpar: () => rmSync(d, { recursive: true, force: true }) };
}

const pularNoWindows = process.platform === "win32" ? "o claude de mentira é um script sh" : false;

test("M1: instalação nova pelo marketplace da pasta do programa: uma chamada, com a porta", { skip: pularNoWindows }, () => {
  const c = claudeFalso([["plugin install reveza --marketplace", 0, '{"outcome":"ok"}']]);
  try {
    assert.deepEqual(instalarMod("/app", { porta: 7788, env: c.env }), { ok: true });
    assert.deepEqual(c.chamadas(), ["plugin install reveza --marketplace /app --scope user --config porta=7788 --json -y"]);
  } finally {
    c.limpar();
  }
});

test("M2: o marketplace do GitHub já tem o nome: usa o que existe, atualiza e põe a porta, sem tirar nada", { skip: pularNoWindows }, () => {
  const c = claudeFalso([
    ["plugin install reveza --marketplace", 1, NOME_TOMADO],
    ["plugin install reveza@reveza", 0, '{"outcome":"ok","message":"Plugin \\"reveza@reveza\\" is already installed (scope: user)","configApplied":true}'],
  ]);
  try {
    assert.deepEqual(instalarMod("/app", { porta: 7789, env: c.env }), { ok: true });
    const ch = c.chamadas();
    assert.deepEqual(ch.slice(1), [
      "plugin marketplace update reveza",
      "plugin install reveza@reveza --scope user --config porta=7789 --json -y",
      "plugin update reveza@reveza",
    ]);
    assert.ok(!ch.some((x) => /remove|uninstall/.test(x)), "nada sai");
  } finally {
    c.limpar();
  }
});

test("M3: o nome tomado e o plugin do marketplace de antes também falha: não diz que deu certo", { skip: pularNoWindows }, () => {
  const c = claudeFalso([
    ["plugin install reveza --marketplace", 1, NOME_TOMADO],
    ["plugin install reveza@reveza", 1, '{"outcome":"failed","message":"Plugin not found in marketplace"}'],
  ]);
  try {
    const r = instalarMod("/app", { porta: 7788, env: c.env });
    assert.equal(r.ok, false);
    assert.match(r.erro, /not found/);
  } finally {
    c.limpar();
  }
});

test("M4: outra falha qualquer: não tenta o caminho do nome tomado", { skip: pularNoWindows }, () => {
  const c = claudeFalso([["plugin install reveza --marketplace", 1, '{"outcome":"failed","message":"network down"}']]);
  try {
    const r = instalarMod("/app", { porta: 7788, env: c.env });
    assert.equal(r.ok, false);
    assert.match(r.erro, /network down/);
    assert.equal(c.chamadas().length, 1);
  } finally {
    c.limpar();
  }
});

test("M5: sem claude no PATH de quem instala: diz que não achou, sem rodar nada", { skip: pularNoWindows }, () => {
  const d = mkdtempSync(path.join(os.tmpdir(), "rvz-mod-"));
  try {
    const r = instalarMod("/app", { porta: 7788, env: { PATH: `${d}:/usr/bin:/bin`, HOME: d } });
    assert.equal(r.ok, false);
    assert.match(r.erro, /claude/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
