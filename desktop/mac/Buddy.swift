import AppKit
import SwiftUI
import WebKit

/// When the little figure is on the screen.
enum BuddyMode: String { case always, talk, never }

/// What the page shows of a conversation that goes on beside other apps.
struct BuddyTalk: Equatable {
  var you = ""
  var atlas = ""
  /// What Atlas is doing in another app.
  var step: String?
  var problem: String?
  var isBusy = false
  var isOn = false
  var canUndo = false
}

/// What the page may ask of the figure.
enum BuddyOrder: Equatable {
  case ready, status, window
  case show(BuddyTalk)
  /// At once, or after a moment to read the last words.
  case close(now: Bool)
  case mode(BuddyMode)

  static func read(_ body: Any) -> BuddyOrder? {
    guard let body = body as? [String: Any] else { return nil }
    func text(_ key: String, _ most: Int) -> String { String((body[key] as? String ?? "").prefix(most)) }
    func isOn(_ key: String) -> Bool { body[key] as? Bool ?? false }
    switch body["do"] as? String {
    case "ready": return .ready
    case "status": return .status
    case "window": return .window
    case "close": return .close(now: isOn("now"))
    case "mode": return (body["mode"] as? String).flatMap(BuddyMode.init).map { .mode($0) }
    case "show":
      let (step, problem) = (text("step", 200), text("problem", 600))
      return .show(BuddyTalk(you: text("you", 600), atlas: text("atlas", 6000), step: step.isEmpty ? nil : step, problem: problem.isEmpty ? nil : problem, isBusy: isOn("busy"), isOn: isOn("on"), canUndo: isOn("undo")))
    default: return nil
    }
  }
}

/// Where the figure and its words are. Only calculates.
struct BuddyPlace: Equatable {
  static let figure = CGSize(width: 78, height: 90)
  static let words = CGSize(width: 308, height: 380)
  static let margin: CGFloat = 10

  var frame: CGRect
  /// The words are left of the figure, and grow down from the top.
  var isLeft: Bool
  var isDown: Bool

  /// At the top right, below the menu bar.
  static func usual(_ area: CGRect) -> CGPoint { CGPoint(x: area.maxX - figure.width - margin, y: area.maxY - figure.height - margin) }

  /// `spot` is the lower left corner of the figure. It stays where it is while the words come and go.
  static func find(_ spot: CGPoint, isOpen: Bool, in area: CGRect) -> BuddyPlace {
    let x = min(max(spot.x, area.minX), area.maxX - figure.width)
    let y = min(max(spot.y, area.minY), area.maxY - figure.height)
    let isLeft = x + figure.width / 2 > area.midX
    let isDown = y + figure.height / 2 > area.midY
    guard isOpen else { return BuddyPlace(frame: CGRect(origin: CGPoint(x: x, y: y), size: figure), isLeft: isLeft, isDown: isDown) }
    let size = CGSize(width: words.width + figure.width, height: words.height)
    return BuddyPlace(frame: CGRect(x: isLeft ? x - words.width : x, y: isDown ? y + figure.height - size.height : y, width: size.width, height: size.height), isLeft: isLeft, isDown: isDown)
  }
}

final class BuddyModel: ObservableObject {
  @Published var talk = BuddyTalk()
  /// What somebody is saying right now.
  @Published var hearing = ""
  @Published var voice = "resting"
  @Published var level: Float = 0
  @Published var isOpen = false
  @Published var isLeft = true
  @Published var isDown = true
  @Published var frame = 0
  @Published var draft = ""
  /// Goes up when the keyboard should be in the field.
  @Published var focus = 0
  /// A few words of the app itself, such as for a timer.
  @Published var notice: String?
  var send: ([String: Any]) -> Void = { _ in }

  var pose: Pose {
    switch voice {
    case "speaking": return .speaking
    case "thinking": return .thinking
    case "listening", "starting": return .listening
    default: return talk.isBusy || talk.step != nil ? .thinking : isOpen ? .listening : .calm
    }
  }

