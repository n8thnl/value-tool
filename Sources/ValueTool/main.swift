import AppKit
import WebKit

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    var page: Page!, window: NSWindow!

    func applicationDidFinishLaunching(_ n: Notification) {
        do {
            page = Page(library: try Library(root: Library.standard), dataStore: .default())
        } catch {
            NSAlert(error: error).runModal(); return NSApp.terminate(nil)
        }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1320, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Value Tool"
        window.contentView = page.view
        window.contentMinSize = NSSize(width: 900, height: 560)
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("Main")
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(page.view)
        NSApp.activate()
        if !early.isEmpty { page.open(early); early = [] }
    }
    private var early: [URL] = []
    func application(_ a: NSApplication, open urls: [URL]) { if page == nil { early += urls } else { page.open(urls) } }
    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true }

    private var quitting = false
    func applicationShouldTerminate(_ a: NSApplication) -> NSApplication.TerminateReply {
        guard let page, page.isReady, !quitting else { return quitting ? .terminateLater : .terminateNow }
        quitting = true
        var replied = false
        let reply = { if !replied { replied = true; a.reply(toApplicationShouldTerminate: true) } }
        Task { await page.flush(); reply() }            // save the last change first, but never hang
        Task { try? await Task.sleep(for: .seconds(3)); reply() }
        return .terminateLater
    }

    @objc func addPhoto() { page.click("#add") }
    @objc func exportPicture() { page.click("#export") }
    @objc func renamePhoto() { page.click("#title") }
    @objc func toggleGrid() { page.click("[data-k=\"grid.on\"]") }
    @objc func addTone() { page.click("#more") }
    @objc func removeTone() { page.click("#fewer") }
}

@MainActor
func makeMenu(_ d: AppDelegate) -> NSMenu {
    let bar = NSMenu()
    func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
        let m = NSMenu(title: title), holder = NSMenuItem()
        items.forEach(m.addItem); holder.submenu = m; bar.addItem(holder); return m
    }
    func item(_ title: String, _ action: Selector, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, own: Bool = false) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.keyEquivalentModifierMask = mods; if own { i.target = d }; return i
    }
    let line = { NSMenuItem.separator() }
    _ = menu("Value Tool", [
        item("About Value Tool", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), line(),
        item("Hide Value Tool", #selector(NSApplication.hide(_:)), "h"),
        item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
        item("Show All", #selector(NSApplication.unhideAllApplications(_:))), line(),
        item("Quit Value Tool", #selector(NSApplication.terminate(_:)), "q")])
    _ = menu("File", [
        item("Add Photo…", #selector(AppDelegate.addPhoto), "o", own: true),
        item("Rename Photo", #selector(AppDelegate.renamePhoto), own: true),
        item("Export…", #selector(AppDelegate.exportPicture), "e", own: true), line(),
        item("Close", #selector(NSWindow.performClose(_:)), "w")])
    _ = menu("Edit", [
        item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), line(),
        item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
        item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")])
    _ = menu("View", [
        item("Add Tone", #selector(AppDelegate.addTone), "]", own: true),
        item("Remove Tone", #selector(AppDelegate.removeTone), "[", own: true),
        item("Show or Hide Grid", #selector(AppDelegate.toggleGrid), "'", own: true), line(),
        item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])])
    NSApp.windowsMenu = menu("Window", [
        item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Zoom", #selector(NSWindow.performZoom(_:)))])
    return bar
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    #if !APPSTORE
    let args = CommandLine.arguments
    if let i = args.firstIndex(of: "--check"), i + 1 < args.count {
        app.setActivationPolicy(.accessory)
        let check = Check(out: URL(fileURLWithPath: args[i + 1]))
        Task { exit(await check.run() ? 0 : 1) }
        return app.run()
    }
    #endif
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    app.mainMenu = makeMenu(delegate)
    withExtendedLifetime(delegate) { app.run() }
}
