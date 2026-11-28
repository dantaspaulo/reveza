// 0.23.0: a regra de impressão do relatório do mês mora no CSS do painel (o teste da tela, no navegador simulado, não
// lê arquivo). Imprimir com o relatório aberto mostra só ele, com a janela solta da tela e sem o botão de fechar.
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
const impressao = css.slice(css.indexOf("@media print"))

describe("impressão do relatório do mês", () => {
  it("esconde o resto da página e solta a janela para o relatório inteiro sair", () => {
    expect(css).toContain("@media print")
    expect(impressao).toContain("body:has(.relatorio-impressao) > :not(:has(.relatorio-impressao))")
    expect(impressao).toMatch(/\[data-slot="dialog-content"\][^}]*position: static[^}]*max-height: none[^}]*overflow: visible/)
    expect(impressao).toMatch(/\[data-slot="dialog-close"\][^}]*display: none/)
  })
})
