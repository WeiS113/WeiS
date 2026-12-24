import BackgroundTasks
import UIKit
import WidgetKit

final class AppDelegate: NSObject, UIApplicationDelegate {
    private let refreshIdentifier = "com.weis.tasks.refresh"

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: refreshIdentifier, using: nil) { task in
            self.handleRefresh(task as! BGAppRefreshTask)
        }
        scheduleRefresh()
        return true
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        scheduleRefresh()
    }

    private func scheduleRefresh() {
        let request = BGAppRefreshTaskRequest(identifier: refreshIdentifier)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 30 * 60)
        do { try BGTaskScheduler.shared.submit(request) } catch { /* iOS may defer or reject background scheduling. */ }
    }

    private func handleRefresh(_ task: BGAppRefreshTask) {
        scheduleRefresh()
        let work = Task {
            do {
                guard DeviceTokenStore.read() != nil else {
                    task.setTaskCompleted(success: true)
                    return
                }
                let tasks = try await TaskAPI.fetchTasks()
                try await ReminderSync.shared.synchronize(tasks: tasks)
                WidgetCenter.shared.reloadAllTimelines()
                task.setTaskCompleted(success: true)
            } catch {
                task.setTaskCompleted(success: false)
            }
        }
        task.expirationHandler = { work.cancel() }
    }
}
