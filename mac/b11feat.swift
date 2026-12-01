import UIKit
import WidgetKit
import ActivityKit
import VisionKit
// Vision, explicitly: the barcode symbologies (.ean13 and friends) and the
// observation.symbology property live there, and VisionKit stopped
// re-exporting them.
import Vision
import ContactsUI
import MessageUI
import BackgroundTasks
import StoreKit

// MARK: - Build 11 (Dec 1 2026): the native pieces behind the new bridge messages
//
//   liveActivity   rest timer and workout-in-progress on the Lock Screen
//                  and in the Dynamic Island (FCFLiveActivity)
//   widgets        data for the Home and Lock Screen widgets (FCFWidgetsWriter)
//   scanner        barcode and nutrition-label scanner (FCFScanner)
//   invite         pick one contact (no Contacts permission) and prefill an
//                  iMessage with the invite link (FCFInvite)
//   storeKit       manageSubscriptions, redeemCode, refund (in ViewController)
//   background     BGAppRefreshTask: re-read the calendar and reset reminders
//                  while the app is closed (FCFBackgroundRefresh)
//
// Each one degrades quietly on an iPhone that cannot do it (older iOS, no
// Messages, no camera): the reply carries a code and the web page keeps
// its existing path.

// MARK: - Live Activity

final class FCFLiveActivity {
    static let shared = FCFLiveActivity()
    private var activity: Activity<FCFActivityAttributes>?
    private init() {}

    private func state(from body: [String: Any]) -> FCFActivityAttributes.ContentState {
        let mode = (body["mode"] as? String) == "rest" ? "rest" : "workout"
        let endsAt = (body["restEndsAtMs"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) }
        return FCFActivityAttributes.ContentState(
            mode: mode,
            restEndsAt: mode == "rest" ? endsAt : nil,
            exercise: String((body["exercise"] as? String ?? "Workout").prefix(40)),
            setLine: String((body["setLine"] as? String ?? "").prefix(60)),
            setsDone: (body["setsDone"] as? NSNumber)?.intValue ?? 0,
            setsTotal: (body["setsTotal"] as? NSNumber)?.intValue ?? 0)
    }

    /// body: { action: start|update|end, workoutTitle, startedAtMs, mode,
    ///         restEndsAtMs, exercise, setLine, setsDone, setsTotal }
    func handle(_ body: [String: Any]) -> [String: Any] {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            return ["success": false, "code": "activities_disabled"]
        }
        let action = body["action"] as? String ?? ""
        switch action {
        case "start":
            // One at a time: end anything left from an earlier workout. This
            // must snapshot before the request below, not after - see endAll().
            endAll()
            let startedAt = (body["startedAtMs"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) } ?? Date()
            let attrs = FCFActivityAttributes(workoutTitle: String((body["workoutTitle"] as? String ?? "Workout").prefix(30)), startedAt: startedAt)
            let st = state(from: body)
            do {
                if #available(iOS 16.2, *) {
                    activity = try Activity.request(attributes: attrs, content: ActivityContent(state: st, staleDate: nil), pushType: nil)
                } else {
                    activity = try Activity.request(attributes: attrs, contentState: st, pushType: nil)
                }
                return ["success": true, "status": "started"]
            } catch {
                return ["success": false, "code": "start_failed", "message": error.localizedDescription]
            }
        case "update":
            guard let act = activity else { return ["success": false, "code": "not_started"] }
            let st = state(from: body)
            Task {
                if #available(iOS 16.2, *) {
                    await act.update(ActivityContent(state: st, staleDate: nil))
                } else {
                    await act.update(using: st)
                }
            }
            return ["success": true, "status": "updated"]
        case "end":
            endAll()
            return ["success": true, "status": "ended"]
        default:
            return ["success": false, "code": "unsupported_action"]
        }
    }

    /// Ends the activities that exist *right now*.
    ///
    /// BUG FIX (Dec 1 2026, found on Chad's phone): the list used to be read
    /// inside the Task, which runs after this method returns. "start" calls
    /// endAll() and then immediately requests a new activity, so by the time
    /// the Task looked, Activity.activities also contained the activity that
    /// had just been created - and ended it. The symptom was maddening
    /// because nothing reported an error: Activity.request had succeeded, so
    /// `activity` stayed non-nil and every later update answered "updated",
    /// while iOS had already dismissed the Lock Screen card. The device log
    /// showed start success, update success, and an empty Lock Screen.
    ///
    /// Snapshotting synchronously fixes it: `Activity.activities` is a plain
    /// property, so the list is taken before the caller creates anything, and
    /// the Task can only end what was already there.
    func endAll() {
        activity = nil
        let doomed = Activity<FCFActivityAttributes>.activities
        guard !doomed.isEmpty else { return }
        Task {
            for act in doomed {
                if #available(iOS 16.2, *) {
                    await act.end(nil, dismissalPolicy: .immediate)
                } else {
                    await act.end(using: nil, dismissalPolicy: .immediate)
                }
            }
        }
    }
}

