// FonteSupabase: o painel contra o banco da instalação (nuvem/migracoes). Leitura direta nas tabelas, com a segurança
// de linha decidindo o que cada um vê (convites, alertas, webhooks e auditoria só para administrador; chaves de API
// sem a coluna do resumo). Escrita só pelas funções painel_* (parâmetros p_*), que conferem papel e aal2.
// Os testes desta fonte ficam para quando houver um banco de pé para o painel; a demonstração usa a FonteDemo.

import type { PostgrestError } from "@supabase/supabase-js"

import { supabase } from "./cliente"
import { rotuloDestino } from "./rotulos"
import { codigoDeAcesso } from "../lib/ligacao"
import { trocaDoEvento } from "../lib/empresas"
import { prioridadeDe } from "../lib/prioridade"
import { lerConselhoNuvem, type RespostaConselho } from "../lib/conselho"
import {
  ErroPainel,
  type CamposConta,
  type CamposEmpresa,
  type CamposUnidade,
  type PassoUnidade,
  type Fonte,
  type Recursos,
  type RespostaTroca,
  type ResultadoNuvem,
} from "./fonte"
import type {
  AcaoComando,
  Alerta,
  ChaveApi,
  Comando,
  ConfigTroca,
  Conta,
  Computador,
  DadosEmpresas,
  Empresa,
  Convite,
  EscopoChave,
  Eu,
  Evento,
  EventoAlerta,
  Idioma,
  Instantaneo,
  Intervalo,
  ItemDiagnostico,
  EstadoLigacao,
  Janela,
  LinhaUso,
  MotivoRecusaLigacao,
  Membro,
  AssistenteDoComputador,
  ModoAssistente,
  ModoAtualizar,
  NovoAlerta,
  Papel,
  PontoHistorico,
  PrioridadeProjeto,
  RegistroAuditoria,
  RegraPasta,
  SecaoOpenBot,
  SessaoAberta,
  SessaoUso,
  TrocaUso,
  EstadoNuvem,
  VezAtualizacao,
  EtapaAtualizacao,
  WebhookSaida,
} from "./tipos"

type Linha = Record<string, unknown>

const PAGINA = 1000

/** As colunas do uso, da nuvem mais nova à mais antiga: sem a pasta antes da 0036, sem os agentes antes da 0030. */
const COLUNAS_USO = [
  "hora,conta_id,computador_id,projeto,pasta,modelo,respostas,entrada,saida,cache_escrita,cache_leitura,usd,agentes",
  "hora,conta_id,computador_id,projeto,modelo,respostas,entrada,saida,cache_escrita,cache_leitura,usd,agentes",
  "hora,conta_id,computador_id,projeto,modelo,respostas,entrada,saida,cache_escrita,cache_leitura,usd",
]

/** A configuração que o banco grava na instalação (0001_base.sql): troca automática começa DESLIGADA. */
export const CONFIG_PADRAO: ConfigTroca = {
  auto: false,
  modo: "limiar",
  aviso: 90,
  troca: 95,
  rodizioMinutos: 90,
  rodizioOrdem: "aleatoria",
  intervaloS: 5,
  retomarTerminal: false,
  esperaEntreTrocasS: 90,
  fuso: "America/Sao_Paulo",
  exigirDuasEtapas: false,
  atualizarSozinho: "desligada",
  assistenteAtualizar: "padrao",
  criticas: false,
  criticasGatilho: 75,
  aproveitarVencer: false,
  aproveitarHoras: 48,
  prioridadeGatilho: 75,
  atualizacaoObservarMin: 60,
  cederDormindo: false,
  atualizacaoVez: null,
  atualizacaoEtapa: null,
  nuvem: null,
  proximoRodizioEm: null,
}

type CampoGravavel = Exclude<keyof ConfigTroca, "proximoRodizioEm" | "atualizacaoVez" | "atualizacaoEtapa" | "nuvem">

/** O jeito de atualizar sozinho a partir do valor do banco: false/true de antes da escolha, ou o nome (0020). */
export function modoAtualizar(valor: unknown): ModoAtualizar {
  if (valor === true || valor === "madrugada") return "madrugada"
  if (valor === "assim_que_sair") return "assim_que_sair"
  return "desligada"
}

/** O que o painel grava: false e true para os jeitos de antes (os agentes anteriores à 0.2.1 entendem), o nome no novo. */
/** A escolha do assistente gravada na nuvem; valor que não se conhece (ou nuvem de antes da 0.8.0) é o padrão. */
export function modoAssistente(valor: unknown): ModoAssistente {
  return valor === "sozinho" || valor === "manual" ? valor : "padrao"
}

export function valorDoModo(modo: ModoAtualizar): boolean | string {
  return modo === "madrugada" ? true : modo === "assim_que_sair" ? "assim_que_sair" : false
}

/** A vez de atualizar sozinho (config `atualizacao_vez`, escrita pelo banco): só o que a tela usa, conferido. */
export function paraVez(v: unknown): VezAtualizacao | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null
  const x = v as Record<string, unknown>
  const semver = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/
  if (typeof x.computador !== "string" || typeof x.para !== "string" || !semver.test(x.para)) return null
  if (x.estado !== "em_andamento" && x.estado !== "concluida" && x.estado !== "falhou") return null
  const desde = typeof x.desde === "string" ? Date.parse(x.desde) : NaN
  if (!Number.isFinite(desde)) return null
  return { computadorId: x.computador, para: x.para, estado: x.estado, desde: new Date(desde).toISOString() }
}

/** A etapa da atualização (config `atualizacao_etapa`, escrita pelo banco, 0.24.0): só o que a tela usa, conferido. */
export function paraEtapa(v: unknown): EtapaAtualizacao | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null
  const x = v as Record<string, unknown>
  if (typeof x.computador !== "string" || typeof x.para !== "string" || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(x.para)) return null
  if (x.estado !== "observando" && x.estado !== "aprovada" && x.estado !== "falhou") return null
  const desde = typeof x.desde === "string" ? Date.parse(x.desde) : NaN
  if (!Number.isFinite(desde)) return null
  const s = typeof x.presente_s === "number" && Number.isFinite(x.presente_s) && x.presente_s > 0 ? x.presente_s : 0
  return { para: x.para, computadorId: x.computador, estado: x.estado, desde: new Date(desde).toISOString(), presenteMin: Math.floor(s / 60) }
}

const SEMVER = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/
const versaoOuNull = (v: unknown) => (typeof v === "string" && SEMVER.test(v) ? v : null)
const textoOuNull = (v: unknown, max = 300) => (typeof v === "string" && v ? v.slice(0, max) : null)
const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/**
 * A nuvem e o painel (0021), a partir da configuração: só o que a tela usa, conferido. Nuvem de antes da 0.3.0 (sem
 * nada disso): versão null, e a tela diz o que fazer.
 */
export function paraNuvem(porChave: Map<string, unknown>): EstadoNuvem {
  const at = objeto(porChave.get("nuvem_atualizacao"))
  const pub = objeto(porChave.get("publicado"))
  const vez = objeto(porChave.get("publicacao_vez"))
  const estadoAt = at.estado === "atualizando" || at.estado === "atualizada" || at.estado === "falhou" ? at.estado : null
  const estadoVez = vez.estado === "em_andamento" || vez.estado === "concluida" || vez.estado === "falhou" ? vez.estado : null
  const impressoes: EstadoNuvem["impressoes"] = {}
  for (const [v, x] of Object.entries(objeto(porChave.get("impressoes")))) {
    if (!SEMVER.test(v)) continue
    const o = objeto(x)
    impressoes[v] = { funcoes: textoOuNull(o.funcoes, 80) ?? undefined, painel: textoOuNull(o.painel, 80) ?? undefined }
  }
  return {
    versao: versaoOuNull(porChave.get("nuvem_versao")),
    atualizacao: estadoAt
      ? { estado: estadoAt, de: versaoOuNull(at.de), para: versaoOuNull(at.para), desde: textoOuNull(at.desde, 40), motivo: textoOuNull(at.motivo) }
      : null,
    publicado: { funcoes: versaoOuNull(pub.funcoes), painel: versaoOuNull(pub.painel) },
    impressoes,
    completa: objeto(porChave.get("atualizacao_completa")).ligada === true,
    publicacao:
      estadoVez && versaoOuNull(vez.para)
        ? { computadorId: textoOuNull(vez.computador, 40), para: vez.para as string, estado: estadoVez, desde: textoOuNull(vez.desde, 40), motivo: textoOuNull(vez.motivo) }
        : null,
  }
}

export const CHAVES_CONFIG: Record<CampoGravavel, string> = {
  auto: "auto",
  modo: "modo",
  aviso: "aviso",
  troca: "troca",
  rodizioMinutos: "rodizio_minutos",
  rodizioOrdem: "rodizio_ordem",
  intervaloS: "intervalo_s",
  retomarTerminal: "retomar_terminal",
  esperaEntreTrocasS: "espera_entre_trocas_s",
  fuso: "fuso",
  exigirDuasEtapas: "exigir_duas_etapas",
  atualizarSozinho: "atualizar_sozinho",
  assistenteAtualizar: "assistente_atualizar",
  criticas: "criticas",
  criticasGatilho: "criticas_gatilho",
  aproveitarVencer: "aproveitar_vencer",
  aproveitarHoras: "aproveitar_horas",
  prioridadeGatilho: "prioridade_gatilho",
  atualizacaoObservarMin: "atualizacao_observar_min",
  cederDormindo: "ceder_dormindo",
}

