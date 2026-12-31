import AppKit
import UniformTypeIdentifiers
import WebKit

/// Shows the interface in `Resources/web` and gives it files, saving and panels. Nothing is loaded from the network.
@MainActor
final class Page: NSObject {
    static let home = URL(string: "valuetool://app/index.html")!
    let library: Library
    private(set) var view: WKWebView!
    private(set) var isReady = false
    private var waiting: [URL] = []                     // photos opened before the page was ready
    private var incoming: [String: URL] = [:]
    var onReady: () -> Void = {}
    /// Replace the panels during checks.
    var choosePhotos: (() -> [URL])?
    var chooseExport: ((String) -> URL?)?

    init(library: Library, dataStore: WKWebsiteDataStore) {
        self.library = library
        super.init()
        let c = WKWebViewConfiguration()
        c.websiteDataStore = dataStore
        c.setURLSchemeHandler(self, forURLScheme: "valuetool")
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "mac")
        view = WKWebView(frame: .zero, configuration: c)
        view.navigationDelegate = self
        view.uiDelegate = self
        load()
    }
    func load() { isReady = false; view.load(URLRequest(url: Self.home)) }

    func click(_ selector: String) {
        view.evaluateJavaScript("document.querySelector('\(selector)').click()", completionHandler: nil)
    }
    func open(_ urls: [URL]) {
        guard isReady else { waiting += urls; return }
        let files = urls.map { url -> [String: String] in
            let key = UUID().uuidString; incoming[key] = url
            return ["url": "/incoming/\(key)", "name": url.deletingPathExtension().lastPathComponent]
        }
        view.callAsyncJavaScript("await valueTool.open(files)", arguments: ["files": files], in: nil, in: .page) { [weak self] _ in
            for f in files { self?.incoming[String(f["url"]!.dropFirst("/incoming/".count))] = nil }
        }
    }
    func flush() async {
        guard isReady else { return }
        _ = try? await view.callAsyncJavaScript("await valueTool.flush()", contentWorld: .page)
    }

    fileprivate func export(_ data: Data, name: String) async throws {
        var target: URL?
        if let chooseExport { target = chooseExport(name) } else {
            let panel = NSSavePanel()
            panel.nameFieldStringValue = name
            panel.allowedContentTypes = [.png]
            if let window = view.window { if await panel.beginSheetModal(for: window) == .OK { target = panel.url } }
        }
        if let target { try data.write(to: target, options: .atomic) }
    }
}

extension Page: WKScriptMessageHandlerWithReply {
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame, let m = message.body as? [String: Any], let op = m["op"] as? String else { return (nil, "Bad message") }
        let id = m["id"] as? String ?? ""
        let data = { (key: String) in (m[key] as? String).flatMap { Data(base64Encoded: $0) } }
        do {
            switch op {
            case "list": return (try library.list(), nil)
            case "put": try library.put(id: id, info: m["info"] as? String ?? "", photo: data("photo"))
            case "delete": try library.delete(id)
            case "export":
                guard let png = data("data") else { return (nil, "No picture") }
                try await export(png, name: m["name"] as? String ?? "Value Tool.png")
            case "ready":
                isReady = true; onReady()
                if !waiting.isEmpty { let w = waiting; waiting = []; open(w) }
                return (NSEvent.doubleClickInterval * 1000, nil)
            default: return (nil, "Unknown request \(op)")
            }
            return (true, nil)
        } catch { return (nil, error.localizedDescription) }
    }
}

extension Page: WKURLSchemeHandler {
    func webView(_ v: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!, parts = url.path.split(separator: "/").map(String.init)
        var type = "application/octet-stream", body: Data?
        if parts.count == 2, parts[0] == "photos" { body = try? library.photo(parts[1]) }
        else if parts.count == 2, parts[0] == "incoming", let file = incoming[parts[1]] {
            body = try? Data(contentsOf: file)
            type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? type
        } else if parts.count == 1, let known = ["html": "text/html", "js": "text/javascript", "css": "text/css"][url.pathExtension] {
            type = known + "; charset=utf-8"
            body = Bundle.main.resourceURL.flatMap { try? Data(contentsOf: $0.appending(path: "web/\(parts[0])")) }
        }
        let headers = ["Content-Type": type, "Content-Length": "\(body?.count ?? 0)", "Cache-Control": "no-store"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: body == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(body ?? Data())
        task.didFinish()
    }
    func webView(_ v: WKWebView, stop task: WKURLSchemeTask) {}
}

extension Page: WKNavigationDelegate, WKUIDelegate {
    func webView(_ v: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == "valuetool" ? .allow : .cancel      // the window only ever shows its own page
    }
    func webViewWebContentProcessDidTerminate(_ v: WKWebView) { load() }

    func webView(_ v: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo) async -> [URL]? {
        if let choosePhotos { return choosePhotos() }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.allowsMultipleSelection = p.allowsMultipleSelection
        guard let window = v.window else { return nil }
        return await panel.beginSheetModal(for: window) == .OK ? panel.urls : nil
    }
}
