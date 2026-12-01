import UIKit
import WebKit
import CoreLocation
import AuthenticationServices
import StoreKit
import HealthKit
import EventKit

class ViewController: UIViewController {

    // MARK: - Properties

    private var webView: WKWebView!
    private let targetURL = URL(string: "https://flightcrew.fit")!
    // BUG FIX (independent review finding, confirmed real — three
    // reviews independently caught this): showOfflinePage() replaces the
    // WebView's document via loadHTMLString, so the offline page's own
    // Retry button calling location.reload() just reloads that generated
    // HTML forever, never the actual site. Tracking the URL that failed
    // lets Retry explicitly reload it natively instead.
    private var lastFailedURL: URL?

    // BUG FIX (independent review finding): block-based NotificationCenter
    // observers return an opaque token that has to be explicitly removed —
    // unlike the selector-based observer below, `removeObserver(self)`
    // alone doesn't remove these. This ViewController is only ever
    // created once in this app's current architecture (SceneDelegate
    // creates it exactly once), so in practice these observers already
    // live for the whole process lifetime either way — but unlike
    // PurchaseManager's permanent `static let shared` singleton, nothing
    // architecturally guarantees a UIViewController can never be
    // recreated, so this is worth doing properly rather than assuming
    // deinit will never run.
    private var transactionObserverToken: NSObjectProtocol?
    private var apnsTokenObserverToken: NSObjectProtocol?

    // BUG FIX (reported: tapping a weekly-summary notification landed on
    // the default Today tab instead of Trends). Root cause: on a cold
    // launch (app not already running when the notification is tapped),
    // SceneDelegate posts .fcfPushNotificationTapped synchronously during
    // scene connection — before this WebView has loaded the page at all,
    // let alone run app.js far enough to register a listener for it.
    // postToWeb's evaluateJavaScript call in that state has nothing on
    // the page to receive it, so the deep link was silently lost. Now
    // buffers the tap here if the page hasn't finished its initial load
    // yet, and delivers it from webView(_:didFinish:) below once it has,
    // instead of only from handlePushTap directly.
    //
    // SECOND FIX (reported again 2026-10-04, same symptom). The first fix
    // only covered a cold launch. If the app was still in memory but iOS
    // had restarted the web page (or the page was reloading for an update),
    // "has finished its initial load" was still true from hours earlier, so
    // the tap was fired straight into a page that was not listening yet.
    // A tap is now ALWAYS held here, and only let go once the page itself
    // answers that it received it (see deliverPendingPushTap). Until then
    // it is offered again after every page load and once a second, for up
    // to pushTapMaxAge seconds.
    private var pendingPushTapData: [String: Any]?
    private var pendingPushTapAt: Date?
    private var pushTapRetryScheduled = false
    // A cold-launch tap can arrive twice, once from SceneDelegate and once
    // from AppDelegate. The second copy within a few seconds is ignored.
    private var lastPushTapTab: String?
    private var lastPushTapReceivedAt: Date?
    private static let pushTapMaxAge: TimeInterval = 60

    deinit {
        NotificationCenter.default.removeObserver(self) // removes the selector-based .fcfPushNotificationTapped observer
        if let token = transactionObserverToken { NotificationCenter.default.removeObserver(token) }
        if let token = apnsTokenObserverToken { NotificationCenter.default.removeObserver(token) }
    }

    // MARK: - Lifecycle

