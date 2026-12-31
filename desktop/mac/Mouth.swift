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
  /// Sentences whose sound has not come yet, and whether the next piece of sound is the first of one.
  private var toBegin: [String] = []
  private var isNew = true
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
    let first = AVSpeechUtterance(string: "Hi")
    first.voice = SpeakingMouth.chosen()
    synthesizer.write(first) { _ in }
  }

  /// Something is said, or about to be.
  var isBusy: Bool { waiting > 0 }

  func say(_ text: String) {
    guard let human = SpeakingMouth.human else { return sayPlainly(text) }
    waiting += 1
    toBegin.append(text)
    let now = round
    HumanVoice.shared.say(text, human) { [weak self] piece, hasFailed in
      guard let self, now == self.round else { return }
      // Better another voice than none.
      if hasFailed { self.sayPlainly(text) }
      self.take(piece, now)
    }
  }

  /// With a voice of macOS.
  private func sayPlainly(_ text: String) {
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = SpeakingMouth.chosen()
    utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 1.05
    waiting += 1
    toBegin.append(text)
    let now = round
    synthesizer.write(utterance) { [weak self] buffer in
      guard let piece = buffer as? AVAudioPCMBuffer else { return }
      // The buffer is used again by macOS, so the sound keeps one of its own.
      let copy = piece.frameLength > 0 ? SpeakingMouth.floats(piece) : nil
      DispatchQueue.main.async { self?.take(copy, now) }
    }
  }

  /// An empty piece is the end of a sentence.
  private func take(_ piece: AVAudioPCMBuffer?, _ from: Int) {
    guard from == round else { return }
    let begins = isNew && !toBegin.isEmpty ? toBegin.removeFirst() : nil
    isNew = piece == nil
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
    (toBegin, playing, isNew) = ([], [], true)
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
