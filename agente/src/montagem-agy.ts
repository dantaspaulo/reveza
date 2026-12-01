// A montagem das peças do provedor agy: as credenciais do arquivo de token dele, a CLI dele e a API de uso dele,
// e um Trocador com o mesmo motor do Claude apontado para elas (troca.ts, provedor "agy").
//
// Na v2 o Agente (agente.ts) instancia este segundo Trocador sobre o mesmo estado — a ativa e os relógios dele
// são os campos próprios do estado (`ativaAgy` etc.) — e roda o ciclo dele (`cicloAgy`/`agirAgy`, decisão local
// sobre a vista do provedor). Este módulo segue sendo o ponto único de fiação das peças.

import { ApiAgy } from "./api-agy.js";
import { AgyCli } from "./agycli.js";
import { ClaudeJson } from "./claudejson.js";
import type { Caminhos } from "./config.js";
import { CredenciaisAgyArquivo } from "./credenciais/agy.js";
import type { EstadoLocal } from "./estado.js";
import { Trocador, type Ganchos } from "./troca.js";
import type { Executor } from "./util/executor.js";
import type { Log } from "./util/log.js";
import type { Relogio } from "./util/tempo.js";

export function pecasAgy(exec: Executor, c: Caminhos) {
  const cred = new CredenciaisAgyArquivo(c.principalAgyDir);
  const cli = new AgyCli(exec);
  const api = new ApiAgy(exec, cli.binario());
  return { cred, cli, api };
}

/** Um Trocador do agy pronto: mesmo motor, peças do agy, contas na pasta `contas-agy` e token ativo no lugar dele. */
export function novoTrocadorAgy(o: {
  estado: EstadoLocal;
  c: Caminhos;
  exec: Executor;
  relogio: Relogio;
  log: Log;
  salvar: () => void;
  ganchos?: Ganchos;
}): Trocador {
  const { cred, cli, api } = pecasAgy(o.exec, o.c);
  return new Trocador(
    o.estado,
    cred,
    api,
    cli,
    // o .claude.json não participa no agy (o Trocador nem o lê com provedor "agy"); a peça vai porque a
    // assinatura pede, e fica sem uso
    new ClaudeJson(o.relogio, false, o.log),
    o.c,
    o.relogio,
    o.log,
    o.ganchos ?? { podeRenovar: () => true },
    o.salvar,
    "agy",
  );
}
