# Toki-Dash

Open **Toki-Dash.app** in this checkout. The native Mac application uses SwiftUI and starts the local server on loopback port 8794 when needed. Keep the app open for monitoring. Leave the bundle next to the scripts folder. The two Start commands also open this app. Rebuild with `scripts/build_dash.sh` on macOS 14 or newer with Swift installed. The typography uses the locally installed Poppins family.

Use the OliToki menu or Command-0 to return home. Tickets is a native SwiftUI workspace. Command-2 opens it. Search open or closed tickets by name or surface. Select a ticket to read the report, review pass history, preview attachments and write feedback. The latest feedback is editable when Listener has an available slot. Use Save to keep your feedback without queueing it. Save & Queue explicitly sends it to the queue. Create Draft leaves Include in Listener off. Save & Queue also works on new or excluded tickets and confirms inclusion before queueing.

The app reads the OliToki Menu iCloud vault and uses its installed Listener library in a local Python subprocess. Keep the vault and Listener/listener.py available on the Mac. The existing Markdown files remain authoritative, including when the Listener server is offline. If the file changes while you edit, copy your edits before reloading. The Mac app opens ticket records directly without a browser or iframe. Menu Manager opens inside Dash with Command-1. Board Wall opens in the browser. Deployment requests require confirmation, including dry runs. The browser portal remains available for compatibility.

## Health

Open **Health** with Command-4. Command-R refreshes the checks. While this screen is open, Dash checks the hosted sites, GitHub and Sheets about once a minute. A slow service can finish independently of the others. Check the time beside each heading for the last result.

- **Google Sheets** shows the key location by label, the selected workbook, a live read of Board 1 and the Google Drive edit permission. A protected range can still restrict edits. The check never writes a cell.
- **Project** shows local Dropbox file availability, uncommitted changes, the GitHub branch and the default deployment source. Check Dropbox itself for cloud sync status. Matching commits can still have uncommitted local edits.
- **Restaurant** and **Testing** show the site version and API status separately. Older APIs can be online without reporting a version. This screen cannot check the physical TVs.
- **Deployments** shows the three most recent local requests and the most recent verified publication among the last 100. Dry runs do not count. Deployments made elsewhere may be absent.
- **Menu tools** shows the Listener state and latest Toast check and unread count. **This Mac** shows load, swap and connections. The restart control affects the local Dash server on port 8794 only.

The integration endpoint is restricted to the local Dash client. It returns labels and status details, never the key data. No ChatGPT connection is needed to run these checks.

## Live theme and sandbox

Dash reads the active workbook through the same loader as Menu Manager. The rabbit, panels, labels and buttons use Main, Secondary, Highlight and Highlight Special. The last good palette stays visible during reconnects. Command-R requests fresh data.

Open Menu Manager → Theme Sandbox to try a theme on the shared moving preview. Use the Manager back button to discard the preview. Sandbox never updates the workbook or the saved fallback. On the browser version use Menu Settings → Theme Sandbox. The old Beta URL and stored catalog preference no longer select a workbook.

Live Theme and System Settings save after confirmation. Use Menu Watch for draft work. Expand **Live inventory & media** in Manager only when you intend to edit the active workbook. The full style, motion and media tools run in WebKit within Dash to share the board renderer and existing Manager save behavior. Those live tools may auto-save when Confirm Save is off.

## Ticket formatting

Write Markdown and select Preview to see the result. On macOS 15 or later the formatting toolbar applies bold, italic, strikethrough, inline code, links, bullets, checklists and quotes to selected text. Use Attach files to add an image. Saved vault images appear inside reports, passes and feedback. Click a thumbnail for Quick Look. Web links open in your default browser. Remote images are links so reading a ticket does not automatically contact an external host.

## Build a local menu draft

Open **Menu Watch → Build & preview** in this checkout of Toki-Dash. The window can widen while Menu Watch is open. The browser portal opens the same editor. Use **Notifications** to find recent changes in Toast.

### Edit menu

