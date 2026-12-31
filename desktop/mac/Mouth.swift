import AVFoundation

/// Says sentences with a voice of this Mac, one after the other.
final class SpeakingMouth: Mouth {
  var onDone: (() -> Void)?
  var onLevel: ((Float) -> Void)?
  var onSaying: ((String) -> Void)?
  private let sound: Sound
  private let synthesizer = AVSpeechSynthesizer()
  /// Pieces that are not played yet, and sentences that are not made yet.
  private var waiting = 0
  /// Goes up when it is hushed, so that pieces of the sentence before are left out.
  private var round = 0
  /// Sentences for a voice of macOS that wait for their turn, and which one is being made.
  private var toMake: [String] = []
  private var making: Int?
  private var made = 0
  /// What is in the loudspeaker or waits in front of it. A sentence stands at its first piece.
  private var playing: [String?] = []
  private static let key = "Voice"

  init(sound: Sound) {
    self.sound = sound
    sound.onPlayed = { [weak self] in self?.onLevel?($0) }
  }

  /// macOS takes most of a second for its first sentence. So one is made while the microphone opens, and nobody hears it.
  func warm() {
    if SpeakingMouth.human != nil, HumanVoice.shared.warm() { return }
    guard making == nil else { return }
    make("Hi") { _ in }
  }

  /// Something is said, or about to be.
  var isBusy: Bool { waiting > 0 }

  func say(_ text: String) {
    guard let human = SpeakingMouth.human else { return sayPlainly(text) }
    waiting += 1
    let now = round
    var begins: String? = text
    HumanVoice.shared.say(text, human) { [weak self] piece, hasFailed in
      guard let self, now == self.round else { return }
      // Better another voice than none.
      if hasFailed { self.sayPlainly(text) }
      self.take(piece, now, begins)
      if piece != nil { begins = nil }
    }
  }

  /// With a voice of macOS. One sentence after the other: macOS loses some and mixes up others when it gets several at once.
  private func sayPlainly(_ text: String) {
    waiting += 1
    toMake.append(text)
    makeNext()
  }

  private func makeNext() {
    guard making == nil, !toMake.isEmpty else { return }
    let text = toMake.removeFirst()
    let now = round
    var begins: String? = text
    make(text) { [weak self] piece in
      self?.take(piece, now, begins)
      if piece != nil { begins = nil }
    }
  }

  /// Gives the pieces of a sentence, and nil at its end, on the main queue.
  private func make(_ text: String, _ take: @escaping (AVAudioPCMBuffer?) -> Void) {
    made += 1
    let mine = made
    making = mine
    var heard = 0
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = SpeakingMouth.chosen()
    utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 1.05
    let finish = { [weak self] in
      guard let self, self.making == mine else { return }
      self.making = nil
      take(nil)
      self.makeNext()
    }
    synthesizer.write(utterance) { [weak self] buffer in
      guard let piece = buffer as? AVAudioPCMBuffer else { return }
      // The buffer is used again by macOS, so the sound keeps one of its own.
      let isEnd = piece.frameLength == 0
      let copy = isEnd ? nil : SpeakingMouth.floats(piece)
      DispatchQueue.main.async {
        guard self?.making == mine else { return }
        heard += 1
        if isEnd { finish() } else if let copy { take(copy) }
      }
    }
    // A voice that never answers must not keep all the others waiting.
    func look(_ before: Int) {
      DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
        guard self?.making == mine else { return }
        if heard == before { finish() } else { look(heard) }
      }
    }
    look(0)
  }

  /// An empty piece is the end of a sentence. The first piece of one brings its words.
  private func take(_ piece: AVAudioPCMBuffer?, _ from: Int, _ begins: String?) {
    guard from == round else { return }
    guard let piece else { return finishOne(from) }
    waiting += 1
    playing.append(begins)
    if playing.count == 1, let begins { onSaying?(begins) }
    sound.play(piece) { [weak self] in
      guard let self, from == self.round else { return }
      if !self.playing.isEmpty { self.playing.removeFirst() }
      if let next = self.playing.first, let next { self.onSaying?(next) }
      self.finishOne(from)
    }
  }

  private func finishOne(_ from: Int) {
    waiting -= 1
    if waiting <= 0 {
      waiting = 0
      sound.restSpeakers()
      onDone?()
    }
  }

  func hush() {
    round += 1
    waiting = 0
    (playing, toMake, making) = ([], [], nil)
    synthesizer.stopSpeaking(at: .immediate)
    HumanVoice.shared.hush()
    sound.hush()
    sound.restSpeakers()
  }

  private static func floats(_ piece: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    guard let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: piece.format.sampleRate, channels: 1, interleaved: false),
      let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: piece.frameLength), let to = out.floatChannelData?[0] else { return nil }
    out.frameLength = piece.frameLength
    let count = Int(piece.frameLength)
    if let from = piece.floatChannelData?[0] {
      to.update(from: from, count: count)
    } else if let from = piece.int16ChannelData?[0] {
      for i in 0..<count { to[i] = Float(from[i]) / 32768 }
    } else if let from = piece.int32ChannelData?[0] {
      for i in 0..<count { to[i] = Float(from[i]) / 2_147_483_648 }
    } else { return nil }
    return out
  }

  // MARK: Voices

  /// Voices for the language of this Mac, the best ones first. Voices made for fun are left out.
  static func voices() -> [AVSpeechSynthesisVoice] {
    let own = Locale.current
    let language = own.language.languageCode?.identifier ?? "en"
    func rank(_ voice: AVSpeechSynthesisVoice) -> Int { voice.quality.rawValue * 10 + (voice.language == own.identifier(.bcp47) ? 2 : voice.language == "en-US" ? 1 : 0) }
    return AVSpeechSynthesisVoice.speechVoices()
      .filter { voice in
        guard voice.language.hasPrefix(language) else { return false }
        if #available(macOS 14, *) { return voice.voiceTraits.isDisjoint(with: [.isNoveltyVoice, .isPersonalVoice]) }
        return true
      }
      // The small voices of long ago sound like a robot.
      .filter { !$0.identifier.hasPrefix("com.apple.eloquence") && !$0.identifier.hasPrefix("com.apple.speech.synthesis") }
      .sorted { (rank($0), $1.name) > (rank($1), $0.name) }
  }

  /// The human voice somebody chose, if it is on this Mac.
  static var human: String? {
    guard let id = UserDefaults.standard.string(forKey: key), id.hasPrefix(HumanVoice.prefix), HumanVoice.shared.isThere else { return nil }
    return id
  }

  static func chosen() -> AVSpeechSynthesisVoice? {
    if let id = UserDefaults.standard.string(forKey: key), let voice = AVSpeechSynthesisVoice(identifier: id) { return voice }
    return voices().first
  }

  static func choose(_ id: String) -> Bool {
    guard voices().contains(where: { $0.identifier == id }) || (HumanVoice.shared.isThere && HumanVoice.voices.contains { $0.id == id }) else { return false }
    UserDefaults.standard.set(id, forKey: key)
    return true
  }
}
