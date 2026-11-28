// As gravações do cadastro de projetos nesta aba (0.21.1). A trava é da aba inteira, e não de uma tela: trocar de
// seção monta a tela de novo sem recarregar a página, e o Alocar da tela Contas grava o mesmo cadastro. Ela fica presa
// à fonte de dados, que nasce de novo só quando a página recarrega.

import { ErroPainel, type Fonte, type PassoUnidade } from "./fonte"
import type { PrioridadeProjeto } from "./tipos"

export interface EstadoGravacao {
  /** gravações do cadastro ainda sem resposta nesta aba */
  emCurso: number
  /** uma gravação terminou sem prova de que gravou ou não: nada mais grava o cadastro nesta aba até recarregar */
  incerto: boolean
  /** quantas gravações foram confirmadas: a tela montada no meio de uma sabe que precisa ler de novo */
  confirmadas: number
}

const INICIAL: EstadoGravacao = { emCurso: 0, incerto: false, confirmadas: 0 }
const estados = new WeakMap<object, EstadoGravacao>()
const ouvintes = new WeakMap<object, Set<() => void>>()

/** O estado desta aba. Devolve o mesmo objeto enquanto nada muda (serve ao useSyncExternalStore). */
export function estadoGravacao(fonte: object): EstadoGravacao {
  return estados.get(fonte) ?? INICIAL
}

export function ouvirGravacao(fonte: object, ouvir: () => void): () => void {
  let lista = ouvintes.get(fonte)
  if (!lista) {
    lista = new Set()
    ouvintes.set(fonte, lista)
  }
  lista.add(ouvir)
  return () => {
    lista.delete(ouvir)
  }
}

function mudar(fonte: object, novo: (antes: EstadoGravacao) => EstadoGravacao) {
  estados.set(fonte, novo(estadoGravacao(fonte)))
  for (const ouvir of [...(ouvintes.get(fonte) ?? [])]) ouvir()
}

/**
 * Grava o cadastro com a trava da aba. Recusa sem ir à nuvem quando há outra gravação sem resposta ou um resultado
 * incerto. Sem prova de recusa (rede, 502, 504, PGRST001, resposta sem os IDs), marca a aba como incerta e devolve o
 * erro `resultado_incerto`, cujo texto manda recarregar e conferir, e não tentar de novo.
 */
export function gravarCadastro(
  fonte: Pick<Fonte, "salvarUnidades">,
  passos: PassoUnidade[],
  /** 0.21.2: a revisão da leitura de onde a edição saiu; o banco recusa (`cadastro_mudou`) se o cadastro mudou desde ela */
  revisao?: string
): Promise<Record<string, string>> {
  return comTrava(fonte, () => (revisao ? fonte.salvarUnidades(passos, revisao) : fonte.salvarUnidades(passos)))
}

/**
 * Apaga um projeto pela mesma trava (revisão de 26/11 da 0.21.2): o apagar também grava o cadastro, e a cascata leva as
 * pastas do projeto. Sem resposta, a aba fica incerta como depois de um salvar sem resposta.
 */
export function apagarNoCadastro(fonte: Pick<Fonte, "apagarEmpresa">, id: string, revisao?: string): Promise<void> {
  return comTrava(fonte, () => (revisao ? fonte.apagarEmpresa(id, revisao) : fonte.apagarEmpresa(id)))
}

/**
 * 0.22.4: a prioridade de cada projeto que mudou, pela mesma trava, depois do cadastro (a revisão do cadastro inclui a
 * coluna; gravar antes faria o banco recusar o cadastro pela própria mudança). Uma por vez; a primeira recusa para.
 * Cada uma fica gravada sozinha (não é tudo ou nada): `aoGravar` avisa cada uma que gravou, para quem chama saber que a
 * recusa de uma não quer dizer que nada mudou.
 */
export function gravarPrioridades(
  fonte: Pick<Fonte, "salvarPrioridade">,
  passos: { id: string; prioridade: PrioridadeProjeto | null }[],
  aoGravar?: (id: string) => void
): Promise<void> {
  return comTrava(fonte, async () => {
    for (const p of passos) {
      await fonte.salvarPrioridade(p.id, p.prioridade)
      aoGravar?.(p.id)
    }
  })
}

async function comTrava<T>(fonte: object, gravar: () => Promise<T>): Promise<T> {
  const antes = estadoGravacao(fonte)
  // nada foi enviado nos dois casos: a recusa é certa
  if (antes.incerto) throw new ErroPainel("resultado_incerto", undefined, true)
  if (antes.emCurso > 0) throw new ErroPainel("gravacao_em_curso", undefined, true)
  mudar(fonte, (e) => ({ ...e, emCurso: e.emCurso + 1 }))
  try {
    const r = await gravar()
    mudar(fonte, (e) => ({ ...e, emCurso: e.emCurso - 1, confirmadas: e.confirmadas + 1 }))
    return r
  } catch (erro) {
    const comprovada = erro instanceof ErroPainel && erro.recusaConfirmada
    mudar(fonte, (e) => ({ ...e, emCurso: e.emCurso - 1, incerto: e.incerto || !comprovada }))
    if (comprovada) throw erro
    throw new ErroPainel("resultado_incerto", erro instanceof Error ? erro.message : String(erro), false)
  }
}
