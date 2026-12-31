import AVFoundation

/// Listens to files instead of a microphone, as fast as somebody speaks, and measures. For whoever works on the voice:
///   swiftc -O -swift-version 5 desktop/mac/{Line,Voice,Ear,Sound,Mouth}.swift desktop/mac/check/ear/main.swift -o /tmp/ear
///   say -o /tmp/a.wav --data-format=LEI16@16000 "Open my calendar" && /tmp/ear /tmp/a.wav
/// It needs Apple's model for the language, and says so if it is missing. It never downloads anything.
@available(macOS 26, *)
final class FileEar: Ear {
  var onHeard: ((Heard) -> Void)?
  static var files: [URL] = []
  static var spokenUntil = Date()
  private var recogniser: Recogniser?
  private var isStopped = false

  func start(hints: [String], _ done: @escaping (String?) -> Void) {
    Task { @MainActor in
      do {
        let began = Date()
        let recogniser = try await Recogniser(hints: hints)
        note("ready after \(ms(since: began))")
        self.recogniser = recogniser
        recogniser.onWords = { [weak self] in self?.onHeard?(.words($0)) }
        done(nil)
        DispatchQueue(label: "file").async { self.play(recogniser) }
      } catch { done(error.localizedDescription) }
    }
  }

  private func play(_ recogniser: Recogniser) {
    for url in FileEar.files {
      let file = try! AVAudioFile(forReading: url)
      let size = AVAudioFrameCount(file.processingFormat.sampleRate / 10)
      var lastSound = Date()
      // The file, and then a quiet room.
      for piece in 0..<(Int(file.length) / Int(size) + 45) {
        if isStopped { return }
        let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: size)!
        if (try? file.read(into: buffer, frameCount: size)) == nil || buffer.frameLength == 0 {
          buffer.frameLength = size
          for i in 0..<Int(size) { buffer.floatChannelData![0][i] = Float.random(in: -0.001...0.001) }
        }
        let level = Loudness.of(buffer)
        if level > -45 { lastSound = Date() }
        recogniser.take(buffer)
        let spoken = lastSound
        DispatchQueue.main.async {
          FileEar.spokenUntil = spoken
          self.onHeard?(.level(level))
        }
        _ = piece
        Thread.sleep(forTimeInterval: 0.1)
      }
    }
  }

  func stop() { isStopped = true; recogniser?.stop() }
  func endTurn(_ done: @escaping (String) -> Void) {
    let began = Date()
    recogniser!.endTurn { note("final words after \(ms(since: began))"); done($0) }
  }
}

final class Quiet: Mouth {
  var onSaying: ((String) -> Void)?
  var onDone: (() -> Void)?
  var onLevel: ((Float) -> Void)?
  func say(_ text: String) {}
  func hush() {}
}

func ms(since: Date) -> String { "\(Int(Date().timeIntervalSince(since) * 1000)) ms" }
func note(_ text: String) { print("  \(text)") }
func used() -> Double {
  var use = rusage()
  getrusage(RUSAGE_SELF, &use)
  return Double(use.ru_utime.tv_sec + use.ru_stime.tv_sec) + Double(use.ru_utime.tv_usec + use.ru_stime.tv_usec) / 1e6
}

setvbuf(stdout, nil, _IOLBF, 0)
guard #available(macOS 26, *) else { print("Needs macOS 26."); exit(1) }
FileEar.files = CommandLine.arguments.dropFirst().filter { !$0.hasPrefix("--") }.map { URL(fileURLWithPath: $0) }
let hints = CommandLine.arguments.first { $0.hasPrefix("--hints=") }?.dropFirst(8).split(separator: ",").map(String.init) ?? []
let began = Date()
var turns = 0
var voice: Voice!
voice = Voice(makeEar: { FileEar() }, mouth: Quiet(), tell: { news in
  switch news["kind"] as? String {
  case "words": note("\(news["text"]!)")
  case "turn":
    print("\"\(news["text"]!)\" \(ms(since: FileEar.spokenUntil)) after the last sound")
    turns += 1
    if turns == FileEar.files.count {
      print("processor: \(String(format: "%.1f", used() / Date().timeIntervalSince(began) * 100)) % of a core")
      exit(0)
    }
    voice.rest()
  case "ended", "problem": print(news); exit(1)
  default: break
  }
})
Task { @MainActor in
  if let lack = await Recogniser.lack() { print("missing: \(lack)"); exit(1) }
  voice.begin(hints: hints) { if let problem = $0 { print(problem); exit(1) } }
}
RunLoop.main.run()
