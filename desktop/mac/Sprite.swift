import AppKit

/// The little figure of Atlas: the ball of the icon on its two feet, in pixels. Everything is drawn here, without a file.
enum Pose: String, CaseIterable { case calm, listening, thinking, speaking }

enum Sprite {
  static let width = 26
  static let height = 30

  private static let colours: [Character: UInt32] = [
    "k": 0x1A0D0A, // outline
    "1": 0xFFB08E, "2": 0xFF7A4D, "3": 0xFF5A2B, "4": 0xD9400F, "5": 0xA82D08, // the ball, from light to shadow
    "w": 0xF7F8F9, "g": 0xD3D7DC, "d": 0x9BA1AA, // the body
    "e": 0x1A0D0A, "h": 0xFFFFFF, // eyes and the light in them
    "b": 0xFF8F6B, // cheeks
  ]

  /// Arms and legs. Their outline is drawn around them, and the ball hides the neck.
  private static let body = [
    "..........kwwwwk..........",
    ".........kwwwwggk.........",
    "......kkkwwwwwwggkkk......",
    ".....kwwkwwwwwwggkwgk.....",
    ".....kwgkwwwwwwggkggk.....",
    ".....kggkwwwwwgggkgdk.....",
    "......kkwwwwkkwgggkk......",
    ".......kwwwk..kgggk.......",
    ".......kwwgk..kggdk.......",
    ".......kkkkk..kkkkk.......",
  ]
  private static let raised = [
    ".....ww............gg.....",
    ".....www..wwwwgg..ggg.....",
    "......wwwwwwwwggggggg.....",
    ".......wwwwwwwwggggg......",
    "..........wwwwgg..........",
    ".........wwwwwggg.........",
    "........wwww..gggg........",
    "........www....ggg........",
    "........wwg....ggd........",
    "..........................",
  ]

  /// `frame` counts up while the figure moves. In each pose it goes round after a few.
  static func pixels(_ pose: Pose, frame: Int, level: Float = 0) -> [[Character]] {
    var grid = [[Character]](repeating: [Character](repeating: ".", count: width), count: height)
    // Breathing: the ball sinks by one pixel and comes up again.
    let sink = pose == .thinking || pose == .speaking ? 0 : frame % 2
    let limbs = pose == .listening ? raised : body
    for (y, row) in limbs.enumerated() { for (x, colour) in row.enumerated() where colour != "." { grid[y + 20][x] = colour } }
    let filled = grid
    for y in 19..<height {
      for x in 1..<width - 1 where filled[y][x] == "." {
        let around = [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)].contains { $1 < height && filled[$1][$0] != "." && filled[$1][$0] != "k" }
        if around { grid[y][x] = "k" }
      }
    }

    let (cx, cy, radius) = (12.5, 10.5 + Double(sink), 10.3)
    for y in 0..<height {
      for x in 0..<width {
        let (dx, dy) = (Double(x) - cx, Double(y) - cy)
        let far = (dx * dx + dy * dy).squareRoot()
        guard far <= radius else { continue }
        if far > radius - 1.15 { grid[y][x] = "k"; continue }
        // The light comes from the upper left, as in the icon.
        let shade = ((dx + 3.6) * (dx + 3.6) + (dy + 4.4) * (dy + 4.4)).squareRoot()
        grid[y][x] = shade < 2.3 ? "1" : shade < 5.6 ? "2" : shade < 10.4 ? "3" : shade < 13 ? "4" : "5"
      }
    }
    face(pose, frame, level, sink, &grid)
    return grid
  }

  private static func face(_ pose: Pose, _ frame: Int, _ level: Float, _ sink: Int, _ grid: inout [[Character]]) {
    func put(_ colour: Character, _ dots: [(Int, Int)]) { for (x, y) in dots { grid[y + sink][x] = colour } }
    func eyes(_ dx: Int, _ dy: Int) {
      for left in [7, 15] {
        for y in 0..<4 { for x in 0..<3 { put("e", [(left + x + dx, 9 + y + dy)]) } }
        put("h", [(left + dx, 9 + dy)])
      }
    }
    func closed() { for left in [6, 15] { put("e", [(left, 10), (left + 1, 11), (left + 2, 11), (left + 3, 11), (left + 4, 10)]) } }
    put("b", [(5, 14), (6, 14), (19, 14), (20, 14)])
    switch pose {
    case .calm:
      closed()
      put("e", [(12, 15), (13, 15)])
    case .listening:
      eyes(0, 0)
      put("e", [(11, 15), (12, 16), (13, 16), (14, 15)])
    case .thinking:
      eyes([0, 1, 1, 0, -1, -1][frame % 6], -1)
      put("e", [(12, 15), (13, 15)])
    case .speaking:
      // Blinks now and then.
      if frame % 24 == 23 { closed() } else { eyes(0, 0) }
      let isOpen = level > 0.12 && frame % 2 == 0
      put("e", isOpen ? [(11, 14), (12, 14), (13, 14), (14, 14), (11, 15), (14, 15), (12, 16), (13, 16)] : [(11, 15), (12, 15), (13, 15), (14, 15)])
      if isOpen { put("5", [(12, 15), (13, 15)]) }
    }
  }

  private static var kept: [String: CGImage] = [:]

  /// One pixel of the figure is one pixel of the picture. Whoever shows it makes it larger without smoothing.
  static func image(_ pose: Pose, frame: Int, level: Float = 0) -> CGImage? {
    let grid = pixels(pose, frame: frame, level: level)
    let key = String(grid.joined())
    if let old = kept[key] { return old }
    var bytes = [UInt8](repeating: 0, count: width * height * 4)
    for y in 0..<height {
      for x in 0..<width {
        guard let colour = colours[grid[y][x]] else { continue }
        let at = (y * width + x) * 4
        (bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]) = (UInt8(colour >> 16 & 255), UInt8(colour >> 8 & 255), UInt8(colour & 255), 255)
      }
    }
    guard let data = CGDataProvider(data: Data(bytes) as CFData) else { return nil }
    let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: data, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    kept[key] = image
    return image
  }
}
