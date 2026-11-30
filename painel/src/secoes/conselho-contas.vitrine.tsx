// Vitrine dos estados do conselheiro de contas, só para as capturas (scripts/vitrine-conselho.html, servida pelo
// "capturas.mjs --dev"; o build do painel não a inclui). Cada cartão é o ConselhoContas de verdade, com a fonte de
// demonstração respondendo um caso: reativar e comprar juntos, sem folga, sobra em espera (remoção recente), a releitura
// que falhou com o conselho anterior na tela e o cadastro de projetos que não chegou. Dados de exemplo, nada real.
import "../index.css"

import * as React from "react"
import { createRoot } from "react-dom/client"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import type { DadosEmpresas, Instantaneo } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import type { CicloConta, RespostaConselho } from "@/lib/conselho"
import { ConselhoContas, type CadastroConselho } from "./conselho-contas"

const DIA = 86_400_000
const SEMANA = 7 * DIA
const AGORA = new Date()
const SEM_PROJETOS: Pick<DadosEmpresas, "empresas" | "marcas"> = { empresas: [], marcas: [] }
const DEMO = ["conta-trabalho", "conta-pessoal", "conta-cliente", "conta-reserva", "conta-laboratorio"]

/** Quatro semanas fechadas de uma conta (da mais antiga à mais recente), como a nuvem devolve. */
function semanas(contaId: string, picos: number[], noLimite = 0): CicloConta[] {
  const base = { contaId, pontos: 1900, ruido: 0, horas5hNoLimite: 0, aberto: false }
  const fimDe = (k: number) => AGORA.getTime() - SEMANA * k - 2 * 3_600_000
  const comeco: CicloConta = {
    ...base,
    inicio: new Date(AGORA.getTime() - 35 * DIA).toISOString(),
    fim: new Date(fimDe(picos.length)).toISOString(),
    pico: 50,
    horasNoLimite: 0,
    corte: "inicio",
  }
  const fechados = picos.map(
    (pico, i): CicloConta => ({
      ...base,
      inicio: new Date(fimDe(picos.length - 1 - i) - SEMANA + 600_000).toISOString(),
      fim: new Date(fimDe(picos.length - 1 - i)).toISOString(),
      pico,
      horasNoLimite: noLimite,
      corte: "queda",
    })
  )
  return [comeco, ...fechados]
}

function resposta(ciclos: CicloConta[], remocoes: string[] = []): RespostaConselho {
  return {
    desde: new Date(AGORA.getTime() - 35 * DIA).toISOString(),
    agora: AGORA.toISOString(),
    ciclos,
    faltas: [],
    remocoes,
  }
}

interface Caso {
  titulo: string
  /** As contas da demonstração que ficam no plano Max 5x (as outras seguem nos planos de exemplo). */
  mesmoPlano: string[]
  resposta: RespostaConselho
  cadastro?: CadastroConselho
  /** A primeira leitura dá certo; a do instantâneo de 1 hora depois falha. */
  releituraFalha?: boolean
}

const CASOS: Caso[] = [
  {
    titulo: "reativar e comprar",
    mesmoPlano: DEMO,
    resposta: resposta(DEMO.flatMap((id) => semanas(id, [100, 100, 100, 100], 6))),
  },
  {
    titulo: "sem folga",
    mesmoPlano: DEMO.slice(0, 3),
    resposta: resposta(DEMO.slice(0, 3).flatMap((id) => semanas(id, [88, 88, 88, 88]))),
  },
  {
    titulo: "sobra em espera",
    mesmoPlano: DEMO.slice(0, 3),
    resposta: resposta(
      [
        ...semanas("conta-trabalho", [30, 30, 30, 30]),
        ...semanas("conta-pessoal", [20, 20, 20, 20]),
        ...semanas("conta-cliente", [10, 10, 10, 10]),
      ],
      [new Date(AGORA.getTime() - 10 * DIA).toISOString()]
    ),
  },
  {
    titulo: "releitura que falhou",
    mesmoPlano: DEMO.slice(0, 3),
    resposta: resposta(DEMO.slice(0, 3).flatMap((id) => semanas(id, [30, 20, 10, 25]))),
    releituraFalha: true,
  },
  {
    titulo: "cadastro que não chegou",
    mesmoPlano: DEMO.slice(0, 3),
    resposta: resposta([]),
    cadastro: { dados: null, falhou: true },
  },
]

function Cartao({ caso }: { caso: Caso }) {
  const [montado, setMontado] = React.useState<{ fonte: FonteDemo; estado: Instantaneo } | null>(null)
  React.useEffect(() => {
    const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
    for (const c of fonte.dados.contas)
      if (caso.mesmoPlano.includes(c.id)) {
        c.plano = "max"
        c.nivel = "5x"
        c.tetoSemana = null
      }
    let vezes = 0
    fonte.conselhoContas = async () => {
      vezes += 1
      if (caso.releituraFalha && vezes > 1) throw new Error("exemplo: a rede caiu")
      return caso.resposta
    }
    let vivo = true
    void fonte.carregar().then((estado) => {
      if (!vivo) return
      setMontado({ fonte, estado })
      if (caso.releituraFalha)
        // um instantâneo 61 minutos depois: a tela relê, a releitura falha e o conselho anterior fica
        setTimeout(() => {
          const agora = Date.now() + 61 * 60_000
          const real = Date.now
          Date.now = () => real() + 61 * 60_000
          if (vivo) setMontado({ fonte, estado: { ...estado, agora: new Date(agora).toISOString() } })
        }, 300)
    })
    return () => {
      vivo = false
    }
  }, [caso])
  if (!montado) return null
  return (
    <DadosFixos fonte={montado.fonte} estado={montado.estado}>
      <ConselhoContas cadastro={caso.cadastro ?? { dados: SEM_PROJETOS, falhou: false }} />
    </DadosFixos>
  )
}

function Vitrine() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-4">
      {CASOS.map((c) => (
        <section key={c.titulo} data-caso={c.titulo}>
          <Cartao caso={c} />
        </section>
      ))}
    </main>
  )
}

createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    <I18nProvider>
      <TooltipProvider>
        <SessaoProvider auth={new AuthDemo()}>
          <Vitrine />
        </SessaoProvider>
      </TooltipProvider>
    </I18nProvider>
  </ThemeProvider>
)
