import Network

/// Says when the Mac has another network. The system tells it, so waiting costs nothing.
/// It runs only while a phone may open Atlas.
final class NetworkWatch {
  private var monitor: NWPathMonitor?
  private let queue = DispatchQueue(label: "atlas.network")
  private let changed: () -> Void

  init(changed: @escaping () -> Void) { self.changed = changed }

  func follow(_ on: Bool) {
    queue.async { [self] in
      guard on != (monitor != nil) else { return }
      self.monitor?.cancel()
      self.monitor = nil
      guard on else { return }
      let monitor = NWPathMonitor()
      // Several changes come at once, for example when the Mac wakes up. The last one counts.
      var last: DispatchWorkItem?
      monitor.pathUpdateHandler = { [weak self] _ in
        last?.cancel()
        let tell = DispatchWorkItem { self?.changed() }
        last = tell
        self?.queue.asyncAfter(deadline: .now() + 2, execute: tell)
      }
      monitor.start(queue: self.queue)
      self.monitor = monitor
    }
  }
}