  func submit() {
    let words = draft.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !words.isEmpty else { return }
    draft = ""
    notice = nil
    send(["do": "say", "words": words])
  }
}

// MARK: How it looks

private extension Color {
  /// The colours of the page, for a light and a dark Mac.
  static func atlas(_ light: UInt32, _ dark: UInt32) -> Color {
    Color(nsColor: NSColor(name: nil) { look in
      let hex = look.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? dark : light
      return NSColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
    })
  }
  static let paper = atlas(0xFFFFFF, 0x15171A)
  static let field = atlas(0xF1F1ED, 0x212429)
  static let edge = atlas(0xD9D9D3, 0x34383F)
  static let ink = atlas(0x16181B, 0xECEDEE)
  static let quiet = atlas(0x5C6068, 0xADB1B8)
  static let accent = atlas(0xC93A0E, 0xFF5A2B)
}

struct BuddyView: View {
  @ObservedObject var model: BuddyModel

  var body: some View {
    HStack(alignment: model.isDown ? .top : .bottom, spacing: 0) {
      if !model.isLeft { Figure(model: model) }
      if model.isOpen { Words(model: model).frame(width: BuddyPlace.words.width, height: BuddyPlace.words.height, alignment: model.isDown ? .top : .bottom) }
      if model.isLeft { Figure(model: model) }
    }
  }
}

private struct Figure: View {
  @ObservedObject var model: BuddyModel
  var body: some View {
    Group {
      if let image = Sprite.image(model.pose, frame: model.frame, level: model.level) { Image(decorative: image, scale: 1).interpolation(.none).resizable() }
    }
    .frame(width: CGFloat(Sprite.width) * 3, height: CGFloat(Sprite.height) * 3)
    .shadow(color: .black.opacity(0.25), radius: 3, y: 2)
    .accessibilityElement()
    .accessibilityLabel("Atlas")
    .accessibilityHint(model.isOpen ? "Ends the conversation" : "Opens the conversation")
    .accessibilityAddTraits(.isButton)
    .accessibilityAction { model.send(["do": "poke"]) }
  }
}

private struct Words: View {
  @ObservedObject var model: BuddyModel
  @FocusState private var isWriting: Bool

