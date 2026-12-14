import { useT } from "@/i18n"
import type { BloqueioUsar } from "@/lib/usar-agora"

/**
 * O motivo de a conta não poder entrar, no texto da tela. É o mesmo nas telas Contas (Usar agora) e Computadores
 * (Trocar), para a pessoa ler a mesma frase pelo mesmo motivo nas duas (0.27.0).
 */
export function useTextoBloqueio() {
  const { t } = useT()
  return (b: BloqueioUsar) =>
    b.motivo === "pausada"
      ? t("contas.usarAgora.pausada")
      : b.motivo === "semLogin"
        ? t("contas.usarAgora.semLogin")
        : b.motivo === "esgotada"
          ? t("contas.usarAgora.esgotada")
          : b.motivo === "teto"
            ? t("contas.usarAgora.teto")
            : b.motivo === "foraDaAgenda"
              ? t("contas.usarAgora.foraDaAgenda")
              : b.motivo === "jaUsa"
                ? t("contas.usarAgora.jaUsa")
                : b.motivo === "semAgy"
                  ? t("contas.usarAgora.semAgy")
                  : b.motivo === "proprioCaiu"
                    ? t("contas.usarAgora.proprioCaiu")
                  : b.entrarAqui
                    ? t("contas.usarAgora.ocupadaEntrar", { computador: b.computador })
                    : t("contas.usarAgora.ocupada", { computador: b.computador })
}
