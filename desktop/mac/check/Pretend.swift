import Foundation

/// Stand-ins for checks. They open no microphone and make no sound.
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
  var onSaying: ((String) -> Void)?
  func say(_ text: String) { print("says \(text)") }
  func hush() { print("hush") }
}