// MARK: - Widgets

enum FCFWidgetsWriter {
    /// body: any subset of FCFShared.WidgetData's fields (camelCase, same
    /// names). Missing fields keep their previous value; a null clears it.
    static func update(_ body: [String: Any]) -> [String: Any] {
        var d = FCFShared.readWidgetData()
        func str(_ k: String, _ set: (String?) -> Void) { if body.keys.contains(k) { set((body[k] as? String).flatMap { $0.isEmpty ? nil : $0 }) } }
        func dbl(_ k: String, _ set: (Double?) -> Void) { if body.keys.contains(k) { set((body[k] as? NSNumber)?.doubleValue) } }
        func int(_ k: String, _ set: (Int?) -> Void) { if body.keys.contains(k) { set((body[k] as? NSNumber)?.intValue) } }
        str("nextMealTime") { d.nextMealTime = $0 }
        str("nextMealName") { d.nextMealName = $0 }
        str("nextMealWhere") { d.nextMealWhere = $0 }
        str("nextMealSource") { d.nextMealSource = $0 }
        str("sessionTitle") { d.sessionTitle = $0 }
        str("sessionDetail") { d.sessionDetail = $0 }
        if let done = body["sessionDone"] as? Bool { d.sessionDone = done }
        dbl("waterLeftL") { d.waterLeftL = $0 }
        dbl("waterGoalL") { d.waterGoalL = $0 }
        str("waterUnit") { d.waterUnit = $0 }
        int("stepsToday") { d.stepsToday = $0 }
        int("readiness") { d.readiness = $0 }
        d.updatedAt = Date().timeIntervalSince1970 * 1000
        FCFShared.writeWidgetData(d)
        WidgetCenter.shared.reloadAllTimelines()
        return ["success": true]
    }

    static func clear() {
        FCFShared.writeWidgetData(FCFShared.WidgetData())
        WidgetCenter.shared.reloadAllTimelines()
    }
}

// MARK: - Scanner (VisionKit, iOS 16+)

final class FCFScanner: NSObject, DataScannerViewControllerDelegate {
    static let shared = FCFScanner()
    private var completion: (([String: Any]) -> Void)?
    private weak var scanner: DataScannerViewController?
    private var mode = "barcode"