    override func viewDidLoad() {
        super.viewDidLoad()
        // Build 9 (Nov 27 2026): the strip behind the clock and battery was
        // black with white text, left from the old dark design, so it showed
        // as a black band over the light header. It now matches the page
        // header in both looks (white in light, #0d1520 in dark), and the
        // status bar text follows the phone's light or dark setting
        // (UIStatusBarStyleDefault in Info.plist).
        view.backgroundColor = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0x0d / 255.0, green: 0x15 / 255.0, blue: 0x20 / 255.0, alpha: 1)
                : UIColor.white
        }
        setupWebView()
        loadApp()
        observePushTaps()
        observeAPNsToken()
        observeTransactionUpdates()
        observeHealthChanges()
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.appWillEnterForeground()
        }
    }

    // MARK: - WebView Setup

    private func setupWebView() {
        let config = WKWebViewConfiguration()
        // Opts this web view into App-Bound Domains (flightcrew.fit, listed
        // under WKAppBoundDomains in Info.plist). This is what lets the
        // site's service worker run, which is the only way the app can open
        // with no connection. Every link to another domain is already
        // handed off to Safari in decidePolicyFor, so nothing that used to
        // work in-app is lost. Script injection and message handlers only
        // work on app-bound pages in this mode, which is why the offline
        // page below is loaded with a flightcrew.fit base URL.
        config.limitsNavigationsToAppBoundDomains = true
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        // BUG FIX: Use weak reference to avoid retain cycle.
        // contentController.add(self, ...) holds a strong ref to self.
        // Using a WeakScriptDelegate breaks the cycle.
        let contentController = WKUserContentController()

        // Inject the FCFBridge before the page JS runs so FCFBridge.isNative
        // is true by the time app.js executes. Without this, window.webkit
        // exists but FCFBridge is never defined, so every native feature
        // silently falls back to the browser/PWA path.
        let bridgeJS = """
        const FCFBridge = (() => {
          const isNative = !!(window.webkit?.messageHandlers?.storeKit);
          function send(h, p) { window.webkit?.messageHandlers?.[h]?.postMessage(p); }
          return {
            isNative,
            // BUG FIX (independent review finding): isNative used to be
            // the only signal exposed, standing in for "is the whole
            // native environment available" — semantically weak, since
            // it only actually reflects whether StoreKit's handler
            // exists. Explicit per-feature flags let calling code check
            // what it actually needs rather than inferring everything
            // from one handler's presence.
            capabilities: {
              storeKit:        !!(window.webkit?.messageHandlers?.storeKit),
              signInWithApple: !!(window.webkit?.messageHandlers?.signInWithApple),
              healthKit:       !!(window.webkit?.messageHandlers?.healthkit),
              calendar:        !!(window.webkit?.messageHandlers?.calendar),
              notifications:   !!(window.webkit?.messageHandlers?.notifications),
              haptics:         !!(window.webkit?.messageHandlers?.haptics),
              // This build can hand a file made by the web app (CSV export,
              // flight schedule) to the iPhone share sheet. See handleShareMessage.
              shareFile:       !!(window.webkit?.messageHandlers?.share),
              // This build can also share a picture the web app drew (the
              // workout summary card) through the native share sheet.
              shareImage:      !!(window.webkit?.messageHandlers?.share),
              // This build answers the two Apple Health distance requests
              // (see handleHealthKitMessage: "distance", "recentDistanceWorkout").
              healthDistance:  !!(window.webkit?.messageHandlers?.healthkit),
              // Build 7. Medication reminders can be sent as dated one-time
              // reminders ("medicationsDated" in the schedule message).
              medRemindersDated: !!(window.webkit?.messageHandlers?.notifications),
              // Build 7. Workout timers can ring with the phone locked
              // (notifications actions "timerSchedule" / "timerCancel").
              timerAlerts:     !!(window.webkit?.messageHandlers?.notifications),
              // Build 8. With the app on screen the iPhone itself plays the
              // timer's alert sound, so the page must not cancel the alert
              // just before it fires and need not play its own chime.
              timerAlertsForeground: !!(window.webkit?.messageHandlers?.notifications),
              // Build 7. This build can read the Apple Health hearing test
              // (healthkit action "audiogram", reply on fcf:audiogram).
              audiogram:       !!(window.webkit?.messageHandlers?.healthkit),
              // Build 7. Last Sleep adds up the whole night (sleepCalc 2).
              sleepWholeNight: !!(window.webkit?.messageHandlers?.healthkit),
              // Build 9. Route maps: read a run or walk's route from Apple
              // Health (healthkit action "workoutRoute"), and record one in
              // the app between Start and Stop (location "start" / "stop").
              // Both reply on fcf:healthRoute.
              healthRoute:     !!(window.webkit?.messageHandlers?.healthkit),
              routeRecorder:   !!(window.webkit?.messageHandlers?.location),
              // Build 9. Apple's "rate this app" popup (review "request").
              review:          !!(window.webkit?.messageHandlers?.review),
              // Build 11 (Dec 1 2026).
              // Write workouts, meals, water, weight and NSDR to Apple Health
              // (healthkit "writeAuth" / "write" / "writeStatus", reply fcf:healthWrite).
              healthWrite:     !!(window.webkit?.messageHandlers?.healthkit),
              // Read weight, body fat, waist, glucose, VO2 max, blood pressure
              // and today's nutrition from Health (healthkit "syncBody", reply fcf:healthBody).
              healthBody:      !!(window.webkit?.messageHandlers?.healthkit),
              // Health changes arrive on fcf:healthChanged without polling.
              healthObservers: !!(window.webkit?.messageHandlers?.healthkit),
              // Rest timer / workout on the Lock Screen and Dynamic Island.
              liveActivity:    !!(window.webkit?.messageHandlers?.liveActivity),
              // Home and Lock Screen widgets (next meal, session, water).
              widgets:         !!(window.webkit?.messageHandlers?.widgets),
              // Barcode and nutrition-label camera scanner (reply fcf:scan).
              scanner:         !!(window.webkit?.messageHandlers?.scanner),
              // Manage subscription, redeem offer code, request refund.
              storeKitExtras:  !!(window.webkit?.messageHandlers?.storeKit),
              // Invite one crew member: contact picker + iMessage, no Contacts permission.
              invite:          !!(window.webkit?.messageHandlers?.invite),
              // Shared-photo "Log a Meal" arrives on fcf:sharedMeal.
              sharedMeal:      !!(window.webkit?.messageHandlers?.widgets),
            },
            getProducts:      () => send('storeKit',      { action: 'getProducts' }),
            purchase:         (o) => send('storeKit',      { action: 'purchase', productId: o.productId, appAccountToken: o.appAccountToken }),
            restore:          () => send('storeKit',      { action: 'restore' }),
            reconcileEntitlements: () => send('storeKit', { action: 'reconcileEntitlements' }),
            signInWithApple:  () => send('signInWithApple', {}),
            requestHealthKit: () => send('healthkit',     { action: 'requestPermission' }),
            syncHealthKit:    () => send('healthkit',     { action: 'sync' }),
            requestCalendar:  (tz) => send('calendar',      { action: 'requestPermission', baseTimezone: tz }),
            syncCalendar:     (tz) => send('calendar',      { action: 'sync', baseTimezone: tz }),
          };
        })();
        """
        let bridgeScript = WKUserScript(source: bridgeJS,
                                        injectionTime: .atDocumentStart,
                                        forMainFrameOnly: true)
        contentController.addUserScript(bridgeScript)

        let weakDelegate = WeakScriptDelegate(delegate: self)
        contentController.add(weakDelegate, name: "storeKit")
        contentController.add(weakDelegate, name: "signInWithApple")
        contentController.add(weakDelegate, name: "pushToken")
        contentController.add(weakDelegate, name: "healthkit")
        contentController.add(weakDelegate, name: "calendar")
        contentController.add(weakDelegate, name: "notifications")
        contentController.add(weakDelegate, name: "haptics")
        // "Share with Crew": native share sheet (AirDrop works with no internet).
        contentController.add(weakDelegate, name: "share")
        // Build 9: records a run or walk's route between Start and Stop.
        contentController.add(weakDelegate, name: "location")
        // Build 9: asks iOS for its star-rating popup (iOS decides if it shows).
        contentController.add(weakDelegate, name: "review")
        // Build 11: Live Activity, widget data, camera scanner, crew invite.
        contentController.add(weakDelegate, name: "liveActivity")
        contentController.add(weakDelegate, name: "widgets")
        contentController.add(weakDelegate, name: "scanner")
        contentController.add(weakDelegate, name: "invite")
        // Used only by the native offline page's Retry button (see
        // showOfflinePage) — not part of the FCFBridge surface the real
        // web app uses, so it's intentionally left out of bridgeJS above.
        contentController.add(weakDelegate, name: "retryLoad")
        config.userContentController = contentController

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.allowsBackForwardNavigationGestures = false
        webView.scrollView.bounces = false

        // BUG FIX: Pin to safeAreaLayoutGuide top so content isn't hidden under status bar
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
    }

    private func loadApp() {
        // A crew invite link that launched the app (SceneDelegate sets this
        // before this screen exists) opens the inviter's profile instead of
        // the plain start page.
        if let link = ViewController.pendingLaunchLink,
           let url = ViewController.webURL(forUniversalLink: link) ?? ViewController.webURL(forScheme: link) {
            ViewController.pendingLaunchLink = nil
            loadURL(url)
            return
        }
        ViewController.pendingLaunchLink = nil
        loadURL(targetURL)
    }

    // Build 11: true once the page has finished a load, so a widget tap or
    // a shared photo can be handed to the running page instead of reloading it.
    private(set) var pageIsReady = false

    // Build 11: Health changes (steps, weight, blood pressure, sleep)
    // arrive from HKObserverQuery. Coalesced to one fcf:healthChanged
    // per 60 s so the page refreshes once, not once per sample.
    private var lastHealthChangedAt: Date?
    func observeHealthChanges() {
        NotificationCenter.default.addObserver(forName: .fcfHealthChanged, object: nil, queue: .main) { [weak self] note in
            guard let self = self, self.pageIsReady else { return }
            let now = Date()
            if let last = self.lastHealthChangedAt, now.timeIntervalSince(last) < 60 { return }
            self.lastHealthChangedAt = now
            self.postToWeb("fcf:healthChanged", data: ["type": (note.userInfo?["type"] as? String) ?? ""])
        }
        HealthKitManager.shared.startObservers()
    }

    // Build 11: on every return to the foreground, look for a photo the
    // share extension left and end any Live Activity whose workout the
    // page no longer has (the page re-starts one if it is still running).
    func appWillEnterForeground() {
        checkSharedMeal()
    }

    // MARK: - Universal links (build 10, Nov 27 2026)
    // flightcrew.fit/go/crew/?u=<member id>&n=<call sign> is a crew invite
    // (Crew > Find > Invite crew). With the Associated Domains entitlement
    // and .well-known/apple-app-site-association on the site, tapping that
    // link on an iPhone with the app opens the app here instead of Safari.
    // The web app is told through ?follow=<id>, which it already handles
    // (opens that profile once signed in). Only /go/crew is claimed, so every
    // other flightcrew.fit link still opens in Safari.
    static var pendingLaunchLink: URL?

    static func webURL(forUniversalLink link: URL) -> URL? {
        guard let host = link.host?.lowercased(), host == "flightcrew.fit" || host == "www.flightcrew.fit" else { return nil }
        let path = link.path.lowercased()
        let query = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let ref = query.first(where: { $0.name == "ref" })?.value
        var comps = URLComponents(string: "https://flightcrew.fit/")!
        if path.hasPrefix("/go/crew") {
            let u = query.first(where: { $0.name == "u" })?.value?.lowercased() ?? ""
            var items = [URLQueryItem(name: "ref", value: ref ?? "invite")]
            if UUID(uuidString: u) != nil { items.append(URLQueryItem(name: "follow", value: u)) }
            comps.queryItems = items
            return comps.url
        }
        // Build 11: the campaign's /planner/ page and any future /go/<tab>
        // link open inside the app (the page handles ?open=<tab>).
        if path.hasPrefix("/planner") {
            comps.queryItems = [URLQueryItem(name: "open", value: "planner"), URLQueryItem(name: "ref", value: ref ?? "planner-link")]
            return comps.url
        }
        if path.hasPrefix("/go/") {
            let tab = String(path.dropFirst(4)).split(separator: "/").first.map(String.init) ?? ""
            guard !tab.isEmpty, tab.range(of: "^[a-z0-9_-]{1,32}$", options: .regularExpression) != nil else { return nil }
            var items = [URLQueryItem(name: "open", value: tab)]
            if let ref = ref { items.append(URLQueryItem(name: "ref", value: ref)) }
            comps.queryItems = items
            return comps.url
        }
        return nil
    }

    // Build 11: flightcrewfit://open?tab=<tab> from widgets, Siri and the
    // share extension. With the page loaded this switches tabs in place
    // (fcf:openTab); before that it becomes the first page load.
    static func webURL(forScheme url: URL) -> URL? {
        guard url.scheme?.lowercased() == FCFShared.urlScheme else { return nil }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let tab = query.first(where: { $0.name == "tab" })?.value ?? "today"
        guard tab.range(of: "^[a-z0-9_-]{1,32}$", options: .regularExpression) != nil else { return nil }
        var comps = URLComponents(string: "https://flightcrew.fit/")!
        var items = [URLQueryItem(name: "open", value: tab), URLQueryItem(name: "ref", value: "ios-\(url.host ?? "scheme")")]
        for q in query where q.name != "tab" && q.name.range(of: "^[a-z]{1,16}$", options: .regularExpression) != nil {
            items.append(URLQueryItem(name: q.name, value: String((q.value ?? "").prefix(64))))
        }
        comps.queryItems = items
        return comps.url
    }

    func openSchemeURL(_ url: URL) {
        guard let target = ViewController.webURL(forScheme: url) else { return }
        let q = URLComponents(url: target, resolvingAgainstBaseURL: false)?.queryItems ?? []
        var data: [String: Any] = [:]
        for item in q { data[item.name] = item.value ?? "" }
        if pageIsReady {
            postToWeb("fcf:openTab", data: data)
            if data["shared"] as? String == "1" { checkSharedMeal() }
        } else {
            loadURL(target)
        }
    }

    // Build 11: a photo saved by the FCFShare extension. Read it, hand it
    // to the page as a data URL (JPEG, long side 1600 px), and the page
    // opens Log a Meal with it. The page replies widgets "sharedMealDone".
    func checkSharedMeal() {
        guard let defaults = FCFShared.defaults, defaults.object(forKey: FCFShared.sharedMealPendingKey) != nil,
              let url = FCFShared.sharedMealImageURL, let data = try? Data(contentsOf: url), !data.isEmpty else { return }
        guard pageIsReady else { return }
        postToWeb("fcf:sharedMeal", data: ["dataUrl": "data:image/jpeg;base64," + data.base64EncodedString(), "bytes": data.count])
    }

    // App already running: open the invite in the page that is showing.
    func openUniversalLink(_ link: URL) {
        guard let url = ViewController.webURL(forUniversalLink: link) else { return }
        loadURL(url)
    }

    // True while the one offline retry (see didFailProvisionalNavigation)
    // is in flight, so a second failure shows the offline page instead of
    // retrying forever.
    private var isOfflineRetry = false

    private func loadURL(_ url: URL, offlineRetry: Bool = false) {
        isOfflineRetry = offlineRetry
        // Normal loads ignore the HTTP cache so a connected phone always
        // gets the latest index.html and app.js. The offline retry uses the
        // default policy instead, which lets the service worker (and any
        // cached copy) answer when there's no network at all.
        // BUG FIX (reported Nov 27 2026: white screen on launch with Wi-Fi
        // joined but no internet, as on an airplane before paying for it).
        // True airplane mode fails at once and the retry below opens the
        // saved copy. Wi-Fi with no internet does not fail, it hangs, and the
        // first load waited 30 seconds on a white screen before giving up.
        // Ten seconds of silence is now enough to try the saved copy.
        let request = URLRequest(url: url,
                                 cachePolicy: offlineRetry ? .useProtocolCachePolicy : .reloadIgnoringLocalAndRemoteCacheData,
                                 timeoutInterval: 10)
        webView.load(request)
    }

    // MARK: - Push Notification Deep Link

    private func observePushTaps() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handlePushTap(_:)),
            name: .fcfPushNotificationTapped,
            object: nil
        )
    }

    // Forwards purchase/renewal events that PurchaseManager's app-level
    // transaction listener picks up (see PurchaseManager.listenForTransactions,
    // now started once from AppDelegate) to the web app — a purchase made on
    // another device or a renewal can arrive at any time, not just while
    // this screen initiated one itself.
    private func observeTransactionUpdates() {
        transactionObserverToken = NotificationCenter.default.addObserver(
            forName: .fcfTransactionUpdated,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let data = notification.userInfo as? [String: Any] else { return }
            self?.postToWeb("fcf:purchase", data: data)
        }
    }

    @objc private func handlePushTap(_ notification: Foundation.Notification) {
        guard let userInfo = notification.userInfo,
              let deepLink = userInfo["deepLink"] as? String else { return }
        // Post to the web app so it can switchTab() without reloading the page.
        // A full URL load would re-initialize the entire app and lose all state.
        if !Thread.isMainThread {
            DispatchQueue.main.async { [weak self] in self?.handlePushTap(notification) }
            return
        }
        let now = Date()
        if let lastAt = lastPushTapReceivedAt, lastPushTapTab == deepLink,
           now.timeIntervalSince(lastAt) < 3 {
            return
        }
        lastPushTapTab = deepLink
        lastPushTapReceivedAt = now
        var data: [String: Any] = ["tab": deepLink]
        if let type = userInfo["type"] as? String { data["type"] = type }
        pendingPushTapData = data
        pendingPushTapAt = now
        deliverPendingPushTap()
    }

    // Offers the held tap to the page and lets go of it only when the page
    // answers 'ok'. The page counts as listening once app.js has run: it
    // sets window.__fcfPushTapReady, and older copies of the web app are
    // recognised by their global switchTab function. Anything else (page
    // still loading, web process restarting, script error) leaves the tap
    // held for the next attempt. Must be called on the main thread.
    private func deliverPendingPushTap() {
        guard let data = pendingPushTapData, let tappedAt = pendingPushTapAt else { return }
        if Date().timeIntervalSince(tappedAt) > ViewController.pushTapMaxAge {
            // Too old to act on: moving someone to another tab a minute
            // after they opened the app would be worse than doing nothing.
            pendingPushTapData = nil
            pendingPushTapAt = nil
            return
        }
        guard let payload = try? JSONSerialization.data(withJSONObject: data),
              var payloadString = String(data: payload, encoding: .utf8) else {
            logNative("deliverPendingPushTap failed to serialize data: \(data)")
            pendingPushTapData = nil
            pendingPushTapAt = nil
            return
        }
        payloadString = payloadString
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        let js = "(function () {"
            + " var ready = window.__fcfPushTapReady === true || typeof window.switchTab === 'function';"
            + " if (!ready) { return 'wait'; }"
            + " window.dispatchEvent(new CustomEvent('fcf:pushTap', { detail: " + payloadString + " }));"
            + " return 'ok';"
            + " })();"
        webView.evaluateJavaScript(js) { [weak self] result, _ in
            guard let self = self else { return }
            if (result as? String) == "ok" {
                // Clear only the tap that was just delivered, not a newer one.
                if self.pendingPushTapAt == tappedAt {
                    self.pendingPushTapData = nil
                    self.pendingPushTapAt = nil
                }
                return
            }
            self.schedulePushTapRetry()
        }
    }

    private func schedulePushTapRetry() {
        guard pendingPushTapData != nil, !pushTapRetryScheduled else { return }
        pushTapRetryScheduled = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
            guard let self = self else { return }
            self.pushTapRetryScheduled = false
            self.deliverPendingPushTap()
        }
    }

    // MARK: - JS → Native Bridge

    private func postToWeb(_ event: String, data: [String: Any]) {
        // BUG FIX (independent review finding): a JSON serialization
        // failure here previously vanished with no trace at all — the
        // web app would just never receive whatever event was supposed
        // to arrive, with nothing logged to explain why.
        guard let payload = try? JSONSerialization.data(withJSONObject: data),
              var payloadString = String(data: payload, encoding: .utf8) else {
            logNative("postToWeb('\(event)') failed to serialize data: \(data)")
            return
        }
        // JSON allows U+2028/U+2029 inside strings, but raw JS statement syntax
        // does not — a free-text field (e.g. a name from Sign In with Apple)
        // containing one of these would silently break this script. Escape them.
        payloadString = payloadString
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        // Event names are always internal string literals today, never
        // web-supplied — but JSON-encoding it too (rather than embedding
        // it raw inside single quotes) costs nothing and removes the
        // assumption entirely rather than just documenting it.
        let eventJSON = (try? JSONSerialization.data(withJSONObject: [event]))
            .flatMap { String(data: $0, encoding: .utf8) }
            .map { String($0.dropFirst().dropLast()) } ?? "'\(event)'"
        let js = "window.dispatchEvent(new CustomEvent(\(eventJSON), { detail: \(payloadString) }));"
        // evaluateJavaScript must run on the main thread.
        DispatchQueue.main.async {
            // BUG FIX (independent review finding): this was fire-and-
            // forget — any script execution error (the page not fully
            // loaded yet, an unexpected exception) was silently
            // swallowed with nothing to show it happened. Consistent
            // with the same fix already made for JSON serialization
            // failures just above.
            self.webView.evaluateJavaScript(js) { _, error in
                if let error = error {
                    self.logNative("postToWeb('\(event)') evaluateJavaScript failed: \(error)")
                }
            }
        }
    }
}

