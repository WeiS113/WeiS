using System.Text.Json.Serialization;
namespace WeiSTasks.Desktop;
public sealed class WeiSTask
{
    [JsonPropertyName("id")] public int Id { get; set; }
    [JsonPropertyName("title")] public string Title { get; set; } = "";
    [JsonPropertyName("completed")] public bool Completed { get; set; }
    [JsonPropertyName("due_date")] public string? DueDate { get; set; }
    [JsonPropertyName("due_time")] public string? DueTime { get; set; }
    [JsonPropertyName("priority")] public string? Priority { get; set; }
    [JsonPropertyName("project")] public string? Project { get; set; }
    [JsonPropertyName("updated_at")] public string? UpdatedAt { get; set; }
    [JsonIgnore] public string DueLabel => string.IsNullOrWhiteSpace(DueDate) ? "未安排" : DueDate + (string.IsNullOrWhiteSpace(DueTime) ? "" : " · " + DueTime);
    [JsonIgnore] public string PriorityLabel => Priority == "high" ? "重要" : "";
}
public sealed class TaskListResponse {
    [JsonPropertyName("tasks")] public List<WeiSTask> Tasks { get; set; } = [];
    [JsonPropertyName("nextOffset")] public int? NextOffset { get; set; }
}
public sealed class RedeemResponse { [JsonPropertyName("token")] public string Token { get; set; } = ""; }
public sealed class ApiErrorResponse { [JsonPropertyName("error")] public string? Error { get; set; } }
public sealed class AppSettings { public string ApiBaseUrl { get; set; } = "https://YOUR-WEIS-DOMAIN"; }
