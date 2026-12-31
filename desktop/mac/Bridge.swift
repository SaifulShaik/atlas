import AVFoundation
import WebKit

/// The way between the page of Atlas and the voice. Only the page itself can use it: not a plugin, not a frame inside
/// the page, not another address, and not a phone, which has no app around its page.
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
  static let name = "atlasVoice"
  private let voice: Voice
  private let talker: Talker
  private let isHome: (URL) -> Bool

  init(voice: Voice, talker: Talker, isHome: @escaping (URL) -> Bool) {
    self.voice = voice
    self.talker = talker
    self.isHome = isHome
  }

  func join(_ configuration: WKWebViewConfiguration) { configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: Bridge.name) }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard Bridge.isFromHome(message, isHome) else { return replyHandler(nil, "Only the page of Atlas can do this.") }
    guard let order = Order.read(message.body) else { return replyHandler(nil, "The app does not know that.") }
    obey(order) { replyHandler($0, nil) }
  }

  /// Whether the page of Atlas asks, and nothing inside it.
  static func isFromHome(_ message: WKScriptMessage, _ isHome: (URL) -> Bool) -> Bool {
    let origin = message.frameInfo.securityOrigin
    guard message.frameInfo.isMainFrame, let from = URL(string: "\(origin.protocol)://\(origin.host):\(origin.port)"), let page = message.webView?.url else { return false }
    return isHome(from) && isHome(page)
  }

  private func obey(_ order: Order, _ reply: @escaping ([String: Any]) -> Void) {
    switch order {
    case .status: talker.status(reply)
    case .voices: reply(["voices": talker.voices(), "voice": talker.voice() ?? NSNull(), "canGetHuman": talker.canGetVoice])
    case .allow: talker.allow { self.talker.status(reply) }
    case .getVoice: talker.getVoice { problem in reply(["problem": problem ?? NSNull()]) }
    case .download: talker.download { problem in reply(["problem": problem ?? NSNull()]) }
    case .begin(let hints):
      talker.warm()
      voice.begin(hints: hints) { reply(["problem": $0 ?? NSNull()]) }
    case .end: voice.end(); reply([:])
    case .say(let text): voice.say(text); reply([:])
    case .hush: voice.hush(); reply([:])
    case .rest: voice.rest(); reply([:])
    case .wake(let isOn): reply(["problem": talker.wake(isOn) ?? NSNull()])
    case .onlyPlugged(let isOn): talker.onlyPlugged(isOn); reply([:])
    case .tryWake(let isOn): reply(["problem": talker.tryWake(isOn) ?? NSNull()])
    case .learn(let text): reply(["done": talker.learn(text)])
    case .forget: talker.forget(); reply([:])
    case .choose(let id): reply(["done": talker.choose(id)])
    case .sample: if voice.state == .resting { talker.sample() }; reply([:])
    }
  }
}

/// What this Mac has for talking. The real one is below, and checks use one that only pretends.
protocol Talker: AnyObject {
  /// Asks nobody.
  func status(_ done: @escaping ([String: Any]) -> Void)
  /// Lets macOS ask the person for the microphone. It does that once.
  func allow(_ done: @escaping () -> Void)
  func download(_ done: @escaping (String?) -> Void)
  func voices() -> [[String: Any]]
  /// Whether there is a voice that sounds human, and that is not here yet.
  var canGetVoice: Bool { get }
  func getVoice(_ done: @escaping (String?) -> Void)
  func voice() -> String?
  func choose(_ id: String) -> Bool
  func sample()
  /// Gets ready to speak.
  func warm()
  /// Starts or stops waiting for "Hey Atlas". Answers with what went wrong.
  func wake(_ isOn: Bool) -> String?
  /// Whether it waits only while the Mac is plugged in.
  func onlyPlugged(_ isOn: Bool)
  /// Tells the page what it hears for a while, and opens no conversation.
  func tryWake(_ isOn: Bool) -> String?
  /// Remembers how somebody's "Hey Atlas" was written down. False for words that everybody says all day.
  func learn(_ text: String) -> Bool
  func forget()
}

