import AVFoundation
import CoreAudio

/// Gives pieces of sound, about ten a second. The real one is a microphone, and checks use files.
protocol WakeSource: AnyObject {
  func start(_ take: @escaping (AVAudioPCMBuffer) -> Void) throws
  func stop()
}

/// Waits for its name. An older macOS has none.
protocol Waiter: AnyObject {
  var onWake: ((String) -> Void)? { get set }
  /// Everything somebody said, and whether it was a call. While this is set, a call opens nothing.
  var onTry: ((String, Bool) -> Void)? { get set }
  /// How this person's "Hey Atlas" was written down before.
  var own: [String] { get set }
  var isOn: Bool { get }
  /// Another app has the microphone, in what looks like a call.
  var isResting: Bool { get }
  func start() throws
  func stop()
}

/// Makes a quiet voice as loud as the recogniser likes it. Somebody far away, or a microphone that is turned down, sounds
/// like somebody close.
struct Lift {
  private var peak: Float = 0
  private static let wanted: Float = 0.35
  private static let most: Float = 40

  mutating func learn(_ buffer: AVAudioPCMBuffer) {
    guard let data = buffer.floatChannelData?[0] else { return }
    for i in 0..<Int(buffer.frameLength) { peak = max(peak, abs(data[i])) }
  }

  mutating func louder(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer {
    learn(buffer)
    let by = min(Lift.most, Lift.wanted / max(peak, 0.0001))
    guard by > 1.2, let from = buffer.floatChannelData, let out = AVAudioPCMBuffer(pcmFormat: buffer.format, frameCapacity: buffer.frameLength), let to = out.floatChannelData else { return buffer }
    out.frameLength = buffer.frameLength
    let values = Int(buffer.frameLength) * (buffer.format.isInterleaved ? Int(buffer.format.channelCount) : 1)
    for channel in 0..<(buffer.format.isInterleaved ? 1 : Int(buffer.format.channelCount)) {
      for i in 0..<values { to[channel][i] = max(-1, min(1, from[channel][i] * by)) }
    }
    return out
  }
}

/// Finds "Hey Atlas" in what a recogniser wrote down. A short name is hard to hear and comes out as "Edlas", "antlers" or
/// "at last", so it is known by how it sounds: A, then T, L and S, whatever stands between them.
enum WakeWords {
  /// What came after the name, or nil when nobody called.
  /// `own` are ways in which this person's "Hey Atlas" was written down before, see `spelling`.
  static func read(_ text: String, own: [String] = []) -> String? {
    let words = split(text)
    // The last one first: whoever calls twice means the second time.
    for i in words.indices.reversed() {
      for call in own.map({ $0.split(separator: " ").map(String.init) }) where words[i].isFirst && words[i...].prefix(call.count).map(\.text) == call { return rest(text, words[i + call.count - 1].end) }
      // Two words can be the name together, such as "at last".
      for count in [1, 2] where i + count <= words.count && isCall(words, i, count) { return rest(text, words[i + count - 1].end) }
    }
    return nil
  }

  private static func rest(_ text: String, _ from: String.Index) -> String { String(text[from...]).trimmingCharacters(in: CharacterSet(charactersIn: " ,.!?:;-–—…").union(.newlines)) }

  /// How somebody's "Hey Atlas" was written down, to know it the next time. Nil for words that everybody says all day.
  static func spelling(_ text: String) -> String? {
    let words = split(text).map(\.text)
    guard (1...4).contains(words.count), words.joined().count >= 5, words.count > 1 || !(heys.union(likeHey).union(small).union(orders).contains(words[0])) else { return nil }
    guard !words.allSatisfy({ heys.union(likeHey).union(small).union(orders).contains($0) }) else { return nil }
    return words.joined(separator: " ")
  }

  private struct Word {
    let text: String
    let end: String.Index
    /// A sentence begins with it.
    let isFirst: Bool
    /// A sign comes after it, or nothing at all.
    let isLast: Bool
  }

