import SwiftUI
import WebKit
import CoreLocation
import UserNotifications

// Shows the live game. Updates to the website reach the app without a new download.
#if DEBUG
let home = URL(string: ProcessInfo.processInfo.environment["HP_HOME"] ?? "https://hide-and-ping.onrender.com/")!
#else
let home = URL(string: "https://hide-and-ping.onrender.com/")!
#endif
let sun = UIColor(red: 1, green: 208/255, blue: 46/255, alpha: 1)

@main struct HideAndPingApp: App {
    var body: some Scene { WindowGroup { GameView().background(Color(sun).ignoresSafeArea()).statusBarHidden(false) } }
}
struct GameView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> GameController { GameController() }
    func updateUIViewController(_ c: GameController, context: Context) {}
}

final class GameController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private var web: WKWebView!
    private let gps = GameLocation()

    // Gives the page the same helpers as the Android app, and feeds it the app's own GPS so people are only asked once.
    private let bridge = """
    (() => { const send = (a, x) => webkit.messageHandlers.hp.postMessage({ a, ...x }), subs = new Map(); let n = 0, last = null;
      window.HPApp = { play: (code, token) => send('play', { code, token }), stop: () => send('stop'), share: text => send('share', { text }), version: () => '1.0' };
      window.__hpPos = p => { last = p; for (const [i, s] of [...subs]) { if (s.once) subs.delete(i); s.ok({ coords: p, timestamp: Date.now() }); } };
      window.__hpDenied = () => { for (const [i, s] of [...subs]) { if (s.once) subs.delete(i); s.no && s.no({ code: 1, message: 'denied' }); } };
      const add = (ok, no, once) => { subs.set(++n, { ok, no, once }); send('gps'); if (last && !once) setTimeout(() => ok({ coords: last, timestamp: Date.now() })); return n; };
      Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: (ok, no) => add(ok, no, false), getCurrentPosition: (ok, no) => { add(ok, no, true); }, clearWatch: i => { subs.delete(i); if (!subs.size) send('gpsoff'); } } });
    })();
    """
    override func viewDidLoad() {
        super.viewDidLoad(); view.backgroundColor = sun
        let c = WKWebViewConfiguration(); c.mediaTypesRequiringUserActionForPlayback = []; c.allowsInlineMediaPlayback = true
        c.applicationNameForUserAgent = "HideAndPingApp/1.0"
        c.userContentController.addUserScript(WKUserScript(source: bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.userContentController.add(self, name: "hp")
        web = WKWebView(frame: .zero, configuration: c); web.navigationDelegate = self; web.uiDelegate = self; web.isOpaque = false; web.backgroundColor = sun
        web.scrollView.contentInsetAdjustmentBehavior = .never; web.scrollView.bounces = false; web.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(web)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([web.topAnchor.constraint(equalTo: g.topAnchor), web.bottomAnchor.constraint(equalTo: g.bottomAnchor), web.leadingAnchor.constraint(equalTo: g.leadingAnchor), web.trailingAnchor.constraint(equalTo: g.trailingAnchor)])
        gps.onFix = { [weak self] l in self?.web.evaluateJavaScript("window.__hpPos&&__hpPos({latitude:\(l.coordinate.latitude),longitude:\(l.coordinate.longitude),accuracy:\(max(1, l.horizontalAccuracy))})") }
        gps.onDenied = { [weak self] in self?.web.evaluateJavaScript("window.__hpDenied&&__hpDenied()") }
        web.load(URLRequest(url: home))
    }
    private func ours(_ u: URL?) -> Bool { u?.scheme == home.scheme && u?.host == home.host && u?.port == home.port }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, ours(m.frameInfo.request.url), let b = m.body as? [String: Any], let a = b["a"] as? String else { return }
        switch a {
        case "gps": gps.watch(true)
        case "gpsoff": gps.watch(false)
        case "play": if let c = b["code"] as? String, let t = b["token"] as? String { gps.play(c, t) }
        case "stop": gps.stop()
        case "share":
            let s = UIActivityViewController(activityItems: [b["text"] as? String ?? ""], applicationActivities: nil); s.popoverPresentationController?.sourceView = view; present(s, animated: true)
        default: break
        }
    }
    func webView(_ w: WKWebView, decidePolicyFor n: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let u = n.request.url
        if ours(u) || u?.scheme == "about" { return decisionHandler(.allow) }
        if n.navigationType == .linkActivated, let u, u.scheme == "https" || u.scheme == "http" { UIApplication.shared.open(u) }
        decisionHandler(.cancel)
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        if (e as NSError).code == NSURLErrorCancelled { return }
        w.loadHTMLString("<meta name=viewport content='width=device-width'><body style='background:#ffd02e;color:#1c1a17;font:18px -apple-system;padding:30vh 28px;text-align:center'><h2>Can't reach the game</h2><p>Check your internet connection.</p><a style='display:inline-block;background:#1c1a17;color:#fff;padding:16px 28px;border-radius:14px;text-decoration:none;font-weight:bold' href='\(home.absoluteString)'>Try again</a>", baseURL: nil)
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.load(URLRequest(url: home)) }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
        #if DEBUG
        if let js = ProcessInfo.processInfo.environment["HP_JS"] { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { w.evaluateJavaScript(js) } }
        #endif
    }
}

