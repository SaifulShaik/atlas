import AppKit

// Writing to a server that has just stopped is an error to handle, not a reason to end.
signal(SIGPIPE, SIG_IGN)

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
