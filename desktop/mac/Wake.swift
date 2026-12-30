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
  var isOn: Bool { get }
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

enum WakeWords {
  /// What came after "Hey Atlas", or nil when nobody said it. Only a small word may stand before it. A short name is hard to hear,
  /// so it may also come out as "at last" or "antlers".
  static func read(_ text: String) -> String? {
    guard let found = patterns.lazy.compactMap({ text.range(of: $0, options: [.regularExpression, .caseInsensitive]) }).first else { return nil }
    return String(text[found.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
  }

  /// How the name comes out of a quiet or a distant voice.
  private static let name = "(?:a[dnt]{1,2}\\W?l+[aeiu]r?s+t?|a[dt]w[ao]rds?|ad[ae]s|ag[ae]s|atl[ae]s|atlus|outlas|at\\W?last?)"
  private static let patterns = [
    // Around "Hey", which is often taken for a word that sounds like it.
    "\\A\\W*(?:(?:um|uh|so|and|oh|yeah|no|okay|ok|well)\\W+)?(?:hey|hay|hi|ok|okay|hello|yo|heya)\\W*\(name)\\b\\W*",
    "\\A\\W*(?:may|day|today|they|play|a|hate)\\W+(?:a[dnt]{1,2}l[aeu]r?s|ad[ae]s)\\b\\W*",
    // The name alone, when a pause comes after it.
    "\\A\\W*a[nt]{1,2}las(?:\\W*\\z|[,.!?]\\W*)",
  ]
}

#if compiler(>=6.2)
/// Waits for "Hey Atlas". Most of the time it only looks how loud the room is, which costs next to nothing. Words are
/// looked for only while somebody speaks, only on this Mac, and only for the first seconds. Nothing is kept or written.
@available(macOS 26, *)
final class Wake: Waiter, @unchecked Sendable {
  /// Somebody said it, with everything that came after it. Comes on the main queue.
  var onWake: ((String) -> Void)?
  /// Says whether another app uses a microphone, such as in a call.
  var isInCall: () -> Bool = { OtherMicrophones.areInUse() }
  private(set) var isOn = false

  private enum Mode { case quiet, hearing, over }
  private let source: WakeSource
  private let queue = DispatchQueue(label: "atlas.wake", qos: .utility)
  private var mode = Mode.quiet
  /// More careful than in a conversation, where people sit close and speak up. Too much costs little: the words decide.
  private var gate = Gate(step: 4.5, quietest: -72)
  private var lift = Lift()
  /// When the words last changed. A loud room never gets quiet, but the words end.
  private var words = ""
  private var sameFor = 0.0
  /// The last moments, because "Hey" is over before anybody knows that it is loud.
  private var early: [AVAudioPCMBuffer] = []
  private var recogniser: Recogniser?
  private var loud = 0
  private var quietFor = 0.0
  private var hearingFor = 0.0
  /// Goes up with every sentence, so that a late answer is left alone.
  private var round = 0

  private static let before = 12
  private static let pause = 0.8
  private static let longest = 10.0

  init(source: WakeSource) { self.source = source }

  func start() throws {
    guard !isOn else { return }
    try source.start { [weak self] buffer in self?.queue.async { self?.take(buffer) } }
    isOn = true
  }

  func stop() {
    guard isOn else { return }
    isOn = false
    source.stop()
    queue.async { self.forget(.quiet) }
  }

  private func take(_ buffer: AVAudioPCMBuffer) {
    let time = Double(buffer.frameLength) / buffer.format.sampleRate
    let isLoud = gate.isLoud(Loudness.of(buffer), for: Float(time))
    quietFor = isLoud ? 0 : quietFor + time
    switch mode {
    case .over: if quietFor >= Wake.pause { forget(.quiet) }
    case .quiet:
      early = Array((early + [buffer]).suffix(Wake.before))
      loud = isLoud ? loud + 1 : 0
      // One loud piece is a door or a key.
      if loud >= 2 { hear() }
    case .hearing:
      hearingFor += time
      sameFor += time
      if let recogniser { recogniser.take(lift.louder(buffer)) } else { early.append(buffer) }
      // The recogniser needs a moment to begin, and a short "Hey Atlas" is over by then.
      if recogniser == nil ? hearingFor >= Wake.longest : (quietFor >= Wake.pause && sameFor >= (Voice.isUnfinished(words) ? 1.8 : 0.5) && hearingFor >= 1.2) || (!words.isEmpty && sameFor >= 2) || hearingFor >= Wake.longest { finish() }
    }
  }

  private func hear() {
    guard !isInCall() else { return forget(.over) }
    mode = .hearing
    hearingFor = 0
    round += 1
    let now = round
    Task { [weak self] in
      let recogniser = try? await Recogniser(hints: ["Hey Atlas", "Atlas"])
      guard let self else { recogniser?.stop(); return }
      self.queue.async {
        guard let recogniser, now == self.round, self.mode == .hearing else { recogniser?.stop(); return }
        self.recogniser = recogniser
        recogniser.onWords = { [weak self] words in
          self?.queue.async { if let self, now == self.round, words != self.words { (self.words, self.sameFor) = (words, 0) } }
          // Somebody talks, but not to Atlas. The first words can still change, so it takes a few to know.
          if Voice.words(words).count >= 5, WakeWords.read(words) == nil { self?.queue.async { if now == self?.round { self?.forget(.over) } } }
        }
        // All of them get the strength of the loudest, so that the beginning is not lost.
        self.early.forEach { self.lift.learn($0) }
        self.early.forEach { recogniser.take(self.lift.louder($0)) }
        self.early = []
      }
    }
  }

  private func finish() {
    guard let recogniser else { return forget(.over) }
    let now = round
    mode = .over
    DispatchQueue.main.async {
      recogniser.endTurn { words in
        self.queue.async { if now == self.round { self.forget(self.mode) } }
        if self.isOn, let rest = WakeWords.read(words) { self.onWake?(rest) }
      }
    }
  }

  private func forget(_ next: Mode) {
    round += 1
    mode = next
    recogniser?.stop()
    recogniser = nil
    early = []
    loud = 0
    lift = Lift()
    (words, sameFor) = ("", 0)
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

  /// macOS itself waits for "Hey Siri" with an open microphone, for days on end. That is nobody's call.
  static func isPerhapsCall(_ bundle: String) -> Bool {
    let name = bundle.lowercased()
    return !["com.apple.corespeech", "com.apple.siri", "com.apple.assistant", "com.apple.voicetrigger"].contains { name.hasPrefix($0) }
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
