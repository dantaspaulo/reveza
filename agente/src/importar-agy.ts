// Importação das contas do agy a partir de uma pasta de tokens salvos (`reveza agy importar --de <pasta>`).
//
// No servidor/computador onde o agy já rodou com várias contas, cada conta tem um token salvo num arquivo da
// pasta (no servidor do Douglas: `/root/.gemini/antigravity-cli/contas/<nome>`, um arquivo por conta, no mesmo
// formato do `antigravity-oauth-token`). Esta importação registra cada arquivo como uma conta do agy em
// `~/.reveza/contas-agy/<id>`, sem tocar em nada na origem.
//
// O e-mail da conta, nesta ordem: (1) o PRÓPRIO arquivo de token o declara (`id_token_email`, que o agy
// grava no login — provado nos arquivos reais do servidor em 30/11/2026); (2) o token é o da conta ativa
// agora → o e-mail vem da ApiAgy (o /usage dela; no agy 1.5.x ele não traz e-mail, fica a tentativa);
// (3) o nome do arquivo é um e-mail → é ele; (4) sem nenhum, a conta entra sem e-mail e o relatório avisa
// (renomear o arquivo para o e-mail resolve). Duplicata nunca: quem já existe pelo e-mail tem o token
// atualizado, e o mesmo token (pelo hash dele) nunca entra duas vezes.

import * as fs from "node:fs";
import * as path from "node:path";
import type { Perfil } from "./anthropic.js";
import { emailDoTokenDe, expiraEmDe, hashTokenDe, oauthDe, type Blob } from "./credenciais/blob.js";
import { PRINCIPAL, type Credenciais } from "./credenciais/tipos.js";
import { provedorDe, type EstadoLocal } from "./estado.js";
import type { Trocador } from "./troca.js";

export interface ContaImportadaAgy {
  arquivo: string;
  email: string | null;
  id: string;
  resultado: "nova" | "atualizada" | "ja-existe";
}

export interface RelatorioImportacaoAgy {
  contas: ContaImportadaAgy[];
  avisos: string[];
}

const PARECE_EMAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;

export async function importarContasAgy(o: {
  de: string;
  /** O que o painel pediu, num login feito por ele. */
  pedido?: { email: string; contaId: string | null };
  estado: EstadoLocal;
  trocador: Trocador;
  cred: Credenciais;
  salvar: () => void;
}): Promise<RelatorioImportacaoAgy> {
  const rel: RelatorioImportacaoAgy = { contas: [], avisos: [] };
  let arquivos: string[];
  try {
    arquivos = fs
      .readdirSync(o.de, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith("."))
      .map((e) => e.name)
      .sort();
  } catch {
    throw new Error(`não consegui ler a pasta de tokens do agy: ${o.de}`);
  }
  if (!arquivos.length) rel.avisos.push(`nenhum arquivo de token em ${o.de}`);

  // o hash do token ativo agora: é ele que deixa a ApiAgy dizer o e-mail de um dos arquivos (o /usage é da ativa)
  const ativo = await o.cred.ler(PRINCIPAL).catch(() => null);
  const hashAtivo = hashTokenDe(ativo, "agy");

  const contasAgy = () => Object.values(o.estado.contas).filter((c) => provedorDe(c) === "agy");

  for (const nome of arquivos) {
    const caminho = path.join(o.de, nome);
    let blob: Blob | null = null;
    try {
      const v = JSON.parse(fs.readFileSync(caminho, "utf8"));
      if (v && typeof v === "object" && !Array.isArray(v)) blob = v as Blob;
    } catch {
      blob = null;
    }
    if (!blob || !oauthDe(blob, "agy").accessToken) {
      rel.avisos.push(`${nome}: não é um token do agy (sem token de acesso); pulei`);
      continue;
    }
    const hash = hashTokenDe(blob, "agy");

    // o mesmo token já guardado em alguma conta do agy: não entra de novo
    let repetida: string | null = null;
    for (const c of contasAgy()) {
      const guardado = await o.cred.ler(c.pasta).catch(() => null);
      if (hash && hashTokenDe(guardado, "agy") === hash) {
        repetida = c.id;
        break;
      }
    }
    if (repetida) {
      // já existe, mas pode ter entrado sem nome: o e-mail que o arquivo declara vira o nome dela agora
      const c = o.estado.contas[repetida]!;
      if (!c.email) c.email = emailDoTokenDe(blob, "agy") ?? c.email;
      rel.contas.push({ arquivo: nome, email: c.email || null, id: repetida, resultado: "ja-existe" });
      continue;
    }

    // de quem é este token?
    let email: string | null = emailDoTokenDe(blob, "agy");
    if (!email && hash && hash === hashAtivo) {
      const perfil = await o.trocador.identidade(blob).catch(() => null);
      email = perfil?.email?.toLowerCase() ?? null;
    }
    if (!email) {
      const doNome = nome.replace(/\.(json|txt|token)$/i, "").trim().toLowerCase();
      if (PARECE_EMAIL.test(doNome)) email = doNome;
    }

    // conta que já existe pelo e-mail: o token dela é atualizado, não nasce outra
    if (email) {
      const existente = o.estado.contas[o.trocador.contaDoLogin(email, o.pedido ?? null) ?? ""];
      if (existente) {
        await o.cred.gravar(existente.pasta, blob);
        existente.email = email; // a pedida pode estar aqui sem nome
        existente.tokenExpiraEm = expiraEmDe(blob, "agy") || existente.tokenExpiraEm;
        Object.assign(existente, { precisaLogin: false, erro: null }); // o login é outro
        rel.contas.push({ arquivo: nome, email, id: existente.id, resultado: "atualizada" });
        continue;
      }
    }

    const perfil: Perfil = { accountUuid: null, email: email ?? "", orgUuid: null, org: null, orgTipo: null, tier: null };
    const pasta = o.trocador.novaPasta();
    try {
      await o.cred.gravar(pasta, blob);
    } catch (e) {
      fs.rmSync(pasta, { recursive: true, force: true }); // sem o login dentro, não há conta: antes ela entrava na lista vazia (0.33.5)
      throw e;
    }
    const id = o.trocador.registrar(perfil, pasta, blob);
    if (!email) {
      rel.avisos.push(
        `${nome}: importada sem e-mail descoberto (o arquivo não declara id_token_email, o /usage não disse e o nome do arquivo não é um e-mail). Renomeie o arquivo para o e-mail da conta e importe de novo para ela ganhar o nome certo.`,
      );
    }
    rel.contas.push({ arquivo: nome, email, id, resultado: "nova" });
  }
  if (rel.contas.length) o.salvar();
  return rel;
}
