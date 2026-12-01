import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

// MARK: - Shared between the app, the widget extension and the share extension
//
// Build 11 (Dec 1 2026). Add this ONE file to all three targets in Xcode
// (File inspector > Target Membership). It holds:
//   - the App Group id and the small JSON the widgets read
//   - the Live Activity attributes (rest timer / workout in progress)
//   - where the share extension drops a photo for Log a Meal
// Nothing here touches the network or the member's account.

enum FCFShared {
    /// App Group. Must be enabled on all three targets (Signing &
    /// Capabilities > + Capability > App Groups) with exactly this id.
    static let appGroup = "group.fit.flightcrew.app"
    /// Custom URL scheme the extensions and Siri use to open the app.
    static let urlScheme = "flightcrewfit"

    static var defaults: UserDefaults? { UserDefaults(suiteName: appGroup) }
    static var container: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) }

    // ── Widget data ──────────────────────────────────────────────────────
    // Written by the app (bridge message "widgets"), read by the widgets
    // and by the "What's my next meal" Siri shortcut.
    static let widgetDataKey = "fcfWidgetData"

    struct WidgetData: Codable {
        var updatedAt: Double = 0            // JavaScript ms
        var nextMealTime: String? = nil      // "12:05"
        var nextMealName: String? = nil      // "Greek chicken layered salad"
        var nextMealWhere: String? = nil     // "ORD terminal"
        var nextMealSource: String? = nil    // "prepped"
        var sessionTitle: String? = nil      // "Upper Push · Hotel"
        var sessionDetail: String? = nil     // "45 min · 6 exercises"
        var sessionDone: Bool = false
        /// True only while a workout is configured and engaged, i.e. while the
        /// Flight tab actually has a session to show. The session widget links
        /// to Preflight rather than Flight when this is false, because Flight
        /// renders an empty "no active flight plan" state otherwise. Optional
        /// with a default so data written by an older build still decodes.
        var sessionActive: Bool? = nil
        var waterLeftL: Double? = nil        // liters still to drink today
        var waterGoalL: Double? = nil
        var waterUnit: String? = nil         // "L" or "oz"
        var stepsToday: Int? = nil
        var readiness: Int? = nil
    }

    static func readWidgetData() -> WidgetData {
        guard let raw = defaults?.data(forKey: widgetDataKey),
              let d = try? JSONDecoder().decode(WidgetData.self, from: raw) else { return WidgetData() }
        return d
    }

    static func writeWidgetData(_ d: WidgetData) {
        if let raw = try? JSONEncoder().encode(d) { defaults?.set(raw, forKey: widgetDataKey) }
    }

    // ── Share extension hand-off ─────────────────────────────────────────
    /// A photo shared into the app waits here until the app reads it.
    static var sharedMealImageURL: URL? { container?.appendingPathComponent("shared-meal.jpg") }
    static let sharedMealPendingKey = "fcfSharedMealPending"
}

// MARK: - Live Activity attributes

#if canImport(ActivityKit)
@available(iOS 16.1, *)
struct FCFActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        /// "rest" while a rest timer runs, "workout" between sets.
        var mode: String
        /// When the rest ends (nil while mode is "workout").
        var restEndsAt: Date?
        /// Exercise name and set line shown on the Lock Screen.
        var exercise: String
        var setLine: String          // "Set 3 of 4 · 165 lb x 8 last time"
        var setsDone: Int
        var setsTotal: Int
    }
    /// Fixed for the whole workout.
    var workoutTitle: String         // "Upper Push"
    var startedAt: Date
}
#endif