  private var state: String? {
    switch model.voice {
    case "listening": return "Listening"
    case "starting": return "Opening the microphone"
    case "speaking": return "Talking"
    case "thinking": return "Thinking"
    default: return model.talk.isBusy ? "One moment" : nil
    }
  }
  private var said: String { model.hearing.isEmpty ? model.talk.you : model.hearing }
  private var answer: String { model.notice ?? (model.hearing.isEmpty ? model.talk.atlas : "") }

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        if model.voice == "listening" { Bars(level: model.level) }
        Text(state ?? "Atlas").font(.system(size: 11, weight: .medium)).foregroundColor(.quiet)
        Spacer()
        Small("arrow.up.left.and.arrow.down.right", "Go on in the window of Atlas") { model.send(["do": "window"]) }
        Small("xmark", "End the conversation") { model.send(["do": "close"]) }
      }
      if said.isEmpty && answer.isEmpty {
        Text("What can I do for you?").font(.system(size: 17, weight: .semibold)).foregroundColor(.ink)
      }
      if !said.isEmpty { Text(said).font(.system(size: 12)).foregroundColor(.quiet).lineLimit(3).fixedSize(horizontal: false, vertical: true) }
      if !answer.isEmpty {
        // As high as its words, up to a point. Then it scrolls.
        ViewThatFits(in: .vertical) {
          text(answer)
          ScrollView { text(answer).padding(.trailing, 8) }
        }
        .frame(maxHeight: 190, alignment: .top)
        .fixedSize(horizontal: false, vertical: true)
      }
      if let problem = model.talk.problem { Text(problem).font(.system(size: 12)).foregroundColor(.accent).lineLimit(5).fixedSize(horizontal: false, vertical: true) }
      if let step = model.talk.step {
        HStack {
          Text("\(step)…").font(.system(size: 12)).foregroundColor(.quiet).lineLimit(2)
          Spacer()
          Button("Stop") { model.send(["do": "stop"]) }.controlSize(.small)
        }
      }
      if model.talk.canUndo && model.hearing.isEmpty { Button("Undo") { model.send(["do": "undo"]) }.controlSize(.small) }
      HStack(spacing: 4) {
        TextField("", text: $model.draft, prompt: Text("Type, or just talk").foregroundColor(.quiet))
          .textFieldStyle(.plain).font(.system(size: 13)).foregroundColor(.ink)
          .focused($isWriting)
          .onSubmit { model.submit() }
          .accessibilityLabel("What can I do for you?")
        Small(model.talk.isOn ? "mic.fill" : "mic", model.talk.isOn ? "Stop listening" : "Talk out loud", isLit: model.talk.isOn) { model.send(["do": model.talk.isOn ? "quiet" : "listen"]) }
        if model.talk.isBusy && model.draft.isEmpty { Small("stop.fill", "Stop the answer") { model.send(["do": "stop"]) } }
        else { Small("arrow.up", "Send") { model.submit() }.disabled(model.draft.isEmpty) }
      }
      .padding(.leading, 10).padding(.trailing, 4).padding(.vertical, 4)
      .background(RoundedRectangle(cornerRadius: 9).fill(Color.field))
    }
    .padding(12)
    .background(RoundedRectangle(cornerRadius: 14).fill(Color.paper).shadow(color: .black.opacity(0.22), radius: 9, y: 4))
    .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Color.edge, lineWidth: 1))
    .padding(12)
    .onChange(of: model.focus) { _ in isWriting = true }
    .onAppear { if model.focus > 0 { DispatchQueue.main.async { isWriting = true } } }
  }

  private func text(_ words: String) -> some View {
    Text(words).font(.system(size: 14)).foregroundColor(.ink).lineSpacing(2).textSelection(.enabled).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
  }
}

private struct Small: View {
  let icon: String, label: String, isLit: Bool, act: () -> Void
  init(_ icon: String, _ label: String, isLit: Bool = false, act: @escaping () -> Void) { (self.icon, self.label, self.isLit, self.act) = (icon, label, isLit, act) }
  var body: some View {
    Button(action: act) { Image(systemName: icon).font(.system(size: 11, weight: .semibold)).foregroundColor(isLit ? .accent : .quiet).frame(width: 24, height: 24).contentShape(Rectangle()) }
      .buttonStyle(.plain).help(label).accessibilityLabel(label)
  }
}

/// How loud it is.
private struct Bars: View {
  let level: Float
  var body: some View {
    HStack(spacing: 2) {
      ForEach([0.5, 1, 0.7], id: \.self) { part in Capsule().fill(Color.accent).frame(width: 3, height: 4 + 9 * CGFloat(level) * part) }
    }
    .frame(height: 14).accessibilityHidden(true)
  }
}

// MARK: The window

/// Lies above other apps and never takes the keyboard from them, except when somebody clicks it.
private final class BuddyPanel: NSPanel {
  weak var buddy: Buddy?
  private var start: (mouse: NSPoint, origin: NSPoint)?
  private var isDragged = false

  override var canBecomeKey: Bool { buddy?.isOpen == true }
  override var canBecomeMain: Bool { false }