const CAMPOS_CONTA: Record<keyof CamposConta, string> = {
  cor: "cor",
  prioridade: "prioridade",
  reserva: "reserva",
  pausada: "pausada",
  agenda: "agenda",
  tetoSemana: "teto_semana",
  modelo: "modelo",
}

/** Mensagens das funções do banco (0001 a 0004) → códigos que a tela traduz. */
const MENSAGENS: [RegExp, string][] = [
  [/dois pedidos de ligação ao mesmo tempo/i, "ligacao_dupla"],
  [/verificação em duas etapas/i, "precisa_aal2"],
  [/só administrador|só membro|permission denied/i, "sem_permissao"],
  [/aviso precisa ser menor/i, "aviso_maior_que_troca"],
  [/limiar entre/i, "limiar_fora"],
  [/rodízio de 15 a 480/i, "rodizio_fora"],
  [/intervalo de 3 a 60|tempo de atualização/i, "intervalo_fora"],
  [/espera de 30 a 3600/i, "espera_fora"],
  [/gatilho das sessões críticas/i, "criticas_fora"],
  [/a semana que renova em até 12 a 168 horas/i, "aproveitar_fora"],
  // 0.22.4 (0052)
  [/gatilho da prioridade baixa de 30 a 95/i, "prioridade_fora"],
  [/^prioridade: alta, normal ou baixa$|^só o subprojeto pode seguir a prioridade do projeto$/i, "prioridade_invalida"],
  // painel mais novo que a nuvem: a chave ainda não existe lá (ela se atualiza sozinha de hora em hora)
  [/^configuração desconhecida$/i, "config_desconhecida"],
  [/fuso desconhecido/i, "fuso_invalido"],
  [/^e-mail inválido$/i, "email_invalido"],
  [/último administrador/i, "ultimo_admin"],
  [/revogar a si mesmo/i, "nao_pode_voce"],
  [/escopo só para administrador/i, "escopo_admin"],
  [/em uso em outro computador|conta com outro computador/i, "conta_ocupada"],
  [/outro computador já prefere/i, "preferida_de_outro"],
  [/sem login guardado/i, "conta_precisa_login"],
  [/conta pausada ou sem login/i, "conta_pausada"],
  [/^este computador não tem o AGY$/i, "sem_agy"],
  // 0.26.0 (0062): a troca à mão recusa a conta fora da regra dela
  [/^a conta passou do limite da semana dela: suba o limite para usar$/i, "conta_no_teto"],
  [/^a conta está fora da agenda dela agora$/i, "conta_fora_da_agenda"],
  [/^conta esgotada: espere a janela renovar$/i, "conta_esgotada"],
  // 0.27.0 (0065): a escolha que o rvz_atribuir não fez (outra troca chegou antes) não é mais sucesso calado
  [/^a conta não pôde ser atribuída$/i, "conta_nao_atribuida"],
  [/^a conta é só de (empresas separadas ou está na trilha de uma empresa|projetos separados ou está na trilha de um projeto)$/i, "conta_reservada"],
  [/^uma sessão de (empresa ou projeto|projeto) está rodando na conta em uso: feche essa sessão antes de trocar$/i, "conta_segurada"],
  [/não tem outra para ir/i, "remover_sem_outra"],
  [/desfaça a remoção antes/i, "conta_saindo"],
  [/já saiu do Reveza/i, "conta_ja_saiu"],
  [/modelo inválido/i, "modelo_invalido"],
  [/já existe um computador com este nome/i, "nome_repetido"],
  [/nome inválido: até 60 caracteres/i, "nome_invalido"],
  [/computador novo desconhecido|computador desconhecido/i, "computador_revogado"],
  [/conta desconhecida|empresa desconhecida|projeto desconhecido|regra desconhecida/i, "nao_encontrado"],
  [/já existe (uma empresa|um projeto|um subprojeto) com esse nome/i, "empresa_repetida"],
  [/^nome inválido$/i, "nome_invalido"],
  [/padrão inválido/i, "padrao_invalido"],
  [/duplicate key|already exists|unique/i, "ja_existe"],
  [/failed to fetch|network/i, "sem_conexao"],
  [
    /chat do Telegram inválido|https e público|destino inválido|canal desconhecido/i,
    "destino_invalido",
  ],
  [/agenda inválida/i, "agenda_invalida"],
  [/ative as suas duas etapas antes/i, "exigir_sem_as_suas"],
  [/convite desconhecido, usado ou vencido/i, "convite_invalido"],
]

export function codigoDoErro(mensagem: string, codigoPg?: string): string {
  // 0.21.2 (0048): a gravação saiu de uma leitura velha e o banco recusou sem mudar nada
  if (mensagem === "o cadastro mudou; atualize antes de salvar") return "cadastro_mudou"
  // 0.20.0: o motivo da recusa do cadastro traz nomes e vai para a tela como o banco escreveu
  if (/^a pasta .+ já é de |^escolha uma conta para ligar$|^escolha um computador para este projeto$|^um (sub)?projeto ligado usa a conta|^atualize o computador .+ antes de ligar|^há sessões abertas na trilha/.test(mensagem)) return "cadastro"
  for (const [re, codigo] of MENSAGENS) if (re.test(mensagem)) return codigo
  if (codigoPg === "42501") return "sem_permissao"
  return "falha"
}

/**
 * Recusa comprovada: o banco respondeu com um erro identificado, então a transação foi desfeita e nada ficou gravado.
 * Só provam isso o SQLSTATE do Postgres (5 caracteres, como P0001 de uma função que levanta exceção, 23505, 40P01) e
 * os códigos do PostgREST, menos o PGRST001: ele avisa que a conexão com o banco caiu no meio do pedido, e a gravação
 * pode ter terminado antes. Um número de status (502, 504) também não prova nada: o pedido pode ter chegado e a
 * gravação ainda estar em curso, e aí o resultado é incerto, não recusa.
 */
function recusaComprovada(e: PostgrestError | Error | null): boolean {
  const codigo = (e as PostgrestError | null)?.code
  if (typeof codigo !== "string" || codigo === "PGRST001") return false
  return /^PGRST\d+$/.test(codigo) || /^[0-9A-Z]{5}$/.test(codigo)
}

/**
 * O identificador de uma gravação do cadastro (0.21.2). O crypto.randomUUID só existe em https ou localhost; num painel
 * servido em http na rede local, o getRandomValues (que existe sempre) monta um UUID v4 do mesmo jeito.
 */
function novaOperacao(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

function erro(e: PostgrestError | Error | null): never {
  const msg = e?.message ?? ""
  throw new ErroPainel(codigoDoErro(msg, (e as PostgrestError | null)?.code), msg, recusaComprovada(e))
}

const texto = (v: unknown) => (v === null || v === undefined ? null : String(v))
const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v))

async function tudo(
  consulta: (de: number, ate: number) => PromiseLike<{ data: Linha[] | null; error: PostgrestError | null }>
) {
  const linhas: Linha[] = []
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1)
    if (error) erro(error)
    linhas.push(...(data ?? []))
    if (!data || data.length < PAGINA) break
  }
  return linhas
}

const COLUNAS_PAINEL_USO = [
  "hora",
  "conta_id",
  "computador_id",
  "projeto",
  "pasta",
  "modelo",
  "respostas",
  "entrada",
  "saida",
  "cache_escrita",
  "cache_leitura",
  "usd",
  "agentes",
  "provedor",
] as const

/**
 * A resposta do painel_uso (0074): `{ versao: 1, colunas: [...], linhas: [[...], ...] }`, cada linha na ordem das
 * colunas. Lida pelo nome da coluna (a nuvem pode acrescentar colunas). Fora do formato: null.
 */
export function lerPainelUso(data: unknown): LinhaUso[] | null {
  if (!data || typeof data !== "object") return null
  const r = data as { versao?: unknown; colunas?: unknown; linhas?: unknown }
  if (r.versao !== 1 || !Array.isArray(r.colunas) || !Array.isArray(r.linhas)) return null
  const pos = new Map<string, number>()
  r.colunas.forEach((c, i) => typeof c === "string" && !pos.has(c) && pos.set(c, i))
  if (COLUNAS_PAINEL_USO.some((c) => !pos.has(c))) return null
  const i = (c: (typeof COLUNAS_PAINEL_USO)[number]) => pos.get(c)!
  const lidas: LinhaUso[] = []
  for (const l of r.linhas) {
    if (!Array.isArray(l)) return null
    lidas.push({
      hora: String(l[i("hora")]),
      contaId: texto(l[i("conta_id")]),
      computadorId: String(l[i("computador_id")]),
      projeto: String(l[i("projeto")] ?? ""),
      pasta: String(l[i("pasta")] ?? ""),
      modelo: String(l[i("modelo")]),
      respostas: Number(l[i("respostas")]),
      entrada: Number(l[i("entrada")]),
      saida: Number(l[i("saida")]),
      cacheEscrita: Number(l[i("cache_escrita")]),
      cacheLeitura: Number(l[i("cache_leitura")]),
      usd: Number(l[i("usd")]),
      agentes: Number(l[i("agentes")] ?? 0),
      provedor: String(l[i("provedor")] || "claude"),
    })
  }
  return lidas
}

