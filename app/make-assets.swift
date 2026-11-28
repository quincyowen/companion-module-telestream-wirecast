// Draws the installer artwork: the DMG window background (with the setup steps written on it) and the
// app icon set. Usage: make-assets <output folder>
//   dmg-background.png, dmg-background@2x.png   (720 x 520 points)
//   AppIcon.iconset/                            (for iconutil)

import AppKit

let out = URL(fileURLWithPath: CommandLine.arguments[1])
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func png(_ size: NSSize, scale: CGFloat, to url: URL, draw: (NSRect) -> Void) {
	let rep = NSBitmapImageRep(
		bitmapDataPlanes: nil, pixelsWide: Int(size.width * scale), pixelsHigh: Int(size.height * scale),
		bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
	rep.size = size
	NSGraphicsContext.saveGraphicsState()
	NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
	draw(NSRect(origin: .zero, size: size))
	NSGraphicsContext.restoreGraphicsState()
	try! rep.representation(using: .png, properties: [:])!.write(to: url)
}

// ---------------------------------------------------------------- app icon

let accent = NSColor(srgbRed: 0.85, green: 0.12, blue: 0.16, alpha: 1) // tally red

func drawIcon(_ r: NSRect) {
	let inset = r.width * 0.09
	let body = r.insetBy(dx: inset, dy: inset)
	let path = NSBezierPath(roundedRect: body, xRadius: body.width * 0.225, yRadius: body.width * 0.225)
	NSGradient(colors: [NSColor(srgbRed: 0.17, green: 0.18, blue: 0.22, alpha: 1), NSColor(srgbRed: 0.07, green: 0.07, blue: 0.09, alpha: 1)])!
		.draw(in: path, angle: -90)
	let cfg = NSImage.SymbolConfiguration(pointSize: body.width * 0.42, weight: .semibold)
		.applying(NSImage.SymbolConfiguration(paletteColors: [.white]))
	if let sym = NSImage(systemSymbolName: "video.fill", accessibilityDescription: nil)?.withSymbolConfiguration(cfg) {
		let s = sym.size
		sym.draw(in: NSRect(x: body.midX - s.width / 2, y: body.midY - s.height / 2 + body.height * 0.04, width: s.width, height: s.height))
	}
	// A red "live" dot in the corner.
	let d = body.width * 0.2
	accent.setFill()
	NSBezierPath(ovalIn: NSRect(x: body.maxX - d * 1.45, y: body.maxY - d * 1.45, width: d, height: d)).fill()
}

let iconset = out.appendingPathComponent("AppIcon.iconset")
try? FileManager.default.createDirectory(at: iconset, withIntermediateDirectories: true)
for pt in [16, 32, 128, 256, 512] {
	for scale in [1, 2] {
		let name = scale == 1 ? "icon_\(pt)x\(pt).png" : "icon_\(pt)x\(pt)@2x.png"
		png(NSSize(width: pt, height: pt), scale: CGFloat(scale), to: iconset.appendingPathComponent(name), draw: drawIcon)
	}
}

// ---------------------------------------------------------------- DMG background

let W: CGFloat = 720, H: CGFloat = 520
// Finder icon centres (from the top-left, as the DMG layout script places them).
let appX: CGFloat = 190, appsX: CGFloat = 530, iconY: CGFloat = 150 // Read Me sits at (640, 64)

func text(_ s: String, _ x: CGFloat, _ yTop: CGFloat, size: CGFloat, weight: NSFont.Weight = .regular, color: NSColor = .labelColor, width: CGFloat = 600, align: NSTextAlignment = .left) {
	let p = NSMutableParagraphStyle()
	p.alignment = align
	p.lineSpacing = 2
	let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color, .paragraphStyle: p]
	let a = NSAttributedString(string: s, attributes: attrs)
	let h = a.boundingRect(with: NSSize(width: width, height: 400), options: [.usesLineFragmentOrigin]).height
	a.draw(with: NSRect(x: x, y: H - yTop - h, width: width, height: h), options: [.usesLineFragmentOrigin])
}

