import Foundation
import EventKit
import CryptoKit

@MainActor
final class ReminderSync {
    static let shared = ReminderSync()
    private let store = EKEventStore()
    private let listName = "WeiS"
    private let markerPrefix = "WEIS_TASK_ID:"
    private init() {}

    func synchronize(tasks: [WeiSTask]) async throws {
        let granted = try await store.requestFullAccessToReminders()
        guard granted else {
            throw NSError(domain: "WeiSTasks", code: 403, userInfo: [NSLocalizedDescriptionKey: "请在 iPhone 设置中允许 WeiS Tasks 完全访问提醒事项。"])
        }
        let calendar = try reminderCalendar()
        let predicate = store.predicateForReminders(in: [calendar])
        let reminders: [EKReminder] = await withCheckedContinuation { continuation in
            store.fetchReminders(matching: predicate) { items in continuation.resume(returning: items ?? []) }
        }
        var taskByID = Dictionary(uniqueKeysWithValues: tasks.map { ($0.id, $0) })
        var seenIDs = Set<Int>()

        for reminder in reminders {
            if let taskID = readTaskID(reminder.notes) {
                guard let remote = taskByID[taskID] else {
                    // fetchTasks loads every page, so a missing linked task was deleted from WeiS.
                    try store.remove(reminder, commit: true)
                    continue
                }
                seenIDs.insert(taskID)
                let localHash = fingerprint(reminder)
                let remoteHash = fingerprint(remote)
                let syncedHash = readFingerprint(reminder.notes)

                guard let syncedHash else {
                    apply(remote, to: reminder, calendar: calendar)
                    try store.save(reminder, commit: true)
                    continue
                }

                let localChanged = localHash != syncedHash
                let remoteChanged = remoteHash != syncedHash
                if localChanged && !remoteChanged {
                    try await TaskAPI.updateTask(taskID, title: reminder.title, completed: reminder.isCompleted,
                        dueDate: reminderDueDate(reminder), dueTime: reminderDueTime(reminder),
                        priority: priorityName(reminder.priority), notes: stripMarker(reminder.notes))
                    reminder.notes = appendMarkers(stripMarker(reminder.notes), id: taskID, hash: localHash)
                    try store.save(reminder, commit: true)
                } else if remoteChanged && !localChanged {
                    apply(remote, to: reminder, calendar: calendar)
                    try store.save(reminder, commit: true)
                } else if localChanged && remoteChanged {
                    let localModified = reminder.lastModifiedDate ?? .distantPast
                    let remoteModified = parseISO(remote.updated_at) ?? .distantPast
                    if localModified > remoteModified {
                        try await TaskAPI.updateTask(taskID, title: reminder.title, completed: reminder.isCompleted,
                            dueDate: reminderDueDate(reminder), dueTime: reminderDueTime(reminder),
                            priority: priorityName(reminder.priority), notes: stripMarker(reminder.notes))
                        reminder.notes = appendMarkers(stripMarker(reminder.notes), id: taskID, hash: localHash)
                        try store.save(reminder, commit: true)
                    } else {
                        apply(remote, to: reminder, calendar: calendar)
                        try store.save(reminder, commit: true)
                    }
                }
            } else {
                let created = try await TaskAPI.createTask(title: reminder.title,
                    dueDate: reminderDueDate(reminder), dueTime: reminderDueTime(reminder),
                    completed: reminder.isCompleted, priority: priorityName(reminder.priority),
                    notes: stripMarker(reminder.notes))
                reminder.notes = appendMarkers(stripMarker(reminder.notes), id: created.id, hash: fingerprint(created))
                try store.save(reminder, commit: true)
                taskByID[created.id] = created
                seenIDs.insert(created.id)
            }
        }
        for task in tasks where !seenIDs.contains(task.id) {
            let reminder = EKReminder(eventStore: store)
            apply(task, to: reminder, calendar: calendar)
            try store.save(reminder, commit: true)
        }
    }

    private func reminderCalendar() throws -> EKCalendar {
        if let existing = store.calendars(for: .reminder).first(where: { $0.title == listName }) { return existing }
        let calendar = EKCalendar(for: .reminder, eventStore: store)
        calendar.title = listName
        guard let source = store.defaultCalendarForNewReminders()?.source else {
            throw NSError(domain: "WeiSTasks", code: 500, userInfo: [NSLocalizedDescriptionKey: "无法确定 Apple 提醒事项默认账户。"])
        }
        calendar.source = source
        try store.saveCalendar(calendar, commit: true)
        return calendar
    }