/** O corpo JSON da resposta de uma Edge Function que respondeu com erro (o supabase-js guarda em error.context). */
async function lerCorpoDoErro(error: unknown): Promise<Record<string, unknown> | null> {
  const contexto = (error as { context?: unknown } | null)?.context
  if (!(contexto instanceof Response)) return null
  try {
    return (await contexto.clone().json()) as Record<string, unknown>
  } catch {
    return null
  }
}

/**
 * A resposta da troca à mão (0071). `pendente` vem com `ok` falso, para o painel de antes mostrar a recusa de sempre:
 * aqui ele é lido antes do `ok`. Qualquer outra recusa vira erro, como nas outras funções.
 */
export function lerTroca(r: Linha): RespostaTroca {
  if (r.ok === false && r.pendente === true)
    return { pendente: true, projeto: typeof r.projeto === "string" && r.projeto.trim() ? r.projeto.trim() : null }
  if (r.ok === false) throw recusaDaNuvem(r)
  return { pendente: false }
}

/** Chama uma função painel_*. Elas devolvem {ok, erro?}: ok falso vira erro com o código traduzível. */
async function rpc<T extends Linha = Linha>(nome: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase().rpc(nome, args)
  if (error) erro(error)
  const r = (data ?? {}) as T
  if (r && r.ok === false) throw recusaDaNuvem(r)
  return r
}

/**
 * A recusa que a função da nuvem devolve ({ ok: false, erro }) como erro da tela. Desde a 0.27.0 (0065) a recusa por
 * projeto traz também o nome dele em `projeto`, com o texto de antes em `erro` (o painel de antes segue reconhecendo);
 * com o nome, a tela diz qual projeto segura a conta. A nuvem de antes não manda o campo: fica o texto de sempre.
 */
export function recusaDaNuvem(r: Linha): ErroPainel {
  const msg = String(r.erro ?? "")
  const codigo = msg ? codigoDoErro(msg) : "falha"
  const projeto = typeof r.projeto === "string" ? r.projeto.trim() : ""
  if (codigo === "conta_reservada" && projeto) return new ErroPainel("conta_reservada_projeto", msg, true, { projeto })
  return new ErroPainel(codigo, msg, true)
}

/**
 * O diagnóstico como o agente manda ({ em: epoch em segundos, conferencias: [{ id, nome, situacao, detalhe }] }) no
 * formato das telas ({ em: ISO, itens: [{ id, ok, detalhe }] }). Aceita também o formato das telas, já pronto.
 */
export function paraDiagnostico(bruto: unknown, versao: string): Computador["diagnostico"] {
  if (!bruto || typeof bruto !== "object") return null
  const d = bruto as Record<string, unknown>
  const emBruto = d.em
  // Quem escreve o diagnóstico é um computador: valor fora do calendário não pode derrubar o painel de ninguém.
  const ms =
    typeof emBruto === "number" && Number.isFinite(emBruto)
      ? emBruto < 1e12
        ? emBruto * 1000
        : emBruto
      : typeof emBruto === "string"
        ? Date.parse(emBruto)
        : NaN
  if (!Number.isFinite(ms) || ms < 0 || ms > 8.64e15) return null
  const em = new Date(ms).toISOString()
  const lista = Array.isArray(d.itens) ? d.itens : Array.isArray(d.conferencias) ? d.conferencias : []
  const objetos = (lista as unknown[]).filter(
    (i): i is Record<string, unknown> => !!i && typeof i === "object" && !Array.isArray(i)
  )
  // texto escrito por um computador: só texto, curto (a tela nunca interpreta nada daqui)
  const curto = (v: unknown, max = 400) => (typeof v === "string" && v.trim() ? v.slice(0, max) : undefined)
  const itens = objetos.slice(0, 50).map((i) => {
    const situacao = typeof i.situacao === "string" ? i.situacao : null
    const ok = typeof i.ok === "boolean" ? i.ok : situacao === "ok" ? true : situacao === "falha" ? false : null
    const nome = curto(i.nome, 80)
    const item: ItemDiagnostico = { id: String(i.id ?? nome ?? "?").slice(0, 40), ok, nome, detalhe: curto(i.detalhe) }
    if (ok !== true && (i.conserto === true || (typeof i.conserto === "string" && i.conserto))) item.conserto = true
    const fazer = ok !== true ? curto(i.fazer) : undefined
    if (fazer) item.fazer = fazer
    const c = i.consertado as Record<string, unknown> | null | undefined
    if (c && typeof c === "object" && (c.resultado === "corrigido" || c.resultado === "nao_deu")) {
      item.consertado = { resultado: c.resultado, texto: curto(c.texto) ?? "" }
    }
    return item
  })
  const atraso = typeof d.atrasoBuscaMs === "number" ? d.atrasoBuscaMs : null
  // só X.Y.Z: o painel compara e mostra; nada daqui vai para o pedido de atualização (que leva "mais_nova")
  const semver = (v: unknown) => (typeof v === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v : null)
  const at = d.atualizacao as Record<string, unknown> | null | undefined
  const atualizacao =
    at && typeof at === "object" && semver(at.para) && typeof at.desde === "string" && Number.isFinite(Date.parse(at.desde))
      ? { para: semver(at.para)!, desde: new Date(Date.parse(at.desde)).toISOString() }
      : null
  const pn = d.precisaNuvem as Record<string, unknown> | null | undefined
  const precisaNuvem = pn && typeof pn === "object" && semver(pn.para) ? { para: semver(pn.para)! } : null
  const as = d.assistente as Record<string, unknown> | null | undefined
  const ul = as && typeof as === "object" ? (as.ultima as Record<string, unknown> | null | undefined) : null
  const assistente: AssistenteDoComputador | null =
    as && typeof as === "object"
      ? {
          versao: semver(as.versao),
          autoDesligado: as.autoDesligado === "reveza" || as.autoDesligado === "pessoa" ? as.autoDesligado : null,
          atualizando: as.atualizando === true,
          ...(as.paraVersao === true ? { paraVersao: true } : {}),
          ultima:
            ul && typeof ul === "object" && typeof ul.em === "string" && Number.isFinite(Date.parse(ul.em))
              ? {
                  em: new Date(Date.parse(ul.em)).toISOString(),
                  ok: ul.ok === true,
                  de: semver(ul.de),
                  para: semver(ul.para),
                  sozinho: ul.sozinho === true,
                  ...(semver(ul.alvo) ? { alvo: semver(ul.alvo)! } : {}),
                  ...(curto(ul.erro, 200) ? { erro: curto(ul.erro, 200) } : {}),
                }
              : null,
        }
      : null
  return {
    em,
    versao: typeof d.versao === "string" ? d.versao : versao,
    atrasoBuscaMs: atraso,
    itens,
    versaoNova: semver(d.versaoNova),
    atualizacao,
    precisaNuvem,
    assimQueSair: d.assimQueSair === true,
    assistente,
  }
}

export function idsComLogin(dados: unknown, erro: boolean): Set<string> | null {
  if (erro || !Array.isArray(dados)) return null
  const ids = new Set<string>()
  for (const item of dados) {
    if (!item || typeof item !== "object" || typeof item.conta_id !== "string" || !item.conta_id) return null
    ids.add(item.conta_id)
  }
  return ids
}

export function paraConta(l: Linha, janelas: Linha[], posse: Linha | undefined, validade: string | null = null, semModelo: Linha[] = [], cofreDisponivel: boolean | null = null, semModeloConhecido = false): Conta {
  const lidoEm =
    janelas
      .map((j) => String(j.lido_em))
      .sort()
      .pop() ?? null
  const fonte = (janelas.find((j) => String(j.lido_em) === lidoEm)?.fonte as Conta["fonte"]) ?? null
  return {
    id: String(l.id),
    email: String(l.email),
    // a coluna provedor (0056) só existe depois de a nuvem se atualizar; sem ela, a conta é do Claude
    provedor: l.provedor === "agy" ? "agy" : "claude",
    organizacao: texto(l.organizacao),
    plano: texto(l.plano),
    nivel: texto(l.nivel),
    cor: Number(l.cor ?? 0),
    prioridade: Number(l.prioridade ?? 100),
    reserva: Boolean(l.reserva),
    pausada: Boolean(l.pausada),
    agenda: Array.isArray(l.agenda) ? (l.agenda as Conta["agenda"]) : [],
    tetoSemana: numero(l.teto_semana),
    modelo: texto(l.modelo),
    precisaLogin: Boolean(l.precisa_login),
    saiEm: texto(l.sai_em),
    criadaEm: String(l.criado_em),
    janelas: janelas.map((j): Janela => ({
      tipo: j.tipo as Janela["tipo"],
      pct: numero(j.pct),
      resetEm: texto(j.reset_em),
    })),
    lidoEm,
    fonte,
    // só a data de validade do login (painel_validade_logins); o login continua cifrado no cofre
    loginExpiraEm: validade,
    // as colunas da 0078 só existem depois de a nuvem se atualizar. Sem a versão, a data é de um login que já mudou
    loginAte: l.login_ate_versao == null ? null : texto(l.login_ate),
    cofreDisponivel,
    semModeloConhecido,
    semModelo: semModelo
      .filter((s) => typeof s.ate === "string" && Date.parse(s.ate) > Date.now())
      .map((s) => ({ computadorId: String(s.computador_id), modelo: String(s.modelo).slice(0, 60), ate: String(s.ate) })),
    posse:
      posse && new Date(String(posse.expira_em)).getTime() > Date.now()
        ? {
            computadorId: String(posse.computador_id),
            motivo: posse.motivo as NonNullable<Conta["posse"]>["motivo"],
            expiraEm: String(posse.expira_em),
          }
        : null,
  }
}

