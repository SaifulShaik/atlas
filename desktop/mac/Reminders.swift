import EventKit

/// The Reminders app of this Mac. iCloud brings the lists to the iPhone.
///
/// Atlas has two lists of its own and works only in them. In there it touches only reminders with its mark, because
/// people may add their own. It never deletes a list, and never changes a reminder that was ticked.
final class Reminders: ReminderStore {
  private static let names = ["business": "Atlas", "personal": "Atlas Personal"]
  /// Made at the first real use: opening the store is not free, and most people never switch this on.
  private lazy var store = EKEventStore()

  var access: String {
    let status = EKEventStore.authorizationStatus(for: .reminder)
    if #available(macOS 14, *) { if status == .fullAccess { return "yes" } } else if status == .authorized { return "yes" }
    return status == .notDetermined ? "unasked" : "no"
  }

  func askForAccess(_ done: @escaping () -> Void) {
    let store = store
    // What it knew without permission was empty.
    let answered: (Bool, Error?) -> Void = { _, _ in store.reset(); done() }
    if #available(macOS 14, *) { store.requestFullAccessToReminders(completion: answered) } else { store.requestAccess(to: .reminder, completion: answered) }
  }

  func read(list: String, workspace: String) throws -> (kept: [Kept], account: String?) {
    guard let calendar = find(list) else { return ([], nil) }
    let kept = marked(in: calendar).filter { $0.key.hasPrefix("\(workspace).") }.map { Kept(key: $0.key, done: $0.reminder.isCompleted) }
    return (kept, name(of: calendar))
  }

  func write(list: String, workspace: String, put: [Wish], remove: [String]) throws {
    guard let calendar = try find(list) ?? (put.isEmpty ? nil : make(list)) else { return }
    let mine = Dictionary(marked(in: calendar).map { ($0.key, $0.reminder) }, uniquingKeysWith: { first, _ in first })
    do {
      for key in remove {
        if let reminder = mine[key], !reminder.isCompleted { try store.remove(reminder, commit: false) }
      }
      for wish in put {
        let reminder = mine[wish.key] ?? EKReminder(eventStore: store)
        guard !reminder.isCompleted else { continue }
        reminder.calendar = calendar
        reminder.title = wish.title
        reminder.notes = "\(wish.note)\n\(Mark.of(wish.key))"
        reminder.dueDateComponents = wish.at
        reminder.alarms?.forEach(reminder.removeAlarm)
        // Without an alarm it only stands in the list. One for a time that has passed would ring at once.
        if let time = wish.at.date, time > Date() { reminder.addAlarm(EKAlarm(absoluteDate: time)) }
        try store.save(reminder, commit: false)
      }
      try store.commit()
    } catch {
      store.reset()
      throw error
    }
  }

  // MARK: The lists

  private func memory(_ list: String) -> String { "RemindersList.\(list)" }

  /// The list that Atlas made. iCloud can give it a new number, so it is also known by its name together with a mark in it.
  /// A list that only has the same name belongs to somebody else.
  private func find(_ list: String) -> EKCalendar? {
    if let id = UserDefaults.standard.string(forKey: memory(list)), let known = store.calendar(withIdentifier: id), known.allowedEntityTypes.contains(.reminder) { return known }
    guard let found = store.calendars(for: .reminder).first(where: { $0.title == Reminders.names[list] && !marked(in: $0).isEmpty }) else { return nil }
    UserDefaults.standard.set(found.calendarIdentifier, forKey: memory(list))
    return found
  }

  private func make(_ list: String) throws -> EKCalendar {
    let calendar = EKCalendar(for: .reminder, eventStore: store)
    calendar.title = Reminders.names[list] ?? "Atlas"
    // iCloud is what reaches the iPhone. Without it, the account that new reminders usually go to.
    let cloud = store.sources.first { $0.sourceType == .calDAV && $0.title.lowercased() == "icloud" }
    guard let source = cloud ?? store.defaultCalendarForNewReminders()?.source else { throw Trouble.said("Reminders has no account to put a list in. Open the Reminders app once, then try again.") }
    calendar.source = source
    try store.saveCalendar(calendar, commit: true)
    UserDefaults.standard.set(calendar.calendarIdentifier, forKey: memory(list))
    return calendar
  }

  private func name(of calendar: EKCalendar) -> String? {
    guard let source = calendar.source else { return nil }
    return source.sourceType == .local ? "On My Mac" : source.title
  }

  /// The line calls from its own queue, so waiting here holds up nobody.
  private func marked(in calendar: EKCalendar) -> [(key: String, reminder: EKReminder)] {
    let wait = DispatchSemaphore(value: 0)
    var all: [EKReminder] = []
    store.fetchReminders(matching: store.predicateForReminders(in: [calendar])) { found in
      all = found ?? []
      wait.signal()
    }
    wait.wait()
    return all.compactMap { reminder in Mark.read(reminder.notes).map { ($0, reminder) } }
  }
}
