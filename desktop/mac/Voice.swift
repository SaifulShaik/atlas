import Foundation

/// What comes out of an ear. The words are always all of the turn so far.
enum Heard {
  case words(String)
  /// How loud it is, in decibels below the loudest.
  case level(Float)
  case failed(String)
}

/// Turns sound into words on this Mac. The real one is in Ear.swift, and checks use one that hears what they tell it.
protocol Ear: AnyObject {
  var onHeard: ((Heard) -> Void)? { get set }
  /// Opens the microphone. Answers with what went wrong, or nil.
  func start(hints: [String], _ done: @escaping (String?) -> Void)
  /// Closes the microphone. Nothing is heard after this.
  func stop()
  /// Ends the turn and answers with all its words. What comes later belongs to the next turn.
  func endTurn(_ done: @escaping (String) -> Void)
}

/// Says sentences one after the other. The real one is in Mouth.swift.
protocol Mouth: AnyObject {
  /// Everything was said.
  var onDone: (() -> Void)? { get set }
  var onLevel: ((Float) -> Void)? { get set }
  /// A sentence can be heard from now on. The page shows what it is about.
  var onSaying: ((String) -> Void)? { get set }
  func say(_ text: String)
  func hush()
}

/// For a macOS that cannot turn speech into words by itself.
final class DeafEar: Ear {
  var onHeard: ((Heard) -> Void)?
  func start(hints: [String], _ done: @escaping (String?) -> Void) { done("Talking out loud needs macOS 26 or newer.") }
  func stop() {}
  func endTurn(_ done: @escaping (String) -> Void) { done("") }
}

/// Knows a voice from the hum of a room. The room is what stays, so it is learned while listening.
struct Gate {
  private(set) var floor: Float = -50
  /// So much louder than the room is somebody talking.
  var step: Float = 7
  var quietest: Float = -58

  /// `time` is how long this level lasted, in seconds.
  mutating func isLoud(_ level: Float, for time: Float) -> Bool {
    let level = level.isFinite ? max(level, -90) : -90
    // Down at once, up slowly. A long sentence is not a loud room.
    floor = level < floor ? level + (floor - level) * 0.5 : min(floor + 1.5 * time, level)
    return level > max(floor + step, quietest)
  }
}

/// A conversation by voice: whose turn it is, when a turn is over, and when to close the microphone.
/// The page decides what to say. Everything here runs on the main queue.
final class Voice {
  enum State: String { case resting, starting, listening, thinking, speaking }

  /// In seconds.
  struct Times {
    /// So long somebody is quiet when they are done.
    var pause = 0.75
    /// After "and" or "um" there is usually more.
    var longPause = 1.7
    /// The words come a little later than the sound.
    var settle = 0.3
    /// In a loud room only the words tell.
    var stuck = 2.2
    var silence = 60.0
    /// A page that never answers does not keep the microphone open.
    var patience = 90.0
    static let usual = Times()
    func times(_ factor: Double) -> Times {
      Times(pause: pause * factor, longPause: longPause * factor, settle: settle * factor, stuck: stuck * factor, silence: silence * factor, patience: patience * factor)
    }
  }

  private(set) var state: State = .resting { didSet { if state != oldValue { tell(["kind": "state", "state": state.rawValue]) } } }
  private let makeEar: () -> Ear
  private let mouth: Mouth
  private let times: Times
  /// Sends news to the page.
  private let tell: ([String: Any]) -> Void
  private var ear: Ear?
  private var gate = Gate()
  private var text = ""
  /// What was said lately. The microphone may hear it again.
  private var spoken: [String] = []
  /// Sentences that came before the microphone was open.
  private var early: [String] = []
  /// The page has said everything it wanted to say.
  private var isComplete = true
  private var lastLoud = Date.distantPast
  private var lastWord = Date.distantPast
  private var lastLevel = Date.distantPast
  private var isEnding = false
  /// The ear holds words that Atlas said itself.
  private var hasEcho = false
  private var timer: DispatchWorkItem?
  /// Goes up with every conversation, so that late news of an old one is left alone.
  private var round = 0

  init(makeEar: @escaping () -> Ear, mouth: Mouth, times: Times = .usual, tell: @escaping ([String: Any]) -> Void) {
    self.makeEar = makeEar
    self.mouth = mouth
    self.times = times
    self.tell = tell
    mouth.onDone = { [weak self] in self?.wasSaid() }
    mouth.onSaying = { [weak self] text in if self?.state == .speaking { self?.tell(["kind": "saying", "text": text]) } }
    mouth.onLevel = { [weak self] level in if self?.state == .speaking { self?.show(level) } }
  }

