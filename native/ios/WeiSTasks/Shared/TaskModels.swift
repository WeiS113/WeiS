import Foundation

struct WeiSTask: Codable, Identifiable, Hashable {
    let id: Int
    var title: String
    var completed: Bool
    var due_date: String?
    var due_time: String?
    var priority: String?
    var project: String?
    var tags: [String]?
    var notes: String?
    var updated_at: String?

    enum CodingKeys: String, CodingKey {
        case id, title, completed, due_date, due_time, priority, project, tags, notes, updated_at
    }
}

struct TaskListResponse: Decodable {
    let tasks: [WeiSTask]
    let nextOffset: Int?
}

struct RedeemResponse: Decodable {
    let token: String
    let message: String
}

struct APIErrorResponse: Decodable {
    let error: String?
}

struct TaskObjectResponse: Decodable {
    let task: WeiSTask
}