async function sel(q: PromiseLike<{ data: unknown; error: PostgrestError | null }>): Promise<Linha[]> {
  const { data, error } = await q
  if (error) erro(error)
  return (data ?? []) as Linha[]
}

function paraEvento(e: Linha): Evento {
  return {
    id: Number(e.id),
    em: String(e.em),
    tipo: e.tipo as Evento["tipo"],
    texto: String(e.texto),
    dados: (e.dados as Evento["dados"]) ?? {},
  }
}

function paraComando(c: Linha): Comando {
  return {
    id: Number(c.id),
    computadorId: String(c.computador_id),
    acao: c.acao as AcaoComando,
    estado: (c.estado as Comando["estado"]) ?? "pendente",
    criadoEm: String(c.criado_em ?? new Date().toISOString()),
    resposta: (c.resposta as Comando["resposta"]) ?? null,
  }
}

/** O andamento da ligação a partir da linha do pedido (0019) e da do computador novo. */
export function faseDaLigacao(p: Linha | null, c: Linha | null, agora: Date): EstadoLigacao {
  const base = { aprovadorId: texto(p?.aprovador), expiraEm: texto(p?.expira_em), motivo: null }
  if (c && c.sistema !== "pendente" && !c.revogado) return { ...base, fase: "ligado" }
  if (p?.recusado) return { ...base, fase: "recusado", motivo: String(p.recusado) as MotivoRecusaLigacao }
  if (p?.lido_em || p?.entregue_em) return { ...base, fase: "entregue" }
  if (!p?.pedido_em) return { ...base, fase: "esperando_pedido" }
  if (p.expira_em && new Date(String(p.expira_em)).getTime() <= agora.getTime()) return { ...base, fase: "vencido" }
  return { ...base, fase: "esperando_codigo" }
}

export class FonteSupabase implements Fonte {
  readonly demo = false
  readonly recursos: Recursos = {
    testarAlerta: true,
    testarWebhook: true,
    cancelarConvite: true,
    listarSessoes: true,
    push: Boolean(import.meta.env.VITE_VAPID_PUBLICA),
  }
  private async eu(): Promise<Eu> {
    const sb = supabase()
    const { data: u, error } = await sb.auth.getUser()
    if (error || !u.user) throw new ErroPainel("sem_sessao")
    const { data: m, error: em } = await sb
      .from("membros")
      .select("papel,nome,idioma")
      .eq("user_id", u.user.id)
      .maybeSingle()
    if (em) erro(em)
    if (!m || (m.papel !== "admin" && m.papel !== "leitura")) throw new ErroPainel("nao_membro")
    const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel()
    const { data: fatores } = await sb.auth.mfa.listFactors()
    const totp = fatores?.totp.find((f) => f.status === "verified")
    return {
      userId: u.user.id,
      email: u.user.email ?? "",
      nome: (m.nome as string | null) ?? null,
      papel: m.papel as Papel,
      idioma: m.idioma === "en" ? "en" : "pt-BR",
      aal: nivel?.currentLevel === "aal2" ? "aal2" : "aal1",
      totp: totp ? { fatorId: totp.id, criadoEm: totp.created_at } : null,
    }
  }

  async carregar(): Promise<Instantaneo> {
    const sb = supabase()
    const eu = await this.eu()
    const admin = eu.papel === "admin"
    const nada = Promise.resolve([] as Linha[])
    const [
      contas,
      janelas,
      posses,
      computadores,
      atribs,
      config,
      eventos,
      membros,
      comandos,
      chaves,
      convites,
      alertas,
      webhooks,
    ] = await Promise.all([
      sel(sb.from("contas").select("*").order("prioridade")),
      sel(sb.from("uso_janelas").select("conta_id,tipo,pct,reset_em,lido_em,fonte")),
      sel(sb.from("posse").select("conta_id,computador_id,motivo,expira_em")),
      sel(
        sb
          .from("computadores")
          // "*": a conta_preferida (0024) só existe depois de a nuvem se atualizar; nuvem antiga não derruba a tela
          .select("*")
          .order("criado_em")
      ),
      // "*": a coluna provedor (0056) só existe depois de a nuvem se atualizar; nuvem antiga não derruba a tela
      sel(sb.from("atribuicao").select("*")),
      sel(sb.from("config").select("chave,valor")),
      sel(sb.from("eventos").select("id,em,tipo,texto,dados").order("em", { ascending: false }).limit(100)),
      sel(sb.from("membros").select("user_id,papel,nome,criado_em").in("papel", ["admin", "leitura"])),
      sel(
        sb
          .from("comandos")
          .select("id,computador_id,acao,estado,criado_em,resposta")
          .order("criado_em", { ascending: false })
          .limit(30)
      ),
      sel(
        sb
          .from("chaves_api")
          .select("id,nome,prefixo,escopos,criada_em,usada_em,revogada")
          .order("criada_em", { ascending: false })
      ),
      admin
        ? sel(
            sb
              .from("convites")
              .select("id,email,papel,expira_em,usado_em")
              .is("usado_em", null)
              .gt("expira_em", new Date().toISOString())
          )
        : nada,
      admin ? sel(sb.from("alertas").select("id,canal,destino,eventos,ativo")) : nada,
      admin ? sel(sb.from("webhooks_saida").select("id,url,eventos,ativo")) : nada,
    ])

    // extras que só existem a partir da migração 0008: se o banco ainda não tem, o painel segue sem eles
    const extra = async <T>(nome: string, vale: boolean): Promise<T[]> => {
      if (!vale) return []
      const { data, error } = await sb.rpc(nome)
      return error || !Array.isArray(data) ? [] : (data as T[])
    }
    const [resultadoLogins, membrosComEmail, resultadoProprios] = await Promise.all([
      sb.rpc("painel_validade_logins"),
      extra<{ user_id: string; email: string }>("painel_membros", admin && eu.aal === "aal2"),
      // 0.28.0 (0068): os logins próprios de cada computador. Nuvem antiga (sem a função) ou falha: sem a lista, e a
      // tela segue como antes (a nuvem é quem confere na troca)
      sb.rpc("painel_logins_proprios"),
    ])
    const proprios =
      !resultadoProprios.error && Array.isArray(resultadoProprios.data) ? (resultadoProprios.data as Linha[]) : null
    const logins = idsComLogin(resultadoLogins.data, !!resultadoLogins.error)
    const validades = logins ? (resultadoLogins.data as { conta_id: string; expira_em: string | null }[]) : []
    const validadeDe = new Map(validades.map((v) => [String(v.conta_id), v.expira_em ? String(v.expira_em) : null]))
    // a conta que não roda o modelo de um computador (0028): nuvem de antes da 0.9.0 não tem a tabela, e segue sem
    const { data: dadosSemModelo, error: erroSemModelo } = await sb
      .from("contas_sem_modelo")
      .select("conta_id,computador_id,modelo,ate")
      .gt("ate", new Date().toISOString())
    const semModelo = erroSemModelo || !Array.isArray(dadosSemModelo) ? [] : (dadosSemModelo as Linha[])
    const emailDe = new Map(membrosComEmail.map((m) => [String(m.user_id), String(m.email)]))

    const cfg: ConfigTroca = { ...CONFIG_PADRAO }
    const porChave = new Map(config.map((c) => [String(c.chave), c.valor]))
    for (const [campo, chave] of Object.entries(CHAVES_CONFIG) as [CampoGravavel, string][]) {
      if (porChave.has(chave)) (cfg as unknown as Record<string, unknown>)[campo] = porChave.get(chave)
    }
    const prox = porChave.get("proximo_rodizio_em")
    cfg.proximoRodizioEm = typeof prox === "string" ? prox : null
    cfg.atualizarSozinho = modoAtualizar(porChave.get("atualizar_sozinho"))
    cfg.assistenteAtualizar = modoAssistente(porChave.get("assistente_atualizar"))
    cfg.atualizacaoVez = paraVez(porChave.get("atualizacao_vez"))
    cfg.atualizacaoEtapa = paraEtapa(porChave.get("atualizacao_etapa"))
    cfg.nuvem = paraNuvem(porChave)

    return {
      agora: new Date().toISOString(),
      eu,
      contas: contas.map((c) => {
        const conta = paraConta(
          c,
          janelas.filter((j) => j.conta_id === c.id),
          posses.find((p) => p.conta_id === c.id),
          validadeDe.get(String(c.id)) ?? null,
          semModelo.filter((s) => s.conta_id === c.id),
          logins === null ? null : logins.has(String(c.id)),
          !erroSemModelo && Array.isArray(dadosSemModelo)
        )
        // 0.28.0: quem usa a conta pelo login próprio não tem a posse (ela é do login comum)
        const proprio = atribs.filter((a) => a.conta_id === c.id && a.login_proprio === true).map((a) => String(a.computador_id))
        return proprio.length ? { ...conta, emUsoProprio: proprio } : conta
      }),
      computadores: computadores.map((c): Computador => {
        // desde a v3 há uma linha de atribuição por provedor: a do Claude é a de sempre (linha sem provedor, numa
        // nuvem de antes da 0056, é a do Claude) e a do agy vive ao lado, sem tocar nela
        const daLinha = (x: (typeof atribs)[number]): Computador["atribuicao"] => ({
          contaId: texto(x.conta_id),
          motivo: String(x.motivo),
          decididoEm: String(x.decidido_em),
          ...(x.login_proprio === true ? { loginProprio: true } : {}),
        })
        const a = atribs.find((x) => x.computador_id === c.id && x.provedor !== "agy")
        const aAgy = atribs.find((x) => x.computador_id === c.id && x.provedor === "agy")
        return {
          id: String(c.id),
          nome: String(c.nome),
          sistema: c.sistema as Computador["sistema"],
          versao: String(c.versao),
          vistoEm: texto(c.visto_em),
          revogado: Boolean(c.revogado),
          criadoEm: String(c.criado_em),
          diagnostico: paraDiagnostico(c.diagnostico, String(c.versao)),
          atribuicao: a ? daLinha(a) : null,
          atribuicaoAgy: aAgy ? daLinha(aAgy) : null,
          ...(proprios
            ? {
                loginsProprios: proprios
                  .filter((p) => p.computador_id === c.id)
                  .map((p) => ({
                    contaId: String(p.conta_id),
                    precisaLogin: p.precisa_login === true,
                    expiraEm: texto(p.expira_em),
                    gravadoEm: String(p.gravado_em),
                  })),
              }
            : {}),
          ...(Array.isArray(c.provedores) ? { provedores: c.provedores.map(String) } : {}),
          contaPreferidaId: texto(c.conta_preferida),
          enxugar: c.enxugar === true,
          nomeDoPainel: c.nome_do_painel === true,
        }
      }),
      config: cfg,
      eventos: eventos.map(paraEvento),
      alertas: alertas.map((a): Alerta => {
        const destino = (a.destino as Record<string, unknown> | null) ?? {}
        return {
          id: String(a.id),
          canal: a.canal as Alerta["canal"],
          destino: rotuloDestino(String(a.canal), destino),
          destinoBruto: destino,
          eventos: (a.eventos as EventoAlerta[]) ?? [],
          ativo: Boolean(a.ativo),
        }
      }),
      chaves: chaves.map((c): ChaveApi => ({
        id: String(c.id),
        nome: String(c.nome),
        prefixo: String(c.prefixo),
        escopos: (c.escopos as EscopoChave[]) ?? [],
        criadaEm: String(c.criada_em),
        usadaEm: texto(c.usada_em),
        revogada: Boolean(c.revogada),
      })),
      webhooks: webhooks.map((w): WebhookSaida => ({
        id: String(w.id),
        url: String(w.url),
        eventos: (w.eventos as string[]) ?? [],
        ativo: Boolean(w.ativo),
      })),
      membros: membros.map((m): Membro => ({
        userId: String(m.user_id),
        email: m.user_id === eu.userId ? eu.email : (emailDe.get(String(m.user_id)) ?? null),
        nome: texto(m.nome),
        papel: m.papel as Papel,
        criadoEm: String(m.criado_em),
      })),
      convites: convites.map((c): Convite => ({
        id: String(c.id),
        email: String(c.email),
        papel: c.papel as Papel,
        expiraEm: String(c.expira_em),
        usadoEm: texto(c.usado_em),
      })),
      comandos: comandos.map(paraComando),
    }
  }

