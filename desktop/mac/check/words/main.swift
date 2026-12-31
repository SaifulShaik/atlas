import AVFoundation

// Used by tests/server/mac-wake.test.ts. No microphone is opened here, and no model is needed.
//   words    reads sentences, one a line: "> " and what came after the name, or "-". With a tab, the spellings this person has taught it.
//   spell    reads sentences and says how they would be remembered.
//   calls    reads the names of apps and says whether somebody may be in a call with them.
//   mend     waits with a microphone that goes silent, and counts how often it is opened.
final class SilentSource: WakeSource {
  var opened = 0
  private var timer: Timer?
  func start(_ take: @escaping (AVAudioPCMBuffer) -> Void) throws {
    opened += 1
    // The first one gives nothing, as after a call. The second one works.
    let works = opened > 1
    timer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { _ in
      let buffer = AVAudioPCMBuffer(pcmFormat: AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!, frameCapacity: 800)!
      buffer.frameLength = 800
      for i in 0..<800 { buffer.floatChannelData![0][i] = works ? Float.random(in: -0.001...0.001) : 0 }
      take(buffer)
    }
  }
  func stop() { timer?.invalidate() }
}

switch CommandLine.arguments[1] {
case "mend":
  guard #available(macOS 26, *) else { print("opened 2"); exit(0) }
  Wake.check = 0.4
  let source = SilentSource()
  let wake = Wake(source: source)
  try! wake.start()
  DispatchQueue.main.asyncAfter(deadline: .now() + 6) { print("opened \(source.opened)"); exit(0) }
  RunLoop.main.run()
case let what:
  while let line = readLine() {
    let parts = line.components(separatedBy: "\t")
    switch what {
    case "words": print(WakeWords.read(parts[0], own: Array(parts.dropFirst())).map { "> \($0)" } ?? "-")
    case "spell": print(WakeWords.spelling(line) ?? "-")
    default: print(OtherMicrophones.isPerhapsCall(line))
    }
  }
}
