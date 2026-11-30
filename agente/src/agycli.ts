// O programa do agy (Antigravity CLI), chamado pelo agente: versão, renovação de conta parada e o que mais ele
// tem de equivalente ao Cli do Claude. O agy é outro assistente, com outras regras (ver docs/AGY.md):
// - a credencial ativa é um arquivo único de token (~/.gemini/antigravity-cli/antigravity-oauth-token, no
//   Linux/headless com GEMINI_FORCE_FILE_STORAGE=true), não um .credentials.json por pasta de configuração;
// - sessão aberta NÃO relê o login na troca: quem está rodando segue na conta em que abriu, e só sessão nova
//   pega a conta nova. Por isso `retomar` e `sessaoViva` não têm equivalente aqui;
// - não há login oficial por pasta nem atualização pelo Reveza na v1: os dois devolvem erro claro, nunca um
//   sucesso de mentira.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { RENOVAR_PASSO_S } from "./config.js";
import type { Cli } from "./claudecli.js";
import type { Executor, Processo, Resultado } from "./util/executor.js";

/**
 * O ambiente para rodar o agy pela conta de uma pasta: sem as variáveis da sessão de quem chamou (as mesmas que
 * o envDaPasta tira para o Claude) e com o armazenamento em arquivo forçado — sem ele, num desktop o agy pode
 * guardar o token no chaveiro do sistema, onde a troca da v1 não alcança.
 */
export function ambienteAgy(pasta: string, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    if (k.startsWith("CLAUDE_CODE_") || k.startsWith("ANTHROPIC_") || k === "CLAUDE_CONFIG_DIR" || k === "CLAUDE_SECURESTORAGE_CONFIG_DIR" || k === "REVEZA_TRILHA") continue;
    env[k] = v;
  }
  env.GEMINI_FORCE_FILE_STORAGE = "true";
  return env;
}

export function acharBinarioAgy(env: NodeJS.ProcessEnv = process.env, home = os.homedir(), plataforma = process.platform): string {
  const nomes = plataforma === "win32" ? ["agy.exe"] : ["agy"];
  for (const dir of (env.PATH || "").split(path.delimiter)) {
    for (const n of nomes) {
      const c = path.join(dir, n);
      try {
        if (fs.statSync(c).isFile()) return c;
      } catch {
        // segue
      }
    }
  }
  return path.join(home, ".local", "bin", plataforma === "win32" ? "agy.exe" : "agy");
}

export class AgyCli implements Cli {
  private bin: string;
  constructor(
    private exec: Executor,
    bin?: string,
  ) {
    this.bin = bin ?? acharBinarioAgy();
  }

  binario(): string {
    return this.bin;
  }

  async versao(): Promise<string | null> {
    const r = await this.exec.rodar([this.bin, "--version"], { timeoutMs: 20_000 });
    const m = /(\d+\.\d+\.\d+)/.exec(r.saida);
    return r.codigo === 0 && m ? m[1]! : null;
  }

  /**
   * Tenta renovar o login da pasta: uma leitura de uso (tentativa 0) e, se não bastar, um `-p` curto (tentativa 1).
   * Qualquer chamada de verdade faz o agy renovar o token vencido pelo token de renovação dele. Quem confere se
   * renovou é quem chama, pela validade do token no arquivo (o Trocador, como faz com o Claude).
   */
  async renovar(pasta: string, tentativa: 0 | 1): Promise<Resultado> {
    const argv =
      tentativa === 0
        ? [this.bin, "-p", "/usage", "--output-format", "json"]
        : [this.bin, "-p", "--output-format", "json", "Responda apenas: ok"];
    return this.exec.rodar(argv, { cwd: pasta, env: ambienteAgy(pasta), timeoutMs: RENOVAR_PASSO_S * 1000 });
  }

  login(_pasta: string, _email: string | null): Processo {
    throw new Error(
      "login pelo Reveza não suportado no agy (v1): entre na conta rodando `agy` uma vez no terminal deste computador e depois cadastre a conta no Reveza",
    );
  }

  /** Sessão do agy não retoma na conta nova (ela nem troca de conta): nada a retomar pelo Reveza na v1. */
  retomar(): void {
    return undefined;
  }

  /** O Reveza não acompanha sessões do agy na v1. */
  sessaoViva(): null {
    return null;
  }

  async atualizar(): Promise<Resultado> {
    return { codigo: 1, saida: "", erro: "atualização do assistente pelo Reveza não suportada no agy (v1): atualize o agy pelo instalador dele" };
  }
}