  init() {
    super.init(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    title = "Atlas beside you"
    level = .floating
    // On every space, and above an app in full screen. macOS only listens to this before the window is there.
    collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    isOpaque = false
    backgroundColor = .clear
    hasShadow = false
    hidesOnDeactivate = false
    isReleasedWhenClosed = false
    animationBehavior = .none
  }

  override func sendEvent(_ event: NSEvent) {
    guard let buddy else { return super.sendEvent(event) }
    switch event.type {
    case .leftMouseDown where buddy.isFigure(event.locationInWindow):
      (start, isDragged) = ((NSEvent.mouseLocation, frame.origin), false)
    case .leftMouseDragged where start != nil:
      let (from, now) = (start!, NSEvent.mouseLocation)
      if hypot(now.x - from.mouse.x, now.y - from.mouse.y) > 4 { isDragged = true }
      if isDragged { setFrameOrigin(NSPoint(x: from.origin.x + now.x - from.mouse.x, y: from.origin.y + now.y - from.mouse.y)) }
    case .leftMouseUp where start != nil:
      start = nil
      if isDragged { buddy.wasDragged() } else { buddy.poke() }
    case .rightMouseDown where buddy.isFigure(event.locationInWindow): buddy.showMenu(event)
    case .keyDown where event.keyCode == 53: buddy.model.send(["do": "close"])
    default: super.sendEvent(event)
    }
  }

  /// An app without its menu in front has no keys for these.
  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    let actions: [String: Selector] = ["a": #selector(NSText.selectAll(_:)), "c": #selector(NSText.copy(_:)), "v": #selector(NSText.paste(_:)), "x": #selector(NSText.cut(_:)), "z": Selector(("undo:"))]
    if event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command, let action = event.charactersIgnoringModifiers.flatMap({ actions[$0.lowercased()] }) { return NSApp.sendAction(action, to: nil, from: self) }
    return super.performKeyEquivalent(with: event)
  }
}

/// The figure at the edge of the screen. It sleeps until somebody talks, and then shows the conversation next to it.
final class Buddy: NSObject {
  let model = BuddyModel()
  private var panel: BuddyPanel?
  private let store: UserDefaults
  /// Tells the page what somebody wants. The page may have to load first.
  private let tell: ([String: Any]) -> Void
  private let showWindow: () -> Void
  private var ticking: (timer: Timer, pose: Pose)?
  private var folding: DispatchWorkItem?
  private var lastLevel = Date.distantPast
  private var isStarted = false
  /// Nobody looks at the screen.
  var isAway = false { didSet { if isAway != oldValue { follow() } } }
  /// So long the words stay after the last thing that happened, in seconds.
  var patience = 30.0

  init(store: UserDefaults = .standard, showWindow: @escaping () -> Void, tell: @escaping ([String: Any]) -> Void) {
    (self.store, self.showWindow, self.tell) = (store, showWindow, tell)
    super.init()
    model.send = { [weak self] in self?.want($0) }
    NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in self?.follow() }
  }

  var isOpen: Bool { model.isOpen }
  var mode: BuddyMode {
    get { store.string(forKey: "Buddy").flatMap(BuddyMode.init) ?? .always }
    set {
      store.set(newValue.rawValue, forKey: "Buddy")
      if newValue == .never { fold() }
      follow()
    }
  }
  /// Whether conversations that begin outside of the window belong to it.
  var isWanted: Bool { mode != .never }

  func start() { isStarted = true; follow() }
  func leave() {
    isStarted = false
    fold()
    panel?.orderOut(nil)
  }

  // MARK: A conversation

  /// Shows the words. Without the keyboard, somebody who types in another app goes on there.
  func open(withKeyboard: Bool = false) {
    guard isWanted else { return }
    if !model.isOpen { (model.talk, model.hearing, model.notice, model.isOpen) = (BuddyTalk(), "", nil, true) }
    follow()
    if withKeyboard { panel?.makeKeyAndOrderFront(nil); model.focus += 1 }
    stay()
  }

  func show(_ talk: BuddyTalk) {
    guard isWanted else { return }
    if !model.isOpen { open() }
    if talk != model.talk { model.talk = talk; model.notice = nil }
    follow()
    stay()
  }