// MARK: - Weak Script Delegate (breaks retain cycle)
// WKUserContentController strongly retains its message handlers.
// Wrapping self in a weak holder prevents ViewController from leaking.

// BUG FIX (independent review finding, minor): no apparent reason for
// this to be subclassable — final documents that intent and lets the
// compiler optimize dispatch.
final class WeakScriptDelegate: NSObject, WKScriptMessageHandler {
    weak var delegate: (WKScriptMessageHandler & AnyObject)?
    init(delegate: WKScriptMessageHandler & AnyObject) {
        self.delegate = delegate
    }
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        delegate?.userContentController(userContentController, didReceive: message)
    }
}

// MARK: - WKScriptMessageHandler (JS → Native)

extension ViewController: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else {
            logNative("message '\(message.name)' body failed to cast to [String: Any] — raw body: \(message.body)")
            return
        }
        logNative("bridge message received — name: \(message.name), body: \(body)")
        switch message.name {
        case "storeKit":
            handleStoreKitMessage(body)
        case "signInWithApple":
            handleSignInWithApple()
        case "healthkit":
            handleHealthKitMessage(body)
        case "calendar":
            handleCalendarMessage(body)
        case "notifications":
            handleNotificationsMessage(body)
        case "haptics":
            handleHapticsMessage(body)
        case "share":
            handleShareMessage(body)
        case "location":
            handleLocationMessage(body)
        case "review":
            // Build 9: Apple's own rating popup. The web page decides when
            // to ask (after a saved workout, 5+ workouts, at most every 4
            // months); iOS decides whether it actually appears (at most 3
            // times a year). Apple: it has no effect in TestFlight builds.
            if let scene = view.window?.windowScene {
                SKStoreReviewController.requestReview(in: scene)
            }
        case "liveActivity":
            postToWeb("fcf:liveActivity", data: FCFLiveActivity.shared.handle(body))
        case "widgets":
            if (body["action"] as? String) == "clear" {
                FCFWidgetsWriter.clear()
                postToWeb("fcf:widgets", data: ["success": true])
            } else if (body["action"] as? String) == "sharedMealDone" {
                // Web app has taken the shared photo: remove it.
                if let url = FCFShared.sharedMealImageURL { try? FileManager.default.removeItem(at: url) }
                FCFShared.defaults?.removeObject(forKey: FCFShared.sharedMealPendingKey)
            } else if (body["action"] as? String) == "checkSharedMeal" {
                checkSharedMeal()
            } else {
                postToWeb("fcf:widgets", data: FCFWidgetsWriter.update(body))
            }
        case "scanner":
            let mode = body["mode"] as? String ?? "barcode"
            FCFScanner.shared.present(from: self, mode: mode) { [weak self] result in
                self?.postToWeb("fcf:scan", data: result)
            }
        case "invite":
            let text = (body["text"] as? String ?? "Join me on Flight Crew Fitness.")
            let url = body["url"] as? String ?? "https://flightcrew.fit/?ref=invite"
            FCFInvite.shared.start(from: self, text: text, url: url) { [weak self] result in
                self?.postToWeb("fcf:invite", data: result)
            }
        case "pushToken":
            // BUG FIX (independent review finding): this handler was
            // registered but did nothing, and separately, the token was
            // only ever delivered via a one-time event that could be
            // missed if the web app's listener wasn't mounted yet when
            // it fired. Now the web app can explicitly ask for whatever
            // token is currently known, recovering it on demand instead
            // of only getting one chance to catch the original event.
            if let token = UserDefaults.standard.string(forKey: "fcfAPNsToken") {
                postToWeb("fcf:apnsToken", data: ["token": token])
            }
        case "retryLoad":
            // Only ever sent by the native offline page's own Retry
            // button (see showOfflinePage) — not part of the real
            // FCFBridge surface.
            loadURL(lastFailedURL ?? targetURL)
        default:
            logNative("unrecognized bridge message name: \(message.name)")
        }
    }

    private func logNative(_ message: String) {
        #if DEBUG
        print("FCF:", message)
        #endif
    }
}

