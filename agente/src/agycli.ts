// O programa do agy (Antigravity CLI), chamado pelo agente: versão, renovação de conta parada e o que mais ele
// tem de equivalente ao Cli do Claude. O agy é outro assistente, com outras regras (ver docs/AGY.md):
// - a credencial ativa é um arquivo único de token (~/.gemini/antigravity-cli/antigravity-oauth-token, no
//   Linux/headless com GEMINI_FORCE_FILE_STORAGE=true), não um .credentials.json por pasta de configuração;
// - sessão aberta NÃO relê o login na troca: quem está rodando segue na conta em que abriu, e só sessão nova
//   pega a conta nova. Por isso `retomar` e `sessaoViva` não têm equivalente aqui;
// - o login NÃO é por pasta (v4): sem token válido no arquivo ativo, rodar o `agy` abre o login do Google —
//   com navegador no computador, ele abre o navegador; sem (servidor/SSH), imprime o endereço e espera o
//   código colado na entrada. Quem orquestra isso é o LoginsAgy (logins-agy.ts), que tira o token ativo
//   do lugar antes (para a pasta do login) e o devolve depois: o login novo nunca vira a conta ativa por este caminho.
// - atualização pelo Reveza não há: devolve erro claro, nunca um sucesso de mentira.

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

/** O agy está neste computador? O programa achado no PATH ou no lugar de fábrica dele, e que seja um arquivo. */
export function agyInstalado(env: NodeJS.ProcessEnv = process.env, home = os.homedir(), plataforma = process.platform): boolean {
  try {
    return fs.statSync(acharBinarioAgy(env, home, plataforma)).isFile();
  } catch {
    return false;
  }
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
    // `arvore`: o prazo vencido não deixa para trás um programa que ainda renovaria este login
    return this.exec.rodar(argv, { cwd: pasta, env: ambienteAgy(pasta), timeoutMs: RENOVAR_PASSO_S * 1000, arvore: true });
  }

  /**
   * O login do Google (v4): roda o `agy` puro, sem subcomando — é ele que, não achando token válido no arquivo
   * ativo, abre o login (a documentação dele: "rode o agy e siga o pedido"). O LoginsAgy tira o token ativo do lugar
   * antes de chamar isto, então o processo nasce no login mesmo havendo conta ativa; o endereço sai pelas
   * linhas da saída e o código entra pela entrada do processo, como no login do Claude. O `email` não vai ao
   * programa (a conta se escolhe no navegador); quem confere se entrou a conta pedida é o LoginsAgy, pelo
   * e-mail que o arquivo de token novo declara. Depois do login o processo seguiria para a sessão interativa:
   * quem o encerra é o LoginsAgy, assim que o token novo aparece no arquivo.
   */
  login(pasta: string, _email: string | null): Processo {
    return this.exec.iniciar([this.bin], { cwd: pasta, env: ambienteAgy(pasta) });
  }

  /**
   * Quantos processos do agy estão rodando neste computador agora (sessões abertas e chamadas curtas, sem
   * distinguir). O login pelo painel só começa com zero: um processo aberto segura o token dele na memória e
   * pode regravar o arquivo no meio do login (a renovação grava de volta), trocando a conta dele sem ninguém
   * ver — e o login novo, por sua vez, apagou o arquivo que ele relê. Erro de leitura conta como "não sei":
   * devolve -1 e quem chama recusa do mesmo jeito, com a mensagem de tentar de novo.
   */
  async processosEmCurso(): Promise<number> {
    try {
      if (process.platform === "win32") {
        const nome = path.basename(this.bin).toLowerCase();
        const r = await this.exec.rodar(["tasklist", "/FI", `IMAGENAME eq ${nome}`, "/FO", "CSV", "/NH"], { timeoutMs: 15_000 });
        if (r.codigo !== 0) return -1;
        return r.saida.split(/\r?\n/).filter((l) => l.toLowerCase().includes(`"${nome}"`)).length;
      }
      const r = await this.exec.rodar(["pgrep", "-x", path.basename(this.bin)], { timeoutMs: 15_000 });
      if (r.codigo === 1) return 0; // o pgrep sai com 1 quando não acha ninguém: é o zero de verdade
      if (r.codigo !== 0) return -1;
      return r.saida.split(/\r?\n/).filter((l) => /^\d+$/.test(l.trim())).length;
    } catch {
      return -1;
    }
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
