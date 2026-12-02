import HealthKit
import Foundation

// MARK: - Build 11 (Dec 1 2026): Apple Health writes, body readings, observers
//
// Three additions to HealthKitManager, kept in their own file:
//
//   1. WRITES. Workouts, nutrition (as a Food correlation), water, body
//      weight and NSDR (mindful minutes) can be saved to Apple Health, so
//      sessions count toward the rings and the Health app shows what was
//      eaten. Each kind has its own on/off switch in the web app
//      (Connected Devices > Send to Apple Health); nothing is written
//      unless the member turned that kind on. Write access is asked for
//      the first time a switch is turned on ("writeAuth"), never at login.
//
//   2. BODY READINGS. Weight, body fat and waist (smart scales), blood
//      pressure (home cuffs such as Withings and Omron), blood glucose
//      (meters and CGMs), VO2 max, and today's calories and protein logged
//      by another nutrition app. Read on request ("syncBody"), not on every
//      refresh, and replied on fcf:healthBody. Blood pressure and glucose
//      go to the FAA Medical page and stay on the phone, as that page
//      promises.
//
//   3. OBSERVERS. Instead of re-reading everything whenever the app comes
//      back to the screen, Apple Health tells the app when steps, sleep,
//      weight or blood pressure change (HKObserverQuery). ViewController
//      then refreshes once, throttled. Background delivery is enabled so a
//      change while the app is closed is known the moment it opens.
//
// Written without a compiler, like the rest of this folder: watch the
// first build's errors. Everything here targets iOS 16 or later.

extension HealthKitManager {

    // ── Write types ────────────────────────────────────────────────────────

    private static func writeTypes(for kinds: [String]) -> Set<HKSampleType> {
        var types = Set<HKSampleType>()
        func q(_ id: HKQuantityTypeIdentifier) { if let t = HKQuantityType.quantityType(forIdentifier: id) { types.insert(t) } }
        for kind in kinds {
            switch kind {
            case "workout":
                types.insert(HKObjectType.workoutType())
                q(.activeEnergyBurned); q(.distanceWalkingRunning)
            case "nutrition":
                q(.dietaryEnergyConsumed); q(.dietaryProtein); q(.dietaryCarbohydrates); q(.dietaryFatTotal)
            case "water":
                q(.dietaryWater)
            case "bodyMass":
                q(.bodyMass)
            case "mindful":
                if let t = HKObjectType.categoryType(forIdentifier: .mindfulSession) { types.insert(t) }
            default:
                break
            }
        }
        return types
    }