// MARK: - WKNavigationDelegate

extension ViewController: WKNavigationDelegate {
    // BUG FIX (independent review finding, confirmed real): nothing here
    // previously distinguished flightcrew.fit navigations from anything
    // else, so a link to an external domain (an OAuth provider's consent
    // screen, a support/help link, anything web-app-supplied) would just
    // load inside this WebView instead of opening in Safari — trapping the
    // user in an embedded browser with no way back to the real app, and
    // handing an external page access to the same WKUserContentController
    // origin checks this app relies on elsewhere. Exact-match (or a real
    // subdomain) only — matching the same fix already applied to
    // requestMediaCapturePermissionFor below for the identical reason: a
    // substring/`.contains()` check here would itself be a hole, since it
    // would also match something like "flightcrew.fit.evil.com".
    func webView(_ webView: WKWebView,
                 decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // A blob: or data: address is a file the page made itself. Opened as
        // the whole screen it replaces the app with the file, and this app
        // has no back button (reported 2026-10-06). Never allow it.
        if let scheme = navigationAction.request.url?.scheme?.lowercased(),
           scheme == "blob" || scheme == "data",
           navigationAction.targetFrame?.isMainFrame ?? true {
            decisionHandler(.cancel)
            return
        }
        guard let url = navigationAction.request.url, let host = url.host else {
            // No host (about:blank, data: URLs, etc.) — nothing external to
            // redirect to, so let WebKit handle it as it normally would.
            decisionHandler(.allow)
            return
        }
        let isOwnDomain = host == "flightcrew.fit" || host.hasSuffix(".flightcrew.fit")
        if isOwnDomain {
            decisionHandler(.allow)
        } else {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // BUG FIX: Don't show offline page for cancelled loads (e.g. redirect mid-load)
        let nsError = error as NSError
        if nsError.code == NSURLErrorCancelled { return }
        let failedURL = (nsError.userInfo[NSURLErrorFailingURLErrorKey] as? URL) ?? targetURL
        // No signal (airplane mode): before giving up, try once more in a
        // way the service worker can answer from its on-device copy. Only
        // if that also fails is the native offline page shown.
        if isConnectivityError(nsError) && !isOfflineRetry {
            loadURL(failedURL, offlineRetry: true)
            return
        }
        showOfflinePage(failedURL: failedURL, error: nsError)
    }

    // Every finished page load is a chance to hand over a held notification
    // tap (see the pendingPushTapData comment near the top). A no-op when
    // nothing is held, which is almost always.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        isOfflineRetry = false
        pageIsReady = (webView.url?.host ?? "").hasSuffix("flightcrew.fit")
        deliverPendingPushTap()
        // Build 11: a shared photo waiting from before launch.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.checkSharedMeal() }
    }