    private func apply(_ task: WeiSTask, to reminder: EKReminder, calendar: EKCalendar) {
        reminder.calendar = calendar
        reminder.title = task.title
        reminder.isCompleted = task.completed
        reminder.priority = task.priority == "high" ? 1 : task.priority == "low" ? 9 : 5
        if let dateText = task.due_date, let date = dateFrom(dateText, time: task.due_time) {
            let fields: Set<Calendar.Component> = task.due_time == nil
                ? [.year, .month, .day]
                : [.year, .month, .day, .hour, .minute]
            reminder.dueDateComponents = Calendar.current.dateComponents(fields, from: date)
        } else { reminder.dueDateComponents = nil }
        reminder.notes = appendMarkers(task.notes, id: task.id, hash: fingerprint(task))
    }

    private func readTaskID(_ notes: String?) -> Int? {
        guard let notes else { return nil }
        for line in notes.components(separatedBy: .newlines) where line.hasPrefix(markerPrefix) {
            return Int(line.replacingOccurrences(of: markerPrefix, with: ""))
        }
        return nil
    }
    private let hashPrefix = "WEIS_SYNCED_HASH:"

    private func appendMarkers(_ notes: String?, id: Int, hash: String) -> String {
        let clean = stripMarker(notes)
        let markers = [markerPrefix + String(id), hashPrefix + hash].joined(separator: "\n")
        return clean.isEmpty ? markers : clean + "\n" + markers
    }
    private func stripMarker(_ notes: String?) -> String {
        (notes ?? "").components(separatedBy: .newlines)
            .filter { !$0.hasPrefix(markerPrefix) && !$0.hasPrefix(hashPrefix) }
            .joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }
    private func readFingerprint(_ notes: String?) -> String? {
        notes?.components(separatedBy: .newlines)
            .first(where: { $0.hasPrefix(hashPrefix) })?
            .replacingOccurrences(of: hashPrefix, with: "")
    }
    private func fingerprint(_ reminder: EKReminder) -> String {
        fingerprint(title: reminder.title, completed: reminder.isCompleted,
                    dueDate: reminderDueDate(reminder), dueTime: reminderDueTime(reminder),
                    priority: priorityName(reminder.priority), notes: stripMarker(reminder.notes))
    }
    private func fingerprint(_ task: WeiSTask) -> String {
        fingerprint(title: task.title, completed: task.completed, dueDate: task.due_date,
                    dueTime: task.due_time, priority: task.priority ?? "normal", notes: task.notes ?? "")
    }
    private func fingerprint(title: String, completed: Bool, dueDate: String?, dueTime: String?,
                             priority: String, notes: String) -> String {
        let normalizedTime = (dueTime == "00:00" ? nil : dueTime) ?? ""
        let payload = [title, completed ? "1" : "0", dueDate ?? "", normalizedTime,
                       priority, notes].joined(separator: "\u{1F}")
        return SHA256.hash(data: Data(payload.utf8)).map { String(format: "%02x", $0) }.joined()
    }
    private func parseISO(_ value: String?) -> Date? {
        guard let value else { return nil }
        let formatter = ISO8601DateFormatter()
        return formatter.date(from: value) ?? ISO8601DateFormatter.withFractionalSeconds.date(from: value)
    }
    private func dateFrom(_ date: String, time: String?) -> Date? {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = time == nil ? "yyyy-MM-dd" : "yyyy-MM-dd HH:mm"
        return formatter.date(from: time == nil ? date : date + " " + String(time!.prefix(5)))
    }
    private func reminderDueDate(_ reminder: EKReminder) -> String? {
        guard let components = reminder.dueDateComponents, let date = Calendar.current.date(from: components) else { return nil }
        let formatter = DateFormatter(); formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }
    private func reminderDueTime(_ reminder: EKReminder) -> String? {
        guard let components = reminder.dueDateComponents, components.hour != nil else { return nil }
        return String(format: "%02d:%02d", components.hour ?? 0, components.minute ?? 0)
    }
    private func priorityName(_ priority: Int) -> String { priority == 1 ? "high" : priority >= 6 ? "low" : "normal" }
}

private extension ISO8601DateFormatter {
    static let withFractionalSeconds: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
}
