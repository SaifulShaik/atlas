import Foundation

/// Used by tests/server/mac-line.test.ts: the real line of the Mac app with a store that only remembers.
/// It starts with the access given as its second argument, and never comes near the reminders of the Mac.
final class Memory: ReminderStore {
  var access: String
  var lists: [String: [String: (wish: Wish, done: Bool)]] = [:]

  init(access: String) { self.access = access }

  func askForAccess(_ done: @escaping () -> Void) {
    access = "yes"
    done()
  }

  func read(list: String, workspace: String) throws -> (kept: [Kept], account: String?) {
    let mine = (lists[list] ?? [:]).filter { $0.key.hasPrefix(workspace) }
    // Read back from the marks, as from real notes. One with a title that ends in "(done)" counts as ticked.
    return (mine.values.compactMap { entry in Mark.read("\(entry.wish.note)\n\(Mark.of(entry.wish.key))").map { Kept(key: $0, done: entry.wish.title.hasSuffix("(done)")) } }, "iCloud")
  }

  func write(list: String, workspace: String, put: [Wish], remove: [String]) throws {
    if put.contains(where: { $0.title == "Fail" }) { throw Trouble.said("No room.") }
    for key in remove { lists[list]?[key] = nil }
    for wish in put { lists[list, default: [:]][wish.key] = (wish, false) }
    let all = (lists[list] ?? [:]).values.map { "\($0.wish.title) @ \($0.wish.at.day!)/\($0.wish.at.month!) \($0.wish.at.hour!):\($0.wish.at.minute!)" }.sorted()
    FileHandle.standardError.write(Data("\(list): \(all.joined(separator: " | "))\n".utf8))
  }
}

let line = Line(secret: CommandLine.arguments[1], store: Memory(access: CommandLine.arguments[2]), follow: { on in if on { line.tell("network") } }, send: { FileHandle.standardOutput.write($0) })
var lines = Lines()
while true {
  let data = FileHandle.standardInput.availableData
  if data.isEmpty { break }
  for text in lines.add(data) where !line.hear(text) { FileHandle.standardError.write(Data("not for me\n".utf8)) }
}
