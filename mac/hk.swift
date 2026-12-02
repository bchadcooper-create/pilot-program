import HealthKit
import Foundation
import CoreLocation

// MARK: - HealthKitManager
//
// Handles all HealthKit interactions for Flight Crew Fitness.
//
// Flow:
//   1. Web app sends:  window.webkit.messageHandlers.healthkit.postMessage({ action: "requestPermission" })
//   2. ViewController calls HealthKitManager.requestPermissionAndSync()
//   3. iOS shows the standard Health permission sheet (required by Apple — no way around it)
//   4. Once granted, we read available data and detect which devices contributed it
//   5. We post a single fcf:healthkit event back to the web app with everything
//
// The web app listens for fcf:healthkit and stores the payload in ST (app state),
// which drives the Connected Devices page and the Today briefing.

class HealthKitManager {

    static let shared = HealthKitManager()
    // BUG FIX (independent review finding): recreated fresh on every
    // single workout formatted — DateFormatter/ISO8601DateFormatter
    // construction is a genuinely nontrivial allocation, not free, and a
    // shared static instance works identically here since nothing about
    // this formatting is per-instance state.
    private static let iso8601Formatter = ISO8601DateFormatter()
    // Build 11: the store is shared with HealthKitManager+Build11.swift
    // (writes, extra reads, observers), so no longer private.
    let store = HKHealthStore()
    private init() {}

    // ── Types we read ────────────────────────────────────────────────────────

