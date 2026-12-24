#!/usr/bin/env node
// Capturas de cada seção do painel no modo demonstração, no celular (390x844) e no computador (1440x900), claro e
// escuro, com conferência de rolagem horizontal e de erro no console. Salva em capturas/ (ignorada pelo git).
//
//   npm run build && npm run capturas          sobe o "vite preview" do build e fotografa
//   npm run capturas --dev                  usa o servidor de desenvolvimento (mais rápido para ajustar)
//   URL=http://localhost:5173 npm run capturas   fotografa um servidor que já está de pé
//   SO=uso,contas npm run capturas          só algumas seções
//   IDIOMA=en npm run capturas              tudo em inglês (capturas/en-*.png) e confere se sobrou texto em português
//   ALVO=celular,celular-estreito TEMA=claro npm run capturas   só alguns tamanhos e um tema
//
// Usa o playwright-core 1.63.0 fixo do package.json e o Chromium que já está na máquina (CHROME=<caminho> para outro).
// NÃO roda "playwright install".

/* global document, window, getComputedStyle */
import { existsSync, readdirSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { chromium } from "playwright-core"

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..")
const SAIDA = join(RAIZ, "capturas")
const args = new Set(process.argv.slice(2))

const PAGINAS = [
  ["visao", "/"],
  ["contas", "/contas"],
  ["computadores", "/computadores"],
  ["uso", "/uso"],
  ["projetos", "/projetos"],
  ["troca", "/troca"],
  ["alertas", "/alertas"],
  ["integracoes", "/integracoes"],
  ["time", "/time"],
  ["minha-conta", "/conta"],
  ["como-funciona", "/como-funciona"],
  ["saude", "/saude"],
  // 0.23.1: os estados do conselheiro de contas com dados de exemplo (só no servidor de desenvolvimento)
  ...(args.has("--dev") ? [["conselho-estados", "/scripts/vitrine-conselho.html"]] : []),
  ["entrar", "/entrar"],
  ["duas-etapas", "/duas-etapas"],
  ["ativar-duas-etapas", "/ativar-duas-etapas"],
  ["esqueci", "/esqueci"],
  ["nova-senha", "/nova-senha"],
  ["convite", "/aceitar?convite=exemplo"],
]

// Rótulos das interações no idioma da rodada (as caixas de diálogo também são conferidas em inglês).
const L = (pt, en) => (process.env.IDIOMA === "en" ? en : pt)

const INTERACOES = [
  [
    // 0.20.1: no outro computador a consultoria não aparece, e o botão traz ela para cá
    "i-projetos-outro-computador",
    "/projetos",
    async (p) => {
      await p.getByRole("tab", { name: "Desktop" }).click()
    },
  ],
  [
    "i-projetos-novo",
    "/projetos",
    async (p) => {
      await p.getByRole("button", { name: L("Novo projeto", "New project") }).first().click()
    },
  ],
  [
    "i-projetos-so-neste-computador",
    "/projetos",
    async (p) => {
      await p.getByRole("button", { name: L("Todos", "All") }).first().click()
    },
  ],
  [
    // 0.21.1: digitar na pasta de um projeto, só neste computador, a mesma pasta de um agente do OpenBot (o Suporte da
    // demonstração) não tira o campo da tela nem o cursor dele, antes, no meio e depois da pasta igual. Falha se o
    // valor ou o foco se perder. A regra da demonstração vale em todos os computadores, e o defeito antigo só escondia
    // a regra deste computador: tira o "em todos" antes de digitar.
    "i-projetos-pasta-de-agente",
    "/projetos",
    async (p) => {
      const campo = p.getByLabel(L("Pasta", "Folder"), { exact: true }).first()
      await campo.scrollIntoViewIfNeeded()
      const emTodos = p.getByRole("checkbox", { name: L("Em todos", "On all"), exact: true }).first()
      if ((await emTodos.getAttribute("aria-checked")) !== "true") throw new Error("pasta: a primeira regra não vale em todos")
      await emTodos.click()
      await campo.fill("")
      const conferir = async (esperado) => {
        const ativo = await p.evaluate(() => {
          const el = document.activeElement
          return el && el.tagName === "INPUT" ? el.value : null
        })
        if (ativo !== esperado)
          throw new Error(`pasta: esperava ${JSON.stringify(esperado)} com o cursor, veio ${JSON.stringify(ativo)}`)
      }
      const pasta = L("~/agentes/suporte", "~/agents/support")
      await campo.pressSequentially(pasta, { delay: 20 })
      await conferir(pasta)
      await p.keyboard.type("/x", { delay: 20 })
      await conferir(`${pasta}/x`)
      await p.keyboard.press("Backspace")
      await p.keyboard.press("Backspace")
      await conferir(pasta)
    },
  ],
  [
    // 0.22.0: a lista das pastas da barra do OpenBot no editor do projeto. Só aparece com o computador na 0.22.0 ou
    // mais nova: rode com VITE_REVEZA_VERSAO=0.22.0 antes do lançamento, que põe a versão no package.json.
    "i-projetos-pasta-openbot",
    "/projetos",
    async (p) => {
      const escolher = p.getByRole("combobox", { name: L("Escolher uma pasta do OpenBot", "Choose an OpenBot folder") })
      await escolher.first().scrollIntoViewIfNeeded()
      await escolher.first().click()
      await p.getByRole("option").first().waitFor()
    },
  ],
  [
    // 0.22.0: escolher uma pasta livre põe a regra no rascunho, com o caminho da pasta, e a pasta sai da lista
    "i-projetos-pasta-openbot-escolhida",
    "/projetos",
    async (p) => {
      // conta os botões de tirar a pasta: o texto da regra aparece também na linha do agente que ela pega
      const regra = L("Pasta do OpenBot: ", "OpenBot folder: ")
      const tirar = p.getByRole("button", { name: L(/^Remover a pasta do OpenBot /, /^Remove the OpenBot folder /) })
      const antes = await tirar.count()
      const escolher = p.getByRole("combobox", { name: L("Escolher uma pasta do OpenBot", "Choose an OpenBot folder") })
      await escolher.first().scrollIntoViewIfNeeded()
      await escolher.first().click()
      const livre = p.locator('[role="option"]:not([data-disabled])').first()
      const texto = ((await livre.textContent()) ?? "").split(" · ")[0].trim()
      if (!texto) throw new Error("pasta do OpenBot: nenhuma pasta livre na lista")
      await livre.click()
      await p.getByText(`${regra}${texto}`).first().waitFor()
      const depois = await tirar.count()
      if (depois !== antes + 1) throw new Error(`pasta do OpenBot: esperava ${antes + 1} regras, veio ${depois}`)
      await p.getByText(`${regra}${texto}`).first().scrollIntoViewIfNeeded()
    },
  ],
  [
    // 0.22.1: ligar a Agência mostra, antes de salvar, o computador que troca de conta
    "i-projetos-ligar-o-que-muda",
    "/projetos",
    async (p) => {
      await p.getByRole("switch", { name: L("Ligar Agência", "Turn on Agency") }).first().click()
      const titulo = p.getByText(L("O que muda para as conversas ao salvar", "What changes for conversations when you save")).first()
      await titulo.waitFor()
      await titulo.scrollIntoViewIfNeeded()
    },
  ],
  [
    // 0.22.1: sem a conta de trabalho, a Agência fica só com a do laboratório (sem login na demonstração): o Salvar
    // recusa, não grava e diz o motivo. Falha se a recusa não aparecer.
    "i-projetos-ligar-recusado",
    "/projetos",
    async (p) => {
      await p.getByRole("switch", { name: L("Ligar Agência", "Turn on Agency") }).first().click()
      const trabalho = p.getByRole("checkbox", { name: L("trabalho@exemplo.com", "work@example.com"), exact: true }).first()
      await trabalho.scrollIntoViewIfNeeded()
      await trabalho.click()
      await p.getByRole("button", { name: L("Salvar", "Save"), exact: true }).first().click()
      const recusa = p.getByText(L("Não dá para ligar Agência", "Can't turn on Agency"), { exact: false }).first()
      await recusa.waitFor()
      await recusa.scrollIntoViewIfNeeded()
    },
  ],
  [
    "i-contas-editar",
    "/contas",
    async (p) => {
      await p
        .getByRole("button", { name: L(/^Ações: trabalho/, /^Actions: work/) })
        .first()
        .click()
      await p.getByRole("menuitem", { name: L("Editar regras", "Edit rules") }).click()
    },
  ],
  [
    // 0.20.2: o menu da coluna Projeto, com os projetos e subprojetos marcados para a conta
    "i-contas-alocar",
    "/contas",
    async (p) => {
      await p
        .getByRole("button", { name: L("Alocar", "Assign") })
        .first()
        .click()
    },
  ],
  [
    // 0.20.2: alocar dali grava e a coluna mostra o projeto novo, com o aviso de que deu certo
    "i-contas-alocado",
    "/contas",
    async (p) => {
      await p
        .getByRole("button", { name: L("Alocar", "Assign") })
        .first()
        .click()
      await p.getByRole("menuitemcheckbox", { name: "Consultoria" }).click()
      await p.getByText(L("agora está em Consultoria", "is now in Consultoria")).waitFor()
    },
  ],
  [
    "i-contas-conectar",
    "/contas",
    async (p) => {
      await p
        .getByRole("button", { name: L("Conectar conta", "Connect account") })
        .first()
        .click()
    },
  ],
  [
    "i-computadores-ligar-nome",
    "/computadores",
    async (p) => {
      await p
        .getByRole("button", { name: L("Ligar computador novo", "Link new computer") })
        .first()
        .click()
      await p.getByLabel(L("Nome do computador novo", "Name of the new computer")).fill(L("Notebook da Ana", "Ana's laptop"))
    },
  ],
  [
    "i-computadores-ligar",
    "/computadores",
    async (p) => {
      await p
        .getByRole("button", { name: L("Ligar computador novo", "Link new computer") })
        .first()
        .click()
      await p.getByLabel(L("Nome do computador novo", "Name of the new computer")).fill(L("Notebook da Ana", "Ana's laptop"))
      await p.getByRole("button", { name: L("Gerar o código de acesso", "Generate the access code") }).click()
      await p.getByText(L("Ligando Notebook da Ana", "Linking Ana's laptop")).waitFor()
      await p.getByText(L("Quando ele pedir, cole este código de acesso:", "When it asks, paste this access code:")).waitFor()
    },
  ],
  [
    "i-computadores-revogar",
    "/computadores",
    async (p) => {
      await p
        .getByRole("button", { name: L("Revogar", "Revoke") })
        .first()
        .click()
    },
  ],
  [
    "i-computadores-trocar",
    "/computadores",
    async (p) => {
      await p
        .getByRole("button", { name: L("Trocar conta agora", "Switch account now") })
        .first()
        .click()
    },
  ],
  [
    "i-alertas-novo",
    "/alertas",
    async (p) => {
      await p
        .getByRole("button", { name: L("Novo alerta", "New alert") })
        .first()
        .click()
    },
  ],
  [
    "i-integracoes-chave",
    "/integracoes",
    async (p) => {
      await p.getByRole("button", { name: L("Nova chave", "New key") }).click()
      await p.getByLabel(L("Nome", "Name")).fill(L("Painel de exemplo", "Example panel"))
      await p.getByRole("button", { name: L("Criar chave", "Create key") }).click()
      await p.getByText(L("Sua chave", "Your key")).waitFor()
    },
  ],
  [
    "i-troca-rascunho",
    "/troca",
    async (p) => {
      await p.getByLabel(L("Rodízio", "Rotation")).click()
    },
  ],
  [
    "i-troca-criticas",
    "/troca",
    async (p) => {
      const ligar = p.getByLabel(L("Segurar as sessões comuns quando faltar folga", "Hold regular sessions when room runs out"))
      await ligar.click()
      await ligar.scrollIntoViewIfNeeded()
    },
  ],
  [
    "i-time-convidar",
    "/time",
    async (p) => {
      await p
        .getByRole("button", { name: L("Convidar", "Invite") })
        .first()
        .click()
    },
  ],
  [
    "i-simulador",
    "/como-funciona",
    async (p, alvo) => {
      await p.getByLabel(L("Uma sessão acabou de bater no limite", "A session just hit the limit")).click()
      await p
        .getByText(alvo.mobile ? L("Conta B", "Account B") : L("Situação", "Situation"), { exact: true })
        .first()
        .scrollIntoViewIfNeeded()
    },
  ],
  [
    "i-menu-recolhido",
    "/uso",
    async (p, alvo) => {
      if (alvo.mobile) return
      await p.locator('[data-sidebar="trigger"]').first().click()
    },
  ],
  [
    // 0.23.0: o relatório do mês por projeto aberto na tela de Uso (a demonstração não tem projeto separado, então
    // a prova de separação não aparece aqui; ela tem os testes de relatorio.test e da tela)
    "i-relatorio",
    "/uso",
    async (p) => {
      await p.getByRole("button", { name: L("Relatório do mês", "Monthly report") }).first().click()
      await p.getByText(L("Contas usadas", "Accounts used")).first().waitFor()
    },
  ],
  [
    // 0.23.0: o mesmo relatório como sai no papel (cores claras em qualquer tema, sem o resto da página)
    "i-relatorio-impressao",
    "/uso",
    async (p) => {
      await p.getByRole("button", { name: L("Relatório do mês", "Monthly report") }).first().click()
      await p.getByText(L("Contas usadas", "Accounts used")).first().waitFor()
      await p.emulateMedia({ media: "print" })
    },
  ],
  [
    "i-ingles",
    "/",
    async (p) => {
      await p.evaluate(() => localStorage.setItem("reveza.idioma", "en"))
      await p.reload({ waitUntil: "networkidle" })
    },
  ],
  [
    "i-ingles-troca",
    "/troca",
    async (p) => {
      await p.evaluate(() => localStorage.setItem("reveza.idioma", "en"))
      await p.reload({ waitUntil: "networkidle" })
    },
  ],
]

const ALVOS = [
  { nome: "celular", viewport: { width: 390, height: 844 }, escala: 2, mobile: true },
  { nome: "celular-estreito", viewport: { width: 360, height: 780 }, escala: 2, mobile: true },
  { nome: "desktop", viewport: { width: 1440, height: 900 }, escala: 1, mobile: false },
].filter((a) => !process.env.ALVO || process.env.ALVO.split(",").includes(a.nome))
const TEMAS = ["claro", "escuro"].filter((t) => !process.env.TEMA || t === process.env.TEMA)

/** O da variável CHROME ou o Chromium do Playwright mais novo que estiver instalado (o número da pasta muda a cada versão). */
function executavel() {
  if (process.env.CHROME) return process.env.CHROME
  const deTeste = "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
  const lugares = [
    [join(homedir(), "Library/Caches/ms-playwright"), [`chrome-mac-arm64/${deTeste}`, `chrome-mac-x64/${deTeste}`]],
    [join(homedir(), ".cache/ms-playwright"), ["chrome-linux64/chrome", "chrome-linux/chrome"]],
  ]
  for (const [pasta, dentro] of lugares) {
    const versoes = existsSync(pasta) ? readdirSync(pasta).filter((n) => /^chromium-\d+$/.test(n)) : []
    versoes.sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
    const achado = versoes.flatMap((v) => dentro.map((d) => join(pasta, v, d))).find((c) => existsSync(c))
    if (achado) return achado
  }
  return undefined
}

async function subirServidor() {
  if (process.env.URL) return { url: process.env.URL.replace(/\/$/, ""), fechar: async () => {} }
  const vite = await import("vite")
  if (args.has("--dev")) {
    const s = await vite.createServer({ root: RAIZ, server: { port: 5199, strictPort: true }, logLevel: "error" })
    await s.listen()
    return { url: "http://localhost:5199", fechar: () => s.close() }
  }
  if (!existsSync(join(RAIZ, "dist", "index.html"))) throw new Error("rode 'npm run build' antes (ou use --dev)")
  const s = await vite.preview({ root: RAIZ, preview: { port: 4199, strictPort: true }, logLevel: "error" })
  return { url: "http://localhost:4199", fechar: () => new Promise((r) => s.httpServer.close(r)) }
}

const so = process.env.SO ? new Set(process.env.SO.split(",")) : null
const IDIOMA = process.env.IDIOMA === "en" ? "en" : null
const PREFIXO = IDIOMA ? `${IDIOMA}-` : ""
// Sinais de português num painel que devia estar em inglês (os nomes de idioma do seletor ficam de fora).
const PORTUGUES =
  /[ãõçâêôáéíóú]|\b(conta|contas|computador|computadores|semana|horas|troca|agora|há|desde|renova|sessão|nuvem|exemplo|não|para|com|uma|um|em uso|livre|esgotada|leitura)\b/i
function textoEmPortugues(texto) {
  return (
    texto
      .replace(/Português( \(Brasil\))?/g, "")
      .split("\n")
      // e-mails, endereços e os campos da API (o contrato da API não muda com o idioma da tela) não contam
      .map((l) => l.replace(/\S+@\S+|https?:\/\/\S+|"[a-z_]+"\s*:/g, "").trim())
      .filter((l) => l && PORTUGUES.test(l))
      .slice(0, 8)
  )
}
const servidor = await subirServidor()
const navegador = await chromium.launch({
  executablePath: executavel(),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
})
await mkdir(SAIDA, { recursive: true })

const problemas = []
let fotos = 0
try {
  for (const alvo of ALVOS) {
    for (const tema of TEMAS) {
      const contexto = await navegador.newContext({
        viewport: alvo.viewport,
        deviceScaleFactor: alvo.escala,
        isMobile: alvo.mobile,
        hasTouch: alvo.mobile,
        colorScheme: tema === "escuro" ? "dark" : "light",
        locale: "pt-BR",
        timezoneId: "America/Sao_Paulo",
        serviceWorkers: "block",
      })
      if (IDIOMA) await contexto.addInitScript((i) => localStorage.setItem("reveza.idioma", i), IDIOMA)
      const pagina = await contexto.newPage()
      let erros = []
      pagina.on("console", (m) => m.type() === "error" && erros.push(m.text()))
      pagina.on("pageerror", (e) => erros.push(String(e)))
      for (const [nome, caminho] of PAGINAS) {
        if (so && !so.has(nome)) continue
        erros = []
        const sep = caminho.includes("?") ? "&" : "?"
        await pagina.goto(`${servidor.url}${caminho}${sep}demo=1`, { waitUntil: "networkidle" })
        await pagina.evaluate(() => document.fonts.ready)
        await pagina.waitForTimeout(2200)
        const largura = await pagina.evaluate(() => ({
          rolagem: document.documentElement.scrollWidth,
          tela: window.innerWidth,
          vazando: [...document.querySelectorAll("body *")]
            .filter((el) => {
              const r = el.getBoundingClientRect()
              return r.width > 0 && r.right > window.innerWidth + 1 && getComputedStyle(el).position !== "fixed"
            })
            .slice(0, 5)
            .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`),
        }))
        const base = `${PREFIXO}${alvo.nome}-${tema}-${nome}`
        if (IDIOMA) {
          const sobra = textoEmPortugues(await pagina.evaluate(() => document.body.innerText))
          if (sobra.length) problemas.push({ captura: base, problema: "texto em português", detalhe: sobra })
        }
        await pagina.screenshot({ path: join(SAIDA, `${base}.png`), fullPage: true })
        fotos++
        if (largura.rolagem > largura.tela + 1)
          problemas.push({ captura: base, problema: "rolagem horizontal", detalhe: largura })
        if (erros.length) problemas.push({ captura: base, problema: "erro no console", detalhe: erros.slice(0, 5) })
      }
      // Interações: caixas de diálogo, rascunho, menu recolhido e o painel em inglês.
      for (const [nome, caminho, fazer] of INTERACOES) {
        if (so && !so.has(nome) && !so.has("interacoes")) continue
        if (IDIOMA && nome.startsWith("i-ingles")) continue
        erros = []
        // cada interação começa na tela; as de impressão emulam o papel e fotografam a página inteira
        await pagina.emulateMedia({ media: null })
        const impressao = nome.endsWith("-impressao")
        await pagina.goto(`${servidor.url}${caminho}${caminho.includes("?") ? "&" : "?"}demo=1`, {
          waitUntil: "networkidle",
        })
        await pagina.waitForTimeout(700)
        try {
          await fazer(pagina, alvo)
          await pagina.waitForTimeout(900)
          if (IDIOMA) {
            const sobra = textoEmPortugues(await pagina.evaluate(() => document.body.innerText))
            if (sobra.length)
              problemas.push({
                captura: `${PREFIXO}${alvo.nome}-${tema}-${nome}`,
                problema: "texto em português",
                detalhe: sobra,
              })
          }
          await pagina.screenshot({
            path: join(SAIDA, `${PREFIXO}${alvo.nome}-${tema}-${nome}.png`),
            fullPage: impressao,
          })
          fotos++
        } catch (e) {
          problemas.push({
            captura: `${alvo.nome}-${tema}-${nome}`,
            problema: "interação falhou",
            detalhe: String(e).slice(0, 200),
          })
        }
        if (erros.length)
          problemas.push({
            captura: `${alvo.nome}-${tema}-${nome}`,
            problema: "erro no console",
            detalhe: erros.slice(0, 5),
          })
        if (!IDIOMA) await pagina.evaluate(() => localStorage.removeItem("reveza.idioma"))
      }
      if (alvo.mobile && (!so || so.has("menu"))) {
        await pagina.goto(`${servidor.url}/?demo=1`, { waitUntil: "networkidle" })
        await pagina.waitForTimeout(800)
        await pagina.locator('[data-sidebar="trigger"]').first().click()
        await pagina.waitForTimeout(600)
        await pagina.screenshot({ path: join(SAIDA, `${PREFIXO}${alvo.nome}-${tema}-menu.png`) })
        fotos++
      }
      await contexto.close()
    }
  }
} finally {
  await navegador.close()
  await servidor.fechar()
}

await writeFile(join(SAIDA, `${PREFIXO}relatorio.json`), JSON.stringify({ fotos, problemas }, null, 2))
console.log(`${fotos} capturas em ${SAIDA}`)
if (problemas.length) {
  for (const p of problemas) console.log(`PROBLEMA  ${p.captura}: ${p.problema} ${JSON.stringify(p.detalhe)}`)
  process.exit(1)
}
console.log("sem rolagem horizontal e sem erro no console")