    /// Asks for write access to the given kinds (workout, nutrition, water,
    /// bodyMass, mindful). iOS shows its sheet only for types not yet
    /// decided. Reports per kind whether sharing is authorized: unlike
    /// reads, HealthKit does say whether WRITE access was granted.
    func requestWriteAuthorization(kinds: [String], completion: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(["success": false, "code": "unavailable"]); return
        }
        let types = Self.writeTypes(for: kinds)
        guard !types.isEmpty else { completion(["success": false, "code": "invalid_payload"]); return }
        store.requestAuthorization(toShare: types, read: nil) { [weak self] _, error in
            guard let self = self else { return }
            if let error = error {
                completion(["success": false, "code": "auth_error", "message": error.localizedDescription]); return
            }
            completion(["success": true, "authorized": self.writeStatus(kinds: kinds)])
        }
    }

    /// Which kinds currently have write access. Each kind is "authorized"
    /// only when every type it writes is sharing-authorized.
    func writeStatus(kinds: [String]) -> [String: Bool] {
        var out: [String: Bool] = [:]
        for kind in kinds {
            let types = Self.writeTypes(for: [kind])
            out[kind] = !types.isEmpty && types.allSatisfy { store.authorizationStatus(for: $0) == .sharingAuthorized }
        }
        return out
    }

    // ── Writes ─────────────────────────────────────────────────────────────

    /// body: { kind, ... }. Replies { success, kind, code?, message? }.
    /// Timestamps arrive as JavaScript milliseconds.
    func write(_ body: [String: Any], completion: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable(), let kind = body["kind"] as? String else {
            completion(["success": false, "code": "invalid_payload"]); return
        }
        let ms = { (key: String) -> Date? in (body[key] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) } }
        let num = { (key: String) -> Double? in (body[key] as? NSNumber)?.doubleValue }
        let reply = { (ok: Bool, code: String?, message: String?) in
            var out: [String: Any] = ["success": ok, "kind": kind]
            if let c = code { out["code"] = c }
            if let m = message { out["message"] = m }
            completion(out)
        }
        let metadata: [String: Any] = [HKMetadataKeyWasUserEntered: true]

        switch kind {
        case "workout":
            guard let start = ms("startMs"), let end = ms("endMs"), end > start else { reply(false, "invalid_payload", "workout needs startMs and endMs"); return }
            let config = HKWorkoutConfiguration()
            config.activityType = Self.activityType(for: body["activity"] as? String)
            config.locationType = (body["outdoor"] as? Bool) == true ? .outdoor : .indoor
            let builder = HKWorkoutBuilder(healthStore: store, configuration: config, device: .local())
            builder.beginCollection(withStart: start) { [weak self] began, error in
                guard let self = self, began else { reply(false, "begin_failed", error?.localizedDescription); return }
                var samples: [HKSample] = []
                if let kcal = num("kcal"), kcal > 0, let t = HKQuantityType.quantityType(forIdentifier: .activeEnergyBurned) {
                    samples.append(HKQuantitySample(type: t, quantity: HKQuantity(unit: .kilocalorie(), doubleValue: kcal), start: start, end: end))
                }
                if let meters = num("distanceMeters"), meters > 0, let t = HKQuantityType.quantityType(forIdentifier: .distanceWalkingRunning) {
                    samples.append(HKQuantitySample(type: t, quantity: HKQuantity(unit: .meter(), doubleValue: meters), start: start, end: end))
                }
                let addMeta = { (next: @escaping () -> Void) in
                    var meta = metadata
                    if let title = body["title"] as? String, !title.isEmpty { meta[HKMetadataKeyWorkoutBrandName] = "Flight Crew Fitness: " + title }
                    builder.addMetadata(meta) { _, _ in next() }
                }
                let finish = {
                    builder.endCollection(withEnd: end) { ended, error in
                        guard ended else { reply(false, "end_failed", error?.localizedDescription); return }
                        builder.finishWorkout { workout, error in
                            if workout != nil { reply(true, nil, nil) } else { reply(false, "save_failed", error?.localizedDescription) }
                        }
                    }
                }
                addMeta {
                    if samples.isEmpty { finish(); return }
                    builder.add(samples) { _, error in
                        if let error = error { self.log11("workout samples: \(error)") }
                        finish()
                    }
                }
            }

        case "nutrition":
            // One Food correlation holding calories, protein, carbs and fat,
            // so the Health app shows a meal rather than four loose numbers.
            guard let at = ms("atMs") else { reply(false, "invalid_payload", "nutrition needs atMs"); return }
            var meta = metadata
            if let name = body["name"] as? String, !name.isEmpty { meta[HKMetadataKeyFoodType] = String(name.prefix(80)) }
            var samples = Set<HKSample>()
            let pairs: [(String, HKQuantityTypeIdentifier, HKUnit)] = [
                ("kcal", .dietaryEnergyConsumed, .kilocalorie()),
                ("protein", .dietaryProtein, .gram()),
                ("carbs", .dietaryCarbohydrates, .gram()),
                ("fat", .dietaryFatTotal, .gram()),
            ]
            for (key, id, unit) in pairs {
                guard let v = num(key), v > 0, let t = HKQuantityType.quantityType(forIdentifier: id) else { continue }
                samples.insert(HKQuantitySample(type: t, quantity: HKQuantity(unit: unit, doubleValue: v), start: at, end: at, metadata: meta))
            }
            guard !samples.isEmpty, let foodType = HKCorrelationType.correlationType(forIdentifier: .food) else { reply(false, "invalid_payload", "nothing to write"); return }
            let food = HKCorrelation(type: foodType, start: at, end: at, objects: samples, metadata: meta)
            store.save(food) { ok, error in reply(ok, ok ? nil : "save_failed", error?.localizedDescription) }

        case "water":
            guard let at = ms("atMs"), let liters = num("liters"), liters > 0,
                  let t = HKQuantityType.quantityType(forIdentifier: .dietaryWater) else { reply(false, "invalid_payload", "water needs atMs and liters"); return }
            let sample = HKQuantitySample(type: t, quantity: HKQuantity(unit: .liter(), doubleValue: liters), start: at, end: at, metadata: metadata)
            store.save(sample) { ok, error in reply(ok, ok ? nil : "save_failed", error?.localizedDescription) }

        case "bodyMass":
            guard let at = ms("atMs"), let lb = num("lb"), lb > 0,
                  let t = HKQuantityType.quantityType(forIdentifier: .bodyMass) else { reply(false, "invalid_payload", "bodyMass needs atMs and lb"); return }
            let sample = HKQuantitySample(type: t, quantity: HKQuantity(unit: .pound(), doubleValue: lb), start: at, end: at, metadata: metadata)
            store.save(sample) { ok, error in reply(ok, ok ? nil : "save_failed", error?.localizedDescription) }

        case "mindful":
            guard let start = ms("startMs"), let end = ms("endMs"), end > start,
                  let t = HKObjectType.categoryType(forIdentifier: .mindfulSession) else { reply(false, "invalid_payload", "mindful needs startMs and endMs"); return }
            let sample = HKCategorySample(type: t, value: HKCategoryValue.notApplicable.rawValue, start: start, end: end, metadata: metadata)
            store.save(sample) { ok, error in reply(ok, ok ? nil : "save_failed", error?.localizedDescription) }

        default:
            reply(false, "unsupported_kind", "Unrecognized write kind: \(kind)")
        }
    }

    private static func activityType(for name: String?) -> HKWorkoutActivityType {
        switch (name ?? "").lowercased() {
        case "running", "run": return .running
        case "walking", "walk": return .walking
        case "hiking", "hike": return .hiking
        case "cycling", "bike": return .cycling
        case "swimming", "swim": return .swimming
        case "rowing", "row": return .rowing
        case "hiit", "power", "plyo", "conditioning": return .highIntensityIntervalTraining
        case "yoga", "mobility", "stretch": return .yoga
        case "cardio": return .mixedCardio
        default: return .traditionalStrengthTraining
        }
    }

    // ── Body readings ──────────────────────────────────────────────────────

    private static let bodyReadTypes: Set<HKObjectType> = {
        var types = Set<HKObjectType>()
        let ids: [HKQuantityTypeIdentifier] = [.bodyMass, .bodyFatPercentage, .waistCircumference,
                                               .bloodPressureSystolic, .bloodPressureDiastolic, .bloodGlucose,
                                               .vo2Max, .dietaryEnergyConsumed, .dietaryProtein,
                                               // Build 13: height, for the setup prefill below.
                                               .height]
        for id in ids { if let t = HKQuantityType.quantityType(forIdentifier: id) { types.insert(t) } }
        // Build 13: sex and date of birth, so setup can fill itself in rather
        // than asking a member to type what Health already knows. These are
        // characteristics, not samples: read straight off the store, no query.
        // Date of birth beats a typed age because it never goes stale.
        //
        // The note in HealthKitManager.swift warns against requesting types
        // speculatively, and it is right. These are not speculative: each one
        // is read by readBio() below and shown in the setup card. Added only
        // once there was a use for them, which is the rule that note sets.
        for id in [HKCharacteristicTypeIdentifier.biologicalSex, .dateOfBirth] {
            if let t = HKCharacteristicType.characteristicType(forIdentifier: id) { types.insert(t) }
        }
        return types
    }()

    /// Sex, age and height, for prefilling setup. Every key is optional and
    /// only present when Health actually holds it: a member who has never
    /// entered a birthday gets no `age`, and the field stays empty rather
    /// than being guessed at.
    ///
    /// Biological sex is reported by Health as notSet, female, male or other.
    /// Only female and male map to anything this app can use, so the other
    /// two are left out entirely and the member picks for themselves.
    private func readBio(into put: (String, Any) -> Void) {
        if let sex = try? store.biologicalSex().biologicalSex {
            switch sex {
            case .female: put("sex", "female")
            case .male:   put("sex", "male")
            default:      break   // notSet or other: leave it to the member
            }
        }
        // The date itself, not a computed age. An age is wrong the morning
        // after a birthday, which is exactly why the setup form asks for a
        // date of birth. `age` is still sent for any web build that predates
        // that change and still expects it.
        if let dob = try? store.dateOfBirthComponents(),
           let born = Calendar.current.date(from: dob) {
            let years = Calendar.current.dateComponents([.year], from: born, to: Date()).year
            if let y = years, y > 0, y < 120 {
                put("age", y)
                let f = DateFormatter()
                f.calendar = Calendar(identifier: .gregorian)
                f.locale = Locale(identifier: "en_US_POSIX")
                f.timeZone = Calendar.current.timeZone
                f.dateFormat = "yyyy-MM-dd"
                put("dobIso", f.string(from: born))
            }
        }
    }

    /// Asks (once) for the body read types, then reads the latest of each.
    /// Reply keys are only present when a value was found:
    ///   bodyMassLb, bodyMassDate, bodyMassSource, bodyFatPct, waistIn,
    ///   bpSystolic, bpDiastolic, bpDate, bpSource, glucoseMgDl, glucoseDate,
    ///   glucoseSource, vo2Max, dietaryTodayKcal, dietaryTodayProtein,
    ///   dietarySources (names of apps that wrote nutrition today, so the
    ///   web app can leave out its own entries).
    func syncBody(days: Int = 30, completion: @escaping ([String: Any]) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else { completion(["success": false, "code": "unavailable"]); return }
        store.requestAuthorization(toShare: nil, read: Self.bodyReadTypes) { [weak self] _, error in
            guard let self = self else { return }
            if let error = error { completion(["success": false, "code": "auth_error", "message": error.localizedDescription]); return }
            self.readBody(days: days, completion: completion)
        }
    }

    private func readBody(days: Int, completion: @escaping ([String: Any]) -> Void) {
        let group = DispatchGroup()
        var payload: [String: Any] = ["success": true]
        let lock = NSLock()
        func put(_ key: String, _ value: Any) { lock.lock(); payload[key] = value; lock.unlock() }
        let now = Date()
        let since = Calendar.current.date(byAdding: .day, value: -days, to: now) ?? now
        let iso = ISO8601DateFormatter()

        /// Like latest(), with no date window. For values that are entered
        /// once and then sit there for years, such as height.
        func latestEver(_ id: HKQuantityTypeIdentifier, unit: HKUnit, key: String) {
            guard let type = HKQuantityType.quantityType(forIdentifier: id) else { return }
            group.enter()
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let query = HKSampleQuery(sampleType: type, predicate: nil, limit: 1, sortDescriptors: [sort]) { _, samples, _ in
                if let s = samples?.first as? HKQuantitySample {
                    put(key, (s.quantity.doubleValue(for: unit) * 10).rounded() / 10)
                }
                group.leave()
            }
            store.execute(query)
        }

        func latest(_ id: HKQuantityTypeIdentifier, unit: HKUnit, key: String, dateKey: String? = nil, sourceKey: String? = nil, scale: Double = 1) {
            guard let type = HKQuantityType.quantityType(forIdentifier: id) else { return }
            group.enter()
            let predicate = HKQuery.predicateForSamples(withStart: since, end: now)
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let query = HKSampleQuery(sampleType: type, predicate: predicate, limit: 1, sortDescriptors: [sort]) { _, samples, _ in
                if let s = samples?.first as? HKQuantitySample {
                    put(key, (s.quantity.doubleValue(for: unit) * scale * 10).rounded() / 10)
                    if let dk = dateKey { put(dk, iso.string(from: s.endDate)) }
                    if let sk = sourceKey { put(sk, s.sourceRevision.source.name) }
                }
                group.leave()
            }
            store.execute(query)
        }
        latest(.bodyMass, unit: .pound(), key: "bodyMassLb", dateKey: "bodyMassDate", sourceKey: "bodyMassSource")
        latest(.bodyFatPercentage, unit: .percent(), key: "bodyFatPct", scale: 100)
        latest(.waistCircumference, unit: .inch(), key: "waistIn", dateKey: "waistDate")
        latest(.bloodGlucose, unit: HKUnit(from: "mg/dL"), key: "glucoseMgDl", dateKey: "glucoseDate", sourceKey: "glucoseSource")
        latest(.vo2Max, unit: HKUnit(from: "ml/kg*min"), key: "vo2Max", dateKey: "vo2MaxDate")
        // Height barely changes, so a 30-day window would miss it on most
        // accounts: it is read over everything Health holds.
        latestEver(.height, unit: .inch(), key: "heightIn")
        readBio(into: put)

        // Blood pressure comes as a correlation holding the systolic and
        // diastolic samples of one reading, so the pair is never mixed up.
        if let bpType = HKCorrelationType.correlationType(forIdentifier: .bloodPressure),
           let sysType = HKQuantityType.quantityType(forIdentifier: .bloodPressureSystolic),
           let diaType = HKQuantityType.quantityType(forIdentifier: .bloodPressureDiastolic) {
            group.enter()
            let predicate = HKQuery.predicateForSamples(withStart: since, end: now)
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let query = HKSampleQuery(sampleType: bpType, predicate: predicate, limit: 1, sortDescriptors: [sort]) { _, samples, _ in
                if let c = samples?.first as? HKCorrelation {
                    let mmHg = HKUnit.millimeterOfMercury()
                    if let sys = (c.objects(for: sysType).first as? HKQuantitySample)?.quantity.doubleValue(for: mmHg),
                       let dia = (c.objects(for: diaType).first as? HKQuantitySample)?.quantity.doubleValue(for: mmHg) {
                        put("bpSystolic", Int(sys.rounded())); put("bpDiastolic", Int(dia.rounded()))
                        put("bpDate", iso.string(from: c.endDate)); put("bpSource", c.sourceRevision.source.name)
                    }
                }
                group.leave()
            }
            store.execute(query)
        }

        // Nutrition logged today by other apps (MyFitnessPal, Cronometer...).
        let startOfDay = Calendar.current.startOfDay(for: now)
        let ownBundle = Bundle.main.bundleIdentifier ?? ""
        for (id, unit, key) in [(HKQuantityTypeIdentifier.dietaryEnergyConsumed, HKUnit.kilocalorie(), "dietaryTodayKcal"),
                                (HKQuantityTypeIdentifier.dietaryProtein, HKUnit.gram(), "dietaryTodayProtein")] {
            guard let type = HKQuantityType.quantityType(forIdentifier: id) else { continue }
            group.enter()
            let predicate = HKQuery.predicateForSamples(withStart: startOfDay, end: now)
            let query = HKSampleQuery(sampleType: type, predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, _ in
                var total = 0.0
                var sources = Set<String>()
                for s in (samples as? [HKQuantitySample]) ?? [] where s.sourceRevision.source.bundleIdentifier != ownBundle {
                    total += s.quantity.doubleValue(for: unit)
                    sources.insert(s.sourceRevision.source.name)
                }
                if total > 0 { put(key, Int(total.rounded())); put("dietarySources", Array(sources).sorted()) }
                group.leave()
            }
            store.execute(query)
        }

        group.notify(queue: .main) { completion(payload) }
    }

    // ── Observers ──────────────────────────────────────────────────────────

    /// Watches the types the Today screen shows and tells the app when
    /// Apple Health gets new data. Safe to call more than once per launch;
    /// only the first call starts the queries.
    func startObservers() {
        guard HKHealthStore.isHealthDataAvailable(), !HealthKitManager.observersStarted else { return }
        HealthKitManager.observersStarted = true
        var types: [HKSampleType] = []
        for id in [HKQuantityTypeIdentifier.stepCount, .bodyMass, .bloodPressureSystolic, .restingHeartRate] {
            if let t = HKQuantityType.quantityType(forIdentifier: id) { types.append(t) }
        }
        if let sleep = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) { types.append(sleep) }
        for type in types {
            let query = HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, completionHandler, error in
                if let error = error { self?.log11("observer \(type.identifier): \(error)") }
                else {
                    NotificationCenter.default.post(name: .fcfHealthChanged, object: nil, userInfo: ["type": type.identifier])
                }
                // Must be called, or iOS stops delivering background updates.
                completionHandler()
            }
            store.execute(query)
            store.enableBackgroundDelivery(for: type, frequency: .hourly) { [weak self] ok, error in
                if !ok { self?.log11("background delivery \(type.identifier): \(error?.localizedDescription ?? "refused")") }
            }
        }
    }
    private static var observersStarted = false

    /// The latest HRV reading **with the date of the sample it came from**.
    ///
    /// `queryLatestQuantity` is bounded to the last seven days, so a device
    /// nobody has worn in months correctly returns nothing. But a reading up
    /// to six days old still comes back looking exactly like this morning's,
    /// and `saveHealthSnapshot()` records it again as today's value. The
    /// effect is benign rather than wrong (duplicates flatten the baseline,
    /// so it goes quiet instead of firing), but it makes the baseline less
    /// representative for anyone who wears a watch intermittently, which is
    /// most pilots on a trip.
    ///
    /// Its own function rather than another parameter on
    /// `queryLatestQuantity`, which has several callers and no reason to
    /// change. The seven-day window and the sort are deliberately identical
    /// to that one, so this reports the same sample it would have, plus the
    /// one fact that was missing.
    func latestHRVSample(completion: @escaping (Double?, String?, String?) -> Void) {
        guard let type = HKQuantityType.quantityType(forIdentifier: .heartRateVariabilitySDNN) else {
            completion(nil, nil, nil); return
        }
        let cutoff = Calendar.current.date(byAdding: .day, value: -7, to: Date()) ?? Date.distantPast
        let predicate = HKQuery.predicateForSamples(withStart: cutoff, end: Date())
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
        let query = HKSampleQuery(sampleType: type, predicate: predicate,
                                  limit: 1, sortDescriptors: [sort]) { _, samples, _ in
            guard let sample = samples?.first as? HKQuantitySample else {
                completion(nil, nil, nil); return
            }
            let iso = ISO8601DateFormatter()
            completion(sample.quantity.doubleValue(for: HKUnit.secondUnit(with: .milli)),
                       sample.sourceRevision.source.name,
                       iso.string(from: sample.endDate))
        }
        store.execute(query)
    }

    private func log11(_ message: String) {
        #if DEBUG
        print("FCF Health11:", message)
        #endif
    }
}

extension Notification.Name {
    static let fcfHealthChanged = Notification.Name("fcfHealthChanged")
}
