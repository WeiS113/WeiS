using System.Collections.ObjectModel;
using System.IO;
using System.Globalization;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Threading;
namespace WeiSTasks.Desktop;

public partial class MainWindow : Window
{
    private readonly ObservableCollection<WeiSTask> _tasks = [];
    private readonly ApiClient _api;
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(30) };
    private string? _token;

    public MainWindow()
    {
        InitializeComponent();
        var settingsPath = Path.Combine(AppContext.BaseDirectory, "weis-settings.json");
        var settings = File.Exists(settingsPath)
            ? JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(settingsPath)) ?? new AppSettings()
            : new AppSettings();
        _api = new ApiClient(settings.ApiBaseUrl);
        TasksList.ItemsSource = _tasks;
        _token = TokenStore.Read();
        PairPanel.Visibility = string.IsNullOrEmpty(_token) ? Visibility.Visible : Visibility.Collapsed;
        StatusText.Text = string.IsNullOrEmpty(_token) ? "等待连接 WeiS" : "已连接 · 正在加载";
        _timer.Tick += async (_, _) => await RefreshTasks();
        _timer.Start();
        Loaded += async (_, _) => { if (!string.IsNullOrEmpty(_token)) await RefreshTasks(); };
    }

    private void Header_Drag(object sender, MouseButtonEventArgs e)
    {
        if (e.LeftButton == MouseButtonState.Pressed) DragMove();
    }

    private void Close_Click(object sender, RoutedEventArgs e) => Close();
    private async void Refresh_Click(object sender, RoutedEventArgs e) => await RefreshTasks();

    private async void Disconnect_Click(object sender, RoutedEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(_token)) return;
        var result = MessageBox.Show("撤销此设备后，需要重新生成配对码才能连接。继续吗？", "WeiS Tasks", MessageBoxButton.YesNo, MessageBoxImage.Question);
        if (result != MessageBoxResult.Yes) return;
        try
        {
            await _api.RevokeDevice(_token);
            TokenStore.Delete();
            _token = null;
            _tasks.Clear();
            PairPanel.Visibility = Visibility.Visible;
            StatusText.Text = "设备已撤销，请重新配对。";
            CountText.Text = "等待连接";
        }
        catch (Exception ex) { StatusText.Text = ex.Message; }
    }

    private async void Pair_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var code = PairCodeBox.Text.Trim();
            if (code.Length != 8 || !code.All(char.IsDigit)) throw new InvalidOperationException("请输入 WeiS 网站生成的 8 位数字配对码。");
            StatusText.Text = "正在连接…";
            _token = await _api.Redeem(code);
            TokenStore.Save(_token);
            PairPanel.Visibility = Visibility.Collapsed;
            await RefreshTasks();
        }
        catch (Exception ex) { StatusText.Text = ex.Message; }
    }

    private async Task RefreshTasks()
    {
        if (string.IsNullOrWhiteSpace(_token)) return;
        try
        {
            var rows = await _api.GetTasks(_token);
            _tasks.Clear();
            foreach (var task in rows.Where(x => !x.Completed).OrderBy(x => x.DueDate ?? "9999-99-99").ThenBy(x => x.DueTime ?? "99:99").Take(30))
                _tasks.Add(task);
            CountText.Text = _tasks.Count + " 项未完成";
            StatusText.Text = "已同步 · " + DateTime.Now.ToString("HH:mm");
        }
        catch (Exception ex) { StatusText.Text = ex.Message; }
    }

    private async void Task_Checked(object sender, RoutedEventArgs e) => await ChangeTask(sender, true);
    private async void Task_Unchecked(object sender, RoutedEventArgs e) => await ChangeTask(sender, false);

    private async Task ChangeTask(object sender, bool completed)
    {
        if (sender is not CheckBox checkBox || checkBox.DataContext is not WeiSTask task || string.IsNullOrEmpty(_token)) return;
        try
        {
            await _api.SetCompleted(_token, task, completed);
            await RefreshTasks();
        }
        catch (Exception ex)
        {
            StatusText.Text = ex.Message;
            checkBox.Checked -= Task_Checked;
            checkBox.Unchecked -= Task_Unchecked;
            checkBox.IsChecked = !completed;
            checkBox.Checked += Task_Checked;
            checkBox.Unchecked += Task_Unchecked;
        }
    }

    private async void Add_Click(object sender, RoutedEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(_token)) { StatusText.Text = "请先连接 WeiS 账号。"; return; }
        var title = NewTaskBox.Text.Trim();
        if (title.Length == 0) return;
        string? dueDate = null;
        var dueText = NewDueDateBox.Text.Trim();
        if (dueText.Length > 0)
        {
            if (!DateOnly.TryParseExact(dueText, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
            {
                StatusText.Text = "截止日期请使用 YYYY-MM-DD 格式。";
                NewDueDateBox.Focus();
                return;
            }
            dueDate = parsed.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }
        var priority = NewPriorityBox.SelectedIndex switch { 1 => "high", 2 => "low", _ => "normal" };
        try
        {
            await _api.AddTask(_token, title, dueDate, priority);
            NewTaskBox.Clear();
            NewDueDateBox.Clear();
            NewPriorityBox.SelectedIndex = 0;
            await RefreshTasks();
        }
        catch (Exception ex) { StatusText.Text = ex.Message; }
    }
}