    // BUG FIX (reported Nov 23 2026: "Tried to open in airplane mode. Just
    // got a white screen", with the app already opened that day). iOS can
    // stop the web page's process while the app sits in the background, to
    // free memory. The app itself stays alive, so on return there is no
    // launch and no load: WKWebView just shows a blank white view until it
    // is told to load again, and nothing here told it to. Reload the same
    // way a launch does: try the network, and with no signal the existing
    // retry in didFailProvisionalNavigation lets the service worker answer
    // from the on-device copy.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        let current = webView.url
        let ownPage = current.map { $0.host == "flightcrew.fit" || ($0.host ?? "").hasSuffix(".flightcrew.fit") } ?? false
        loadURL(ownPage ? current! : targetURL)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        let nsError = error as NSError
        if nsError.code == NSURLErrorCancelled { return }
        showOfflinePage(failedURL: (nsError.userInfo[NSURLErrorFailingURLErrorKey] as? URL) ?? targetURL, error: nsError)
    }

    // BUG FIX (independent review finding, all three reviews raised this):
    // every non-cancelled navigation error was treated as "No connection,"
    // which is wrong for a lot of real cases (a bad TLS cert, a 5xx from
    // the server before content loads, a DNS misconfiguration) and gives
    // the user actively misleading advice — telling them to check their
    // internet connection when the actual problem is server-side won't
    // help and just erodes trust in the error message. This distinguishes
    // genuine connectivity failures from everything else, and shows a
    // different, honest message for the latter.
    private func isConnectivityError(_ error: NSError) -> Bool {
        guard error.domain == NSURLErrorDomain else { return false }
        let connectivityCodes: Set<Int> = [
            NSURLErrorNotConnectedToInternet,
            NSURLErrorNetworkConnectionLost,
            NSURLErrorTimedOut,
            NSURLErrorCannotFindHost,
            NSURLErrorCannotConnectToHost,
            NSURLErrorDNSLookupFailed,
            NSURLErrorInternationalRoamingOff,
            NSURLErrorDataNotAllowed,
            // Wi-Fi that is joined but not paid for (airplane, hotel) often
            // answers in place of the real site, which fails the secure
            // connection. That is no internet too: try the saved copy.
            NSURLErrorSecureConnectionFailed,
            NSURLErrorServerCertificateUntrusted,
            NSURLErrorServerCertificateHasUnknownRoot,
            NSURLErrorCannotLoadFromNetwork,
        ]
        return connectivityCodes.contains(error.code)
    }

    private func showOfflinePage(failedURL: URL, error: NSError) {
        lastFailedURL = failedURL
        let connectivity = isConnectivityError(error)
        let icon    = connectivity ? "✈️" : "⚠️"
        let heading = connectivity ? "No connection" : "Couldn't load"
        let body    = connectivity
            ? "Check your internet and try again."
            : "Something went wrong loading the app. Try again in a moment."
        let html = """
        <html><body style="background:#0d1117;color:#e6edf3;font-family:system-ui;
        display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;">
        <div><p style="font-size:2rem;">\(icon)</p>
        <h2 style="font-weight:400;">\(heading)</h2>
        <p style="color:#8b949e;margin-top:.5rem;">\(body)</p>
        <button onclick="window.webkit.messageHandlers.retryLoad.postMessage({})" style="margin-top:1.5rem;padding:.6rem 1.5rem;
        background:#58a6ff;color:#0d1117;border:none;border-radius:8px;font-size:1rem;cursor:pointer;">
        Retry</button></div></body></html>
        """
        // The base URL must be the app-bound domain: with App-Bound Domains
        // on, message handlers (the Retry button) only work on pages from
        // that domain, and a nil base URL would leave Retry dead.
        webView.loadHTMLString(html, baseURL: targetURL)
    }
}

// MARK: - WKUIDelegate (camera/mic permission prompts)

extension ViewController: WKUIDelegate {
    // BUG FIX (independent review finding): this checked origin.host only,
    // which isn't the full origin — scheme and port matter too. This app
    // only ever loads https://flightcrew.fit (hardcoded, not user-
    // navigable to arbitrary URLs), so pin to exactly that rather than
    // any host containing/matching the name.
    //
    // Also (same finding): camera and microphone were granted identically
    // regardless of which was actually requested. Nothing in this app
    // currently needs microphone access — food-photo logging is the only
    // capture feature, and that's camera-only — so microphone requests
    // are denied on the principle of least privilege. If a future feature
    // genuinely needs it, add .microphone (or the mic side of
    // .cameraAndMicrophone) to the granted cases below explicitly, rather
    // than reverting to a blanket grant.
    func webView(_ webView: WKWebView,
                 requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let isExpectedOrigin = origin.protocol == "https" && origin.host == "flightcrew.fit"
        guard isExpectedOrigin else {
            decisionHandler(.deny)
            return
        }
        switch type {
        case .camera:
            decisionHandler(.grant)
        case .microphone, .cameraAndMicrophone:
            decisionHandler(.deny)
        @unknown default:
            decisionHandler(.deny)
        }
    }

    // BUG FIX (reported: the progress-photo delete button did nothing).
    // Without these three delegate methods, WKWebView silently answers every
    // JavaScript alert()/confirm()/prompt() on its own: confirm() returns
    // false and nothing is shown, so any "Delete this?" guard in the web app
    // cancelled invisibly. The web app now uses its own in-app dialog, but
    // these make the standard browser dialogs work too, so a future confirm()
    // can't silently break the same way. WebKit requires each completion
    // handler to be called exactly once, including when a dialog can't be
    // shown (another view already presented), or it raises an exception.
    private func presentDialog(_ alert: UIAlertController, orElse fallback: () -> Void) {
        guard presentedViewController == nil, view.window != nil else { fallback(); return }
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        presentDialog(alert, orElse: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        presentDialog(alert, orElse: { completionHandler(false) })
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in
            completionHandler(alert?.textFields?.first?.text)
        })
        presentDialog(alert, orElse: { completionHandler(nil) })
    }
}

// MARK: - StoreKit 2
//
// All StoreKit logic now lives in PurchaseManager (see PurchaseManager.swift)
// — this is a thin bridge between web app messages and that manager, plus
// forwarding whatever it reports back to the web app. See PurchaseManager's
// own header comment for the response contract every event below follows.

