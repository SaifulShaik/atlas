import AVFoundation

/// The one way sound goes in and out during a conversation. What Atlas says and what it hears pass the same place,
/// so that macOS can take its own voice out of what the microphone hears.
final class Sound {
  private var engine: AVAudioEngine?
  private var player: AVAudioPlayerNode?
  private var watch: NSObjectProtocol?
  private(set) var isListening = false
  /// How loud Atlas is right now, while it speaks.
  var onPlayed: ((Float) -> Void)?

  /// Opens the microphone. `take` gets a piece about ten times a second, on a queue of its own.
  func listen(_ take: @escaping (AVAudioPCMBuffer) -> Void, onLost: @escaping () -> Void) throws {
    stop()
    let engine = AVAudioEngine()
    let input = engine.inputNode
    try input.setVoiceProcessingEnabled(true)
    if #available(macOS 14, *) {
      // Music in another app gets no quieter than it has to.
      input.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: true, duckingLevel: .min)
    }
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw Trouble.said("There is no microphone.") }
    // Voice processing can give several channels. The first one is the voice.
    let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: format.sampleRate, channels: 1, interleaved: false)!
    input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 10), format: format) { buffer, _ in
      if let one = Sound.firstChannel(of: buffer, as: mono) { take(one) }
    }
    self.engine = engine
    addPlayer(to: engine)
    // Another microphone or headphones. The engine has stopped by itself then.
    watch = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
      guard let self, self.isListening, self.engine?.isRunning != true else { return }
      onLost()
    }
    engine.prepare()
    do { try engine.start() } catch {
      stop()
      throw error
    }
    isListening = true
  }

  private static func firstChannel(of buffer: AVAudioPCMBuffer, as format: AVAudioFormat) -> AVAudioPCMBuffer? {
    guard let from = buffer.floatChannelData, let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: buffer.frameLength), let to = out.floatChannelData else { return nil }
    out.frameLength = buffer.frameLength
    to[0].update(from: from[0], count: Int(buffer.frameLength))
    return out
  }

  private func addPlayer(to engine: AVAudioEngine) {
    let player = AVAudioPlayerNode()
    engine.attach(player)
    player.installTap(onBus: 0, bufferSize: 2400, format: nil) { [weak self, weak player] buffer, _ in
      let level = Loudness.of(buffer)
      DispatchQueue.main.async { if player?.isPlaying == true { self?.onPlayed?(level) } }
    }
    self.player = player
  }

  /// Plays a piece of speech. Without a conversation this opens the speakers only, never the microphone.
  func play(_ buffer: AVAudioPCMBuffer, _ done: @escaping () -> Void) {
    if engine == nil {
      let engine = AVAudioEngine()
      self.engine = engine
      addPlayer(to: engine)
    }
    guard let engine, let player else { return done() }
    // Voices differ in their rate. One that is played at the rate of another sounds wrong.
    if !engine.outputConnectionPoints(for: player, outputBus: 0).isEmpty, player.outputFormat(forBus: 0).sampleRate != buffer.format.sampleRate {
      player.stop()
      engine.disconnectNodeOutput(player)
    }
    if engine.outputConnectionPoints(for: player, outputBus: 0).isEmpty { engine.connect(player, to: engine.mainMixerNode, format: buffer.format) }
    if !engine.isRunning { try? engine.start() }
    guard engine.isRunning else { return done() }
    player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { _ in DispatchQueue.main.async(execute: done) }
    if !player.isPlaying { player.play() }
  }

  /// Ends what is playing. The microphone stays as it is.
  func hush() { player?.stop() }

  /// Closes the microphone and the speakers.
  func stop() {
    isListening = false
    if let watch { NotificationCenter.default.removeObserver(watch) }
    watch = nil
    player?.stop()
    if let engine {
      if engine.isRunning { engine.stop() }
    }
    engine = nil
    player = nil
  }

  /// Rests when only the speakers were open.
  func restSpeakers() { if !isListening { stop() } }
}
