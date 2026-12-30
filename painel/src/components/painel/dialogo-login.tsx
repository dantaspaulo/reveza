// Conectar uma conta nova ou entrar de novo numa conta: o painel só pede; quem abre o login oficial é um computador
// (comando "conectar" ou "entrar_de_novo" com o e-mail), numa janela anônima do navegador dele, e termina sozinho quando
// a pessoa entra na conta. O endereço que o painel mostra é para outro aparelho: lá a página dá um código, que vai por
// "codigo_login".
//
// Desde a v4 vale para os dois provedores: o do assistente (as ações de sempre) e o do AGY (ações com _agy, 0058).
// O fluxo é o mesmo na tela — endereço, código, estados — mas o endereço do agy é o do login do Google, o
// computador não abre janela anônima para ele (quem abre o navegador é o próprio agy, quando há um) e a conta
// que confirma o sucesso é a do provedor escolhido: o mesmo e-mail existe nos dois, e um não prova o outro.
//
// Desde a 0.28.0, também o Entrar numa conta só para um computador ("entrar_proprio"): a mesma conta em dois
// computadores, cada um com o próprio login. O computador é o pedido, sem escolha, e o sucesso é o login próprio dele
// aparecer (ou voltar a valer) na lista da nuvem.

import * as React from "react"
import { CheckCircle2Icon, ExternalLinkIcon, Loader2Icon, XCircleIcon } from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { BotaoCopiar } from "@/components/painel/copiar"
import { useAcao, useAgora, useDados, useEstado } from "@/dados/contexto"
import { estadoComputador, podeReceberPedido, provedorDaConta } from "@/dados/derivados"
import type { AcaoComando, Comando, Computador, Conta, Provedor } from "@/dados/tipos"
import { useT } from "@/i18n"
import { fmtDiaMesHora } from "@/lib/formato"
import { loginRenovado, prazoDoLogin } from "@/lib/prazo-login"

/** Os domínios do login oficial. O Claude Code 2.1.29x passou a abrir o login em claude.com (antes, claude.ai): sem ele
 * aqui, o painel jogava fora o endereço e a pessoa ficava sem o botão de abrir o login (relato de usuário, 12/10/2026). */
const DOMINIOS_DO_LOGIN = ["claude.ai", "claude.com", "anthropic.com"]

/** Só abre endereço do login oficial: quem manda a resposta é um computador, e o painel não abre link qualquer. */
export function urlDeLogin(v: unknown): string | null {
  return urlDeLoginNosDominios(v, DOMINIOS_DO_LOGIN)
}

/** Os domínios do login do agy: a autorização é a do Google (accounts.google.com) e a página do código é a do
 * próprio Antigravity (antigravity.google/oauth-callback). */
const DOMINIOS_DO_LOGIN_AGY = ["google.com", "antigravity.google"]

/**
 * Os computadores do login: no do AGY, só os que dizem rodar o agy (0.25.0; nuvem de antes não diz: nenhum). No Entrar
 * de novo do login comum de uma conta (`contaComum`), sem os que a usam pelo login próprio (0.28.0): lá o Entrar
 * renovaria o próprio, e o comum seguiria caído.
 */
export function computadoresDoLogin(ligados: Computador[], agy: boolean, contaComum?: string): Computador[] {
  const doProvedor = agy ? ligados.filter((c) => c.provedores?.includes("agy")) : ligados
  return contaComum ? doProvedor.filter((c) => !c.loginsProprios?.some((l) => l.contaId === contaComum)) : doProvedor
}

/**
 * O computador que já vem marcado no login (0.31.0): o que está com a conta (a posse dela ou, sem posse, a conta em uso
 * nele), se for uma das opções; sem isso, só quando há uma opção. Com mais de uma e nada que diga qual, null: a pessoa
 * escolhe, porque a janela do login abre na tela daquele computador. Antes vinha o primeiro da lista, e o login abria
 * longe de quem pediu (14/12/2026).
 */
