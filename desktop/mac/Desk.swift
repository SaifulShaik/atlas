import AppKit
import AudioToolbox
import CoreAudio
import WebKit

/// Something to say at a certain time.
struct Alarm: Codable, Equatable {
  let id: Int
  let at: Date
  let text: String
}

/// Which alarms there are, and which of them are due. Knows nothing about clocks or loudspeakers, so checks can ask it.
struct Alarms {
  static let most = 50
  /// So late an alarm is still worth hearing, such as after the Mac has slept.
  static let late: TimeInterval = 2 * 3600
  static let longest: TimeInterval = 8 * 24 * 3600

  private(set) var all: [Alarm]
  init(_ all: [Alarm] = []) { self.all = all.sorted { $0.at < $1.at } }

  var next: Date? { all.first?.at }

  /// Nil when it lies in the past, too far away, or when there are too many.
  mutating func add(_ text: String, at: Date, now: Date) -> Int? {
    guard at > now, at.timeIntervalSince(now) <= Alarms.longest, all.count < Alarms.most else { return nil }
    let id = (all.map(\.id).max() ?? 0) + 1
    all = (all + [Alarm(id: id, at: at, text: text)]).sorted { $0.at < $1.at }
    return id
  }

  mutating func remove(_ id: Int?) { all.removeAll { id == nil || $0.id == id } }

  /// Takes out what is due. What is much too late goes without a word.
  mutating func ring(_ now: Date) -> [String] {
    let due = all.filter { $0.at <= now }
    all.removeAll { $0.at <= now }
    return due.filter { now.timeIntervalSince($0.at) <= Alarms.late }.map { now.timeIntervalSince($0.at) > 120 ? "This is a little late. \($0.text)" : $0.text }
  }
}

/// Keeps the alarms over a restart, and rings them.
final class Timekeeper {
  private static let key = "Alarms"
  private let store = UserDefaults.standard
  private let mouth: Mouth
  private var alarms: Alarms
  private var timer: Timer?
  private var activity: NSObjectProtocol?

  /// In a conversation the page says it, so that two voices never talk at once. False when nobody did.
  var tellTalk: (String) -> Bool = { _ in false }

  init(mouth: Mouth) {
    self.mouth = mouth
    alarms = Alarms(store.data(forKey: Timekeeper.key).flatMap { try? JSONDecoder().decode([Alarm].self, from: $0) } ?? [])
  }

  func start() { follow() }
  func stop() {
    timer?.invalidate()
    mouth.hush()
    keepAwake(false)
  }

  var list: [[String: Any]] { alarms.all.map { ["id": $0.id, "at": $0.at.timeIntervalSince1970 * 1000, "text": $0.text] } }

  func add(_ text: String, at: Date) -> Int? {
    defer { keep() }
    return alarms.add(text, at: at, now: Date())
  }

  func remove(_ id: Int?) {
    alarms.remove(id)
    mouth.hush()
    keep()
  }

  private func keep() {
    store.set(try? JSONEncoder().encode(alarms.all), forKey: Timekeeper.key)
    follow()
  }

  private func follow() {
    timer?.invalidate()
    timer = nil
    keepAwake(alarms.next.map { $0.timeIntervalSinceNow < 12 * 3600 } ?? false)
    guard let next = alarms.next else { return }
    let timer = Timer(fire: max(next, Date()), interval: 0, repeats: false) { [weak self] _ in self?.ring() }
    self.timer = timer
    RunLoop.main.add(timer, forMode: .common)
  }

  private func ring() {
    let texts = alarms.ring(Date())
    keep()
    guard !texts.isEmpty else { return }
    let text = texts.joined(separator: " ")
    NSSound(named: "Glass")?.play()
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
      guard let self, !self.tellTalk(text) else { return }
      self.mouth.say(text)
    }
  }

  /// A Mac that sleeps rings for nobody. Only while it is plugged in, and the screen may go dark.
  private func keepAwake(_ isNeeded: Bool) {
    let isOn = isNeeded && PowerWatch.isPlugged
    if isOn, activity == nil { activity = ProcessInfo.processInfo.beginActivity(options: [.idleSystemSleepDisabled, .background], reason: "Waits for a timer") }
    if !isOn, let on = activity {
      ProcessInfo.processInfo.endActivity(on)
      activity = nil
    }
  }
}

