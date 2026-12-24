import CoreImage
import ExpoModulesCore
import UIKit

/// How a timelapse looks. Everything here can change after recording.
struct EditSpec: Record {
  @Field var aspect: String = "auto"
  @Field var resolution: String = "max"
  /// 0 picks 60 or 30 from how many frames the session has.
  @Field var fps: Int = 0
  @Field var lengthMode: String = "fit"
  @Field var targetSeconds: Double = 15
  @Field var speed: Double = 120
  @Field var style: String = "minimal"
  @Field var position: String = "bottom"
  @Field var tint: String = "dark"
  @Field var timeMode: String = "final"
  @Field var showTime: Bool = true
  @Field var showFocus: Bool = true
  @Field var showRange: Bool = false
  @Field var showDate: Bool = false
  @Field var showCircle: Bool = false
  @Field var focus: String = ""
  @Field var circle: String = ""
}

enum Format {
  static func duration(_ seconds: Double) -> String {
    let total = max(0, Int(seconds.rounded(.down)))
    if total == 0 && seconds > 0 { return "<1s" }
    let h = total / 3600
    let m = total % 3600 / 60
    let s = total % 60
    if h > 0 { return String(format: "%dh %02dm", h, m) }
    if m > 0 { return String(format: "%dm %02ds", m, s) }
    return "\(s)s"
  }

  static func clock(_ ms: Double) -> String {
    let formatter = DateFormatter()
    formatter.setLocalizedDateFormatFromTemplate("jmm")
    return formatter.string(from: Date(timeIntervalSince1970: ms / 1000))
  }

  static func day(_ ms: Double) -> String {
    let formatter = DateFormatter()
    formatter.setLocalizedDateFormatFromTemplate("MMMd")
    return formatter.string(from: Date(timeIntervalSince1970: ms / 1000)).uppercased()
  }
}

/// Draws the stats card, scrims and watermark for one output size. The
/// static parts render once; with a live counter only the time text redraws.
final class Overlay {
  let size: CGSize
  private let spec: EditSpec
  private let u: CGFloat
  private let dark: Bool
  private let live: Bool
  private(set) var image: CIImage?
  /// Where frosted glass goes, as a white-on-clear mask.
  private(set) var blurMask: CIImage?
  private var timeRect: CGRect?
  private var timeFont: UIFont?
  private var timeAlign: NSTextAlignment = .left
  private var timeShadow = false
  private var cachedTime: (String, CIImage)?

  init(size: CGSize, spec: EditSpec, timeline: Timeline) {
    self.size = size
    self.spec = spec
    u = min(size.width, size.height) / 390
    dark = spec.tint != "light"
    live = spec.timeMode == "live" && spec.showTime && spec.style != "none"
    draw(timeline: timeline)
  }

  var blurRadius: CGFloat { 22 * u }

  private var ink: UIColor { dark ? .white : UIColor(white: 0.07, alpha: 1) }
  private var soft: UIColor { ink.withAlphaComponent(0.62) }

  private func rounded(_ size: CGFloat, _ weight: UIFont.Weight) -> UIFont {
    let base = UIFont.monospacedDigitSystemFont(ofSize: size, weight: weight)
    return UIFont(descriptor: base.fontDescriptor.withDesign(.rounded) ?? base.fontDescriptor, size: size)
  }

  private func sans(_ size: CGFloat, _ weight: UIFont.Weight = .regular) -> UIFont {
    UIFont.monospacedDigitSystemFont(ofSize: size, weight: weight)
  }

  private func attributes(_ font: UIFont, _ color: UIColor, kern: CGFloat = 0,
                          align: NSTextAlignment = .left, shadow: Bool = false) -> [NSAttributedString.Key: Any] {
    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = align
    paragraph.lineBreakMode = .byTruncatingTail
    var result: [NSAttributedString.Key: Any] = [
      .font: font, .foregroundColor: color, .kern: kern, .paragraphStyle: paragraph,
    ]
    if shadow {
      let value = NSShadow()
      value.shadowColor = UIColor(white: dark ? 0 : 1, alpha: 0.45)
      value.shadowBlurRadius = 6 * u
      value.shadowOffset = CGSize(width: 0, height: 1 * u)
      result[.shadow] = value
    }
    return result
  }