    private let readTypes: Set<HKObjectType> = {
        var types = Set<HKObjectType>()
        // BUG FIX (independent review finding, confirmed real): heartRate,
        // oxygenSaturation, and respiratoryRate were requested here but
        // never actually queried anywhere in this file — asking for
        // permission to data the app doesn't use violates least-
        // privilege for no benefit. Removed; add back alongside an
        // actual query in syncAll if a future feature needs one of them,
        // rather than requesting it speculatively ahead of time.
        let quantityTypeIds: [HKQuantityTypeIdentifier] = [
            .stepCount,
            .heartRateVariabilitySDNN,
            .restingHeartRate,
            .activeEnergyBurned,
            // Distance for runs and walks (see distanceBetween below). The
            // iPhone records this from its own motion sensors, and a watch
            // adds to it. Added 2026-10-07 in place of in-app GPS.
            .distanceWalkingRunning,
        ]
        for id in quantityTypeIds {
            if let t = HKQuantityType.quantityType(forIdentifier: id) { types.insert(t) }
        }
        if let sleep = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) {
            types.insert(sleep)
        }
        if let workout = HKObjectType.workoutType() as? HKObjectType {
            types.insert(workout)
        }
        return types
    }()

    // ── Build 7: hearing test (audiogram) ────────────────────────────────────
    // The AirPods Pro hearing test saves an audiogram to Apple Health. This
    // reads the most recent one so the FAA Medical > Hearing page can set it
    // against the FAA audiogram thresholds. Asked for on its own, only when
    // the user taps the button on that page, so the Health sheet at login is
    // unchanged for everyone who never uses it. Read-only. The result goes
    // to the web page and is kept on the phone only.
    //
    // Apple does not tell an app whether READ access was denied (privacy),
    // so "no audiogram" and "access not allowed" look the same here: found
    // is false and the page explains both possibilities.
    //
    // leftEarSensitivity / rightEarSensitivity are marked deprecated from
    // iOS 18.1 in favor of `tests`, but still return the values and work on
    // every iOS version this app supports. Expect a deprecation WARNING
    // here, not an error.
    func latestAudiogram(completion: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(["success": false, "code": "unavailable"])
            return
        }
        let type = HKObjectType.audiogramSampleType()
        store.requestAuthorization(toShare: nil, read: [type]) { [weak self] _, error in
            guard let self = self else { return }
            if let error = error {
                completion(["success": false, "code": "auth_error", "message": error.localizedDescription])
                return
            }
            let newestFirst = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let query = HKSampleQuery(sampleType: type, predicate: nil, limit: 1, sortDescriptors: [newestFirst]) { _, samples, error in
                if let error = error {
                    completion(["success": false, "code": "query_error", "message": error.localizedDescription])
                    return
                }
                guard let sample = samples?.first as? HKAudiogramSample else {
                    completion(["success": true, "found": false])
                    return
                }
                let hz = HKUnit.hertz()
                let dbHL = HKUnit.decibelHearingLevel()
                var points: [[String: Any]] = []
                for point in sample.sensitivityPoints {
                    var entry: [String: Any] = ["hz": point.frequency.doubleValue(for: hz)]
                    if let left = point.leftEarSensitivity { entry["left"] = left.doubleValue(for: dbHL) }
                    if let right = point.rightEarSensitivity { entry["right"] = right.doubleValue(for: dbHL) }
                    points.append(entry)
                }
                completion([
                    "success": true,
                    "found": true,
                    "date": Self.iso8601Formatter.string(from: sample.endDate),
                    "source": sample.sourceRevision.source.name,
                    "points": points,
                ])
            }
            self.store.execute(query)
        }
    }

    // ── Permission request + initial sync ────────────────────────────────────

    func requestPermissionAndSync(completion: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(["available": false])
            return
        }

        store.requestAuthorization(toShare: nil, read: readTypes) { [weak self] granted, error in
            guard let self = self else { return }
            if let error = error {
                completion(["available": true, "granted": false, "error": error.localizedDescription])
                return
            }
            if !granted {
                completion(["available": true, "granted": false])
                return
            }
            // BUG FIX (independent review findings — one part correct
            // as originally written, one part genuinely worth fixing,
            // sorted out by checking Apple's own documented behavior
            // directly rather than assuming): `granted` here does NOT
            // mean every requested read type was actually authorized —
            // it only means the sheet was presented and responded to at
            // least once. Proceeding to syncAll regardless (rather than
            // trying to gate on some notion of "fully granted" first) IS
            // the correct approach though, not a bug to fix: HealthKit
            // deliberately does not expose per-type READ authorization
            // status at all (confirmed directly — authorizationStatus(
            // for:) is documented to return unreliable/always-denied-
            // looking values for read-only types specifically, so a
            // request to check "which types were granted" up front
            // wouldn't actually work even if added). The only reliable
            // way to know what's actually readable is to attempt each
            // query and see what comes back — which is exactly what
            // syncAll already does, and why individual metric keys are
            // simply absent from the payload for anything not granted,
            // rather than the payload claiming false confidence about
            // any specific type.
            self.syncAll(completion: completion)
        }
    }

    // ── Read all data and build the payload ──────────────────────────────────

    // BUG FIX (independent review findings, both confirmed real via direct
    // inspection — not theoretical): HKSampleQuery/HKStatisticsQuery
    // completions run on an arbitrary HealthKit-internal background
    // queue, with no guarantee that different query objects' callbacks
    // are serialized relative to each other — several of these fire
    // concurrently in practice. syncAll's `payload` dictionary and
    // detectDevices's `sourceNames` set were both being mutated directly
    // from these callbacks with no synchronization at all — a genuine
    // data race on Swift's Dictionary/Set internals, not just a style
    // nitpick, and capable of actually corrupting state or crashing.
    // A plain lock around every write is the same fix already applied to
    // PurchaseManager's cachedProducts for the identical underlying
    // problem, chosen there and here over converting to an actor because
    // that changes call-site requirements for every caller in ways that
    // can't be compile-verified without an actual Xcode build. Scoped
    // locally to each call rather than a shared instance property, so
    // two overlapping syncAll calls (e.g. a rapid double-tap) don't
    // contend on each other's lock unnecessarily — each call protects
    // only its own payload.

    func syncAll(forceDevices: Bool = false, completion: @escaping ([String: Any]) -> Void) {
        let group = DispatchGroup()
        var payload: [String: Any] = ["available": true, "granted": true]
        let payloadLock = NSLock()
        func setPayload(_ key: String, _ value: Any) {
            payloadLock.lock(); defer { payloadLock.unlock() }
            payload[key] = value
        }

        // Today's date range
        let calendar = Calendar.current
        let startOfDay = calendar.startOfDay(for: Date())
        let now = Date()
        let last30Days = calendar.date(byAdding: .day, value: -30, to: now) ?? now

        // Steps today
        group.enter()
        querySum(.stepCount, unit: HKUnit.count(), start: startOfDay, end: now) { value in
            if let v = value { setPayload("stepsToday", Int(v)) }
            group.leave()
        }

        // Active energy today
        group.enter()
        querySum(.activeEnergyBurned, unit: HKUnit.kilocalorie(), start: startOfDay, end: now) { value in
            if let v = value { setPayload("activeCaloriesToday", Int(v)) }
            group.leave()
        }

        // Latest resting heart rate
        group.enter()
        queryLatestQuantity(.restingHeartRate, unit: HKUnit(from: "count/min")) { value, source in
            if let v = value { setPayload("restingHR", Int(v)) }
            if let s = source { setPayload("restingHRSource", s) }
            group.leave()
        }

        // Latest HRV (SDNN), with the date of the sample it came from.
        // Build 13: see latestHRVSample in HealthKitManager+Build11. Without
        // the date, a reading up to six days old is indistinguishable from
        // this morning's and gets recorded again as today's baseline value.
        group.enter()
        latestHRVSample { value, source, sampleDate in
            if let v = value { setPayload("hrv", Int(v)) }
            if let s = source { setPayload("hrvSource", s) }
            if let d = sampleDate { setPayload("hrvDate", d) }
            group.leave()
        }

        // Last night's sleep (last 24 hours, take the longest asleep block)
        group.enter()
        querySleep(start: calendar.date(byAdding: .hour, value: -24, to: now) ?? now, end: now) { minutes, source in
            if let m = minutes { setPayload("sleepMinutes", m) }
            if let s = source { setPayload("sleepSource", s) }
            // Tells the web app this build adds up the whole night
            // (build 6 reported only the longest unbroken stretch).
            setPayload("sleepCalc", 2)
            group.leave()
        }

        // Last workout (last 30 days)
        group.enter()
        queryLastWorkout(start: last30Days, end: now) { workoutData, source in
            if let w = workoutData { setPayload("lastWorkout", w) }
            if let s = source { setPayload("lastWorkoutSource", s) }
            group.leave()
        }

        // Detect connected devices from recent samples
        group.enter()
        detectDevices(force: forceDevices) { devices in
            setPayload("detectedDevices", devices)
            group.leave()
        }

        group.notify(queue: .main) {
            completion(payload)
        }
    }

    // ── Query helpers ─────────────────────────────────────────────────────────

    // BUG FIX (independent review finding): every query helper here
    // silently discarded the Error? HealthKit passed to its callback —
    // a permission or store-level error became an indistinguishable nil
    // in the payload, with nothing to explain why. DEBUG-only, matching
    // the logging discipline already used elsewhere in this app's
    // native code.
    private func logNative(_ message: String) {
        #if DEBUG
        print("FCF HealthKitManager:", message)
        #endif
    }

    // ── Distance for a run or walk ───────────────────────────────────────────
    //
    // Requested 2026-10-07: log distance for runs and walks without typing
    // it. GPS in the app was turned down (the web page is paused when the
    // phone locks, GPS reads nothing on a treadmill, and it would add a
    // location permission). Apple Health already has the distance.
    //
    // NOT YET BUILT OR TESTED ON A DEVICE. Written without a compiler.

    private var distanceReadTypes: Set<HKObjectType> {
        var types = Set<HKObjectType>()
        if let d = HKQuantityType.quantityType(forIdentifier: .distanceWalkingRunning) { types.insert(d) }
        if let workout = HKObjectType.workoutType() as? HKObjectType { types.insert(workout) }
        return types
    }

    /// Miles walked or run between two moments, from every source Health
    /// has (phone motion sensors, a watch), counted once. Used when the
    /// run was timed with the stopwatch in the app.
    func distanceBetween(start: Date, end: Date, completion: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(["success": false, "code": "unavailable"]); return
        }
        guard end > start else {
            completion(["success": false, "code": "bad_window"]); return
        }
        // Someone who connected Health before this build was never asked
        // for distance. Asking here shows the Health sheet for the new item
        // only, the first time, and is a no-op after that.
        store.requestAuthorization(toShare: nil, read: distanceReadTypes) { [weak self] _, error in
            guard let self = self else { return }
            if let error = error { self.logNative("distanceBetween authorization error: \(error)") }
            self.querySum(.distanceWalkingRunning, unit: .mile(), start: start, end: end) { miles in
                if let miles = miles, miles > 0 {
                    completion(["success": true, "miles": (miles * 100).rounded() / 100, "source": "Apple Health"])
                } else {
                    completion(["success": false, "code": "no_distance"])
                }
            }
        }
    }

    /// The latest run, walk or hike recorded to Health in the last 24
    /// hours that has a distance, with its time. Reads workouts, which the
    /// app already had permission for.
    func recentDistanceWorkout(completion: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(["success": false, "code": "unavailable"]); return
        }
        let end = Date()
        let start = end.addingTimeInterval(-24 * 60 * 60)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
        let query = HKSampleQuery(sampleType: HKWorkoutType.workoutType(),
                                  predicate: predicate,
                                  limit: 20,
                                  sortDescriptors: [sort]) { [weak self] _, samples, error in
            if let error = error { self?.logNative("recentDistanceWorkout error: \(error)") }
            let workouts = (samples as? [HKWorkout]) ?? []
            let wanted: [HKWorkoutActivityType] = [.running, .walking, .hiking]
            let match = workouts.first { workout in
                wanted.contains(workout.workoutActivityType)
                    && (workout.totalDistance?.doubleValue(for: .mile()) ?? 0) > 0
            }
            guard let workout = match,
                  let miles = workout.totalDistance?.doubleValue(for: .mile()) else {
                completion(["success": false, "code": "no_workout"]); return
            }
            completion([
                "success": true,
                "miles": (miles * 100).rounded() / 100,
                "seconds": Int(workout.duration.rounded()),
                "activityType": workout.workoutActivityType.name,
                "endedAt": Self.iso8601Formatter.string(from: workout.endDate),
                "source": workout.sourceRevision.source.name
            ])
        }
        store.execute(query)
    }

    // ── Route of a run or walk (route maps, requested Nov 22 2026) ──────────
    //
    // Reads the GPS route another app (Apple Watch, Oura, Strava) saved with
    // a run, walk or hike in Apple Health. With a window (the stopwatch's
    // start and stop) it picks the workout that overlaps it most; without
    // one, the latest such workout in the last 24 hours that has a route.
    // Read-only. The web app keeps the route on the phone unless the member
    // shares it. Written without a compiler; see docs/route-map-spec.md.

    private var routeReadTypes: Set<HKObjectType> {
        var types = Set<HKObjectType>()
        types.insert(HKObjectType.workoutType())
        types.insert(HKSeriesType.workoutRoute())
        return types
    }

    func workoutRoute(start: Date?, end: Date?, completion: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(["success": false, "code": "unavailable"]); return
        }
        store.requestAuthorization(toShare: nil, read: routeReadTypes) { [weak self] _, error in
            guard let self = self else { return }
            if let error = error { self.logNative("workoutRoute authorization error: \(error)") }
            let now = Date()
            // Search a little past both ends of the window: a watch workout
            // is often started a few seconds before or after the stopwatch.
            let from = start.map { $0.addingTimeInterval(-10 * 60) } ?? now.addingTimeInterval(-24 * 60 * 60)
            let to = end.map { $0.addingTimeInterval(10 * 60) } ?? now
            let predicate = HKQuery.predicateForSamples(withStart: from, end: to)
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let query = HKSampleQuery(sampleType: HKWorkoutType.workoutType(), predicate: predicate,
                                      limit: 20, sortDescriptors: [sort]) { [weak self] _, samples, error in
                guard let self = self else { return }
                if let error = error { self.logNative("workoutRoute workout query error: \(error)") }
                let wanted: [HKWorkoutActivityType] = [.running, .walking, .hiking]
                var candidates = ((samples as? [HKWorkout]) ?? []).filter { wanted.contains($0.workoutActivityType) }
                if let s = start, let e = end {
                    func overlap(_ w: HKWorkout) -> TimeInterval {
                        return max(0, min(w.endDate, e).timeIntervalSince(max(w.startDate, s)))
                    }
                    candidates = candidates.filter { overlap($0) > 0 }.sorted { overlap($0) > overlap($1) }
                }
                self.firstRoute(in: candidates, completion: completion)
            }
            self.store.execute(query)
        }
    }

    // Tries each workout in order until one has a route with points.
    private func firstRoute(in workouts: [HKWorkout], completion: @escaping ([String: Any]) -> Void) {
        guard let workout = workouts.first else {
            completion(["success": false, "code": "no_route"]); return
        }
        let rest = Array(workouts.dropFirst())
        let routePredicate = HKQuery.predicateForObjects(from: workout)
        let routeQuery = HKSampleQuery(sampleType: HKSeriesType.workoutRoute(), predicate: routePredicate,
                                       limit: HKObjectQueryNoLimit, sortDescriptors: nil) { [weak self] _, samples, error in
            guard let self = self else { return }
            if let error = error { self.logNative("workoutRoute route query error: \(error)") }
            let routes = ((samples as? [HKWorkoutRoute]) ?? []).sorted { $0.startDate < $1.startDate }
            self.readLocations(of: routes, collected: []) { points in
                if points.count >= 2 {
                    completion([
                        "success": true,
                        "points": points,
                        "source": workout.sourceRevision.source.name,
                        "activityType": workout.workoutActivityType.name,
                        "startMs": workout.startDate.timeIntervalSince1970 * 1000,
                        "endMs": workout.endDate.timeIntervalSince1970 * 1000,
                    ])
                } else {
                    self.firstRoute(in: rest, completion: completion)
                }
            }
        }
        store.execute(routeQuery)
    }

    // A route arrives in batches; `done` is true on the last one.
    private func readLocations(of routes: [HKWorkoutRoute], collected: [[Double]],
                               completion: @escaping ([[Double]]) -> Void) {
        guard let route = routes.first else { completion(collected); return }
        var points = collected
        var finished = false
        let query = HKWorkoutRouteQuery(route: route) { [weak self] _, locations, done, error in
            if let error = error {
                self?.logNative("workoutRoute locations error: \(error)")
                if !finished { finished = true; self?.readLocations(of: Array(routes.dropFirst()), collected: points, completion: completion) }
                return
            }
            for location in locations ?? [] where location.horizontalAccuracy >= 0 {
                points.append([location.coordinate.latitude, location.coordinate.longitude,
                               location.timestamp.timeIntervalSince1970 * 1000])
            }
            if done && !finished {
                finished = true
                self?.readLocations(of: Array(routes.dropFirst()), collected: points, completion: completion)
            }
        }
        store.execute(query)
    }

    private func querySum(_ typeId: HKQuantityTypeIdentifier,
                          unit: HKUnit,
                          start: Date,
                          end: Date,
                          completion: @escaping (Double?) -> Void) {
        guard let type = HKQuantityType.quantityType(forIdentifier: typeId) else {
            completion(nil); return
        }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        let query = HKStatisticsQuery(quantityType: type,
                                      quantitySamplePredicate: predicate,
                                      options: .cumulativeSum) { [weak self] _, stats, error in
            if let error = error { self?.logNative("querySum(\(typeId.rawValue)) error: \(error)") }
            completion(stats?.sumQuantity()?.doubleValue(for: unit))
        }
        store.execute(query)
    }

    private func queryLatestQuantity(_ typeId: HKQuantityTypeIdentifier,
                                     unit: HKUnit,
                                     completion: @escaping (Double?, String?) -> Void) {
        guard let type = HKQuantityType.quantityType(forIdentifier: typeId) else {
            completion(nil, nil); return
        }
        // BUG FIX (independent review finding, confirmed real): predicate
        // was nil, meaning this returned the single most recent sample of
        // ALL TIME — a user who hasn't worn a device in months still got
        // that stale reading presented as current, with no way to tell
        // it was old. Bounding to the last 7 days means a genuinely
        // stale device shows as "no data" (nil) rather than silently
        // wrong, matching the same recency window detectDevices already
        // uses for its own device-freshness check.
        let cutoff = Calendar.current.date(byAdding: .day, value: -7, to: Date()) ?? Date.distantPast
        let predicate = HKQuery.predicateForSamples(withStart: cutoff, end: Date())
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
        let query = HKSampleQuery(sampleType: type, predicate: predicate,
                                  limit: 1, sortDescriptors: [sort]) { [weak self] _, samples, error in
            if let error = error { self?.logNative("queryLatestQuantity(\(typeId.rawValue)) error: \(error)") }
            guard let sample = samples?.first as? HKQuantitySample else {
                completion(nil, nil); return
            }
            let value = sample.quantity.doubleValue(for: unit)
            let source = sample.sourceRevision.source.name
            completion(value, source)
        }
        store.execute(query)
    }

    private func querySleep(start: Date, end: Date,
                            completion: @escaping (Int?, String?) -> Void) {
        guard let type = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) else {
            completion(nil, nil); return
        }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
        let query = HKSampleQuery(sampleType: type, predicate: predicate,
                                  limit: HKObjectQueryNoLimit, sortDescriptors: [sort]) { [weak self] _, samples, error in
            if let error = error { self?.logNative("querySleep error: \(error)") }
            guard let samples = samples as? [HKCategorySample] else {
                completion(nil, nil); return
            }
            // BUG FIX (independent review findings, both confirmed real
            // and worth fixing together): this used to sum every asleep
            // sample's duration directly. Two separate problems with
            // that, addressed together below:
            // (1) A pilot with more than one sleep-tracking source
            // (Apple Watch auto-detection, an Oura ring, a third-party
            // app) gets OVERLAPPING samples for the same physical sleep
            // period from HealthKit — summing raw samples double- or
            // triple-counts that overlap, and could report something
            // like 20+ hours of "sleep" in an 8-hour night.
            // (2) Even with overlaps correctly merged, this comment's
            // own stated intent — "take the longest asleep block" — was
            // never actually implemented; a mid-day nap within the same
            // 24h lookback window would still get summed in alongside
            // the overnight sleep rather than reported (or ignored)
            // separately from it.
            // Fix: merge overlapping/adjacent intervals into non-
            // overlapping blocks first (solves #1), then report the
            // single longest merged block as "last night's sleep"
            // (solves #2 and actually matches what this comment already
            // said it was doing).
            let asleepValues: Set<Int> = [
                HKCategoryValueSleepAnalysis.asleep.rawValue,
                HKCategoryValueSleepAnalysis.asleepREM.rawValue,
                HKCategoryValueSleepAnalysis.asleepCore.rawValue,
                HKCategoryValueSleepAnalysis.asleepDeep.rawValue
            ]
            let asleepSamples = samples
                .filter { asleepValues.contains($0.value) }
                .sorted { $0.startDate < $1.startDate }

            // BUG FIX (Nov 5 2026, v5.51.6): Oura and Apple Watch write a
            // night as many stage samples (core, deep, REM) with "awake"
            // samples between them. Awake samples are filtered out above,
            // so every wake-up left a gap, and the old code reported only
            // the longest unbroken stretch (52 minutes for a full night).
            // Now: merge overlaps (no double counting across sources), then
            // join blocks less than 90 minutes apart into one sleep session,
            // and report the asleep minutes of the biggest session.
            var merged: [(start: Date, end: Date, source: String)] = []
            for sample in asleepSamples {
                let sourceName = sample.sourceRevision.source.name
                if let last = merged.last, sample.startDate <= last.end {
                    if sample.endDate > last.end {
                        merged[merged.count - 1].end = sample.endDate
                    }
                } else {
                    merged.append((start: sample.startDate, end: sample.endDate, source: sourceName))
                }
            }

            let maxGap: TimeInterval = 90 * 60
            var sessions: [(end: Date, asleep: TimeInterval, source: String)] = []
            for block in merged {
                let span = block.end.timeIntervalSince(block.start)
                if let last = sessions.last, block.start.timeIntervalSince(last.end) < maxGap {
                    sessions[sessions.count - 1].end = block.end
                    sessions[sessions.count - 1].asleep += span
                } else {
                    sessions.append((end: block.end, asleep: span, source: block.source))
                }
            }

            guard let night = sessions.max(by: { $0.asleep < $1.asleep }) else {
                completion(nil, nil); return
            }
            let minutes = Int(night.asleep / 60)
            completion(minutes > 0 ? minutes : nil, night.source)
        }
        store.execute(query)
    }

    private func queryLastWorkout(start: Date, end: Date,
                                  completion: @escaping ([String: Any]?, String?) -> Void) {
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
        let query = HKSampleQuery(sampleType: HKWorkoutType.workoutType(),
                                  predicate: predicate,
                                  limit: 1,
                                  sortDescriptors: [sort]) { [weak self] _, samples, error in
            if let error = error { self?.logNative("queryLastWorkout error: \(error)") }
            guard let workout = samples?.first as? HKWorkout else {
                completion(nil, nil); return
            }
            let data: [String: Any] = [
                "activityType": workout.workoutActivityType.name,
                // BUG FIX (independent review finding): the switch below
                // only names the common fitness types and falls back to
                // generic "Workout" for the rest (flexibility, cooldown,
                // martial arts, dance, pilates, and others aren't
                // covered). Including the raw type value alongside the
                // display name lets the web side map anything this
                // switch doesn't recognize, rather than needing a native
                // update every time a new activity type needs a name.
                "activityTypeRaw": workout.workoutActivityType.rawValue,
                "durationMinutes": Int(workout.duration / 60),
                "calories": Int(workout.totalEnergyBurned?.doubleValue(for: .kilocalorie()) ?? 0),
                "date": Self.iso8601Formatter.string(from: workout.endDate)
            ]
            let source = workout.sourceRevision.source.name
            completion(data, source)
        }
        store.execute(query)
    }

    // ── Device detection ──────────────────────────────────────────────────────
    //
    // We look at the source names on recent samples. Apple Watch shows up as
    // "Chad's Apple Watch" (or similar). Oura writes to HealthKit as "Oura"
    // if the user has the Oura app installed and has granted it HealthKit access.
    // Whoop, Garmin, etc. follow the same pattern.

    // Build 11: the device list is three of the ten queries in every
    // refresh and changes about never, so it is kept for a day
    // (UserDefaults). The Refresh button on Connected Devices passes
    // force to look again.
    static let devicesCacheKey = "fcfDevicesCache"
    func detectDevices(force: Bool = false, completion: @escaping ([[String: String]]) -> Void) {
        if !force, let cached = UserDefaults.standard.dictionary(forKey: Self.devicesCacheKey),
           let at = cached["at"] as? Double, Date().timeIntervalSince1970 - at < 24 * 3600,
           let devices = cached["devices"] as? [[String: String]] {
            completion(devices); return
        }
        detectDevicesNow { devices in
            UserDefaults.standard.set(["at": Date().timeIntervalSince1970, "devices": devices], forKey: Self.devicesCacheKey)
            completion(devices)
        }
    }

    private func detectDevicesNow(completion: @escaping ([[String: String]]) -> Void) {
        guard let hrvType = HKQuantityType.quantityType(forIdentifier: .heartRateVariabilitySDNN),
              let sleepType = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) else {
            completion([]); return
        }

        let cutoff = Calendar.current.date(byAdding: .day, value: -7, to: Date()) ?? Date.distantPast
        let predicate = HKQuery.predicateForSamples(withStart: cutoff, end: Date())
        var sourceNames = Set<String>()
        let sourceNamesLock = NSLock()
        let group = DispatchGroup()

        let typesToCheck: [HKSampleType] = [hrvType, sleepType, HKWorkoutType.workoutType()]
        for sampleType in typesToCheck {
            group.enter()
            let query = HKSampleQuery(sampleType: sampleType, predicate: predicate,
                                      limit: 50, sortDescriptors: nil) { [weak self] _, samples, error in
                if let error = error { self?.logNative("detectDevices query error: \(error)") }
                // BUG FIX (independent review finding, confirmed real):
                // see the fuller explanation on syncAll's payloadLock —
                // same underlying issue, these three queries' completions
                // aren't guaranteed serialized relative to each other.
                sourceNamesLock.lock()
                (samples ?? []).forEach { sourceNames.insert($0.sourceRevision.source.name) }
                sourceNamesLock.unlock()
                group.leave()
            }
            store.execute(query)
        }

        // BUG FIX (independent review finding): this used to notify on
        // .global(). detectDevices's only current caller (syncAll) is
        // unaffected either way, since syncAll's own outer group.notify
        // already redispatches to .main regardless of which thread
        // setPayload("detectedDevices", ...) was called from — but a
        // future caller invoking this directly to update UI would get a
        // background-thread completion with no reason to expect one.
        group.notify(queue: .main) {
            var devices: [[String: String]] = []
            for name in sourceNames {
                let lower = name.lowercased()
                let kind: String
                if lower.contains("apple watch") || lower.contains("watch") {
                    kind = "appleWatch"
                } else if lower.contains("oura") {
                    kind = "oura"
                } else if lower.contains("whoop") {
                    kind = "whoop"
                } else if lower.contains("garmin") {
                    kind = "garmin"
                } else if lower.contains("iphone") || lower.contains(Bundle.main.bundleIdentifier ?? "") {
                    kind = "iphone"
                } else {
                    kind = "other"
                }
                devices.append(["name": name, "kind": kind])
            }
            completion(devices)
        }
    }
}

// MARK: - HKWorkoutActivityType name helper

extension HKWorkoutActivityType {
    var name: String {
        switch self {
        case .running: return "Running"
        case .cycling: return "Cycling"
        case .swimming: return "Swimming"
        case .walking: return "Walking"
        case .hiking: return "Hiking"
        case .rowing: return "Rowing"
        case .functionalStrengthTraining: return "Strength Training"
        case .traditionalStrengthTraining: return "Strength Training"
        case .highIntensityIntervalTraining: return "HIIT"
        case .yoga: return "Yoga"
        case .crossTraining: return "Cross Training"
        // BUG FIX (independent review finding): plain `default:` compiles
        // silently today but gives no warning when Apple adds a new
        // HKWorkoutActivityType case in a future SDK — @unknown default
        // makes that a compiler warning instead of something only noticed
        // by a user reporting "my workout just says Workout."
        @unknown default: return "Workout"
        }
    }
}