  // MARK: What the page wants

  /// `hints` are names that are hard to hear, such as those of areas and steps. They stay on this Mac.
  func begin(hints: [String], _ done: @escaping (String?) -> Void) {
    guard state == .resting else { return done(nil) }
    round += 1
    let now = round
    let ear = makeEar()
    self.ear = ear
    (text, spoken, early, gate, isComplete, isEnding, hasEcho) = ("", [], [], Gate(), true, false, false)
    state = .starting
    ear.onHeard = { [weak self] in if self?.round == now { self?.hear($0) } }
    ear.start(hints: hints) { [weak self] problem in
      guard let self, self.round == now, self.state != .resting else { return done(nil) }
      if let problem { self.end(nil); return done(problem) }
      let early = self.early
      self.early = []
      self.listen()
      let wasComplete = self.isComplete
      early.forEach(self.say)
      if !early.isEmpty { self.isComplete = wasComplete }
      done(nil)
    }
  }

  func end(_ why: String? = "asked") {
    guard state != .resting else { return }
    round += 1
    timer?.cancel()
    ear?.onHeard = nil
    ear?.stop()
    ear = nil
    mouth.hush()
    state = .resting
    if let why { tell(["kind": "ended", "why": why]) }
  }

  /// Another sentence of the answer.
  func say(_ sentence: String) {
    guard state != .resting else { return }
    if state == .starting { isComplete = false; return early.append(sentence) }
    spoken = Array((spoken + [sentence]).suffix(12))
    isComplete = false
    timer?.cancel()
    state = .speaking
    mouth.say(sentence)
  }

  /// Stops talking. The page does this when an answer is interrupted.
  func hush() {
    guard state != .resting else { return }
    early = []
    mouth.hush()
    if state == .speaking { think() }
  }

  /// The answer is complete. After the last word it is the person's turn.
  func rest() {
    guard state != .resting else { return }
    isComplete = true
    if state == .thinking { listen() }
  }

  // MARK: Turns

  private func listen() {
    state = .listening
    if hasEcho { forgetEcho() }
    if text.isEmpty { wait(times.silence) { [weak self] in self?.end("silence") } } else { check() }
  }

  /// Its own words are not the beginning of the next turn.
  private func forgetEcho() {
    hasEcho = false
    isEnding = true
    let now = round
    ear?.endTurn { [weak self] _ in if self?.round == now { self?.isEnding = false } }
  }

  private func think() {
    state = .thinking
    isComplete = false
    wait(times.patience) { [weak self] in self?.end("patience") }
  }

  private func wasSaid() {
    guard state == .speaking else { return }
    if isComplete { listen() } else { think() }
  }

  private func wait(_ time: Double, _ then: @escaping () -> Void) {
    timer?.cancel()
    let item = DispatchWorkItem(block: then)
    timer = item
    DispatchQueue.main.asyncAfter(deadline: .now() + time, execute: item)
  }

  private func hear(_ heard: Heard) {
    switch heard {
    case .failed(let words):
      tell(["kind": "problem", "text": words])
      end("problem")
    case .level(let level):
      let now = Date()
      if gate.isLoud(level, for: Float(min(0.5, now.timeIntervalSince(lastLevel)))) { lastLoud = now }
      lastLevel = now
      if state == .listening { show(level) }
    case .words(let words):
      guard words != text, !isEnding, state != .starting else { return }
      if state == .speaking || state == .thinking {
        guard Voice.isCutting(words, spoken: spoken) else { hasEcho = true; return }
        hasEcho = false
        mouth.hush()
        tell(["kind": "cut"])
        isComplete = true
      } else if !spoken.isEmpty, Voice.isEcho(words, of: spoken) {
        // The end of its own last sentence.
        return forgetEcho()
      }
      text = words
      lastWord = Date()
      tell(["kind": "words", "text": words])
      state = .listening
      check()
    }
  }

  /// Looks whether the turn is over, and if not, when to look again.
  private func check() {
    let now = Date()
    let pause = Voice.isUnfinished(text) ? times.longPause : times.pause
    let quiet = min(max(lastLoud.addingTimeInterval(pause), lastWord.addingTimeInterval(times.settle)), lastWord.addingTimeInterval(times.stuck))
    // Nothing loud was ever heard, such as with a very low voice.
    let over = lastLoud < lastWord.addingTimeInterval(-times.stuck) ? lastWord.addingTimeInterval(pause) : quiet
    if over <= now { return endTurn() }
    wait(over.timeIntervalSince(now) + 0.01) { [weak self] in self?.check() }
  }

