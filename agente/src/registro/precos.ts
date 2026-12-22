// Preço equivalente pela tabela pública da API, em dólar por milhão de tokens: (entrada, saída, leitura de cache).
// Escrita de cache: 1,25x a entrada (5 min) e 2x (1 h). É uma ESTIMATIVA do que a mesma conversa custaria pela API:
// na assinatura não se paga por token. Tabela herdada do registro de uso que já roda (cache de 06/10/2026).

export const PRECOS: Record<string, [number, number, number]> = {
  // a 5.2 (10/11/2026): sem ela na tabela, o nome caía no "claude-fable-5" e a leitura de cache saía a 1,00 (5x)
  "claude-fable-5-2": [8.0, 40.0, 0.2],
  "claude-mythos-5-2": [8.0, 40.0, 0.2],
  "claude-fable-5-1": [10.0, 50.0, 0.25],
  "claude-mythos-5-1": [10.0, 50.0, 0.25],
  "claude-fable-5": [10.0, 50.0, 1.0],
  "claude-mythos-5": [10.0, 50.0, 1.0],
  // a 5.6 (22/12/2026): o mesmo caso, caía no "claude-opus-5" e o custo saía uma vez e meia o de tabela
  "claude-opus-5-6": [4.0, 20.0, 0.2],
  "claude-opus-5-5": [4.0, 20.0, 0.2],
  "claude-opus-5": [5.0, 25.0, 0.5],
  "claude-opus-4-8": [5.0, 25.0, 0.5],
  "claude-opus-4-7": [5.0, 25.0, 0.5],
  "claude-opus-4-6": [5.0, 25.0, 0.5],
  "claude-sonnet-5-6": [2.0, 10.0, 0.1],
  "claude-sonnet-5-5": [2.0, 10.0, 0.1],
  "claude-sonnet-5": [2.0, 10.0, 0.2],
  "claude-sonnet-4-6": [3.0, 15.0, 0.3],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
  "claude-haiku-4-5": [1.0, 5.0, 0.1],
};
export const PRECO_PADRAO = "claude-opus-5-5";
/** Preço por faixa: com o pedido (entrada + cache) acima do limite, vale a outra tabela (o Haiku 5.5, acima de 100 mil). */
const FAIXA: Record<string, { acima: number; precos: [number, number, number] }> = {
  "claude-haiku-5-5": { acima: 100_000, precos: [0.5, 2.5, 0.05] },
};
const RAPIDO_X: Record<string, number> = {
  "claude-opus-5-6": 2.0,
  "claude-opus-5-5": 2.0,
  "claude-opus-5": 2.0,
  "claude-opus-4-8": 2.0,
  "claude-fable-5-2": 2.0,
  "claude-mythos-5-2": 2.0,
};
const POR_TAMANHO = Object.keys(PRECOS).sort((a, b) => b.length - a.length);
/** O que sobra do nome é outra versão ("-6"), e não um sufixo de data ("-20261001"). */
const OUTRA_VERSAO = /^-?\d{1,2}(?!\d)/;

export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
  speed?: string;
}

/** O nome da tabela de preços para um modelo como a transcrição o grava (com sufixo de data, [1m] etc.). */
export function familia(modelo: string | null | undefined): string | null {
  const m = (modelo ?? "").toLowerCase().split("[")[0]!;
  // versão que a tabela ainda não tem não é a anterior: fica com o nome dela, e o preço sai estimado
  for (const nome of POR_TAMANHO) if (m.startsWith(nome) && !OUTRA_VERSAO.test(m.slice(nome.length))) return nome;
  return null;
}

/** Para a versão que a tabela não tem: o preço da mais nova da mesma linha (a primeira dela na tabela). */
function parente(modelo: string | null | undefined): string | undefined {
  const linha = /^claude-[a-z]+-/.exec((modelo ?? "").toLowerCase())?.[0];
  return linha && Object.keys(PRECOS).find((n) => n.startsWith(linha));
}