  /**
   * O uso do período (0.30.0): numa chamada só (painel_uso, nuvem 0074), o do Claude e o dos outros assistentes, com o
   * provedor. Antes eram até 32 páginas, uma depois da outra, e uma que passasse do prazo do banco derrubava a leitura.
   * Nuvem de antes (sem a função): a tabela do Claude em páginas, como antes, numa ordem que não repete nem pula linha.
   */
  async uso({ de, ate }: Intervalo): Promise<LinhaUso[]> {
    const { data, error } = await supabase().rpc("painel_uso", { p_de: de.toISOString(), p_ate: ate.toISOString() })
    if (!error) {
      const lidas = lerPainelUso(data)
      if (!lidas) throw new ErroPainel("falha", "resposta do uso inválida")
      return lidas
    }
    // só a função que falta vira "nuvem antiga"; falha passageira (prazo, rede) é erro, com o tentar de novo
    if (error.code !== "PGRST202" && error.code !== "42883") erro(error)
    let linhas: Linha[] = []
    for (const [i, colunas] of COLUNAS_USO.entries()) {
      try {
        linhas = await tudo((a, b) => {
          let q = supabase()
            .from("uso_tokens")
            // texto que muda (não literal): o tipo do supabase-js não lê as colunas; as linhas são conferidas abaixo
            .select(colunas as "*")
            .gte("hora", de.toISOString())
            .lt("hora", ate.toISOString())
            // a chave inteira da tabela: com só a hora, as linhas da mesma hora mudavam de página entre um pedido e outro
            .order("hora")
            .order("computador_id")
            .order("conta_id")
            .order("projeto")
          if (colunas.includes("pasta")) q = q.order("pasta")
          return q.order("modelo").range(a, b)
        })
        break
      } catch (e) {
        // nuvem de antes da 0036 (sem a pasta) ou da 0030 (sem os agentes): o painel pode subir antes da migração
        if (i === COLUNAS_USO.length - 1 || !/pasta|agentes/i.test(e instanceof Error ? e.message : String(e))) throw e
      }
    }
    return linhas.map((l) => ({
      hora: String(l.hora),
      contaId: texto(l.conta_id),
      computadorId: String(l.computador_id),
      projeto: String(l.projeto ?? ""),
      pasta: String(l.pasta ?? ""),
      modelo: String(l.modelo),
      respostas: Number(l.respostas),
      entrada: Number(l.entrada),
      saida: Number(l.saida),
      cacheEscrita: Number(l.cache_escrita),
      cacheLeitura: Number(l.cache_leitura),
      usd: Number(l.usd),
      agentes: Number(l.agentes ?? 0),
      provedor: "claude",
    }))
  }

  async sessoes({ de, ate }: Intervalo): Promise<SessaoUso[]> {
    const linhas = await tudo((a, b) =>
      supabase()
        .from("sessoes")
        .select("*")
        // as sessões com uso no período, também as que começaram antes (sessão de editor fica aberta por semanas)
        .or(`fim.gte.${de.toISOString()},fim.is.null`)
        .lt("inicio", ate.toISOString())
        .order("inicio", { ascending: false })
        .order("id")
        .range(a, b)
    )
    return linhas.map((s) => ({
      id: String(s.id),
      computadorId: String(s.computador_id),
      projeto: String(s.projeto ?? ""),
      pasta: String(s.pasta ?? ""),
      inicio: String(s.inicio),
      fim: texto(s.fim),
      respostas: Number(s.respostas),
      tokens: Number(s.tokens),
      usd: Number(s.usd),
      agentes: Number(s.agentes),
      contas: (s.contas as string[]) ?? [],
      modelos: (s.modelos as string[]) ?? [],
      paradaNoLimite: Boolean(s.parada_no_limite),
    }))
  }

  async historico(desde: Date): Promise<PontoHistorico[]> {
    const linhas = await tudo((a, b) =>
      supabase()
        .from("uso_historico")
        .select("conta_id,em,p5,p7")
        .gte("em", desde.toISOString())
        .order("em")
        .order("conta_id")
        .range(a, b)
    )
    return linhas.map((p) => ({ contaId: String(p.conta_id), em: String(p.em), p5: numero(p.p5), p7: numero(p.p7) }))
  }

  async auditoria(limite: number): Promise<RegistroAuditoria[]> {
    const sb = supabase()
    const [{ data, error }, { data: membros }, { data: pcs }] = await Promise.all([
      sb.from("auditoria").select("id,em,user_id,acao,alvo").order("em", { ascending: false }).limit(limite),
      sb.from("membros").select("user_id,nome"),
      sb.from("computadores").select("user_id,nome"),
    ])
    if (error) erro(error)
    const nomes = new Map<string, string>()
    for (const p of pcs ?? []) nomes.set(String(p.user_id), String(p.nome))
    for (const m of membros ?? []) if (m.nome) nomes.set(String(m.user_id), String(m.nome))
    return (data ?? []).map((a) => ({
      id: Number(a.id),
      em: String(a.em),
      quem: a.user_id ? (nomes.get(String(a.user_id)) ?? String(a.user_id).slice(0, 8)) : "sistema",
      acao: String(a.acao),
      alvo: texto(a.alvo),
    }))
  }

