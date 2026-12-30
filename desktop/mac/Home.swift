import AVFoundation
import CoreBluetooth
import WebKit

/// A phone that somebody can choose.
struct Phone {
  let id: String
  let name: String
  let signal: Int
}

/// Listens for one phone, a few seconds at a time. It never connects to it, and it sends nothing anywhere.
final class PhoneWatch: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  private static let look: TimeInterval = 3
  private static let search: TimeInterval = 10
  private static let apple = Data([0x4C, 0x00])
  private static let details = CBUUID(string: "180A")
  private static let model = CBUUID(string: "2A24")

  /// Loudest signal of the phone in this look, or nil.
  var onLook: (Int?) -> Void = { _ in }
  /// How long until the next look.
  var pause: () -> TimeInterval = { 30 }

  private var central: CBCentralManager?
  private var wanted: UUID?
  private var loudest: Int?
  private var timer: Timer?
  /// While somebody chooses a phone: everything that could be one.
  private var found: [UUID: (peripheral: CBPeripheral, name: String?, signal: Int)] = [:]
  private var onFound: (([Phone], String?) -> Void)?

  /// "yes", "no" or "unasked". Asks nobody.
  static var access: String {
    switch CBCentralManager.authorization {
    case .allowedAlways: return "yes"
    case .notDetermined: return "unasked"
    default: return "no"
    }
  }

  /// Starts to look for the phone again and again. Without one it stops. It never makes macOS ask for Bluetooth.
  func follow(_ id: String?) {
    wanted = id.flatMap(UUID.init(uuidString:))
    timer?.invalidate()
    guard wanted != nil, PhoneWatch.access == "yes" else { return central?.stopScan() ?? () }
    if central == nil { central = CBCentralManager(delegate: self, queue: .main, options: [CBCentralManagerOptionShowPowerAlertKey: false]) }
    beginLook()
  }

  /// Which phones are around. The first time, macOS asks for Bluetooth, so call this only after a click.
  func phones(_ done: @escaping ([Phone], String?) -> Void) {
    onFound?([], nil)
    onFound = done
    found = [:]
    timer?.invalidate()
    if central == nil { central = CBCentralManager(delegate: self, queue: .main) } else { beginSearch() }
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if onFound != nil { beginSearch() } else if central.state == .poweredOn { beginLook() }
  }

  private func beginLook() {
    timer?.invalidate()
    guard wanted != nil, onFound == nil, let central, central.state == .poweredOn else { return }
    loudest = nil
    central.scanForPeripherals(withServices: nil)
    wait(PhoneWatch.look) { [weak self] in
      guard let self else { return }
      self.central?.stopScan()
      self.onLook(self.loudest)
      self.wait(self.pause()) { [weak self] in self?.beginLook() }
    }
  }

  private func beginSearch() {
    guard let central, central.state != .unknown, central.state != .resetting else { return }
    guard central.state == .poweredOn else {
      return finish([], central.state == .unauthorized ? "macOS does not let Atlas use Bluetooth. You can change that in System Settings, under Privacy & Security, Bluetooth." : "Bluetooth is off on this Mac.")
    }
    central.scanForPeripherals(withServices: nil)
    wait(PhoneWatch.search / 2) { [weak self] in
      guard let self else { return }
      // Only what lies right here is asked which model it is, and never the phone of a neighbour.
      for one in self.found.values.filter({ $0.name == nil && $0.signal >= Reach.desk.signal }).sorted(by: { $0.signal > $1.signal }).prefix(4) {
        one.peripheral.delegate = self
        self.central?.connect(one.peripheral)
      }
      self.wait(PhoneWatch.search / 2) { [weak self] in
        guard let self else { return }
        self.central?.stopScan()
        for one in self.found.values where one.peripheral.state != .disconnected { self.central?.cancelPeripheralConnection(one.peripheral) }
        let phones = self.found.compactMap { id, one in one.name.map { Phone(id: id.uuidString, name: $0, signal: one.signal) } }
        self.finish(Array(phones.sorted { $0.signal > $1.signal }.prefix(12)), nil)
      }
    }
  }

  private func finish(_ phones: [Phone], _ problem: String?) {
    let done = onFound
    onFound = nil
    found = [:]
    done?(phones, problem)
    beginLook()
  }

  private func wait(_ time: TimeInterval, _ then: @escaping () -> Void) {
    timer = Timer.scheduledTimer(withTimeInterval: time, repeats: false) { _ in then() }
    timer?.tolerance = time / 10
  }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) {
    // 127 means that it could not be measured.
    let signal = rssi.intValue
    guard signal < 0 else { return }
    if onFound == nil {
      if peripheral.identifier == wanted { loudest = max(loudest ?? signal, signal) }
      return
    }
    let isApple = (advertisementData[CBAdvertisementDataManufacturerDataKey] as? Data)?.prefix(2) == PhoneWatch.apple
    let name = Line.clean(peripheral.name ?? advertisementData[CBAdvertisementDataLocalNameKey]).flatMap { $0.isEmpty ? nil : $0 }
    guard isApple || name != nil else { return }
    found[peripheral.identifier] = (peripheral, name ?? found[peripheral.identifier]?.name, signal)
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) { peripheral.discoverServices([PhoneWatch.details]) }
  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    for service in peripheral.services ?? [] { peripheral.discoverCharacteristics([PhoneWatch.model], for: service) }
  }
  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    for one in service.characteristics ?? [] { peripheral.readValue(for: one) }
  }
  func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard let data = characteristic.value, let model = Line.clean(String(decoding: data, as: UTF8.self)), model.hasPrefix("iPhone") else { return }
    found[peripheral.identifier]?.name = peripheral.name ?? "iPhone (\(model))"
  }
}

