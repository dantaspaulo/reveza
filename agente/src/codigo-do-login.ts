// O código que a página do login mostra e a pessoa cola no painel (0.34.5). Ele passa pela nuvem para chegar ao computador, e a
// nuvem não precisa saber qual é: cada login tem um par de chaves só na memória deste processo, o painel recebe a pública na
// resposta do Entrar (`chave_codigo`) e cifra o código para ela (painel/src/lib/codigo-do-login.ts, a outra metade disto).
//
// O par é do login, e não do computador: nada a guardar em disco, e o cifrado de um login não abre em outro. Se o agente religar,
// a chave some, e o programa que esperava o código também.
//
// Quem escreve no banco da nuvem ainda pode trocar a chave pública no caminho. É o limite que o cofre já tem: a cifra protege de
// quem lê, não do dono do banco.

import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";

/** Vai na frente do cifrado, no mesmo campo do código aberto que um painel de antes manda. */
export const ROTULO = "reveza-codigo-login-v1";
const TAMANHO_TAG = 16;
/** Mais curto que isto não é código de login, e tirar da mensagem apagaria palavra comum. */
const PEDACO_MIN = 8;

/** O texto que não é um endereço válido fica como está. */
function comoEndereco(f: (t: string) => string, t: string): string {
  try {
    return f(t);
  } catch {
    return t;
  }
}

export class CodigoDoLogin {
  private par = createECDH("prime256v1");
  /** A chave pública deste login, para o painel. */
  readonly chave: string;
  /** O que já se colou neste login, do maior para o menor: nada disso aparece no que se guarda da saída dele. */
  private colados: string[] = [];

  constructor(private loginId: string) {
    this.chave = this.par.generateKeys().toString("base64url");
  }

  /** O código, aberto. O de um painel ou de um terminal que não cifra passa como veio. Null: veio cifrado e não abriu. */
  abrir(colado: string): string | null {
    const c = colado.trim();
    const aberto = c.startsWith(`${ROTULO}.`) ? this.decifrar(c.slice(ROTULO.length + 1)) : c;
    if (aberto) this.lembrar(aberto);
    return aberto;
  }

  private decifrar(envelope: string): string | null {
    try {
      const [dele, iv, cifrado] = envelope.split(".").map((p) => Buffer.from(p, "base64url")) as [Buffer, Buffer, Buffer];
      const segredo = this.par.computeSecret(dele); // recusa o ponto fora da curva
      const chave = hkdfSync("sha256", segredo, Buffer.concat([dele, this.par.getPublicKey()]), `${ROTULO}|${this.loginId}`, 32);
      const d = createDecipheriv("aes-256-gcm", Buffer.from(chave), iv, { authTagLength: TAMANHO_TAG });
      d.setAuthTag(cifrado.subarray(-TAMANHO_TAG));
      return Buffer.concat([d.update(cifrado.subarray(0, -TAMANHO_TAG)), d.final()]).toString("utf8").trim();
    } catch {
      return null;
    }
  }

  private lembrar(codigo: string): void {
    // o programa pode repetir só um lado do "código#estado", ou o código como ele fica (ou não) dentro de um endereço; a barra que o
    // código do Google traz tem mais de um escape, e o que vem depois dela se reconhece sozinho
    const novos = [codigo, comoEndereco(decodeURIComponent, codigo)]
      .flatMap((c) => [c, ...c.split(/[#&?=\s]+/)])
      .flatMap((p) => [p, ...p.split("/")])
      .filter((p) => p.length >= PEDACO_MIN)
      .flatMap((p) => [p, comoEndereco(encodeURIComponent, p)]);
    this.colados = [...new Set([...this.colados, ...novos])].sort((a, b) => b.length - a.length);
  }

  /** Uma linha da saída do login, sem cor de terminal e sem o código. Toda linha que se guarda passa por aqui. */
  limpar(linha: string): string {
    // eslint-disable-next-line no-control-regex
    let l = linha.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
    for (const c of this.colados) l = l.split(c).join("…");
    return l;
  }
}
