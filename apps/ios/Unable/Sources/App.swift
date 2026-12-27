import AVFoundation
import MetricKit
import UIKit
import WebKit

@main final class AppDelegate: UIResponder, UIApplicationDelegate, MXMetricManagerSubscriber {
    static let trace = Trace(FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("record", isDirectory: true))
    static let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "?"

    func application(_ application: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        AppDelegate.trace.line("start \(AppDelegate.version)")
        MXMetricManager.shared.add(self)
        // The radio is half the game: it plays with the ring switch off, and stops other sound while flying.
        do { try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default); try AVAudioSession.sharedInstance().setActive(true) } catch { AppDelegate.trace.line("audio session: \(error.localizedDescription)") }
        return true
    }

    /// How the last run ended, from the system. It comes a while after the next start.
    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        for p in payloads {
            for c in p.crashDiagnostics ?? [] {
                AppDelegate.trace.wentDown("\(Trace.now()) Unable \(c.applicationVersion) \(c.terminationReason ?? "") signal \(c.signal ?? 0)\n" + String(decoding: c.callStackTree.jsonRepresentation().prefix(12_000), as: UTF8.self))
            }
        }
    }
    func didReceive(_ payloads: [MXMetricPayload]) {}
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var game: GameController? { window?.rootViewController as? GameController }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options o: UIScene.ConnectionOptions) {
        guard let s = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: s)
        w.rootViewController = GameController()
        window = w
        w.makeKeyAndVisible()
    }
    func sceneWillResignActive(_ scene: UIScene) { game?.putAway() }
    func sceneDidBecomeActive(_ scene: UIScene) { game?.back() }
}

