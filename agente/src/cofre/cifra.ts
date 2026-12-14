// Cofre: o login de cada conta vai à nuvem só cifrado, com a chave K que existe apenas nos computadores.
//
// AES-256-GCM, nonce aleatório de 12 bytes, tag de 16 bytes no fim do cifrado. Dado associado `conta_id|versao`:
// o cifrado de uma conta não serve no lugar do de outra, nem uma versão velha no lugar da nova.
// Exceção: o registro de uma conta (`agente_registrar_conta`), em que a nuvem só diz o conta_id e a versão depois de
// gravar, usa `<email>|registro`; o agente regrava em seguida com `conta_id|versao` (ver posse.ts).

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { PROVEDOR_PADRAO, soLogin, soLoginDe, type Blob, type Provedor } from "../credenciais/blob.js";

export const TAMANHO_CHAVE = 32;
export const TAMANHO_NONCE = 12;
const TAMANHO_TAG = 16;

export function novaChave(): Buffer {
  return randomBytes(TAMANHO_CHAVE);
}

export function aadConta(contaId: string, versao: number): string {
  return `${contaId}|${versao}`;
}

export function aadRegistro(email: string): string {
  return `${email.trim().toLowerCase()}|registro`;
}

/**
 * Login próprio (0.28.0): a cópia do login que só este computador usa, no cofre próprio (conta, computador). O dado
 * associado leva o computador: a cópia de um não serve no lugar da de outro, nem no cofre comum.
 */
export function aadProprio(contaId: string, computadorId: string, versao: number): string {
  return `proprio|${contaId}|${computadorId}|${versao}`;
}

export function cifrar(chave: Buffer, aad: string, dados: Buffer): { cifrado: Buffer; nonce: Buffer } {
  if (chave.length !== TAMANHO_CHAVE) throw new Error("chave do cofre com tamanho errado");
  const nonce = randomBytes(TAMANHO_NONCE);
  const c = createCipheriv("aes-256-gcm", chave, nonce);
  c.setAAD(Buffer.from(aad, "utf8"));
  const corpo = Buffer.concat([c.update(dados), c.final()]);
  return { cifrado: Buffer.concat([corpo, c.getAuthTag()]), nonce };
}

export function decifrar(chave: Buffer, aad: string, cifrado: Buffer, nonce: Buffer): Buffer {
  if (chave.length !== TAMANHO_CHAVE) throw new Error("chave do cofre com tamanho errado");
  if (nonce.length !== TAMANHO_NONCE || cifrado.length < TAMANHO_TAG) throw new Error("cifrado inválido");
  const d = createDecipheriv("aes-256-gcm", chave, nonce);
  d.setAAD(Buffer.from(aad, "utf8"));
  d.setAuthTag(cifrado.subarray(cifrado.length - TAMANHO_TAG));
  return Buffer.concat([d.update(cifrado.subarray(0, cifrado.length - TAMANHO_TAG)), d.final()]);
}

/** Só `claudeAiOauth` e `organizationUuid` vão ao cofre; o resto da entrada (mcpOAuth) é da máquina. */
export function cifrarLogin(chave: Buffer, aad: string, blob: Blob): { cifrado: Buffer; nonce: Buffer } {
  return cifrarLoginDe(chave, aad, blob, PROVEDOR_PADRAO);
}

/**
 * Como `cifrarLogin`, para o provedor da conta (v2). O login do agy é o `token`/`auth_method` dele, e o provedor
 * viaja CARIMBADO dentro do JSON cifrado (campo `provedor`): o esquema da nuvem não muda, e quem abre sabe de
 * qual assistente é aquele login. O do Claude NÃO ganha carimbo nenhum: o cifrado dele fica byte a byte o mesmo
 * de sempre, e um login antigo no cofre (sem carimbo) é do Claude ao abrir.
 */
export function cifrarLoginDe(chave: Buffer, aad: string, blob: Blob, provedor: Provedor): { cifrado: Buffer; nonce: Buffer } {
  const login = soLoginDe(blob, provedor);
  const corpo = provedor === PROVEDOR_PADRAO ? login : { ...login, provedor };
  return cifrar(chave, aad, Buffer.from(JSON.stringify(corpo), "utf8"));
}

export function decifrarLogin(chave: Buffer, aad: string, cifrado: Buffer, nonce: Buffer): Blob {
  return decifrarLoginDe(chave, aad, cifrado, nonce).login;
}

/** Como `decifrarLogin`, dizendo o provedor carimbado no login (sem carimbo, é o Claude: cofre de antes da v2). */
export function decifrarLoginDe(chave: Buffer, aad: string, cifrado: Buffer, nonce: Buffer): { login: Blob; provedor: Provedor } {
  const v = JSON.parse(decifrar(chave, aad, cifrado, nonce).toString("utf8"));
  if (!v || typeof v !== "object") throw new Error("login do cofre ilegível");
  const provedor: Provedor = (v as Blob).provedor === "agy" ? "agy" : PROVEDOR_PADRAO;
  return { login: soLoginDe(v as Blob, provedor), provedor };
}
