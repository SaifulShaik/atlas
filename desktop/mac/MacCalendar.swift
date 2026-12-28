import EventKit
import WebKit

/// The Calendar app of this Mac. Atlas reads what is on and writes into a calendar of its own, called Atlas. It can take
/// back what it wrote there, and changes nothing else.
final class MacCalendar {
  static let name = "Atlas"
  private lazy var store = EKEventStore()

  struct Wish: Equatable {
    let title: String
    /// Year, month, day, and with a time also hour and minute.
    let at: DateComponents
    let minutes: Int?
    let place: String?
  }

  var access: String {
    let status = EKEventStore.authorizationStatus(for: .event)
    if #available(macOS 14, *) { if status == .fullAccess { return "yes" } } else if status == .authorized { return "yes" }
    return status == .notDetermined ? "unasked" : "no"
  }

  /// macOS asks the person, once.
  func allow(_ done: @escaping (Bool) -> Void) {
    guard access == "unasked" else { return done(access == "yes") }
    let store = store
    let answered: (Bool, Error?) -> Void = { isAllowed, _ in DispatchQueue.main.async { store.reset(); done(isAllowed) } }
    if #available(macOS 14, *) { store.requestFullAccessToEvents(completion: answered) } else { store.requestAccess(to: .event, completion: answered) }
  }

  /// What is on in the next days, without what Atlas wrote itself.
  func read(days: Int, now: Date = Date()) -> [[String: Any]] {
    guard access == "yes" else { return [] }
    let calendar = Calendar.current
    let start = calendar.startOfDay(for: now)
    guard let end = calendar.date(byAdding: .day, value: days, to: start) else { return [] }
    return store.events(matching: store.predicateForEvents(withStart: start, end: end, calendars: nil)).filter { $0.calendar.title != MacCalendar.name }.sorted { $0.startDate < $1.startDate }.prefix(200).map { event in
      let at = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: max(event.startDate, start))
      return ["title": String((event.title ?? "").prefix(200)), "day": String(format: "%04d-%02d-%02d", at.year!, at.month!, at.day!), "start": event.isAllDay ? NSNull() : at.hour! * 60 + at.minute! as Any]
    }
  }

  /// Answers with the ids of what is new. What is there already is not written twice.
  func add(_ wishes: [Wish]) throws -> [String] {
    let home = try find()
    var made: [EKEvent] = []
    for wish in wishes {
      guard let start = Calendar.current.date(from: wish.at) else { continue }
      let isWhole = wish.at.hour == nil
      let end = isWhole ? start : start.addingTimeInterval(Double(wish.minutes ?? 30) * 60)
      let around = store.predicateForEvents(withStart: Calendar.current.startOfDay(for: start), end: Calendar.current.startOfDay(for: start).addingTimeInterval(86_400), calendars: [home])
      if store.events(matching: around).contains(where: { $0.title == wish.title && $0.isAllDay == isWhole && (isWhole || $0.startDate == start) }) { continue }
      let event = EKEvent(eventStore: store)
      event.calendar = home
      event.title = wish.title
      event.isAllDay = isWhole
      event.startDate = start
      event.endDate = end
      event.location = wish.place
      try store.save(event, span: .thisEvent, commit: false)
      made.append(event)
    }
    try store.commit()
    return made.compactMap(\.eventIdentifier)
  }

  /// Only events in its own calendar.
  func remove(_ ids: [String]) throws {
    for id in ids { if let event = store.event(withIdentifier: id), event.calendar.title == MacCalendar.name { try store.remove(event, span: .thisEvent, commit: false) } }
    try store.commit()
  }

  private func find() throws -> EKCalendar {
    if let home = store.calendars(for: .event).first(where: { $0.title == MacCalendar.name && $0.allowsContentModifications }) { return home }
    let made = EKCalendar(for: .event, eventStore: store)
    made.title = MacCalendar.name
    // Next to the calendar for new events, so that it reaches the iPhone too. Some accounts allow no new ones.
    let sources = [store.defaultCalendarForNewEvents?.source] + store.sources.filter { $0.sourceType == .calDAV && $0.title == "iCloud" } + store.sources.filter { $0.sourceType == .local }
    var problem: Error = CocoaError(.featureUnsupported)
    for case let source? in sources {
      made.source = source
      do { try store.saveCalendar(made, commit: true); return made } catch let failed { problem = failed }
    }
    throw problem
  }
}

/// What the page can ask of the calendar.
enum CalendarOrder: Equatable {
  case read(days: Int)
  case add([MacCalendar.Wish])
  case remove([String])

  static func read(_ body: Any) -> CalendarOrder? {
    guard let body = body as? [String: Any] else { return nil }
    switch body["do"] as? String {
    case "read":
      guard let days = body["days"] as? Int, (1...200).contains(days) else { return nil }
      return .read(days: days)
    case "add":
      guard let events = body["events"] as? [[String: Any]], (1...150).contains(events.count) else { return nil }
      let wishes = events.compactMap(wish)
      return wishes.count == events.count ? .add(wishes) : nil
    case "remove":
      guard let ids = body["ids"] as? [String], ids.count <= 150 else { return nil }
      return .remove(ids)
    default: return nil
    }
  }

  private static func wish(_ from: [String: Any]) -> MacCalendar.Wish? {
    guard let title = from["title"] as? String, (1...200).contains(title.count), let day = from["day"] as? String else { return nil }
    let parts = day.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3, (2000...2200).contains(parts[0]), (1...12).contains(parts[1]), (1...31).contains(parts[2]) else { return nil }
    var at = DateComponents(year: parts[0], month: parts[1], day: parts[2])
    if let start = from["start"] as? Int {
      guard (0..<1440).contains(start) else { return nil }
      (at.hour, at.minute) = (start / 60, start % 60)
    }
    return MacCalendar.Wish(title: title, at: at, minutes: (from["minutes"] as? Int).map { min(max($0, 1), 1440) }, place: (from["place"] as? String).map { String($0.prefix(200)) })
  }
}

final class CalendarBridge: NSObject, WKScriptMessageHandlerWithReply {
  static let name = "atlasCalendar"
  private let calendar = MacCalendar()
  private let isHome: (URL) -> Bool

  init(isHome: @escaping (URL) -> Bool) { self.isHome = isHome }

  func join(_ configuration: WKWebViewConfiguration) { configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: CalendarBridge.name) }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard Bridge.isFromHome(message, isHome) else { return replyHandler(nil, "Only the page of Atlas can do this.") }
    guard let order = CalendarOrder.read(message.body) else { return replyHandler(nil, "The app does not know that.") }
    switch order {
    // Reading asks nobody for permission. The first thing to write does.
    case .read(let days): replyHandler(["events": calendar.read(days: days)], nil)
    case .remove(let ids):
      try? calendar.remove(ids)
      replyHandler([String: Any](), nil)
    case .add(let wishes):
      calendar.allow { isAllowed in
        guard isAllowed else { return replyHandler(["ids": [String](), "problem": "Your Mac doesn't let Atlas into its calendar. Allow it in System Settings, under Privacy & Security, Calendars."], nil) }
        do { replyHandler(["ids": try self.calendar.add(wishes), "problem": NSNull()], nil) } catch { replyHandler(["ids": [String](), "problem": "The calendar of your Mac did not take it. \(error.localizedDescription)"], nil) }
      }
    }
  }
}