  /// Something the app says by itself.
  func note(_ text: String) {
    guard isWanted else { return }
    open()
    model.notice = text
    close(after: 12)
  }

  func close(after time: Double) {
    guard model.isOpen else { return }
    folding?.cancel()
    guard time > 0 else { return fold() }
    let work = DispatchWorkItem { [weak self] in
      guard let self else { return }
      if self.isInUse { self.close(after: 2) } else { self.fold() }
    }
    folding = work
    DispatchQueue.main.asyncAfter(deadline: .now() + time, execute: work)
  }

  private func fold() {
    folding?.cancel()
    folding = nil
    (model.isOpen, model.talk, model.hearing, model.notice, model.draft, model.focus) = (false, BuddyTalk(), "", nil, "", 0)
    if panel?.isKeyWindow == true { panel?.orderOut(nil) }
    follow()
  }

  /// Somebody reads or writes here right now.
  private var isInUse: Bool { !model.draft.isEmpty || panel.map { $0.frame.contains(NSEvent.mouseLocation) } == true }

  /// A conversation that nobody goes on with ends by itself.
  private func stay() {
    folding?.cancel()
    let work = DispatchWorkItem { [weak self] in
      guard let self, self.model.isOpen else { return }
      if self.isInUse || self.model.voice != "resting" || self.model.talk.isBusy || self.model.talk.step != nil { return self.stay() }
      self.tell(["do": "close"])
      self.fold()
    }
    folding = work
    DispatchQueue.main.asyncAfter(deadline: .now() + patience, execute: work)
  }

  /// The same news of the voice that the page gets.
  func hear(_ news: [String: Any]) {
    switch news["kind"] as? String {
    case "state":
      model.voice = news["state"] as? String ?? "resting"
      model.level = 0
      follow()
      if model.isOpen && folding != nil { stay() }
    case "level":
      guard Date().timeIntervalSince(lastLevel) > 0.09, let level = (news["level"] as? NSNumber)?.floatValue, level.isFinite else { return }
      lastLevel = Date()
      model.level = min(1, max(0, level))
    case "words": model.hearing = news["text"] as? String ?? ""; model.notice = nil
    case "turn": model.hearing = ""
    case "ended": model.hearing = ""
    default: break
    }
  }

  private func want(_ wish: [String: Any]) {
    switch wish["do"] as? String {
    case "poke": poke()
    case "close": tell(["do": "close"]); fold()
    case "window": tell(["do": "window"]); fold(); showWindow()
    default: tell(wish); stay()
    }
  }

  /// A click on the figure.
  func poke() { if model.isOpen { want(["do": "close"]) } else { open(withKeyboard: true) } }

  // MARK: Its place

  func isFigure(_ point: NSPoint) -> Bool {
    guard let panel else { return false }
    let (size, figure) = (panel.frame.size, BuddyPlace.figure)
    return CGRect(x: model.isLeft ? size.width - figure.width : 0, y: model.isDown ? size.height - figure.height : 0, width: figure.width, height: figure.height).contains(point)
  }

  private var kept: NSPoint? { store.string(forKey: "BuddySpot").map(NSPointFromString) }

  func wasDragged() {
    guard let panel else { return }
    let (frame, figure) = (panel.frame, BuddyPlace.figure)
    store.set(NSStringFromPoint(NSPoint(x: model.isLeft ? frame.maxX - figure.width : frame.minX, y: model.isDown ? frame.maxY - figure.height : frame.minY)), forKey: "BuddySpot")
    follow()
  }

  @objc private func goHome() { store.removeObject(forKey: "BuddySpot"); follow() }
  @objc private func listen() { open(); want(["do": "listen"]) }
  @objc private func openWindow() { showWindow() }
  @objc private func changeMode() { mode = mode == .always ? .talk : .always }

