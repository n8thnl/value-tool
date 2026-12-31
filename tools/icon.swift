// Draws the app icon: a sphere broken into value steps, the classic shading exercise.
import AppKit

let out = CommandLine.arguments[1]
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)

func draw(_ px: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let g = NSGraphicsContext(bitmapImageRep: rep)!, c = g.cgContext
    c.scaleBy(x: CGFloat(px) / 1024, y: CGFloat(px) / 1024)
    func grey(_ v: CGFloat) { c.setFillColor(red: v, green: v * 0.985, blue: v * 0.96, alpha: 1) }
    c.addPath(CGPath(roundedRect: CGRect(x: 100, y: 100, width: 824, height: 824), cornerWidth: 186, cornerHeight: 186, transform: nil))
    c.clip()
    grey(0.93); c.fill(CGRect(x: 0, y: 0, width: 1024, height: 1024))
    grey(0.72); c.fill(CGRect(x: 0, y: 0, width: 1024, height: 400))
    grey(0.36); c.fillEllipse(in: CGRect(x: 400, y: 225, width: 500, height: 110))
    let ball = CGRect(x: 262, y: 262, width: 500, height: 500)
    c.addEllipse(in: ball); c.clip()
    grey(0.1); c.fill(ball)
    for (v, d, s) in [(0.3, 50.0, 480.0), (0.52, 90, 410), (0.76, 125, 310), (1, 140, 150)] as [(CGFloat, CGFloat, CGFloat)] {
        grey(v)
        c.fillEllipse(in: CGRect(x: 512 - d - s / 2, y: 512 + d - s / 2, width: s, height: s))
    }
    g.flushGraphics()
    return rep.representation(using: .png, properties: [:])!
}

for size in [16, 32, 128, 256, 512] {
    try! draw(size).write(to: URL(fileURLWithPath: "\(out)/icon_\(size)x\(size).png"))
    try! draw(size * 2).write(to: URL(fileURLWithPath: "\(out)/icon_\(size)x\(size)@2x.png"))
}