/// Greets whoever comes home with the chosen phone. All of it is off until somebody chooses one, and stays on this Mac.
final class Home {
  /// So long a greeting is worth showing, and an outing worth asking about.
  private static let fresh: TimeInterval = 30 * 60
  private static let outing: TimeInterval = 16 * 3600
  private static let awake: TimeInterval = 12 * 3600

  private let store = UserDefaults.standard
  private let watch = PhoneWatch()
  private let mouth = SpeakingMouth(sound: Sound())
  private var nearness = Nearness()
  private var activity: NSObjectProtocol?
  private var waiting: (text: String, at: Date)?

  /// Whether Atlas may talk right now. In the middle of a conversation it does not.
  var isFree: () -> Bool = { true }
  /// Somebody wants quiet. Who said that they go out is greeted all the same. It lasts until the next conversation, and not over a restart.
  var isMuted = false
  /// The greeting was said, and the page can go on from there.
  var onGreeted: () -> Void = {}

  init() {
    mouth.onDone = { [weak self] in self?.onGreeted() }
    watch.pause = { [weak self] in self?.nearness.isNear == false ? 10 : 30 }
    watch.onLook = { [weak self] in self?.looked($0) }
  }

  private var phone: String? { store.string(forKey: "HomePhone") }
  private var reach: Reach { store.string(forKey: "HomeReach").flatMap(Reach.init) ?? .room }
  private var name: String { store.string(forKey: "HomeName") ?? "" }
  private var staysAwake: Bool { store.object(forKey: "HomeStaysAwake") as? Bool ?? true }
  private var question: String? {
    guard let at = store.object(forKey: "HomeOutingAt") as? Date, Date().timeIntervalSince(at) < Home.outing else { return nil }
    return store.string(forKey: "HomeOuting")
  }

  func start() { follow() }
  func stop() {
    watch.follow(nil)
    mouth.hush()
    keepAwake()
  }

  func status() -> [String: Any] {
    [
      "access": PhoneWatch.access, "phone": store.string(forKey: "HomePhoneName") ?? NSNull(), "isNear": nearness.isNear,
      "seen": nearness.lastNear.map { Int(Date().timeIntervalSince($0) / 60) } ?? NSNull(), "reach": reach.rawValue, "name": name, "staysAwake": staysAwake,
    ]
  }

  func phones(_ done: @escaping ([String: Any]) -> Void) {
    watch.phones { phones, problem in
      done(["phones": phones.map { ["id": $0.id, "name": $0.name, "signal": $0.signal] as [String: Any] }, "problem": problem ?? NSNull()])
    }
  }

  func choose(_ id: String?, _ name: String?) {
    store.set(id, forKey: "HomePhone")
    store.set(name, forKey: "HomePhoneName")
    follow()
  }
  func set(_ range: Reach) { store.set(range.rawValue, forKey: "HomeReach") }
  func call(_ name: String) { store.set(name, forKey: "HomeName") }
  func stayAwake(_ isOn: Bool) {
    store.set(isOn, forKey: "HomeStaysAwake")
    keepAwake()
  }
  /// What to ask when they are back. Nil when they are back already.
  func leave(_ question: String?) {
    store.set(question, forKey: "HomeOuting")
    store.set(question == nil ? nil : Date(), forKey: "HomeOutingAt")
  }

