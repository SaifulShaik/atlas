import AVFoundation

/// Waits for "Hey Atlas" in files instead of a microphone, as fast as somebody speaks, and measures. Like check/ear.
///   wake --quiet=30 a.wav b.wav
/// The room is quiet for so many seconds first. The sound of a real microphone costs a little more, and is not in the numbers.
final class FileSource: WakeSource {
  var files: [URL] = []
  var quiet = 30.0
  var lastLoud = Date()
  private var isStopped = false
  var onQuiet: (() -> Void)?
  var onFile: ((String) -> Void)?
  var onEnd: (() -> Void)?

  func start(_ take: @escaping (AVAudioPCMBuffer) -> Void) throws {
    Thread.detachNewThread { [self] in
      let format = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 1)!
      let hum = (0..<20).map { _ in
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4800)!
        buffer.frameLength = 4800
        for i in 0..<4800 { buffer.floatChannelData![0][i] = Float.random(in: -0.002...0.002) }
        return buffer
      }
      func room(_ time: Double) {
        for piece in 0..<Int(time * 10) where !isStopped {
          take(hum[piece % hum.count])
          Thread.sleep(forTimeInterval: 0.1)
        }
      }
      room(quiet)
      onQuiet?()
      for url in files {
        onFile?(url.lastPathComponent)
        let file = try! AVAudioFile(forReading: url)
        let size = AVAudioFrameCount(file.processingFormat.sampleRate / 10)
        while file.framePosition < file.length {
          let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: size)!
          try! file.read(into: buffer, frameCount: size)
          if Loudness.of(buffer) > -50 { lastLoud = Date() }
          take(buffer)
          Thread.sleep(forTimeInterval: 0.1)
        }
        room(2.5)
      }
      onEnd?()
    }
  }
  func stop() { isStopped = true }
}

func used() -> Double {
  var use = rusage()
  getrusage(RUSAGE_SELF, &use)
  return Double(use.ru_utime.tv_sec + use.ru_stime.tv_sec) + Double(use.ru_utime.tv_usec + use.ru_stime.tv_usec) / 1e6
}

setvbuf(stdout, nil, _IOLBF, 0)
guard #available(macOS 26, *) else { print("Needs macOS 26."); exit(1) }
let source = FileSource()
source.files = CommandLine.arguments.dropFirst().filter { !$0.hasPrefix("--") }.map { URL(fileURLWithPath: $0) }
source.quiet = CommandLine.arguments.first { $0.hasPrefix("--quiet=") }.flatMap { Double($0.dropFirst(8)) } ?? 30
let wake = Wake(source: source)
wake.isInCall = { false }
if CommandLine.arguments.contains("--words") { wake.onWords = { print("  heard: \"\($0)\"") } }
wake.onWake = { print("  woke: \"\($0)\" \(Int(Date().timeIntervalSince(source.lastLoud) * 1000)) ms after the last sound") }
var (began, spent) = (Date(), used())
func measure(_ name: String) {
  print("\(name): \(String(format: "%.2f", (used() - spent) / Date().timeIntervalSince(began) * 100)) % of a core")
  (began, spent) = (Date(), used())
}
source.onQuiet = { measure("quiet room") }
source.onFile = { print($0) }
source.onEnd = { measure("with speech"); exit(0) }
try! wake.start()
RunLoop.main.run()