/// What the app does about "Hey Atlas". Nil in `state` when this Mac cannot.
protocol Waking: AnyObject {
  var wakeState: (isOn: Bool, onlyPlugged: Bool, why: String, learned: Int)? { get }
  func setWaking(_ isOn: Bool) -> String?
  func setOnlyPlugged(_ isOn: Bool)
  func tryWake(_ isOn: Bool) -> String?
  func learnWake(_ text: String) -> Bool
  func forgetWake()
}

final class MacTalker: Talker {
  private let mouth: SpeakingMouth
  private weak var waking: Waking?
  init(mouth: SpeakingMouth, waking: Waking) {
    self.mouth = mouth
    self.waking = waking
  }
  func wake(_ isOn: Bool) -> String? { waking?.setWaking(isOn) }
  func onlyPlugged(_ isOn: Bool) { waking?.setOnlyPlugged(isOn) }
  func tryWake(_ isOn: Bool) -> String? { waking?.tryWake(isOn) }
  func learn(_ text: String) -> Bool { waking?.learnWake(text) ?? false }
  func forget() { waking?.forgetWake() }

  func status(_ done: @escaping ([String: Any]) -> Void) {
    let mic: String
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: mic = "yes"
    case .notDetermined: mic = "unasked"
    default: mic = "no"
    }
    #if compiler(>=6.2)
    if #available(macOS 26, *) {
      Task { @MainActor in
        let lack = await Recogniser.lack()
        let language = await Recogniser.locale().flatMap { Locale(identifier: "en").localizedString(forIdentifier: $0.identifier) }
        let waking = self.waking?.wakeState
        done(["mic": mic, "lack": lack?.rawValue ?? NSNull(), "language": language ?? NSNull(), "wake": waking?.isOn ?? NSNull(), "onlyPlugged": waking?.onlyPlugged ?? true, "why": waking?.why ?? NSNull(), "learned": waking?.learned ?? 0])
      }
      return
    }
    #endif
    done(["mic": mic, "lack": Lack.old.rawValue, "language": NSNull(), "wake": NSNull()])
  }

  func allow(_ done: @escaping () -> Void) {
    guard AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined else { return done() }
    AVCaptureDevice.requestAccess(for: .audio) { _ in DispatchQueue.main.async(execute: done) }
  }

  func download(_ done: @escaping (String?) -> Void) {
    #if compiler(>=6.2)
    if #available(macOS 26, *) {
      Task { @MainActor in
        do { try await Recogniser.download(); done(nil) } catch { done(error.localizedDescription) }
      }
      return
    }
    #endif
    done("This needs macOS 26 or newer.")
  }

  func voices() -> [[String: Any]] {
    let human = HumanVoice.shared.isThere ? HumanVoice.voices.map { ["id": $0.id, "name": "\($0.name), sounds human", "isGood": true] as [String: Any] } : []
    return human + SpeakingMouth.voices().map { voice in
      let quality = voice.quality == .default ? "" : voice.quality == .enhanced ? ", enhanced" : ", premium"
      let place = Locale(identifier: "en").localizedString(forIdentifier: voice.language) ?? voice.language
      return ["id": voice.identifier, "name": "\(voice.name), \(place)\(quality)", "isGood": voice.quality != .default]
    }
  }
  func voice() -> String? { SpeakingMouth.human ?? SpeakingMouth.chosen()?.identifier }
  var canGetVoice: Bool { HumanVoice.isPossible && !HumanVoice.shared.isThere }
  func getVoice(_ done: @escaping (String?) -> Void) {
    HumanVoice.shared.get { problem in
      if problem == nil { _ = SpeakingMouth.choose(HumanVoice.voices[0].id) }
      done(problem)
    }
  }
  func choose(_ id: String) -> Bool { SpeakingMouth.choose(id) }
  func warm() { mouth.warm() }
  func sample() {
    mouth.hush()
    mouth.say("Hi, this is how I sound.")
  }
}
