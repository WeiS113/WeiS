# WeiS Tasks deployment and setup

WeiS Tasks adds Microsoft To Do synchronization, Apple Reminders support through an iOS companion app, a Windows desktop floating window, and a Windows 11 PWA widget.

## 1. Apply the database migration

Run both files in the Supabase SQL Editor, in order: supabase/migrations/202612240001_weis_tasks_integrations.sql, then supabase/migrations/202612240002_weis_tasks_pairing_rate_limit.sql. The migration is additive: it adds task sync metadata and integration/device tables without deleting existing Planner tasks.

## 2. Configure server environment variables

Set these variables in the production hosting environment:

| Variable | Purpose |
|---|---|
| SUPABASE_SERVICE_ROLE_KEY | Server-only access to encrypted integration tokens and paired devices |
| WEIS_TOKEN_ENCRYPTION_KEY | AES-256-GCM encryption key for Microsoft access/refresh tokens |
| WEIS_OAUTH_STATE_SECRET | HMAC signing key for OAuth state |
| MICROSOFT_CLIENT_ID | Microsoft Entra application ID |
| MICROSOFT_CLIENT_SECRET | Microsoft Entra client secret value |
| MICROSOFT_TENANT_ID | Usually common for personal and work/school accounts |
| MICROSOFT_REDIRECT_URI | Exact HTTPS callback URL |
| CRON_SECRET | Secret used to authorize scheduled sync requests |

Generate independent cryptographic secrets on a trusted machine:

- Encryption key: openssl rand -base64 32
- OAuth state key: openssl rand -hex 32
- Cron secret: openssl rand -hex 32

Never prefix these secrets with NEXT_PUBLIC_, commit them to Git, or place them in the iOS/Windows client source.

## 3. Register Microsoft To Do

1. Open Microsoft Entra admin center → App registrations → New registration.
2. Select accounts in any organizational directory and personal Microsoft accounts if both account types are required.
3. Add a Web redirect URI exactly matching MICROSOFT_REDIRECT_URI, for example https://your-domain.example/api/integrations/microsoft/callback.
4. Create a client secret and copy its Value into MICROSOFT_CLIENT_SECRET.
5. Under API permissions, add Microsoft Graph Delegated permissions Tasks.ReadWrite and User.Read. The authorization request also asks for openid, profile, and offline_access.
6. Set the variables above and redeploy the web application.
7. Open WeiS → Planner → 同步 → 连接 Microsoft To Do, authorize, then click 立即双向同步.

The sync uses Microsoft Graph To Do task-list and task APIs, including task delta queries. Lists are matched to WeiS project names. Deleting a task in Microsoft To Do removes its mapped WeiS task on the next delta sync; deleting a WeiS task removes its mapped Microsoft task on the next sync. Disconnecting the integration removes only WeiS sync credentials and mappings, not Microsoft tasks.

## 4. Enable scheduled Microsoft sync

The repository adds a Vercel Schedule for /api/cron/tasks-sync every 15 minutes. The configuration uses the current schedules property (rather than legacy crons) and is compatible with Vercel Hobby's 15-minute minimum interval. Set CRON_SECRET in the hosting environment; Vercel sends it as Authorization: Bearer CRON_SECRET. If the project is deployed on a different platform, configure an equivalent authenticated GET schedule.

The in-app sync button remains available for immediate manual synchronization.

## 5. Pair an iPhone

1. Open WeiS → Planner → 同步 and generate an iPhone pairing code.
2. Build the iOS companion from native/ios/WeiSTasks using XcodeGen and Xcode.
3. Replace the placeholder domain in both iOS target Info.plist files.
4. Configure your Apple Developer Team, the group.com.weis.tasks App Group, and the shared Keychain group in both targets.
5. Install the app on your iPhone, enter the one-time pairing code, and grant Reminders permission.
6. The app uses a dedicated Apple Reminders list named WeiS; it does not scan or modify other lists. Deleting a reminder locally does not delete the cloud task; the next sync recreates it. Deleting a cloud task removes its linked Apple reminder on the next iPhone sync.

The app registers an iOS background app-refresh task with a 30-minute earliest interval; iOS decides whether and when it actually runs, so background execution is best-effort rather than guaranteed. Opening the companion app and running Sync updates the Reminders list and reloads the home-screen widget. Interactive widget completion updates the WeiS task immediately.


## 5. Build and sign the iPhone IPA

The repository includes a manual GitHub Actions workflow at Actions → Build and Sign WeiS Tasks for iPhone. It can archive and export an App Store Connect-signed IPA once Apple credentials are configured.

1. In the Apple Developer account, register the App Group identifier `group.com.weis.tasks` and enable App Groups and Keychain Sharing for both bundle IDs: `com.weis.tasks` and `com.weis.tasks.widget`.
2. Create an App Store Connect API key with permission to manage signing resources, and download its `.p8` private key. Keep it private.
3. In GitHub repository Settings → Secrets and variables → Actions → New repository secret, add:
   - `APPLE_TEAM_ID`: Apple Developer Team ID.
   - `ASC_KEY_ID`: App Store Connect API Key ID.
   - `ASC_ISSUER_ID`: App Store Connect Issuer ID.
   - `ASC_PRIVATE_KEY_BASE64`: base64-encoded contents of the `.p8` key.
   - `WEIS_API_BASE_URL`: production HTTPS origin, without a trailing slash.
4. Open Actions → Build and Sign WeiS Tasks for iPhone → Run workflow. When successful, download the `WeiSTasks-iPhone-IPA` artifact.
5. The workflow uses App Store Connect distribution signing. Upload the IPA to App Store Connect and install it through TestFlight; this is not a direct ad-hoc IPA.

The normal CI workflow builds an unsigned iOS Simulator target only. It does not produce an iPhone-installable IPA. Actual signing and TestFlight distribution require the Apple credentials and registered capabilities above.

## 6. Windows desktop and Windows 11 widgets

- Native floating window: build native/windows/WeiSTasks.Desktop/WeiSTasks.Desktop.csproj with Visual Studio 2022 and .NET 8. Configure weis-settings.json, then pair using a one-time code from WeiS. The WPF window is topmost, refreshes every 30 seconds, supports quick task creation with due date/priority, and has a disconnect control that revokes its device token.
- Windows 11 Widgets Board: install WeiS as a PWA in Microsoft Edge, then press Win+W and add the WeiS 今日待办 widget. The PWA manifest defines the Adaptive Card widget and its service worker updates it while authenticated.

## 7. Security notes

- Microsoft OAuth tokens are encrypted on the server with AES-256-GCM. They are not returned to the browser.
- Paired device tokens are returned only once, stored as hashes in Supabase, and can be revoked by deleting the corresponding row in task_devices.
- The iOS app stores its device token in a shared Keychain access group. The Windows app protects its token with Windows DPAPI. Both native apps can revoke their paired-device token from the disconnect control.
- Device pairing codes are single-use and expire after 10 minutes.
