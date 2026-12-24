import Foundation
import SwiftUI
import WidgetKit

@MainActor
final class TaskStore: ObservableObject {
    @Published var tasks: [WeiSTask] = []
    @Published var isBusy = false
    @Published var message = ""
    @Published var error = ""
    @Published var isPaired = DeviceTokenStore.read() != nil

    func load() async {
        guard isPaired else { return }
        do { tasks = try await TaskAPI.fetchTasks(); cacheForWidget(tasks) }
        catch { self.error = error.localizedDescription }
    }

    func pair(code: String) async {
        isBusy = true; error = ""
        defer { isBusy = false }
        do {
            let token = try await TaskAPI.redeem(code: code, deviceName: "iPhone")
            try DeviceTokenStore.save(token)
            isPaired = true
            message = "连接成功。正在同步 Apple 提醒事项…"
            await sync()
        } catch { self.error = error.localizedDescription }
    }

    func sync() async {
        guard isPaired else { return }
        isBusy = true; error = ""
        defer { isBusy = false }
        do {
            let current = try await TaskAPI.fetchTasks()
            try await ReminderSync.shared.synchronize(tasks: current)
            tasks = try await TaskAPI.fetchTasks()
            cacheForWidget(tasks)
            WidgetCenter.shared.reloadAllTimelines()
            message = "同步完成：WeiS 与「WeiS」提醒事项列表已更新。"
        } catch { self.error = error.localizedDescription }
    }

    func disconnect() async {
        isBusy = true
        error = ""
        defer { isBusy = false }
        do {
            try await TaskAPI.revokeDevice()
            DeviceTokenStore.delete()
            UserDefaults(suiteName: "group.com.weis.tasks")?.removeObject(forKey: "cachedTasks")
            isPaired = false
            tasks = []
            message = "此设备已从 WeiS 撤销。云端任务和 Apple 提醒事项不会被删除。"
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            self.error = "撤销设备失败，请检查网络后重试：" + error.localizedDescription
        }
    }

    private func cacheForWidget(_ tasks: [WeiSTask]) {
        guard let data = try? JSONEncoder().encode(tasks) else { return }
        UserDefaults(suiteName: "group.com.weis.tasks")?.set(data, forKey: "cachedTasks")
    }
}