  async empresas(): Promise<DadosEmpresas> {
    const sb = supabase()
    // 0.21.2: a revisão ANTES das tabelas. Assim ela nunca é mais nova que o que a tela mostra: se o cadastro mudar entre
    // as duas leituras, a gravação seguinte é recusada pelo banco (seguro), em vez de gravar por cima
    const revisao = await this.revisaoDoCadastro()
    const [e, m, r, a, t, s, c, x, prioridadeNaNuvem] = await Promise.all([
      // "*": a coluna separar só existe desde a 0038 (0.18.0) e pai, modo e herdar_transbordo desde a 0040 (0.19.0);
      // com a nuvem de antes elas faltam e valem como antes
      sb.from("empresas").select("*").order("nome"),
      sb.from("conta_empresas").select("conta_id,empresa_id"),
      // "*": computador_id só existe desde a 0043 (0.20.0)
      sb.from("pastas_empresa").select("*").order("padrao"),
      // "*": secoes (as pastas da barra do OpenBot) só existe desde a 0049 (0.22.0)
      sb.from("agentes_openbot").select("*").order("pasta").limit(5000),
      sb.from("atribuicao_trilhas").select("computador_id,empresa_id,conta_id,motivo,decidido_em,pedida_em"),
      sb.from("trilhas_sombra").select("computador_id,empresa_id,conta_id,em_uso,motivo,sessoes,trocas,decidido_em,visto_em"),
      // só existe desde a 0045 (0.20.1)
      sb.from("empresa_computadores").select("empresa_id,computador_id"),
      // só existe desde a 0049 (0.22.0)
      sb.from("secoes_openbot").select("computador_id,id,nome,pai,visto_em").order("id").limit(5000),
      // 0.22.4: a coluna da prioridade só existe desde a 0052; com 0 projetos as linhas não diriam se ela existe
      this.prioridadeNaNuvem(),
    ])
    const semTabela = (x: { code?: string; message: string }) =>
      x.code === "42P01" || x.code === "PGRST205" || /does not exist|could not find the table/i.test(x.message)
    // nuvem de antes da 0038: sem as trilhas, o resto da tela segue igual
    const trilhasNaNuvem = !t.error
    // nuvem de antes da 0040: sem projetos nem modo de teste, a tela segue como na 0.18.0
    const projetosNaNuvem = !s.error
    // nuvem de antes da 0045: todo projeto roda em todos os computadores
    const computadoresNaNuvem = !c.error
    // falha passageira não vira "nuvem antiga": mostraria todos os projetos em todos os computadores
    if (c.error && !semTabela(c.error)) erro(c.error)
    // nuvem de antes da 0049: sem as pastas do OpenBot, a escolha some da tela; falha passageira não vira "nuvem antiga"
    // (mostraria toda regra de pasta do OpenBot como uma pasta que sumiu)
    const secoesNaNuvem = !x.error
    if (x.error && !semTabela(x.error)) erro(x.error)
    for (const x of [e, m, r, a]) {
      if (!x.error) continue
      // nuvem de antes da 0036: a tela pede para atualizar a nuvem
      if (semTabela(x.error)) throw new ErroPainel("indisponivel", x.error.message)
      erro(x.error)
    }
    return {
      empresas: (e.data ?? []).map((l): Empresa => ({
        id: String(l.id),
        nome: String(l.nome),
        cor: Number(l.cor ?? 0),
        transbordo: (["nenhum", "qualquer", "escolhidas"].includes(String(l.transbordo)) ? l.transbordo : "nenhum") as Empresa["transbordo"],
        transbordoContas: ((l.transbordo_contas as string[] | null) ?? []).map(String),
        separar: l.separar === true,
        criadaEm: String(l.criado_em),
        pai: l.pai ? String(l.pai) : null,
        modo: (["desligado", "sombra", "ligado"].includes(String(l.modo)) ? l.modo : null) as Empresa["modo"],
        herdarTransbordo: l.herdar_transbordo !== false,
        soContasDela: l.so_contas_dela === true,
        ...(typeof l.em_todos_computadores === "boolean" ? { emTodosComputadores: l.em_todos_computadores } : {}),
        ...(prioridadeNaNuvem ? { prioridade: prioridadeDe(l.prioridade) } : {}),
      })),
      marcas: (m.data ?? []).map((l) => ({ contaId: String(l.conta_id), empresaId: String(l.empresa_id) })),
      regras: (r.data ?? []).map((l): RegraPasta => ({
        id: String(l.id),
        // 0.22.0: "secao" não pode virar regra de nome de pasta (o painel a gravaria de volta como pasta)
        tipo: l.tipo === "titulo" || l.tipo === "secao" ? l.tipo : "pasta",
        padrao: String(l.padrao),
        empresaId: String(l.empresa_id),
        computadorId: l.computador_id ? String(l.computador_id) : null,
      })),
      agentes: (a.data ?? []).map((l) => ({
        computadorId: String(l.computador_id),
        pasta: String(l.pasta),
        nome: String(l.nome ?? ""),
        titulo: String(l.titulo ?? ""),
        vistoEm: String(l.visto_em),
        secoes: Array.isArray(l.secoes) ? l.secoes.map(String) : [],
      })),
      trilhasNaNuvem,
      trilhas: (t.data ?? []).map((l) => ({
        computadorId: String(l.computador_id),
        empresaId: String(l.empresa_id),
        contaId: String(l.conta_id),
        motivo: String(l.motivo ?? ""),
        decididoEm: String(l.decidido_em),
        pedidaEm: String(l.pedida_em),
      })),
      projetosNaNuvem,
      sombras: (s.data ?? []).map((l) => ({
        computadorId: String(l.computador_id),
        empresaId: String(l.empresa_id),
        contaId: l.conta_id ? String(l.conta_id) : null,
        emUso: l.em_uso ? String(l.em_uso) : null,
        motivo: String(l.motivo ?? ""),
        sessoes: Number(l.sessoes ?? 0),
        trocas: Number(l.trocas ?? 0),
        decididoEm: String(l.decidido_em),
        vistoEm: String(l.visto_em),
      })),
      computadoresNaNuvem,
      computadores: (c.data ?? []).map((l) => ({
        empresaId: String(l.empresa_id),
        computadorId: String(l.computador_id),
      })),
      ...(revisao ? { revisao } : {}),
      secoesNaNuvem,
      prioridadeNaNuvem,
      secoes: (x.data ?? []).map(
        (l): SecaoOpenBot => ({
          computadorId: String(l.computador_id),
          id: String(l.id),
          nome: String(l.nome ?? ""),
          pai: l.pai ? String(l.pai) : null,
          vistoEm: String(l.visto_em),
        })
      ),
    }
  }

  /** 0.22.4: depois de ver a coluna da prioridade, não pergunta de novo (ela não some da nuvem). */
  private comPrioridade = false

  async prioridadeNaNuvem(): Promise<boolean> {
    if (this.comPrioridade) return true
    const { error } = await supabase().from("empresas").select("prioridade").limit(1)
    if (error) {
      // só a coluna que falta vira "nuvem antiga"; falha passageira derruba a leitura (não esconde o campo à toa)
      if (error.code === "42703" || /column .*prioridade.* does not exist/i.test(error.message)) return false
      erro(error)
    }
    this.comPrioridade = true
    return true
  }

  async salvarPrioridade(empresaId: string, prioridade: PrioridadeProjeto | null) {
    await rpc("painel_prioridade", { p_empresa: empresaId, p_prioridade: prioridade })
  }

  /** A revisão do cadastro (0048). Nuvem sem a função: sem revisão, e a gravação segue como antes. */
  private async revisaoDoCadastro(): Promise<string | undefined> {
    const { data, error } = await supabase().rpc("painel_cadastro_revisao")
    if (error) {
      // só a função que falta vira "nuvem antiga"; falha passageira derruba a leitura, para nunca gravar sem a conferência
      if (error.code === "PGRST202" || error.code === "42883") return undefined
      erro(error)
    }
    const revisao = (data as Linha | null)?.revisao
    if (typeof revisao !== "string" || !/^[0-9a-f]{64}$/.test(revisao))
      throw new ErroPainel("falha", "revisão do cadastro inválida")
    return revisao
  }

  /** 0.23.1 (0053). Só lê: a função confere na nuvem que quem chama é membro (quem não é recebe listas vazias). */
  async conselhoContas(desde: Date): Promise<RespostaConselho> {
    const { data, error } = await supabase().rpc("painel_conselho_contas", { p_desde: desde.toISOString() })
    if (error) {
      // só a função que falta vira "nuvem antiga"; falha passageira (prazo, rede) é erro, com o tentar de novo
      if (error.code === "PGRST202" || error.code === "42883") throw new ErroPainel("indisponivel", error.message)
      erro(error)
    }
    const lida = lerConselhoNuvem(data)
    if (!lida) throw new ErroPainel("falha", "resposta do conselheiro de contas inválida")
    return lida
  }

