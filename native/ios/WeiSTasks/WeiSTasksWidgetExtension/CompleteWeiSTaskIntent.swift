import AppIntents
import WidgetKit

struct CompleteWeiSTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "完成 WeiS 任务"
    static var description = IntentDescription("将所选任务标记为已完成。")
    @Parameter(title: "Task ID") var taskID: Int
    init() {}
    init(taskID: Int) { self.taskID = taskID }

    func perform() async throws -> some IntentResult {
        let tasks = try await TaskAPI.fetchTasks()
        guard let task = tasks.first(where: { $0.id == taskID }) else { return .result() }
        try await TaskAPI.updateTask(task.id, title: task.title, completed: true,
            dueDate: task.due_date, dueTime: task.due_time, priority: task.priority ?? "normal", notes: task.notes)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
