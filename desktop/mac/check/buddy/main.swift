import AppKit

// Used by tests/server/mac-buddy.test.ts. The figure is never started here, so nothing comes on the screen.
_ = NSApplication.shared
NSApp.setActivationPolicy(.prohibited)
let suite = "atlas-check-buddy-\(ProcessInfo.processInfo.processIdentifier)"
let store = UserDefaults(suiteName: suite)!
let buddy = Buddy(store: store, showWindow: { print("window") }, tell: { print("tells \($0["do"]!) \($0["words"] ?? "")") })
buddy.patience = 0.3
// The mouse of whoever runs this must not count.
func wait(_ time: Double) { RunLoop.main.run(until: Date().addingTimeInterval(time)) }
func json(_ text: String) -> [String: Any] { (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:] }

while let line = readLine() {
  let words = line.split(separator: " ", maxSplits: 1).map(String.init)
  let rest = words.count > 1 ? words[1] : ""
  switch words[0] {
  case "place":
    let n = rest.split(separator: " ").compactMap { Double($0) }
    let place = BuddyPlace.find(CGPoint(x: n[0], y: n[1]), isOpen: n[2] == 1, in: CGRect(x: 0, y: 50, width: 1440, height: 820))
    print("\(Int(place.frame.minX)) \(Int(place.frame.minY)) \(Int(place.frame.width))x\(Int(place.frame.height)) \(place.isLeft ? "left" : "right") \(place.isDown ? "down" : "up")")
  case "order":
    switch BuddyOrder.read(json(rest)) {
    case .show(let talk): buddy.show(talk); print("shows")
    case .close(let now): buddy.close(after: now ? 0 : 0.2); print("closes")
    case .mode(let mode): buddy.mode = mode; print("mode \(buddy.mode.rawValue)")
    case .some(let other): print("\(other)")
    case nil: print("refused")
    }
  case "hear": buddy.hear(json(rest)); print("\(buddy.model.pose.rawValue) \(buddy.model.hearing)")
  case "open": buddy.open(); print(buddy.isOpen ? "open" : "closed")
  case "note": buddy.note(rest); print(buddy.model.notice ?? "none")
  case "draft": buddy.model.draft = rest; print("draft")
  case "submit": buddy.model.submit(); print("left \(buddy.model.draft)")
  case "click": buddy.model.send(["do": rest]); print("clicked")
  case "wait": wait(Double(rest)!); print(buddy.isOpen ? "open" : "closed")
  case "sprites":
    for pose in Pose.allCases { for frame in 0..<30 { for level: Float in [0, 1] {
      let rows = Sprite.pixels(pose, frame: frame, level: level)
      if rows.count != Sprite.height || rows.contains(where: { $0.count != Sprite.width }) || Sprite.image(pose, frame: frame, level: level) == nil { print("broken \(pose) \(frame)") }
    } } }
    print("drawn")
  default: print("what?")
  }
}
UserDefaults.standard.removePersistentDomain(forName: suite)
