import WidgetKit
import SwiftUI
import ActivityKit

// MARK: - FCFWidgets extension (build 11, Dec 1 2026)
//
// One Widget Extension target named FCFWidgets holds:
//   1. the Live Activity for the rest timer and the workout in progress
//      (Lock Screen and Dynamic Island), and
//   2. three Home / Lock Screen widgets: Next meal, Today's session, Water.
//
// Xcode: File > New > Target > Widget Extension, product name FCFWidgets,
// tick "Include Live Activity", untick "Include Configuration App Intent".
// Then replace the generated Swift files with this one file, add
// Shared/FCFShared.swift to the target, and turn on App Groups
// (group.fit.flightcrew.app) for it, and set the FCFWidgets target's
// iOS Deployment Target to 16.2 (General tab). The main app's Info.plist
// already carries NSSupportsLiveActivities = YES.
//
// Colors follow the app: navy background, gold accent.

private let fcfGold = Color(red: 0xe9 / 255, green: 0xc4 / 255, blue: 0x6a / 255)
private let fcfNavy = Color(red: 0x0b / 255, green: 0x12 / 255, blue: 0x20 / 255)

@main
struct FCFWidgetsBundle: WidgetBundle {
    var body: some Widget {
        FCFNextMealWidget()
        FCFSessionWidget()
        FCFWaterWidget()
        FCFWorkoutLiveActivity()
    }
}

// MARK: - Live Activity: rest timer / workout in progress

struct FCFWorkoutLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FCFActivityAttributes.self) { context in
            // Lock Screen banner
            LockScreenView(context: context)
                .activityBackgroundTint(fcfNavy)
                .activitySystemActionForegroundColor(fcfGold)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.attributes.workoutTitle.uppercased())
                            .font(.system(size: 10, weight: .bold)).tracking(1.5).foregroundColor(fcfGold)
                        Text(context.state.exercise).font(.system(size: 14, weight: .semibold)).lineLimit(1)
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if context.state.mode == "rest", let end = context.state.restEndsAt {
                        Text(timerInterval: Date()...max(end, Date()), countsDown: true)
                            .monospacedDigit().font(.system(size: 22, weight: .bold)).foregroundColor(fcfGold)
                            .frame(width: 70, alignment: .trailing)
                    } else {
                        Text(timerInterval: context.attributes.startedAt...Date.distantFuture, countsDown: false)
                            .monospacedDigit().font(.system(size: 16, weight: .semibold)).foregroundColor(.secondary)
                            .frame(width: 70, alignment: .trailing)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack {
                        Text(context.state.setLine).font(.system(size: 12)).foregroundColor(.secondary).lineLimit(1)
                        Spacer()
                        Text(context.state.mode == "rest" ? "REST" : "SET \(min(context.state.setsDone + 1, max(context.state.setsTotal, 1))) OF \(max(context.state.setsTotal, 1))")
                            .font(.system(size: 10, weight: .bold)).tracking(1.2).foregroundColor(fcfGold)
                    }
                }
            } compactLeading: {
                Image(systemName: context.state.mode == "rest" ? "timer" : "dumbbell.fill").foregroundColor(fcfGold)
            } compactTrailing: {
                if context.state.mode == "rest", let end = context.state.restEndsAt {
                    Text(timerInterval: Date()...max(end, Date()), countsDown: true)
                        .monospacedDigit().font(.system(size: 13, weight: .semibold)).frame(width: 44)
                } else {
                    Text("\(context.state.setsDone)/\(max(context.state.setsTotal, 1))").font(.system(size: 13, weight: .semibold))
                }
            } minimal: {
                Image(systemName: context.state.mode == "rest" ? "timer" : "dumbbell.fill").foregroundColor(fcfGold)
            }
            .keylineTint(fcfGold)
        }
    }

    struct LockScreenView: View {
        let context: ActivityViewContext<FCFActivityAttributes>
        var body: some View {
            HStack(alignment: .center, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("FLIGHT CREW FITNESS · " + context.attributes.workoutTitle.uppercased())
                        .font(.system(size: 10, weight: .bold)).tracking(1.5).foregroundColor(fcfGold).lineLimit(1)
                    Text(context.state.exercise).font(.system(size: 17, weight: .semibold)).foregroundColor(.white).lineLimit(1)
                    Text(context.state.setLine).font(.system(size: 12)).foregroundColor(.white.opacity(0.7)).lineLimit(1)
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 2) {
                    if context.state.mode == "rest", let end = context.state.restEndsAt {
                        Text(timerInterval: Date()...max(end, Date()), countsDown: true)
                            .monospacedDigit().font(.system(size: 30, weight: .bold)).foregroundColor(fcfGold)
                            .frame(width: 96, alignment: .trailing)
                        Text("REST").font(.system(size: 10, weight: .bold)).tracking(1.5).foregroundColor(.white.opacity(0.6))
                    } else {
                        Text(timerInterval: context.attributes.startedAt...Date.distantFuture, countsDown: false)
                            .monospacedDigit().font(.system(size: 22, weight: .semibold)).foregroundColor(.white)
                            .frame(width: 96, alignment: .trailing)
                        Text("SET \(min(context.state.setsDone + 1, max(context.state.setsTotal, 1))) OF \(max(context.state.setsTotal, 1))")
                            .font(.system(size: 10, weight: .bold)).tracking(1.5).foregroundColor(fcfGold)
                    }
                }
            }
            .padding(14)
        }
    }
}

