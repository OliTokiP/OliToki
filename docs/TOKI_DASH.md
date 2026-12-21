# Toki-Dash

Open **Toki-Dash.app** in this checkout. The native Mac application uses SwiftUI and starts the local server on loopback port 8794 when needed. Keep the app open for monitoring. Leave the bundle next to the scripts folder. The two Start commands also open this app. Rebuild with `scripts/build_dash.sh` on macOS 14 or newer with Swift installed. The typography uses the locally installed Poppins family.

Use the OliToki menu or Command-0 to return home. Tickets is a native SwiftUI workspace. Command-2 opens it. Search open or closed tickets by name or surface. Select a ticket to read the report, review pass history, preview attachments and write feedback. The latest feedback is editable when Listener has an available slot. Use Save to keep your feedback without queueing it. Save & Queue explicitly sends it to the queue. New tickets start as drafts with Include in Listener off.

The app reads the OliToki Menu iCloud vault and uses its installed Listener library in a local Python subprocess. Keep the vault and Listener/listener.py available on the Mac. The existing Markdown files remain authoritative, including when the Listener server is offline. If the file changes while you edit, copy your edits before reloading. The Mac app opens ticket records directly without a browser or iframe. Menu Manager opens inside Dash with Command-1. Board Wall opens in the browser. Deployment requests require confirmation, including dry runs. The browser portal remains available for compatibility.

## Live theme and sandbox

Dash reads the active workbook through the same loader as Menu Manager. The rabbit, panels, labels and buttons use Main, Secondary, Highlight and Highlight Special. The last good palette stays visible during reconnects. Command-R requests fresh data.

Open Menu Manager → Theme Sandbox to try a theme on the shared moving preview. Use the Manager back button to discard the preview. Sandbox never updates the workbook or the saved fallback. On the browser version use Menu Settings → Theme Sandbox. The old Beta URL and stored catalog preference no longer select a workbook.

Live Theme, System Settings and inventory forms save only after confirmation. The full style, motion and media tools run in WebKit within Dash to share the board renderer and existing Manager save behavior. Those live tools may auto-save when Confirm Save is off.

## Ticket formatting

Write Markdown and select Preview to see the result. On macOS 15 or later the formatting toolbar applies bold, italic, strikethrough, inline code, links, bullets, checklists and quotes to selected text. Use Attach files to add an image. Saved vault images appear inside reports, passes and feedback. Click a thumbnail for Quick Look. Web links open in your default browser. Remote images are links so reading a ticket does not automatically contact an external host.

## Try a comparison

Choose **Menu Watch → Try sample menu** for an offline review with fictional prices. Practice decisions stay separate from real reviews.

For your own data, choose **Import CSV**. Import a UTF-8 CSV like this one.

```csv
Item,Price
BYO Super Cup,14.95
Example dish,6.99
```

Imports are previews only. They never trigger push alerts. Use Exit preview to leave the preview.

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

From this checkout run `python3 scripts/toki_dash.py` to list menu names and GUIDs. Put only the online menus that correspond to the boards in menuGuids as quoted strings. Empty selection disables comparisons. The server checks configuration every minute until connected, then polls every 15 minutes while the Mac is awake. The board source is the workbook selected in Menu Settings, which may be Alpha. Check the selection before acting.

## Optional alerts

Set notify to true for the existing Suite.app Mac notification bridge (requires the native helper and notification permission). For phone push, add an ntfyTopic string to the JSON. Generate a private random topic with `openssl rand -hex 24` and subscribe to that exact topic in the ntfy app on ntfy.sh. Anyone with that topic can read or send messages. Only the count goes to the external service. Remove ntfyTopic to disable phone push. No notification service is enabled by default.

The first check alerts on existing differences if alerts are enabled. Unchanged differences are suppressed. Changes in the board data can also trigger an alert. Failed checks do not clear the last successful comparison.

## Review

The left column is the current active board price, the right is the Toast base price. This compares names ignoring punctuation, case and spacing, across included items on Bowls, Handhelds, Munchies and Drinks. Duplicate names combine prices. Different names can mean a rename. Size pricing, bundles, modifiers, schedules and online visibility overrides need human verification. A missing price requires review. Board-only items and removals are outside this check.

Select a proposed action per difference. Selections persist locally in the app or browser you used for identical differences. Download the Markdown checklist and share it with your agent for review. A selection does not modify Toast, create a ticket, write to Sheets or deploy anything.

## Ticket model and effort

Choose **Model & effort** on a new ticket, draft or latest feedback. Codex (default) inherits the Mac’s settings. Pick Codex · High or Extra high to spend more reasoning time on a difficult pass. The choice stays with that ticket until you change it. Grok (auto) uses Listener’s keyword rules. You can also pin a specific Grok model.

Listener checks the local Codex plan and configured model through the CLI app server. It caches disabled labels for five minutes. Plus excludes Ultra. If access cannot be checked, High and above are disabled. An existing queued override that becomes unavailable falls back to the Mac default. Grok access is independent.

The native bridge and browser forms share the vault Listener implementation. The corresponding changes are recorded in `scripts/listener-effort.patch`.

## ChatGPT usage limits

When Listener detects a Codex usage limit, Tickets shows a warning and the next retry time. Interrupted background tickets stay In queue with their report and feedback. Interactive tickets can stay In progress while paused. Leave Listener and the relevant queue enabled. Every 15 minutes Listener can try one eligible Codex ticket. A completed retry releases the queue. Use **Retry now** after adding credits to allow an earlier attempt. Grok queues continue normally.

Retries start a fresh run against the existing ticket and working files. Review any partial edits during QA. The warning reflects a detected failure, not a live balance. Runs started before this guard was installed lack background error capture. The vault engine change is recorded in scripts/listener-credit.patch for restoring an older Listener installation. Apply it only once to Listener/listener.py.