extension ViewController {
    private func handleStoreKitMessage(_ body: [String: Any]) {
        guard let action = body["action"] as? String else {
            postToWeb("fcf:products", data: ["success": false, "code": "invalid_payload",
                                               "message": "Missing action."])
            return
        }
        switch action {
        case "purchase":
            guard let productId = body["productId"] as? String else {
                postToWeb("fcf:purchase", data: ["success": false, "code": "missing_product_id",
                                                   "message": "No product specified."])
                return
            }
            // BUG FIX (independent review finding): appAccountToken was
            // being sent all the way from app.js through this bridge and
            // silently dropped right here — never reaching StoreKit at
            // all. See the matching fix and full explanation in
            // PurchaseManager.purchase() for why this matters far more
            // than a missing nice-to-have: fcf-appstore-notifications
            // depends on it to attribute Apple's server notifications to
            // the right Supabase user.
            let appAccountToken = (body["appAccountToken"] as? String).flatMap { UUID(uuidString: $0) }
            if body["appAccountToken"] != nil && appAccountToken == nil {
                logNative("appAccountToken present in purchase request but failed to parse as UUID: \(body["appAccountToken"] ?? "nil")")
            }
            // The separate follow-up reconcileEntitlements call that used
            // to live here has moved into PurchaseManager.purchase()
            // itself — its own success response now already includes the
            // reconciled activeProductIds/isPro, so this is back to a
            // single, simple forward.
            PurchaseManager.shared.purchase(productId: productId, appAccountToken: appAccountToken) { [weak self] result in
                self?.postToWeb("fcf:purchase", data: result)
            }
        case "restore":
            PurchaseManager.shared.restorePurchases { [weak self] result in
                self?.postToWeb("fcf:restore", data: result)
            }
        case "getProducts":
            PurchaseManager.shared.fetchProducts { [weak self] result in
                self?.postToWeb("fcf:products", data: result)
            }
        case "manageSubscriptions":
            // Build 11: Apple's own Manage Subscriptions sheet (cancel,
            // change plan) inside the app instead of a trip to Settings.
            if let scene = view.window?.windowScene {
                Task { @MainActor in
                    do { try await AppStore.showManageSubscriptions(in: scene); self.postToWeb("fcf:storeKitExtra", data: ["success": true, "action": action]) }
                    catch { self.postToWeb("fcf:storeKitExtra", data: ["success": false, "action": action, "message": error.localizedDescription]) }
                }
            }
        case "redeemCode":
            // Build 11: offer-code sheet (Founding Crew codes, ambassador codes).
            if let scene = view.window?.windowScene {
                Task { @MainActor in
                    if #available(iOS 16.0, *) {
                        do { try await AppStore.presentOfferCodeRedeemSheet(in: scene); self.postToWeb("fcf:storeKitExtra", data: ["success": true, "action": action]) }
                        catch { self.postToWeb("fcf:storeKitExtra", data: ["success": false, "action": action, "message": error.localizedDescription]) }
                    } else {
                        SKPaymentQueue.default().presentCodeRedemptionSheet()
                        self.postToWeb("fcf:storeKitExtra", data: ["success": true, "action": action])
                    }
                }
            }
        case "refund":
            // Build 11: Apple's refund request sheet for the latest Pro
            // transaction. Apple decides; the sheet tells the member.
            if let scene = view.window?.windowScene {
                Task { @MainActor in
                    var latest: Transaction?
                    for await result in Transaction.currentEntitlements {
                        if case .verified(let t) = result { if latest == nil || t.purchaseDate > latest!.purchaseDate { latest = t } }
                    }
                    guard let t = latest else { self.postToWeb("fcf:storeKitExtra", data: ["success": false, "action": action, "code": "no_transaction"]); return }
                    do {
                        let status = try await t.beginRefundRequest(in: scene)
                        self.postToWeb("fcf:storeKitExtra", data: ["success": true, "action": action, "status": status == .success ? "submitted" : "cancelled"])
                    } catch {
                        self.postToWeb("fcf:storeKitExtra", data: ["success": false, "action": action, "message": error.localizedDescription])
                    }
                }
            }
        case "reconcileEntitlements":
            // Lets the web app explicitly ask "what's actually active
            // right now" independent of any single purchase/restore
            // event — e.g. worth calling on app launch.
            PurchaseManager.shared.reconcileEntitlements { [weak self] result in
                self?.postToWeb("fcf:entitlements", data: result)
            }
        default:
            postToWeb("fcf:products", data: ["success": false, "code": "unsupported_action",
                                               "message": "Unrecognized StoreKit action: \(action)"])
        }
    }
}

// MARK: - Sign In with Apple

extension ViewController: ASAuthorizationControllerDelegate,
                          ASAuthorizationControllerPresentationContextProviding {

    private func handleSignInWithApple() {
        let provider = ASAuthorizationAppleIDProvider()
        let request = provider.createRequest()
        request.requestedScopes = [.fullName, .email]

        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        controller.performRequests()
    }

    func authorizationController(controller: ASAuthorizationController,
                                 didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential else { return }

        var data: [String: Any] = ["userId": credential.user]
        if let identityToken = credential.identityToken,
           let tokenString = String(data: identityToken, encoding: .utf8) {
            data["identityToken"] = tokenString
        }
        if let authCode = credential.authorizationCode,
           let codeString = String(data: authCode, encoding: .utf8) {
            data["authorizationCode"] = codeString
        }
        // BUG FIX (independent review finding): setting "" for a nil name
        // component meant the web app couldn't distinguish "Apple didn't
        // return a name" from "Apple returned an empty name" — the key
        // simply not being present is the correct way to represent
        // "wasn't provided," matching how every other optional field
        // here already behaves.
        if let fullName = credential.fullName {
            if let given = fullName.givenName { data["givenName"] = given }
            if let family = fullName.familyName { data["familyName"] = family }
        }
        if let email = credential.email {
            data["email"] = email
        }
        postToWeb("fcf:siwa:success", data: data)
    }

    func authorizationController(controller: ASAuthorizationController,
                                 didCompleteWithError error: Error) {
        // BUG FIX: Don't report user cancellation as an error to the web app
        if let authError = error as? ASAuthorizationError,
           authError.code == .canceled { return }
        postToWeb("fcf:siwa:error", data: ["error": error.localizedDescription])
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        // BUG FIX (independent review finding): the original force-unwrap-
        // avoiding fallback manufactured a brand new, unattached UIWindow()
        // when view.window was nil — technically crash-safe, but that
        // window isn't part of any real window scene, so presenting on it
        // wouldn't actually show anything to the user; it would just fail
        // silently in a different way. Searching connected scenes for any
        // active window is a real fallback rather than a decoy one; if
        // that also comes up empty (view genuinely not in any window
        // yet), report it rather than presenting on a window nobody can
        // see.
        if let window = view.window { return window }
        if let sceneWindow = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .flatMap({ $0.windows })
            .first(where: { $0.isKeyWindow }) {
            return sceneWindow
        }
        logNative("presentationAnchor called with no attached window and no active scene window available")
        // BUG FIX (independent review finding): the fallback below still
        // has to return SOMETHING (this is a non-optional, synchronous
        // protocol requirement), but presenting the Sign in with Apple
        // sheet on a manufactured, unattached window will fail silently
        // from the user's perspective — they tap the button and nothing
        // visibly happens, with no way to know why. Telling the web app
        // directly means it can at least show something rather than
        // leaving the user waiting on a sheet that will never appear.
        postToWeb("fcf:siwa:error", data: ["error": "Could not present Sign in with Apple: no window available. Please try again."])
        return UIWindow()
    }
}

// MARK: - HealthKit