// MARK: - Shared timeline for the three home widgets
// Data comes from the App Group (written by the app). Widgets refresh
// when the app asks (WidgetCenter.reloadAllTimelines) and every 30 minutes.

struct FCFEntry: TimelineEntry {
    let date: Date
    let data: FCFShared.WidgetData
}

struct FCFProvider: TimelineProvider {
    func placeholder(in context: Context) -> FCFEntry {
        var d = FCFShared.WidgetData()
        d.nextMealTime = "12:05"; d.nextMealName = "Greek chicken layered salad"; d.nextMealWhere = "ORD terminal"
        d.sessionTitle = "Upper Push"; d.sessionDetail = "45 min · hotel gym"
        d.waterLeftL = 1.2; d.waterGoalL = 3.0; d.waterUnit = "L"
        return FCFEntry(date: Date(), data: d)
    }
    func getSnapshot(in context: Context, completion: @escaping (FCFEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : FCFEntry(date: Date(), data: FCFShared.readWidgetData()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<FCFEntry>) -> Void) {
        let entry = FCFEntry(date: Date(), data: FCFShared.readWidgetData())
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date().addingTimeInterval(1800)
        completion(Timeline(entries: [entry], policy: .after(next)))
    }
}

// Named deepLink, not widgetURL: SwiftUI already has a .widgetURL(_:) view
// modifier, and inside a body the bare name resolves to that one instead.
private func deepLink(_ tab: String) -> URL? { URL(string: "\(FCFShared.urlScheme)://open?tab=\(tab)") }

private struct Header: View {
    let text: String
    var body: some View {
        Text(text).font(.system(size: 9, weight: .bold)).tracking(1.4).foregroundColor(fcfGold).lineLimit(1)
    }
}

// MARK: - Next meal

struct FCFNextMealWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FCFNextMeal", provider: FCFProvider()) { entry in
            NextMealView(d: entry.data).widgetBackground()
        }
        .configurationDisplayName("Next meal")
        .description("The next meal on your plan, and where to eat it.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

struct NextMealView: View {
    @Environment(\.widgetFamily) var family
    let d: FCFShared.WidgetData
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Header(text: family == .accessoryRectangular ? "NEXT MEAL" : "FLIGHT CREW FITNESS · NEXT MEAL")
            if let name = d.nextMealName {
                Text([d.nextMealTime, d.nextMealWhere].compactMap { $0 }.joined(separator: " · "))
                    .font(.system(size: 12, weight: .semibold)).foregroundColor(.secondary).lineLimit(1)
                Text(name).font(.system(size: family == .systemSmall ? 14 : 16, weight: .semibold)).lineLimit(family == .systemSmall ? 3 : 2)
                if family == .systemMedium, let src = d.nextMealSource {
                    Spacer(minLength: 0)
                    Text(src.uppercased()).font(.system(size: 9, weight: .bold)).tracking(1.2).foregroundColor(fcfGold)
                }
            } else {
                Text("No week planned").font(.system(size: 15, weight: .semibold))
                Text("Open the Weekly Meal Planner").font(.system(size: 11)).foregroundColor(.secondary)
            }
            Spacer(minLength: 0)
        }
        .widgetURL(deepLink("planner"))
    }
}