  private static func split(_ text: String) -> [Word] {
    var words: [Word] = []
    var (at, isFirst) = (text.startIndex, true)
    while let found = text.range(of: "[\\p{L}\\p{N}'’]+", options: .regularExpression, range: at..<text.endIndex) {
      let after = text[found.upperBound...].first
      words.append(Word(text: text[found].lowercased(), end: found.upperBound, isFirst: isFirst, isLast: after == nil || !after!.isWhitespace))
      isFirst = after.map { ".!?…".contains($0) } ?? true
      at = found.upperBound
    }
    return words
  }

  private enum Name { case no, perhaps, surely }

  private static func isCall(_ words: [Word], _ i: Int, _ count: Int) -> Bool {
    var name = sound(words[i..<i + count].map(\.text).joined(), isOne: count == 1)
    // The sound ended before the word did.
    if count == 1, i == words.count - 1, i > 0, heys.contains(words[i - 1].text), ["atl", "atla", "adl", "adla"].contains(words[i].text) { name = .surely }
    let hasOrder = i + count < words.count && orders.contains(words[i + count].text)
    guard name != .no else { return false }
    let before = i > 0 ? words[i - 1] : nil
    if let before {
      let isStart = before.isFirst || (i > 1 && words[i - 2].isFirst && small.contains(words[i - 2].text))
      if heys.contains(before.text) { return name == .surely || (isStart && (count == 1 || hasOrder || i + count == words.count)) }
      // "Hey" itself is often taken for a word that sounds like it.
      if likeHey.contains(before.text) { return isStart && (name == .surely || hasOrder) }
    }
    // The name alone, at the beginning: with a pause after it, or with something to do.
    guard words[i].isFirst else { return false }
    if name == .perhaps { return count == 1 && words[i].isLast && hasOrder }
    return i + count == words.count || words[i + count - 1].isLast || hasOrder
  }

  private static let heys: Set = ["hey", "hay", "hi", "ok", "okay", "hello", "yo", "heya", "hei", "ey", "ay", "eh"]
  private static let likeHey: Set = ["pay", "kay", "k", "kate", "may", "day", "today", "they", "play", "a", "hate", "he", "her", "here", "say", "head", "hit", "had", "at", "and", "gay", "way", "haiti", "though", "hates", "i"]
  private static let small: Set = ["um", "uh", "so", "and", "oh", "yeah", "no", "okay", "ok", "well", "though", "but", "now", "right", "alright"]
  private static let orders: Set = ["what", "what's", "whats", "when", "where", "who", "how", "open", "close", "show", "add", "make", "play", "stop", "start", "can", "could", "please", "tell", "remind", "read", "check", "find", "search", "go", "give", "set", "turn", "plan", "write", "do", "is", "are", "i", "i'm", "good", "wake"]
  /// Real words that only sound like it.
  private static let others: Set = ["address", "addresses", "atlantis", "atlantic", "outlets", "outlet", "endless", "utensils", "utilise", "utilize", "needless", "adults", "adult", "idols", "idles", "oodles", "ankles", "angels", "angles", "eagles", "articles", "atleast", "atleasts", "islands", "english", "alice", "alas", "also", "else", "itself", "audits", "edits", "adds", "ads", "odds", "aids", "ideas", "outside", "others", "addless", "adless", "atless", "unless", "at least"]

