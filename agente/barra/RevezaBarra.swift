// Reveza AI: a conta à vista na barra do Mac e numa ilha flutuante à direita (0.24.0, itens 15 e 16).
// Só lê o retrato que o agente grava (~/.reveza/barra.json): não troca conta, não fala com a rede, não vê login, token
// nem chave. Ligado e desligado por `reveza barra ligar | desligar`, que compila este arquivo com o swiftc da Apple.
//
//   RevezaBarra --arquivo <barra.json>                 o app (ícone na barra, menu e ilha)
//   RevezaBarra --arquivo <barra.json> --retrato <png> desenha a ilha aberta num PNG e sai (conferência sem janela)
import AppKit

let FORMATO_CONHECIDO = 1
/** O agente grava o retrato pelo menos a cada 5 min: mais velho que isto, o agente parou. */
let VELHO_S: Double = 12 * 60

// MARK: - o retrato

struct Conta: Decodable {
  let nome: String
  let situacao: String
  let cincoHoras: Int?
  let semana: Int?
  let renova5h: Double?
}

struct AgenteOB: Decodable {
  let nome: String
  let conta: String?
  let projeto: String?
}

struct Alerta: Decodable {
  let texto: String
  let em: Double
}

struct Retrato: Decodable {
  let formato: Int
  let em: Double
  let versao: String
  let emUso: Conta?
  let contas: [Conta]
  let agentes: [AgenteOB]?
  let alerta: Alerta?
}

enum Leitura {
  case ok(Retrato)
  case velho(Retrato)
  case novoDemais
  case semDados
}

private struct SoFormato: Decodable { let formato: Int }

func lerRetrato(_ arquivo: String, agora: Double) -> Leitura {
  guard let dados = FileManager.default.contents(atPath: arquivo) else { return .semDados }
  guard let f = try? JSONDecoder().decode(SoFormato.self, from: dados) else { return .semDados }
  if f.formato > FORMATO_CONHECIDO { return .novoDemais }
  guard let r = try? JSONDecoder().decode(Retrato.self, from: dados) else { return .semDados }
  return agora - r.em > VELHO_S ? .velho(r) : .ok(r)
}

// MARK: - textos (português ou inglês, pelo idioma do Mac)

let emPortugues = (Locale.preferredLanguages.first ?? "pt").hasPrefix("pt")
func tr(_ pt: String, _ en: String) -> String { emPortugues ? pt : en }

func hora(_ epoch: Double) -> String {
  let f = DateFormatter()
  f.dateFormat = "HH:mm"
  return f.string(from: Date(timeIntervalSince1970: epoch))
}

func pct(_ v: Int?) -> String { v.map { "\($0)%" } ?? "—" }

func situacao(_ s: String) -> String {
  switch s {
  case "ativa": return tr("em uso", "in use")
  case "proxima": return tr("próxima", "next")
  case "livre": return tr("livre", "available")
  case "esgotada": return tr("no limite", "at the limit")
  case "pausada": return tr("pausada", "paused")
  case "precisa_login": return tr("precisa entrar de novo", "needs sign-in")
  case "sem_leitura": return tr("sem leitura", "no reading")
  default: return s
  }
}

func linhaConta(_ c: Conta) -> String {
  var partes = ["5 h \(pct(c.cincoHoras))"]
  if let r = c.renova5h { partes.append(tr("renova \(hora(r))", "resets \(hora(r))")) }
  partes.append(tr("semana \(pct(c.semana))", "week \(pct(c.semana))"))
  return partes.joined(separator: " · ")
}

/** O que a ilha e o menu mostram, em linhas: (texto, é título). */
func linhas(_ l: Leitura) -> [(String, Bool)] {
  switch l {
  case .semDados:
    return [(tr("Sem dados do Reveza ainda", "No Reveza data yet"), true), (tr("o agente grava em instantes", "the agent writes it shortly"), false)]
  case .novoDemais:
    return [(tr("Barra antiga", "Old menu bar"), true), (tr("rode: reveza barra ligar", "run: reveza barra ligar"), false)]
  case .ok(let r), .velho(let r):
    var out: [(String, Bool)] = []
    if case .velho = l { out.append((tr("Agente parado desde \(hora(r.em))", "Agent stopped since \(hora(r.em))"), true)) }
    if let u = r.emUso {
      out.append((tr("Em uso: \(u.nome)", "In use: \(u.nome)"), true))
      out.append((linhaConta(u), false))
    } else {
      out.append((tr("Nenhuma conta em uso", "No account in use"), true))
    }
    if let a = r.alerta { out.append(("⚠ \(a.texto)", false)) }
    let outras = r.contas.filter { $0.situacao != "ativa" }
    if !outras.isEmpty {
      out.append((tr("Contas", "Accounts"), true))
      for c in outras { out.append(("\(c.nome): \(situacao(c.situacao)) · \(linhaConta(c))", false)) }
    }
    if let ags = r.agentes, !ags.isEmpty {
      out.append((tr("Agentes do OpenBot", "OpenBot agents"), true))
      for a in ags {
        let conta = a.conta ?? tr("sem conta própria agora", "no own account now")
        out.append(("\(a.nome) → \(conta)\(a.projeto.map { " (\($0))" } ?? "")", false))
      }
    }
    return out
  }
}