// MARK: - Today's session

struct FCFSessionWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FCFSession", provider: FCFProvider()) { entry in
            SessionView(d: entry.data).widgetBackground()
        }
        .configurationDisplayName("Today's session")
        .description("Today's workout, sized to your layover.")
        .supportedFamilies([.systemSmall, .accessoryRectangular, .accessoryInline])
    }
}

struct SessionView: View {
    @Environment(\.widgetFamily) var family
    let d: FCFShared.WidgetData
    var body: some View {
        if family == .accessoryInline {
            Text(d.sessionDone ? "✓ \(d.sessionTitle ?? "Session") done" : (d.sessionTitle ?? "No session planned"))
                .widgetURL(deepLink("flight"))
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Header(text: "TODAY'S SESSION")
                Text(d.sessionTitle ?? "Rest day").font(.system(size: 15, weight: .semibold)).lineLimit(2)
                if let detail = d.sessionDetail { Text(detail).font(.system(size: 11)).foregroundColor(.secondary).lineLimit(2) }
                Spacer(minLength: 0)
                if d.sessionDone {
                    Label("Logged", systemImage: "checkmark.circle.fill").font(.system(size: 11, weight: .semibold)).foregroundColor(fcfGold)
                } else if family == .systemSmall {
                    Text("START").font(.system(size: 10, weight: .bold)).tracking(1.5).foregroundColor(fcfGold)
                }
            }
            .widgetURL(deepLink("flight"))
        }
    }
}

// MARK: - Water

struct FCFWaterWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FCFWater", provider: FCFProvider()) { entry in
            WaterView(d: entry.data).widgetBackground()
        }
        .configurationDisplayName("Water")
        .description("How much is left to drink today.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular])
    }
}

struct WaterView: View {
    @Environment(\.widgetFamily) var family
    let d: FCFShared.WidgetData
    private var fraction: Double {
        guard let goal = d.waterGoalL, goal > 0, let left = d.waterLeftL else { return 0 }
        return max(0, min(1, (goal - left) / goal))
    }
    private var leftText: String {
        guard let left = d.waterLeftL else { return "Set a goal" }
        if left <= 0 { return "Goal met" }
        if d.waterUnit == "oz" { return "\(Int((left * 33.814).rounded())) oz left" }
        return String(format: "%.1f L left", left)
    }
    var body: some View {
        if family == .accessoryCircular {
            Gauge(value: fraction) { Image(systemName: "drop.fill") } currentValueLabel: {
                Text(d.waterLeftL.map { $0 <= 0 ? "✓" : (d.waterUnit == "oz" ? "\(Int(($0 * 33.814).rounded()))" : String(format: "%.1f", $0)) } ?? "–")
                    .font(.system(size: 13, weight: .bold))
            }
            .gaugeStyle(.accessoryCircular)
            .widgetURL(deepLink("today"))
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Header(text: "WATER")
                Text(leftText).font(.system(size: 15, weight: .semibold))
                Gauge(value: fraction) { EmptyView() }.gaugeStyle(.accessoryLinear).tint(fcfGold)
                Spacer(minLength: 0)
                Text("Tap to log").font(.system(size: 10)).foregroundColor(.secondary)
            }
            .widgetURL(deepLink("water"))
        }
    }
}

// MARK: - Background helper (iOS 17 containerBackground, older padding)

extension View {
    @ViewBuilder
    func widgetBackground() -> some View {
        if #available(iOS 17.0, *) {
            self.containerBackground(for: .widget) { fcfNavy }
        } else {
            self.padding().background(fcfNavy)
        }
    }
}