  private static func sound(_ word: String, isOne: Bool) -> Name {
    if ["atlas", "atlass", "atlus", "atles", "outlas", "atllas"].contains(word) { return .surely }
    guard (4...9).contains(word.count), let first = word.first, "aeou".contains(first) else { return .no }
    if ["atlast", "atlass"].contains(word) || ["address", "agas", "agus", "outlets", "addis"].contains(word) { return .perhaps }
    guard !others.contains(word) else { return .no }
    var bones = ""
    for letter in word.dropFirst() {
      let bone: Character? = switch letter {
      case "t", "d": "t"
      case "l", "r", "w": "l"
      case "s", "z", "x", "c": "s"
      case "n", "m": "n"
      case "g", "k", "q": "g"
      case "a", "e", "i", "o", "u", "y", "h", "'", "’": nil
      default: "?"
      }
      if let bone, bones.last != bone { bones.append(bone) }
    }
    switch bones {
    case "tls": return isOne ? .surely : .perhaps
    case "ntls", "gls", "tlst", "tgls": return .perhaps
    // The middle of the name got lost: "Adas", "Atos".
    case "ts": return isOne && word.count <= 5 ? .perhaps : .no
    default: return .no
    }
  }
}

#if compiler(>=6.2)
/// Waits for "Hey Atlas". Most of the time it only looks how loud the room is, which costs next to nothing. Words are
/// looked for only while somebody speaks, and only on this Mac. Nothing is kept or written.
///
/// A television, music, or people who talk to each other are no reason to stop listening: the name may come at any moment, in the
/// middle of all that. Only sound without words gets a rest, until something louder comes.
@available(macOS 26, *)
final class Wake: Waiter, @unchecked Sendable {
  /// Somebody said it, with everything that came after it. Comes on the main queue.
  var onWake: ((String) -> Void)?
  /// All the words of somebody who talks, whether they are for Atlas or not. For somebody who wants to see what it hears.
  var onWords: ((String) -> Void)?
  var onTry: ((String, Bool) -> Void)?
  var own: [String] {
    get { queue.sync { spellings } }
    set { queue.async { self.spellings = newValue } }
  }
  private var spellings: [String] = []
  var isResting: Bool { isOn && isInCall() }
  /// Says whether another app uses a microphone, such as in a call.
  var isInCall: () -> Bool = { OtherMicrophones.areInUse() }
  private(set) var isOn = false

  private enum Mode {
    case quiet, hearing
    /// The last words are being written down.
    case ending
    /// There is sound, but nobody speaks. Or somebody is in a call.
    case resting
  }
  private let source: WakeSource
  private let queue = DispatchQueue(label: "atlas.wake", qos: .utility)
  private var mode = Mode.quiet
  /// More careful than in a conversation, where people sit close and speak up. Too much costs little: the words decide.
  private var gate = Gate(step: 4.5, quietest: -72)
  private var lift = Lift()
  /// When the words last changed. A loud room never gets quiet, but the words end.
  private var words = ""
  private var sameFor = 0.0
  /// The last moments, whatever happens. "Hey" is over before anybody knows that it is loud.
  private var early: [AVAudioPCMBuffer] = []
  private var recogniser: Recogniser?
  private var loud = 0
  private var quietFor = 0.0
  private var hearingFor = 0.0
  /// How loud it was lately, and how loud it was while somebody said the name. In front of a television, their pause is not quiet.
  private var levels: [Float] = []
  /// The loudest of this sound, without the last moments. Whatever is louder than that is new.
  private var usual: Float = -90
  private var caller: Float?
  private var callerQuietFor = 0.0
  private var calledFor = 0.0
  /// What came after the name in the second thoughts of the recogniser.
  private var guess: String?
  private var guessedAt = 0
  private var restLevel: Float = 0
  private var restFor = 0.0
  /// Goes up with every sentence, so that a late answer is left alone.
  private var round = 0

  private var watch: Timer?
  private var lastSound = Date()
  private var patience = Wake.check

  static var check = 8.0
  private static let before = 15
  private static let pause = 0.8
  /// Whoever called waits for an answer.
  private static let callPause = 0.7
  /// So long the words of one recogniser may get. Then a new one goes on, and hears the last moments again.
  private static let longest = 30.0
  /// Sound without a single word is music or a machine.
  private static let wordless = 6.0
  private static let longestCall = 10.0

  init(source: WakeSource) { self.source = source }

  func start() throws {
    guard !isOn else { return }
    try open()
    isOn = true
    let timer = Timer(timeInterval: Wake.check, repeats: true) { [weak self] _ in self?.mend() }
    timer.tolerance = 1
    RunLoop.main.add(timer, forMode: .common)
    watch = timer
  }

  private func open() throws {
    queue.async { self.lastSound = Date() }
    try source.start { [weak self] buffer in self?.queue.async { self?.take(buffer) } }
  }

  /// A microphone can go silent without a word: after a call, after sleep, or when headphones come and go. Nobody would notice,
  /// except that Atlas does not hear them. So it is opened again when nothing came for a while.
  private func mend() {
    let silentFor = queue.sync { Date().timeIntervalSince(lastSound) }
    if silentFor < Wake.check { patience = Wake.check }
    guard isOn, silentFor > patience else { return }
    // Somebody may have switched it off themselves, so the tries get rare.
    patience = min(300, patience * 2)
    source.stop()
    try? open()
  }

