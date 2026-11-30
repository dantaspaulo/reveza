// 0.23.1: o contrato entre a nuvem e o painel no conselheiro de contas. Roda a função de verdade
// (`painel_conselho_contas`, migração 0053) num Postgres local com um histórico de uso inventado, passa a resposta por
// `lerConselhoNuvem` e `montarConselho` e confere o conselho. A revisão 1 achou que os testes do painel usavam ciclos
// feitos à mão que a nuvem nunca devolveria: a conta leve, justo a que sobra, sumia do conselho (docs/ARQUITETURA.md,
// conselheiro de contas).
import { describe, expect, it } from "vitest"

import { banco } from "../../nuvem/testes/apoio.mjs"
import { lerConselhoNuvem, montarConselho } from "../src/lib/conselho.ts"

const HORA = 3_600_000
const DIA = 24 * HORA

// Uso subindo de 0 até `pico` em `n` leituras de hora em hora (uma semana de uma conta).
const subida = (n, pico) => Array.from({ length: n }, (_, i) => Math.round((pico * i) / (n - 1)))

// Cinco semanas de uma conta, com a virada guardada (`reset_em`) 3 dias e meia hora à frente da hora cheia de agora:
// as viradas passadas caem 4, 11, 18, 25 e 32 dias atrás, entre duas leituras.
const semanas = (pico) => [...subida(73, pico), ...subida(168, pico), ...subida(168, pico), ...subida(168, pico),
  ...subida(168, pico), ...subida(95, pico)]

async function historico(b, conta, pico) {
  const p7 = semanas(pico)
  await b.sql(
    `insert into public.uso_historico (conta_id, em, p5, p7)
     select $1, date_trunc('hour', now()) - make_interval(hours => $2) + make_interval(hours => (u.i - 1)::int), null,
            u.v::text::numeric
       from jsonb_array_elements($3::jsonb) with ordinality as u(v, i)`,
    [conta, p7.length, JSON.stringify(p7)],
  )
  await b.sql(
    `insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
     values ($1, 'seven_day', 10, date_trunc('hour', now()) + interval '72 hours 30 minutes', now(), 'api')`,
    [conta],
  )
}

// Conta nova há 10 dias, com a mesma virada: o primeiro ciclo (do começo da leitura até a virada de 4 dias atrás)
// acaba dentro das 4 semanas e não é uma semana inteira.
async function historicoNovo(b, conta, pico) {
  const p7 = [...subida(145, pico), ...subida(95, pico)]
  await b.sql(
    `insert into public.uso_historico (conta_id, em, p5, p7)
     select $1, date_trunc('hour', now()) - make_interval(hours => $2) + make_interval(hours => (u.i - 1)::int), null,
            u.v::text::numeric
       from jsonb_array_elements($3::jsonb) with ordinality as u(v, i)`,
    [conta, p7.length, JSON.stringify(p7)],
  )
  await b.sql(
    `insert into public.uso_janelas (conta_id, tipo, pct, reset_em, lido_em, fonte)
     values ($1, 'seven_day', 10, date_trunc('hour', now()) + interval '72 hours 30 minutes', now(), 'api')`,
    [conta],
  )
}

const contaDoPainel = (id) => ({
  id,
  email: `${id}@exemplo.test`,
  plano: "max",
  nivel: "5x",
  tetoSemana: null,
  pausada: false,
  reserva: false,
  precisaLogin: false,
  saiEm: null,
})

describe("conselheiro de contas: a resposta da nuvem de verdade no conselho do painel", () => {
  it("duas contas cheias, uma leve (15) e uma quase parada (2): precisa de 2 e as duas leves sobram", async () => {
    const b = await banco()
    const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" }
    const pc = await b.computador("mini")
    const cheia1 = await b.conta(pc, "a@exemplo.com")
    const cheia2 = await b.conta(pc, "b@exemplo.com")
    const leve = await b.conta(pc, "c@exemplo.com")
    const parada = await b.conta(pc, "d@exemplo.com")
    await historico(b, cheia1, 70)
    await historico(b, cheia2, 70)
    await historico(b, leve, 15)
    await historico(b, parada, 2)

    const bruto = await b.rpc(admin, "painel_conselho_contas", { p_desde: new Date(Date.now() - 35 * DIA).toISOString() })
    const resposta = lerConselhoNuvem(bruto)
    expect(resposta, "o painel lê a resposta da nuvem inteira").not.toBeNull()
    expect(resposta.ciclos.some((c) => c.contaId === parada && c.corte === "ancora")).toBe(true)

    const conselho = montarConselho({
      resposta,
      contas: [cheia1, cheia2, leve, parada].map(contaDoPainel),
      dados: { empresas: [], marcas: [] },
      agora: new Date(resposta.agora),
      fuso: "America/Sao_Paulo",
    })
    expect(conselho.grupos).toHaveLength(1)
    const [grupo] = conselho.grupos
    expect(grupo.situacao).toBe("conselho")
    expect(grupo.semanasValidas).toBe(4)
    expect(grupo.irregulares).toBe(0)
    expect(grupo.maisCheia).toBeCloseTo(1.57, 5)
    expect(grupo.precisa).toBe(2)
    expect([...grupo.sobram].sort()).toEqual([leve, parada].sort())
    expect(grupo.comprar).toBeNull()
  }, 60_000)

  it("conta nova há 10 dias não vira semana: o primeiro ciclo dela fica fora da conta e ela é 'sem leitura'", async () => {
    const b = await banco()
    const admin = { id: await b.usuario("admin", "admin@exemplo.com"), aal: "aal2" }
    const pc = await b.computador("mini")
    const cheia1 = await b.conta(pc, "a@exemplo.com")
    const cheia2 = await b.conta(pc, "b@exemplo.com")
    const nova = await b.conta(pc, "n@exemplo.com")
    await historico(b, cheia1, 70)
    await historico(b, cheia2, 70)
    await historicoNovo(b, nova, 70)

    const bruto = await b.rpc(admin, "painel_conselho_contas", { p_desde: new Date(Date.now() - 35 * DIA).toISOString() })
    const resposta = lerConselhoNuvem(bruto)
    expect(resposta, "o painel lê a resposta da nuvem inteira").not.toBeNull()
    const primeiro = resposta.ciclos.find((c) => c.contaId === nova && !c.aberto)
    expect(primeiro?.corte, "o primeiro ciclo da conta nova acaba dentro das 4 semanas").toBe("inicio")
    expect(Date.parse(primeiro.fim)).toBeGreaterThan(Date.parse(resposta.agora) - 7 * DIA)

    const conselho = montarConselho({
      resposta,
      contas: [cheia1, cheia2, nova].map(contaDoPainel),
      dados: { empresas: [], marcas: [] },
      agora: new Date(resposta.agora),
      fuso: "America/Sao_Paulo",
    })
    const [grupo] = conselho.grupos
    expect(grupo.irregulares).toBe(0)
    expect(grupo.semanasValidas).toBe(4)
    expect(grupo.maisCheia).toBeCloseTo(1.4, 5)
    expect(grupo.semLeitura).toEqual([nova])
  }, 60_000)
})