extension ViewController {
    private func handleHealthKitMessage(_ body: [String: Any]) {
        guard let action = body["action"] as? String else {
            postToWeb("fcf:healthkit", data: ["success": false, "code": "invalid_payload", "message": "Missing action."])
            return
        }
        switch action {
        case "requestPermission":
            // Called once after login. Shows the iOS Health permission sheet,
            // then immediately syncs and posts results back to the web app.
            HealthKitManager.shared.requestPermissionAndSync { [weak self] payload in
                self?.postToWeb("fcf:healthkit", data: payload)
            }
        case "sync":
            // Called by the web app to refresh data (e.g. when user opens
            // Connected Devices page). Skips the permission sheet — just reads.
            // Build 11: the device list is cached for 24 h; the Connected
            // Devices Refresh button passes forceDevices: true.
            let force = (body["forceDevices"] as? Bool) ?? false
            HealthKitManager.shared.syncAll(forceDevices: force) { [weak self] payload in
                self?.postToWeb("fcf:healthkit", data: payload)
            }
        case "writeAuth":
            // Build 11: ask to WRITE the listed kinds (workout, nutrition,
            // water, bodyMass, mindful). Reply on fcf:healthWrite.
            let kinds = body["kinds"] as? [String] ?? ["workout", "nutrition", "water", "bodyMass", "mindful"]
            HealthKitManager.shared.requestWriteAuthorization(kinds: kinds) { [weak self] payload in
                self?.postToWeb("fcf:healthWrite", data: payload)
            }
        case "writeStatus":
            let kinds = body["kinds"] as? [String] ?? ["workout", "nutrition", "water", "bodyMass", "mindful"]
            postToWeb("fcf:healthWrite", data: ["success": true, "action": "writeStatus", "status": HealthKitManager.shared.writeStatus(kinds: kinds)])
        case "write":
            // Build 11: save one sample. Reply on fcf:healthWrite with the
            // caller's "ref" echoed so the page can mark the row as synced.
            let ref = body["ref"] as? String ?? ""
            HealthKitManager.shared.write(body) { [weak self] payload in
                var out = payload
                out["ref"] = ref
                out["action"] = "write"
                self?.postToWeb("fcf:healthWrite", data: out)
            }
        case "syncBody":
            // Build 11: weight, body fat, waist, glucose, VO2 max, blood
            // pressure, today's nutrition. Reply on fcf:healthBody.
            let days = (body["days"] as? NSNumber)?.intValue ?? 30
            HealthKitManager.shared.syncBody(days: days) { [weak self] payload in
                self?.postToWeb("fcf:healthBody", data: payload)
            }
        case "distance":
            // Distance covered between two moments. startMs and endMs are
            // JavaScript timestamps (milliseconds since 1970). Replies on
            // fcf:healthDistance, never fcf:healthkit: the web app replaces
            // its whole health summary with whatever arrives on that one.
            let exId = body["exId"] as? String ?? ""
            guard let startMs = body["startMs"] as? Double, let endMs = body["endMs"] as? Double else {
                postToWeb("fcf:healthDistance", data: ["success": false, "code": "invalid_payload", "kind": "window", "exId": exId])
                return
            }
            HealthKitManager.shared.distanceBetween(start: Date(timeIntervalSince1970: startMs / 1000),
                                                    end: Date(timeIntervalSince1970: endMs / 1000)) { [weak self] payload in
                var out = payload
                out["exId"] = exId
                out["kind"] = "window"
                self?.postToWeb("fcf:healthDistance", data: out)
            }
        case "recentDistanceWorkout":
            // The latest run, walk or hike in Health with a distance.
            let exId = body["exId"] as? String ?? ""
            HealthKitManager.shared.recentDistanceWorkout { [weak self] payload in
                var out = payload
                out["exId"] = exId
                out["kind"] = "workout"
                self?.postToWeb("fcf:healthDistance", data: out)
            }
        case "workoutRoute":
            // Build 9: the GPS route of a run or walk in Health. startMs and
            // endMs are the stopwatch's window, or both missing for "the
            // latest one". Replies on fcf:healthRoute.
            let exId = body["exId"] as? String ?? ""
            let startDate = (body["startMs"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
            let endDate = (body["endMs"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }
            HealthKitManager.shared.workoutRoute(start: startDate, end: endDate) { [weak self] payload in
                var out = payload
                out["exId"] = exId
                self?.postToWeb("fcf:healthRoute", data: out)
            }
        case "audiogram":
            // Build 7: the latest hearing test in Apple Health (AirPods Pro).
            // Replies on fcf:audiogram, never fcf:healthkit (the web app
            // replaces its whole health summary with whatever arrives there).
            HealthKitManager.shared.latestAudiogram { [weak self] payload in
                self?.postToWeb("fcf:audiogram", data: payload)
            }
        default:
            postToWeb("fcf:healthkit", data: ["success": false, "code": "unsupported_action", "message": "Unrecognized HealthKit action: \(action)"])
        }
    }
}

// MARK: - Calendar

extension ViewController {
    private func handleCalendarMessage(_ body: [String: Any]) {
        guard let action = body["action"] as? String else {
            postToWeb("fcf:calendar", data: ["success": false, "code": "invalid_payload", "message": "Missing action."])
            return
        }
        // "auto" (or missing/unset) means the user hasn't picked a home
        // base timezone — CalendarManager falls back to TimeZone.current
        // for that case, so pass whatever was sent through as-is rather
        // than trying to interpret "auto" as an IANA identifier here.
        let baseTimezone = body["baseTimezone"] as? String
        // Build 11: the background refresh task reuses the last base timezone.
        if let tz = baseTimezone { UserDefaults.standard.set(tz, forKey: "fcfBaseTimezone") }
        switch action {
        case "requestPermission":
            CalendarManager.shared.requestPermissionAndSync(baseTimezoneIdentifier: baseTimezone) { [weak self] payload in
                self?.postToWeb("fcf:calendar", data: payload)
            }
        case "sync":
            CalendarManager.shared.syncEvents(baseTimezoneIdentifier: baseTimezone) { [weak self] payload in
                self?.postToWeb("fcf:calendar", data: payload)
            }
        default:
            postToWeb("fcf:calendar", data: ["success": false, "code": "unsupported_action", "message": "Unrecognized Calendar action: \(action)"])
        }
    }
}

// MARK: - Notifications

extension ViewController {

    /// Observe the APNs token emitted by AppDelegate and forward it to the web app.
    /// The web app then POSTs it to Supabase with the user's JWT so the server
    /// can send targeted push notifications later.
    func observeAPNsToken() {
        // BUG FIX (independent review finding): previously only delivered
        // via the event below, which this observer could register too
        // late to catch — plausible on a cold launch, since the WebView
        // still has to finish loading before this even runs. AppDelegate
        // now persists the token (see UserDefaults key "fcfAPNsToken"),
        // so deliver whatever's already known immediately, then keep
        // listening for a future change (a token refresh) via the event.
        if let existingToken = UserDefaults.standard.string(forKey: "fcfAPNsToken") {
            postToWeb("fcf:apnsToken", data: ["token": existingToken])
        }
        apnsTokenObserverToken = NotificationCenter.default.addObserver(
            forName: .fcfAPNsTokenReceived,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let token = notification.userInfo?["token"] as? String else { return }
            self?.postToWeb("fcf:apnsToken", data: ["token": token])
        }
    }

    private func handleNotificationsMessage(_ body: [String: Any]) {
        guard let action = body["action"] as? String else {
            postToWeb("fcf:notifications", data: ["success": false, "code": "invalid_payload", "message": "Missing action."])
            return
        }
        // BUG FIX (independent review finding): storeKit/healthkit/calendar
        // all confirm receipt for every recognized action; these three
        // never did, leaving the web app with no way to know its request
        // was even received. NotificationManager's own methods here are
        // synchronous, void-returning calls with no completion handler of
        // their own to thread through (scheduling itself can still fail
        // silently inside UNUserNotificationCenter, e.g. for permission
        // reasons — that's a separate, deeper fix), so this confirms
        // receipt rather than confirming eventual success.
        switch action {
        case "schedule":
            // Web app sends full prefs + upcoming flights for preflight scheduling
            NotificationManager.shared.scheduleAll(prefs: body)
            postToWeb("fcf:notifications", data: ["success": true, "status": "scheduled"])
        case "cancelWorkoutReminder":
            // Called when user logs a workout — suppresses the 3-day nag
            NotificationManager.shared.cancelWorkoutReminder()
            postToWeb("fcf:notifications", data: ["success": true, "status": "workout_reminder_cancelled"])
        case "cancelAll":
            NotificationManager.shared.cancelAll()
            postToWeb("fcf:notifications", data: ["success": true, "status": "all_cancelled"])
        case "timerSchedule":
            // Build 7: ring when a workout timer ends with the app off screen.
            // seconds arrives as a JavaScript number (NSNumber).
            guard let id = body["id"] as? String, !id.isEmpty,
                  let seconds = (body["seconds"] as? NSNumber)?.doubleValue else {
                postToWeb("fcf:notifications", data: ["success": false, "code": "invalid_payload", "message": "timerSchedule needs id and seconds."])
                return
            }
            NotificationManager.shared.scheduleTimer(id: id, seconds: seconds,
                                                     title: body["title"] as? String ?? "Timer done",
                                                     body: body["body"] as? String ?? "")
            postToWeb("fcf:notifications", data: ["success": true, "status": "timer_scheduled", "id": id])
        case "timerCancel":
            guard let id = body["id"] as? String, !id.isEmpty else {
                postToWeb("fcf:notifications", data: ["success": false, "code": "invalid_payload", "message": "timerCancel needs id."])
                return
            }
            NotificationManager.shared.cancelTimer(id: id)
            postToWeb("fcf:notifications", data: ["success": true, "status": "timer_cancelled", "id": id])
        default:
            postToWeb("fcf:notifications", data: ["success": false, "code": "unsupported_action", "message": "Unrecognized notifications action: \(action)"])
        }
    }
}

// MARK: - Haptics

extension ViewController {
    // Presents the standard iOS share sheet for a URL. Includes AirDrop, which
    // is phone to phone over Bluetooth and peer-to-peer Wi-Fi, so it works in
    // the cockpit with no internet. URL only (no text item): sending text plus
    // a URL over AirDrop arrives as two separate items, which is messier for
    // the recipient than a single link that opens in Safari.
    private func handleShareMessage(_ body: [String: Any]) {
        // A file the web app made (CSV export, flight schedule). BUG FIX
        // (reported 2026-10-06: Export CSV opened a giant spreadsheet with no
        // way out): a web download link has nowhere to download to in this
        // app, so it replaced the whole screen with the file. The web app now
        // sends the contents here instead and the file goes to the share
        // sheet (Save to Files, AirDrop, another app).
        if let text = body["text"] as? String, let rawName = body["filename"] as? String {
            // Plain file name only, never a path.
            var name = rawName.components(separatedBy: CharacterSet(charactersIn: "/\\:")).last ?? ""
            if name.isEmpty || name.hasPrefix(".") { name = "export.txt" }
            let fileURL = FileManager.default.temporaryDirectory.appendingPathComponent(name)
            do {
                try text.write(to: fileURL, atomically: true, encoding: .utf8)
            } catch {
                logNative("share: could not write \(name): \(error)")
                return
            }
            presentShareSheet(items: [fileURL])
            return
        }
        // A picture the web app drew: the workout summary card, sent as
        // base64 PNG. Shared as an image so Instagram, Messages and the rest
        // treat it as a photo.
        if let b64 = body["imageBase64"] as? String {
            guard let data = Data(base64Encoded: b64), let image = UIImage(data: data) else {
                logNative("share: imageBase64 did not decode to an image")
                return
            }
            presentShareSheet(items: [image])
            return
        }
        guard let urlString = body["url"] as? String,
              let url = URL(string: urlString),
              url.scheme == "https" else {
            logNative("share: missing or non-https url in body \(body)")
            return
        }
        presentShareSheet(items: [url])
    }

    private func presentShareSheet(items: [Any]) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            // Required on iPad: presenting a share sheet without a popover
            // anchor crashes the app there. The app now ships on iPad, so
            // anchor it to the center of the screen with no arrow.
            if let popover = sheet.popoverPresentationController {
                popover.sourceView = self.view
                popover.sourceRect = CGRect(x: self.view.bounds.midX, y: self.view.bounds.midY, width: 0, height: 0)
                popover.permittedArrowDirections = []
            }
            self.present(sheet, animated: true)
        }
    }

    private func handleHapticsMessage(_ body: [String: Any]) {
        let style = body["style"] as? String ?? "medium"
        logNative("handleHapticsMessage reached, style=\(style)")
        DispatchQueue.main.async {
            switch style {
            case "light":
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            case "heavy":
                UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
            case "soft":
                UIImpactFeedbackGenerator(style: .soft).impactOccurred()
            case "rigid":
                UIImpactFeedbackGenerator(style: .rigid).impactOccurred()
            case "success":
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "warning":
                UINotificationFeedbackGenerator().notificationOccurred(.warning)
            case "error":
                UINotificationFeedbackGenerator().notificationOccurred(.error)
            case "selection":
                UISelectionFeedbackGenerator().selectionChanged()
            default: // "medium"
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            }
        }
    }
}

// MARK: - Route recording (build 9, route maps requested Nov 22 2026)
//
// Records the route of a run or walk with the phone's GPS, only between
// Start and Stop on the workout's stopwatch, and hands it to the web page on
// fcf:healthRoute (source "FCF"). The web page keeps it on the phone unless
// the member turns on "Share route with Crew" for that run or walk.
// Needs NSLocationWhenInUseUsageDescription, and the "location" background
// mode to keep recording with the phone locked (iOS shows the blue location
// indicator while it does). Without that mode it still records while the
// app is on screen. Written without a compiler; see docs/route-map-spec.md.

extension ViewController {
    func handleLocationMessage(_ body: [String: Any]) {
        guard let action = body["action"] as? String else { return }
        let exId = body["exId"] as? String ?? ""
        switch action {
        case "start":
            RouteRecorder.shared.start(exId: exId)
        case "stop":
            let result = RouteRecorder.shared.stop()
            if (body["discard"] as? Bool) == true { return }
            guard let recordedId = result.exId, !recordedId.isEmpty else { return }
            var out: [String: Any] = ["exId": recordedId, "source": "FCF", "activityType": "Recorded in the app"]
            if result.points.count >= 2 {
                out["success"] = true
                out["points"] = result.points
                if let started = result.startedAt { out["startMs"] = started.timeIntervalSince1970 * 1000 }
                out["endMs"] = Date().timeIntervalSince1970 * 1000
            } else {
                out["success"] = false
                out["code"] = RouteRecorder.shared.permissionDenied ? "location_denied" : "no_points"
            }
            postToWeb("fcf:healthRoute", data: out)
        default:
            break
        }
    }
}

final class RouteRecorder: NSObject, CLLocationManagerDelegate {
    static let shared = RouteRecorder()
    private let manager = CLLocationManager()
    private var exId: String?
    private var startedAt: Date?
    private var points: [[Double]] = []
    private var waitingForPermission = false
    private(set) var permissionDenied = false