export interface Tokens {
  ent: number;
  sai: number;
  c5: number;
  c1h: number;
  cl: number;
}

export function tokens(u: Usage): Tokens {
  const cc = u.cache_creation ?? {};
  let c5 = cc.ephemeral_5m_input_tokens;
  let c1h = cc.ephemeral_1h_input_tokens;
  if (c5 === undefined && c1h === undefined) {
    c5 = u.cache_creation_input_tokens ?? 0;
    c1h = 0;
  }
  return { ent: u.input_tokens ?? 0, sai: u.output_tokens ?? 0, c5: c5 ?? 0, c1h: c1h ?? 0, cl: u.cache_read_input_tokens ?? 0 };
}

// Os outros assistentes (0.30.0), em dólar por milhão: (entrada sem cache, leitura de cache, escrita de cache, saída).
// Tabelas públicas da OpenAI (developers.openai.com/api/docs/pricing) e do Google (ai.google.dev/gemini-api/docs/pricing),
// como em dezembro de 2026, no preço de contexto normal (o de contexto longo fica de fora: é estimativa, como a do
// Claude). Modelo fora da tabela vale o padrão do provedor e sai como estimado.
export const PRECOS_OUTROS: Record<string, Record<string, [number, number, number, number]>> = {
  openai: {
    "gpt-6.3-astra": [8.0, 0.4, 10.0, 40.0],
    "gpt-6.2-sol": [2.0, 0.1, 2.5, 10.0],
    "gpt-6.1-sol": [2.0, 0.1, 2.5, 10.0],
    "gpt-6.1-terra": [1.0, 0.05, 1.25, 5.0],
    "gpt-6-sol": [2.0, 0.2, 2.5, 10.0],
    "gpt-6-luna": [0.1, 0.01, 0.125, 0.5],
    "gpt-5.6-sol": [4.0, 0.4, 5.0, 20.0],
    "gpt-5.6-terra": [2.0, 0.2, 2.5, 12.0],
  },
  gemini: {
    "gemini-4-hydrogen": [1.5, 0.075, 0, 7.5],
  },
};
const PADRAO_OUTROS: Record<string, string> = { openai: "gpt-6.2-sol", gemini: "gemini-4-hydrogen" };

/** US$ equivalentes de uma resposta de outro provedor; tokens: entrada sem cache, leitura e escrita de cache, saída. */
export function custoOutro(
  provedor: string,
  modelo: string | null | undefined,
  t: { ent: number; cl: number; cw: number; sai: number },
): { usd: number; estimado: boolean } {
  const tabela = PRECOS_OUTROS[provedor] ?? {};
  const m = (modelo ?? "").toLowerCase();
  const nome = Object.keys(tabela)
    .sort((a, b) => b.length - a.length)
    .find((n) => m.startsWith(n));
  const precos = tabela[nome ?? PADRAO_OUTROS[provedor] ?? ""] ?? [0, 0, 0, 0];
  const [entrada, leitura, escrita, saida] = precos;
  const usd = (t.ent * entrada + t.cl * leitura + t.cw * escrita + t.sai * saida) / 1_000_000;
  return { usd, estimado: nome === undefined };
}

/** US$ equivalentes de uma resposta e se foi estimado (modelo fora da tabela usa o preço padrão). */
export function custo(u: Usage, modelo: string | null | undefined): { usd: number; estimado: boolean } {
  const nome = familia(modelo);
  const t = tokens(u);
  const faixa = FAIXA[nome ?? ""];
  const [entrada, saida, leitura] =
    faixa && t.ent + t.c5 + t.c1h + t.cl > faixa.acima ? faixa.precos : PRECOS[nome ?? parente(modelo) ?? PRECO_PADRAO]!;
  const x = u.speed === "fast" ? (RAPIDO_X[nome ?? ""] ?? 1) : 1;
  const usd = ((t.ent * entrada + t.sai * saida + t.c5 * entrada * 1.25 + t.c1h * entrada * 2 + t.cl * leitura) / 1_000_000) * x;
  return { usd, estimado: nome === null };
}
