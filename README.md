# Note Lock (Casual Privacy)

A client-side password screen for casual privacy with optional navigation and search/feed filtering; not encryption or secure access control.

![Note Lock (Casual Privacy) in a Digital Garden](screenshot.png)

## What Note Lock Does (and Does Not) Hide

Note Lock is a **client-side password screen** for casual privacy, not encryption or server-side access control.

**Protected in normal browsing:**

- **Page display:** Hides the note body, table of contents, and reading controls before first paint, even with slow connections or JavaScript disabled (JavaScript is required to unlock).
- **Hover previews:** Replaces Digital Garden link previews for locked notes (including heading links) with a generic "Locked note" tooltip.
- **Search and RSS/Atom feeds:** Excludes locked notes from `searchIndex.json` and `feed.xml` by default.
- **Printing:** Blocks browser `Ctrl+P` / `Cmd+P` printing until the note is unlocked.

**Still exposed (important limits):**

- **Unencrypted HTML source:** The note's full text, `<title>`, embeds, and attachments remain in the published HTML and static files. Anyone using View Source, `curl`, or DevTools can read them without the password.
- **Locked URL list in page source:** Every page on your site includes a list of all locked note paths (no passwords) so hover previews can be blocked without fetching those pages. Search and RSS exclusion does not hide a locked note's URL path from someone inspecting page source.
- **Links and file browser:** Wikilinks in public notes and entries in the file tree sidebar (if enabled) remain visible.
- **Passwords in source and offline guessing:** Configured passwords live in your site's plugin settings and source repository, and visitors receive a PBKDF2 verifier in HTML that can be guessed offline. Keep your garden source repository private and never reuse a sensitive password.
- **HTTPS required to unlock:** Password checking uses browser Web Crypto, which requires `https://` (or `http://localhost` for local testing). Plain `http://` LAN previews or `file://` URLs will show a browser requirement error.

## Installation

### In Obsidian (recommended)

1. Open **Settings > Digital Garden > Plugins > Manage plugins > Browse & install**.
2. Use **Install from GitHub** with `koltensaccount/garden-plugin-note-lock` (until listed in the community gallery).
3. Save settings and let your site rebuild.

Requires the Obsidian Digital Garden plugin and a garden template that supports Digital Garden plugins. Installation copies only the plugin files and requires no extra dependencies on your garden.

### Local or manual garden install

Clone this repository and copy the plugin files into your garden while preserving existing settings:

```bash
npm run install:garden -- /path/to/your-garden
```

## Usage

The simplest workflow needs no paths or JSON:

1. Set **Shared password for selected notes** in the Digital Garden plugin manager. Leave the advanced URL setting as `{}`.
2. In each Obsidian note you want to lock, add a property named `lock`, change its type to **Checkbox**, and check it.
3. Publish the note and let the site rebuild. Uncheck `lock` and republish to remove the lock.

Equivalent note frontmatter:

```yaml
lock: true
```

The `lock` property must be a true **Checkbox** (`lock: true` in YAML), not text like `lock: "true"`. Setting a shared password alone never locks any notes, including your homepage.

If you check `lock` on a note without setting a shared password (or a per-note password for that path), visitors see a **Lock needs setup** screen with navigation hidden instead of a broken password box.

### Different passwords for specific notes (optional)

To give certain notes their own password, enter a JSON object in **Different passwords by URL** mapping exact root-relative published paths to passphrases:

```json
{
  "/private-note/": "different passphrase",
  "/": "homepage passphrase"
}
```

- Copy the path directly from your browser address bar (no domain name, query string, `#fragment`, or `..`).
- Only an exact `"/"` locks the homepage.
- Invalid JSON or invalid paths are ignored with a build warning rather than locking your entire site. Because invalid JSON rules leave a note unlocked, also check `lock` in the note if you want misconfigured notes to stay hidden behind a **Lock needs setup** screen.

## Settings

Configure these options in **Settings > Digital Garden > Plugins > Manage plugins > Note Lock**:

| Setting | Key | Default | What it does |
| --- | --- | --- | --- |
| Shared password for selected notes | `defaultPassword` | `""` | Password used for any note with `lock` checked (unless overridden by URL). |
| Different passwords by URL (advanced, optional) | `notePasswords` | `"{}"` | Optional JSON map of exact published paths to per-note passphrases. |
| Show file browser while locked | `showFileBrowser` | `false` | Keeps the file tree and navbar clickable while locked so visitors can leave a locked homepage. Search, page-panel, and print buttons stay hidden. |
| Exclude locked notes from search | `excludeLockedFromSearch` | `true` | Removes locked notes from `searchIndex.json`. |
| Exclude locked notes from RSS | `excludeLockedFromFeed` | `true` | Removes locked notes from the site's RSS/Atom feed (`feed.xml`). |

## How Unlocking Works

When a visitor enters the right password, their browser remembers that note as unlocked in `localStorage` without saving the typed password. Reloading the page or rebuilding your site with the same password keeps the note open; changing that note's password automatically requires visitors to enter the new password once the updated page loads. Unlocking one shared-password note does not unlock other notes, and notes with custom passwords stay independent. Clearing site storage or using private browsing resets remembered unlocks, and anyone sharing the same browser profile can view already-unlocked notes.

## Compatibility and Accessibility

- **Works with Digital Garden themes and navigation:** Uses your theme colors with light and dark fallbacks and keeps the file browser and top navbar usable when **Show file browser while locked** is enabled (search, page-panel, and print buttons stay hidden until unlock).
- **Hover previews stay blocked:** Hovering internal links or backlinks to a locked note (including links to specific headings like `[[Note#Section]]` or cached previews) shows a generic "Locked note" notice instead of revealing content. Clicking the link still opens the password screen. Hover previews for locked notes remain blocked even after you unlock that note in a tab.
- **Keyboard and screen-reader friendly:** Automatically focuses the password field, includes a show/hide password toggle, announces wrong passwords in a live status region, keeps `Escape` from dismissing the lock screen, scrolls cleanly around mobile keyboards, and moves focus into the note upon unlock. Browser `Ctrl+P` / `Cmd+P` printing is blocked while a note is locked.
- **If you lock a previously public note:** Rebuild your full site and reload any already-open browser tabs so search, feeds, and cached hover previews update.

## FAQ

- **Is this real security for sensitive data?** No. Note text remains in the published HTML and static files. Use Note Lock for casual friction (spoilers, rough drafts, private family links), not confidential secrets.
- **Why does unlocking fail with a browser/HTTPS error when previewing locally?** Web Crypto only runs on `https://` or `http://localhost`. If you preview a local build over a LAN IP (`http://192.168...`) or `file://`, switch to `localhost` or HTTPS.
- **What happens if I lock the homepage (`/`)?** Visitors land on the lock screen. Leave **Show file browser while locked** off for a full-page gate, or turn it on so visitors can still open public notes from the sidebar.
- **Can visitors press `Escape` or print a locked note?** No. `Escape` does not dismiss the lock screen, and `Ctrl+P` / `Cmd+P` is blocked until the note is unlocked.

## Development

Node 22+; run `npm ci`, `npm run check`, and `npm test`. Tests use Node's test runner and Playwright with an installed Chrome, Edge, or Playwright Chromium browser (`CHROME_PATH` overrides discovery; CI uses Ubuntu Chrome). Use `npm run install:garden -- /path/to/garden` to install into a local test garden. Upstream integration details are in [VALIDATION.md](VALIDATION.md).

## License

MIT, copyright 2026 koltensaccount.