  private func text(_ string: String, _ attrs: [NSAttributedString.Key: Any]) -> CGSize {
    let bounds = (string as NSString).boundingRect(
      with: CGSize(width: size.width, height: .greatestFiniteMagnitude),
      options: [.usesLineFragmentOrigin], attributes: attrs, context: nil)
    return CGSize(width: ceil(bounds.width), height: ceil(bounds.height))
  }

  /// Room for the final time, or for any value a live counter passes through.
  private func counterWidth(_ duration: String, _ attrs: [NSAttributedString.Key: Any]) -> CGFloat {
    let final = text(duration, attrs).width
    return live ? max(final, text(duration.contains("m") ? "00m 00s" : "00s", attrs).width) : final
  }

  // MARK: Layout

  private func draw(timeline: Timeline) {
    let duration = Format.duration(timeline.activeSeconds)
    let focus = spec.focus.trimmingCharacters(in: .whitespacesAndNewlines)
    let circle = spec.circle.trimmingCharacters(in: .whitespacesAndNewlines)
    let start = Format.clock(timeline.startedAt)
    let end = Format.clock(timeline.endedAt)
    let day = Format.day(timeline.startedAt)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    var mask: UIImage?
    let rendered = UIGraphicsImageRenderer(size: size, format: format).image { context in
      let cg = context.cgContext
      let top = spec.position != "bottom"
      let margin = 16 * u
      var watermarkTop = !top
      switch spec.style {
      case "glass", "minimal":
        let caption = details(focus, circle, start, end, day, includeFocus: false)
        if let card = captionBlock(cg: cg, top: top, margin: margin, duration: duration,
                                   focus: spec.showFocus ? focus : "", caption: caption) {
          mask = shapeMask(UIBezierPath(roundedRect: card, cornerRadius: 16 * u))
        }
      case "pill":
        if let pill = pill(cg: cg, top: top, margin: margin, duration: duration, focus: focus,
                           circle: circle, start: start, end: end, day: day) {
          mask = shapeMask(UIBezierPath(roundedRect: pill, cornerRadius: pill.height / 2))
        }
      case "bold":
        bold(cg: cg, top: top, margin: margin, duration: duration, focus: focus,
             circle: circle, start: start, end: end, day: day)
      default:
        watermarkTop = false
      }
      watermark(top: watermarkTop)
    }
    image = rendered.cgImage.map { CIImage(cgImage: $0) }
    blurMask = mask?.cgImage.map { CIImage(cgImage: $0) }
  }

