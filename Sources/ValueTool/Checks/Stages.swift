#if CHECKS
import AppKit
import WebKit

/// The parts that are not a script in the page: file panels, storage, starting without storage, the browser version, quitting.
extension Check {
    // MARK: Quitting, each stage in its own way

    /// As a real click or key would: from the run loop. Quitting and panels wait inside such an event, and from a task
    /// they would block every other task while they do.
    func event(_ f: @escaping @MainActor () -> Void) {
        RunLoop.main.add(Timer(timeInterval: 0.01, repeats: false) { _ in MainActor.assumeIsolated { f() } }, forMode: .common)
    }

    func leave() async {
        if stage == "panels" { checkMenus(); await checkPanels(); await checkPage(); await checkCrash() }
        let done = "document.body.dataset.saved = 1; window.never = new Promise(() => {}); valueTool.flush = () => never"
        switch stage {
        case "photos":                                   // straight after a change, which has to be saved first
            _ = try? await page.view.callAsyncJavaScript("document.querySelector('#more').click()", contentWorld: .page)
            await saveCoverage(page.view); window.setFrame(NSRect(x: 60, y: 60, width: 950, height: 640), display: true)      // "again" looks for this
            expect(app.applicationShouldTerminateAfterLastWindowClosed(NSApp), "closing the window quits")
            event { [self] in expect(menu("Quit Value Tool"), "Quit is in the menu") }
        case "again":                                    // closing the window has to save the last change too; "last" looks for it
            await saveCoverage(page.view)
            _ = try? await page.view.callAsyncJavaScript("document.querySelector('#more').click()", contentWorld: .page)
            event { [self] in
                expect(windowMenu("Close"), "Close is in the menu"); expect(!window.isVisible, "Close closes the window")
                NSApp.terminate(nil)                    // macOS does this itself, but not always for an app without a Dock icon
            }
        case "last":                                     // a page that never answers must not keep the app open
            await saveCoverage(page.view)
            _ = try? await page.view.callAsyncJavaScript(done, contentWorld: .page)
            let asked = Date()
            last = { [self] in let s = Date().timeIntervalSince(asked); expect(s > 2.5 && s < 5, "a page that hangs delays quitting by 3 seconds at most", s) }
            event { NSApp.terminate(nil) }
            try? await Task.sleep(for: .milliseconds(500))
            expect(app.applicationShouldTerminate(NSApp) == .terminateLater, "asking to quit twice still waits")
        default: event { NSApp.terminate(nil) }
        }
        try? await Task.sleep(for: .seconds(8)); expect(false, "the app quits"); finish(); exit(1)
    }

    /// Every menu item, its shortcut, and that something answers it. The system's own (Hide, Full Screen, Copy…) are not run.
    func checkMenus() {
        let all = NSApp.mainMenu!.items.flatMap { $0.submenu!.items }.filter { !$0.isSeparatorItem }
        let mark: [(NSEvent.ModifierFlags, String)] = [(.control, "^"), (.option, "⌥"), (.shift, "⇧"), (.command, "⌘")]
        let found = all.map { i in i.title + (i.keyEquivalent.isEmpty ? "" : " " + mark.filter { i.keyEquivalentModifierMask.contains($0.0) }.map(\.1).joined() + i.keyEquivalent) }
        let expected = ["About Value Tool", "Hide Value Tool ⌘h", "Hide Others ⌥⌘h", "Show All", "Quit Value Tool ⌘q", "Add Photo… ⌘o", "Rename Photo", "Export… ⌘e", "Close ⌘w",
                        "Undo ⌘z", "Redo ⇧⌘z", "Cut ⌘x", "Copy ⌘c", "Paste ⌘v", "Select All ⌘a", "Add Tone ⌘]", "Remove Tone ⌘[", "Show or Hide Grid ⌘'",
                        "Enter Full Screen ^⌘f", "Minimize ⌘m", "Zoom"]
        expect(expected.allSatisfy(found.contains), "every menu item is there, with its shortcut", expected.filter { !found.contains($0) })
        let web = Set(["Undo", "Redo", "Cut", "Copy", "Paste", "Select All"])      // WebKit answers these in the page
        let deaf = all.filter { i in expected.contains { $0.hasPrefix(i.title) } && !web.contains(i.title) && NSApp.target(forAction: i.action!, to: i.target, from: i) == nil && !window.responds(to: i.action!) }
        expect(deaf.isEmpty, "and each does something", deaf.map(\.title))
        expect(web.subtracting(["Undo", "Redo"]).allSatisfy { t in page.view.responds(to: all.first { $0.title == t }!.action!) }, "the page takes Cut, Copy, Paste and Select All")
        expect(window.contentMinSize == NSSize(width: 900, height: 560), "the window can't be made too small")
    }

