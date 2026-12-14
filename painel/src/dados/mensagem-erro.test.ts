import { describe, expect, it } from "vitest"

import { en, pt } from "@/i18n/dicionario"
import { traduzir } from "@/i18n/traduzir"
import { mensagemErro } from "./contexto"
import { ErroPainel } from "./fonte"
import { recusaDaNuvem } from "./supabase"

// 0.27.0: o texto da recusa por projeto completa o nome que a nuvem manda (vars do ErroPainel), nos dois idiomas.
const textos = (dic: unknown) => {
  const t = ((chave: string, vars?: Record<string, string | number>) => traduzir(dic, pt, chave, vars)) as never
  return { t, tx: t }
}

describe("mensagemErro", () => {
  it("a recusa por projeto diz o nome dele", () => {
    const e = recusaDaNuvem({ ok: false, erro: "a conta é só de projetos separados ou está na trilha de um projeto", projeto: "Alfa / Site" })
    for (const dic of [pt, en]) {
      const { t, tx } = textos(dic)
      const msg = mensagemErro(e, t, tx)
      expect(msg).toContain("Alfa / Site")
      expect(msg).not.toContain("{projeto}")
    }
  })

  it("sem o nome (nuvem de antes), o texto de sempre; e a recusa nova da troca tem texto próprio", () => {
    const { t, tx } = textos(pt)
    const antes = recusaDaNuvem({ ok: false, erro: "a conta é só de projetos separados ou está na trilha de um projeto" })
    expect(mensagemErro(antes, t, tx)).toBe(traduzir(pt, pt, "erros.conta_reservada"))
    const nova = recusaDaNuvem({ ok: false, erro: "a conta não pôde ser atribuída" })
    expect(mensagemErro(nova, t, tx)).toBe(traduzir(pt, pt, "erros.conta_nao_atribuida"))
    expect(mensagemErro(nova, t, tx)).not.toBe(traduzir(pt, pt, "erros.falha"))
    expect(mensagemErro(new ErroPainel("conta_no_teto", "x", true), t, tx), "nuvem de antes da 0.27.0, conta acima do teto")
      .toBe(traduzir(pt, pt, "erros.conta_no_teto"))
  })
})