  async trocas({ de, ate }: Intervalo): Promise<TrocaUso[]> {
    const linhas = await tudo((a, b) =>
      supabase()
        .from("eventos")
        .select("em,texto,dados")
        .eq("tipo", "troca")
        .gte("em", de.toISOString())
        .lt("em", ate.toISOString())
        .order("em")
        .order("id")
        .range(a, b)
    )
    return linhas.map((l) => trocaDoEvento(String(l.em), String(l.texto ?? ""), (l.dados as Record<string, unknown> | null) ?? {}))
  }

  async minhasSessoes(): Promise<SessaoAberta[]> {
    const lista = (await rpc("painel_minhas_sessoes")) as unknown as Linha[]
    return (Array.isArray(lista) ? lista : []).map((s) => ({
      id: String(s.id),
      criadaEm: String(s.criada_em),
      ultimaVez: String(s.ultima_vez),
      aparelho: String(s.aparelho ?? ""),
      atual: Boolean(s.atual),
    }))
  }

  /**
   * A nuvem não avisa: quem relê é o painel, a cada 30 s com a aba visível (dados/contexto.tsx). Até a 0.34.1 havia aqui
   * um canal ao vivo das tabelas que não avisava: a publicação do Supabase nasce vazia e a instalação nunca a preencheu,
   * o canal respondia "inscrito" do mesmo jeito, e o painel, contando com ele, relia só a cada 5 minutos. Publicar as
   * tabelas pesaria mais no banco do que reler (docs/ARQUITETURA.md, 9b).
   */
  assinar(): () => void {
    return () => {}
  }

  async salvarConfig(campos: Partial<ConfigTroca>) {
    const lista = (Object.entries(campos) as [CampoGravavel, unknown][]).filter(([k]) => k in CHAVES_CONFIG)
    // Aviso e troca juntos: o banco confere "aviso menor que troca" a cada gravação. Se a troca sobe, grava a troca
    // primeiro; se desce, grava o aviso primeiro. Assim nenhum passo do meio é recusado.
    if (campos.aviso !== undefined && campos.troca !== undefined) {
      const { data } = await supabase().from("config").select("valor").eq("chave", "troca").maybeSingle()
      const trocaAtual = Number(data?.valor ?? CONFIG_PADRAO.troca)
      const trocaPrimeiro = campos.troca > trocaAtual
      lista.sort(([a], [b]) => {
        const peso = (k: string) =>
          k === "troca" ? (trocaPrimeiro ? 0 : 1) : k === "aviso" ? (trocaPrimeiro ? 1 : 0) : 2
        return peso(a) - peso(b)
      })
    }
    for (const [campo, valor] of lista) {
      const gravar = campo === "atualizarSozinho" ? valorDoModo(valor as ModoAtualizar) : valor
      await rpc("painel_config", { p_chave: CHAVES_CONFIG[campo], p_valor: gravar })
    }
  }