    // MARK: Real open and save panels, answered from here

    func checkPanels() async {
        page.choosePhotos = nil; page.chooseExport = nil
        let photos = { self.folders().count }, before = photos()
        func panel(_ title: String) async -> NSSavePanel? {
            expect(menu(title), "\(title) is in the menu")
            _ = await until { self.window.attachedSheet != nil }
            return window.attachedSheet as? NSSavePanel
        }
        for ok in [false, true] {
            if let p = await panel("Export…") {
                expect(p.nameFieldStringValue.hasSuffix(" – Value Tool.png") && p.allowedContentTypes == [.png], "the save panel suggests a name", p.nameFieldStringValue)
                window.endSheet(p, returnCode: ok ? .OK : .cancel)
            } else { expect(false, "the save panel opens") }
            let written = { NSImage(contentsOf: self.savedFile) != nil }
            if ok { expect(await until { written() }, "saving writes the picture") }
            else { try? await Task.sleep(for: .milliseconds(400)); expect(!written(), "cancelling saves nothing") }
        }
        if let p = await panel("Add Photo…") as? NSOpenPanel {
            expect(p.allowsMultipleSelection && p.allowedContentTypes == [.image], "the open panel takes several pictures")
            window.endSheet(p, returnCode: .cancel)
        } else { expect(false, "the open panel opens") }
        _ = await until { self.window.attachedSheet == nil }
        expect(photos() == before, "cancelling adds nothing")
        try? await Task.sleep(for: .milliseconds(500))  // the page is told of the cancel a moment later
        chosen = [photo("picked", .png), photo("picked too", .jpeg)]
        if let p = await panel("Add Photo…") { window.endSheet(p, returnCode: .OK) } else { expect(false, "the open panel opens again") }
        expect(await until { photos() == before + 2 }, "opening two pictures adds both", photos())
        page.choosePhotos = { [self] in chosen }; page.chooseExport = { [self] name in saveAs = name; return exportTo }
    }

    // MARK: What the page may and may not do

    func checkPage() async {
        func js(_ s: String) async -> Any? { try? await page.view.callAsyncJavaScript(s, contentWorld: .page) }
        expect(await js("location.href = 'https://example.com/'; await new Promise(r => setTimeout(r, 300)); return location.protocol") as? String == "valuetool:", "the window never leaves its own page")
        let loose = Page(library: page.library, dataStore: .nonPersistent()), before = folders().count      // a page that is in no window
        var ready = false; loose.onReady = { ready = true }
        await loose.flush()                             // nothing to save yet, and nothing to wait for
        expect(!loose.isReady, "a page that is still loading has nothing to save")
        expect(await until { ready && loose.isReady }, "a page says when it is ready")
        _ = try? await loose.view.callAsyncJavaScript("await new Promise(r => setTimeout(r, 1500))", contentWorld: .page)
        loose.click("#export"); loose.click("#add")
        try? await Task.sleep(for: .milliseconds(1200))
        expect(window.attachedSheet == nil && folders().count == before, "without a window there are no panels, and nothing breaks")
        page.webView(page.view, stop: StoppedTask())
    }

    func checkCrash() async {
        await saveCoverage(page.view)
        page.view.perform(Selector(("_killWebContentProcess")))
        expect(await until { !self.page.isReady }, "a crashed page is noticed")
        expect(await until { self.page.isReady }, "and loads again")
        _ = try? await page.view.callAsyncJavaScript("await new Promise(r => setTimeout(r, 1500))", contentWorld: .page)
        let count = try? await page.view.callAsyncJavaScript("return document.querySelectorAll('#studies li').length", contentWorld: .page) as? Int
        expect(count == folders().count && count != 0, "with every photo", count)
    }

    // MARK: Starting without storage

    func checkBroken() {
        // test.sh put a file where the photos folder should go
        let timer = Timer(timeInterval: 0.2, repeats: true) { [self] t in
            MainActor.assumeIsolated {
                guard let alert = NSApp.modalWindow else { return }
                t.invalidate(); alert.alphaValue = 0.01
                expect(app.page == nil, "without storage there is no page, only an explanation"); NSApp.stopModal()
            }
        }
        RunLoop.main.add(timer, forMode: .common)
    }

