import AppIntents
import UIKit

// MARK: - Siri / Shortcuts (build 11, Dec 1 2026)
//
// Three App Intents, in the main app target only:
//   "Log water in Flight Crew Fitness"      LogWaterIntent     (opens the app on Water with the amount)
//   "Start my workout in Flight Crew Fitness" StartWorkoutIntent (opens today's session)
//   "What's my next meal in Flight Crew Fitness" NextMealIntent (answers from the widget data, no app launch)
//
// They appear in the Shortcuts app and Spotlight automatically, and Siri
// understands the phrases below once the app has run once. No entitlement
// or Info.plist key is needed for App Intents.
//
// Water and workout open the app rather than writing in the background:
// the member's water goal, units and today's session all live in the web
// page's signed-in state, so the page does the logging through the same
// code path as a tap, and the widgets update from there.

struct LogWaterIntent: AppIntent {
    static var title: LocalizedStringResource = "Log water"
    static var description = IntentDescription("Adds a glass of water to today's count.")
    static var openAppWhenRun: Bool = true

    @Parameter(title: "Amount", description: "Ounces or milliliters. Leave empty for one glass.", default: nil)
    var amount: Double?

    @Parameter(title: "Unit", default: .glass)
    var unit: WaterUnit

    static var parameterSummary: some ParameterSummary {
        Summary("Log \(\.$amount) \(\.$unit) of water")
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        var comps = URLComponents(string: "\(FCFShared.urlScheme)://open")!
        var items = [URLQueryItem(name: "tab", value: "water"), URLQueryItem(name: "log", value: "1")]
        if let a = amount, a > 0 { items.append(URLQueryItem(name: "amount", value: String(format: "%.0f", a))) }
        items.append(URLQueryItem(name: "unit", value: unit.rawValue))
        comps.queryItems = items
        if let url = comps.url { await UIApplication.shared.open(url) }
        return .result()
    }
}

enum WaterUnit: String, AppEnum {
    case glass, oz, ml
    static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Unit")
    static var caseDisplayRepresentations: [WaterUnit: DisplayRepresentation] = [
        .glass: "glass", .oz: "ounces", .ml: "milliliters"
    ]
}

struct StartWorkoutIntent: AppIntent {
    static var title: LocalizedStringResource = "Start my workout"
    static var description = IntentDescription("Opens today's session, sized to your layover.")
    static var openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        if let url = URL(string: "\(FCFShared.urlScheme)://open?tab=flight&start=1") {
            await UIApplication.shared.open(url)
        }
        return .result()
    }
}

struct NextMealIntent: AppIntent {
    static var title: LocalizedStringResource = "What's my next meal"
    static var description = IntentDescription("Reads the next meal on your plan.")
    static var openAppWhenRun: Bool = false

    // @MainActor because this file compiles with main-actor isolation by
    // default under this Xcode, and the shared widget data is read from it.
    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let d = FCFShared.readWidgetData()
        guard let name = d.nextMealName else {
            return .result(dialog: "You don't have a week planned yet. Open Flight Crew Fitness and build one in the Weekly Meal Planner.")
        }
        var line = "Next up: \(name)"
        if let t = d.nextMealTime { line += " at \(t)" }
        if let w = d.nextMealWhere { line += ", \(w)" }
        line += "."
        return .result(dialog: IntentDialog(stringLiteral: line))
    }
}

// Every phrase has to contain \(.applicationName); Siri will not match one
// without it. That name is CFBundleDisplayName, "Flight Fit", so the aliases
// in Info.plist (INAlternativeAppNames) are what make "in Flight Crew Fitness"
// and "in FCF" work as well. More wordings are listed here than feels
// necessary on purpose: a phrase that does not match is indistinguishable to
// the member from the feature being broken, which is how this was found.
struct FCFShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: LogWaterIntent(),
                    phrases: ["Log water in \(.applicationName)",
                              "Add water in \(.applicationName)",
                              "I drank water in \(.applicationName)",
                              "Log a glass of water in \(.applicationName)",
                              "Water in \(.applicationName)"],
                    shortTitle: "Log water", systemImageName: "drop.fill")
        AppShortcut(intent: StartWorkoutIntent(),
                    phrases: ["Start my workout in \(.applicationName)",
                              "Start today's session in \(.applicationName)",
                              "Start a workout in \(.applicationName)",
                              "Begin my workout in \(.applicationName)",
                              "Work out in \(.applicationName)"],
                    shortTitle: "Start workout", systemImageName: "figure.strengthtraining.traditional")
        AppShortcut(intent: NextMealIntent(),
                    phrases: ["What's my next meal in \(.applicationName)",
                              "Next meal in \(.applicationName)",
                              "What should I eat in \(.applicationName)",
                              "What am I eating next in \(.applicationName)"],
                    shortTitle: "Next meal", systemImageName: "fork.knife")
    }
}
