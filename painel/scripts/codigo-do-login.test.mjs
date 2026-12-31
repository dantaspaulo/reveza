// O caminho inteiro do código de login (0.34.5), com as três partes de verdade: o painel cifra, a nuvem guarda e entrega, o computador
// abre. As três se atualizam em horas diferentes: cada ordem é um caso.
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { test } from "vitest"

import { CodigoDoLogin } from "../../agente/src/codigo-do-login.ts"
import { banco } from "../../nuvem/testes/apoio.mjs"
import { codigoParaOComputador } from "../src/lib/codigo-do-login.ts"

const CODIGO = "AbCdEf123456_xyz-789#estado-Qw9876543210"

for (const [nuvem, ate] of [["a nuvem nova", null], ["a nuvem de antes (0078)", "0078"]]) {
  test(`${nuvem}: o código atravessa cifrado, e só o computador do login o abre`, async () => {
    const b = await banco({ ate })
    const admin = { id: await b.usuario("admin"), aal: "aal2" }
    const leitor = { id: await b.usuario("leitura"), aal: "aal1" }
    const pc = await b.computador("pc")
    for (const acao of ["codigo_login", "codigo_login_agy"]) {
      const loginId = randomBytes(16).toString("hex")
      const login = new CodigoDoLogin(loginId)
      const mandar = async (codigo) => {
        const { id } = await b.rpc(admin, "painel_comando", { p_computador: pc.pc, p_acao: acao, p_corpo: { login_id: loginId, codigo } })
        const [linha] = await b.como(leitor, "select corpo::text as corpo from public.comandos where id = $1", [id])
        const { comando } = await b.rpc(pc, "agente_reservar_comando", { p_id: id })
        const [depois] = await b.como(leitor, "select corpo from public.comandos where id = $1", [id])
        assert.deepEqual(depois.corpo, { login_id: loginId }, "saiu da tabela quando o computador pegou")
        return { naTabela: linha.corpo, noComputador: comando.corpo.codigo }
      }
      const cifrado = await mandar(await codigoParaOComputador(login.chave, loginId, CODIGO))
      for (const pedaco of CODIGO.split("#")) assert.ok(!cifrado.naTabela.includes(pedaco))
      assert.equal(login.abrir(cifrado.noComputador), CODIGO)
      assert.equal(new CodigoDoLogin(loginId).abrir(cifrado.noComputador), null)
      // o painel de antes manda como o código é, e o computador novo entende; para o computador de antes, que não manda a chave, também
      assert.equal(login.abrir((await mandar(CODIGO)).noComputador), CODIGO)
      assert.equal(await codigoParaOComputador(undefined, loginId, CODIGO), CODIGO)
    }
  }, 60_000)
}

test("um código bem maior que o de hoje, e com acento, ainda cabe no pedido e volta igual", async () => {
  const login = new CodigoDoLogin("a1b2c3")
  const comprido = "çã" + "x".repeat(2500)
  const env = await codigoParaOComputador(login.chave, "a1b2c3", comprido)
  assert.ok(env.length < 4000, String(env.length))
  assert.equal(login.abrir(env), comprido)
})

test("sem como cifrar (fora do https, ou a chave estragada), o código não sai do navegador", async () => {
  const login = new CodigoDoLogin("a1b2c3")
  for (const ruim of ["", "x", "!!", login.chave.slice(0, -4), 7, {}]) {
    await assert.rejects(codigoParaOComputador(ruim, "a1b2c3", CODIGO), { codigo: "codigo_nao_cifrou" })
  }
  const deVerdade = Object.getOwnPropertyDescriptor(globalThis, "crypto")
  Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true })
  try {
    await assert.rejects(codigoParaOComputador(login.chave, "a1b2c3", CODIGO), { codigo: "codigo_nao_cifrou" })
  } finally {
    Object.defineProperty(globalThis, "crypto", deVerdade)
  }
})
