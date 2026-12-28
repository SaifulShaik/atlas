import Foundation

// Used by tests/server/mac-nearness.test.ts: looks at a phone that only pretends. "42 -70" is a look after 42 seconds
// more, "42 -" one that found nothing, and "outing" says that somebody goes out. Prints the minutes of each return.
let reach = Reach(rawValue: CommandLine.arguments[1])!
var nearness = Nearness()
var now = Date(timeIntervalSince1970: 1_800_000_000)
var isOuting = false
while let line = readLine() {
  let words = line.split(separator: " ")
  if words == ["outing"] { isOuting = true; continue }
  if words.first == "say" {
    let parts = line.dropFirst(4).components(separatedBy: "|")
    print(Greeting.text(name: parts[0], question: parts[1].isEmpty ? nil : parts[1], away: Double(parts[2])! * 60, hour: Int(parts[3])!))
    continue
  }
  // "x30" repeats it.
  let times = words.count > 2 ? Int(words[2].dropFirst())! : 1
  for _ in 0..<times {
    now += Double(words[0])!
    if let away = nearness.look(Int(words[1]), reach: reach, isOuting: isOuting, at: now) {
      print("back after \(Int(away / 60))")
      isOuting = false
    }
  }
}
print(nearness.isNear ? "near" : "gone")
