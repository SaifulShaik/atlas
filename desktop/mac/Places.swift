import CoreGraphics
import Foundation

/// A screen, and where windows fit on it.
struct Display: Equatable {
  let area: CGRect
  /// The one of the Mac itself.
  let isOwn: Bool
}

/// One view that somebody wants to see somewhere.
struct WindowWish: Equatable {
  enum Screen: String { case here, mac, monitor, other, both }
  enum Side: String { case left, right, split }
  let path: String
  let screen: Screen
  let side: Side?
  /// The window that Atlas is in moves there, instead of a new one.
  let isMain: Bool
}

struct WindowPlace: Equatable {
  let path: String
  let frame: CGRect
  let isMain: Bool
}

/// Works out where windows go. Knows nothing about real windows, so checks can ask it about screens nobody has.
enum Places {
  static let comfortable = CGSize(width: 1100, height: 780)

  /// `home` is the screen that Atlas is on. `remembered` says where a view was the last time.
  /// `isMissing` means that a screen was named that is not there. Everything goes on the one that is, then.
  static func find(_ wishes: [WindowWish], on displays: [Display], home: Int, remembered: (String) -> CGRect? = { _ in nil }) -> (places: [WindowPlace], isMissing: Bool) {
    guard displays.indices.contains(home) else { return ([], true) }
    var isMissing = false
    var byDisplay: [Int: [WindowWish]] = [:]
    for wish in wishes {
      let found = screens(wish.screen, displays, home)
      if found.isEmpty { isMissing = true }
      for display in found.isEmpty ? [home] : found { byDisplay[display, default: []].append(wish) }
    }
    var places: [WindowPlace] = []
    for (display, wishes) in byDisplay.sorted(by: { $0.key < $1.key }) {
      let area = displays[display].area
      for (i, wish) in wishes.enumerated() {
        let frame: CGRect
        if wishes.count > 1, wishes.allSatisfy({ $0.side == nil || $0.side == .split }) {
          frame = column(i, of: wishes.count, in: area)
        } else if let side = wish.side {
          frame = column(side == .right ? 1 : 0, of: 2, in: area)
        } else if let last = remembered(wish.path), area.contains(CGPoint(x: last.midX, y: last.midY)) {
          frame = last.intersection(area)
        } else if display == home {
          let size = CGSize(width: min(comfortable.width, area.width), height: min(comfortable.height, area.height))
          frame = CGRect(x: area.maxX - size.width, y: area.maxY - size.height, width: size.width, height: size.height)
        } else {
          frame = area
        }
        places.append(WindowPlace(path: wish.path, frame: frame.integral, isMain: wish.isMain))
      }
    }
    return (places, isMissing)
  }

  private static func column(_ i: Int, of count: Int, in area: CGRect) -> CGRect {
    let width = area.width / CGFloat(count)
    return CGRect(x: area.minX + width * CGFloat(i), y: area.minY, width: width, height: area.height)
  }

  private static func screens(_ screen: WindowWish.Screen, _ displays: [Display], _ home: Int) -> [Int] {
    let others = displays.indices.filter { $0 != home }
    switch screen {
    case .here: return [home]
    case .both: return displays.count > 1 ? Array(displays.indices) : []
    case .other: return others.first.map { [$0] } ?? []
    case .mac: return displays.firstIndex { $0.isOwn }.map { [$0] } ?? []
    case .monitor:
      let monitors = displays.indices.filter { !displays[$0].isOwn }
      return (monitors.first { $0 != home } ?? monitors.first).map { [$0] } ?? []
    }
  }
}

/// What a page may ask for about windows and apps. Everything else is refused.
enum WindowOrder: Equatable {
  static let most = 6

  case open([WindowWish], workspace: String)
  /// Brings back the windows of a workspace, and closes those of another one.
  case restore(workspace: String)
  case apps
  /// By the exact name of an app on this Mac. There is no way to say an address, a file or a command.
  case launch(String)
  /// A website from the list below, by its name, or what it finds for some words. An address cannot be said.
  case visit(String, words: String?)
  /// A window of another profile of Chrome, by its folder. Nothing else can be handed to Chrome.
  case chrome(String)
  /// Somebody wants to talk, in a window that only shows something.
  case talk

  static func read(_ body: Any) -> WindowOrder? {
    guard let body = body as? [String: Any], let name = body["do"] as? String else { return nil }
    let workspace = body["workspace"] as? String ?? ""
    switch name {
    case "open":
      guard isWorkspace(workspace), let list = body["windows"] as? [[String: Any]], (1...most).contains(list.count) else { return nil }
      let wishes = list.compactMap(wish)
      return wishes.count == list.count ? .open(wishes, workspace: workspace) : nil
    case "restore": return isWorkspace(workspace) ? .restore(workspace: workspace) : nil
    case "apps": return .apps
    case "launch": return (body["name"] as? String).flatMap { (1...100).contains($0.count) ? .launch($0) : nil }
    case "visit":
      guard let site = body["name"] as? String, Sites.all[site] != nil else { return nil }
      guard let words = body["words"] else { return .visit(site, words: nil) }
      guard let words = words as? String, (1...200).contains(words.count), Sites.searches[site] != nil else { return nil }
      return .visit(site, words: words)
    case "chrome": return (body["folder"] as? String).flatMap { $0.range(of: "\\A(Default|Profile [0-9]{1,3})\\z", options: .regularExpression) == nil ? nil : .chrome($0) }
    case "talk": return .talk
    default: return nil
    }
  }