  /// A greeting was said, and nobody has seen it yet.
  var isWaiting: Bool { waiting.map { !mouth.isBusy && Date().timeIntervalSince($0.at) < Home.fresh } ?? false }
  /// The greeting for the page, once. Not before it was said, so that no microphone hears it.
  func take() -> String? {
    guard isWaiting else { return nil }
    defer { waiting = nil }
    return waiting?.text
  }

  func greet(away: TimeInterval) {
    let text = Greeting.text(name: name, question: question, away: away, hour: Calendar.current.component(.hour, from: Date()))
    leave(nil)
    waiting = (text, Date())
    mouth.say(text)
  }

  private func follow() {
    nearness = Nearness()
    watch.follow(phone)
    keepAwake()
  }

  private func looked(_ signal: Int?) {
    if let away = nearness.look(signal, reach: reach, isOuting: question != nil, at: Date()), isFree(), !isMuted || question != nil { greet(away: away) }
    keepAwake()
  }

  /// A Mac that sleeps hears nobody come home. So it stays awake while they are out, with a dark screen, only while it
  /// is plugged in, and not for ever.
  private func keepAwake() {
    let isOut = nearness.lastNear.map { !nearness.isNear && Date().timeIntervalSince($0) < Home.awake } ?? false
    let isNeeded = phone != nil && staysAwake && isOut && PowerWatch.isPlugged
    if isNeeded, activity == nil { activity = ProcessInfo.processInfo.beginActivity(options: [.idleSystemSleepDisabled, .background], reason: "Waits for somebody to come home") }
    if !isNeeded, let on = activity {
      ProcessInfo.processInfo.endActivity(on)
      activity = nil
    }
  }
}

/// What the page may ask about coming home. Everything else is refused.
enum HomeOrder: Equatable {
  case status, phones, sample, greeting
  /// Nil forgets the phone.
  case choose(id: String?, name: String?)
  case reach(Reach)
  case call(String)
  case stayAwake(Bool)
  /// Says nothing until somebody talks to Atlas again.
  case mute(Bool)
  /// What to ask when they come back, or nil when they are back.
  case outing(String?)

  static func read(_ body: Any) -> HomeOrder? {
    guard let body = body as? [String: Any], let name = body["do"] as? String else { return nil }
    func line(_ key: String, _ most: Int) -> String? { (body[key] as? String).flatMap { $0.count <= most ? Line.clean($0) : nil } }
    switch name {
    case "status": return .status
    case "phones": return .phones
    case "sample": return .sample
    case "greeting": return .greeting
    case "choose":
      if body["id"] is NSNull { return .choose(id: nil, name: nil) }
      guard let id = line("id", 36), UUID(uuidString: id) != nil, let phone = line("name", 100) else { return nil }
      return .choose(id: id, name: phone)
    case "reach": return line("reach", 10).flatMap(Reach.init).map { .reach($0) }
    case "call": return line("name", 40).map { .call($0) }
    case "stayAwake": return (body["on"] as? Bool).map { .stayAwake($0) }
    case "mute": return (body["on"] as? Bool).map { .mute($0) }
    case "outing":
      if body["question"] is NSNull { return .outing(nil) }
      return line("question", 120).flatMap { $0.isEmpty ? nil : .outing($0) }
    default: return nil
    }
  }
}

/// The way between the page and all of this. As with the voice, only the page of Atlas itself can use it.
final class HomeBridge: NSObject, WKScriptMessageHandlerWithReply {
  static let name = "atlasHome"
  private let home: Home
  private let isHome: (URL) -> Bool

  init(home: Home, isHome: @escaping (URL) -> Bool) {
    self.home = home
    self.isHome = isHome
  }

  func join(_ configuration: WKWebViewConfiguration) { configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: HomeBridge.name) }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard Bridge.isFromHome(message, isHome) else { return replyHandler(nil, "Only the page of Atlas can do this.") }
    guard let order = HomeOrder.read(message.body) else { return replyHandler(nil, "The app does not know that.") }
    switch order {
    case .status: break
    case .phones: return home.phones { replyHandler($0, nil) }
    case .sample: home.greet(away: 0)
    case .greeting: return replyHandler(["text": home.take().map { $0 as Any } ?? NSNull()], nil)
    case .choose(let id, let name): home.choose(id, name)
    case .reach(let reach): home.set(reach)
    case .call(let name): home.call(name)
    case .stayAwake(let isOn): home.stayAwake(isOn)
    case .outing(let question): home.leave(question)
    case .mute(let isOn): home.isMuted = isOn
    }
    replyHandler(home.status(), nil)
  }
}
