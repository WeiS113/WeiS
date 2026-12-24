using System.IO;
using System.Security.Cryptography;
using System.Text;
namespace WeiSTasks.Desktop;
internal static class TokenStore
{
    private static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WeiS");
    private static readonly string FilePath = Path.Combine(Folder, "device.bin");
    public static void Save(string token)
    {
        Directory.CreateDirectory(Folder);
        var protectedBytes = ProtectedData.Protect(Encoding.UTF8.GetBytes(token), null, DataProtectionScope.CurrentUser);
        File.WriteAllBytes(FilePath, protectedBytes);
    }
    public static string? Read()
    {
        if (!File.Exists(FilePath)) return null;
        try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(FilePath), null, DataProtectionScope.CurrentUser)); }
        catch { return null; }
    }
    public static void Delete() { if (File.Exists(FilePath)) File.Delete(FilePath); }
}