    /// mode: "barcode" (UPC/EAN/QR) or "text" (a nutrition label). Replies
    /// once: { success, mode, barcode?, text?, code? }.
    func present(from host: UIViewController, mode: String, completion: @escaping ([String: Any]) -> Void) {
        guard DataScannerViewController.isSupported, DataScannerViewController.isAvailable else {
            completion(["success": false, "code": "unsupported", "mode": mode]); return
        }
        self.completion = completion
        self.mode = mode == "text" ? "text" : "barcode"
        let types: Set<DataScannerViewController.RecognizedDataType> = self.mode == "text"
            ? [.text()]
            : [.barcode(symbologies: [.upce, .ean8, .ean13, .code128, .qr, .dataMatrix])]
        let vc = DataScannerViewController(recognizedDataTypes: types, qualityLevel: .balanced,
                                           recognizesMultipleItems: false, isHighFrameRateTrackingEnabled: true,
                                           isPinchToZoomEnabled: true, isGuidanceEnabled: true, isHighlightingEnabled: true)
        vc.delegate = self
        vc.modalPresentationStyle = .fullScreen
        let close = UIButton(type: .system)
        close.setTitle("Cancel", for: .normal)
        close.setTitleColor(.white, for: .normal)
        close.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        close.backgroundColor = UIColor.black.withAlphaComponent(0.5)
        close.layer.cornerRadius = 18
        close.contentEdgeInsets = UIEdgeInsets(top: 8, left: 16, bottom: 8, right: 16)
        close.translatesAutoresizingMaskIntoConstraints = false
        close.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        vc.view.addSubview(close)
        let hint = UILabel()
        hint.text = self.mode == "text" ? "Point at the nutrition label, then tap the text" : "Point at the barcode"
        hint.textColor = .white
        hint.font = .systemFont(ofSize: 15, weight: .medium)
        hint.textAlignment = .center
        hint.backgroundColor = UIColor.black.withAlphaComponent(0.5)
        hint.layer.cornerRadius = 12
        hint.clipsToBounds = true
        hint.translatesAutoresizingMaskIntoConstraints = false
        vc.view.addSubview(hint)
        NSLayoutConstraint.activate([
            close.topAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.topAnchor, constant: 12),
            close.trailingAnchor.constraint(equalTo: vc.view.trailingAnchor, constant: -16),
            hint.bottomAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.bottomAnchor, constant: -24),
            hint.centerXAnchor.constraint(equalTo: vc.view.centerXAnchor),
            hint.widthAnchor.constraint(lessThanOrEqualTo: vc.view.widthAnchor, constant: -40),
            hint.heightAnchor.constraint(equalToConstant: 40),
        ])
        scanner = vc
        host.present(vc, animated: true) {
            do { try vc.startScanning() } catch { self.finish(["success": false, "code": "camera_failed", "mode": self.mode]) }
        }
    }

    @objc private func cancelTapped() { finish(["success": false, "code": "cancelled", "mode": mode]) }

    private func finish(_ result: [String: Any]) {
        let done = completion
        completion = nil
        scanner?.stopScanning()
        scanner?.dismiss(animated: true)
        scanner = nil
        done?(result)
    }

    // A barcode is taken the moment it is read; text waits for a tap so the
    // member picks the block they mean (the label, not the brand name).
    func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
        guard mode == "barcode" else { return }
        for item in addedItems {
            if case .barcode(let b) = item, let value = b.payloadStringValue, !value.isEmpty {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                finish(["success": true, "mode": "barcode", "barcode": value, "symbology": b.observation.symbology.rawValue])
                return
            }
        }
    }

    func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {
        switch item {
        case .text(let t):
            finish(["success": true, "mode": "text", "text": String(t.transcript.prefix(2000))])
        case .barcode(let b):
            if let value = b.payloadStringValue { finish(["success": true, "mode": "barcode", "barcode": value]) }
        @unknown default:
            break
        }
    }

    func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
        finish(["success": false, "code": "unavailable", "mode": mode, "message": "\(error)"])
    }
}

// MARK: - Invite a crew member (contact picker + Messages)
//
// CNContactPickerViewController needs NO Contacts permission: iOS shows the
// picker out of process and hands back only the one entry the member taps.
// The app never sees the rest of the address book. Chad, Dec 1 2026: make
// sharing easy without access to the whole contact list.

final class FCFInvite: NSObject, CNContactPickerDelegate, MFMessageComposeViewControllerDelegate {
    static let shared = FCFInvite()
    private weak var host: UIViewController?
    private var text = ""
    private var url = ""
    private var completion: (([String: Any]) -> Void)?

    func start(from host: UIViewController, text: String, url: String, completion: @escaping ([String: Any]) -> Void) {
        self.host = host
        self.text = text
        self.url = url
        self.completion = completion
        let picker = CNContactPickerViewController()
        picker.delegate = self
        picker.displayedPropertyKeys = [CNContactPhoneNumbersKey]
        picker.predicateForEnablingContact = NSPredicate(format: "phoneNumbers.@count > 0")
        picker.predicateForSelectionOfContact = NSPredicate(format: "phoneNumbers.@count == 1")
        picker.predicateForSelectionOfProperty = NSPredicate(format: "key == 'phoneNumbers'")
        host.present(picker, animated: true)
    }

    private func finish(_ result: [String: Any]) {
        let done = completion
        completion = nil
        done?(result)
    }

    func contactPickerDidCancel(_ picker: CNContactPickerViewController) {
        finish(["success": false, "code": "cancelled"])
    }

    func contactPicker(_ picker: CNContactPickerViewController, didSelect contact: CNContact) {
        guard let number = contact.phoneNumbers.first?.value.stringValue else { finish(["success": false, "code": "no_number"]); return }
        compose(to: number, name: contact.givenName)
    }

    func contactPicker(_ picker: CNContactPickerViewController, didSelect contactProperty: CNContactProperty) {
        guard let phone = contactProperty.value as? CNPhoneNumber else { finish(["success": false, "code": "no_number"]); return }
        compose(to: phone.stringValue, name: contactProperty.contact.givenName)
    }

