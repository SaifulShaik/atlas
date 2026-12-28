import Foundation

/// Used by tests/server/mac-voice.test.ts: the real turns of a conversation with an ear and a mouth that only pretend.
/// It reads one order a line, such as "hear open my calendar", and writes all news for the page. No microphone, no sound.
final class PretendEar: Ear {
  static var last: PretendEar?
  static var problem: String?
  var onHeard: ((Heard) -> Void)?
  var text = ""
  func start(hints: [String], _ done: @escaping (String?) -> Void) {
    PretendEar.last = self
    print("open \(hints.joined(separator: ","))")
    DispatchQueue.main.async { done(PretendEar.problem) }
  }
  func stop() { print("closed") }
  func endTurn(_ done: @escaping (String) -> Void) {
    let said = text
    text = ""
    DispatchQueue.main.async { done(said) }
  }
}

final class PretendMouth: Mouth {
  var onDone: (() -> Void)?
  var onLevel: ((Float) -> Void)?
  func say(_ text: String) { print("says \(text)") }
  func hush() { print("hush") }
}

setvbuf(stdout, nil, _IOLBF, 0)
let mouth = PretendMouth()
let voice = Voice(makeEar: PretendEar.init, mouth: mouth, times: Voice.Times.usual.times(Double(CommandLine.arguments[1])!), tell: { news in
  print(String(decoding: try! JSONSerialization.data(withJSONObject: news, options: .sortedKeys), as: UTF8.self))
})

func obey(_ line: String) {
  let parts = line.split(separator: " ", maxSplits: 1).map(String.init)
  let rest = parts.count > 1 ? parts[1] : ""
  switch parts[0] {
  case "begin": voice.begin(hints: rest.isEmpty ? [] : [rest]) { print("begun \($0 ?? "")") }
  case "deaf": PretendEar.problem = rest
  case "hear":
    PretendEar.last?.text = rest
    PretendEar.last?.onHeard?(.words(rest))
  case "forgot": print(PretendEar.last?.text.isEmpty == true ? "ear is empty" : "ear is full")
  case "level": PretendEar.last?.onHeard?(.level(Float(rest)!))
  case "break": PretendEar.last?.onHeard?(.failed(rest))
  case "said": mouth.onDone?()
  case "say": voice.say(rest)
  case "rest": voice.rest()
  case "hush": voice.hush()
  case "end": voice.end()
  case "order": print(Order.read((try? JSONSerialization.jsonObject(with: Data(rest.utf8), options: .fragmentsAllowed)) ?? "").map { "\($0)" } ?? "refused")
  default: print("what?")
  }
}

var lines = Lines()
FileHandle.standardInput.readabilityHandler = { handle in
  let data = handle.availableData
  if data.isEmpty { exit(0) }
  DispatchQueue.main.async { lines.add(data).forEach(obey) }
}
RunLoop.main.run()
