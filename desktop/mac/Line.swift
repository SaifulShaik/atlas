import Foundation

/// A reminder the server wishes for.
struct Wish {
  let key: String
  let title: String
  let note: String
  let at: DateComponents
}

/// One that is in the list.
struct Kept {
  let key: String
  let done: Bool
}

enum Trouble: LocalizedError {
  case said(String)
  var errorDescription: String? { if case .said(let words) = self { return words } else { return nil } }
}

/// Where reminders go. The real one is in Reminders.swift, and checks use one that only remembers.
protocol ReminderStore: AnyObject {
  /// "yes", "no" or "unasked". Asks nobody.
  var access: String { get }
  /// Lets macOS ask the person. It does that once, and answers by itself after that.
  func askForAccess(_ done: @escaping () -> Void)
  /// Only reminders that Atlas made for this workspace, and the name of the account they are in.
  func read(list: String, workspace: String) throws -> (kept: [Kept], account: String?)
  func write(list: String, workspace: String, put: [Wish], remove: [String]) throws
}

/// The last line in the note of each reminder that Atlas made. Without it Atlas does not touch a reminder.
enum Mark {
  static func of(_ key: String) -> String { "atlas:\(key)" }

  static func read(_ note: String?) -> String? {
    guard let last = note?.split(whereSeparator: \.isNewline).last, last.hasPrefix("atlas:") else { return nil }
    let key = String(last.dropFirst(6))
    return isKey(key) ? key : nil
  }

  static func isWorkspace(_ text: String) -> Bool { matches(text, "[0-9a-f]{16}") }
  static func isKey(_ text: String) -> Bool { matches(text, "[0-9a-f]{16}\\.[0-9a-f]{24}") }
  static func matches(_ text: String, _ pattern: String) -> Bool { text.range(of: "\\A(?:\(pattern))\\z", options: .regularExpression) != nil }
}

/// Answers the questions of the server that this app has started. They come with everything else the server prints,
/// marked with the secret of this start. No page takes part in this, and everything that comes in is checked again here.
final class Line {
  static let lists = ["business", "personal"]
  static let most = 5000

  let secret: String
  private let store: ReminderStore
  private let send: (Data) -> Void
  private let follow: (Bool) -> Void
  /// Reminders can take a moment, and the window should not wait for them.
  private let queue = DispatchQueue(label: "atlas.line")

  /// `follow` starts and stops watching the network.
  init(secret: String = Line.newSecret(), store: ReminderStore, follow: @escaping (Bool) -> Void = { _ in }, send: @escaping (Data) -> Void) {
    self.secret = secret
    self.store = store
    self.follow = follow
    self.send = send
  }

  static func newSecret() -> String {
    var chance = SystemRandomNumberGenerator()
    return (0..<4).map { _ in String(format: "%016llx", chance.next() as UInt64) }.joined()
  }

  /// Returns false for everything the server prints for people.
  func hear(_ line: String) -> Bool {
    guard line.hasPrefix("\(secret) ") else { return false }
    guard let body = try? JSONSerialization.jsonObject(with: Data(line.dropFirst(secret.count + 1).utf8)) as? [String: Any], let id = body["id"] as? Int, let ask = body["ask"] as? String else { return true }
    queue.async {
      do {
        try self.answer(ask, body) { self.say(["id": id, "value": $0]) }
      } catch {
        self.say(["id": id, "error": error.localizedDescription])
      }
    }
    return true
  }

  func tell(_ news: String) { queue.async { self.say(["news": news]) } }

  private func answer(_ ask: String, _ body: [String: Any], _ done: @escaping ([String: Any]) -> Void) throws {
    switch ask {
    case "reminders.access":
      guard body["prompt"] as? Bool == true, store.access == "unasked" else { return done(["access": store.access]) }
      store.askForAccess { done(["access": self.store.access]) }
    case "reminders.read":
      let (list, workspace) = try place(body)
      let (kept, account) = try store.read(list: list, workspace: workspace)
      done(["items": kept.map { ["key": $0.key, "done": $0.done] as [String: Any] }, "account": account ?? NSNull()])
    case "reminders.write":
      let (list, workspace) = try place(body)
      let remove = body["remove"] as? [String] ?? []
      let put = try (body["put"] as? [[String: Any]] ?? []).map(wish)
      guard put.count + remove.count <= Line.most, (put.map(\.key) + remove).allSatisfy({ Mark.isKey($0) && $0.hasPrefix("\(workspace).") }) else { throw Trouble.said("These are not reminders of this workspace.") }
      try store.write(list: list, workspace: workspace, put: put, remove: remove)
      done([:])
    case "network.follow":
      follow(body["on"] as? Bool == true)
      done([:])
    default:
      throw Trouble.said("This version of the app does not know that.")
    }
  }

  private func place(_ body: [String: Any]) throws -> (String, String) {
    guard store.access == "yes" else { throw Trouble.said("macOS does not let Atlas use Reminders.") }
    guard let list = body["list"] as? String, Line.lists.contains(list), let workspace = body["workspace"] as? String, Mark.isWorkspace(workspace) else { throw Trouble.said("That is not a list of Atlas.") }
    return (list, workspace)
  }

  /// Names come from notes, so they are only ever text: one line, not too long, without signs that nobody sees.
  private func wish(_ body: [String: Any]) throws -> Wish {
    guard let key = body["key"] as? String, let title = Line.clean(body["title"]), !title.isEmpty, let at = Line.moment(body["at"] as? String ?? "") else { throw Trouble.said("A reminder has no name or no day.") }
    return Wish(key: key, title: title, note: Line.clean(body["note"]) ?? "", at: at)
  }

  static func clean(_ value: Any?) -> String? {
    guard let text = value as? String else { return nil }
    let kept = text.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) || CharacterSet.newlines.contains($0) ? " " : String($0) }.joined()
    return String(kept.prefix(300)).trimmingCharacters(in: .whitespaces)
  }

  /// "2026-03-04T09:00", in the time of wherever the phone is.
  static func moment(_ text: String) -> DateComponents? {
    guard Mark.matches(text, "[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}") else { return nil }
    let parts = text.split { !$0.isNumber }.compactMap { Int($0) }
    var at = DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts[3], minute: parts[4])
    at.calendar = Calendar(identifier: .gregorian)
    return at.isValidDate ? at : nil
  }

  private func say(_ answer: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: answer) else { return }
    data.append(0x0A)
    send(data)
  }
}

/// Cuts what comes through a pipe into lines. A letter can arrive in two pieces.
struct Lines {
  private var rest = Data()

  mutating func add(_ data: Data) -> [String] {
    rest.append(data)
    var lines: [String] = []
    while let end = rest.firstIndex(of: 0x0A) {
      lines.append(String(decoding: rest[rest.startIndex..<end], as: UTF8.self))
      rest = Data(rest[rest.index(after: end)...])
    }
    return lines
  }
}