export function computadorSugerido(conta: Conta | undefined, opcoes: Computador[]): string | null {
  if (conta) {
    const agy = provedorDaConta(conta) === "agy"
    const daPosse = opcoes.find((c) => c.id === conta.posse?.computadorId)
    const emUso = opcoes.find((c) => (agy ? c.atribuicaoAgy : c.atribuicao)?.contaId === conta.id)
    const achado = daPosse ?? emUso
    if (achado) return achado.id
  }
  return opcoes.length === 1 ? opcoes[0]!.id : null
}

/** O login guardado da conta ainda vale: entrar de novo abre uma janela à toa (0.31.0: a tela avisa antes). */
export function loginAindaVale(conta: Conta, agora: Date): boolean {
  if (conta.precisaLogin || conta.cofreDisponivel !== true || !conta.loginExpiraEm) return false
  return Date.parse(conta.loginExpiraEm) > agora.getTime()
}

export function urlDeLoginAgy(v: unknown): string | null {
  return urlDeLoginNosDominios(v, DOMINIOS_DO_LOGIN_AGY)
}

function urlDeLoginNosDominios(v: unknown, dominios: string[]): string | null {
  if (typeof v !== "string") return null
  try {
    const u = new URL(v)
    const host = u.hostname.toLowerCase()
    const oficial = dominios.some((d) => host === d || host.endsWith(`.${d}`))
    return u.protocol === "https:" && !u.username && !u.password && !u.port && oficial ? u.toString() : null
  } catch {
    return null
  }
}

/** Onde o login abriu no computador (agente 0.3.4+): o painel diz "janela anônima do Chrome", e não "se não abriu". */
export type JanelaDoLogin = { aberto: boolean; navegador: string | null; privado: boolean }

export function janelaDoLogin(v: unknown): JanelaDoLogin | null {
  if (!v || typeof v !== "object") return null
  const j = v as Record<string, unknown>
  if (typeof j.aberto !== "boolean" || typeof j.privado !== "boolean") return null
  const navegador = typeof j.navegador === "string" && /^[A-Za-z ]{1,40}$/.test(j.navegador) ? j.navegador : null
  return { aberto: j.aberto, navegador, privado: j.privado }
}

/**
 * O código de verificação que o login manda por e-mail (só números) vai na página do login, no navegador; aqui vai o
 * código comprido que a página mostra no fim. Colado aqui, o login respondia "That looks like a verification code" e
 * seguia esperando, e o painel só dizia "enviado" (30/11/2026). A mesma régua do agente (logins.ts).
 */
export function pareceCodigoDoEmail(codigo: string): boolean {
  return /^\d{4,10}$/.test(codigo.replace(/[\s-]/g, ""))
}

export type RespostaDoCodigo = { tipo: "esperando" | "ok" | "erro"; texto: string | null }

/** O que o computador respondeu ao código. O texto vem de um computador: só texto, curto. */
export function respostaDoCodigo(c: Comando | null): RespostaDoCodigo | null {
  if (!c) return null
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null)
  if (c.estado === "recusado") return { tipo: "erro", texto: texto(c.resposta?.erro) }
  if (c.estado === "expirado") return { tipo: "erro", texto: null }
  if (c.estado === "feito") return { tipo: "ok", texto: texto(c.resposta?.resposta) }
  return { tipo: "esperando", texto: null }
}

/** A nuvem só entrega um pedido ao computador nos primeiros 2 minutos dele; aqui, com 5 s de folga para a rede. */
const PEDIDO_VENCE_MS = 125_000

/**
 * Acompanha um comando até ele terminar (o computador o pega na busca seguinte, no ritmo de config.intervaloS). Quem marca
 * o pedido como vencido na nuvem é a busca do próprio computador: o que não volta deixaria a tela esperando para sempre.
 */
export function useComando(id: number | null) {
  const { fonte } = useDados()
  const [lido, setLido] = React.useState<Comando | null>(null)
  React.useEffect(() => {
    if (id === null) return
    let vivo = true
    const inicio = Date.now()
    const ler = async () => {
      // a hora da pergunta, não a da resposta: a que demorou na rede conta como o pedido estava antes
      const perguntou = Date.now()
      const c = await fonte.lerComando(id).catch(() => null)
      if (!vivo) return
      const venceu = c?.estado === "pendente" && perguntou - inicio > PEDIDO_VENCE_MS
      if (c) setLido(venceu ? { ...c, estado: "expirado" } : c)
      if (c && (venceu || ["feito", "recusado", "expirado"].includes(c.estado))) return
      if (Date.now() - inicio < 5 * 60_000) setTimeout(ler, 1500)
    }
    void ler()
    return () => {
      vivo = false
    }
  }, [fonte, id])
  return lido && lido.id === id ? lido : null
}

