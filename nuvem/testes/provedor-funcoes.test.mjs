// 0.25.0: o Claude e o agy dividem a tabela de contas e, desde a 0056, o computador tem uma linha de atribuição por
// provedor. Na revisão do suporte ao agy, quatro funções que escolhem ou avisam pelo Claude liam a tabela de contas
// inteira (trilhas, sombra, folga e uso estranho) e o estado pela API esperava uma linha só de atribuição por computador
// (corrigidas na 0060). Esta guarda lê a versão mais nova de cada função e exige que quem lê `contas` ou `atribuicao` olhe
// o provedor ou esteja na lista da tabela, com o motivo de valer para os dois. Função nova: filtre, ou ponha o porquê.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const PASTA = new URL("../migracoes/", import.meta.url);
const LE_CONTAS = /\bpublic\.contas\b|\b(from|join)\s+contas\b/i;
const LE_ATRIBUICAO = /\bpublic\.atribuicao\b(?!_)|\b(from|join|update|into)\s+atribuicao\b(?!_)/i;
const OLHA_PROVEDOR = /\bprovedor\b/;

// lê a atribuição sem olhar o provedor: só por conta (a conta é de um provedor só e está em uma linha só, 0007) ou
// por computador inteiro, de propósito
const ATRIBUICAO_OS_DOIS = {
  agente_pegar_posse: "pelo par computador e conta",
  agente_marcar_login: "pelo par conta e computador",
  painel_conta: "pela conta: os computadores que a usam",
  painel_revogar_computador: "o computador revogado perde as duas linhas",
  rvz_purgar_contas_saindo: "pela conta que sai",
  painel_empresa: "pela conta; o decidir do computador roda os dois passes",
  painel_unidade: "pela conta; o decidir do computador roda os dois passes",
  rvz_atribuir_trilha: "pela conta: ela não pode estar em outra atribuição, de nenhum provedor",
  rvz_principal_segura: "a trava só se grava na linha do Claude (agente_segurar_principal) e só o Claude a consulta",
  rvz_pode_doar: "pela conta do doador: em outro computador por qualquer linha, ela não é cedida (0.28.0)",
  agente_marcar_login_proprio: "pelo par computador e conta, como o agente_marcar_login (0.28.0)",
};

const OS_DOIS = {
  resumo_dia: "resumo do dia: conta tudo o que aconteceu, das contas dos dois",
  agente_marcar_login: "por id: a conta que o agente diz",
  rvz_troca_falhou: "por id: só lê o e-mail das contas da troca",
  painel_conta: "por id: o painel edita uma conta",
  painel_desfazer_remocao: "por id: desfaz a remoção de uma conta",
  painel_conta_empresas: "por id: marca os projetos de uma conta; quem escolhe a da trilha filtra (rvz_candidatas_trilha)",
  agente_pegar_posse: "por id: a posse de uma conta, de qualquer provedor",
  agente_trilhas: "a escolha é da rvz_decidir_trilha, pelas candidatas da trilha (filtradas)",
  painel_empresa: "edita o projeto; a lista do transbordo só serve pelas candidatas da trilha (filtradas)",
  rvz_atribuir_trilha: "por id: grava a conta que a escolha (filtrada) deu",
  // api_trocar saiu da lista na 0.26.0: com as recusas do painel (0062), ela olha o provedor
  painel_computador_preferida: "por id; a preferida só vale no passe do Claude, que filtra as candidatas (0057)",
  rvz_purgar_contas_saindo: "apaga a conta que saiu do Reveza, de qualquer provedor",
  rvz_decidir_trilha: "escolhe pelas candidatas da trilha (filtradas na 0060)",
  rvz_serve_principal: "por id; quem chama é o passe, que já é de um provedor",
  painel_unidade: "edita o projeto; quem escolhe a conta filtra",
  rvz_vence_logo: "por id: quando a semana de uma conta vence",
  vigiar: "o aviso de conta sem login vale para os dois",
  rvz_escolher: "as candidatas e o socorro já vêm do p_provedor; a junção com contas só lê a reserva",
  rvz_fora_da_regra: "por id: o limite da semana e a agenda de uma conta, de qualquer provedor (0.26.0)",
  rvz_sem_login_para: "por id: o login comum de uma conta, de qualquer provedor (0.28.0)",
  rvz_serve_dormindo: "por id: a conta vem da linha do Claude de quem está fora do ar (rvz_pode_ceder_dormindo, 0.32.0)",
};

function funcoesMaisNovas() {
  const ultimo = new Map();
  for (const nome of readdirSync(PASTA).filter((n) => n.endsWith(".sql")).sort()) {
    const texto = readFileSync(new URL(nome, PASTA), "utf8");
    for (const parte of texto.split(/(?=create or replace function public\.)/).slice(1)) {
      const m = /^create or replace function public\.(\w+)\(/.exec(parte);
      if (!m) continue;
      const fim = /\$\$[\s\S]*?\$\$/.exec(parte);
      ultimo.set(m[1], { arquivo: nome, corpo: fim ? parte.slice(0, fim.index + fim[0].length) : parte });
    }
  }
  return ultimo;
}

function semProvedor(le, lista) {
  const ruins = [];
  for (const [nome, { arquivo, corpo }] of funcoesMaisNovas()) {
    if (!le.test(corpo) || OLHA_PROVEDOR.test(corpo) || lista[nome]) continue;
    ruins.push(`${nome} (${arquivo})`);
  }
  return ruins;
}

function sobras(le, lista) {
  const todas = funcoesMaisNovas();
  return Object.keys(lista).filter((n) => !todas.has(n) || !le.test(todas.get(n).corpo) || OLHA_PROVEDOR.test(todas.get(n).corpo));
}

test("a guarda reconhece quem lê as tabelas, com ou sem o esquema na frente", () => {
  for (const t of ["from public.contas c", "join contas co on", "FROM contas", "update public.contas set"]) assert.ok(LE_CONTAS.test(t), t);
  for (const t of ["from public.contas_saindo", "public.contas_email_provedor_organizacao", "as contas,"]) assert.ok(!LE_CONTAS.test(t), t);
  for (const t of ["from public.atribuicao a", "update atribuicao set", "into atribuicao ("]) assert.ok(LE_ATRIBUICAO.test(t), t);
  for (const t of ["from public.atribuicao_trilhas t", "insert into public.atribuicao_trilhas ("]) assert.ok(!LE_ATRIBUICAO.test(t), t);
});

test("toda função que lê a tabela de contas olha o provedor ou diz por que vale para os dois", () => {
  assert.deepEqual(semProvedor(LE_CONTAS, OS_DOIS), [], "filtre `c.provedor` ou ponha a função em OS_DOIS com o motivo");
});

test("toda função que lê a atribuição olha o provedor ou diz por que vale para os dois", () => {
  assert.deepEqual(semProvedor(LE_ATRIBUICAO, ATRIBUICAO_OS_DOIS), [],
    "o computador tem uma linha por provedor: filtre `provedor` ou ponha a função em ATRIBUICAO_OS_DOIS com o motivo");
});

test("as listas dos dois não guardam função que já olha o provedor, que não lê a tabela ou que não existe mais", () => {
  assert.deepEqual(sobras(LE_CONTAS, OS_DOIS), []);
  assert.deepEqual(sobras(LE_ATRIBUICAO, ATRIBUICAO_OS_DOIS), []);
});
