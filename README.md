# Stalkxr

A Windows desktop follower tracker built with Tauri 2, React, TypeScript and SC3NE’s design tokens. One profile stores a timeline of Instagram follower usernames in a local `.stalkxr` file.

## Sync now and Auto-sync

Click the arrow beside Sync now to choose a method and run it. Stalkxr remembers your choice for that profile on this PC. Select the info icon beside any method for details. Auto-sync manages the separate Windows schedule.

- Browser sync is convenient for short lists. Instagram may restrict the signed-in account for automated collection.
- Google Drive reads the latest official export. If disconnected, use Connect Google Drive under Sync options. The preview leaves existing timeline entries untouched.
- Import file works locally and has the lowest account risk. Use a complete All time list to avoid false unfollows.

## Connect Google Drive

1. In Instagram Accounts Center, export Followers and following to Google Drive. Select Daily, All time and JSON. Only select the category you intend to send. It can also include close friends and blocked profiles.
2. Enter your username in Stalkxr. Choose Google Drive, sign in with the account receiving the export and review the username count. Save a baseline only if the file is a complete list. For a saved profile, open Auto-sync, choose Google Drive and connect or check Drive.
3. Pick a time and enable daily sync if desired. The app can stay closed. Keep Windows signed in and the app and profile in place. Check Auto-sync for the last report. A scheduled export may only contain changes. Drive reports never mark missing names as unfollows.

Google grants read access to all Drive files. Stalkxr searches your own matching Instagram folders and downloads only follower JSON parts from the most recently created matching delivery with follower data. Stalkxr processes those files in a temporary directory, keeps the last scheduled report locally and encrypts the Google connection with Windows DPAPI. One connection is shared across this Windows user's profiles. Turn off the cloud schedule and click Disconnect to forget it locally. Remove Stalkxr from Google Account connections to revoke access.

## Publisher setup

Create a dedicated Google Cloud project, enable Drive API, configure Google Auth Platform with drive.readonly, and create a Desktop app OAuth client. For external Testing, add approved testers and expect reauthorization after seven days. Review Google's restricted scope verification requirements before distributing. See https://developers.google.com/workspace/drive/api/guides/api-specific-auth

For a configured build set STALKXR_DESKTOP_OAUTH in the build process to the contents of the downloaded installed-app JSON before npm run package. Never bundle user tokens, service account keys or web application secrets. Desktop client details can be recovered from any distributed binary. Keep the JSON outside version control. Without a bundled desktop client the app offers local publisher setup via a file picker. An individual connection stays local and is never part of a shared installer.

## Optional local folder reports

1. In Instagram Accounts Center, choose Export your information, Create export, your Instagram profile, Export to external service, Google Drive, then Daily. At confirmation, deselect everything except Followers and following. Choose All time and JSON. Review the settings before starting. Leaving All available information selected can send unrelated private data to Drive.
2. Make the export folder available locally with Google Drive for desktop. Use a dedicated folder for one profile. Stalkxr cannot verify account ownership from follower files. Keep each extracted batch in its own subfolder or leave it zipped.
3. Open a saved profile with a complete baseline in Stalkxr. Choose Auto-sync, Google Drive, Setup and local folder options, Use local folder. Preview works while scheduling is off. Choose a time and enable daily sync only when ready. This replaces any browser schedule. Keep Windows signed in and the local folder accessible.
4. Open Auto-sync for the latest report. Stalkxr reads ZIPs and follower JSON or HTML files across the selected folder and its subfolders. The report lists distinct usernames found there and highlights those absent from the last complete snapshot. Older files can include former followers. Removing files changes the next report. The latest report is stored locally in daily-status.json under LocalAppData/com.amarasades.stalkxr.

Scheduled exports can be incremental. Missing usernames cannot establish unfollows. Drive reports never change the timeline or trigger unfollow alerts. Use Sync options > Import file with a complete all-time export for a timeline comparison. Drive reports require no extension, Instagram login in Stalkxr or Google credentials in Stalkxr.

## Browser setup and first use

1. Launch **Stalkxr.exe** or run the Windows installer to associate `.stalkxr` files with Stalkxr. **Try example** opens five synthetic snapshots without contacting Instagram.
2. Open **Browser setup**. The app creates an extension folder for this Windows user. Copy the path shown in the dialog.
3. In the default Chrome or Edge profile that can already view the Followers list, open `chrome://extensions` or `edge://extensions`. Enable Developer mode, select **Load unpacked** and paste the folder path. Use the generated folder, not this repo’s extension source directory. Keep that folder in place.
4. Back in Stalkxr, click **Enable browser sync**, enter the Instagram username and press Enter. With an existing profile open, choose **Sync now** instead.
5. The first complete scan sets the baseline. Click **Save** or press Ctrl+S to choose where to keep it. Subsequent successful syncs automatically update the open file. Ctrl+Shift+S saves a separate copy. Ctrl+O or dropping the file opens a profile.

Browser sync uses a temporary local connection and a background tab in your existing browser profile. It finds the English Followers link, scrolls the open list, removes duplicates and checks the result before updating your timeline. There is no manual scrolling or copying. Press **Cancel** to stop a manual scan.

Stalkxr never asks for an Instagram password, API key or session cookie. The browser still uses its existing session, so Instagram can associate activity with that account. Automated browsing carries a risk of restrictions. Use only profiles you are authorized to track. If the browser cannot see the list, Stalkxr cannot retrieve it. A public count alone never becomes a list of followers.

## Browser daily sync and Windows notifications

Auto-sync is off by default. With browser sync on, open a saved profile that has a baseline. Click **Auto-sync** in the top bar, choose a local time, set **Notify me about unfollows** and click **Enable auto-sync**. This schedules one profile per Windows user. Open **Auto-sync** again to check the latest result, change the time, or turn it off.

Windows Task Scheduler launches the same executable with `--daily`, without opening the desktop window. A connection tab may appear briefly. Stay signed into Windows and keep the extension and Instagram session available in the default browser. A missed run can catch up when Windows is available and online. Stalkxr skips a second daily capture on the same local date. Keep the executable and profile in place. Turn off the schedule before moving them or uninstalling.

A successful daily sync compares with the most recent saved list, including any manual sync. If usernames disappeared and alerts are enabled, a Windows notification shows up to four handles and how many more disappeared. Open the profile for the full list. Check Windows notification settings and Do not disturb if alerts are hidden. Failed scans never produce unfollow alerts. The schedule and its last-run status stay on this computer.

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

## Development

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
