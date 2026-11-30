// 0.24.0 (item 7): o cartão "Possível gasto à toa", na tela de Uso. As contas estão em lib/gasto-a-toa.ts, sobre as
// sessões que a tela já carregou (nenhuma consulta nova). Só aponta sinais; nada aqui muda o que o Reveza decide.

import * as React from "react"
import { CircleAlertIcon, RepeatIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import type { Instantaneo, SessaoUso } from "@/dados/tipos"
import { useT } from "@/i18n"
import type { Cotacao } from "@/lib/cotacao"
import { fmtBrl, fmtDataHora, fmtNumero, fmtPct, fmtUsd } from "@/lib/formato"
import { gastoAToa } from "@/lib/gasto-a-toa"

export function GastoAToa({
  estado,
  sessoes,
  agora,
  cotacao,
}: {
  estado: Pick<Instantaneo, "computadores">
  sessoes: SessaoUso[] | null
  agora: Date
  cotacao: Cotacao | null
}) {
  const { t, idioma } = useT()
  const r = React.useMemo(() => (sessoes ? gastoAToa({ sessoes, agora }) : null), [sessoes, agora])
  const dinheiro = (v: number) => (cotacao ? `${fmtUsd(v, idioma)} (${fmtBrl(v * cotacao.valor, idioma)})` : fmtUsd(v, idioma))
  const vazio = r !== null && r.rotinas.length === 0 && r.sessoes.length === 0

  return (
    <Card data-cartao="gasto-a-toa">
      <CardHeader>
        <CardTitle>{t("uso.gastoAToa.titulo")}</CardTitle>
        <CardDescription>{t("uso.gastoAToa.descricao")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 text-sm">
        {!r ? (
          <Skeleton className="h-24 w-full" />
        ) : vazio ? (
          <p className="text-muted-foreground">{t("uso.gastoAToa.nada")}</p>
        ) : (
          <>
            <p className="font-medium">
              {t("uso.gastoAToa.resumo", { valor: dinheiro(r.usd), pct: fmtPct(r.fatia * 100, idioma) })}
            </p>

            {r.rotinas.length > 0 && (
              <section className="grid gap-2">
                <h3 className="flex items-center gap-2 font-medium">
                  <RepeatIcon className="size-4 text-muted-foreground" />
                  {t("uso.gastoAToa.rotinasTitulo")}
                </h3>
                <ul className="grid gap-2">
                  {r.rotinas.map((x) => (
                    <li key={x.chave} className="rounded-md border p-3">
                      <div className="truncate font-medium">{x.projeto || t("comum.semProjeto")}</div>
                      <div className="text-muted-foreground">
                        {t("uso.gastoAToa.rotina", {
                          n: fmtNumero(x.sessoes, idioma),
                          dias: fmtNumero(x.dias, idioma),
                          porDia: fmtNumero(x.porDia, idioma, Number.isInteger(x.porDia) ? 0 : 1),
                          min: fmtNumero(Math.max(1, Math.round(x.medianaMin)), idioma),
                          valor: dinheiro(x.usd),
                        })}
                      </div>
                    </li>
                  ))}
                </ul>
                {r.totalRotinas > r.rotinas.length && (
                  <p className="text-muted-foreground">
                    {t("uso.gastoAToa.mais", { n: fmtNumero(r.totalRotinas - r.rotinas.length, idioma) })}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">{t("uso.gastoAToa.rotinaDica")}</p>
              </section>
            )}

            {r.sessoes.length > 0 && (
              <section className="grid gap-2">
                <h3 className="flex items-center gap-2 font-medium">
                  <CircleAlertIcon className="size-4 text-muted-foreground" />
                  {t("uso.gastoAToa.sessoesTitulo")}
                </h3>
                <ul className="grid gap-2">
                  {r.sessoes.map((x) => {
                    const pc = estado.computadores.find((c) => c.id === x.sessao.computadorId)
                    return (
                      <li key={x.sessao.id} className="rounded-md border p-3">
                        <div className="flex min-w-0 items-baseline justify-between gap-3">
                          <span className="truncate font-medium">{x.sessao.projeto || t("comum.semProjeto")}</span>
                          <span className="shrink-0 font-medium tabular-nums">{fmtUsd(x.sessao.usd, idioma)}</span>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {[pc?.nome, fmtDataHora(x.sessao.inicio, agora, idioma)].filter(Boolean).join(" · ")}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {x.motivos.includes("rele") && (
                            <Badge variant="outline">
                              {t("uso.gastoAToa.rele", { k: fmtNumero(Math.round(x.tokensPorResposta / 1000), idioma) })}
                            </Badge>
                          )}
                          {x.motivos.includes("foraDoPadrao") && x.vezesMediana !== null && (
                            <Badge variant="outline">
                              {t("uso.gastoAToa.fora", { x: fmtNumero(Math.round(x.vezesMediana), idioma) })}
                            </Badge>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
                {r.totalSessoes > r.sessoes.length && (
                  <p className="text-muted-foreground">
                    {t("uso.gastoAToa.mais", { n: fmtNumero(r.totalSessoes - r.sessoes.length, idioma) })}
                  </p>
                )}
                <ul className="grid gap-1 text-xs text-muted-foreground">
                  {r.sessoes.some((x) => x.motivos.includes("rele")) && <li>{t("uso.gastoAToa.releDica")}</li>}
                  {r.sessoes.some((x) => x.motivos.includes("foraDoPadrao")) && <li>{t("uso.gastoAToa.foraDica")}</li>}
                </ul>
              </section>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
