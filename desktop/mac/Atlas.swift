import AppKit
import WebKit

/// The window of Atlas. It starts the server that comes inside the app, shows its page, and stops it on quit.
final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, Waking, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  private var window: NSWindow!
  private var web: WKWebView!
  private let server = Process()
  private let hold = Pipe()
  private var home: URL?
  private var output = Lines()
  private var troubles = ""
  private var quitting = false
  /// Answers what the server asks about reminders and the network.
  private lazy var line: Line = Line(store: Reminders(), follow: { [weak self] in self?.network.follow($0) }, send: { [hold] in try? hold.fileHandleForWriting.write(contentsOf: $0) })
  private lazy var network: NetworkWatch = NetworkWatch { [weak self] in self?.line.tell("network") }
  private let sound = Sound()
  private lazy var mouth = SpeakingMouth(sound: sound)
  private lazy var voice = Voice(makeEar: { [sound] in App.makeEar(sound) }, mouth: mouth, tell: { [weak self] in self?.tellPage($0) })
  private lazy var bridge = Bridge(voice: voice, talker: MacTalker(mouth: mouth, waking: self), isHome: { [weak self] in self?.isHome($0) == true })
  private lazy var greeter = makeGreeter()
  private lazy var calendarBridge = CalendarBridge(isHome: { [weak self] in self?.isHome($0) == true })
  private lazy var greeterBridge = HomeBridge(home: greeter, isHome: { [weak self] in self?.isHome($0) == true })
  private lazy var keeper = makeKeeper()
  private lazy var deskBridge = DeskBridge(keeper: keeper, isHome: { [weak self] in self?.isHome($0) == true })
  private lazy var buddy = Buddy(showWindow: { [weak self] in self?.showWindow() }, tell: { [weak self] in self?.tellBuddyPage($0) })
  private lazy var buddyBridge = BuddyBridge(buddy: buddy, isHome: { [weak self] in self?.isHome($0) == true }, onReady: { [weak self] in self?.pageIsReady() }, showWindow: { [weak self] in self?.showWindow() })
  /// What the page should hear as soon as it is there. Nil while it is.
  private var unheard: [[String: Any]]? = []
  private lazy var sides = SideWindows(main: { [unowned self] in window }, home: { [weak self] in self?.home }, adopt: { [unowned self] in ($0.navigationDelegate, $0.uiDelegate) = (self, self) }, onTalk: { [weak self] in self?.talk() })
  private lazy var waiter: Waiter? = makeWaiter()
  /// How often the microphone could not be opened in a row, and whether another try is on its way.
  private var tries = 0
  private var isTrying = false
  private var trial = 0
  private lazy var power = PowerWatch { [weak self] in self?.followWaking() }
  /// The screen is locked or dark, so nobody is there to say it.
  private var isAway = false
  private var isLocked = false
  private var titleWatch: NSKeyValueObservation?
  /// Counts while nobody can see the window.
  private var unseen: Timer?
  /// Where the page was when it was dropped. Nil while there is a page.
  private var left: URL?

  func applicationDidFinishLaunching(_ note: Notification) {
    NSApp.mainMenu = makeMenu()
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Atlas"
    window.minSize = NSSize(width: 400, height: 480)
    window.isReleasedWhenClosed = false
    window.delegate = self
    putEmptyPage()
    watchForLeaving()
    window.center()
    window.setFrameAutosaveName("Atlas")
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    // Apps get a bare PATH. Node and Claude Code are usually on the one of the terminal.
    DispatchQueue.global().async {
      let path = App.shellPath()
      DispatchQueue.main.async { self.startServer(path: path) }
    }
  }

  // MARK: The server

  private static func shellPath() -> String {
    let usual = "/opt/homebrew/bin:/usr/local/bin:\(NSHomeDirectory())/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    let shell = Process()
    let out = Pipe()
    shell.executableURL = URL(fileURLWithPath: ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh")
    shell.arguments = ["-ilc", "printf '\\n@atlas@%s@atlas@' \"$PATH\""]
    shell.standardOutput = out
    shell.standardError = FileHandle.nullDevice
    shell.standardInput = FileHandle.nullDevice
    guard (try? shell.run()) != nil else { return usual }
    DispatchQueue.global().asyncAfter(deadline: .now() + 5) { if shell.isRunning { shell.terminate() } }
    let text = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    let parts = text.components(separatedBy: "@atlas@")
    return parts.count > 2 ? "\(parts[1]):\(usual)" : usual
  }

  private func startServer(path: String) {
    let node = path.split(separator: ":").map { "\($0)/node" }.first { FileManager.default.isExecutableFile(atPath: $0) }
    guard let node else { return fail("Atlas needs Node 22.18 or newer. Get it at nodejs.org, then open Atlas again.") }
    HumanVoice.shared.node = node
    let resources = Bundle.main.resourceURL!
    var env = ProcessInfo.processInfo.environment
    env["PATH"] = path
    // A port of its own, so the page finds its open tabs again. If it is taken, the server tries the next one.
    env["PORT"] = env["PORT"] ?? "4327"
    env["ATLAS_APP_LINK"] = line.secret
    // Made here, because the line asks for it from another queue.
    _ = network
    let out = Pipe()
    let err = Pipe()
    server.executableURL = URL(fileURLWithPath: node)
    server.arguments = [resources.appendingPathComponent("server.mjs").path]
    server.currentDirectoryURL = resources
    server.environment = env
    server.standardInput = hold
    server.standardOutput = out
    server.standardError = err
    out.fileHandleForReading.readabilityHandler = { handle in
      let data = handle.availableData
      if data.isEmpty { handle.readabilityHandler = nil; return }
      DispatchQueue.main.async { self.read(data) }
    }
    err.fileHandleForReading.readabilityHandler = { handle in
      let data = handle.availableData
      if data.isEmpty { handle.readabilityHandler = nil; return }
      DispatchQueue.main.async { self.troubles = String((self.troubles + String(decoding: data, as: UTF8.self)).suffix(1500)) }
    }
    server.terminationHandler = { _ in
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
        if !self.quitting { self.fail(self.troubles.isEmpty ? "Atlas stopped unexpectedly. Your notes are safe on disk." : self.troubles) }
      }
    }
    do { try server.run() } catch { fail(error.localizedDescription) }
  }

  private func read(_ data: Data) {
    for text in output.add(data) where !line.hear(text) { open(text) }
  }

  /// The server says where its page is.
  private func open(_ text: String) {
    guard home == nil, let found = text.range(of: #"http://127\.0\.0\.1:\d+$"#, options: .regularExpression), let url = URL(string: String(text[found])) else { return }
    home = url
    web.load(URLRequest(url: url))
    followWaking()
    greeter.start()
    keeper.start()
    buddy.start()
    // The window can open behind another one, or while the screen is locked.
    followSight()
  }

  private func fail(_ text: String) {
    guard !quitting else { return }
    let alert = NSAlert()
    alert.messageText = "Atlas could not go on"
    alert.informativeText = text.trimmingCharacters(in: .whitespacesAndNewlines)
    alert.runModal()
    quitting = true
    NSApp.terminate(nil)
  }

  // MARK: Talking

  private static func makeEar(_ sound: Sound) -> Ear {
    #if compiler(>=6.2)
    if #available(macOS 26, *) { return MicrophoneEar(sound: sound) }
    #endif
    return DeafEar()
  }

  private func tellPage(_ news: [String: Any]) {
    if news["kind"] as? String == "state" { followWaking() }
    buddy.hear(news)
    guard let url = web.url, isHome(url) else { return }
    web.callAsyncJavaScript("dispatchEvent(new CustomEvent('atlas:voice', { detail: news }))", arguments: ["news": news], in: nil, in: .page)
  }

  private func showWindow() {
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }

  /// The figure at the edge of the screen has no conversation of its own. It is always the one of the page.
  private func tellBuddyPage(_ wish: [String: Any]) {
    if unheard != nil { unheard = Array((unheard! + [wish]).suffix(5)) }
    guard unheard == nil, let url = web.url, isHome(url) else {
      // The page was dropped while nobody looked.
      comeBack()
      return followSight()
    }
    web.callAsyncJavaScript("dispatchEvent(new CustomEvent('atlas:buddy', { detail: wish }))", arguments: ["wish": wish], in: nil, in: .page)
  }

  private func pageIsReady() {
    let wishes = unheard ?? []
    unheard = nil
    wishes.forEach(tellBuddyPage)
  }

  /// Nobody is there, so nobody is listened to.
  private func stopTalking() { voice.end("away") }

  // MARK: "Hey Atlas"

  /// Nil on a Mac that cannot do it. Off until somebody chooses it, because macOS spends about fifteen percent of a
  /// core on any microphone that stays open.
  private var isWaking: Bool? { waiter == nil ? nil : UserDefaults.standard.bool(forKey: "HeyAtlas") }
  private var onlyPlugged: Bool { UserDefaults.standard.object(forKey: "HeyAtlasOnlyPlugged") as? Bool ?? true }

  private var wakeRule: WakeRule {
    WakeRule(isChosen: isWaking == true, onlyPlugged: onlyPlugged, isPlugged: PowerWatch.isPlugged, isTalking: voice.state != .resting, isAway: isAway, isLowPower: ProcessInfo.processInfo.isLowPowerModeEnabled, isReady: home != nil && !quitting)
  }

  private func makeWaiter() -> Waiter? {
    #if compiler(>=6.2)
    if #available(macOS 26, *) {
      let wake = Wake(source: MicrophoneSource())
      wake.onWake = { [weak self] in self?.wasCalled($0) }
      wake.own = spellings
      return wake
    }
    #endif
    return nil
  }

  func setWaking(_ isOn: Bool) -> String? {
    guard isWaking != nil else { return "This Mac cannot wait for \"Hey Atlas\"." }
    UserDefaults.standard.set(isOn, forKey: "HeyAtlas")
    followWaking()
    return wakeRule.mayWait && waiter?.isOn != true ? "The microphone could not be opened." : nil
  }

  func setOnlyPlugged(_ isOn: Bool) {
    UserDefaults.standard.set(isOn, forKey: "HeyAtlasOnlyPlugged")
    followWaking()
  }

  /// Waits only while the rule allows it, see Power.swift. Comes again whenever one of its reasons changes.
  private func followWaking() {
    if wakeRule.mayWait {
      // The microphone of a conversation that just ended may need a moment. Without a second try nobody would be heard any more.
      do { try waiter?.start(); tries = 0 } catch { tryAgain() }
    } else if waiter?.isOn == true { waiter?.stop() }
    // Seen in the Dock whenever the microphone is open, while the window is behind another one too.
    NSApp.dockTile.badgeLabel = voice.state != .resting ? "On" : waiter?.isOn == true ? "Hey" : nil
  }

  private func tryAgain() {
    tries += 1
    guard !isTrying else { return }
    isTrying = true
    DispatchQueue.main.asyncAfter(deadline: .now() + min(60, 1.5 * Double(tries))) { [weak self] in
      self?.isTrying = false
      self?.followWaking()
    }
  }

  var wakeState: (isOn: Bool, onlyPlugged: Bool, why: String, learned: Int)? {
    isWaking.map { ($0, onlyPlugged, wakeRule.why(isOpen: waiter?.isOn == true, isInCall: waiter?.isResting == true), spellings.count) }
  }

  func tryWake(_ isOn: Bool) -> String? {
    waiter?.onTry = isOn ? { [weak self] in self?.tellPage(["kind": "tried", "text": $0, "isCall": $1]) } : nil
    guard isOn else { return nil }
    guard isWaking == true else { return "Switch on “Hey Atlas” first." }
    followWaking()
    // Whoever leaves the page without a word is heard again soon.
    trial += 1
    let mine = trial
    DispatchQueue.main.asyncAfter(deadline: .now() + 90) { [weak self] in if self?.trial == mine { self?.waiter?.onTry = nil } }
    return waiter?.isOn == true ? nil : "The microphone is closed right now."
  }

  /// Only the few words themselves, and only on this Mac.
  private var spellings: [String] {
    get { UserDefaults.standard.stringArray(forKey: "HeyAtlasSpellings") ?? [] }
    set { UserDefaults.standard.set(newValue, forKey: "HeyAtlasSpellings"); waiter?.own = newValue }
  }
  func learnWake(_ text: String) -> Bool {
    guard let spelling = WakeWords.spelling(text) else { return false }
    if !spellings.contains(spelling) { spellings = Array((spellings + [spelling]).suffix(12)) }
    return true
  }
  func forgetWake() { spellings = [] }

  private func wasCalled(_ words: String) {
    guard let url = web.url, isHome(url), voice.state == .resting else { return }
    if buddy.isWanted, unheard == nil {
      buddy.open()
      return tellBuddyPage(["do": "call", "words": words])
    }
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    web.callAsyncJavaScript("dispatchEvent(new CustomEvent('atlas:talk', { detail: words }))", arguments: ["words": words], in: nil, in: .page)
  }

  // MARK: Timers

  private func makeKeeper() -> Timekeeper {
    let keeper = Timekeeper(mouth: SpeakingMouth(sound: Sound()))
    keeper.tellTalk = { [weak self] text in
      guard let self else { return false }
      guard self.voice.state != .resting, let url = self.web.url, self.isHome(url) else {
        self.buddy.note(text)
        return false
      }
      self.tellPage(["kind": "timer", "text": text])
      return true
    }
    keeper.tellOrder = { [weak self] in self?.tellBuddyPage(["do": "orders"]) }
    keeper.show = { [weak self] text in
      guard let self, !self.isAway else { return false }
      self.buddy.note(text)
      return true
    }
    return keeper
  }

  // MARK: Coming home

  private func makeGreeter() -> Home {
    let home = Home()
    home.isFree = { [weak self] in self?.voice.state == .resting }
    home.onGreeted = { [weak self] in self?.showGreeting() }
    return home
  }

  /// The conversation goes on in the window. Behind a locked screen it waits until somebody has unlocked it.
  private func showGreeting() {
    guard !isAway, greeter.isWaiting else { return }
    if buddy.isWanted { comeBack(); followSight() } else { showWindow() }
    // A page that has to load first asks by itself.
    web.evaluateJavaScript("dispatchEvent(new Event('atlas:home')); 0") { _, _ in }
  }

  private func setAway(_ away: Bool) {
    // A screen that wakes up can still be locked.
    isAway = away || isLocked
    buddy.isAway = isAway
    if isAway { stopTalking() } else { showGreeting(); keeper.tellWaiting() }
    followWaking()
  }

  private func watchForLeaving() {
    _ = power
    let center = NSWorkspace.shared.notificationCenter
    for name in [NSWorkspace.screensDidSleepNotification, NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification] {
      center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.setAway(true) }
    }
    for name in [NSWorkspace.screensDidWakeNotification, NSWorkspace.sessionDidBecomeActiveNotification] {
      center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.setAway(false) }
    }
    for (name, locked) in [("com.apple.screenIsLocked", true), ("com.apple.screenIsUnlocked", false)] {
      DistributedNotificationCenter.default().addObserver(forName: .init(name), object: nil, queue: .main) { [weak self] _ in
        self?.isLocked = locked
        self?.setAway(locked)
      }
    }
    NotificationCenter.default.addObserver(forName: .NSProcessInfoPowerStateDidChange, object: nil, queue: .main) { [weak self] _ in self?.followWaking() }
  }

  @objc private func talk() {
    showWindow()
    web.evaluateJavaScript("dispatchEvent(new Event('atlas:talk')); 0") { _, _ in }
  }

  /// The red button. The page goes on without anybody in front of it, but the microphone does not.
  func windowWillClose(_ note: Notification) { if !buddy.isOpen { stopTalking() } }

  /// Another page, or the same one again. Whoever began to talk is gone.
  func webView(_ web: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    guard web === self.web else { return }
    stopTalking()
    unheard = unheard ?? []
    buddy.close(after: unheard!.isEmpty ? 0 : 60)
  }

  // MARK: Closing

  /// The red button only hides the window, as in Mail. A click in the Dock brings it back.
  func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
    window.makeKeyAndOrderFront(nil)
    return true
  }

  /// WebKit pauses the page by itself while the window is closed, minimised or covered. After ten minutes the page goes too.
  func windowDidChangeOcclusionState(_ note: Notification) { followSight() }

  private func followSight() {
    unseen?.invalidate()
    unseen = nil
    if window.occlusionState.contains(.visible) { return comeBack() }
    // For a quick check: open Atlas.app --args -DropAfter 20
    let chosen = UserDefaults.standard.double(forKey: "DropAfter")
    let time = chosen > 0 ? chosen : 600
    unseen = Timer.scheduledTimer(withTimeInterval: time, repeats: true) { [weak self] _ in self?.dropPage() }
    unseen?.tolerance = time / 10
  }

  /// Frees the memory of the page, unless the page says that something would be lost. Then it asks again later.
  private func dropPage() {
    guard left == nil, let url = web.url, isHome(url), window.attachedSheet == nil, !buddy.isOpen, voice.state == .resting, waiter?.isOn != true else { return }
    web.evaluateJavaScript("dispatchEvent(new Event('atlas:let-go', { cancelable: true }))") { answer, _ in
      guard answer as? Bool == true, self.unseen != nil, !self.quitting else { return }
      self.unseen?.invalidate()
      self.unseen = nil
      self.left = url
      self.putEmptyPage()
    }
  }

  private func comeBack() {
    guard let url = left else { return }
    left = nil
    web.load(URLRequest(url: url))
    window.makeFirstResponder(web)
  }

  func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
    guard !quitting, home != nil else { quitting = true; return .terminateNow }
    quitting = true
    stopTalking()
    greeter.stop()
    keeper.stop()
    buddy.leave()
    HumanVoice.shared.stop()
    followWaking()
    sides.leave()
    // The page saves what was typed a moment ago when it hears this.
    if left == nil { web.evaluateJavaScript("dispatchEvent(new Event('pagehide')); 0") { _, _ in } }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) {
      try? self.hold.fileHandleForWriting.close()
      app.reply(toApplicationShouldTerminate: true)
    }
    return .terminateLater
  }

  // MARK: The page

  /// A web view costs almost nothing until it loads something. The one before it goes, with all its memory.
  private func putEmptyPage() {
    stopTalking()
    unheard = []
    let configuration = WKWebViewConfiguration()
    bridge.join(configuration)
    greeterBridge.join(configuration)
    calendarBridge.join(configuration)
    deskBridge.join(configuration)
    buddyBridge.join(configuration)
    sides.join(configuration)
    web = WKWebView(frame: .zero, configuration: configuration)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.underPageBackgroundColor = .windowBackgroundColor
    window.contentView = web
    titleWatch = web.observe(\.title) { [weak self] web, _ in
      if let title = web.title, !title.isEmpty { self?.window.title = title }
    }
  }

  private func isHome(_ url: URL) -> Bool { url.scheme == home?.scheme && url.host == home?.host && url.port == home?.port }

  /// Atlas stays in the window. Everything else opens where it belongs, such as the browser.
  func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url, action.targetFrame?.isMainFrame == true, !isHome(url) else { return decisionHandler(action.shouldPerformDownload && action.request.url.map(isHome) == true ? .download : .allow) }
    openOutside(url)
    decisionHandler(.cancel)
  }

  /// Files of Atlas, such as the one for calendars, are saved where the person says.
  func webView(_ web: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }

  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = suggestedFilename
    panel.beginSheetModal(for: window) { answer in
      guard answer == .OK, let url = panel.url else { return completionHandler(nil) }
      // The panel has asked about replacing it.
      try? FileManager.default.removeItem(at: url)
      completionHandler(url)
    }
  }

  func webView(_ web: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url { openOutside(url) }
    return nil
  }

  private func openOutside(_ url: URL) {
    if ["http", "https", "mailto", "tel"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
  }

  func webViewWebContentProcessDidTerminate(_ web: WKWebView) {
    if web === self.web { stopTalking() }
    web.reload()
  }

  func webView(_ web: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.beginSheetModal(for: web.window ?? window) { completionHandler($0 == .OK ? panel.urls : nil) }
  }

  @objc private func reload() { ((NSApp.keyWindow?.contentView as? WKWebView) ?? web).reload() }

  // MARK: The menu. Without it, copy and paste would not work.

  private func makeMenu() -> NSMenu {
    func item(_ title: String, _ action: Selector?, _ key: String = "", _ flags: NSEvent.ModifierFlags = .command) -> NSMenuItem {
      let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
      item.keyEquivalentModifierMask = flags
      return item
    }
    let menus: [(String, [NSMenuItem])] = [
      ("Atlas", [
        item("About Atlas", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
        item("Hide Atlas", #selector(NSApplication.hide(_:)), "h"), item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]), .separator(),
        item("Quit Atlas", #selector(NSApplication.terminate(_:)), "q"),
      ]),
      ("Edit", [
        item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
        item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"), item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a"),
      ]),
      ("View", [item("Talk to Atlas", #selector(talk), "."), item("Reload", #selector(reload), "r"), item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])]),
      ("Window", [item("Close", #selector(NSWindow.performClose(_:)), "w"), item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m")]),
    ]
    let bar = NSMenu()
    for (title, items) in menus {
      let menu = NSMenu(title: title)
      items.forEach(menu.addItem)
      let top = NSMenuItem()
      top.submenu = menu
      bar.addItem(top)
    }
    return bar
  }
}