    private override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 5          // meters between points
        manager.activityType = .fitness
        manager.pausesLocationUpdatesAutomatically = false
    }

    func start(exId: String) {
        manager.stopUpdatingLocation()
        self.exId = exId
        startedAt = Date()
        points = []
        switch manager.authorizationStatus {
        case .notDetermined:
            waitingForPermission = true
            manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways:
            permissionDenied = false
            beginUpdates()
        default:
            // Location turned off for the app: nothing is recorded, and the
            // web page falls back to a route from Apple Health if there is one.
            permissionDenied = true
        }
    }

    func stop() -> (exId: String?, points: [[Double]], startedAt: Date?) {
        manager.stopUpdatingLocation()
        if canRecordInBackground { manager.allowsBackgroundLocationUpdates = false }
        let result = (exId: exId, points: points, startedAt: startedAt)
        exId = nil
        startedAt = nil
        points = []
        waitingForPermission = false
        return result
    }

    // Setting allowsBackgroundLocationUpdates without the "location"
    // background mode in Info.plist crashes the app, so it is checked first.
    private var canRecordInBackground: Bool {
        let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
        return modes.contains("location")
    }

    private func beginUpdates() {
        if canRecordInBackground {
            manager.allowsBackgroundLocationUpdates = true
            manager.showsBackgroundLocationIndicator = true
        }
        manager.startUpdatingLocation()
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard waitingForPermission else { return }
        switch manager.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways:
            waitingForPermission = false
            permissionDenied = false
            if exId != nil { beginUpdates() }
        case .denied, .restricted:
            waitingForPermission = false
            permissionDenied = true
        default:
            break
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard exId != nil, let started = startedAt else { return }
        for location in locations {
            // Skip rough fixes (GPS still settling, indoors) and anything
            // cached from before Start.
            guard location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 50,
                  location.timestamp >= started.addingTimeInterval(-5) else { continue }
            points.append([location.coordinate.latitude, location.coordinate.longitude,
                           location.timestamp.timeIntervalSince1970 * 1000])
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        #if DEBUG
        print("FCF RouteRecorder:", error)
        #endif
    }
}