    private func compose(to number: String, name: String) {
        // The picker dismisses itself; give it a beat before presenting Messages.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            guard let self = self, let host = self.host else { return }
            guard MFMessageComposeViewController.canSendText() else {
                // No Messages (iPad without iMessage): fall back to the share sheet.
                let sheet = UIActivityViewController(activityItems: [self.text, URL(string: self.url) as Any].compactMap { $0 }, applicationActivities: nil)
                if let pop = sheet.popoverPresentationController {
                    pop.sourceView = host.view
                    pop.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 0, height: 0)
                    pop.permittedArrowDirections = []
                }
                host.present(sheet, animated: true)
                self.finish(["success": true, "status": "share_sheet"])
                return
            }
            let vc = MFMessageComposeViewController()
            vc.messageComposeDelegate = self
            vc.recipients = [number]
            let greeting = name.isEmpty ? "" : "Hey \(name), "
            vc.body = greeting + self.text + (self.url.isEmpty ? "" : "\n" + self.url)
            host.present(vc, animated: true)
        }
    }

    func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
        controller.dismiss(animated: true)
        switch result {
        case .sent: finish(["success": true, "status": "sent"])
        case .cancelled: finish(["success": false, "code": "cancelled"])
        case .failed: finish(["success": false, "code": "send_failed"])
        @unknown default: finish(["success": false, "code": "unknown"])
        }
    }
}

// MARK: - Background refresh
//
// iOS wakes the app for a short task now and then (it decides when, often
// a few times a day). The task re-reads the calendar natively, works out
// the next flights, and re-runs the saved reminder set so pre-flight
// hydration and layover reminders follow a schedule change without the
// app being opened. Needs "fetch" in UIBackgroundModes and the identifier
// in BGTaskSchedulerPermittedIdentifiers (both in Info.plist).

enum FCFBackgroundRefresh {
    static let taskId = "fit.flightcrew.app.refresh"
    static let lastPrefsKey = "fcfLastNotifPrefs"

    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: taskId, using: nil) { task in
            guard let refresh = task as? BGAppRefreshTask else { task.setTaskCompleted(success: false); return }
            handle(refresh)
        }
    }

    static func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: taskId)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 4 * 3600)
        do { try BGTaskScheduler.shared.submit(request) } catch {
            #if DEBUG
            print("FCF: background refresh not scheduled:", error)
            #endif
        }
    }

    private static func handle(_ task: BGAppRefreshTask) {
        schedule() // the next one
        var finished = false
        let done = { (ok: Bool) in
            if finished { return }
            finished = true
            task.setTaskCompleted(success: ok)
        }
        task.expirationHandler = { done(false) }
        guard var prefs = UserDefaults.standard.dictionary(forKey: lastPrefsKey) else { done(true); return }
        let tz = UserDefaults.standard.string(forKey: "fcfBaseTimezone")
        CalendarManager.shared.syncEvents(baseTimezoneIdentifier: tz) { payload in
            guard (payload["granted"] as? Bool) == true, let events = payload["events"] as? [[String: Any]] else { done(true); return }
            // Same shape the web app sends: upcoming flights by title.
            let iso = ISO8601DateFormatter()
            iso.formatOptions = [.withInternetDateTime]
            let now = Date()
            var flights: [[String: String]] = []
            for ev in events {
                guard let title = ev["title"] as? String, let start = ev["start"] as? String,
                      let date = iso.date(from: start), date > now else { continue }
                let upper = title.uppercased()
                guard upper.hasPrefix("FLIGHT ") || upper.hasPrefix("FLT ") else { continue }
                var origin = "", destination = ""
                if let range = title.range(of: #"\b([A-Z]{3})\s*(?:-|–|>|/|to)\s*([A-Z]{3})\b"#, options: .regularExpression) {
                    let codes = title[range].components(separatedBy: CharacterSet.uppercaseLetters.inverted).filter { $0.count == 3 }
                    if codes.count >= 2 { origin = codes[0]; destination = codes[1] }
                }
                flights.append(["start": start, "origin": origin, "destination": destination])
            }
            prefs["upcomingFlights"] = Array(flights.sorted { ($0["start"] ?? "") < ($1["start"] ?? "") }.prefix(10))
            NotificationManager.shared.scheduleAll(prefs: prefs)
            // scheduleAll works through UNUserNotificationCenter callbacks;
            // give it a moment before the task is marked done.
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { done(true) }
        }
    }
}
