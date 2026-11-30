// Linux (servidor/headless): o agy guarda o login num arquivo único de token, `antigravity-oauth-token`.
// A principal é ~/.gemini/antigravity-cli/antigravity-oauth-token (com GEMINI_FORCE_FILE_STORAGE=true; no desktop
// ele pode ir para o chaveiro do sistema — fora da v1, ver docs/AGY.md). A de cada conta fica na pasta dela, com o
// mesmo nome: ~/.reveza/contas-agy/<id>/antigravity-oauth-token.
// O conteúdo é o JSON do próprio agy ({auth_method, token:{access_token, refresh_token, token_type, expiry}, ...});
// quem troca login por login é o comLoginDe/soLoginDe do provedor "agy" (blob.ts), como no arquivo do Claude.
// Gravação atômica, modo 600.

import * as fs from "node:fs";
import * as path from "node:path";
import { gravarJson, igualJson, lerJson } from "../util/arquivos.js";
import type { Blob } from "./blob.js";
import { PRINCIPAL, type Credenciais } from "./tipos.js";

/** O nome do arquivo de token do agy, na pasta ativa e na de cada conta. */
export const ARQUIVO_TOKEN_AGY = "antigravity-oauth-token";

export class CredenciaisAgyArquivo implements Credenciais {
  readonly tipo = "agy" as const;
  /** `principalDir`: a pasta da credencial ativa do agy (~/.gemini/antigravity-cli). */
  constructor(private principalDir: string) {}

  nome(entrada: string): string {
    return path.join(entrada === PRINCIPAL ? this.principalDir : entrada, ARQUIVO_TOKEN_AGY);
  }

  async ler(entrada: string): Promise<Blob | null> {
    const v = lerJson<Blob>(this.nome(entrada));
    return v && typeof v === "object" ? v : null;
  }

  async lerEstrito(entrada: string): Promise<Blob | null> {
    let texto: string;
    try {
      texto = fs.readFileSync(this.nome(entrada), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
    const v = JSON.parse(texto);
    if (!v || typeof v !== "object") throw new Error(`arquivo ilegível (${this.nome(entrada)})`);
    return v as Blob;
  }

  async gravar(entrada: string, blob: Blob): Promise<void> {
    const arq = this.nome(entrada);
    gravarJson(arq, blob, 0o600);
    if (!igualJson(await this.ler(entrada), blob)) throw new Error(`não consegui gravar ${arq}`);
  }

  async apagar(entrada: string): Promise<void> {
    try {
      fs.unlinkSync(this.nome(entrada));
    } catch {
      // já não existia
    }
  }
}
