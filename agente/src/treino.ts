// Treino de incêndio (0.24.0): antes de precisar, provar que a troca de conta anda neste computador.
//
// Duas provas, sem tocar conta nenhuma:
// - a chave do cofre deste computador é a da instalação (a impressão dela é a que a nuvem guarda): sem isso, o login que
//   vem do cofre não abre e este computador não manda login para lá;
// - o lugar dos logins (o chaveiro no macOS, o arquivo nos outros) grava, lê e apaga um login de mentira, numa entrada só
//   do treino (`~/.reveza/treino-de-incendio*`), que nunca é a principal nem a pasta de uma conta: é o que a troca faz
//   com o login de verdade, e um chaveiro trancado só apareceria na hora de trocar.
// Nunca lê nem grava o login em uso ou o de outra conta, nunca renova token, não gasta uso de conta. O login de mentira
// não tem nada de verdade e nunca vai ao registro nem ao painel: o treino só diz ok, aviso ou falha.

import * as fs from "node:fs";
import type { Conferencia } from "./doctor.js";
import type { Blob } from "./credenciais/blob.js";
import type { Credenciais } from "./credenciais/tipos.js";
import { impressaoDaChave } from "./ligar.js";
import { t } from "./i18n.js";

/** De quanto em quanto o agente treina sozinho (num momento calmo). */
export const TREINO_S = 24 * 3600;

export interface DepsTreino {
  /** As credenciais que a troca usa (no modo sombra, as que não gravam: o treino também não grava). */
  cred: Credenciais;
  /** A chave do cofre deste computador (null: sem chave, instalação sem nuvem ou ainda não ligada). */
  chave: () => Promise<Buffer | null>;
  /** A impressão da chave da instalação, como a nuvem diz agora (null: sem nuvem ou sem resposta). Só lê. */
  impressaoDaInstalacao: () => Promise<string | null>;
  /** A entrada do treino: uma pasta só dele, fora de ~/.reveza/contas. */
  pasta: string;
  agora: () => number;
}

const MARCA = "treino-nao-e-login";

/** O login de mentira: o formato de um login, sem nada que sirva para entrar em lugar nenhum. */
function loginDeTreino(): Blob {
  return { claudeAiOauth: { accessToken: MARCA, refreshToken: MARCA, expiresAt: 0, scopes: [] } } as unknown as Blob;
}

const NOME = () => t("Treino de troca", "Switch drill");

function hora(epoch: number): string {
  const d = new Date(epoch * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export async function treinar(d: DepsTreino): Promise<Conferencia> {
  const partes: string[] = [];
  let situacao: Conferencia["situacao"] = "ok";
  let fazer: string | undefined;
  const falhar = (detalhe: string, oQueFazer: string) => {
    partes.push(detalhe);
    if (situacao !== "falha") fazer = oQueFazer;
    situacao = "falha";
  };

  // 1. a chave do cofre
  const k = await d.chave().catch(() => null);
  if (k) {
    const daInstalacao = await d.impressaoDaInstalacao().catch(() => null);
    if (!daInstalacao) partes.push(t("chave do cofre não conferida (a nuvem não respondeu agora)", "vault key not checked (the cloud did not answer now)"));
    else if (daInstalacao === impressaoDaChave(k)) partes.push(t("a chave do cofre é a da instalação", "the vault key is the installation's"));
    else {
      falhar(
        t("a chave do cofre deste computador não é a da instalação: o login que vem do cofre não abre aqui", "this computer's vault key is not the installation's: logins from the vault do not open here"),
        t("ligue este computador de novo pelo painel (Computadores, Ligar computador novo) ou com reveza ligar", "link this computer again from the panel (Computers, Link new computer) or with reveza ligar"),
      );
    }
  }

  // 2. o lugar dos logins: grava, lê e apaga o login de mentira, na entrada do treino
  if (d.cred.tipo === "sombra") {
    partes.push(t("modo sombra: o lugar dos logins não entra no treino (a troca também não grava)", "shadow mode: the sign-in store is left out of the drill (switching does not write either)"));
  } else {
    const lugar = d.cred.nome(d.pasta);
    const conserto = t("destrave o chaveiro do sistema (ou confira a permissão da pasta ~/.reveza) e rode reveza doctor de novo", "unlock the system keychain (or check the permission of the ~/.reveza folder) and run reveza doctor again");
    let gravou = false;
    try {
      fs.mkdirSync(d.pasta, { recursive: true, mode: 0o700 });
      await d.cred.gravar(d.pasta, loginDeTreino());
      gravou = true;
    } catch (e) {
      falhar(
        t(`o lugar dos logins não aceitou gravar (${semMarca((e as Error).message)}): a troca de conta não conseguiria pôr o login novo`, `the sign-in store did not accept a write (${semMarca((e as Error).message)}): switching accounts could not put the new sign-in in place`),
        conserto,
      );
    }
    let igual = false;
    if (gravou) {
      const lido = await d.cred.ler(d.pasta).catch(() => null);
      igual = lido?.claudeAiOauth?.accessToken === MARCA;
      if (!igual) falhar(t(`o login de treino não voltou igual do lugar dos logins (${lugar})`, `the drill sign-in did not come back the same from the sign-in store (${lugar})`), conserto);
    }
    // a entrada do treino sai sempre, também depois de uma falha no meio
    await d.cred.apagar(d.pasta).catch(() => undefined);
    const sobrou = await d.cred.ler(d.pasta).catch(() => null);
    if (gravou && igual && !sobrou) partes.push(t("o lugar dos logins grava, lê e apaga", "the sign-in store writes, reads and deletes"));
    else if (sobrou) {
      partes.push(t("o login de treino não saiu do lugar dos logins (o próximo treino usa a mesma entrada)", "the drill sign-in was not removed from the sign-in store (the next drill reuses the same entry)"));
      if (situacao === "ok") situacao = "aviso";
    }
  }

  const c: Conferencia = { id: "treino", nome: NOME(), situacao, detalhe: `${t("em", "at")} ${hora(d.agora())}: ${partes.join("; ")}` };
  if (fazer) c.fazer = fazer;
  return c;
}

/** O treino que estourou (um erro fora do esperado): vira falha com o motivo, sem derrubar quem chamou. */
export function treinoQuebrou(e: unknown, agora: number): Conferencia {
  return {
    id: "treino",
    nome: NOME(),
    situacao: "falha",
    detalhe: `${t("em", "at")} ${hora(agora)}: ${t("o treino parou no meio", "the drill stopped midway")} (${semMarca((e as Error)?.message ?? String(e))})`,
    fazer: t("rode reveza doctor neste computador e veja o registro (~/.reveza/logs)", "run reveza doctor on this computer and see the log (~/.reveza/logs)"),
  };
}

/** Mensagem de erro sem o login de mentira (uma credencial que ecoa o que recebeu não leva nada dele ao painel). */
function semMarca(texto: string): string {
  return texto.replaceAll(MARCA, "…").slice(0, 200);
}