- Choose **Bowls**, **Handhelds** or **Munchies** to arrange dishes. **Drinks & Deals** uses the same list as **Drinks** and also has **Announcements**. Edit slide text, title, subtitle, color and seconds in that dialog.
- Drag a Toast heading or choice onto a tab or the drop area. **+ All** uses the visible search matches. **+** adds one choice. Drop a choice onto an existing row to link it without replacing its display details. Drag the right-hand rows to reorder them.
- The initial draft preserves the workbook layout, images, New flags, hidden rows and prices. A unique exact match within the relevant Toast groups links automatically. **Suggested match** needs a decision in the row editor. **Custom** has no Toast link. **Linked (edited)** keeps the source and indicates a display override, including a different label or displayed price. Expand the Toast details to restore the name or prices or unlink the source. **Source missing** keeps the row for review.
- Select a row to edit its label, subtitle, image reference, inclusion and New flag. Food boards also support descriptions and up to three prices. Choose fixed portion, linear tiered, volume bundling or custom text. Type 695 for $6.95 in numeric fields. **+ Item** starts a new custom item marked New with inclusion off. A dropped Toast choice starts included. **Done** commits to the local draft. **Cancel** discards that dialog.
- **Layout** controls main title, portrait, presentation, descriptions and column count, or box subtitle, priority and presentation settings. Lower priority numbers appear first.

### Compare edits

An `*edited` marker beside a field updates while you type. Linked labels, descriptions and prices are compared with the current Toast values, including changes that already existed in the workbook. **Compare Toast description** shows the original copy. The Toast section lets you reuse the source name, description or prices. Each differing tier is highlighted separately. A box that originally hides prices stays unmarked while its prices are blank. Presentation fields such as New, image, subtitle and visibility use the original board row as their reference.

The item list highlights edited prices and shows the source amounts. Use the price count above the list to jump through those items. The sample below the editor shows the included list in plain type. Scroll to inspect long lists or select **Expand**. **Drinks & Deals** shows the shared drinks list. **Drinks** under Submenus has its packing controls.

### Inspect spacing

Each submenu has a static sample below the editor. Select its host board when more than one uses it. An unplaced box previews by itself at full footer width. The row count and font size estimate fit using neutral type at the target panel dimensions. The TV font may wrap differently.

- **Best fit** uses the shared measured-width packer, which can change display order. The editor list keeps its original sequence.
- **My order** chooses line breaks between consecutive items without sorting the lines. **Columns** chooses a grid that fits the available space. Alignment applies to all three modes.
- **List preview** shows one list or all four together. Choose up to three footer boxes on each food board. Samples use draft text without loading TV pages, themes, photos or slideshows.
- **Undo** reverses changes in this session. **Reload** reads Toast and the active workbook again and restores the local draft. **Reset** restores the last loaded inventories, layout, suggested links and announcement slides.

Drafts stay in the local web view or browser profile, per origin, restaurant, menu selection and workbook. These stores are separate. Source links preserve display choices when Toast changes. Confirm price edits in the draft. No draft writes go to Sheets, Toast or deployment.

**Menu Watch** is a ticket surface and extra scope in native Dash. The native ticket bridge reads the registry in this checkout even if the standalone Listener uses a different repository.

### Override an image

Open a draft item and choose **Upload image**. Select a PNG, JPEG or WebP up to 20 MB. Adjust size and position in the sample. **Cancel** abandons the edit. **Discard upload** drops the selected file while you continue editing.

**Done** creates a uniquely named `.menuimg` package in the matching inventory folder under `food-pics/`, including the source, framing settings and display image. It also creates the standard WebP and thumbnail files. Only the local draft references the new photo. Existing photos stay intact. Undo and Reset change the draft and leave saved files on disk.

## Connect online ordering

OliToki.com sends orders to Toast. Ask the account administrator for read-only Menus API access, client ID, client secret and the restaurant GUID. A staff password is unnecessary. Use the production Toast integration only.

