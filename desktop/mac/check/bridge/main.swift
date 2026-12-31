import AppKit
import WebKit

// Used by tests/server/mac-bridge.test.ts: a real page in a real web view, with the real way to the voice behind it.
// The microphone and the voice only pretend, and the window is never shown.
final class PretendTalker: Talker {
  func status(_ done: @escaping ([String: Any]) -> Void) { done(["mic": "unasked"]) }
  func allow(_ done: @escaping () -> Void) { print("asked for the microphone"); done() }
  func download(_ done: @escaping (String?) -> Void) { print("downloads"); done(nil) }
  func voices() -> [[String: Any]] { [["id": "a", "name": "Ana"]] }
  var canGetVoice: Bool { true }
  func getVoice(_ done: @escaping (String?) -> Void) { print("gets a voice"); done(nil) }
  func voice() -> String? { nil }
  func choose(_ id: String) -> Bool { id == "a" }
  func warm() {}
  func wake(_ isOn: Bool) -> String? { print("wake"); return nil }
  func onlyPlugged(_ isOn: Bool) { print("only plugged") }
  func tryWake(_ isOn: Bool) -> String? { print("try"); return nil }
  func learn(_ text: String) -> Bool { print("learn"); return true }
  func forget() { print("forget") }
  func sample() { print("sample") }
}

setvbuf(stdout, nil, _IOLBF, 0)
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let home = URL(string: CommandLine.arguments[1])!
var web: WKWebView!
let voice = Voice(makeEar: PretendEar.init, mouth: PretendMouth(), tell: { _ in })
let bridge = Bridge(voice: voice, talker: PretendTalker(), isHome: { $0.scheme == home.scheme && $0.host == home.host && $0.port == home.port })
let configuration = WKWebViewConfiguration()
bridge.join(configuration)
let greeter = HomeBridge(home: Home(), isHome: { $0.scheme == home.scheme && $0.host == home.host && $0.port == home.port })
greeter.join(configuration)
let desk = DeskBridge(keeper: Timekeeper(mouth: PretendMouth()), isHome: { $0.scheme == home.scheme && $0.host == home.host && $0.port == home.port })
desk.join(configuration)
let buddy = Buddy(store: UserDefaults(suiteName: "atlas-check")!, showWindow: { print("window") }, tell: { _ in })
let nudges = BuddyBridge(buddy: buddy, isHome: { $0.scheme == home.scheme && $0.host == home.host && $0.port == home.port }, onReady: { print("ready") }, showWindow: { print("window") })
nudges.join(configuration)
let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 200, height: 200), styleMask: [.titled], backing: .buffered, defer: false)
let sides = SideWindows(main: { window }, home: { home }, adopt: { _ in }, onTalk: { print("talk") })
sides.join(configuration)
web = WKWebView(frame: NSRect(x: 0, y: 0, width: 200, height: 200), configuration: configuration)
window.contentView = web
web.load(URLRequest(url: URL(string: CommandLine.arguments[2])!))
FileHandle.standardInput.readabilityHandler = { if $0.availableData.isEmpty { exit(0) } }
app.run()