  func stop() {
    guard isOn else { return }
    isOn = false
    watch?.invalidate()
    watch = nil
    source.stop()
    queue.async {
      self.forget(.quiet)
      self.early = []
    }
  }

  private func take(_ buffer: AVAudioPCMBuffer) {
    let time = Double(buffer.frameLength) / buffer.format.sampleRate
    let level = Loudness.of(buffer)
    // Real rooms are never perfectly silent. A microphone that is, is not really open.
    if level > -89 { lastSound = Date() }
    let isLoud = gate.isLoud(level, for: Float(time))
    quietFor = isLoud ? 0 : quietFor + time
    loud = isLoud ? loud + 1 : 0
    early = (early + [buffer]).suffix(Wake.before)
    levels.append(level)
    if levels.count > Wake.before { usual = max(usual, levels.removeFirst()) }
    switch mode {
    case .ending: break
    // One loud piece is a door or a key.
    case .quiet: if loud >= 2 { hear() }
    case .resting:
      restFor += time
      // Somebody speaks up over the music, or it was a pause that nobody noticed.
      let isLouder = levels.suffix(2).allSatisfy { $0 > restLevel + 3 }
      if quietFor >= Wake.pause { forget(.quiet) } else if isLouder || restFor >= 12 { hear() }
    case .hearing:
      hearingFor += time
      sameFor += time
      recogniser?.take(lift.louder(buffer))
      look(level, time)
    }
  }

  /// Whether the sentence is over.
  private func look(_ level: Float, _ time: Double) {
    // The recogniser needs a moment to begin, and a short "Hey Atlas" is over by then.
    guard recogniser != nil else { if hearingFor >= 10 { rest() }; return }
    let settled = Voice.isUnfinished(words) ? 1.8 : caller == nil ? 0.5 : 0.35
    if let caller {
      calledFor += time
      callerQuietFor = level < caller - 8 ? callerQuietFor + time : 0
      if (max(quietFor, callerQuietFor) >= Wake.callPause && sameFor >= settled) || sameFor >= 2 || calledFor >= Wake.longestCall { finish() }
    } else if quietFor >= Wake.pause && sameFor >= settled && hearingFor >= 1.2 {
      finish()
    } else if sameFor >= Wake.wordless, (levels.max() ?? 0) <= usual + 3 || sameFor >= Wake.wordless * 2 {
      rest()
    } else if hearingFor >= Wake.longest {
      forget(.quiet)
      hear()
    }
  }

  private func hear() {
    guard !isInCall() else { return rest() }
    forget(.hearing)
    let now = round
    Task { [weak self] in
      let recogniser = try? await Recogniser(hints: ["Hey Atlas", "Atlas"], isForName: true)
      guard let self else { recogniser?.stop(); return }
      self.queue.async {
        guard let recogniser, now == self.round, self.mode == .hearing else { recogniser?.stop(); return }
        self.recogniser = recogniser
        recogniser.onWords = { [weak self, weak recogniser] words in
          let others = recogniser?.others ?? []
          self?.queue.async { if let self, now == self.round { self.heard(words, others) } }
        }
        // All of them get the strength of the loudest, so that the beginning is not lost.
        self.early.forEach { self.lift.learn($0) }
        self.early.forEach { recogniser.take(self.lift.louder($0)) }
      }
    }
  }

  private func heard(_ words: String, _ others: [String]) {
    // "Hey, at la" was a call until "Hey, at last we agree" came.
    let count = Voice.words(words).count
    if let called = others.lazy.compactMap({ WakeWords.read($0, own: self.spellings) }).first { (guess, guessedAt) = (called, count) } else if count > guessedAt { guess = nil }
    guard words != self.words else { return }
    (self.words, sameFor) = (words, 0)
    if let onWords { DispatchQueue.main.async { onWords(words) } }
    guard WakeWords.read(words, own: spellings) ?? guess != nil else { caller = nil; return }
    if caller == nil { (caller, calledFor, callerQuietFor) = (levels.max(), 0, 0) }
  }

