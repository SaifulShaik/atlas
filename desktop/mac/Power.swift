import Foundation
import IOKit.ps

/// When Atlas may wait for "Hey Atlas". Every reason against it counts alone.
struct WakeRule {
  /// Somebody switched it on. It is off until then.
  var isChosen = false
  /// Only while the Mac is plugged in. An open microphone keeps macOS busy, and that would come out of the battery.
  var onlyPlugged = true
  var isPlugged = false
  var isTalking = false
  /// The screen is locked or dark.
  var isAway = false
  var isLowPower = false
  /// There is a page that could answer.
  var isReady = false

  var mayWait: Bool { isChosen && isReady && !isTalking && !isAway && !isLowPower && (isPlugged || !onlyPlugged) }

  /// Why nobody is heard, in one word for the page. Only reasons that somebody can do something about.
  func why(isOpen: Bool, isInCall: Bool) -> String {
    if !isChosen { return "off" }
    if isLowPower { return "lowPower" }
    if onlyPlugged && !isPlugged { return "battery" }
    if mayWait && !isOpen { return "closed" }
    return mayWait && isInCall ? "call" : "hears"
  }
}

/// Whether the Mac is plugged in. macOS says when that changes, so nobody has to ask again and again.
final class PowerWatch {
  private var source: CFRunLoopSource?
  private let onChange: () -> Void

  init(onChange: @escaping () -> Void) {
    self.onChange = onChange
    let me = Unmanaged.passUnretained(self).toOpaque()
    source = IOPSNotificationCreateRunLoopSource({ me in
      guard let me else { return }
      Unmanaged<PowerWatch>.fromOpaque(me).takeUnretainedValue().onChange()
    }, me)?.takeRetainedValue()
    if let source { CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes) }
  }

  deinit { if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) } }

  /// Full and plugged in counts as well, and so does a Mac without a battery. Unknown is no.
  static var isPlugged: Bool {
    guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(), let kind = IOPSGetProvidingPowerSourceType(info)?.takeUnretainedValue() else { return false }
    return kind as String == kIOPSACPowerValue
  }
}
