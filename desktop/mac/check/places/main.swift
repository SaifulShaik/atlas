import Foundation

// Used by tests/server/mac-windows.test.ts: where windows would go on screens that nobody has. One question a line.
struct Question: Decodable {
  struct Screen: Decodable { let x, y, w, h: CGFloat; let own: Bool }
  let screens: [Screen]
  let home: Int
}

let folders = CommandLine.arguments.count > 1 ? [CommandLine.arguments[1]] : []
while let line = readLine() {
  let parts = line.split(separator: "\t").map(String.init)
  let order = WindowOrder.read((try? JSONSerialization.jsonObject(with: Data(parts[0].utf8), options: .fragmentsAllowed)) ?? "")
  switch order {
  case .open(let wishes, _)?:
    guard parts.count > 1, let question = try? JSONDecoder().decode(Question.self, from: Data(parts[1].utf8)) else { print("fine"); continue }
    let displays = question.screens.map { Display(area: CGRect(x: $0.x, y: $0.y, width: $0.w, height: $0.h), isOwn: $0.own) }
    let found = Places.find(wishes, on: displays, home: question.home, remembered: { $0 == "/remembered" ? CGRect(x: 100, y: 100, width: 500, height: 400) : nil })
    print((found.isMissing ? ["missing"] : []).joined() + found.places.map { " \($0.path)\($0.isMain ? "*" : "") \(Int($0.frame.minX)),\(Int($0.frame.minY)) \(Int($0.frame.width))x\(Int($0.frame.height))" }.joined(separator: " |"))
  case .launch(let name)?: print(Apps.named(name, in: folders).map { "opens \($0.name)" } ?? "no app")
  case .some: print("fine")
  case nil: print("refused")
  }
}
