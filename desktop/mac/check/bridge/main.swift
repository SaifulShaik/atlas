import AppKit
import WebKit

// Used by tests/server/mac-bridge.test.ts: a real page in a real web view, with the real way to the voice behind it.
// The microphone and the voice only pretend. No window opens.
final class PretendTalker: Talker {
  func status(_ done: @escaping ([String: Any]) -> Void) { done(["mic": "unasked"]) }
  func allow(_ done: @escaping () -> Void) { print("asked for the microphone"); done() }
  func download(_ done: @escaping (String?) -> Void) { print("downloads"); done(nil) }
  func voices() -> [[String: Any]] { [["id": "a", "name": "Ana"]] }
  func voice() -> String? { nil }
  func choose(_ id: String) -> Bool { id == "a" }
  func warm() {}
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
web = WKWebView(frame: NSRect(x: 0, y: 0, width: 200, height: 200), configuration: configuration)
web.load(URLRequest(url: URL(string: CommandLine.arguments[2])!))
FileHandle.standardInput.readabilityHandler = { if $0.availableData.isEmpty { exit(0) } }
app.run()
