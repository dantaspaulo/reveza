// Interface única das credenciais locais. Uma "entrada" é PRINCIPAL (a que as sessões usam) ou o caminho absoluto da
// pasta de uma conta (~/.reveza/contas/<id>).

import { EntradaIlegivel, type Blob } from "./blob.js";

export const PRINCIPAL = "principal";

export interface Credenciais {
  readonly tipo: "chaveiro" | "arquivo" | "falsa" | "sombra" | "agy";
  ler(entrada: string): Promise<Blob | null>;
  /**
   * Como `ler`, mas só devolve null quando a entrada não existe: falha de leitura (chaveiro que não respondeu, arquivo
   * ilegível) vira erro. Usado na troca, para não sobrescrever a principal achando que ela estava vazia.
   */
  lerEstrito?(entrada: string): Promise<Blob | null>;
  /** Grava e confere lendo de volta; erro quando não ficou igual. */
  gravar(entrada: string, blob: Blob): Promise<void>;
  apagar(entrada: string): Promise<void>;
  /** Passa ao chaveiro o login que o assistente deixou num arquivo da pasta (macOS, 0.33.3). Falhou: ele segue no arquivo, e vale. */
  recolher?(entrada: string): Promise<void>;
  /** Quem tem um registro recebe aqui o que falhou sem parar quem chamou (o chaveiro que não apagou, 0.33.5). */
  avisar?: (texto: string) => void;
  /** Nome legível da entrada (serviço do chaveiro ou caminho do arquivo), para log e diagnóstico. */
  nome(entrada: string): string;
}

/**
 * O login que está na pasta de uma conta; null só quando não há nenhum lá, e erro quando ela não respondeu. A leitura comum
 * diz "vazio" nos dois casos, e quem decide por ela grava, apaga ou pede de novo um login que está lá (0.33.2).
 */
export async function lerPasta(cred: Pick<Credenciais, "ler" | "lerEstrito">, pasta: string): Promise<Blob | null> {
  if (!cred.lerEstrito) return cred.ler(pasta);
  try {
    return await cred.lerEstrito(pasta);
  } catch (e) {
    // o que está lá e não é um login não protege nada: vale como uma pasta vazia
    if (e instanceof EntradaIlegivel) return null;
    throw e;
  }
}
