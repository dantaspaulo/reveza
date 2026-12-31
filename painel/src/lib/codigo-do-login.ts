// O código que a página do login mostra, colado aqui, passa pela nuvem para chegar ao computador que abriu o login (0.34.5). Ele sai
// deste navegador cifrado para a chave que aquele login mandou na resposta do Entrar, e só o computador o abre. A outra metade está em
// agente/src/codigo-do-login.ts: o que muda aqui muda lá, e as versões dos dois convivem.

import { ErroPainel } from "@/dados/fonte"

const ROTULO = "reveza-codigo-login-v1"
const ECDH = { name: "ECDH", namedCurve: "P-256" }

const bytes = (t: string) => new TextEncoder().encode(t)
const paraBase64url = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const deBase64url = (t: string) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))

/**
 * O que mandar no lugar do código. `chave`: a `chave_codigo` da resposta do computador; um de antes da 0.34.5 não a manda, e só
 * entende o código como ele é. Com a chave, ou vai cifrado ou não vai (fora do https o navegador não cifra).
 */
export async function codigoParaOComputador(chave: unknown, loginId: string, codigo: string): Promise<string> {
  if (chave === undefined || chave === null) return codigo
  return cifrar(String(chave), loginId, codigo).catch(() => {
    throw new ErroPainel("codigo_nao_cifrou")
  })
}

async function cifrar(chave: string, loginId: string, codigo: string): Promise<string> {
  const dele = deBase64url(chave)
  const s = crypto.subtle
  const publica = await s.importKey("raw", dele, ECDH, false, [])
  const par = await s.generateKey(ECDH, false, ["deriveBits"])
  const minha = new Uint8Array(await s.exportKey("raw", par.publicKey))
  const segredo = await s.importKey("raw", await s.deriveBits({ name: "ECDH", public: publica }, par.privateKey, 256), "HKDF", false, ["deriveKey"])
  const cifra = await s.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array([...minha, ...dele]), info: bytes(`${ROTULO}|${loginId}`) },
    segredo,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  )
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cifrado = await s.encrypt({ name: "AES-GCM", iv }, cifra, bytes(codigo))
  return [ROTULO, paraBase64url(minha), paraBase64url(iv), paraBase64url(cifrado)].join(".")
}
