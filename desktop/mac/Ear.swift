import AVFoundation
import Speech

/// Why nobody can talk to Atlas on this Mac. Nil means that everything is there.
enum Lack: String {
  /// This macOS cannot turn speech into words by itself.
  case old
  /// It can, but not in this language.
  case language
  /// Apple's model for the language is not on this Mac yet.
  case model
}

/// Measures and passes on what a microphone or a file gives, in pieces.
final class Loudness {
  static func of(_ buffer: AVAudioPCMBuffer) -> Float {
    let count = Int(buffer.frameLength)
    guard count > 0, let samples = buffer.floatChannelData?[0] else { return -90 }
    var sum: Float = 0
    // Every fourth sample is enough to know how loud it is.
    for i in stride(from: 0, to: count, by: 4) { sum += samples[i] * samples[i] }
    return max(-90, 10 * log10(sum / Float((count + 3) / 4) + 1e-9))
  }
}

#if compiler(>=6.2)
/// Turns sound into words with the model of macOS. It only ever runs on this Mac: there is no server in this part of macOS.
@available(macOS 26, *)
final class Recogniser: @unchecked Sendable {
  /// All words of the turn so far. Comes on the main queue.
  var onWords: ((String) -> Void)?
  var onProblem: ((String) -> Void)?
  private let analyzer: SpeechAnalyzer
  private let transcriber: SpeechTranscriber
  private let format: AVAudioFormat
  private let input: AsyncStream<AnalyzerInput>.Continuation
  private let pieces: AsyncStream<AnalyzerInput>
  private var converter: AVAudioConverter?
  private var tasks: [Task<Void, Never>] = []
  /// Words that stay, and words that can still change.
  private var sure = ""
  private var open = ""
  /// What it could have been as well. Only for a name.
  private(set) var others: [String] = []

  static func locale() async -> Locale? {
    if let own = await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current) { return own }
    return await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: "en_US"))
  }

  /// For a name, the second thoughts of the recogniser count as well.
  private static func transcriber(_ locale: Locale, isForName: Bool = false) -> SpeechTranscriber {
    SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: isForName ? [.volatileResults, .fastResults, .alternativeTranscriptions] : [.volatileResults, .fastResults], attributeOptions: [])
  }

  static func lack() async -> Lack? {
    guard SpeechTranscriber.isAvailable else { return .old }
    guard let locale = await locale() else { return .language }
    return await SpeechTranscriber.installedLocales.contains { $0.identifier(.bcp47) == locale.identifier(.bcp47) } ? nil : .model
  }

  /// Apple's own download, and only when a person asks for it.
  static func download() async throws {
    guard let locale = await locale(), let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber(locale)]) else { return }
    try await request.downloadAndInstall()
  }

  init(hints: [String], isForName: Bool = false) async throws {
    guard let locale = await Recogniser.locale() else { throw Trouble.said("macOS does not know this language yet.") }
    transcriber = Recogniser.transcriber(locale, isForName: isForName)
    // The model stays ready between two conversations for as long as macOS likes, so the next one begins at once.
    analyzer = SpeechAnalyzer(modules: [transcriber], options: .init(priority: .userInitiated, modelRetention: .lingering))
    guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else { throw Trouble.said("macOS could not get ready to listen.") }
    self.format = format
    (pieces, input) = AsyncStream.makeStream(of: AnalyzerInput.self, bufferingPolicy: .bufferingNewest(200))
    let context = AnalysisContext()
    context.contextualStrings[.general] = hints
    try await analyzer.setContext(context)
    try await analyzer.prepareToAnalyze(in: format)
    let results = transcriber.results
    tasks.append(Task { [weak self] in
      do {
        for try await result in results {
          let (text, isFinal) = (String(result.text.characters), result.isFinal)
          let others = isForName ? result.alternatives.map { String($0.characters) } : []
          DispatchQueue.main.async { self?.add(text, isFinal, others) }
        }
      } catch {
        DispatchQueue.main.async { self?.onProblem?("macOS stopped listening. \(error.localizedDescription)") }
      }
    })
    try await analyzer.start(inputSequence: pieces)
  }

  private func add(_ text: String, _ isFinal: Bool, _ others: [String]) {
    self.others = others.map { sure + $0 }
    if isFinal { (sure, open) = (sure + text, "") } else { open = text }
    let words = all
    if !words.isEmpty { onWords?(words) }
  }

  private var all: String {
    let text = (sure + open).replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
    // Silence sometimes ends in a lonely full stop.
    return String(text.drop { !$0.isLetter && !$0.isNumber }).trimmingCharacters(in: .whitespaces)
  }

  /// Any queue, but always the same one.
  func take(_ buffer: AVAudioPCMBuffer) {
    if converter?.inputFormat != buffer.format { converter = AVAudioConverter(from: buffer.format, to: format) }
    guard let converter else { return }
    let room = AVAudioFrameCount(Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate) + 32
    guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: room) else { return }
    var given = false
    converter.convert(to: out, error: nil) { _, status in
      status.pointee = given ? .noDataNow : .haveData
      defer { given = true }
      return given ? nil : buffer
    }
    if out.frameLength > 0 { input.yield(AnalyzerInput(buffer: out)) }
  }

  /// Makes the words final. That takes a moment, and nobody waits long for it.
  func endTurn(_ done: @escaping (String) -> Void) {
    let began = Date()
    // The last word may not be written down yet, even if everything so far is final.
    var isWritten = false
    let work = Task { [analyzer] in
      try? await analyzer.finalize(through: nil)
      DispatchQueue.main.async { isWritten = true }
    }
    func look() {
      if (isWritten && open.isEmpty) || Date().timeIntervalSince(began) > 0.7 {
        let words = all
        (sure, open) = ("", "")
        work.cancel()
        return done(words)
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.01, execute: look)
    }
    look()
  }

  func stop() {
    onWords = nil
    onProblem = nil
    input.finish()
    tasks.forEach { $0.cancel() }
    Task { [analyzer] in await analyzer.cancelAndFinishNow() }
  }
}

/// The microphone. It is open between start and stop, and at no other time.
@available(macOS 26, *)
final class MicrophoneEar: Ear {
  var onHeard: ((Heard) -> Void)?
  private let sound: Sound
  private var recogniser: Recogniser?
  private var isStopped = false

  init(sound: Sound) { self.sound = sound }

  func start(hints: [String], _ done: @escaping (String?) -> Void) {
    // Never asks by itself. Asking is an order of its own, after a click.
    guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else { return done("macOS does not let Atlas use the microphone.") }
    Task { @MainActor [self] in
      do {
        let recogniser = try await Recogniser(hints: hints)
        guard !self.isStopped else { recogniser.stop(); return done(nil) }
        self.recogniser = recogniser
        recogniser.onWords = { [weak self] in self?.onHeard?(.words($0)) }
        recogniser.onProblem = { [weak self] in self?.onHeard?(.failed($0)) }
        try self.sound.listen { [weak self] buffer in
          recogniser.take(buffer)
          let level = Loudness.of(buffer)
          DispatchQueue.main.async { self?.onHeard?(.level(level)) }
        } onLost: { [weak self] in self?.onHeard?(.failed("The microphone changed. Start talking again.")) }
        done(nil)
      } catch {
        self.stop()
        done("The microphone could not be opened. \(error.localizedDescription)")
      }
    }
  }

  func stop() {
    isStopped = true
    sound.stop()
    recogniser?.stop()
    recogniser = nil
  }

  func endTurn(_ done: @escaping (String) -> Void) {
    guard let recogniser else { return done("") }
    recogniser.endTurn(done)
  }
}
#endif