/** O texto curto do ícone e da ilha fechada. */
func curto(_ l: Leitura) -> String {
  switch l {
  case .ok(let r): return pct(r.emUso?.cincoHoras)
  case .velho: return tr("parado", "stopped")
  case .novoDemais: return "!"
  case .semDados: return "—"
  }
}

// MARK: - a ilha

final class Ilha {
  let painel: NSPanel
  private let fundo = NSView()
  private let pilha = NSStackView()
  private(set) var aberta = false
  var aoClicar: (() -> Void)?

  init() {
    painel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 64, height: 64), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    painel.level = .floating
    painel.isOpaque = false
    painel.backgroundColor = .clear
    painel.hasShadow = true
    painel.hidesOnDeactivate = false
    painel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
    fundo.wantsLayer = true
    fundo.layer?.backgroundColor = NSColor(calibratedWhite: 0.11, alpha: 0.94).cgColor
    fundo.layer?.cornerRadius = 18
    fundo.layer?.borderWidth = 1
    fundo.layer?.borderColor = NSColor(calibratedWhite: 1, alpha: 0.12).cgColor
    pilha.orientation = .vertical
    pilha.alignment = .leading
    pilha.spacing = 4
    pilha.translatesAutoresizingMaskIntoConstraints = false
    fundo.addSubview(pilha)
    NSLayoutConstraint.activate([
      pilha.leadingAnchor.constraint(equalTo: fundo.leadingAnchor, constant: 12),
      pilha.trailingAnchor.constraint(lessThanOrEqualTo: fundo.trailingAnchor, constant: -12),
      pilha.topAnchor.constraint(equalTo: fundo.topAnchor, constant: 10),
    ])
    painel.contentView = fundo
    let clique = NSClickGestureRecognizer(target: self, action: #selector(clicou))
    fundo.addGestureRecognizer(clique)
  }

  @objc private func clicou() { aoClicar?() }

  private func rotulo(_ texto: String, titulo: Bool, centro: Bool = false) -> NSTextField {
    let r = NSTextField(labelWithString: texto)
    r.font = titulo ? .systemFont(ofSize: 12, weight: .semibold) : .systemFont(ofSize: 11)
    r.textColor = titulo ? .white : NSColor(calibratedWhite: 0.82, alpha: 1)
    r.lineBreakMode = .byTruncatingTail
    r.maximumNumberOfLines = 1
    if centro { r.alignment = .center }
    return r
  }

  /** Monta a ilha: fechada, um ícone e a %; aberta, as linhas. Devolve o tamanho. */
  func montar(_ l: Leitura, aberta: Bool) -> NSSize {
    self.aberta = aberta
    pilha.arrangedSubviews.forEach { $0.removeFromSuperview() }
    if !aberta {
      pilha.alignment = .centerX
      if let img = NSImage(systemSymbolName: "arrow.triangle.2.circlepath", accessibilityDescription: "Reveza") {
        let v = NSImageView(image: img)
        v.contentTintColor = NSColor(calibratedRed: 0.85, green: 0.47, blue: 0.34, alpha: 1)
        pilha.addArrangedSubview(v)
      }
      let p = rotulo(curto(l), titulo: true, centro: true)
      pilha.addArrangedSubview(p)
      return NSSize(width: 64, height: 58)
    }
    pilha.alignment = .leading
    let ls = linhas(l)
    for (texto, titulo) in ls.prefix(18) {
      let r = rotulo(texto, titulo: titulo)
      r.preferredMaxLayoutWidth = 300
      pilha.addArrangedSubview(r)
    }
    let altura = CGFloat(min(ls.count, 18)) * 18 + 24
    return NSSize(width: 330, height: max(altura, 58))
  }

  /** À direita da tela, no meio da altura. */
  func posicionar(_ tamanho: NSSize) {
    guard let tela = NSScreen.main?.visibleFrame else { return }
    let x = tela.maxX - tamanho.width - 8
    let y = tela.midY - tamanho.height / 2
    painel.setFrame(NSRect(x: x, y: y, width: tamanho.width, height: tamanho.height), display: true)
  }
}

// MARK: - o app

