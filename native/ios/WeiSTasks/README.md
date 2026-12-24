# WeiS Tasks for iPhone

Native iOS companion and WidgetKit extension for WeiS Tasks.

## Features

- Pair with a WeiS account using a one-time 8-digit code.
- Store the paired device token in a shared Keychain access group.
- Use EventKit full reminder access, but read and write only the dedicated reminder list named **WeiS**.
- Synchronize title, completion state, due date/time, priority and notes.
- Provide small, medium and large iPhone Home Screen widgets.
- Mark a task complete directly from the widget with an App Intent.

## Build

1. Install Xcode 16 or newer and XcodeGen (Homebrew package: xcodegen).
2. Open this directory in Terminal and run: xcodegen generate
3. Open WeiSTasks.xcodeproj in Xcode.
4. Replace the placeholder HTTPS origin in both app and widget Info.plist files with the deployed WeiS domain (no trailing slash).
5. Set the same Apple Developer Team on both targets. Enable the App Groups capability on both targets and create group.com.weis.tasks.
6. Enable Keychain Sharing on both targets and add the shared group $(AppIdentifierPrefix)com.weis.tasks.shared.
7. Confirm entitlements and bundle identifiers match your Apple Developer account, then build and install on your iPhone.
8. In WeiS → Planner → 同步, generate a pairing code and enter it in the app.
9. Grant Reminders access when iOS asks. The app creates or uses a separate list named WeiS.

## Sync behavior

The first version deliberately scopes EventKit access to the dedicated WeiS list. It does not scan, modify, or delete reminders in other lists. A local reminder without a WeiS marker is imported as a new WeiS task. Tasks from WeiS are created or updated in the dedicated list. Deleting a local reminder does not delete its cloud task; the next sync recreates the reminder from the remaining WeiS task. If a task is deleted from WeiS or Microsoft To Do, its linked reminder is removed on the next iPhone sync.

iOS controls when WidgetKit timelines refresh. The widget fetches fresh data when its timeline runs and is explicitly reloaded after an in-app sync; it is not a continuously running background process.


## Signed iPhone installation

For a physical iPhone IPA, configure the GitHub Actions secrets documented in `docs/weis-tasks-setup.md` and run the **Build and Sign WeiS Tasks for iPhone** workflow. The ordinary CI build targets the iOS Simulator and is not installable on a physical iPhone. The signed workflow exports App Store Connect distribution; install the app through TestFlight after uploading the IPA.

## Server requirements

The deployed WeiS server must have migrations 202612240001_weis_tasks_integrations.sql and 202612240002_weis_tasks_pairing_rate_limit.sql applied and SUPABASE_SERVICE_ROLE_KEY configured. The device endpoints are /api/tasks/device/redeem and /api/tasks/device/tasks.
