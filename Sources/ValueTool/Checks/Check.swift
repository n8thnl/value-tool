#if CHECKS                                              // end-to-end tests; only in the copy test.sh makes
import AppKit
import ImageIO
import UniformTypeIdentifiers
import WebKit

/// Drives the real app: its window, menus, storage and quitting. `ValueTool --stage <name> --out <folder>` runs the
/// scripts in `Resources/e2e/<name>*.js` inside the page, reloading between them. Storage must be a temporary home.
@MainActor
final class Check: NSObject {
    static var current: Check?
    let app: AppDelegate, stage: String, out: URL
    var failed = 0, exported: [(name: String, data: Data)] = [], saveAs: String?, chosen: [URL] = []
    lazy var exportTo = out.appending(path: "export-\(stage).png")
    var page: Page { app.page }
    var window: NSWindow { app.window }

    init(_ app: AppDelegate) {
        func arg(_ name: String) -> String {
            let a = CommandLine.arguments; guard let i = a.firstIndex(of: name), i + 1 < a.count else { fatalError("missing \(name)") }; return a[i + 1]
        }
        self.app = app; stage = arg("--stage"); out = URL(fileURLWithPath: arg("--out"), isDirectory: true)
        // Never the real photos: storage has to be the temporary home test.sh sets, or a test app's sandbox.
        let home = ProcessInfo.processInfo.environment["CFFIXED_USER_HOME"] ?? "-", store = Library.standard.path
        guard store.hasPrefix(home + "/") || store.contains("/Containers/local.valuetool.") else { fatalError("refusing to test on \(store)") }
        super.init(); isolateApp(); ownSaves()
        // The tests hand their events straight to the page, so any that come through the app are someone's real mouse.
        NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .mouseEntered, .mouseExited, .leftMouseDown, .leftMouseUp, .leftMouseDragged, .rightMouseDown, .rightMouseUp, .scrollWheel, .magnify, .cursorUpdate]) { _ in nil }
        try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        let on = { (n: Notification.Name, f: @escaping @MainActor () -> Void) in
            _ = NotificationCenter.default.addObserver(forName: n, object: nil, queue: nil) { _ in MainActor.assumeIsolated { f() } }
        }
        // Never takes the keyboard or shows more than a trace: no Dock icon, nearly invisible, clicks fall through.
        on(NSApplication.willFinishLaunchingNotification) { NSApp.setActivationPolicy(.prohibited) }
        on(NSWindow.didUpdateNotification) { for w in NSApp.windows where w.alphaValue > 0.01 { w.alphaValue = 0.01; w.ignoresMouseEvents = true } }
        on(NSApplication.willTerminateNotification) { [self] in finish() }
        if stage == "broken" { checkBroken(); return }
        if stage == "again" { app.application(NSApp, open: [photo("early", .png)]) }      // opened before there is a page
        Task { await run() }
    }
    func expect(_ ok: Bool, _ what: String, _ detail: Any? = nil) {
        print((ok ? "ok    " : "FAIL  ") + what + (detail.map { "  (\($0))" } ?? "")); fflush(stdout); if !ok { failed += 1 }
    }
    private var finished = false
    var last: () -> Void = {}
    func finish() { if !finished { finished = true; last(); print(failed == 0 ? "Stage \(stage) passed" : "Stage \(stage): \(failed) failed"); fflush(stdout) } }

    func until(_ seconds: Double = 30, _ done: () -> Bool) async -> Bool {
        for _ in 0..<Int(seconds * 50) { if done() { return true }; try? await Task.sleep(for: .milliseconds(20)) }
        return done()
    }
    private var saved = 0
    func saveCoverage(_ view: WKWebView) async {
        guard let text = try? await view.callAsyncJavaScript("return await window.readCoverage?.() ?? null", contentWorld: .page) as? String else { return }
        saved += 1; let dir = out.appending(path: "js"); try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? Data(text.utf8).write(to: dir.appending(path: "\(stage)-\(saved).json"))
    }
    func scripts() -> [URL] {
        let all = (try? FileManager.default.contentsOfDirectory(at: Bundle.main.resourceURL!.appending(path: "e2e"), includingPropertiesForKeys: nil)) ?? []
        return all.filter { $0.lastPathComponent.hasPrefix(stage + "-") }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }
    /// Runs one script in the page. It reports through `check(name, ok, detail)`.
    func play(_ script: URL, in view: WKWebView) async {
        let read = { (u: URL) in (try? String(contentsOf: u, encoding: .utf8)) ?? "" }
        do { _ = try await view.callAsyncJavaScript(read(Bundle.main.resourceURL!.appending(path: "e2e/helpers.js")) + "\n" + read(script), contentWorld: .page) }
        catch { expect(false, script.lastPathComponent, (error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error) }
        await saveCoverage(view)
    }

    private func run() async {
        guard await until(10, { app.page != nil && app.window != nil }) else { return expect(false, "app starts") }
        if stage == "browser" { await checkUnits(); await checkBrowser(); return event { NSApp.terminate(nil) } }
        if stage == "again" { expect(window.frame.size == NSSize(width: 950, height: 640), "the window keeps its size", window.frame) }
        window.level = .floating; window.setFrameOrigin(NSPoint(x: 40, y: 40)); window.setContentSize(NSSize(width: 1320, height: 820)); window.orderFrontRegardless()
        isolate(page.view)
        page.view.configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "test")
        page.choosePhotos = { [self] in chosen }
        page.chooseExport = { [self] name in saveAs = name; return exportTo }
        expect(await until { page.isReady }, "\(stage): page starts")
        if scripts().isEmpty { expect(false, "\(stage) has scripts") }
        for (n, script) in scripts().enumerated() {
            if n > 0 { page.load(); expect(await until { page.isReady }, "\(stage): page restarts") }
            await play(script, in: page.view)
        }
        await leave()
    }

    // MARK: What scripts can ask for

    func photo(_ name: String, _ type: UTType, orientation: Int = 6) -> URL {      // wide, tagged as rotated like a phone's portrait photo
        let c = CGContext(data: nil, width: 600, height: 400, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        for i in 0..<6 { c.setFillColor(gray: CGFloat(i) / 5, alpha: 1); c.fill(CGRect(x: i * 100, y: 0, width: 100, height: 400)) }
        let url = out.appending(path: name + "." + type.preferredFilenameExtension!)
        let d = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(d, c.makeImage()!, [kCGImagePropertyOrientation: orientation] as CFDictionary)
        expect(CGImageDestinationFinalize(d), "made \(url.lastPathComponent)"); return url
    }
    /// WebKit asks which buttons are down on the real mouse. Someone may be using it, so the tests answer instead.
    static var buttons = 0
    func isolateApp() {
        // Test windows keep their size on small screens, such as those of GitHub's machines.
        let asked: @convention(block) (AnyObject, NSRect, NSScreen?) -> NSRect = { _, r, _ in r }
        method_setImplementation(class_getInstanceMethod(NSWindow.self, #selector(NSWindow.constrainFrameRect(_:to:)))!, imp_implementationWithBlock(asked))
        let mine: @convention(block) (AnyObject) -> Int = { _ in Check.buttons }
        method_setImplementation(class_getClassMethod(NSEvent.self, #selector(getter: NSEvent.pressedMouseButtons))!, imp_implementationWithBlock(mine))
    }
    /// WebKit draws slowly in windows it believes are covered, and follows the real mouse. Neither may disturb the tests.
    func isolate(_ view: WKWebView) {
        view.setValue(false, forKey: "windowOcclusionDetectionEnabled")
        let nothing: @convention(block) (AnyObject, NSEvent) -> Void = { _, _ in }      // moves only ever arrive through a tracking area
        for owner in view.trackingAreas.compactMap(\.owner) { for s in ["mouseMoved:", "mouseEntered:", "mouseExited:"] {
            if let m = class_getInstanceMethod(type(of: owner as AnyObject), Selector((s))) { method_setImplementation(m, imp_implementationWithBlock(nothing)) }
        } }
    }
    /// File panels answer with files in the test folder, whatever they show: it would otherwise be the real Documents.
    var savedFile: URL { out.appending(path: "saved.png") }
    func ownSaves() {
        let file = savedFile as NSURL, mine: @convention(block) (AnyObject) -> NSURL = { _ in file }
        method_setImplementation(class_getInstanceMethod(NSSavePanel.self, #selector(getter: NSSavePanel.url))!, imp_implementationWithBlock(mine))
        let picked: @convention(block) (AnyObject) -> NSArray = { [self] _ in chosen as NSArray }
        method_setImplementation(class_getInstanceMethod(NSOpenPanel.self, #selector(getter: NSOpenPanel.urls))!, imp_implementationWithBlock(picked))
    }
    func mouse(_ m: [String: Any], _ view: NSView) async {
        let points = m["points"] as! [[Double]], clicks = m["clicks"] as? Int ?? 1, cmd = m["mods"] as? String == "cmd"
        func send(_ type: NSEvent.EventType, _ p: [Double], _ n: Int) {
            let e = NSEvent.mouseEvent(with: type, location: view.convert(NSPoint(x: p[0], y: p[1]), to: nil), modifierFlags: cmd ? .command : [],
                                       timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: view.window!.windowNumber, context: nil,
                                       eventNumber: 0, clickCount: n, pressure: type == .leftMouseUp ? 0 : 1)!
            Check.buttons = type == .leftMouseUp || type == .rightMouseUp ? 0 : type == .rightMouseDown ? 2 : 1
            switch type {
            case .leftMouseDown: view.mouseDown(with: e); case .leftMouseUp: view.mouseUp(with: e)
            case .rightMouseDown: view.rightMouseDown(with: e); case .rightMouseUp: view.rightMouseUp(with: e)
            default: view.mouseDragged(with: e)
            }
        }
        if m["right"] as? Bool == true { send(.rightMouseDown, points[0], 1); send(.rightMouseUp, points[0], 1); return }
        for n in 1...clicks {
            send(.leftMouseDown, points[0], n)
            for p in points.dropFirst() { try? await Task.sleep(for: .milliseconds(40)); send(.leftMouseDragged, p, n) }
            if let hold = m["hold"] as? Int { try? await Task.sleep(for: .milliseconds(hold)) }
            if let name = m["snapshot"] as? String { await snap(name, page.view) }
            send(.leftMouseUp, points.last!, n)
        }
    }
    func key(_ m: [String: Any]) -> Bool {
        let text = m["text"] as! String, mods = m["mods"] as? String ?? ""
        var flags: NSEvent.ModifierFlags = []
        if mods.contains("cmd") { flags.insert(.command) }; if mods.contains("shift") { flags.insert(.shift) }; if mods.contains("ctrl") { flags.insert(.control) }
        func event(_ t: NSEvent.EventType) -> NSEvent {
            NSEvent.keyEvent(with: t, location: .zero, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                             context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: m["again"] as? Bool ?? false, keyCode: UInt16(m["code"] as? Int ?? 0))!
        }
        if flags.contains(.command) { return NSApp.mainMenu!.performKeyEquivalent(with: event(.keyDown)) }     // as the menu bar does
        window.makeFirstResponder(page.view); page.view.keyDown(with: event(.keyDown)); page.view.keyUp(with: event(.keyUp)); return true
    }
    /// For the window's own items: a background app like this one may have no active window for them to reach.
    func windowMenu(_ title: String) -> Bool {
        guard let item = NSApp.mainMenu!.items.lazy.flatMap({ $0.submenu!.items }).first(where: { $0.title == title }) else { return false }
        return NSApp.sendAction(item.action!, to: window, from: item)
    }
    func menu(_ title: String) -> Bool {
        for top in NSApp.mainMenu!.items { if let i = top.submenu!.items.firstIndex(where: { $0.title == title }) { top.submenu!.performActionForItem(at: i); return true } }
        return false
    }
    func snap(_ name: String, _ view: WKWebView) async {
        guard let image = try? await view.takeSnapshot(configuration: nil), let tiff = image.tiffRepresentation,
              let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) else { return expect(false, "snapshot \(name)") }
        try? png.write(to: out.appending(path: name + ".png"))
    }
    func folders() -> [URL] { (try? FileManager.default.contentsOfDirectory(at: page.library.root, includingPropertiesForKeys: nil)) ?? [] }
}

extension Check: WKScriptMessageHandlerWithReply {
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        let m = message.body as! [String: Any], fm = FileManager.default
        switch m["op"] as! String {
        case "report": expect(m["ok"] as? Bool == true, "\(stage): \(m["name"]!)", m["ok"] as? Bool == true ? nil : m["detail"])
        case "mouse": await mouse(m, message.webView!)
        case "key": return (key(m), nil)
        case "menu": return (menu(m["title"] as! String), nil)
        case "interval": return (NSEvent.doubleClickInterval * 1000, nil)
        case "resize": window.setContentSize(NSSize(width: m["w"] as! Double, height: m["h"] as! Double)); return ([window.contentLayoutRect.width, window.contentLayoutRect.height], nil)
        case "dark": window.appearance = NSAppearance(named: m["on"] as! Bool ? .darkAqua : .aqua)
        case "snapshot": await snap(m["name"] as! String, message.webView!)
        case "photo":                                   // makes a photo and returns it, for scripts to drop or paste
            let url = photo(m["name"] as! String, UTType(filenameExtension: m["type"] as! String)!)
            return ((try! Data(contentsOf: url)).base64EncodedString(), nil)
        case "copy": let to = out.appending(path: m["to"] as! String); try? fm.removeItem(at: to); try! fm.copyItem(at: out.appending(path: m["name"] as! String), to: to)
        case "choose": chosen = (m["names"] as! [String]).map { out.appending(path: $0) }
        case "open": app.application(NSApp, open: (m["names"] as! [String]).map { out.appending(path: $0) })
        case "exported":
            defer { saveAs = nil }
            let image = (try? Data(contentsOf: exportTo)).flatMap(NSBitmapImageRep.init(data:))
            return (["name": saveAs ?? "", "w": image?.pixelsWide ?? 0, "h": image?.pixelsHigh ?? 0], nil)
        case "exportTo": exportTo = out.appending(path: m["path"] as! String)
        case "stored":                                  // what is really on disk
            return (folders().map { f in
                let info = (try? Data(contentsOf: f.appending(path: "info.json"))).flatMap { try? JSONSerialization.jsonObject(with: $0) } ?? [String: Any]()
                return ["info": info, "bytes": (try? Data(contentsOf: f.appending(path: "photo")))?.count ?? 0]
            }, nil)
        case "write":                                   // changes a stored photo behind the app's back
            let f = page.library.root.appending(path: m["id"] as! String)
            if let t = m["photo"] as? String { try! Data(t.utf8).write(to: f.appending(path: "photo")) }
            if let t = m["info"] as? String { try! fm.createDirectory(at: f, withIntermediateDirectories: true); try! Data(t.utf8).write(to: f.appending(path: "info.json")) }
            if m["remove"] as? Bool == true { try! fm.removeItem(at: f.appending(path: "photo")) }
        case "lock": for f in folders() + [page.library.root] { try! fm.setAttributes([.posixPermissions: m["on"] as! Bool ? 0o500 : 0o700], ofItemAtPath: f.path) }
        default: return (nil, "unknown test request")
        }
        return (true, nil)
    }
}
#endif