  func showMenu(_ event: NSEvent) {
    guard let view = panel?.contentView else { return }
    let menu = NSMenu()
    func add(_ title: String, _ action: Selector, isOn: Bool = false) {
      let item = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
      (item.target, item.state) = (self, isOn ? .on : .off)
    }
    add("Talk Out Loud", #selector(listen))
    add("Open Atlas", #selector(openWindow))
    menu.addItem(.separator())
    add("Always Show", #selector(changeMode), isOn: mode == .always)
    add("Move to the Corner", #selector(goHome))
    NSMenu.popUpContextMenu(menu, with: event, for: view)
  }

  /// Puts everything where it belongs now, and lets it move only while somebody can see it.
  private func follow() {
    guard isStarted, model.isOpen || mode == .always else {
      panel?.orderOut(nil)
      return tick(nil)
    }
    let panel = panel ?? make()
    let spot = kept
    let screen = spot.flatMap { spot in NSScreen.screens.first { $0.frame.contains(CGPoint(x: spot.x + BuddyPlace.figure.width / 2, y: spot.y + BuddyPlace.figure.height / 2)) } }
    guard let area = (screen ?? NSScreen.screens.first)?.visibleFrame else { return tick(nil) }
    let place = BuddyPlace.find(screen == nil ? BuddyPlace.usual(area) : spot!, isOpen: model.isOpen, in: area)
    if model.isLeft != place.isLeft { model.isLeft = place.isLeft }
    if model.isDown != place.isDown { model.isDown = place.isDown }
    if panel.frame != place.frame { panel.setFrame(place.frame, display: true) }
    if !panel.isVisible { panel.orderFrontRegardless() }
    tick(isAway ? nil : model.pose)
  }

  private func make() -> BuddyPanel {
    let panel = BuddyPanel()
    panel.buddy = self
    let host = NSHostingView(rootView: BuddyView(model: model))
    host.sizingOptions = []
    panel.contentView = host
    self.panel = panel
    return panel
  }

  /// Slow while it sleeps, so that it costs next to nothing.
  private func tick(_ pose: Pose?) {
    guard ticking?.pose != pose || (ticking == nil) != (pose == nil) else { return }
    ticking?.timer.invalidate()
    ticking = nil
    guard let pose, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return }
    let time: Double
    switch pose { case .calm: time = 1.8; case .listening: time = 0.7; case .thinking: time = 0.4; case .speaking: time = 0.15 }
    let timer = Timer(timeInterval: time, repeats: true) { [weak self] _ in
      guard let self, self.panel?.occlusionState.contains(.visible) == true else { return }
      self.model.frame &+= 1
    }
    timer.tolerance = time / 4
    RunLoop.main.add(timer, forMode: .common)
    ticking = (timer, pose)
  }
}

/// The way between the page and the figure. Only the page itself can use it, as with the voice.
final class BuddyBridge: NSObject, WKScriptMessageHandlerWithReply {
  static let name = "atlasBuddy"
  private let buddy: Buddy
  private let isHome: (URL) -> Bool
  private let onReady: () -> Void
  private let showWindow: () -> Void

  init(buddy: Buddy, isHome: @escaping (URL) -> Bool, onReady: @escaping () -> Void, showWindow: @escaping () -> Void) {
    (self.buddy, self.isHome, self.onReady, self.showWindow) = (buddy, isHome, onReady, showWindow)
  }

  func join(_ configuration: WKWebViewConfiguration) { configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: BuddyBridge.name) }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard Bridge.isFromHome(message, isHome) else { return replyHandler(nil, "Only the page of Atlas can do this.") }
    guard let order = BuddyOrder.read(message.body) else { return replyHandler(nil, "The app does not know that.") }
    switch order {
    case .ready: onReady()
    case .status: break
    case .window: showWindow()
    case .show(let talk): buddy.show(talk)
    case .close(let now): buddy.close(after: now ? 0 : 3)
    case .mode(let mode): buddy.mode = mode
    }
    replyHandler(["mode": buddy.mode.rawValue], nil)
  }
}
