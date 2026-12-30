import AppKit
import WebKit

/// Windows besides the one of Atlas, each with one view. They only show things: the microphone belongs to the first window.
final class SideWindows: NSObject, NSWindowDelegate, WKScriptMessageHandlerWithReply {
  static let name = "atlasWindows"
  private struct Side {
    let window: NSWindow
    let web: WKWebView
    let title: NSKeyValueObservation
  }
  /// What is kept until the next start: a view and where it was. Plain data in the settings of this app.
  private struct Kept: Codable {
    let path: String
    let frame: CGRect
  }

  private var sides: [Side] = []
  private var workspace: String?
  private let main: () -> NSWindow
  private let home: () -> URL?
  /// Sets who decides about links and files in a new page.
  private let adopt: (WKWebView) -> Void
  private let onTalk: () -> Void
  /// No window is remembered while the app closes them one by one.
  private var isLeaving = false

  init(main: @escaping () -> NSWindow, home: @escaping () -> URL?, adopt: @escaping (WKWebView) -> Void, onTalk: @escaping () -> Void) {
    self.main = main
    self.home = home
    self.adopt = adopt
    self.onTalk = onTalk
  }

  func join(_ configuration: WKWebViewConfiguration) { configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: SideWindows.name) }

  // MARK: What a page may ask

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard isOwnPage(message) else { return replyHandler(nil, "Only the page of Atlas can do this.") }
    guard let order = WindowOrder.read(message.body) else { return replyHandler(nil, "The app does not know that.") }
    let isMain = message.webView?.window === main()
    switch order {
    case .talk: onTalk(); replyHandler([:] as [String: Any], nil)
    // Everything else belongs to the first window, where somebody talks to Atlas.
    case _ where !isMain: replyHandler(nil, "Only the first window can do this.")
    case .open(let wishes, let workspace):
      belong(to: workspace)
      replyHandler(["isMissing": open(wishes)], nil)
    case .restore(let workspace):
      belong(to: workspace)
      if sides.isEmpty { restore() }
      replyHandler([:] as [String: Any], nil)
    case .apps: replyHandler(["apps": Apps.all().keys.sorted()], nil)
    case .visit(let name, let words):
      let isOpen = Sites.url(name, words: words).map { NSWorkspace.shared.open($0) } ?? false
      replyHandler(["name": isOpen ? name : NSNull()] as [String: Any], nil)
    case .chrome(let folder):
      guard let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.google.Chrome") else { return replyHandler(["name": NSNull()], nil) }
      let how = NSWorkspace.OpenConfiguration()
      how.arguments = ["--profile-directory=\(folder)"]
      // An open Chrome hears nothing of the arguments. A second one hands them over to it and ends.
      how.createsNewApplicationInstance = true
      NSWorkspace.shared.openApplication(at: app, configuration: how) { _, error in
        DispatchQueue.main.async { replyHandler(["name": error == nil ? folder : NSNull()] as [String: Any], nil) }
      }
    case .launch(let name):
      guard let app = Apps.named(name) else { return replyHandler(["name": NSNull()], nil) }
      NSWorkspace.shared.openApplication(at: app.url, configuration: .init()) { _, error in
        DispatchQueue.main.async { replyHandler(["name": error == nil ? app.name : NSNull()] as [String: Any], nil) }
      }
    }
  }

  private func isOwnPage(_ message: WKScriptMessage) -> Bool {
    let origin = message.frameInfo.securityOrigin
    guard message.frameInfo.isMainFrame, let home = home(), let page = message.webView?.url else { return false }
    return origin.protocol == home.scheme && origin.host == home.host && origin.port == home.port && page.scheme == home.scheme && page.host == home.host && page.port == home.port
  }

  // MARK: Opening

  private func displays() -> (list: [Display], screens: [NSScreen], home: Int) {
    let screens = NSScreen.screens
    let list = screens.map { screen in
      let id = (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
      return Display(area: screen.visibleFrame, isOwn: CGDisplayIsBuiltin(id) != 0)
    }
    return (list, screens, main().screen.flatMap(screens.firstIndex) ?? 0)
  }

  /// Says whether a screen was missing.
  private func open(_ wishes: [WindowWish]) -> Bool {
    let (list, _, home) = displays()
    let last = Dictionary(kept().map { (SideWindows.view($0.path), $0.frame) }, uniquingKeysWith: { $1 })
    let found = Places.find(wishes, on: list, home: home, remembered: { last[SideWindows.view($0)] })
    var used: [NSWindow] = []
    for place in found.places {
      if place.isMain { main().setFrame(place.frame, display: true); continue }
      used.append(show(place.path, at: place.frame, except: used))
    }
    main().makeKeyAndOrderFront(nil)
    // The new ones stay in sight, and the keyboard stays with the conversation.
    used.forEach { $0.orderFront(nil) }
    remember()
    return found.isMissing
  }

  /// "/calendar" for "/calendar/day/2026-03-04", so that the calendar has one window.
  private static func view(_ path: String) -> String {
    let first = path.split(separator: "/").first.map(String.init) ?? ""
    return first == "note" ? path : "/\(first.prefix { $0 != "?" && $0 != "#" })"
  }

  private func path(of side: Side) -> String? {
    guard let url = side.web.url, let home = home(), url.host == home.host, url.port == home.port, var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    (parts.scheme, parts.host, parts.port) = (nil, nil, nil)
    return parts.string.flatMap { WindowOrder.isView($0) ? $0 : nil }
  }

  private func show(_ path: String, at frame: CGRect, except used: [NSWindow]) -> NSWindow {
    let free = sides.filter { side in !used.contains { $0 === side.window } }
    let same = free.first { self.path(of: $0).map(SideWindows.view) == SideWindows.view(path) } ?? (sides.count >= WindowOrder.most ? free.first : nil)
    let side = same ?? make()
    side.window.setFrame(frame, display: true)
    // Checked before, and put behind the address of Atlas here, so it cannot be another one.
    if let home = home(), let url = URL(string: path, relativeTo: home)?.absoluteURL, url.host == home.host, url.port == home.port { side.web.load(URLRequest(url: url)) }
    side.window.orderFront(nil)
    return side.window
  }

  private func make() -> Side {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 700), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Atlas"
    window.minSize = NSSize(width: 360, height: 360)
    window.isReleasedWhenClosed = false
    window.delegate = self
    let configuration = WKWebViewConfiguration()
    join(configuration)
    // The page leaves its sidebar out, because this window is about one view.
    configuration.userContentController.addUserScript(WKUserScript(source: "window.atlasSideWindow = true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    let web = WKWebView(frame: .zero, configuration: configuration)
    web.underPageBackgroundColor = .windowBackgroundColor
    adopt(web)
    window.contentView = web
    let title = web.observe(\.title) { [weak window] web, _ in if let title = web.title, !title.isEmpty { window?.title = title } }
    let side = Side(window: window, web: web, title: title)
    sides.append(side)
    return side
  }

  /// The page goes with its window, and all its memory.
  func windowWillClose(_ note: Notification) {
    guard let i = sides.firstIndex(where: { $0.window === note.object as? NSWindow }) else { return }
    let side = sides.remove(at: i)
    // What was typed a moment ago is saved when the page hears this.
    side.web.evaluateJavaScript("dispatchEvent(new Event('pagehide')); 0") { _, _ in side.web.stopLoading() }
    if !isLeaving { remember() }
  }

  // MARK: The arrangement

  private var key: String { "Windows.\(workspace ?? "")" }

  private func kept() -> [Kept] {
    guard let data = UserDefaults.standard.data(forKey: key), let list = try? JSONDecoder().decode([Kept].self, from: data) else { return [] }
    return list.filter { WindowOrder.isView($0.path) }.suffix(WindowOrder.most * 2).map { $0 }
  }

  /// Which windows are open, and where. Windows that were closed keep their place for the next time.
  func remember() {
    guard workspace != nil else { return }
    let open = sides.compactMap { side in path(of: side).map { Kept(path: $0, frame: side.window.frame) } }
    let views = Set(open.map { SideWindows.view($0.path) })
    let closed = kept().filter { !views.contains(SideWindows.view($0.path)) }
    UserDefaults.standard.set(try? JSONEncoder().encode(Array((closed + open).suffix(WindowOrder.most * 2))), forKey: key)
    UserDefaults.standard.set(open.map(\.path), forKey: "\(key).open")
  }

  private func restore() {
    let open = UserDefaults.standard.stringArray(forKey: "\(key).open") ?? []
    let (list, _, home) = displays()
    var used: [NSWindow] = []
    for one in kept() where open.contains(one.path) && used.count < WindowOrder.most {
      // The monitor can be gone since then.
      let isThere = list.contains { $0.area.contains(CGPoint(x: one.frame.midX, y: one.frame.midY)) }
      let frame = isThere ? one.frame : Places.find([WindowWish(path: one.path, screen: .here, side: nil, isMain: false)], on: list, home: home).places.first?.frame ?? one.frame
      used.append(show(one.path, at: frame, except: used))
    }
    if !used.isEmpty { main().makeKeyAndOrderFront(nil) }
  }

  /// Windows of another workspace would show notes that are not open any more.
  private func belong(to next: String) {
    guard next != workspace else { return }
    if workspace != nil { closeAll() }
    workspace = next
  }

  private func closeAll() {
    remember()
    isLeaving = true
    sides.map(\.window).forEach { $0.close() }
    isLeaving = false
  }

  /// Atlas quits. The windows are back at the next start.
  func leave() { closeAll() }
}
