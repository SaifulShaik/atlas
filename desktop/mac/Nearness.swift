import Foundation

/// How close the phone has to be. The numbers are what a phone sounds like at about that distance, through no wall.
enum Reach: String, CaseIterable {
  case desk, room, home
  var signal: Int { switch self { case .desk: return -60; case .room: return -75; case .home: return -90 } }
}

/// Decides from one look after the other whether somebody came back. It only knows how loud the phone was, and when.
struct Nearness {
  /// A phone at the edge of the range is heard now and then. It has to be a good deal weaker before it counts as gone.
  static let slack = 8
  /// So long without the phone is no coming back yet: a phone sometimes says nothing for a while.
  static let short: TimeInterval = 20 * 60
  /// Somebody who said that they go out is believed sooner.
  static let told: TimeInterval = 3 * 60
  /// Between two looks further apart than this the Mac was asleep, and saw nothing.
  static let blind: TimeInterval = 120

  private(set) var isNear = false
  private(set) var lastNear: Date?
  private var lastLook: Date?
  /// How long it looked and found nothing.
  private var missed: TimeInterval = 0

  /// `signal` is nil when the phone was not heard. Answers how long the person was away when they just came back.
  mutating func look(_ signal: Int?, reach: Reach, isOuting: Bool, at now: Date) -> TimeInterval? {
    let step = lastLook.map { now.timeIntervalSince($0) } ?? 0
    lastLook = now
    let isHere = signal.map { $0 >= reach.signal - (isNear ? Nearness.slack : 0) } ?? false
    guard isHere else {
      if step > 0, step <= Nearness.blind { missed += step }
      if missed >= 90 { isNear = false }
      return nil
    }
    let away = lastNear.map { now.timeIntervalSince($0) } ?? 0
    let wasMissed = missed
    lastNear = now
    isNear = true
    missed = 0
    // A Mac that slept next to the phone has missed nothing. After "I'm going out" the sleep was the outing.
    return wasMissed >= Nearness.short || (isOuting && away >= Nearness.told) ? away : nil
  }
}

/// What Atlas says to somebody who comes home.
enum Greeting {
  static func text(name: String, question: String?, away: TimeInterval, hour: Int) -> String {
    let hey = name.isEmpty ? "Hey" : "Hey \(name)"
    if let question { return "\(hey), \(question.prefix(1).lowercased())\(question.dropFirst())" }
    return away >= 3600 && hour >= 12 ? "\(hey), how was your day today?" : "\(hey), welcome back."
  }
}
