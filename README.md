# Stalkxr

A Windows desktop follower tracker built with Tauri 2, React, TypeScript and SC3NE’s design tokens. One profile stores a timeline of Instagram follower usernames in a local `.stalkxr` file.

## First use

1. Launch **Stalkxr.exe** or run the Windows installer to associate `.stalkxr` files with Stalkxr. **Try example** opens five synthetic snapshots without contacting Instagram.
2. Open **Browser setup**. The app creates an extension folder for this Windows user. Copy the path shown in the dialog.
3. In the default Chrome or Edge profile that can already view the Followers list, open `chrome://extensions` or `edge://extensions`. Enable Developer mode, select **Load unpacked** and paste the folder path. Use the generated folder, not this repo’s extension source directory. Keep that folder in place.
4. Back in Stalkxr, click **Enable browser sync**, enter the Instagram username and press Enter. With an existing profile open, choose **Sync now** instead.
5. The first complete scan sets the baseline. Click **Save** or press Ctrl+S to choose where to keep it. Subsequent successful syncs automatically update the open file. Ctrl+Shift+S saves a separate copy. Ctrl+O or dropping the file opens a profile.

Browser sync uses a temporary local connection and a background tab in your existing browser profile. It finds the English Followers link, scrolls the open list, removes duplicates and checks the result before updating your timeline. There is no manual scrolling or copying. Press **Cancel** to stop. Each scan starts on your request. There is no scheduled activity.

Stalkxr never asks for an Instagram password, API key or session cookie. The browser still uses its existing session, so Instagram can associate activity with that account. Automated browsing carries a risk of restrictions. Use only profiles you are authorized to track. If the browser cannot see the list, Stalkxr cannot retrieve it. A public count alone never becomes a list of followers.

## Reading the timeline

- **Last sync** compares the latest two lists. **Since first** compares the baseline with the latest list.
- Click any starting sync and then a later sync. With 3 selected, 1 through 3 are disabled and the starting point stays highlighted. Escape cancels the selection.
- **Followed** lists handles present only in the later sync. **Unfollowed** lists handles present only in the earlier one. These are net differences. Renames, account removals and deactivations can look like follows or unfollows.
- **Followers** shows the full list at the end of the selected interval. Search filters usernames. Hover a row to copy its handle.

## If Instagram limits the list

If fewer usernames load than the profile shows, the scan stops without changing history. If the list is longer than the header count, Stalkxr requires a matching number of independent follower row controls and displays both totals. It never clicks the row controls. A blocked page, unsupported language, missing exact count, timeout or partial list can prevent sync.

For offline use, enter a username and click **Import list** or choose **Add list** on a profile. Instagram’s Accounts Center can export Followers and following for **All time** in JSON or HTML. Select the ZIP or every numbered followers file from one export. You can also paste a complete list, one handle or profile URL per line. Review the date and count before submitting. Files must be added oldest first.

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
