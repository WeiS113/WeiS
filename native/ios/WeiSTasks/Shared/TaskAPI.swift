import Foundation

enum TaskAPI {
    static var baseURL: URL {
        let raw = Bundle.main.object(forInfoDictionaryKey: "WEIS_API_BASE_URL") as? String ?? "https://YOUR-WEIS-DOMAIN"
        return URL(string: raw)!
    }

    private static func request(path: String, method: String = "GET", body: [String: Any]? = nil, token: String? = nil) async throws -> Data {
        try await request(url: baseURL.appending(path: path), method: method, body: body, token: token)
    }

    private static func request(url: URL, method: String = "GET", body: [String: Any]? = nil, token: String? = nil) async throws -> Data {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let body { request.httpBody = try JSONSerialization.data(withJSONObject: body) }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let apiError = try? JSONDecoder().decode(APIErrorResponse.self, from: data)
            throw NSError(domain: "WeiSTasksAPI", code: (response as? HTTPURLResponse)?.statusCode ?? -1,
                          userInfo: [NSLocalizedDescriptionKey: apiError?.error ?? "WeiS API request failed."])
        }
        return data
    }

    static func redeem(code: String, deviceName: String) async throws -> String {
        let data = try await request(path: "/api/tasks/device/redeem", method: "POST",
                                     body: ["code": code, "name": deviceName])
        return try JSONDecoder().decode(RedeemResponse.self, from: data).token
    }

    static func revokeDevice() async throws {
        guard let token = DeviceTokenStore.read() else { return }
        _ = try await request(path: "/api/tasks/device/self", method: "DELETE", token: token)
    }

    static func fetchTasks() async throws -> [WeiSTask] {
        guard let token = DeviceTokenStore.read() else { throw NSError(domain: "WeiSTasks", code: 401, userInfo: [NSLocalizedDescriptionKey: "请先连接 WeiS 账号。"]) }
        var allTasks: [WeiSTask] = []
        var offset = 0
        while true {
            var components = URLComponents(url: baseURL.appending(path: "/api/tasks/device/tasks"), resolvingAgainstBaseURL: false)
            components?.queryItems = [URLQueryItem(name: "offset", value: String(offset))]
            guard let pageURL = components?.url else {
                throw NSError(domain: "WeiSTasksAPI", code: 400, userInfo: [NSLocalizedDescriptionKey: "无法构造任务分页地址。"])
            }
            let data = try await request(url: pageURL, token: token)
            let page = try JSONDecoder().decode(TaskListResponse.self, from: data)
            allTasks.append(contentsOf: page.tasks)
            guard let next = page.nextOffset else { break }
            guard next > offset, next <= 1_000_000 else {
                throw NSError(domain: "WeiSTasksAPI", code: 500, userInfo: [NSLocalizedDescriptionKey: "任务分页响应无效。"])
            }
            offset = next
        }
        return allTasks.sorted {
            let leftDate = $0.due_date ?? "9999-99-99"
            let rightDate = $1.due_date ?? "9999-99-99"
            if leftDate != rightDate { return leftDate < rightDate }
            let leftTime = $0.due_time ?? "99:99"
            let rightTime = $1.due_time ?? "99:99"
            if leftTime != rightTime { return leftTime < rightTime }
            return $0.id < $1.id
        }
    }

    static func createTask(title: String, dueDate: String?, dueTime: String?, completed: Bool, priority: String, notes: String?) async throws -> WeiSTask {
        guard let token = DeviceTokenStore.read() else { throw NSError(domain: "WeiSTasks", code: 401) }
        var body: [String: Any] = [
            "title": title, "completed": completed, "priority": priority,
            "project": "Apple 提醒事项", "notes": notes ?? ""
        ]
        body["due_date"] = dueDate.map { $0 as Any } ?? NSNull()
        body["due_time"] = dueTime.map { $0 as Any } ?? NSNull()
        let data = try await request(path: "/api/tasks/device/tasks", method: "POST", body: body, token: token)
        return try JSONDecoder().decode(TaskObjectResponse.self, from: data).task
    }

    static func updateTask(_ id: Int, title: String, completed: Bool, dueDate: String?, dueTime: String?, priority: String, notes: String?) async throws {
        guard let token = DeviceTokenStore.read() else { throw NSError(domain: "WeiSTasks", code: 401) }
        var body: [String: Any] = ["id": id, "title": title, "completed": completed, "priority": priority, "notes": notes ?? ""]
        body["due_date"] = dueDate.map { $0 as Any } ?? NSNull()
        body["due_time"] = dueTime.map { $0 as Any } ?? NSNull()
        _ = try await request(path: "/api/tasks/device/tasks", method: "PATCH", body: body, token: token)
    }
}
