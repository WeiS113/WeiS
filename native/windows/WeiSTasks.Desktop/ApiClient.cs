using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
namespace WeiSTasks.Desktop;
internal sealed class ApiClient
{
    private readonly HttpClient _http = new();
    private readonly string _baseUrl;
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNameCaseInsensitive = true };
    public ApiClient(string baseUrl) { _baseUrl = baseUrl.TrimEnd('/'); }
    private HttpRequestMessage Request(HttpMethod method, string path, string? token = null, object? body = null)
    {
        var request = new HttpRequestMessage(method, _baseUrl + path);
        if (!string.IsNullOrWhiteSpace(token)) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body != null) request.Content = JsonContent.Create(body);
        return request;
    }
    private async Task<T> Send<T>(HttpRequestMessage request)
    {
        using var response = await _http.SendAsync(request);
        var data = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
        {
            var error = JsonSerializer.Deserialize<ApiErrorResponse>(data, JsonOptions)?.Error;
            throw new InvalidOperationException(error ?? "WeiS API 请求失败：" + (int)response.StatusCode);
        }
        return JsonSerializer.Deserialize<T>(data, JsonOptions) ?? throw new InvalidOperationException("WeiS API 返回数据为空。");
    }
    public async Task<string> Redeem(string code)
    {
        var response = await Send<RedeemResponse>(Request(HttpMethod.Post, "/api/tasks/device/redeem", body: new { code, name = "Windows desktop widget" }));
        return response.Token;
    }
    public async Task<List<WeiSTask>> GetTasks(string token)
    {
        var all = new List<WeiSTask>();
        var offset = 0;
        while (true)
        {
            var response = await Send<TaskListResponse>(Request(HttpMethod.Get, "/api/tasks/device/tasks?offset=" + offset, token));
            all.AddRange(response.Tasks);
            if (response.NextOffset is not int next) break;
            if (next <= offset || next > 1_000_000) throw new InvalidOperationException("任务分页响应无效。");
            offset = next;
        }
        return all.OrderBy(x => x.DueDate ?? "9999-99-99")
            .ThenBy(x => x.DueTime ?? "99:99").ThenBy(x => x.Id).ToList();
    }
    public async Task SetCompleted(string token, WeiSTask task, bool completed)
    {
        using var request = Request(HttpMethod.Patch, "/api/tasks/device/tasks", token, new { id = task.Id, completed });
        using var response = await _http.SendAsync(request);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException("更新任务状态失败。");
    }
    public async Task RevokeDevice(string token)
    {
        using var request = Request(HttpMethod.Delete, "/api/tasks/device/self", token);
        using var response = await _http.SendAsync(request);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException("撤销设备连接失败。");
    }
    public async Task AddTask(string token, string title, string? dueDate, string priority)
    {
        using var request = Request(HttpMethod.Post, "/api/tasks/device/tasks", token, new {
            title, completed = false, due_date = dueDate, due_time = (string?)null,
            priority, project = "Windows 桌面", tags = Array.Empty<string>()
        });
        using var response = await _http.SendAsync(request);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException("新增任务失败。");
    }
}
