# WeiS Tasks — Windows desktop companion

A small native WPF window for Windows 10/11. It stays on top of other windows, can be dragged around the desktop, refreshes tasks every 30 seconds, and can add tasks with a due date and priority, complete tasks, and revoke the paired device.

## Build

1. Install Visual Studio 2022 with the .NET desktop development workload and .NET 8 SDK.
2. Replace the ApiBaseUrl value in weis-settings.json with your deployed WeiS HTTPS origin.
3. Open WeiSTasks.Desktop.csproj and build for x64.
4. Run the generated executable.
5. In WeiS → Planner → 同步, generate a one-time 8-digit pairing code and enter it into the desktop window.

The device token is protected with Windows DPAPI for the current Windows user and is not stored in plain text.

## Notes

- The floating window is a real WPF desktop window with Topmost enabled.
- The companion uses the paired-device API. It does not need the WeiS browser tab to remain open.
- Use the ⇥ button in the window header to revoke this device on the server and remove its locally protected token.
- The Windows Widgets Board uses the separate PWA widget definition in the web manifest. The floating window and Widgets Board are distinct Windows experiences.