/// One screen: the game, from the app's own files. Tilt, haptics and the share sheet are the phone's own.
final class GameController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private var web: WKWebView!
    private let motion = Motion()
    private let feel = Feel()
    private var restarts = Restarts()
    private var gone = false
    private var up = false
    private let trace = AppDelegate.trace

    override var prefersStatusBarHidden: Bool { true }
    // Thumbs live at the edges here, so the first swipe belongs to the game. That only works while the home
    // indicator may be seen: hiding it switches the protection off again.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    /// Whichever side is up when a flight starts stays up: a steep bank must not flip the screen.
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        guard flying, let now = view.window?.windowScene?.interfaceOrientation, now.isLandscape else { return .landscape }
        return now == .landscapeLeft ? .landscapeLeft : .landscapeRight
    }
    /// The same for iPads, where windows of any shape made the list above only a wish.
    @available(iOS 26.0, *)
    override var prefersInterfaceOrientationLocked: Bool { flying }
    private var flying = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Splash")
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Pages(), forURLScheme: Pages.scheme)
        c.userContentController.add(self, name: "unable")
        c.userContentController.addUserScript(WKUserScript(source: "window.__UNABLE_HOST__ = \(info());", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.dataDetectorTypes = []
        web = WKWebView(frame: view.bounds, configuration: c)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        // See-through until the game is up: before its first picture a page is white, and that is a flash in the dark.
        web.isOpaque = false
        web.backgroundColor = view.backgroundColor
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.delaysContentTouches = false
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        #if DEBUG
        web.isInspectable = true
        #endif
        view.addSubview(web)
        motion.onUp = { [weak self] x, y, z in self?.tilt(x, y, z) }
        start()
    }

    private func start() {
        gone = false
        up = false
        restarts.started()
        web.load(URLRequest(url: Pages.home))
    }

    /// Which way is up, in the glass's own axes, handed to the page as it is measured.
    private func tilt(_ x: Double, _ y: Double, _ z: Double) {
        guard up else { return }
        // The sensor speaks in the phone's upright axes. The screen is on its side, one way or the other.
        let right = view.window?.windowScene?.interfaceOrientation == .landscapeLeft
        let sx = right ? y : -y
        let sy = right ? -x : x
        web.evaluateJavaScript(String(format: "window.unableTilt&&unableTilt(%.4f,%.4f,%.4f)", sx, sy, z), completionHandler: nil)
    }

    func putAway() {
        restarts.away()
        motion.stop()
        web?.evaluateJavaScript("window.unablePause && unablePause()", completionHandler: nil)
    }
    func back() {
        motion.start()
        if gone { return start() }
        web?.evaluateJavaScript("window.unableResume && unableResume()", completionHandler: nil)
        // The phone does not always say that it took the page's memory back. Then it doesn't answer.
        web?.evaluateJavaScript("1") { [weak self] _, e in
            guard let s = self, e != nil, !s.web.isLoading else { return }
            s.trace.line("the page was gone")
            s.start()
        }
    }

    // MARK: the page

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = a.request.url else { return decisionHandler(.cancel) }
        if u.scheme == Pages.scheme || u.scheme == "about" || u.scheme == "blob" { return decisionHandler(.allow) }
        if a.navigationType == .linkActivated, ["http", "https", "mailto"].contains(u.scheme ?? "") { UIApplication.shared.open(u) }
        decisionHandler(.cancel)
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
        let again = restarts.down()
        trace.line("the page went down (\(restarts.all), \(restarts.inARow) in a row)")
        if !again { ask() } else if UIApplication.shared.applicationState == .background { gone = true } else { start() }
    }
    private func ask() {
        let a = UIAlertController(title: "Unable keeps stopping", message: "It may need more memory than there is. Closing other apps can help.", preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Start again", style: .default) { [weak self] _ in self?.restarts.asked(); self?.start() })
        present(a, animated: true)
    }

    // MARK: what the page asks for

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let d = m.body as? [String: Any], let what = d["do"] as? String else { return }
        switch what {
        case "ready":
            // A page that started itself again has no flight going.
            hold(false)
            web.isOpaque = true
            up = true
            motion.start()
            trace.line("the game is up")
        case "haptic": feel.play(d["k"] as? String ?? "")
        case "awake": hold(d["on"] as? Bool ?? false)
        case "note": trace.line("page: \((d["text"] as? String ?? "").prefix(400))")
        case "share":
            let name = d["name"] as? String ?? "unable.md"
            let text = d["text"] as? String ?? ""
            if let b = (d["b64"] as? String).flatMap({ Data(base64Encoded: $0) }) { hand(name, b, text) } else { share(name, text) }
        default: trace.line("asked for \(what)")
        }
    }

    /// While somebody flies the screen stays on, and stays the way up it is.
    private func hold(_ on: Bool) {
        flying = on
        UIApplication.shared.isIdleTimerDisabled = on
        setNeedsUpdateOfSupportedInterfaceOrientations()
        if #available(iOS 26.0, *) { setNeedsUpdateOfPrefersInterfaceOrientationLocked() }
    }

    /// The page's report, with the app's own record added under it.
    private func share(_ name: String, _ text: String) {
        let own = "\n## The app around the page\n\nrestarts \(restarts.all), \(motion.says)\n\n\(trace.lines().suffix(24_000))\n" + (trace.lastCrash().map { "\n## Last crash\n\n\($0)\n" } ?? "")
        hand(name, Data((text + own).utf8), "")
    }

    /// A file, and a few words to go with it, to whatever the person picks.
    private func hand(_ name: String, _ data: Data, _ words: String) {
        let f = FileManager.default.temporaryDirectory.appendingPathComponent(name.replacingOccurrences(of: "/", with: "-"))
        do { try data.write(to: f) } catch { return trace.line("share: \(error.localizedDescription)") }
        let s = UIActivityViewController(activityItems: words.isEmpty ? [f] : [f, words], applicationActivities: nil)
        s.popoverPresentationController?.sourceView = view
        s.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        present(s, animated: true)
    }

    private func info() -> String {
        var u = utsname()
        uname(&u)
        let model = withUnsafeBytes(of: &u.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let d = ["platform": "ios", "version": AppDelegate.version, "device": model, "system": "\(UIDevice.current.systemName) \(UIDevice.current.systemVersion)"]
        return String(decoding: (try? JSONSerialization.data(withJSONObject: d)) ?? Data("null".utf8), as: UTF8.self)
    }
}