/// How loud the loudspeaker of the Mac is. No permission is needed for that.
enum Speaker {
  private static func address(_ selector: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioDevicePropertyScopeOutput) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: kAudioObjectPropertyElementMain)
  }

  private static var device: AudioObjectID? {
    var place = address(kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal)
    var id = AudioObjectID(kAudioObjectUnknown)
    var size = UInt32(MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &place, 0, nil, &size, &id) == noErr, id != kAudioObjectUnknown else { return nil }
    return id
  }

  /// In percent. Nil for a loudspeaker that has its own knob, such as a monitor.
  static var level: Int? {
    guard let device else { return nil }
    var place = address(kAudioHardwareServiceDeviceProperty_VirtualMainVolume)
    var value = Float32(0)
    var size = UInt32(MemoryLayout<Float32>.size)
    guard AudioObjectGetPropertyData(device, &place, 0, nil, &size, &value) == noErr else { return nil }
    return Int((value * 100).rounded())
  }

  /// Answers with the new level.
  static func set(_ percent: Int) -> Int? {
    guard let device else { return nil }
    var place = address(kAudioHardwareServiceDeviceProperty_VirtualMainVolume)
    var value = Float32(min(100, max(0, percent))) / 100
    guard AudioObjectSetPropertyData(device, &place, 0, nil, UInt32(MemoryLayout<Float32>.size), &value) == noErr else { return nil }
    if percent > 0 { _ = mute(false) }
    return level
  }

  static func mute(_ isOn: Bool) -> Bool {
    guard let device else { return false }
    var place = address(kAudioDevicePropertyMute)
    var value: UInt32 = isOn ? 1 : 0
    return AudioObjectSetPropertyData(device, &place, 0, nil, UInt32(MemoryLayout<UInt32>.size), &value) == noErr
  }
}

/// What the page may ask of the desk. Everything else is refused.
enum DeskOrder: Equatable {
  case alarms
  case alarm(text: String, at: Date)
  /// Nil removes all of them.
  case noAlarm(Int?)
  case volume
  case setVolume(Int)
  case mute(Bool)

  static func read(_ body: Any) -> DeskOrder? {
    guard let body = body as? [String: Any], let name = body["do"] as? String else { return nil }
    switch name {
    case "alarms": return .alarms
    case "alarm":
      guard let raw = body["text"] as? String, raw.count <= 200, let text = Line.clean(raw), !text.isEmpty, let at = body["at"] as? Double, at.isFinite else { return nil }
      return .alarm(text: text, at: Date(timeIntervalSince1970: at / 1000))
    case "noAlarm":
      if body["id"] is NSNull { return .noAlarm(nil) }
      return (body["id"] as? Int).map { .noAlarm($0) }
    case "volume": return .volume
    case "setVolume": return (body["to"] as? Int).flatMap { (0...100).contains($0) ? .setVolume($0) : nil }
    case "mute": return (body["on"] as? Bool).map { .mute($0) }
    default: return nil
    }
  }
}

/// The way between the page and the desk. As with the voice, only the page of Atlas itself can use it.
final class DeskBridge: NSObject, WKScriptMessageHandlerWithReply {
  static let name = "atlasDesk"
  private let keeper: Timekeeper
  private let isHome: (URL) -> Bool

  init(keeper: Timekeeper, isHome: @escaping (URL) -> Bool) {
    self.keeper = keeper
    self.isHome = isHome
  }

  func join(_ configuration: WKWebViewConfiguration) { configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: DeskBridge.name) }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard Bridge.isFromHome(message, isHome) else { return replyHandler(nil, "Only the page of Atlas can do this.") }
    guard let order = DeskOrder.read(message.body) else { return replyHandler(nil, "The app does not know that.") }
    func answer(_ level: Int?) { replyHandler(["level": level.map { $0 as Any } ?? NSNull()], nil) }
    switch order {
    case .alarms: replyHandler(["alarms": keeper.list], nil)
    case .alarm(let text, let at): replyHandler(["id": keeper.add(text, at: at).map { $0 as Any } ?? NSNull()], nil)
    case .noAlarm(let id):
      keeper.remove(id)
      replyHandler([:], nil)
    case .volume: answer(Speaker.level)
    case .setVolume(let percent): answer(Speaker.set(percent))
    case .mute(let isOn): replyHandler(["done": Speaker.mute(isOn)], nil)
    }
  }
}