func drawBackground(_ r: NSRect) {
	NSColor(srgbRed: 0.97, green: 0.97, blue: 0.98, alpha: 1).setFill()
	r.fill()
	let ink = NSColor(srgbRed: 0.11, green: 0.11, blue: 0.13, alpha: 1)
	let soft = NSColor(srgbRed: 0.38, green: 0.38, blue: 0.42, alpha: 1)

	text("Install Wirecast Bridge", 0, 28, size: 22, weight: .bold, color: ink, width: W, align: .center)
	text("Lets Bitfocus Companion control Wirecast on this Mac", 0, 60, size: 13, color: soft, width: W, align: .center)

	// Arrow from the app icon to Applications.
	let y = H - iconY
	let arrow = NSBezierPath()
	arrow.move(to: NSPoint(x: appX + 75, y: y))
	arrow.line(to: NSPoint(x: appsX - 85, y: y))
	arrow.lineWidth = 4
	arrow.lineCapStyle = .round
	accent.setStroke()
	arrow.stroke()
	let head = NSBezierPath()
	head.move(to: NSPoint(x: appsX - 70, y: y))
	head.line(to: NSPoint(x: appsX - 90, y: y + 12))
	head.line(to: NSPoint(x: appsX - 90, y: y - 12))
	head.close()
	accent.setFill()
	head.fill()
	text("Drag to Applications", appX + 70, iconY - 34, size: 12, weight: .semibold, color: accent, width: appsX - appX - 140, align: .center)

	// Steps panel.
	let panel = NSRect(x: 40, y: 24, width: W - 80, height: 248)
	NSColor.white.setFill()
	NSBezierPath(roundedRect: panel, xRadius: 12, yRadius: 12).fill()
	NSColor(srgbRed: 0.86, green: 0.86, blue: 0.89, alpha: 1).setStroke()
	NSBezierPath(roundedRect: panel, xRadius: 12, yRadius: 12).stroke()

	let steps: [(String, String)] = [
		("Open Wirecast Bridge from Applications.",
		 "If macOS won't open it: System Settings › Privacy & Security › scroll down › Open Anyway."),
		("Click its icon in the menu bar and choose Start at Login.", ""),
		("Open Wirecast, then choose each ⚠︎ item in the menu to allow it:",
		 "Control Wirecast  ·  System Events  ·  Accessibility (NDI, transitions)  ·  System Audio Recording (meter)"),
		("In Companion, add the Telestream Wirecast connection.",
		 "Same Mac: address 127.0.0.1, port 7390. Other computers: choose Allow Other Computers… and use its token."),
	]
	var top: CGFloat = H - panel.maxY + 18
	for (i, s) in steps.enumerated() {
		let badge = NSRect(x: panel.minX + 20, y: H - top - 22, width: 22, height: 22)
		ink.setFill()
		NSBezierPath(ovalIn: badge).fill()
		text("\(i + 1)", badge.minX, top + 3, size: 12, weight: .bold, color: .white, width: 22, align: .center)
		text(s.0, panel.minX + 54, top + 2, size: 13, weight: .semibold, color: ink, width: panel.width - 74)
		if !s.1.isEmpty { text(s.1, panel.minX + 54, top + 21, size: 11.5, color: soft, width: panel.width - 74) }
		top += s.1.isEmpty ? 40 : 56
	}
	text("More help: Read Me.txt", 0, H - 18, size: 10.5, color: soft, width: W, align: .center)
}

png(NSSize(width: W, height: H), scale: 1, to: out.appendingPathComponent("dmg-background.png"), draw: drawBackground)
png(NSSize(width: W, height: H), scale: 2, to: out.appendingPathComponent("dmg-background@2x.png"), draw: drawBackground)
print("Wrote assets to \(out.path)")