function textoDaJanela(
  t: ReturnType<typeof useT>["t"],
  janela: JanelaDoLogin,
  computador: string,
  email: string
): string {
  if (!janela.aberto) return t("contas.login.janela.naoAbriu", { computador })
  if (!janela.privado) return t("contas.login.janela.normal", { computador, email })
  return janela.navegador
    ? t("contas.login.janela.anonimaDo", { navegador: janela.navegador, computador, email })
    : t("contas.login.janela.anonima", { computador, email })
}

/** O login próprio de uma conta num computador, na lista da nuvem (0.28.0). */
export function loginProprioDe(computadores: Computador[], computadorId: string, contaId: string) {
  return computadores.find((c) => c.id === computadorId)?.loginsProprios?.find((l) => l.contaId === contaId)
}

export function DialogoLogin({
  aberto,
  aoFechar,
  conta,
  proprio,
}: {
  aberto: boolean
  aoFechar: () => void
  /** Sem conta: conectar uma nova. Com conta: entrar de novo nela. */
  conta?: Conta
  /** 0.28.0, com conta: o Entrar só neste computador (o login próprio dele), para a conta valer também nele. */
  proprio?: { computadorId: string }
}) {
  const { t, idioma } = useT()
  const { fonte, atualizadoEm } = useDados()
  const estado = useEstado()
  const agora = useAgora(5000)
  const acao = useAcao()
  const situacaoDe = (c: Computador) => estadoComputador(c, agora, atualizadoEm, estado.config.intervaloS)
  const atrasado = (c: Computador) => situacaoDe(c) === "atrasado"
  // 0.34.2: o atrasado (até 2 min sem sinal) também serve, depois dos que estão em dia: ele pega o pedido quando voltar a
  // buscar. Só com os em dia, um atraso de segundos dizia "nenhum computador ligado" a quem precisava entrar na conta
  const ligados = estado.computadores
    .filter((c) => podeReceberPedido(situacaoDe(c)))
    .sort((a, b) => Number(atrasado(a)) - Number(atrasado(b)))
  // quem abre passa key={chave da abertura}: o formulário nasce limpo a cada vez
  const [email, setEmail] = React.useState(conta?.email ?? "")
  const [cmdId, setCmdId] = React.useState<number | null>(null)
  // 0.31.0: o computador que recebeu o pedido. O código e o Cancelar vão a ele, e não ao que estiver marcado na hora
  const [pcDoPedido, setPcDoPedido] = React.useState<string | null>(null)
  const [codigo, setCodigo] = React.useState("")
  const [enviando, setEnviando] = React.useState(false)
  // Conta nova: a pessoa escolhe o provedor. Entrar de novo: o provedor é o da conta, sem escolha.
  const [provedorSel, setProvedorSel] = React.useState<Provedor>("claude")
  const provedor: Provedor = conta ? provedorDaConta(conta) : provedorSel
  const agy = provedor === "agy"
  // 0.25.0: o login do agy só serve num computador que tem o agy (a nuvem só dá conta do agy a quem o roda)
  const opcoes = proprio ? ligados.filter((c) => c.id === proprio.computadorId) : computadoresDoLogin(ligados, agy, conta?.id)
  // 0.31.0: o que vem marcado não muda sozinho quando a lista de ligados muda. O marcado que desligou deixa o campo sem
  // escolha (e volta a valer se ele religar); sem nada marcado, vale a sugestão da hora
  const sugerido = computadorSugerido(conta, opcoes)
  // 0.34.2: o atrasado pode ter acabado de ser fechado; com outro em dia na lista, ele só vai se a pessoa o escolher
  const marca = opcoes.some((c) => c.id === sugerido && atrasado(c)) && opcoes.some((c) => !atrasado(c)) ? null : sugerido
  const [marcado, setMarcado] = React.useState<string>(() => proprio?.computadorId ?? marca ?? "")
  const pc = marcado || (marca ?? "")
  const pcLigado = opcoes.some((c) => c.id === pc)
  const cmd = useComando(cmdId)
  // o último código mandado: a resposta do login aparece embaixo do campo (antes, só um "enviado" que sumia)
  const [cmdCodigoId, setCmdCodigoId] = React.useState<number | null>(null)
  const respCodigo = respostaDoCodigo(useComando(cmdCodigoId))
  const [doEmail, setDoEmail] = React.useState(false)
  // A resposta do "conectar" traz o login aberto no computador: o id (para mandar o código) e o endereço oficial.
  const loginId = typeof cmd?.resposta?.login_id === "string" ? cmd.resposta.login_id : null
  const url = agy ? urlDeLoginAgy(cmd?.resposta?.url) : urlDeLogin(cmd?.resposta?.url)
  const janela = agy ? null : janelaDoLogin(cmd?.resposta?.janela)
  const nomePc = estado.computadores.find((c) => c.id === (pcDoPedido ?? pc))?.nome ?? ""
  // Conectada de verdade: a conta nova apareceu, ou a que pedia login deixou de pedir (comparando com o pedido).
  // A conta que prova é a do provedor do pedido: o mesmo e-mail no outro provedor não prova nada.
  // Quem entra antes de o login acabar não pedia login (0.34.0): a prova é a data dele, que só um login novo faz andar.
  const [antes, setAntes] = React.useState<{ existia: boolean; precisava: boolean; ate: string | null; proprio?: string | null } | null>(null)
  // Com a conta dada, é ela (0.31.0): o mesmo e-mail pode ter duas contas, uma por organização, e uma não prova a outra.
  const daConta = (c: Conta) =>
    conta ? c.id === conta.id : c.email === email.trim().toLowerCase() && provedorDaConta(c) === provedor
  const alvo = estado.contas.find(daConta)
  // no login próprio, a prova é a linha dele na nuvem: nova, ou gravada de novo e valendo
  const loginProprio = proprio && conta ? loginProprioDe(estado.computadores, proprio.computadorId, conta.id) : undefined
  const renovada = !proprio && !!cmdId && !!antes?.existia && !!alvo && !alvo.precisaLogin && loginRenovado(antes.ate, alvo.loginAte)
  const prazo = alvo && !proprio ? prazoDoLogin(alvo, agora) : null
  const conectada = proprio
    ? !!cmdId && !!antes && !!loginProprio && !loginProprio.precisaLogin && loginProprio.gravadoEm !== antes.proprio
    : !!cmdId && !!antes && !!alvo && !alvo.precisaLogin && (antes.existia ? antes.precisava || renovada : true)

  const pedir = async () => {
    // o destino é o que estava na tela no clique, mesmo que a lista de ligados mude no meio do pedido
    const destino = proprio?.computadorId ?? pc
    setAntes({ existia: !!alvo, precisava: !!alvo?.precisaLogin, ate: alvo?.loginAte ?? null, proprio: loginProprio?.gravadoEm ?? null })
    setEnviando(true)
    if (proprio && conta) {
      const [ok, c] = await acao(() =>
        fonte.comando(destino, "entrar_proprio", { conta_id: conta.id, email: conta.email })
      )
      setEnviando(false)
      if (ok) {
        setPcDoPedido(destino)
        setCmdId(c.id)
      }
      return
    }
    const acaoConectar: AcaoComando = conta
      ? agy
        ? "entrar_de_novo_agy"
        : "entrar_de_novo"
      : agy
        ? "conectar_agy"
        : "conectar"
    // a conta pedida vai junto: se ela for removida enquanto o login espera, ele não a traz de volta (0.33.3; a do agy, 0.33.5)
    const pedida = conta ? { conta_id: conta.id } : {}
    const [ok, c] = await acao(() => fonte.comando(destino, acaoConectar, { ...pedida, email: email.trim().toLowerCase() }))
    setEnviando(false)
    if (ok) {
      setPcDoPedido(destino)
      setCmdId(c.id)
    }
  }

  const estadoCmd = cmd?.estado ?? (cmdId ? "pendente" : null)
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {proprio && conta
              ? t("contas.login.tituloProprio", { conta: conta.email, computador: nomePc })
              : conta
                ? t("contas.login.tituloEntrar", { conta: conta.email })
                : t("contas.login.tituloConectar")}
          </DialogTitle>
          <DialogDescription>
            {proprio
              ? t("contas.login.descricaoProprio", { computador: nomePc })
              : agy
                ? t("contas.login.descricaoAgy")
                : t("contas.login.descricao")}
          </DialogDescription>
        </DialogHeader>
        {!cmdId ? (
          <form
            id="form-login"
            onSubmit={(e) => {
              e.preventDefault()
              void pedir()
            }}
          >
            <FieldGroup>
              {!conta ? (
                <Field>
                  <FieldLabel>{t("contas.login.provedor")}</FieldLabel>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={provedorSel}
                    onValueChange={(v) => {
                      if (!v) return
                      setProvedorSel(v as Provedor)
                      // outro provedor, outra lista: o marcado que não serve a ele sai
                      const novas = computadoresDoLogin(ligados, v === "agy")
                      if (!novas.some((c) => c.id === marcado)) setMarcado("")
                    }}
                    className="self-start"
                  >
                    <ToggleGroupItem value="claude">{t("contas.provedor.claude")}</ToggleGroupItem>
                    <ToggleGroupItem value="agy">{t("contas.provedor.agy")}</ToggleGroupItem>
                  </ToggleGroup>
                </Field>
              ) : null}
              <Field>
                <FieldLabel htmlFor="login-email">{t("contas.login.email")}</FieldLabel>
                <Input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  readOnly={!!conta}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("contas.login.emailExemplo")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="login-pc">{t("contas.login.computador")}</FieldLabel>
                {opcoes.length ? (
                  <Select value={pcLigado ? pc : ""} onValueChange={(v) => v && setMarcado(v)}>
                    <SelectTrigger id="login-pc" className="w-full">
                      <SelectValue placeholder={t("contas.login.escolherComputador")} />
                    </SelectTrigger>
                    <SelectContent>
                      {opcoes.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {atrasado(c) ? t("contas.login.computadorAtrasado", { computador: c.nome }) : c.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Alert>
                    <AlertDescription>{t(agy ? "contas.login.semComputadorAgy" : "contas.login.semComputador")}</AlertDescription>
                  </Alert>
                )}
                {pcLigado ? (
                  <p className="text-sm font-semibold" role="status">
                    {t("contas.login.ondeAbre", { computador: nomePc })}
                  </p>
                ) : null}
              </Field>
              {conta && prazo && prazo.fase !== "longe" ? (
                <Alert>
                  <AlertDescription>
                    {t(`contas.login.convite.${prazo.fase}`, { ate: fmtDiaMesHora(prazo.ate, idioma) })}
                  </AlertDescription>
                </Alert>
              ) : conta && alvo && !proprio && loginAindaVale(alvo, agora) ? (
                <Alert>
                  <AlertDescription>{t("contas.login.jaEntrou")}</AlertDescription>
                </Alert>
              ) : null}
            </FieldGroup>
          </form>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm font-semibold">{t("contas.login.pedidoEm", { computador: nomePc })}</p>
            <div className="flex items-start gap-3 rounded-lg border p-3 text-sm" role="status" aria-live="polite">
              {estadoCmd === "feito" ? (
                <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-ok" />
              ) : estadoCmd === "recusado" || estadoCmd === "expirado" ? (
                <XCircleIcon className="mt-0.5 size-4 shrink-0 text-erro" />
              ) : (
                <Loader2Icon className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
              )}
              <span>
                {conectada
                  ? renovada && alvo?.loginAte
                    ? t("contas.login.renovada", { ate: fmtDiaMesHora(alvo.loginAte, idioma) })
                    : t("contas.login.conectada")
                  : estadoCmd === "feito" && janela
                    ? textoDaJanela(t, janela, nomePc, email.trim().toLowerCase())
                    : estadoCmd
                      ? t(`contas.login.estados.${estadoCmd}`)
                      : null}
              </span>
            </div>
            {estadoCmd === "feito" && url && !conectada ? (
              <div className="flex flex-col items-start gap-2 text-sm text-muted-foreground">
                <p>{janela?.aberto ? t("contas.login.outroAparelho") : t("contas.login.abrirAqui")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" size="sm">
                    <a href={url} target="_blank" rel="noopener noreferrer">
                      <ExternalLinkIcon data-icon="inline-start" />
                      {t("contas.login.abrirLogin")}
                    </a>
                  </Button>
                  <BotaoCopiar texto={url} rotulo={t("contas.login.copiarLogin")} />
                </div>
                {janela?.privado ? null : <p className="text-xs">{t("contas.login.anonima")}</p>}
              </div>
            ) : null}
            {estadoCmd === "feito" && !url && !conectada ? (
              <p className="text-sm text-muted-foreground">
                {t(agy ? "contas.login.semEnderecoAgy" : "contas.login.semEndereco", { email: email.trim().toLowerCase() })}
              </p>
            ) : null}
            {estadoCmd === "feito" && !conectada ? (
              <p className="text-xs text-muted-foreground">
                {t(agy ? "contas.login.terminalAgy" : "contas.login.terminal", { email: email.trim().toLowerCase() })}
              </p>
            ) : null}
            {estadoCmd === "feito" && loginId && !conectada ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={async (e) => {
                  e.preventDefault()
                  // o do e-mail nem sai daqui: diz onde ele vai (o computador antigo o mandaria ao login, que só esperaria).
                  // Só no login do assistente: o do AGY é o do Google, que não manda código numérico por e-mail.
                  if (!agy && pareceCodigoDoEmail(codigo)) {
                    setDoEmail(true)
                    return
                  }
                  const [ok, c] = await acao(
                    () => fonte.comando(pcDoPedido ?? pc, agy ? "codigo_login_agy" : "codigo_login", { login_id: loginId, codigo: codigo.trim() }),
                    t("contas.login.codigoEnviado")
                  )
                  if (ok) {
                    setCodigo("")
                    setCmdCodigoId(c.id)
                  }
                }}
              >
                <FieldLabel htmlFor="login-codigo">{t(agy ? "contas.login.codigoAgy" : "contas.login.codigo")}</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id="login-codigo"
                    value={codigo}
                    onChange={(e) => {
                      setCodigo(e.target.value)
                      setDoEmail(false)
                    }}
                    autoComplete="off"
                    className="font-mono"
                    aria-describedby="login-codigo-resposta"
                  />
                  <Button type="submit" variant="outline" disabled={!codigo.trim()}>
                    {t("contas.login.enviarCodigo")}
                  </Button>
                </div>
                <p
                  id="login-codigo-resposta"
                  role="status"
                  aria-live="polite"
                  className={
                    doEmail || respCodigo?.tipo === "erro" ? "text-xs text-erro" : "text-xs text-muted-foreground"
                  }
                >
                  {doEmail
                    ? t("contas.login.codigoDoEmail")
                    : respCodigo?.tipo === "esperando"
                      ? t("contas.login.codigoEsperando")
                      : respCodigo?.tipo === "erro"
                        ? (respCodigo.texto ?? t("contas.login.codigoSemResposta"))
                        : respCodigo?.tipo === "ok"
                          ? (respCodigo.texto ?? t("contas.login.codigoRecebido"))
                          : null}
                </p>
              </form>
            ) : null}
          </div>
        )}
        <DialogFooter>
          {!cmdId ? (
            <>
              <Button variant="outline" onClick={aoFechar}>
                {t("comum.cancelar")}
              </Button>
              <Button type="submit" form="form-login" disabled={!pcLigado || !email || enviando}>
                {enviando ? <Spinner /> : null}
                {t("contas.login.enviar")}
              </Button>
            </>
          ) : conectada || estadoCmd === "recusado" || estadoCmd === "expirado" ? (
            <Button onClick={aoFechar}>{t("comum.fechar")}</Button>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={async () => {
                  if (loginId) await acao(() => fonte.comando(pcDoPedido ?? pc, agy ? "cancelar_login_agy" : "cancelar_login", { login_id: loginId }))
                  aoFechar()
                }}
              >
                {t("contas.login.cancelar")}
              </Button>
              <Button onClick={aoFechar}>{t("comum.fechar")}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
