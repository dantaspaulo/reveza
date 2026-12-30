import * as React from "react"

import { useDados } from "@/dados/contexto"
import { fimDoLogin, type FimDoLogin, type PedidoDeLogin } from "@/lib/fim-do-login"

const A_CADA_MS = 3_000
/** O programa do login espera a pessoa por 15 min no computador; mais um para o pedido ter chegado a ele. */
const LOGIN_DURA_MS = 16 * 60_000
/** Guardar leva um ou dois segundos. Passado isto, a tela diz que não guardou (e muda, se guardar depois). */
const GUARDAR_ATE_MS = 20_000

const RELER_MS = 4_000

/** Uma leitura presa na rede não segura as seguintes. */
const LEITURA_ATE_MS = 8_000

function comPrazo<T>(p: Promise<T>): Promise<T> {
  let id: ReturnType<typeof setTimeout>
  const limite = new Promise<never>((_, recusar) => {
    id = setTimeout(() => recusar(new Error("prazo")), LEITURA_ATE_MS)
  })
  return Promise.race([p, limite]).finally(() => clearTimeout(id))
}

const ESPERANDO: FimDoLogin = { fase: "esperando", aviso: null }

/**
 * Acompanha um login aberto num computador até ele acabar, perguntando só por ele e a cada poucos segundos: a releitura do
 * painel é de 30 em 30 s e para com a aba escondida, que é como ela fica atrás da janela do login. `naLista`: a conta já aparece
 * conectada, e o que falta é só o fim deste login. Com a tela fechada não pergunta mais, e o que já se sabia fica: ela ainda leva
 * um instante para sumir.
 */
export function useFimDoLogin(pedido: (PedidoDeLogin & { desde: string }) | null, { aberto, naLista }: { aberto: boolean; naLista: boolean }) {
  const { fonte, recarregar } = useDados()
  const [lido, setLido] = React.useState<{ loginId: string; fim: FimDoLogin } | null>(null)
  const [esgotado, setEsgotado] = React.useState<string | null>(null)
  const [demorado, setDemorado] = React.useState<string | null>(null)
  const loginId = pedido?.loginId ?? null
  const fim = lido && lido.loginId === loginId ? lido.fim : ESPERANDO
  const { fase } = fim
  const parar = !aberto || (naLista && (fase === "entrou" || fase === "espera"))
  const atual = React.useRef(pedido)
  React.useLayoutEffect(() => {
    atual.current = pedido
  })
  const conferir = React.useRef<() => Promise<void>>(async () => {})

  React.useEffect(() => {
    if (!loginId || parar) return
    let vivo = true
    let vez: ReturnType<typeof setTimeout> | undefined
    let emVoo: Promise<void> | null = null
    let acabou = false
    const inicio = Date.now()
    const ler = () =>
      (emVoo ??= (async () => {
        const p = atual.current
        try {
          const eventos = p ? await comPrazo(fonte.eventosDoLogin(p.computadorId, p.desde)) : []
          if (!vivo || !p) return
          const fim = fimDoLogin(eventos, p)
          // o que espera pode levar horas: daí em diante quem conta é a releitura do painel, pela data do login
          acabou = fim.fase === "guardado" || fim.fase === "espera" || fim.fase === "erro"
          setLido({ loginId, fim })
        } catch {
          // uma leitura que não veio: a próxima vez pergunta de novo
        } finally {
          emVoo = null
        }
      })())
    const volta = async () => {
      await ler()
      if (!vivo || acabou) return
      if (Date.now() - inicio > LOGIN_DURA_MS) setEsgotado(loginId)
      else vez = setTimeout(() => void volta(), A_CADA_MS)
    }
    // a leitura que já estava a caminho pode ser de antes do que se quer conferir
    conferir.current = async () => {
      if (emVoo) await emVoo
      await ler()
    }
    const aoVoltar = () => {
      if (!acabou && document.visibilityState !== "hidden") void ler()
    }
    document.addEventListener("visibilitychange", aoVoltar)
    void volta()
    return () => {
      vivo = false
      clearTimeout(vez)
      document.removeEventListener("visibilitychange", aoVoltar)
    }
  }, [fonte, loginId, parar])

  React.useEffect(() => {
    if (fase !== "entrou" || !loginId) return
    const id = setTimeout(() => setDemorado(loginId), GUARDAR_ATE_MS)
    return () => clearTimeout(id)
  }, [fase, loginId])
  const naoGuardou = fase === "entrou" && demorado === loginId
  // o resto do painel (a lista de contas, quem está com ela, a data) acompanha. O login só de um computador não tem evento de
  // guardado: quem o mostra é a releitura, que por isso se repete enquanto ele não aparece
  React.useEffect(() => {
    if (parar || fase === "esperando" || fase === "erro") return
    void recarregar()
    if (fase !== "entrou" || naoGuardou) return
    const id = setInterval(() => void recarregar(), RELER_MS)
    return () => clearInterval(id)
  }, [fase, naoGuardou, parar, recarregar])

  return {
    fim,
    /** Terminou no computador, e a nuvem não guardou o login novo. */
    naoGuardou,
    /** Os 15 minutos passaram sem ninguém entrar. */
    esgotou: fase === "esperando" && loginId !== null && esgotado === loginId,
    /** Pergunta agora, com uma leitura que começa depois da chamada. */
    conferir: React.useCallback(() => conferir.current(), []),
  }
}
