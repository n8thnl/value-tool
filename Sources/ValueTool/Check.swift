#if !APPSTORE                                          // left out of the App Store build
import AppKit
import ImageIO
import UniformTypeIdentifiers
import WebKit

/// `ValueTool --check <folder>` runs the real page with throwaway storage and writes pictures of the window there.
@MainActor
final class Check {
    let out: URL
    private var failed = 0, page: Page!, window: NSWindow!
    init(out: URL) { self.out = out }

    private func expect(_ ok: Bool, _ what: String, _ detail: Any? = nil) {
        print((ok ? "ok    " : "FAIL  ") + what + (detail.map { "  (\($0))" } ?? "")); if !ok { failed += 1 }
    }
    private func js(_ body: String) async -> Any? {
        do { return try await page.view.callAsyncJavaScript(Self.helpers + body, contentWorld: .page) }
        catch { expect(false, "script", error); return nil }
    }
    private static let helpers = """
    const q = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms));
    const blocks = () => document.querySelectorAll('#scale button').length, count = () => document.querySelectorAll('#studies li').length;
    const at = i => { const r = document.querySelectorAll('.divider')[i].getBoundingClientRect(); return r.left + r.width / 2; };

    """
    private func ready() async -> Bool {
        for _ in 0..<100 { if page.isReady { return true }; try? await Task.sleep(for: .milliseconds(100)) }
        return false
    }
    private func snap(_ name: String) async {
        guard let image = try? await page.view.takeSnapshot(configuration: nil), let tiff = image.tiffRepresentation,
              let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) else { return expect(false, "snapshot \(name)") }
        try? png.write(to: out.appending(path: name + ".png"))
    }
    /// Sends real mouse events straight to the page (the desktop's pointer is not involved), unlike scripted ones, so
    /// WebKit's own behaviour such as text selection happens too. Points are in page coordinates. Returns what got selected.
    private func mouse(_ points: [(Double, Double)], clicks: Int = 1, snapshot: String? = nil) async -> [String] {
        _ = await js("""
        getSelection().removeAllRanges(); window.picked = [];
        window.watch ??= document.addEventListener('selectionchange', () => { const s = getSelection(); if (s.type === 'Range') picked.push(s.anchorNode.nodeName + ' to ' + s.focusNode.nodeName); }) ?? 1;
        """)
        func send(_ type: NSEvent.EventType, _ p: (Double, Double), _ n: Int) {
            let e = NSEvent.mouseEvent(with: type, location: NSPoint(x: p.0, y: page.view.bounds.height - p.1), modifierFlags: [],
                                       timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
                                       eventNumber: 0, clickCount: n, pressure: type == .leftMouseUp ? 0 : 1)!
            switch type { case .leftMouseDown: page.view.mouseDown(with: e); case .leftMouseUp: page.view.mouseUp(with: e); default: page.view.mouseDragged(with: e) }
        }
        for n in 1...clicks {
            send(.leftMouseDown, points[0], n)
            for p in points.dropFirst() { try? await Task.sleep(for: .milliseconds(40)); send(.leftMouseDragged, p, n) }
            if let snapshot { await snap(snapshot) }
            send(.leftMouseUp, points.last!, n)
        }
        return await js("await wait(150); return [...new Set(picked)]") as? [String] ?? ["no answer"]
    }
    /// A wide picture tagged as rotated, the way phones store portrait photos.
    private func rotatedPhoto(_ type: UTType, _ name: String) -> URL {
        let c = CGContext(data: nil, width: 600, height: 400, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        for i in 0..<6 { c.setFillColor(gray: CGFloat(i) / 5, alpha: 1); c.fill(CGRect(x: i * 100, y: 0, width: 100, height: 400)) }
        let url = out.appending(path: name)
        let d = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(d, c.makeImage()!, [kCGImagePropertyOrientation: 6] as CFDictionary)
        expect(CGImageDestinationFinalize(d), "made \(name)")
        return url
    }

    private func checkRenaming() async {
        func spot(_ target: String) async -> (Double, Double) {
            let p = await js("const r = \(target).getBoundingClientRect(); return [r.left + Math.min(30, r.width / 2), r.top + r.height / 2]") as? [Double] ?? [0, 0]
            return (p[0], p[1])
        }
        let type = """
        const names = () => [q('#studies .on b').textContent, q('#title').textContent, document.title.replace(' – Value Tool', '')].join('|');
        const enter = async (text, key) => {
            const i = q('#studies input, #title input'); if (!i) return 'no box'; i.focus(); i.select();
            document.execCommand('insertText', false, text);
            if (key === 'blur') i.blur(); else i.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            await wait(150); return (q('#studies input, #title input') ? 'still open ' : '') + names();
        };

        """
        func edit(_ text: String, _ key: String) async -> String { await js(type + "return enter(\(quoted(text)), '\(key)')") as? String ?? "script error" }
        func quoted(_ s: String) -> String { String(data: try! JSONEncoder().encode(s), encoding: .utf8)! }
        func same(_ s: String) -> String { [s, s, s].joined(separator: "|") }

        _ = await mouse([await spot("q('#title')")])
        var got = await edit("From the top bar", "Enter")
        expect(got == same("From the top bar"), "rename from the top bar, Enter saves", got)
        let boxed = "return !!q('.rename')", listed = "return !q('.rename') && document.activeElement === q('#studies') && !!q('#studies .on')"
        let pause = Int(NSEvent.doubleClickInterval * 1000)
        func after(_ ms: Int, _ body: String) async -> Bool { await js("await wait(\(ms)); " + body) as? Bool ?? false }
        expect(await js(listed) as? Bool == true, "after saving, the list has focus")
        await snap("6-before")
        _ = await mouse([await spot("q('#studies .on b')")])
        let early = await js(boxed) as? Bool, late = await after(pause + 100, boxed)
        expect(early == false && late, "a click on the selected name edits it after a pause", [early, late])
        expect(await js("const i = q('#studies input'); return !!i && document.activeElement === i && i.selectionStart === 0 && i.selectionEnd === i.value.length") as? Bool == true, "the whole name is selected")
        await snap("6-renaming")
        let sizes = await js("""
        const i = q('#studies input'), w = [i.offsetWidth]; i.focus();
        for (const t of ['A', 'A longer name', 'W'.repeat(80)]) { i.select(); document.execCommand('insertText', false, t); w.push(i.offsetWidth); }
        w.push(q('#sidebar').getBoundingClientRect().right - i.getBoundingClientRect().right > 3 ? 1 : 0); return w;
        """) as? [Int] ?? []
        expect(sizes.count == 5 && sizes[1] < sizes[2] && sizes[2] < sizes[3] && sizes[4] == 1, "the box grows with the text inside the panel", sizes)
        got = await edit("From the list", "blur")
        expect(got == same("From the list"), "rename from the list, leaving saves", got)
        _ = await mouse([await spot("q('#studies .on b')")], clicks: 2)
        expect(await after(pause + 200, boxed) == false, "a double-click on a name doesn't edit it")
        let name = await spot("q('#studies .on b')")
        _ = await mouse([name, (name.0 + 12, name.1), (name.0 + 25, name.1)])
        expect(await after(pause + 200, boxed) == false, "dragging from a name doesn't edit it")
        _ = await mouse([name]); _ = await mouse([await spot("q('#studies .on img')")])
        expect(await after(pause + 200, boxed) == false, "a click on the thumbnail doesn't, and stops a pending edit")
        _ = await mouse([await spot("q('#studies .on small')")])
        expect(await after(pause + 200, boxed) == false, "nor does a click elsewhere in the row")
        // Return as a real key press, so the browser's own handling happens too.
        func press(_ code: UInt16, _ text: String, again: Bool = false) {
            for type in [NSEvent.EventType.keyDown, .keyUp] {
                let e = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                                         context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: again && type == .keyDown, keyCode: code)!
                if type == .keyDown { page.view.keyDown(with: e) } else { page.view.keyUp(with: e) }
            }
        }
        window.makeFirstResponder(page.view)
        press(36, "\r")
        expect(await after(150, boxed), "Return in the list edits the name")
        press(36, "\r")
        expect(await after(200, listed), "Return saves, keeps the photo selected and doesn't edit again")
        press(36, "\r", again: true)
        expect(await after(150, boxed) == false, "holding Return doesn't edit again")
        for other in ["q('#more')", "q('#studies .del')", "q('[data-k=simplify]')", "q('#canvas')"] {
            let started = await js("\(other).focus(); \(other).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await wait(50); return !!q('.rename')") as? Bool
            expect(started == false, "Return on \(other) doesn't edit")
        }
        _ = await js("q('#studies').focus()"); press(36, "\r"); _ = await js("await wait(150)")
        expect(await js("""
        const i = q('#studies input'); if (!i) return false;
        for (const o of [{ isComposing: true }, { keyCode: 229 }]) i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...o }));
        return q('#studies input') === i;
        """) as? Bool == true, "Return that confirms input-method text doesn't save")
        got = await edit("Not this", "Escape")
        expect(got == same("From the list"), "Escape cancels a rename", got)
        expect(await js(listed) as? Bool == true, "after cancelling, the list has focus")
        for (text, part) in [("Beach.JPG", 5), ("Study v1.2", 10)] {
            page.click("#title"); _ = await js("await wait(100)"); _ = await edit(text, "Enter")
            page.click("#title")
            let range = await js("await wait(100); const i = q('.rename'), r = [i.selectionStart, i.selectionEnd]; i.blur(); return r") as? [Int]
            expect(range == [0, part], "\(text): only the part before an extension is selected", range)
        }
        page.click("#title"); _ = await js("await wait(100)"); _ = await edit("From the list", "Enter")
        page.click("#title")                            // as the Rename Photo menu item does
        _ = await js("await wait(150)")
        got = await edit("   ", "Enter")
        expect(got == same("From the list"), "an empty name keeps the old one", got)
        page.click("#title")
        let keys = await js("""
        await wait(150); const i = q('#title input'), before = [blocks(), q('[data-k="grid.on"]').checked]; if (!i) return 'no box';
        for (const key of ['[', ']', 'g', 'ArrowLeft']) i.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await wait(300); return JSON.stringify(before) === JSON.stringify([blocks(), q('[data-k="grid.on"]').checked]) ? 'ignored' : 'triggered';
        """) as? String
        expect(keys == "ignored", "typing a name triggers no shortcuts", keys)
        let long = String(repeating: "A very long name ", count: 20).trimmingCharacters(in: .whitespaces)
        got = await edit(long, "Enter")
        expect(got == same(long), "a long name is kept")
        expect(await js("""
        const s = q('#studies .on span'), t = q('#title'), e = q('#export').getBoundingClientRect(), side = q('#sidebar').getBoundingClientRect();
        return s.scrollWidth > s.clientWidth && s.getBoundingClientRect().right <= side.right && t.scrollWidth > t.clientWidth && t.getBoundingClientRect().right <= e.left && document.documentElement.scrollWidth <= innerWidth;
        """) as? Bool == true, "a long name is cut off tidily")
        var suggested: [String] = []
        page.chooseExport = { suggested.append($0); return nil }
        page.click("#export"); _ = await js("await wait(1200)")
        page.click("#title"); _ = await js("await wait(150)")
        let odd = "../a/b:c\\d*?\"<e>|f"
        got = await edit(odd, "Enter")
        expect(got == same(odd), "odd characters are kept in the name", got)
        page.click("#export"); _ = await js("await wait(1200)")
        page.chooseExport = nil
        expect(suggested.count == 2 && suggested[0].utf8.count < 250 && suggested[0].hasPrefix("A very long name") && suggested[1] == "-a-b-c-d-e-f – Value Tool.png", "exported files get a safe version of the name", suggested.last)
        page.click("#title"); _ = await js("await wait(150)")
        _ = await js(type + "const i = q('#title input'); if (i) { i.focus(); i.select(); document.execCommand('insertText', false, 'Kept name'); }")
        await page.flush()                              // quitting with the box still open
        page.load(); expect(await ready(), "page reloads")
        got = await js(type + "await wait(1200); return names()") as? String ?? "script error"
        expect(got == same("Kept name"), "a new name survives a restart, even one still being typed", got)
    }

    func run() async -> Bool {
        try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        let root = out.appending(path: "library-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: root) }
        guard let library = try? Library(root: root) else { return false }
        page = Page(library: library, dataStore: .nonPersistent())
        // Nearly invisible and click-through, but on screen so animation runs as it would for real.
        window = NSWindow(contentRect: NSRect(x: 40, y: 40, width: 1320, height: 820), styleMask: .borderless, backing: .buffered, defer: false)
        window.contentView = page.view; window.alphaValue = 0.01; window.ignoresMouseEvents = true; window.level = .floating
        window.orderFrontRegardless()
        let heic = rotatedPhoto(.heic, "portrait.heic"), jpeg = rotatedPhoto(.jpeg, "portrait.jpg")

        expect(await ready(), "page starts")
        await snap("1-welcome")
        expect(await js("q('#example').click(); await wait(2500); return blocks()") as? Int == 3, "example opens with 3 tones")
        expect(await js("q('#more').click(); await wait(900); return blocks()") as? Int == 4, "+ adds a tone")
        let moved = await js("""
        for (let a = NaN, n = 0; a !== at(1) && n < 30; n++) { a = at(1); await wait(150); }      // let the strip finish moving
        const d = document.querySelectorAll('.divider')[1]; d.setPointerCapture = () => {}; const x = at(1);
        const fire = (t, v) => d.dispatchEvent(new PointerEvent(t, { clientX: v, clientY: q('#scale').getBoundingClientRect().top + 9, pointerId: 1, bubbles: true }));
        fire('pointerdown', x); fire('pointermove', x + 60); await wait(1200); fire('pointerup', x + 60); await wait(500); delete d.setPointerCapture; return at(1) - x;
        """) as? Double ?? 0
        expect(abs(moved - 60) < 1.5, "tone bar divider drags", moved)
        let zoomed = await js("""
        const c = q('#canvas'), r = c.getBoundingClientRect(), pic = () => c.toDataURL().length, a = pic();
        const g = (t, s) => c.dispatchEvent(Object.assign(new Event(t, { cancelable: true }), { scale: s, clientX: r.left + r.width * .25, clientY: r.top + r.height / 2 }));
        g('gesturestart', 1); g('gesturechange', 3); const b = pic(); c.dispatchEvent(new MouseEvent('dblclick')); return [a !== b, a === pic()];
        """) as? [Bool]
        expect(zoomed == [true, true], "pinch zooms, double-click resets")
        let widths = await js("""
        const d = q('#edge'), s = q('#sidebar'), c = q('#canvas'), out = [s.offsetWidth]; d.setPointerCapture = () => {};
        const fire = (t, v) => d.dispatchEvent(new PointerEvent(t, { clientX: v, clientY: 300, pointerId: 1, bubbles: true }));
        const drag = async v => { fire('pointerdown', s.offsetWidth); fire('pointermove', v); fire('pointerup', v); await wait(100); out.push(s.offsetWidth); };
        await drag(5); await drag(900); d.dispatchEvent(new MouseEvent('dblclick')); await wait(100); out.push(s.offsetWidth); await drag(260);
        out.push(Math.abs(c.width - c.clientWidth * devicePixelRatio) <= 1 ? 1 : 0); delete d.setPointerCapture; return out;
        """) as? [Int]
        expect(widths == [200, 160, 360, 200, 260, 1], "Photos panel resizes within limits and resets", widths)
        expect(await js("return getComputedStyle(q('#canvas')).cursor + ' ' + getComputedStyle(q('#edge')).cursor") as? String == "auto col-resize", "cursors")
        // From the edge over the list, the empty space below it, the footer, the pictures, the tone bar and the inspector.
        var picked = await mouse([(259, 400), (250, 420), (120, 60), (100, 500), (100, 790), (700, 400), (700, 790), (1200, 300), (300, 500)], snapshot: "5-dragging")
        expect(picked.isEmpty, "dragging the Photos edge selects nothing", picked)
        let real = await js("return q('#sidebar').offsetWidth") as? Int
        expect(real == 301, "Photos edge follows a real mouse", real)
        picked = await mouse([(300, 400)], clicks: 2)
        expect(picked.isEmpty, "double-clicking the Photos edge selects nothing", picked)
        expect(await js("return q('#sidebar').offsetWidth") as? Int == 200, "a real double-click resets the panel")
        _ = await js("q('#edge').addEventListener('pointermove', e => q('#edge').dispatchEvent(new PointerEvent('pointercancel', { pointerId: e.pointerId })), { once: true })")
        picked = await mouse([(199, 400), (150, 300), (100, 500), (700, 400)])
        expect(picked.isEmpty, "a cancelled edge drag selects nothing", picked)
        expect(await js("return q('#edge').classList.contains('held')") as? Bool == false, "a cancelled edge drag lets go")
        _ = await js("q('#edge').dispatchEvent(new MouseEvent('dblclick')); await wait(100)")
        picked = await mouse([(199, 400), (230, 500), (259, 600)])
        for (name, spot) in [("histogram marker", "q('#histogram')"), ("tone bar divider", "document.querySelector('.divider')"), ("zoomed picture", "q('#canvas')")] {
            if name == "zoomed picture" { _ = await js("const c = q('#canvas'), r = c.getBoundingClientRect(); for (const [t, k] of [['gesturestart', 1], ['gesturechange', 3]]) c.dispatchEvent(Object.assign(new Event(t, { cancelable: true }), { scale: k, clientX: r.left + r.width * .25, clientY: r.top + r.height / 2 }))") }
            let c = await js("const r = \(spot).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]") as? [Double] ?? [0, 0]
            picked = await mouse([(c[0], c[1]), (c[0] + 20, c[1]), (700, 20), (120, 60), (100, 500), (1200, 500), (c[0] + 20, c[1])])
            expect(picked.isEmpty, "dragging a \(name) selects nothing", picked)
        }
        _ = await js("q('#canvas').dispatchEvent(new MouseEvent('dblclick'))")
        _ = await js("q('#title').click(); await wait(100)")
        let box = await js("const r = q('#title input').getBoundingClientRect(); getSelection().removeAllRanges(); q('#title input').setSelectionRange(0, 0); return [r.left, r.top + r.height / 2]") as? [Double] ?? [0, 0]
        _ = await mouse([(box[0] + 4, box[1]), (box[0] + 40, box[1]), (box[0] + 80, box[1])])
        let chosen = await js("const i = q('#title input'), n = i.selectionEnd - i.selectionStart; i.blur(); await wait(100); return n") as? Int ?? 0
        expect(chosen > 2, "text in the rename box can still be selected", chosen)
        await checkRenaming()
        expect(await js("""
        const e = new Event('drop', { bubbles: true, cancelable: true }), n = count(); e.dataTransfer = { files: [new File(['x'], 'note.txt')] };
        const over = new Event('dragover', { bubbles: true, cancelable: true }); q('#stage').dispatchEvent(over); const lit = q('#stage').classList.contains('drop');
        q('#stage').dispatchEvent(e); await wait(200); return over.defaultPrevented && lit && e.defaultPrevented && !q('#stage').classList.contains('drop') && count() === n && q('#toast').textContent.includes('note');
        """) as? Bool == true, "dropped files still reach the app")
        page.click("[data-k=\"grid.on\"]")
        _ = await js("await wait(500)")
        await snap("2-example")

        page.open([heic])
        let tall = "await wait(2000); const i = q('#studies img'); return [count(), i.naturalHeight > i.naturalWidth ? 1 : 0]"
        expect(await js(tall) as? [Int] == [2, 1], "HEIC photo opens upright")
        page.choosePhotos = { [jpeg] }
        page.click("#add")
        expect(await js(tall) as? [Int] == [3, 1], "Add photo opens a JPEG upright")
        let other = await js("const r = document.querySelectorAll('#studies b')[2].getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]") as? [Double] ?? [0, 0]
        let pause = Int(NSEvent.doubleClickInterval * 1000) + 200, opened = "await wait(\(pause)); return document.querySelectorAll('#studies li')[2].className === 'on' && !q('.rename')"
        _ = await mouse([(other[0], other[1])])
        expect(await js(opened) as? Bool == true, "a click on another photo's name only opens it")
        _ = await js("document.querySelectorAll('#studies .open')[0].click(); await wait(300)")
        _ = await mouse([(other[0], other[1])], clicks: 2)
        expect(await js(opened) as? Bool == true, "a double-click on another photo's name only opens it")
        _ = await mouse([(other[0], other[1])])
        _ = await js("document.querySelectorAll('#studies .open')[0].click()")
        expect(await js("await wait(\(pause)); return !q('.rename')") as? Bool == true, "switching photos stops a pending edit")
        window.appearance = NSAppearance(named: .darkAqua)
        _ = await js("document.querySelectorAll('#studies .open')[2].click(); await wait(1500)")
        await snap("3-dark")
        _ = await js("document.querySelectorAll('#studies .open')[0].click(); await wait(1500)")

        let exported = out.appending(path: "exported.png")
        try? FileManager.default.removeItem(at: exported)
        var suggested = ""
        page.chooseExport = { suggested = $0; return exported }
        page.click("#export")
        _ = await js("await wait(1500)")
        expect(NSBitmapImageRep(data: (try? Data(contentsOf: exported)) ?? Data()).map { $0.pixelsWide > 1000 } ?? false, "export saves a picture", suggested)

        _ = await js("q('#fewer').click(); await wait(900)")
        let before = await js("return blocks()") as? Int
        _ = await js("q('#more').click()")
        await page.flush()                              // as Quit does, straight after a change
        page.load()
        expect(await ready(), "page restarts")
        let after = await js("await wait(1500); return [count(), blocks()]") as? [Int]
        expect(after == [3, (before ?? 0) + 1], "photos and last change are kept", after)
        expect(await js("return q('#sidebar').offsetWidth") as? Int == 260, "Photos panel width is kept")
        expect((try? library.photo(try FileManager.default.contentsOfDirectory(atPath: root.path)[0]))?.isEmpty == false, "originals are on disk")

        expect(await js("q('#studies .del').click(); await wait(1200); return count()") as? Int == 2, "delete")
        expect((try? library.list().count) == 2, "delete removes the files")
        expect(await js("q('#toast button').click(); await wait(1500); return [count(), blocks()]") as? [Int] == [3, (before ?? 0) + 1], "undo brings it back")
        expect((try? library.list().count) == 3, "undo restores the files")
        page.load(); _ = await ready()
        expect(await js("await wait(1500); return [count(), blocks()]") as? [Int] == [3, (before ?? 0) + 1], "still there after a restart")
        expect((try? library.photo("../../etc")) == nil, "odd ids are refused")

        window.appearance = NSAppearance(named: .aqua)
        _ = await js("document.querySelectorAll('#studies .open')[2].click(); await wait(1500)")
        await snap("4-light")
        print(failed == 0 ? "All checks passed" : "\(failed) failed")
        return failed == 0
    }
}
#endif
