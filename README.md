# Stalkxr

Compare Instagram follower lists over time. See who followed, who disappeared from the list, and how things changed between any two dates. Your history stays in a local `.stalkxr` file.

## Download Stalkxr 1.3.2

**Choose one download.** Each includes the app, an offline example and the files for optional browser sync.

| Computer | Download | How to start |
| --- | --- | --- |
| Windows 10 or 11 · x64 | **[Windows installer](https://github.com/amarasades/stalkxr/releases/download/v1.3.2/Stalkxr-1.3.2-Windows-x64-Setup.exe)** | Run Setup, then open Stalkxr from Start. |
| macOS 13 or later · Apple silicon or Intel | **[Mac app](https://github.com/amarasades/stalkxr/releases/download/v1.3.2/Stalkxr-1.3.2-macOS-Universal.zip)** | Unzip in Finder, move Stalkxr.app to Applications and open it there. |
| Windows · x64, no installation | [Portable EXE](https://github.com/amarasades/stalkxr/releases/download/v1.3.2/Stalkxr-1.3.2-Windows-x64-Portable.exe) | Keep the EXE in a folder you can write to. Requires [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). |

[Release notes](https://github.com/amarasades/stalkxr/releases/tag/v1.3.2) · [SHA-256 checksums](https://github.com/amarasades/stalkxr/releases/download/v1.3.2/SHA256SUMS.txt) · [Report a problem](https://github.com/amarasades/stalkxr/issues/new)

These are test builds. Windows may flag the unsigned downloads. The Mac app is ad-hoc signed, has no Apple notarization and still needs testing on Mac hardware. See [Apple’s guidance for opening apps](https://support.apple.com/en-us/102445).

## Try it in a minute

1. Open Stalkxr and choose **Try example**. It works offline without an Instagram or Google account.
2. Select **Since first** or click two dates on the timeline. Switch between **Changes** and **Followers**, then search for a username.
3. Choose **Exit example**. To use your own data, enter your username, click **Import list** and choose a complete Instagram export for **All time**. Review the count and save your baseline.

If something breaks, tell us your operating system, which download you used, what you clicked and what happened. Keep exports, profile files and private usernames out of bug reports.

![Stalkxr showing an example timeline with six new followers and four unfollows](docs/stalkxr-example.png)

## Using Stalkxr on macOS

- Use ⌘O, ⌘S and ⇧⌘S for Open, Save and Save As. The same .stalkxr files work on both systems. Keep a backup before trying the test build. Transfer your profile, then set up sync separately on each computer.
- For browser sync make Chrome or Edge the default browser. In Browser setup, copy the folder path, choose Load unpacked in the browser, press ⇧⌘G in the file picker and paste the path. Safari cannot load this extension.
- Connect Google Drive again on each Mac. Stalkxr stores the connection in the login keychain. The extension and reports live under `~/Library/Application Support/com.amarasades.stalkxr`. No Windows connection, report, schedule or browser pairing is transferred with a profile.
- Enabling auto-sync registers `~/Library/LaunchAgents/com.amarasades.stalkxr.daily.plist` for the current user. Keep the app in Applications, the profile accessible and your session signed in. Allow background activity in System Settings if prompted. Notifications require permission. Local folders can require Files and Folders permission. A sleeping Mac can catch up on wake. A powered-off Mac skips that run. Turn off auto-sync before moving or deleting Stalkxr.

## Sync now and Auto-sync

Click the arrow beside Sync now to choose a method and run it. Stalkxr remembers your choice for that profile on this computer. Select the info icon beside any method for details. Auto-sync manages the separate daily schedule.

- Browser sync is convenient for short lists. Instagram may restrict the signed-in account for automated collection.
- Google Drive reads the latest official export. If disconnected, use Connect Google Drive under Sync options. The preview leaves existing timeline entries untouched.
- Import file works locally and has the lowest account risk. Use a complete All time list to avoid false unfollows.

## Connect Google Drive

If Google says you need tester access, ask the publisher to add your Google account to the test list. You can use **Import list** without connecting Drive.

1. In Instagram Accounts Center, export Followers and following to Google Drive. Select Daily, All time and JSON. Only select the category you intend to send. It can also include close friends and blocked profiles.
2. Enter your username in Stalkxr. Choose Google Drive, sign in with the account receiving the export and review the username count. Save a baseline only if the file is a complete list. For a saved profile, open Auto-sync, choose Google Drive and connect or check Drive.
3. Pick a time and enable daily sync if desired. The app can stay closed. Stay signed in and keep the app and profile in place. Check Auto-sync for the last report. A scheduled export may only contain changes. Drive reports never mark missing names as unfollows.

Google grants read access to all Drive files. Stalkxr searches your own matching Instagram folders and downloads only follower JSON parts from the most recently created matching delivery with follower data. Stalkxr processes those files in a temporary directory, keeps the last scheduled report locally and protects the Google connection with Windows DPAPI or macOS Keychain. One connection is shared across the current user’s profiles. Turn off the cloud schedule and click Disconnect to forget it locally. Remove Stalkxr from Google Account connections to revoke access.

## Optional local folder reports

1. In Instagram Accounts Center, choose Export your information, Create export, your Instagram profile, Export to external service, Google Drive, then Daily. At confirmation, deselect everything except Followers and following. Choose All time and JSON. Review the settings before starting. Leaving All available information selected can send unrelated private data to Drive.
2. Make the export folder available locally with Google Drive for desktop. Use a dedicated folder for one profile. Stalkxr cannot verify account ownership from follower files. Keep each extracted batch in its own subfolder or leave it zipped.
3. Open a saved profile with a complete baseline in Stalkxr. Choose Auto-sync, Google Drive, Setup and local folder options, Use local folder. Preview works while scheduling is off. Choose a time and enable daily sync only when ready. This replaces any browser schedule. Stay signed in and keep the local folder accessible.
4. Open Auto-sync for the latest report. Stalkxr reads ZIPs and follower JSON or HTML files across the selected folder and its subfolders. The report lists distinct usernames found there and highlights those absent from the last complete snapshot. Older files can include former followers. Removing files changes the next report. The latest report is stored locally in daily-status.json in the Stalkxr data folder under LocalAppData on Windows or Library/Application Support on macOS.

Scheduled exports can be incremental. Missing usernames cannot establish unfollows. Drive reports never change the timeline or trigger unfollow alerts. Use Sync options > Import file with a complete all-time export for a timeline comparison. Local folder reports work without a browser extension or a Google connection in Stalkxr.

## Browser setup and first use

1. Open Stalkxr.app from Applications on Mac. On Windows, open the portable EXE or run the installer for file associations. **Try example** opens five synthetic snapshots without contacting Instagram.
2. Open **Browser setup**. The app creates an extension folder for the current user. Copy the path shown in the dialog.
3. In the default Chrome or Edge profile that can already view the Followers list, open `chrome://extensions` or `edge://extensions`. Enable Developer mode, select **Load unpacked** and paste the folder path. Use the generated folder, not this repo’s extension source directory. Keep that folder in place.
4. Back in Stalkxr, click **Enable browser sync**, enter the Instagram username and press Enter. With an existing profile open, choose **Sync now** instead.
5. The first complete scan sets the baseline. Click **Save** or press ⌘S on Mac or Ctrl+S on Windows to choose where to keep it. Subsequent successful syncs automatically update the open file. Use Save As for a separate copy. Press ⌘O or Ctrl+O, or drop a file to open a profile.

Browser sync uses a temporary local connection and a background tab in your existing browser profile. It finds the English Followers link, scrolls the open list, removes duplicates and checks the result before updating your timeline. There is no manual scrolling or copying. Press **Cancel** to stop a manual scan.

Stalkxr never asks for an Instagram password, API key or session cookie. The browser still uses its existing session, so Instagram can associate activity with that account. Automated browsing carries a risk of restrictions. Use only profiles you are authorized to track. If the browser cannot see the list, Stalkxr cannot retrieve it. A public count alone never becomes a list of followers.

## Browser daily sync and notifications

Auto-sync is off by default. With browser sync on, open a saved profile that has a baseline. Click **Auto-sync** in the top bar, choose a local time, set **Notify me about unfollows** and click **Enable auto-sync**. This schedules one profile per computer user. Open **Auto-sync** again to check the latest result, change the time, or turn it off.

Windows Task Scheduler or a macOS LaunchAgent launches Stalkxr with `--daily`, without opening the desktop window. A connection tab may appear briefly. Stay signed in and keep the extension and Instagram session available in the default browser. A missed run can catch up when Windows is available and online. Stalkxr skips a second daily capture on the same local date. Keep the executable and profile in place. Turn off the schedule before moving them or uninstalling.

A successful daily sync compares with the most recent saved list, including any manual sync. If usernames disappeared and alerts are enabled, a desktop notification shows up to four handles and how many more disappeared. Open the profile for the full list. Check notification settings and Do Not Disturb if alerts are hidden. Failed scans never produce unfollow alerts. The schedule and its last-run status stay on this computer.

## Reading the timeline

- **Last sync** compares the latest two lists. **Since first** compares the baseline with the latest list.
- Click any starting sync and then a later sync. With 3 selected, 1 through 3 are disabled and the starting point stays highlighted. Escape cancels the selection.
- **Followed** lists handles present only in the later sync. **Unfollowed** lists handles present only in the earlier one. These are net differences. Renames, account removals and deactivations can look like follows or unfollows.
- **Followers** shows the full list at the end of the selected interval. Search filters usernames. Hover a row to copy its handle.

## If Instagram limits the list

If fewer usernames load than the profile shows, the scan stops without changing history. If the list is longer than the header count, Stalkxr requires a matching number of independent follower row controls and displays both totals. It never clicks the row controls. A blocked page, unsupported language, missing exact count, timeout or partial list can prevent sync.

For offline use, enter a username and click **Import list** or choose **Sync options > Import file** on a profile. Instagram’s Accounts Center can export Followers and following for **All time** in JSON or HTML. Select the ZIP or every numbered followers file from one export. You can also paste a complete list, one handle or profile URL per line. Review the date and count before submitting. Files must be added oldest first.

## Local data and permissions

- Profiles contain readable JSON, including the handle and all recorded follower lists. Keep them private. Saves use a temporary file in the same folder and check for external edits before replacing a profile.
- The extension listens for a paired, single-use local launch page. The Instagram content script only runs the collector in a tab created for that job. It reports progress and handles back to the desktop app over loopback. It has no cookie permission or external analytics.
- **Turn off browser sync** in Browser setup to stop using the extension. You can remove Stalkxr Capture from the browser’s extensions page. After upgrading, open Browser setup to refresh the files and reload Stalkxr Capture on the extensions page.

---

## Windows development

Use Node 22.18+ and npm, Rust stable with the MSVC toolchain, Visual Studio C++ Build Tools, and WebView2.

```powershell
npm ci
npm test
npm run build
cargo test --release --manifest-path src-tauri/Cargo.toml
npm run desktop
npm run package
```

The packaged executable is in `src-tauri/target/release` and the installer in `src-tauri/target/release/bundle/nsis`. The ignored Rust live test requests a public Instagram profile without credentials. Other tests use local fixtures.

SC3NE’s canonical `app/src/tokens.css` is copied into `src/tokens.css`. The eye inside the shared hexagonal app icon is Stalkxr’s own mark.

## Testing the Mac interface on Windows

After `npm ci`, run `npx playwright install webkit` once. Run `npm run test:webkit` to test the production frontend in WebKit. Run `npm run preview:mac` for an interactive sample profile. Use Ctrl+O, Ctrl+S and Ctrl+Shift+S to exercise the Mac menu events. The preview uses synthetic accounts and in-memory files. Requests stay local. Closing the preview clears the session.

The WebKit tests simulate the Tauri bridge, including Finder events and file dialogs. The Rust suite checks the LaunchAgent property list on Windows. Use a Mac to verify the app actually launches, receives Finder events, accesses Keychain, delivers alerts and runs scheduled jobs.

## Building macOS locally

Run `npm ci`, `npm test` and `npm run build` with Node 22.18+ and a current stable Rust toolchain. Use `npm run desktop` for development. Run `cargo test --locked --manifest-path src-tauri/Cargo.toml` on each system. Live export tests are opt-in. The ignored mac_keychain_round_trip test is for an unlocked disposable macOS keychain.

On Windows x64, run `npm run package:mac:windows` with Python 3.11+, pip, Rust MSVC and Visual Studio C++ Build Tools for a universal test ZIP in src-tauri/target. The script downloads the two Rust targets, Zig, link declarations from [cross-sysroot](https://github.com/messense/cargo-portable) and [rcodesign](https://gregoryszorc.com/docs/apple-codesign/main/). Use `-- --work C:\dev\stalkxr-mac-build` if the checkout path contains spaces. The script uses the local source and performs no upload. It checks the signature, both Mach-O architectures, deployment version and ZIP permissions. These checks cannot exercise macOS itself.

On a Mac with Xcode Command Line Tools, run `rustup target add aarch64-apple-darwin x86_64-apple-darwin` then `npm run package:mac` for a native universal app and DMG. For public distribution, configure [Developer ID signing and notarization](https://v2.tauri.app/distribute/sign/macos/). Test Finder opening before and after launch, Save As, unsaved edits, offline import, Google Drive, a disposable daily schedule, notification permission and disabling the job.

To include the publisher’s Desktop OAuth client, set STALKXR_DESKTOP_OAUTH at build time or supply `--desktop-client` to the Windows cross-build script. The desktop client is embedded in the binary. Never provide a personal token, a service account key or a web application credential. Without this configuration the app prompts for a Desktop OAuth JSON on first connection. Keep that JSON out of Git.

## Publisher setup

Create a dedicated Google Cloud project, enable Drive API, configure Google Auth Platform with drive.readonly, and create a Desktop app OAuth client. For external Testing, add approved testers and expect reauthorization after seven days. Review Google's restricted scope verification requirements before distributing. See https://developers.google.com/workspace/drive/api/guides/api-specific-auth

For a configured build set STALKXR_DESKTOP_OAUTH in the build process to the contents of the downloaded installed-app JSON before npm run package. Never bundle user tokens, service account keys or web application secrets. Desktop client details can be recovered from any distributed binary. Keep the JSON outside version control. Without a bundled desktop client the app offers local publisher setup via a file picker. An individual connection stays local and is never part of a shared installer.
