import SwiftUI
import WidgetKit

struct WeiSTasksEntry: TimelineEntry { let date: Date; let tasks: [WeiSTask] }

struct WeiSTasksProvider: TimelineProvider {
    func placeholder(in context: Context) -> WeiSTasksEntry { WeiSTasksEntry(date: .now, tasks: []) }
    func getSnapshot(in context: Context, completion: @escaping (WeiSTasksEntry) -> Void) {
        completion(WeiSTasksEntry(date: .now, tasks: visibleTasks(cachedTasks(), family: context.family)))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<WeiSTasksEntry>) -> Void) {
        let family = context.family
        Task {
            let tasks = (try? await TaskAPI.fetchTasks()) ?? cachedTasks()
            let openTasks = visibleTasks(tasks, family: family)
            if let data = try? JSONEncoder().encode(tasks) { UserDefaults(suiteName: "group.com.weis.tasks")?.set(data, forKey: "cachedTasks") }
            let entry = WeiSTasksEntry(date: .now, tasks: openTasks)
            completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(30 * 60))))
        }
    }
    private func visibleTasks(_ tasks: [WeiSTask], family: WidgetFamily) -> [WeiSTask] {
        let limit = family == .systemSmall ? 2 : family == .systemMedium ? 4 : 8
        return Array(tasks.filter { !$0.completed }.prefix(limit))
    }

    private func cachedTasks() -> [WeiSTask] {
        guard let data = UserDefaults(suiteName: "group.com.weis.tasks")?.data(forKey: "cachedTasks"),
              let tasks = try? JSONDecoder().decode([WeiSTask].self, from: data) else { return [] }
        return tasks
    }
}

struct WeiSTasksWidgetView: View {
    let entry: WeiSTasksEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack { Text("WeiS Tasks").font(.headline.bold()); Spacer(); Image(systemName: "checklist").foregroundStyle(.secondary) }
            if entry.tasks.isEmpty {
                Text("没有待完成任务").font(.subheadline).foregroundStyle(.secondary)
                Spacer()
            } else {
                ForEach(entry.tasks) { task in
                    HStack(spacing: 8) {
                        Button(intent: CompleteWeiSTaskIntent(taskID: task.id)) {
                            Image(systemName: "circle").font(.title3).foregroundStyle(.secondary)
                        }.buttonStyle(.plain)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(task.title).font(.subheadline).lineLimit(1)
                            if let date = task.due_date { Text(date + (task.due_time.map { " · " + $0 } ?? "")).font(.caption2).foregroundStyle(.secondary) }
                        }
                    }
                }
                Spacer(minLength: 0)
            }
            HStack {
                Text("同步于 " + entry.date.formatted(date: .omitted, time: .shortened)).font(.caption2).foregroundStyle(.tertiary)
                Spacer()
                Link("打开", destination: TaskAPI.baseURL.appending(path: "/planner/widget")).font(.caption2)
            }
        }.padding().containerBackground(.background, for: .widget)
    }
}

struct WeiSTasksWidget: Widget {
    let kind = "WeiSTasksToday"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: WeiSTasksProvider()) { entry in WeiSTasksWidgetView(entry: entry) }
            .configurationDisplayName("WeiS 今日待办")
            .description("查看并快速完成 WeiS 中的待办任务。")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct WeiSTasksWidgetBundle: WidgetBundle {
    var body: some Widget { WeiSTasksWidget() }
}