Open **Menu Watch → Toast setup**, enter the three values and select **Test connection & load menus**. Choose the matching online menus and click **Save connection**. The app saves an unencrypted, owner-only configuration file on this Mac. Leave the secret blank when editing to reuse it.

### Manual setup (optional)

Create ~/.toki-dash/config.json on the Mac, outside Dropbox and the repository. Restrict the directory to your account (mode 700) and the file to mode 600. Never put credentials in a ticket, a chat or a browser form.

```json
{
  "clientId": "replace locally",
  "clientSecret": "replace locally",
  "restaurantGuid": "replace locally",
  "menuGuids": [],
  "notify": false
}
```

From this checkout run `python3 scripts/toki_dash.py` to list menu names and GUIDs. Put only the online menus that correspond to the boards in menuGuids as quoted strings. Empty selection disables monitoring. The server checks configuration every minute until connected, then polls every 15 minutes while the Mac is awake. The board source is the workbook selected in Menu Settings, which may be Alpha. Check the selection before acting.

## Notifications

The first successful check for each restaurant and menu selection sets a quiet baseline. Later checks report new Toast items, new options and price changes. Editing board text, hiding items or keeping a custom price does not generate an alert. Failed checks retain the previous baseline.

Open **Menu Watch → Notifications** to filter alerts, check immediately or mark one or all as read. **Find in editor** refreshes the Toast catalog and searches for the item. Decide what to change in Build & preview. The home count tracks unread alerts. Local Dash keeps the latest 500 alerts and their read status in `~/.toki-dash/watch-*.json`.

Enable Mac banners in the panel if desired. They use the Suite notification bridge and require notification permission. The config file’s `notify` value is the default until changed in the panel. For optional phone push, add an `ntfyTopic` string to the JSON. Generate a private topic with `openssl rand -hex 24` and subscribe to that exact topic in the ntfy app on ntfy.sh. Anyone with that topic can read or send messages. Only the count goes to the external service. Remove ntfyTopic to disable phone push.

## Ticket model and effort

Choose **Model & effort** on a new ticket, draft or latest feedback. Codex (default) inherits the Mac’s settings. Pick Codex · High or Extra high to spend more reasoning time on a difficult pass. The choice stays with that ticket until you change it. Grok (auto) uses Listener’s keyword rules. You can also pin a specific Grok model.

Listener checks the local Codex plan and configured model through the CLI app server. It caches disabled labels for five minutes. Plus excludes Ultra. If access cannot be checked, High and above are disabled. An existing queued override that becomes unavailable falls back to the Mac default. Grok access is independent.

The native bridge and browser forms share the vault Listener implementation. The corresponding changes are recorded in `scripts/listener-effort.patch`.

## ChatGPT usage limits

When Listener detects a Codex usage limit, Tickets shows a warning and the next retry time. Interrupted background tickets stay In queue with their report and feedback. Interactive tickets can stay In progress while paused. Leave Listener and the relevant queue enabled. Every 15 minutes Listener can try one eligible Codex ticket. A completed retry releases the queue. Use **Retry now** after adding credits to allow an earlier attempt. Grok queues continue normally.

Retries start a fresh run against the existing ticket and working files. Review any partial edits during QA. The warning reflects a detected failure, not a live balance. Runs started before this guard was installed lack background error capture. The vault engine change is recorded in scripts/listener-credit.patch for restoring an older Listener installation. Apply it only once to Listener/listener.py.

### Recovering a stuck ticket

Use the refresh arrow in Tickets to check all in-progress background runs, or the arrow inside one ticket to check only that ticket. Manual refresh can return an interrupted Codex run with no pass to In queue after 30 seconds from exit, or two minutes from launch if the session disappeared without an exit status. Listener still controls launch timing, including the credit cooldown. Use Retry now to shorten that cooldown.

If a credit failure occurs after the requested pass was written, Listener can move the response to Ready for review and unlock feedback automatically. The vault change is in scripts/listener-credit-seal.patch, applied after scripts/listener-credit.patch.