final class App: NSObject, NSApplicationDelegate {
  let arquivo: String
  let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
  let ilha = Ilha()
  var leitura: Leitura = .semDados
  var marca = ""
  var timer: Timer?
  let preferencias = UserDefaults.standard

  init(arquivo: String) {
    self.arquivo = arquivo
    super.init()
  }

  var mostrarIlha: Bool {
    get { preferencias.object(forKey: "mostrarIlha") as? Bool ?? true }
    set { preferencias.set(newValue, forKey: "mostrarIlha") }
  }

  func applicationDidFinishLaunching(_ n: Notification) {
    if let img = NSImage(systemSymbolName: "arrow.triangle.2.circlepath", accessibilityDescription: "Reveza") {
      img.isTemplate = true
      item.button?.image = img
      item.button?.imagePosition = .imageLeading
    }
    ilha.aoClicar = { [weak self] in
      guard let s = self else { return }
      s.desenharIlha(aberta: !s.ilha.aberta)
    }
    atualizar(forcar: true)
    timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.atualizar(forcar: false) }
  }

  /** Lê o retrato; só redesenha quando o arquivo ou a situação mudou. */
  func atualizar(forcar: Bool) {
    let agora = Date().timeIntervalSince1970
    let l = lerRetrato(arquivo, agora: agora)
    let m: String
    switch l {
    case .ok(let r): m = "ok\(r.em)"
    case .velho(let r): m = "velho\(r.em)"
    case .novoDemais: m = "novo"
    case .semDados: m = "sem"
    }
    if !forcar && m == marca { return }
    marca = m
    leitura = l
    item.button?.title = " \(curto(l))"
    item.menu = menu()
    if mostrarIlha { desenharIlha(aberta: ilha.aberta) } else { ilha.painel.orderOut(nil) }
  }

  func desenharIlha(aberta: Bool) {
    let tamanho = ilha.montar(leitura, aberta: aberta)
    ilha.posicionar(tamanho)
    ilha.painel.orderFrontRegardless()
  }

  func menu() -> NSMenu {
    let m = NSMenu()
    for (texto, titulo) in linhas(leitura).prefix(30) {
      let i = NSMenuItem(title: texto, action: nil, keyEquivalent: "")
      if titulo { i.attributedTitle = NSAttributedString(string: texto, attributes: [.font: NSFont.boldSystemFont(ofSize: 13)]) }
      i.isEnabled = false
      m.addItem(i)
    }
    m.addItem(.separator())
    let ilhaItem = NSMenuItem(title: tr("Mostrar a ilha", "Show the island"), action: #selector(alternarIlha), keyEquivalent: "")
    ilhaItem.target = self
    ilhaItem.state = mostrarIlha ? .on : .off
    m.addItem(ilhaItem)
    let sair = NSMenuItem(title: tr("Fechar a barra (volta no próximo login)", "Close the menu bar (back at next login)"), action: #selector(sair), keyEquivalent: "")
    sair.target = self
    m.addItem(sair)
    return m
  }

  @objc func alternarIlha() {
    mostrarIlha.toggle()
    atualizar(forcar: true)
  }

  @objc func sair() { NSApp.terminate(nil) }
}

// MARK: - começo

func argumento(_ nome: String) -> String? {
  let a = CommandLine.arguments
  guard let i = a.firstIndex(of: nome), i + 1 < a.count else { return nil }
  return a[i + 1]
}

let arquivo = argumento("--arquivo") ?? (NSHomeDirectory() as NSString).appendingPathComponent(".reveza/barra.json")
let app = NSApplication.shared

if let png = argumento("--retrato") {
  // conferência sem janela: a ilha aberta (e a fechada embaixo) num PNG
  let l = lerRetrato(arquivo, agora: Date().timeIntervalSince1970)
  let ilha = Ilha()
  var imagens: [NSBitmapImageRep] = []
  for aberta in [true, false] {
    let tamanho = ilha.montar(l, aberta: aberta)
    let v = ilha.painel.contentView!
    v.frame = NSRect(origin: .zero, size: tamanho)
    v.layoutSubtreeIfNeeded()
    guard let rep = v.bitmapImageRepForCachingDisplay(in: v.bounds) else { exit(1) }
    v.cacheDisplay(in: v.bounds, to: rep)
    imagens.append(rep)
  }
  guard let dados = imagens[0].representation(using: .png, properties: [:]) else { exit(1) }
  do { try dados.write(to: URL(fileURLWithPath: png)) } catch { exit(1) }
  if let d2 = imagens[1].representation(using: .png, properties: [:]) {
    try? d2.write(to: URL(fileURLWithPath: png.replacingOccurrences(of: ".png", with: "-fechada.png")))
  }
  exit(0)
}

let delegado = App(arquivo: arquivo)
app.delegate = delegado
app.setActivationPolicy(.accessory)
app.run()
