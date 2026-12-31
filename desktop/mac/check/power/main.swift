import Foundation

// Used by tests/server/mac-power.test.ts: when Atlas would wait for "Hey Atlas". One case a line, with the words that are true.
while let line = readLine() {
  let words = Set(line.split(separator: " ").map(String.init))
  var rule = WakeRule()
  if words.contains("chosen") { rule.isChosen = true }
  if words.contains("always") { rule.onlyPlugged = false }
  rule.isPlugged = words.contains("plugged")
  rule.isTalking = words.contains("talking")
  rule.isAway = words.contains("away")
  rule.isLowPower = words.contains("low")
  rule.isReady = words.contains("ready")
  let isOpen = rule.mayWait && !words.contains("closed")
  print((rule.mayWait ? "waits" : "rests") + (words.contains("why") ? " \(rule.why(isOpen: isOpen, isInCall: words.contains("call")))" : ""))
}
// The real one answers as well, whatever this Mac is connected to.
let watch = PowerWatch {}
print("plugged: \(PowerWatch.isPlugged)")
withExtendedLifetime(watch) {}