/// GPS for the page while it's open, and for the server while the phone is locked during a game.
final class GameLocation: NSObject, CLLocationManagerDelegate, UNUserNotificationCenterDelegate {
    var onFix: ((CLLocation) -> Void)?, onDenied: (() -> Void)?
    private let lm = CLLocationManager()
    private var watching = false, game: (code: String, token: String)?, seen = -1, busy = false, timer: Timer?, last: CLLocation?

    override init() { super.init(); lm.delegate = self; lm.desiredAccuracy = kCLLocationAccuracyBest; lm.activityType = .fitness; lm.pausesLocationUpdatesAutomatically = false; UNUserNotificationCenter.current().delegate = self }
    func watch(_ on: Bool) { watching = on; update() }
    func play(_ code: String, _ token: String) {
        if game?.token != token { seen = -1 }
        game = (code, token); update()
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        timer?.invalidate(); timer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in self?.send() }
    }
    func stop() { game = nil; timer?.invalidate(); timer = nil; update() }
    private func update() {
        guard watching || game != nil else { lm.stopUpdatingLocation(); return }
        switch lm.authorizationStatus {
        case .notDetermined: lm.requestWhenInUseAuthorization()
        case .denied, .restricted: onDenied?()
        default: lm.allowsBackgroundLocationUpdates = game != nil; lm.showsBackgroundLocationIndicator = true; lm.startUpdatingLocation()
        }
    }
    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) { if m.authorizationStatus != .notDetermined { update() } }
    func locationManager(_ m: CLLocationManager, didFailWithError e: Error) {}
    func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) { guard let x = l.last, x.horizontalAccuracy >= 0 else { return }; last = x; if UIApplication.shared.applicationState != .background { onFix?(x) } }

    private func send() {
        guard let g = game, !busy else { return }; busy = true
        var o: [String: Any] = ["code": g.code, "token": g.token, "seen": seen]
        if let l = last { o["lat"] = l.coordinate.latitude; o["lng"] = l.coordinate.longitude; o["acc"] = max(1, l.horizontalAccuracy); o["age"] = max(0, -l.timestamp.timeIntervalSinceNow * 1000) }
        var r = URLRequest(url: home.appendingPathComponent("api/pos"), timeoutInterval: 10); r.httpMethod = "POST"; r.setValue("application/json", forHTTPHeaderField: "Content-Type"); r.httpBody = try? JSONSerialization.data(withJSONObject: o)
        URLSession.shared.dataTask(with: r) { d, _, _ in DispatchQueue.main.async {
            self.busy = false
            guard g.token == self.game?.token, let d, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let on = j["on"] as? Bool else { return }
            if !on { return self.stop() }
            self.seen = j["i"] as? Int ?? self.seen
            if UIApplication.shared.applicationState != .active, let n = (j["notes"] as? [[String: Any]])?.last {
                let c = UNMutableNotificationContent(); c.title = n["title"] as? String ?? ""; c.body = n["text"] as? String ?? ""; c.sound = .default
                UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "game", content: c, trigger: nil))
            }
        } }.resume()
    }
}
