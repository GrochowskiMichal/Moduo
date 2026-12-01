# Command bar research: how other apps do find, act and create

Round 1, 2026-11-29. The app table is **from recall of the apps' shortcut sheets, not re-checked this round**;
re-verify any row before a spec cites it. Feasibility claims that need a spike are marked **unverified**.

## What each app teaches

| App | Find | Act | Create | Module or place switch | Lesson for Moduo |
|---|---|---|---|---|---|
| **Linear** | `/` opens search; ⌘K also searches | ⌘K is the command menu, scoped to the selected issue(s) first | `C` new issue (modal with team picker), ⌘↵ submits, "create more" toggle | `G` then a letter (`G I` inbox, `G M` my issues) | ⌘K is about the thing you're on. Create is a single key with the destination picked inside the modal. |
| **Raycast** | One root search mixes apps, commands, files, quicklinks | ⌘K on any result opens its **action panel**; ↵ runs the first action | Commands that create (new note, new reminder) are ordinary results | Tab into an extension ("gh" Tab) narrows the root search to it | Scope is a token in the bar, not a separate window. Actions hang off a result. Every command can carry its own hotkey and alias. |
| **Superhuman** | `/` search | ⌘K command palette that shows each command's key, so it teaches the keyboard | `C` compose | `G` chords (`G I`, `G S`) | The palette is the shortcut tutor: every row shows its key. |
| **Arc** | ⌘T command bar = new tab, search, commands in one box | Same bar | ⌘T | ⌃1–9 switch Spaces, ⌘1–9 pinned tabs | One bar for "go, find, open"; numbers go by position. |
| **Notion** | ⌘P / ⌘K search with recents | Slash menu inside a page | ⌘N new page | Sidebar only | Recents first on an empty query. ⌘N creates where you are. |
| **Things 3** | ⌘F, plus "type travel" (start typing anywhere to jump to a list) | Per-item keys, no command palette | ⌘N new to-do here; **Quick Entry** is a system-wide hotkey (⌃Space) that works with Things in the background, "with Autofill" grabs the frontmost app's link | ⌘1 Inbox … ⌘6 Logbook (fixed per list) | Quick capture's real job is **from outside the app**. Inside the app, ⌘N here is enough. |
| **VS Code** | ⌘P files | ⌘⇧P commands; one widget, the **prefix** picks the mode: `>` commands, `@` symbols, `:` line, `?` help | ⌘N new file | ⌘1–9 editor groups | A typed prefix switches the bar's mode without a new shortcut. Keybinding model below. |
| **Slack** | ⌘G search | — | ⌘N compose new message (pick the recipient inside) | ⌘K (and the older ⌘T) "jump to" a conversation | ⌘K as a **switcher** works when the nouns are few and named. |
| **macOS** | Spotlight ⌘Space | — | ⌘N new document/window of the app | ⌘` next window of the app (system shortcut), ⌘Tab apps | ⌘N means "new thing of this app, here". ⌘` is the system's. |

## Keybinding model worth copying (VS Code)

- Defaults ship in code. The user file is a **list of overrides**: `{ key, command, when, args }`.
  A `-command` entry removes a default. Nothing the user didn't touch is stored, so new defaults
  reach everyone.
- Every binding has a **context** (`when`): the same key means different things in different places,
  and the editor shows conflicts with "Show same keybindings".
- **Chords** are two key presses (`⌘K ⌘S`). VS Code waits for the second press, so its ⌘K does
  nothing on its own. Moduo's grammar should not wait: the bar opens at once on ⌘K and the number
  narrows it while it's open (the capture shell already works this way with ⌘1–7).
- The Keyboard Shortcuts editor: search by name or by **recording the keys**; a Source column
  (Default, User); reset per row; a conflict count per row.

## Feasibility

1. **⌘1–9 on the web.** Chrome and Safari keep ⌘1–8/⌘9 for tab switching; the page gets the event
   late or not at all, and `preventDefault` does not reliably stop the tab switch (reports conflict;
   **unverified** on current Chrome, needs a 10-minute spike). The registry already accepts this on
   web ("Tauri-first"). The desktop app has no browser chrome, so ⌘1–9 are free there.
2. **⌘` and ⌘~ (⌘⇧`) on macOS.** ⌘` is the system's "Move focus to next window" (System Settings →
   Keyboard Shortcuts). Third-party apps report they can't take it over (1Password). In a browser it
   cycles browser windows. On ISO Mac keyboards (most of Europe) the key left of 1 is `§`, and `` ` ``
   sits next to the left Shift, so "the key before 1" isn't true there; on French AZERTY ⌘` types the
   character. **Unverified for Tauri**; a spike can confirm, but the default can't depend on it.
3. **⌘0.** Browsers use it for "actual size" zoom, and pages can usually `preventDefault` it
   (**unverified**, same spike). In the desktop app it's free unless we add a zoom menu (text size
   lives in Settings). Same position on ANSI and ISO keyboards, and "0 before 1" reads as
   "all / home" in a number grammar.
4. **⌘N on the web.** Browsers keep ⌘N and ⌘⇧N (new window). The registry already maps them to ⌥N
   and ⌥⇧N on the web.
5. **⌥1–9.** Already the right panel's view keys (`panel.view`), so they can't be the web stand-in
   for ⌘1–9.
6. **⌘K** looks free for pages in the major browsers (**unverified**; it works in Moduo's web build today) (Firefox's search-bar key yields to `preventDefault`;
   Slack and Linear use it).

Sources:
- [Electron keyboard shortcuts](https://electronjs.org/docs/latest/tutorial/keyboard-shortcuts)
- [1Password community: ⌘` stays bound](https://www.1password.community/1password-at-home-31/quick-access-opens-with-using-a-default-macos-shortcut-6627)
- [Obsidian forum: ⌘` on French layout](https://forum.obsidian.md/t/in-macos-with-french-keyboard-layout-command-backtick-does-not-switch-between-obsidian-windows/77240)
- [Brave community: ⌘` is a global macOS setting](https://community.brave.com/t/macos-cmd-aka-cmd-is-a-global-os-setting-that-cycles-open-browser-windows-it-works-fine-on-firefox-and-chrome-on-brave-it-seems-to-switch-between-recently-used-tabs-or-even-urls-in-the-same-tab/505711/2)
- [Overriding browser shortcuts in React (Ctrl+1 reserved)](https://dev.to/lico/react-overriding-browsers-keyboard-shortcuts-19bf)
- [Lea Verou: on web apps and their keyboard shortcuts](https://lea.verou.me/2011/12/on-web-apps-and-their-keyboard-shortcuts/)

## System-wide keys (checked 2026-12-01)

- Rectangle's defaults use ⌃⌥ with U, I, J, K (quarters), D, F, G, E, T (thirds), C (centre), Return, Backspace, = and − (third-party lists, consistent with each other: [pie-menu](https://www.pie-menu.com/shortcuts/rectangle), [Rectangle README](https://raw.githubusercontent.com/rxhanson/Rectangle/main/README.md)).
- Things: Quick Entry ⌃Space, Quick Entry with Autofill ⌃⌥Space ([Cultured Code](https://culturedcode.com/things/support/articles/2249437/)).
- OmniFocus: Quick Entry ⌃⌥Space by default ([Omni Group](https://support.omnigroup.com/documentation/omnifocus/mac/4.3.1/en/capture-methods)).
- Superhuman: H is Remind me (snooze) ([Superhuman help](https://help.superhuman.com/hc/en-us/articles/43822934607251-Remind-Me)).