  private static func wish(_ body: [String: Any]) -> WindowWish? {
    guard let path = body["path"] as? String, isView(path), let screen = (body["screen"] as? String).flatMap(WindowWish.Screen.init) else { return nil }
    let side = body["side"] as? String
    if let side, WindowWish.Side(rawValue: side) == nil { return nil }
    return WindowWish(path: path, screen: screen, side: side.flatMap(WindowWish.Side.init), isMain: body["isMain"] as? Bool == true)
  }

  static func isWorkspace(_ text: String) -> Bool { text.range(of: "\\A[\\w-]{0,80}\\z", options: .regularExpression) != nil }

  /// The address of a view of Atlas: a path only, never another host, a file or the way to the data.
  static func isView(_ path: String) -> Bool {
    guard path.count <= 1000, path.hasPrefix("/"), !path.hasPrefix("//"), !path.contains("\\"), !path.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) || CharacterSet.whitespaces.contains($0) }) else { return false }
    let plain = (path.removingPercentEncoding ?? path).lowercased()
    return !plain.hasPrefix("//") && !plain.hasPrefix("/api") && !plain.split(whereSeparator: { "/?#".contains($0) }).contains("..")
  }
}

/// The apps of this Mac, by their names.
enum Apps {
  static let folders = ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities", "\(NSHomeDirectory())/Applications"]

  private static func files(in folder: String) -> [String] { ((try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []).filter { !$0.hasPrefix(".") }.sorted() }

  static func all(in folders: [String] = folders) -> [String: URL] {
    var found: [String: URL] = [:]
    for folder in folders {
      for file in files(in: folder) {
        // Some apps, such as DaVinci Resolve, come with a folder of their own.
        let inside = file.hasSuffix(".app") ? [file] : files(in: "\(folder)/\(file)").filter { $0.hasSuffix(".app") }.map { "\(file)/\($0)" }
        for path in inside {
          let url = URL(fileURLWithPath: folder).appendingPathComponent(path)
          let name = url.deletingPathExtension().lastPathComponent
          if found[name] == nil { found[name] = url }
        }
      }
    }
    return found
  }

  /// Only a whole name counts. The page has matched it to what somebody said.
  static func named(_ name: String, in folders: [String] = folders) -> (name: String, url: URL)? {
    all(in: folders).first { $0.key.compare(name, options: .caseInsensitive) == .orderedSame }.map { ($0.key, $0.value) }
  }
}

/// The websites that open by name. The page knows the same names, in shared/talk/apps.ts.
enum Sites {
  static let all = [
    "YouTube": "https://www.youtube.com", "Google": "https://www.google.com", "Gmail": "https://mail.google.com", "New Google Doc": "https://docs.google.com/document/create", "Google Drive": "https://drive.google.com",
    "Google Docs": "https://docs.google.com/document", "Google Sheets": "https://docs.google.com/spreadsheets", "Google Slides": "https://docs.google.com/presentation",
    "Google Calendar": "https://calendar.google.com", "Google Maps": "https://www.google.com/maps", "GitHub": "https://github.com", "Claude": "https://claude.ai", "ChatGPT": "https://chatgpt.com",
    "Notion": "https://www.notion.so", "Spotify": "https://open.spotify.com", "WhatsApp": "https://web.whatsapp.com", "Instagram": "https://www.instagram.com", "TikTok": "https://www.tiktok.com",
    "LinkedIn": "https://www.linkedin.com", "Reddit": "https://www.reddit.com", "X": "https://x.com", "Netflix": "https://www.netflix.com", "Amazon": "https://www.amazon.com",
  ]
  static let searches = ["Google": ("https://www.google.com/search", "q"), "YouTube": ("https://www.youtube.com/results", "search_query"), "Google Maps": ("https://www.google.com/maps/search/", "query")]

  static func url(_ name: String, words: String?) -> URL? {
    guard let words else { return all[name].flatMap(URL.init) }
    guard let (address, key) = searches[name], var parts = URLComponents(string: address) else { return nil }
    parts.queryItems = (name == "Google Maps" ? [URLQueryItem(name: "api", value: "1")] : []) + [URLQueryItem(name: key, value: words)]
    // A plus would be read as a space.
    parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
    return parts.url
  }
}