  private func finish() {
    guard let recogniser else { return forget(.quiet) }
    let (now, guess, own) = (round, guess, spellings)
    mode = .ending
    DispatchQueue.main.async {
      recogniser.endTurn { words in
        self.queue.async { if now == self.round { self.forget(.quiet) } }
        self.onWords?(words)
        guard self.isOn else { return }
        let rest = WakeWords.read(words, own: own) ?? guess
        if let onTry = self.onTry { if !words.isEmpty { onTry(words, rest != nil) } } else if let rest { self.onWake?(rest) }
      }
    }
  }

  private func rest() {
    restLevel = usual
    forget(.resting)
  }

  /// The last moments stay, because the next sentence may have begun in them.
  private func forget(_ next: Mode) {
    round += 1
    mode = next
    recogniser?.stop()
    recogniser = nil
    loud = 0
    usual = -90
    lift = Lift()
    (words, sameFor, hearingFor, restFor) = ("", 0, 0, 0)
    (caller, guess, calledFor, callerQuietFor) = (nil, nil, 0, 0)
  }
}
#endif

/// The microphone without the parts a conversation needs, because those cost more.
final class MicrophoneSource: WakeSource {
  private var engine: AVAudioEngine?
  private var watch: NSObjectProtocol?

  func start(_ take: @escaping (AVAudioPCMBuffer) -> Void) throws {
    guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else { throw Trouble.said("macOS does not let Atlas use the microphone.") }
    let engine = AVAudioEngine()
    let format = engine.inputNode.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw Trouble.said("There is no microphone.") }
    engine.inputNode.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 10), format: format) { buffer, _ in take(buffer) }
    engine.prepare()
    try engine.start()
    self.engine = engine
    // Headphones came or went, and the engine stopped by itself.
    watch = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
      guard let self, self.engine?.isRunning == false else { return }
      self.stop()
      try? self.start(take)
    }
  }

  func stop() {
    if let watch { NotificationCenter.default.removeObserver(watch) }
    watch = nil
    engine?.inputNode.removeTap(onBus: 0)
    engine?.stop()
    engine = nil
  }
}

/// Whether another app listens right now. That is how a call looks from here.
enum OtherMicrophones {
  static func areInUse() -> Bool {
    guard #available(macOS 14.2, *) else { return false }
    var list = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyProcessObjectList, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var size: UInt32 = 0
    let system = AudioObjectID(kAudioObjectSystemObject)
    guard AudioObjectGetPropertyDataSize(system, &list, 0, nil, &size) == noErr, size > 0 else { return false }
    var processes = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(system, &list, 0, nil, &size, &processes) == noErr else { return false }
    return processes.contains { number(of: $0, kAudioProcessPropertyIsRunningInput) == 1 && number(of: $0, kAudioProcessPropertyPID) != UInt32(getpid()) && isPerhapsCall(bundle(of: $0)) }
  }

  /// Only apps that people call with, and browsers, where a call can be a page. Many others keep a microphone open for days, such
  /// as macOS itself for "Hey Siri", or an app for dictation. They must not make Atlas deaf.
  static func isPerhapsCall(_ bundle: String) -> Bool {
    let name = bundle.lowercased()
    return ["zoom", "facetime", "avconference", "teams", "webex", "discord", "slack", "skype", "whatsapp", "telegram", "signal", "messenger", "gotomeeting", "ringcentral", "chrome", "chromium", "safari", "webkit", "firefox", "edgemac", "brave", "thebrowser", "opera", "vivaldi"].contains { name.contains($0) }
  }

  @available(macOS 14.2, *)
  private static func bundle(of process: AudioObjectID) -> String {
    var address = AudioObjectPropertyAddress(mSelector: kAudioProcessPropertyBundleID, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var name: Unmanaged<CFString>?
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    guard AudioObjectGetPropertyData(process, &address, 0, nil, &size, &name) == noErr else { return "" }
    return name?.takeRetainedValue() as String? ?? ""
  }

  @available(macOS 14.2, *)
  private static func number(of process: AudioObjectID, _ selector: AudioObjectPropertySelector) -> UInt32 {
    var address = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var value: UInt32 = 0
    var size = UInt32(MemoryLayout<UInt32>.size)
    return AudioObjectGetPropertyData(process, &address, 0, nil, &size, &value) == noErr ? value : 0
  }
}
