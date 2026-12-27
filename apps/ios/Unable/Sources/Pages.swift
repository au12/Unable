import WebKit

/// The game's files, from the app itself. Nothing here ever goes to a network.
final class Pages: NSObject, WKURLSchemeHandler {
    static let scheme = "unable"
    /// "localhost" makes it a secure page, which the clipboard and others ask for. Scores belong to this address: never change it.
    static let home = URL(string: "unable://localhost/")!
    private let web = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true).standardizedFileURL
    private let io = DispatchQueue(label: "pages", qos: .userInitiated, attributes: .concurrent)
    private var live = Set<ObjectIdentifier>() // asked for and not answered or called off yet; main thread only
    private static let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "json": "application/json", "wasm": "application/wasm", "png": "image/png", "webp": "image/webp", "svg": "image/svg+xml", "mp3": "audio/mpeg"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let key = ObjectIdentifier(task as AnyObject), u = task.request.url!
        live.insert(key)
        var path = u.path
        while path.hasPrefix("/") { path.removeFirst() }
        let file = web.appendingPathComponent(path.isEmpty ? "index.html" : path).standardizedFileURL
        let ours = file.path.hasPrefix(web.path + "/")
        io.async {
            // Mapped, not read: the world is 17 MB and the page takes it in once.
            let data = ours ? try? Data(contentsOf: file, options: .mappedIfSafe) : nil
            DispatchQueue.main.async {
                guard self.live.remove(key) != nil else { return }
                let head = HTTPURLResponse(url: u, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": Pages.types[file.pathExtension.lowercased()] ?? "application/octet-stream", "Content-Length": "\(data?.count ?? 0)", "Cache-Control": "no-store"])!
                task.didReceive(head)
                task.didReceive(data ?? Data())
                task.didFinish()
            }
        }
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { live.remove(ObjectIdentifier(task as AnyObject)) }
}
