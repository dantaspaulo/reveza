// macOS: chaveiro pelo `security`, do mesmo jeito que o assistente grava.
//
// O segredo vai por stdin (`security -i`) quando a linha cabe (~4 KB; medido: o `security -i` corta em 4034
// caracteres). A principal, com o mcpOAuth dentro, não cabe, e aí vai por argv, como o próprio assistente faz no
// mesmo caso: fica visível na lista de processos durante a gravação, só para processos do mesmo usuário.
//
// Com o chaveiro trancado, o login termina com "Login successful" e o assistente o guarda no `.credentials.json` da pasta. Ele
// lê o chaveiro e, se lá não há nada, esse arquivo; na renovação, grava no chaveiro e apaga o arquivo (medido no 2.1.358).
// A pasta de uma conta é lida aqui do mesmo jeito (0.33.3): só pelo chaveiro, o login recém-feito parecia não existir.
// A principal fica de fora: um arquivo antigo em ~/.claude não é do Reveza.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Executor } from "../util/executor.js";
import { apagarSemErro, igualJson } from "../util/arquivos.js";
import { blobDoTexto, SERVICO_PRINCIPAL, servicoDaPasta, type Blob } from "./blob.js";
import { PRINCIPAL, type Credenciais } from "./tipos.js";

export const LIMITE_LINHA = 4000;

export function comandoGravar(conta: string, servico: string, valor: string): { argv: string[]; entrada: string | null } {
  if (/["\n\r]/.test(conta) || /["\n\r]/.test(servico)) throw new Error("nome de entrada inválido para o chaveiro");
  const hexa = Buffer.from(valor, "utf8").toString("hex");
  const linha = `add-generic-password -U -a "${conta}" -s "${servico}" -X ${hexa}\n`;
  if (linha.length <= LIMITE_LINHA) return { argv: ["security", "-i"], entrada: linha };
  return { argv: ["security", "add-generic-password", "-U", "-a", conta, "-s", servico, "-X", hexa], entrada: null };
}

/** O `security -w` devolve o texto; quando o valor tem byte fora do ASCII imprimível, devolve em hexa. */
export function decodificarSaida(saida: string): string | null {
  const t = saida.trim();
  if (!t) return null;
  if (/^[0-9a-fA-F]+$/.test(t) && t.length % 2 === 0 && !t.startsWith("{")) {
    try {
      const texto = Buffer.from(t, "hex").toString("utf8");
      if (texto.trimStart().startsWith("{")) return texto;
    } catch {
      // segue como texto
    }
  }
  return t;
}

export class ChaveiroMac implements Credenciais {
  readonly tipo = "chaveiro" as const;
  avisar?: (texto: string) => void;
  /** As entradas que o chaveiro não apagou e já estão no registro: quem repete a cada minuto não escreve uma linha por vez. */
  private presas = new Set<string>();
  constructor(
    private exec: Executor,
    private conta: string = process.env.USER || os.userInfo().username,
  ) {}

  nome(entrada: string): string {
    return entrada === PRINCIPAL ? SERVICO_PRINCIPAL : servicoDaPasta(entrada);
  }

  /** O arquivo em que o assistente guarda o login da pasta quando o chaveiro recusa a gravação. */
  private reserva(entrada: string): string | null {
    return entrada === PRINCIPAL ? null : path.join(entrada, ".credentials.json");
  }

  private async lerChaveiro(entrada: string): Promise<Blob | null> {
    const servico = this.nome(entrada);
    const r = await this.exec.rodar(["security", "find-generic-password", "-s", servico, "-w"], { timeoutMs: 20_000 });
    if (r.codigo === 44) return null; // errSecItemNotFound: não existe mesmo
    if (r.codigo !== 0) throw new Error(`o chaveiro não respondeu (${servico})`);
    return blobDoTexto(decodificarSaida(r.saida), servico);
  }

  async lerEstrito(entrada: string): Promise<Blob | null> {
    return (await this.lerChaveiro(entrada)) ?? this.lerReserva(entrada);
  }

  private lerReserva(entrada: string): Blob | null {
    const arquivo = this.reserva(entrada);
    if (!arquivo) return null;
    let texto: string;
    try {
      texto = fs.readFileSync(arquivo, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
    return blobDoTexto(texto, arquivo);
  }

  async gravarTexto(servico: string, valor: string): Promise<void> {
    const { argv, entrada } = comandoGravar(this.conta, servico, valor);
    const r = await this.exec.rodar(argv, { entrada: entrada ?? undefined, timeoutMs: 20_000 });
    if (r.codigo !== 0) throw new Error(`não consegui gravar no chaveiro (${servico})`);
  }

  async ler(entrada: string): Promise<Blob | null> {
    return this.lerEstrito(entrada).catch(() => null);
  }

  async gravar(entrada: string, blob: Blob): Promise<void> {
    const servico = this.nome(entrada);
    await this.gravarTexto(servico, JSON.stringify(blob));
    // conferido no chaveiro, e não no arquivo, que sai agora: o assistente também o tira quando o chaveiro volta a gravar
    if (!igualJson(await this.lerChaveiro(entrada).catch(() => null), blob)) throw new Error(`não consegui gravar no chaveiro (${servico})`);
    this.apagarReserva(entrada);
  }

  async apagar(entrada: string): Promise<void> {
    const servico = this.nome(entrada);
    const { codigo } = await this.exec.rodar(["security", "delete-generic-password", "-s", servico], { timeoutMs: 20_000 });
    this.apagarReserva(entrada);
    if (codigo === 0 || codigo === 44) return void this.presas.delete(servico); // 44: não havia nada lá
    if (!this.presas.has(servico)) this.avisar?.(`o chaveiro não apagou ${servico} (erro ${codigo}): o login que estava lá pode continuar guardado`);
    this.presas.add(servico);
  }

  async recolher(entrada: string): Promise<void> {
    if (await this.lerChaveiro(entrada)) return;
    const blob = this.lerReserva(entrada);
    if (blob) await this.gravar(entrada, blob);
  }

  private apagarReserva(entrada: string): void {
    const arquivo = this.reserva(entrada);
    if (arquivo) apagarSemErro(arquivo);
  }
}