  async salvarConta(id: string, campos: CamposConta) {
    const p_campos: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(campos)) p_campos[CAMPOS_CONTA[k as keyof CamposConta]] = v
    await rpc("painel_conta", { p_conta: id, p_campos })
  }

  async salvarEmpresa(id: string | null, campos: CamposEmpresa): Promise<string> {
    const p_campos: Record<string, unknown> = {}
    if (campos.nome !== undefined) p_campos.nome = campos.nome
    if (campos.cor !== undefined) p_campos.cor = campos.cor
    if (campos.transbordo !== undefined) p_campos.transbordo = campos.transbordo
    if (campos.transbordoContas !== undefined) p_campos.transbordo_contas = campos.transbordoContas
    if (campos.separar !== undefined) p_campos.separar = campos.separar
    // 0.19.0: a nuvem de antes da 0040 recusa estes campos; a tela só os manda com projetosNaNuvem
    if (campos.pai !== undefined) p_campos.pai = campos.pai
    if (campos.modo !== undefined) p_campos.modo = campos.modo
    if (campos.herdarTransbordo !== undefined) p_campos.herdar_transbordo = campos.herdarTransbordo
    const r = await rpc("painel_empresa", { p_id: id, p_campos })
    return String(r.id)
  }

  async salvarUnidade(id: string | null, campos: CamposUnidade): Promise<string> {
    const r = await rpc("painel_unidade", { p_id: id, p_campos: campos })
    return String(r.id)
  }

  async salvarUnidades(passos: PassoUnidade[], revisao?: string): Promise<Record<string, string>> {
    // 0.21.2: com a revisão da leitura, o banco confere que nada mudou; cada gravação leva uma operação nova
    const r = revisao
      ? await rpc("painel_unidades_seguro", { p_operacao: novaOperacao(), p_revisao: revisao, p_passos: passos })
      : await rpc("painel_unidades", { p_passos: passos })
    const ids = r.ids
    if (r.ok !== true || !ids || typeof ids !== "object" || Array.isArray(ids))
      throw new ErroPainel("resultado_incerto")
    const mapa = ids as Record<string, unknown>
    if (passos.some((p) => !p.id && (typeof mapa[p.ref] !== "string" || !mapa[p.ref])))
      throw new ErroPainel("resultado_incerto")
    return mapa as Record<string, string>
  }

  async apagarEmpresa(id: string, revisao?: string) {
    // 0.21.2: pela mesma conferência da gravação; a nuvem sem a 0048 apaga como antes
    if (!revisao) {
      await rpc("painel_empresa_apagar", { p_id: id })
      return
    }
    const r = await rpc("painel_empresa_apagar_seguro", { p_operacao: novaOperacao(), p_revisao: revisao, p_id: id })
    // como no salvar: só o ok da nuvem prova que apagou; resposta vazia fica incerta
    if (r.ok !== true) throw new ErroPainel("resultado_incerto")
  }

  async marcarContaEmpresas(contaId: string, empresaIds: string[]) {
    await rpc("painel_conta_empresas", { p_conta: contaId, p_lista: empresaIds })
  }

  async salvarRegraPasta(tipo: RegraPasta["tipo"], padrao: string, empresaId: string) {
    await rpc("painel_pasta_empresa", { p_tipo: tipo, p_padrao: padrao, p_empresa: empresaId })
  }

  async apagarRegraPasta(id: string) {
    await rpc("painel_pasta_empresa_apagar", { p_id: id })
  }

  async ordenarContas(ids: string[]) {
    for (const [i, id] of ids.entries())
      await rpc("painel_conta", { p_conta: id, p_campos: { prioridade: (i + 1) * 10 } })
  }

  async trocarAgora(computadorId: string, contaId: string): Promise<RespostaTroca> {
    const { data, error } = await supabase().rpc("painel_trocar_agora", { p_computador: computadorId, p_conta: contaId })
    if (error) erro(error)
    return lerTroca((data ?? {}) as Linha)
  }

  async removerConta(id: string) {
    await rpc("painel_remover_conta", { p_conta: id })
  }

  async desfazerRemocao(id: string) {
    await rpc("painel_desfazer_remocao", { p_conta: id })
  }

  async preferirConta(computadorId: string, contaId: string | null) {
    await rpc("painel_computador_preferida", { p_computador: computadorId, p_conta: contaId })
  }

  async enxugarComputador(computadorId: string, ligado: boolean) {
    await rpc("painel_computador_enxugar", { p_computador: computadorId, p_ligado: ligado })
  }

  async comando(computadorId: string, acao: AcaoComando, corpo: Record<string, unknown> = {}): Promise<Comando> {
    const r = await rpc("painel_comando", { p_computador: computadorId, p_acao: acao, p_corpo: corpo })
    return {
      id: Number(r.id),
      computadorId,
      acao,
      estado: "pendente",
      criadoEm: new Date().toISOString(),
      resposta: null,
    }
  }

  async lerComando(id: number): Promise<Comando | null> {
    const { data, error } = await supabase()
      .from("comandos")
      .select("id,computador_id,acao,estado,criado_em,resposta")
      .eq("id", id)
      .maybeSingle()
    if (error) erro(error)
    return data ? paraComando(data) : null
  }

  async eventosDoLogin(computadorId: string, desde: string): Promise<Evento[]> {
    const linhas = await sel(
      supabase()
        .from("eventos")
        .select("id,em,tipo,texto,dados")
        .in("tipo", ["conexao", "aviso"])
        .eq("dados->>computador", computadorId)
        .gte("em", desde)
        .order("em", { ascending: false })
        .limit(30)
    )
    return linhas.map(paraEvento)
  }

  async janelasDoLogin(): Promise<Record<string, boolean>> {
    // só a parte da janela: o resto da resposta traz o endereço do login, que não tem por que vir
    const linhas = await sel(
      supabase()
        .from("comandos")
        .select("computador_id,janela:resposta->janela")
        .in("acao", ["conectar", "entrar_de_novo", "entrar_proprio"])
        .eq("estado", "feito")
        .order("id", { ascending: false })
        .limit(60)
    )
    const abre: Record<string, boolean> = {}
    for (const l of linhas) {
      const aberto = (l.janela as Linha | null)?.aberto
      if (typeof aberto === "boolean") abre[String(l.computador_id)] ??= aberto
    }
    return abre
  }

  async atualizarNuvem(): Promise<ResultadoNuvem> {
    // a função confere o administrador (com a regra das duas etapas) e só aceita a versão oficial mais nova
    const { data, error } = await supabase().functions.invoke<ResultadoNuvem & { erro?: string }>("atualizar-nuvem", {
      body: { acao: "atualizar" },
    })
    if (error || !data || typeof data.estado !== "string") {
      // a função responde 401/403 com o motivo no corpo ("confirme a verificação em duas etapas", "só administrador")
      const corpo = error ? await lerCorpoDoErro(error) : null
      const msg = String(data?.erro ?? corpo?.erro ?? error?.message ?? "")
      throw new ErroPainel(/duas etapas/.test(msg) ? "precisa_aal2" : codigoDoErro(msg), msg)
    }
    return { ok: data.ok === true, estado: data.estado, para: data.para ?? null, motivo: data.motivo ?? null }
  }

  async desligarAtualizacaoCompleta() {
    await rpc("painel_credenciais_apagar", {})
  }

  async criarAcessoComputador(): Promise<{ codigo: string; computadorId: string | null }> {
    const { data, error } = await supabase().functions.invoke<{
      ok?: boolean
      email?: string
      senha?: string
      computador_id?: string | null
      erro?: string
    }>("computador-novo", { body: {} })
    if (error || !data?.ok || !data.email || !data.senha) {
      const msg = String(data?.erro ?? error?.message ?? "")
      throw new ErroPainel(/duas etapas/.test(msg) ? "precisa_aal2" : codigoDoErro(msg), msg)
    }
    return {
      codigo: codigoDeAcesso({
        u: import.meta.env.VITE_SUPABASE_URL ?? "",
        k: import.meta.env.VITE_SUPABASE_ANON_KEY ?? "",
        e: data.email,
        s: data.senha,
      }),
      computadorId: data.computador_id ?? null,
    }
  }

  async escolherAprovador(computadorNovoId: string, aprovadorId: string) {
    // a janela abre na língua deste painel (o texto dela é fixo no agente)
    const idioma = document.documentElement.lang === "en" ? "en" : "pt-BR"
    await rpc("painel_ligacao_aprovador", { p_computador: computadorNovoId, p_aprovador: aprovadorId, p_idioma: idioma })
  }

  async estadoLigacao(computadorNovoId: string): Promise<EstadoLigacao> {
    // o painel lê o andamento, sem a chave pública e sem o envelope (a nuvem nem deixa ler essas colunas)
    const sb = supabase()
    const [p, c] = await Promise.all([
      sb
        .from("ligacao_pedidos")
        .select("aprovador,pedido_em,expira_em,entregue_em,lido_em,recusado")
        .eq("computador_id", computadorNovoId)
        .maybeSingle(),
      sb.from("computadores").select("sistema,revogado").eq("id", computadorNovoId).maybeSingle(),
    ])
    if (p.error) erro(p.error)
    if (c.error) erro(c.error)
    return faseDaLigacao(p.data as Linha | null, c.data as Linha | null, new Date())
  }

  async revogarComputador(id: string) {
    await rpc("painel_revogar_computador", { p_computador: id })
  }

  async renomearComputador(id: string, nome: string) {
    await rpc("painel_computador_nome", { p_computador: id, p_nome: nome })
  }

  async criarAlerta(a: NovoAlerta) {
    const r = await rpc("painel_alerta", {
      p_canal: a.canal,
      p_destino: a.destino,
      p_eventos: a.eventos,
      p_ativo: true,
      p_id: null,
    })
    // O segredo do canal vai só para o Vault (a tabela guarda o id dele, nunca o valor).
    if (a.segredo) await rpc("painel_alerta_segredo", { p_id: r.id, p_segredo: a.segredo })
  }

  async mudarAlerta(a: Alerta, campos: { ativo?: boolean; eventos?: EventoAlerta[] }) {
    // Só o destino sem segredo; o banco mantém o segredo do canal (no Vault) quando o canal não muda.
    const destino = Object.fromEntries(Object.entries(a.destinoBruto).filter(([k]) => k !== "vault_id"))
    await rpc("painel_alerta", {
      p_canal: a.canal,
      p_destino: destino,
      p_eventos: campos.eventos ?? a.eventos,
      p_ativo: campos.ativo ?? a.ativo,
      p_id: a.id,
    })
  }

  async removerAlerta(id: string) {
    await rpc("painel_alerta_apagar", { p_id: id })
  }

  async testarAlerta(id: string) {
    // A Edge Function "alertas" manda a mensagem de teste (confere admin e duas etapas pelo token de quem chama).
    const { data, error } = await supabase().functions.invoke<{ ok?: boolean; erro?: string }>("alertas", {
      body: { acao: "testar", alerta_id: id },
    })
    if (error || !data?.ok) {
      // a função responde 502 com o motivo no corpo; o supabase-js põe a resposta em error.context
      const corpo = await lerCorpoDoErro(error)
      const msg = String(data?.erro ?? corpo?.erro ?? error?.message ?? "")
      const codigo = /duas etapas/.test(msg) ? "precisa_aal2" : /nenhum aparelho/.test(msg) ? "push_sem_aparelho" : "teste_falhou"
      throw new ErroPainel(codigo, msg)
    }
  }

  async criarChave(nome: string, escopos: EscopoChave[]) {
    const r = await rpc("painel_chave_api_criar", { p_nome: nome.trim(), p_escopos: escopos })
    return { chave: String(r.chave) }
  }

  async revogarChave(id: string) {
    await rpc("painel_chave_api_revogar", { p_id: id })
  }

  async criarWebhook(url: string, eventos: string[]) {
    const r = await rpc("painel_webhook", { p_url: url.trim(), p_eventos: eventos, p_ativo: true, p_id: null })
    // A assinatura (HMAC no cabeçalho X-Reveza-Assinatura) nasce no Vault e aparece aqui uma vez só.
    const s = await rpc("painel_webhook_segredo", { p_id: r.id })
    return { segredo: typeof s.segredo === "string" ? s.segredo : null }
  }

  async mudarWebhook(w: WebhookSaida, campos: { ativo?: boolean; eventos?: string[] }) {
    await rpc("painel_webhook", {
      p_url: w.url,
      p_eventos: campos.eventos ?? w.eventos,
      p_ativo: campos.ativo ?? w.ativo,
      p_id: w.id,
    })
  }

  async testarWebhook(id: string): Promise<void> {
    // A Edge Function "alertas" assina e manda um evento de teste (confere admin e duas etapas pelo token de quem chama).
    const { data, error } = await supabase().functions.invoke<{ ok?: boolean; erro?: string; status?: number }>(
      "alertas",
      {
        body: { acao: "testar_webhook", webhook_id: id },
      }
    )
    if (error || !data?.ok) {
      const msg = String(data?.erro ?? error?.message ?? (data?.status ? `o endereço respondeu ${data.status}` : ""))
      throw new ErroPainel(/duas etapas/.test(msg) ? "precisa_aal2" : "teste_falhou", msg)
    }
  }

  async convidar(email: string, papel: Papel) {
    // A Edge Function "convite" gera o token, grava o resumo (painel_convidar) e manda o e-mail pelo Auth; o link
    // volta para /aceitar?convite=<token>.
    const { data, error } = await supabase().functions.invoke<{ ok?: boolean; link?: string | null; erro?: string }>(
      "convite",
      { body: { acao: "enviar", email: email.trim().toLowerCase(), papel } }
    )
    if (error) throw new ErroPainel(codigoDoErro(error.message), error.message)
    if (data && data.ok === false) throw new ErroPainel(codigoDoErro(String(data.erro ?? "")), String(data.erro ?? ""))
    return { link: data?.link ?? null }
  }

  async cancelarConvite(id: string) {
    await rpc("painel_convite_cancelar", { p_id: id })
  }

  async mudarPapel(userId: string, papel: Papel) {
    await rpc("painel_mudar_papel", { p_user: userId, p_papel: papel })
  }

  async revogarMembro(userId: string) {
    await rpc("painel_revogar_membro", { p_user: userId })
  }

  async meuIdioma(idioma: Idioma) {
    await rpc("painel_meu_idioma", { p_idioma: idioma })
  }

  async chavePushPublica() {
    return import.meta.env.VITE_VAPID_PUBLICA ?? null
  }

  async pushRegistrado(endpoint: string) {
    // a segurança de linha só deixa cada um ler as próprias inscrições
    const { data, error } = await supabase().from("push_inscricoes").select("id").eq("endpoint", endpoint).limit(1)
    if (error) erro(error)
    return Boolean(data?.length)
  }

  async inscreverPush(inscricao: PushSubscriptionJSON) {
    await rpc("painel_push_inscrever", {
      p_endpoint: inscricao.endpoint,
      p_p256dh: inscricao.keys?.p256dh,
      p_auth: inscricao.keys?.auth,
    })
  }
}