  private func shapeMask(_ path: UIBezierPath) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    return UIGraphicsImageRenderer(size: size, format: format).image { _ in
      UIColor.black.setFill()
      UIRectFill(CGRect(origin: .zero, size: size))
      UIColor.white.setFill()
      path.fill()
    }
  }

  private func details(_ focus: String, _ circle: String, _ start: String, _ end: String,
                       _ day: String, includeFocus: Bool) -> String {
    var parts: [String] = []
    if includeFocus && spec.showFocus && !focus.isEmpty { parts.append(focus) }
    if spec.showRange { parts.append("\(start)–\(end)") }
    if spec.showDate { parts.append(day.capitalized) }
    if spec.showCircle && !circle.isEmpty { parts.append(circle) }
    return parts.joined(separator: "  ·  ")
  }

  /// One left-aligned caption. The optional glass fits its contents, including
  /// when only one label is enabled. A running clock reserves its final width.
  private func captionBlock(cg: CGContext, top: Bool, margin: CGFloat, duration: String,
                            focus: String, caption: String) -> CGRect? {
    guard spec.showTime || !focus.isEmpty || !caption.isEmpty else { return nil }
    let glass = spec.style == "glass"
    let pad = (glass ? 14.0 : 6.0) * u
    let font = sans((glass ? 26 : 34) * u, .semibold)
    let titleAttrs = attributes(sans(16 * u, .semibold), ink, shadow: !glass)
    let detailAttrs = attributes(sans(13 * u, .medium), ink.withAlphaComponent(0.86), shadow: !glass)
    let timeWidth = spec.showTime ? counterWidth(duration, attributes(font, ink)) : 0
    let width = min(size.width - (pad + margin) * 2,
                    max(timeWidth, text(focus, titleAttrs).width, text(caption, detailAttrs).width) + 3 * u)
    let timeH: CGFloat = spec.showTime ? (glass ? 34 : 44) * u : 0
    let titleH: CGFloat = focus.isEmpty ? 0 : 23 * u
    let detailH: CGFloat = caption.isEmpty ? 0 : 19 * u
    let height = timeH + titleH + detailH + 2 * pad
    let rect = CGRect(x: margin, y: top ? margin : size.height - margin - height,
                      width: width + 2 * pad, height: height)
    if glass {
      let path = UIBezierPath(roundedRect: rect, cornerRadius: 16 * u)
      UIColor(white: dark ? 0.04 : 1, alpha: dark ? 0.47 : 0.7).setFill()
      path.fill()
      UIColor(white: 1, alpha: dark ? 0.18 : 0.5).setStroke()
      path.lineWidth = max(1, 0.7 * u)
      path.stroke()
    } else {
      scrim(cg: cg, top: top, fraction: min(0.7, (height + margin + 74 * u) / size.height))
    }
    let x = rect.minX + pad
    var y = rect.minY + pad
    if spec.showTime {
      place(duration, in: CGRect(x: x, y: y, width: width, height: timeH),
            font: font, align: .left, shadow: !glass)
      y += timeH
    }
    for (line, attrs, h) in [(focus, titleAttrs, titleH), (caption, detailAttrs, detailH)] where h > 0 {
      (line as NSString).draw(with: CGRect(x: x, y: y, width: width, height: h),
                              options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine],
                              attributes: attrs, context: nil)
      y += h
    }
    return glass ? rect : nil
  }

  /// One frosted capsule with everything on a single line.
  private func pill(cg: CGContext, top: Bool, margin: CGFloat, duration: String, focus: String,
                    circle: String, start: String, end: String, day: String) -> CGRect? {
    let rest = details(focus, circle, start, end, day, includeFocus: true)
    guard spec.showTime || !rest.isEmpty else { return nil }
    let timeAttrs = attributes(rounded(15 * u, .semibold), ink)
    let restAttrs = attributes(sans(12 * u, .medium), soft)
    let pad = 14 * u
    let timeWidth = spec.showTime ? counterWidth(duration, timeAttrs) + 4 * u : 0
    let gap = spec.showTime && !rest.isEmpty ? 10 * u : 0
    let maxWidth = size.width - margin * 2
    let restWidth = min(text(rest, restAttrs).width, maxWidth - pad * 2 - timeWidth - gap)
    let height = 36 * u
    let width = pad * 2 + timeWidth + gap + max(0, restWidth)
    let rect = CGRect(x: (size.width - width) / 2, y: top ? margin + 6 * u : size.height - margin - 6 * u - height,
                      width: width, height: height)
    let path = UIBezierPath(roundedRect: rect, cornerRadius: height / 2)
    (dark ? UIColor(white: 0.08, alpha: 0.36) : UIColor(white: 1, alpha: 0.55)).setFill()
    path.fill()
    UIColor(white: 1, alpha: dark ? 0.14 : 0.55).setStroke()
    path.lineWidth = max(1, 0.8 * u)
    path.stroke()
    var x = rect.minX + pad
    if spec.showTime {
      place(duration, in: CGRect(x: x, y: rect.midY - 10 * u, width: timeWidth, height: 20 * u),
            font: rounded(15 * u, .semibold), align: .left, shadow: false)
      x += timeWidth + gap
    }
    if restWidth > 0 {
      (rest as NSString).draw(
        with: CGRect(x: x, y: rect.midY - 8 * u, width: restWidth, height: 17 * u),
        options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: restAttrs, context: nil)
    }
    return rect
  }

  private func scrim(cg: CGContext, top: Bool, fraction: CGFloat) {
    let colors = [UIColor(white: dark ? 0 : 1, alpha: dark ? 0.5 : 0.55).cgColor,
                  UIColor(white: dark ? 0 : 1, alpha: 0).cgColor] as CFArray
    guard let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1]) else { return }
    let edge = top ? 0 : size.height
    let inner = top ? size.height * fraction : size.height * (1 - fraction)
    cg.drawLinearGradient(gradient, start: CGPoint(x: 0, y: edge), end: CGPoint(x: 0, y: inner), options: [])
  }

  /// A big centered counter for a poster-like look.
  private func bold(cg: CGContext, top: Bool, margin: CGFloat, duration: String, focus: String,
                    circle: String, start: String, end: String, day: String) {
    let rest = details(focus, circle, start, end, day, includeFocus: false)
    let showFocus = spec.showFocus && !focus.isEmpty
    guard spec.showTime || showFocus || !rest.isEmpty else { return }
    scrim(cg: cg, top: top, fraction: 0.36)
    let width = size.width - margin * 2
    let focusH: CGFloat = showFocus ? 20 * u : 0
    let timeH: CGFloat = spec.showTime ? 76 * u : 0
    let restH: CGFloat = rest.isEmpty ? 0 : 18 * u
    var y = top ? margin + 18 * u : size.height - margin - 26 * u - focusH - timeH - restH
    if showFocus {
      (focus.uppercased() as NSString).draw(
        with: CGRect(x: margin, y: y, width: width, height: focusH),
        options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine],
        attributes: attributes(sans(12 * u, .bold), ink, kern: 2 * u, align: .center, shadow: true), context: nil)
      y += focusH
    }
    if spec.showTime {
      place(duration, in: CGRect(x: margin, y: y, width: width, height: timeH),
            font: rounded(58 * u, .heavy), align: .center, shadow: true)
      y += timeH
    }
    if !rest.isEmpty {
      (rest as NSString).draw(with: CGRect(x: margin, y: y, width: width, height: restH),
                              options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine],
                              attributes: attributes(sans(12 * u, .medium), soft, align: .center, shadow: true),
                              context: nil)
    }
  }

  private func watermark(top: Bool) {
    let attrs = attributes(sans(9.5 * u, .semibold), UIColor(white: dark ? 1 : 0.05, alpha: 0.72),
                           kern: 0.3 * u, shadow: true)
    let mark = "pickle-balls.com"
    let measured = text(mark, attrs)
    let inset = 12 * u
    let point = CGPoint(x: size.width - inset - measured.width,
                        y: top ? inset : size.height - inset - measured.height)
    (mark as NSString).draw(at: point, withAttributes: attrs)
  }

  // MARK: Time text

  /// Draws the time into the static image, or records where a live counter
  /// should go.
  private func place(_ string: String, in rect: CGRect, font: UIFont, align: NSTextAlignment, shadow: Bool) {
    if live {
      timeRect = rect
      timeFont = font
      timeAlign = align
      timeShadow = shadow
      return
    }
    (string as NSString).draw(with: rect, options: [.usesLineFragmentOrigin],
                              attributes: attributes(font, ink, align: align, shadow: shadow), context: nil)
  }

  /// The counter for one frame, positioned in Core Image coordinates.
  func liveTime(_ seconds: Double) -> CIImage? {
    guard live, let rect = timeRect, let font = timeFont else { return nil }
    let string = Format.duration(seconds)
    if let cachedTime, cachedTime.0 == string { return cachedTime.1 }
    let pad = 12 * u
    let canvas = rect.insetBy(dx: -pad, dy: -pad).integral
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    let rendered = UIGraphicsImageRenderer(size: canvas.size, format: format).image { _ in
      (string as NSString).draw(
        with: CGRect(x: rect.minX - canvas.minX, y: rect.minY - canvas.minY, width: rect.width, height: rect.height),
        options: [.usesLineFragmentOrigin],
        attributes: attributes(font, ink, align: timeAlign, shadow: timeShadow), context: nil)
    }
    guard let cgImage = rendered.cgImage else { return nil }
    let placed = CIImage(cgImage: cgImage).transformed(
      by: CGAffineTransform(translationX: canvas.minX, y: size.height - canvas.maxY))
    cachedTime = (string, placed)
    return placed
  }
}
