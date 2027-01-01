import Foundation

// Used by tests/server/mac-desk.test.ts: alarms with a clock that only pretends. "add 600 Tea" is an alarm in 600 seconds,
// "wait 700" lets time pass and prints what rings, "remove 1" and "remove" take away one or all, "next" says when the
// next one is. "orderIn 60" sets when the page is asked, and "order?" says whether it is now. "order {…}" says whether the page may ask for something. It opens no loudspeaker and stores nothing.
var alarms = Alarms()
let start = Date(timeIntervalSince1970: 1_800_000_000)
var now = start
while let line = readLine() {
  let words = line.split(separator: " ", maxSplits: 2).map(String.init)
  switch words[0] {
  case "add": print(alarms.add(words[2], at: now + Double(words[1])!, now: now).map { "added \($0)" } ?? "refused")
  case "wait":
    now += Double(words[1])!
    print(alarms.ring(now).map { "rings: \($0)" }.joined(separator: "; "), terminator: "\n")
  case "remove": alarms.remove(words.count > 1 ? Int(words[1]) : nil)
  case "next": print(alarms.next.map { "\(Int($0.timeIntervalSince(now)))" } ?? "none")
  case "orderIn": alarms.order = words.count > 1 ? now + Double(words[1])! : nil
  case "order?": print(alarms.takeOrder(now) ? "due" : "not yet")
  case "restart": alarms = Alarms(try! JSONDecoder().decode([Alarm].self, from: JSONEncoder().encode(alarms.all)), order: alarms.order)
  case "order":
    let body = try! JSONSerialization.jsonObject(with: Data(line.dropFirst(6).utf8))
    print(DeskOrder.read(body).map { "\($0)" } ?? "refused")
  // Only looks at the loudspeaker of this Mac.
  case "level": print(Speaker.level.map { (0...100).contains($0) ? "fine" : "wrong" } ?? "none")
  default: break
  }
}
