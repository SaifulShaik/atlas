import AVFoundation

/// A voice that sounds human. It runs in a process of its own, see human.mjs, and only while Atlas talks: it needs about
/// 650 MB of memory, so it goes when nobody has heard it for a while.
final class HumanVoice {
  static let shared = HumanVoice()
  static let prefix = "human."
  /// Numbers of the voices inside the model.
  static let voices: [(id: String, name: String, number: Int)] = [
    ("human.bella", "Bella, American", 1), ("human.sarah", "Sarah, American", 3), ("human.emma", "Emma, British", 7),
    ("human.michael", "Michael, American", 6), ("human.george", "George, British", 9),
  ]
  private static let rest: TimeInterval = 180

  /// Where Node is. The app looks for it when it starts.
  var node: String?
  private let folder: URL
  private let script: URL?
  private var process: Process?
  private var input: FileHandle?
  private var lines = Lines()
  private var nextId = 1
  private var takers: [Int: (AVAudioPCMBuffer?, Bool) -> Void] = [:]
  private var timer: Timer?
  private var isLoading = false

  init(folder: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Atlas/Voice"), script: URL? = Bundle.main.url(forResource: "human", withExtension: "mjs")) {
    self.folder = folder
    self.script = script
  }

  /// The engine is made for Apple's own chips.
  static var isPossible: Bool {
    #if arch(arm64)
    return true
    #else
    return false
    #endif
  }
  var isThere: Bool { HumanVoice.isPossible && script != nil && FileManager.default.fileExists(atPath: folder.appendingPathComponent("model/model.onnx").path) }

  /// Loads the voice from the internet, once, after a click. Answers with what went wrong.
  func get(_ done: @escaping (String?) -> Void) {
    guard HumanVoice.isPossible, let node, let script, !isLoading else { return done(isLoading ? "The voice is on its way already." : "This Mac cannot use the voice.") }
    isLoading = true
    let loader = Process()
    let errors = Pipe()
    try? FileManager.default.createDirectory(at: folder.deletingLastPathComponent(), withIntermediateDirectories: true)
    prepare(loader, node, [script.path, "get", folder.path])
    loader.standardInput = FileHandle.nullDevice
    loader.standardOutput = FileHandle.nullDevice
    loader.standardError = errors
    loader.terminationHandler = { loader in
      let said = String(decoding: errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
      DispatchQueue.main.async {
        self.isLoading = false
        done(loader.terminationStatus == 0 ? nil : said.isEmpty ? "The voice could not be loaded." : String(said.suffix(200)))
      }
    }
    do { try loader.run() } catch {
      isLoading = false
      done(error.localizedDescription)
    }
  }

  private func prepare(_ process: Process, _ node: String, _ arguments: [String]) {
    process.executableURL = URL(fileURLWithPath: node)
    process.arguments = arguments
    process.environment = ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin"]
  }

  /// Gets ready, so that the first sentence comes sooner. False when the voice cannot speak.
  @discardableResult func warm() -> Bool {
    stayAWhile()
    if process != nil { return true }
    guard isThere, let node, let script else { return false }
    let speaker = Process()
    let (into, out) = (Pipe(), Pipe())
    prepare(speaker, node, [script.path, "speak", folder.path])
    speaker.standardInput = into
    speaker.standardOutput = out
    speaker.standardError = FileHandle.nullDevice
    lines = Lines()
    out.fileHandleForReading.readabilityHandler = { [weak self, weak speaker] handle in
      let data = handle.availableData
      if data.isEmpty { handle.readabilityHandler = nil }
      DispatchQueue.main.async {
        guard let self, let speaker, self.process === speaker else { return }
        if data.isEmpty { self.ended() } else { for line in self.lines.add(data) { self.hear(line) } }
      }
    }
    // Writing to a process that has just ended is no reason to end as well.
    signal(SIGPIPE, SIG_IGN)
    do { try speaker.run() } catch { return false }
    process = speaker
    input = into.fileHandleForWriting
    return true
  }

  /// `take` gets the sound piece by piece, then nil. The second value says that the voice failed, and nothing was heard.
  func say(_ text: String, _ voice: String, _ take: @escaping (AVAudioPCMBuffer?, Bool) -> Void) {
    guard let number = HumanVoice.voices.first(where: { $0.id == voice })?.number, warm() else { return take(nil, true) }
    let id = nextId
    nextId += 1
    takers[id] = take
    write(["id": id, "text": text, "voice": number])
  }

  func hush() {
    guard process != nil, !takers.isEmpty else { return }
    takers = [:]
    write(["hush": true])
  }

  func stop() {
    timer?.invalidate()
    let old = process
    ended()
    old?.terminate()
  }

  private func write(_ order: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: order) else { return }
    data.append(0x0A)
    try? input?.write(contentsOf: data)
  }

  private func hear(_ line: String) {
    guard let answer = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any], let id = answer["id"] as? Int, let take = takers[id] else { return }
    stayAWhile()
    if answer["end"] as? Bool == true {
      takers[id] = nil
      return take(nil, false)
    }
    if let sound = (answer["sound"] as? String).flatMap({ Data(base64Encoded: $0) }), let rate = answer["rate"] as? Double, let piece = HumanVoice.buffer(sound, rate) { take(piece, false) }
  }

  private func ended() {
    process = nil
    try? input?.close()
    input = nil
    let left = takers
    takers = [:]
    for id in left.keys.sorted() { left[id]?(nil, true) }
  }

  private func stayAWhile() {
    timer?.invalidate()
    timer = Timer.scheduledTimer(withTimeInterval: HumanVoice.rest, repeats: false) { [weak self] _ in self?.stop() }
    timer?.tolerance = 20
  }

  private static func buffer(_ sound: Data, _ rate: Double) -> AVAudioPCMBuffer? {
    let count = sound.count / 2
    guard count > 0, let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false), let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)), let to = out.floatChannelData?[0] else { return nil }
    out.frameLength = AVAudioFrameCount(count)
    sound.withUnsafeBytes { bytes in for i in 0..<count { to[i] = Float(bytes.loadUnaligned(fromByteOffset: i * 2, as: Int16.self)) / 32768 } }
    return out
  }
}