  private func endTurn() {
    guard !isEnding, let ear else { return }
    isEnding = true
    let (now, last) = (round, text)
    think()
    ear.endTurn { [weak self] words in
      guard let self, self.round == now else { return }
      self.isEnding = false
      self.text = ""
      self.spoken = []
      let said = words.trimmingCharacters(in: .whitespacesAndNewlines)
      self.tell(["kind": "turn", "text": said.isEmpty ? last : said])
    }
  }

  private var shown = Date.distantPast
  private func show(_ level: Float) {
    let now = Date()
    guard now.timeIntervalSince(shown) >= 0.095 else { return }
    shown = now
    tell(["kind": "level", "level": Double(min(1, max(0, (level + 50) / 40)))])
  }

  // MARK: Words

  static func words(_ text: String) -> [String] {
    text.lowercased().replacingOccurrences(of: "’", with: "'").split { !($0.isLetter || $0.isNumber || $0 == "'") }.map(String.init)
  }

  /// After these there is usually more.
  static func isUnfinished(_ text: String) -> Bool {
    guard let last = words(text).last else { return false }
    return ["and", "but", "or", "so", "um", "uh", "er", "because", "to", "the", "a", "an", "my", "with", "at", "for", "then", "also", "of", "in", "on", "i"].contains(last)
  }

  /// Most of the words are the ones that were just said.
  static func isEcho(_ heard: String, of spoken: [String]) -> Bool {
    let said = Set(spoken.flatMap(words))
    let heard = words(heard)
    return !heard.isEmpty && Double(heard.filter(said.contains).count) >= Double(heard.count) * 0.7
  }

  /// One word can be a cough or a chair. Two are somebody talking, and so are "stop" and "bye".
  static func isCutting(_ heard: String, spoken: [String]) -> Bool {
    let heardWords = words(heard)
    if !Set(heardWords).isDisjoint(with: ["stop", "wait", "atlas", "bye", "goodbye", "mute"]) && !isEcho(heard, of: spoken) { return true }
    return heardWords.count >= 2 && !isEcho(heard, of: spoken)
  }
}

/// What a page may ask for. Everything else is refused.
enum Order: Equatable {
  case status, voices, allow, download, getVoice, end, hush, rest, sample
  case begin(hints: [String])
  case say(String)
  case choose(voice: String)
  /// Whether to wait for "Hey Atlas" from now on.
  case wake(Bool)
  /// Whether to do that only while the Mac is plugged in.
  case onlyPlugged(Bool)
  /// Shows what it hears, without starting anything.
  case tryWake(Bool)
  /// These words were a "Hey Atlas".
  case learn(String)
  case forget

  static let mostHints = 100

  static func read(_ body: Any) -> Order? {
    guard let body = body as? [String: Any], let name = body["do"] as? String else { return nil }
    switch name {
    case "status": return .status
    case "voices": return .voices
    case "allow": return .allow
    case "download": return .download
    case "getVoice": return .getVoice
    case "end": return .end
    case "hush": return .hush
    case "rest": return .rest
    case "sample": return .sample
    case "begin":
      let hints = (body["hints"] as? [Any] ?? []).prefix(mostHints).compactMap { line($0, 60) }
      return .begin(hints: hints)
    case "say": return line(body["text"], 1000).map { .say($0) }
    case "wake": return (body["on"] as? Bool).map { .wake($0) }
    case "onlyPlugged": return (body["on"] as? Bool).map { .onlyPlugged($0) }
    case "tryWake": return (body["on"] as? Bool).map { .tryWake($0) }
    case "learn": return line(body["text"], 100).map { .learn($0) }
    case "forget": return .forget
    case "choose": return line(body["voice"], 200).map { .choose(voice: $0) }
    default: return nil
    }
  }

  /// One line of plain words, and not too long.
  private static func line(_ value: Any?, _ most: Int) -> String? {
    guard let text = value as? String, text.count <= most else { return nil }
    let clean = String(text.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) || CharacterSet.newlines.contains($0) ? " " : Character($0) }).trimmingCharacters(in: .whitespaces)
    return clean.isEmpty ? nil : clean
  }
}