    // MARK: Saved photos on disk

    func checkUnits() async {
        let root = out.appending(path: "library-\(UUID().uuidString)"), fm = FileManager.default
        func fails(_ f: () throws -> Void) -> Bool { do { try f(); return false } catch { return true } }
        guard let library = try? Library(root: root) else { return expect(false, "library is created") }
        let id = UUID().uuidString, bytes = Data([1, 2, 3])
        expect((try? library.list()) == [], "a new library is empty")
        expect(!fails { try library.put(id: id, info: "one", photo: bytes) } && (try? library.photo(id)) == bytes, "a photo is stored as it is")
        expect(fm.fileExists(atPath: root.appending(path: id.lowercased()).path), "in a folder with a lowercase name")
        expect(!fails { try library.put(id: id, info: "two", photo: nil) } && (try? library.list()) == ["two"] && (try? library.photo(id)) == bytes, "a change keeps the photo")
        expect(fails { try library.put(id: UUID().uuidString, info: "x", photo: nil) }, "details without a photo are refused")
        try? fm.createDirectory(at: root.appending(path: "stray"), withIntermediateDirectories: true)
        expect((try? library.list()) == ["two"], "stray folders are skipped")
        for odd in ["../../etc", "", "a/b", ".."] {
            expect(fails { _ = try library.photo(odd) } && fails { try library.delete(odd) } && fails { try library.put(id: odd, info: "", photo: bytes) }, "“\(odd)” is not a photo")
        }
        expect(!fails { try library.delete(id) } && (try? library.list()) == [] && fails { try library.delete(id) }, "delete removes it, once")
        try? Data().write(to: out.appending(path: "a-file"))
        expect(fails { _ = try Library(root: out.appending(path: "a-file/Photos")) }, "a library that can't be created says so")
    }

    // MARK: The same page in a browser, without the Mac app behind it

    func checkBrowser() async {
        let files = Files(), c = WKWebViewConfiguration()        // served by test.sh, stored in the temporary home
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "test")
        let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1320, height: 820), configuration: c), w = NSWindow(contentRect: view.frame, styleMask: .borderless, backing: .buffered, defer: false)
        isolate(view); view.navigationDelegate = files; w.contentView = view; w.level = .floating; w.alphaValue = 0.01; w.ignoresMouseEvents = true; w.isReleasedWhenClosed = false; w.orderFrontRegardless()
        let home = URL(string: ProcessInfo.processInfo.environment["VALUETOOL_WEB"]!)!
        for script in scripts() {
            files.loaded = false; view.load(URLRequest(url: home))
            expect(await until { files.loaded }, "browser: page loads")
            _ = try? await view.callAsyncJavaScript("while (!document.querySelector('#example').onclick) await new Promise(r => setTimeout(r, 10))", contentWorld: .page)
            await play(script, in: view)
        }
        let got = files.downloads.first.flatMap { try? Data(contentsOf: $0) }.flatMap(NSBitmapImageRep.init(data:))
        expect(files.downloads.first?.lastPathComponent.hasSuffix(" – Value Tool.png") == true && (got?.pixelsWide ?? 0) > 1000, "browser: export downloads the picture", files.downloads)
        w.close()
    }
}

/// Notices when the page has loaded, and collects downloads.
@MainActor
final class Files: NSObject, WKNavigationDelegate, WKDownloadDelegate {
    var loaded = false, downloads: [URL] = []
    func webView(_ v: WKWebView, didFinish n: WKNavigation!) { loaded = true }
    func webView(_ v: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy { a.shouldPerformDownload ? .download : .allow }
    func webView(_ v: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String) async -> URL? {
        let dir = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString); try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        downloads.append(dir.appending(path: name)); return downloads.last
    }
}

/// WebKit only calls `stop` when a load is dropped half way, which can't happen here: every answer is sent at once.
final class StoppedTask: NSObject, WKURLSchemeTask {
    let request = URLRequest(url: URL(string: "valuetool://app/")!)
    func didReceive(_ response: URLResponse) { fatalError("nothing is sent") }
    func didReceive(_ data: Data) { fatalError("nothing is sent") }
    func didFinish() { fatalError("nothing is sent") }
    func didFailWithError(_ error: Error) { fatalError("nothing is sent") }
}
#endif
