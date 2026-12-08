# System-wide launchers: competition and inspiration for the Moduo bar

Research lane: system-wide launchers (Spotlight, Raycast, Alfred, LaunchBar, smaller Mac launchers,
PowerToys Command Palette, Flow Launcher, Linux launchers). Written 2026-12-08 from primary sources
where possible (Apple Support and Developer, Raycast manual, developer docs and changelog, Alfred help
and changelog, Objective Development help, Microsoft Learn, MacStories). Anything that rests only on
third-party roundups or that I could not open is marked **(unverified)**.

Context for the reader: Moduo's proposed grammar is ⌘K (search/act) and ⌘N (create), then ⌘<digit>
picks the module (⌘1 everything/Home … ⌘7 Chat), and the bar searches the current module first.
A native macOS app (Rust/GPUI) may later add system-wide keys.

---

## 0. The five findings that matter most for Moduo

1. **⌘digit has two rival meanings in launchers.** Spotlight (macOS 26 and 27) uses ⌘1–⌘4 to
   *switch category*: Applications, Files, Actions, Clipboard. Alfred uses ⌘1–⌘9 to *act on the Nth
   result*; PowerToys Command Palette uses Alt+1–9 the same way; Raycast uses ⌘1–⌘9 to jump between AI
   chats. Moduo's "⌘digit picks the module" matches Spotlight's model, the one most Mac users will meet
   first, but note Spotlight's ⌘1 is "Applications", not "everything". No launcher found uses ⌘digit for
   "back to everything"; Spotlight's way back to the unscoped view is simply clearing or pressing the
   active category again (behaviour of re-pressing is **unverified**).
2. **⌘K already means "actions on the selected result" in the most-copied launcher.** Raycast opens its
   Action Panel with ⌘K (Ctrl K on Windows); Command Palette uses Ctrl+K for a result's context menu.
   Moduo uses ⌘K to *open* the bar, so it needs another key for "more actions on this result"
   (Raycast's pattern: Enter = primary, ⌘Enter = secondary, ⌥Enter = tertiary, ⌘K = the full list).
3. **Tab is contested.** Spotlight: app name + Tab scopes the search into that app. Raycast: Tab in root
   search sends the query to Quick AI. LaunchBar: Tab is "Send To". Alfred and Flow: Tab autocompletes.
   Spotlight's "type a scope, press Tab" is the nearest precedent for Moduo's "search here" scoping.
4. **Create-from-launcher is now an OS feature on the Mac.** Spotlight's Actions tab runs App Intents
   with parameters filled inline (send message, create event, add reminder), and quick keys (aliases up
   to 12 letters/digits, no modifier) launch them. Apple's own guidance is the pattern to copy: a
   background *create* intent that returns a foreground *open* intent, so the user creates in place and
   can optionally jump in. Raycast productivity extensions all ship search + create; Things' Quick Add
   parses natural language (AI optional).
5. **The system-wide hotkey space is crowded.** ⌘Space (Spotlight; Raycast if it replaces Spotlight;
   LaunchBar), ⌥Space (Alfred; Raycast's common default; Flow Launcher on Windows), ⌥⌘Space (Finder
   search), ⇧⌘Space (Visual Intelligence in macOS 27), ⌥⌘\ (Alfred Universal Actions), Win+Alt+Space
   (Command Palette). A native Moduo should ship global keys off by default or offer Raycast-style
   conflict detection, and should expose itself to Spotlight and Raycast rather than fight them.

---

## 1. macOS Spotlight (macOS 26 Tahoe, macOS 27 Golden Gate)

**Status.** macOS 26 Tahoe (2025) rebuilt Spotlight; macOS 27 "Golden Gate" was announced at WWDC on
8 June 2026 and shipped in September 2026 (MacRumors). Apple's macOS 27 Mac User Guide still lists the
same Spotlight shortcuts as 26, so the four-category model survives into 27.

**Ways in.** ⌘Space opens Spotlight; ⌥⌘Space opens a Finder search window. In macOS 27 ⌘Space opens a
"Search or Ask" bar that also hosts conversations with the new Siri ("Siri AI"), which can be switched
to ChatGPT via a right-click "Ask…" option (MacRumors). ⇧⌘Space opens Visual Intelligence on the Mac
in 27 (MacRumors, 50-features list).

**Scoping model (verified in Apple's guide for both 26 and 27).**
- ⌘1 Applications, ⌘2 Files, ⌘3 Actions, ⌘4 Clipboard. Four icons also appear to the right of the bar
  when the pointer moves (MacRumors how-to).
- Type an app's name, press **Tab**: results come only from that app (Mail, Notes, Preview…). MacStories
  also uses it for websites: type "YouTube", Tab, search the site.
- **/** opens filters; in Files, "/pdf" limits to PDFs, and slash filters exist for screenshots, the
  clipboard, cloud providers and image/video types (MacStories).
- A dynamic filter row under the field offers context chips (the current app's menu items, the
  clipboard, relevant apps; Screenshots, System Settings, Folders).
- Up Arrow recalls previous searches.

**Actions and create.** The Actions tab is built on App Intents: suggested actions first (they adapt to
use), then an alphabetical list grouped by app, system and third-party (MacStories). Parameters are
filled inline: to send a message you type the text, press Tab, type the recipient, pick the contact,
press Enter (MacRumors). Built-in examples include sending email or messages, reminders, timers,
Calendar events, FaceTime calls, moving files, Maps directions and running Shortcuts (Computerworld).

**Quick keys.** User-assigned aliases (letters/digits, up to 12, no modifier) for apps, actions,
shortcuts and other indexed items, e.g. "sm" for Send Message. Reset in System Settings → Spotlight.
MacStories calls them aliases precisely because they need no modifier.

**Other content.** Menu items of the frontmost app (Computerworld notes not every app will support
it), open windows and tabs, third-party cloud files (Dropbox, Google Drive, OneDrive), podcasts, text in
screenshots. The Apps view is a filterable grid that replaced Launchpad. Clipboard history: text,
links, images, files; 8 hours by default, and from macOS 26.1 configurable to 30 minutes, 8 hours or 7
days, or off (MacRumors). In 27, Apple says the search index behind Spotlight, Photos and Mail was
rebuilt so new content becomes searchable almost at once (Fenn, secondary; **unverified** against
Apple).

**Ranking.** Learns from use: MacStories types "N" and gets Numbers first. Suggestions also follow time
of day and recent activity (Computerworld). No published latency figures; MacStories found it fast on
an M1 Max, slower briefly while re-indexing after OS updates.

**How third-party apps get in (the part Moduo must act on).** From WWDC25 session 260 "Develop for
Shortcuts and Spotlight with App Intents":
- Any App Intent shows in Spotlight on Mac if its **parameter summary** includes every required
  parameter without a default (no required params: the title is enough), it is not hidden
  (`isDiscoverable = false` or assistant-only hides it), and it has a `perform`.
- Help users fill parameters: **suggested entities** (e.g. today's events, not all events),
  **all entities** for small lists, the **on-screen entity** via `NSUserActivity`'s app-entity id, and
  **PredictableIntent** so Spotlight can suggest it from usage.
- Typed search over entities via **EntityStringQuery** or **IndexedEntity** (WWDC24: index app
  entities into `CSSearchableIndex`, i.e. Core Spotlight).
- **Background vs foreground:** "Create Event" runs in the background and returns "Open Event" as its
  opens-intent, so people create quickly and can then jump into the app.
- WWDC26 adds **App Schemas**: entity schemas feed the Spotlight *semantic* index so Siri can find app
  content with attribution; intent schemas (categories include task management and communication) let
  people act on it without the app defining phrases; a View Annotations API maps views to entities for
  on-screen context; an App Intents Testing framework checks the Siri, Shortcuts and Spotlight paths.
  Apple also notes indexing cannot surface content the user has never seen or used. (Apple Developer,
  WWDC26 Apple Intelligence guide and sessions 240/345.)

**Design.** Tahoe's Spotlight is a single bar that grows into results, with category icons revealed on
pointer movement; reviewers call it a visual overhaul. Specific Liquid Glass treatment and the
"compact bar that expands" behaviour are **unverified** from a primary source in this pass. Natural
language input and web results in 26 are **unverified**; in 27 natural language goes through Siri AI.

**Praise and criticism.** MacStories: "fantastic", and the reviewer moved off third-party launchers.
AppleInsider's final Tahoe review listed Actions and Quick Keys among the features that could make users
radically more productive, with a mixed verdict overall. Criticism: the short clipboard window (8 hours
at launch; 9to5Mac and Office Watch found it thin next to dedicated managers and Windows' Win+V);
Spotlight can't change system settings; some apps won't support menu search (Computerworld); temporary
slowness while indexing.

---

## 2. Raycast (macOS and Windows)

**Status and price.** Raycast 2.0 left beta on 25 August 2026, replacing v1, with the extension API on
the new desktop app for macOS and Windows (Raycast changelog and developer changelog). Windows public
beta began November 2025 (Wikipedia); Windows GA in August 2026 is reported by third parties
**(unverified date)**. Releases are weekly-ish: v2.15 on 3 Dec 2026. Pricing (raycast.com/pricing):
Free; Pro $10/mo ($96/yr) with 500 AI credits; Plus $20/mo; Max $50/mo. Teams: Free, Pro $15, Plus $25,
Max $65 per user per month, Enterprise custom. Free keeps 3 months of clipboard history, includes
Notes; Pro adds AI, cloud sync, custom themes, Raycast MCP, BYO key, custom window-management commands.

**Ways in.** Global hotkey: the manual's keyboard-shortcut page says ⌘Space (Mac) and Alt Space
(Windows); other manual pages say ⌥Space on Mac and the Win key on fresh Windows installs, so the
default is inconsistent in Raycast's own docs. Every command can get its own **global hotkey** (combos,
double-tap or single-tap modifiers, left/right-specific modifiers), recorded straight from root search;
conflicts are flagged; v2.14 added **Suggested Hotkeys** for commands you use most, computed locally.
**Deeplinks**: `raycast://extensions/<owner>/<extension>/<command>` with `arguments`, `context`,
`fallbackText`, `launchType=background`; Raycast asks the user to confirm before running one; "Copy
Deeplink" on any command.

**Root search and ranking.** One list mixes apps, commands, files, quicklinks, snippets, calculator,
settings. Ranking order (manual): exact alias, alias prefix, fuzzy title score, subtitle/keywords, then
**frecency**; items you pick for a query rise over time; "Reset Ranking" per command; sensitivity
Low/Medium/High. Empty search shows today's upcoming calendar events at the top. Up/Down at the list
edge cycles search history. **Fallback commands** appear when nothing matches (web search, Quick AI…),
manageable from the action panel since v2.14.

**Scoping model.** Not categories but *commands*: you open a command (e.g. "Search Issues") and get a
new view with its own search field. Views form a **navigation stack**: Esc goes back, ⌘Esc pops to
root, Backspace on an empty field goes back. Inside a command, a **search bar accessory dropdown**
(List.Dropdown, opened with ⌘P) gives a second filter dimension; Clipboard History uses ⌘P to filter by
Text/Images/Files/Links/Emails/Colors. **Aliases** (lowercase letters, digits, spaces; strict prefix
match) jump to a command; alias + space focuses the command's first argument. Shift+Tab goes to the
parent folder in file results. Sections jump with ⌘↑/⌘↓.

**Action panel (the core idea).** Enter = primary action, ⌘Enter = secondary, ⌥Enter = tertiary,
⌘K = all actions for the selected item, filterable by typing; each action shows its shortcut on the
right, which the manual says is how you learn them over time. Configure Command (alias, hotkey) lives in
the same panel. Error toasts can carry a next step (failed Contacts edit offers "Open in Contacts").

**Other built-ins.** Quicklinks (URLs, files, folders, apps, with dynamic placeholders, pinnable,
"prefer existing tabs"); Snippets (keyword auto-expansion in any app, up to 65K characters); file search
(Shift+Tab to parent, recents when empty; v2.8 claims up to 6x faster); clipboard history (event-driven
capture, all formats, ⌘. to pin, password apps excluded by default, OCR on images); window management
and layouts; Raycast Notes (floating notes; images, collapsible headings, unlimited on Free since
v2.10); Calendar (My Schedule, Create Event, join meeting, invitation replies since v2.13); Calculator
(rebuilt in v2.12, claimed 60x faster).

**AI.** Quick AI (Tab from root search, or as a fallback), AI Chat, AI Commands (reusable prompts; can
replace the selection), AI Extensions (extensions expose tools; @-mention them; permission Ask / Auto /
Always). Since 2.x: an agent that plans, uses extensions, runs code (v2.3), extensions can bundle
Agent Skills and declare MCP servers, @-mentionable items from extensions (issues, notes, documents) in
the AI composer (v2.10), Browser Use (v2.14), and **Raycast MCP** (v2.13): a local MCP server that lets
Claude, Codex or Cursor use Raycast, including Quicklinks, Snippets and the Store.

**Performance claims.** v2.9 root search "50% faster"; v2.8 file search up to 6x faster; v2.12
calculator 60x faster, 65% less memory. No absolute latency numbers published.

**Productivity extensions (what Moduo competes with or should ship).** All are open source in the
raycast/extensions repo, mostly community-maintained:
- **Linear** (14 commands): Create Issue (templates), Create Issue for Myself, Search Issues, My Issues,
  Active Cycle, Search Projects/Views/Documents, Create Project, Notifications + menu-bar unread, Quick
  Add Comment, Favorites; AI tools for most entities and @-mentions of issues/projects/users.
- **Todoist** (11): My Tasks, Search (tasks, projects, labels, comments), Create Task (form, with NLP
  per its changelog), Quick Add Task, Create Project, Menu Bar Tasks, filters; an AI create-task tool.
  Listed under Doist but states it is not made or supported by Doist.
- **Notion** (6): Search Notion, Create Database Page, Quick Capture, Add Note (to a daily page), Add
  Text to Page, connection management; AI mentions of pages.
- **Things** (12, by Loris Guignard): per-list views, Add To-Do, Add Project, Quick Find, **Quick Add
  To-Do from natural language** (with Raycast AI it picks deadline, list, tags; without AI it still
  parses deadlines and "#list"), Today in the menu bar, tag management.
- Calendar: Raycast's built-in Create Event is a form; natural-language event creation comes from
  third-party extensions (Quick Event, BusyCal, Google Calendar Quick Add) or `@calendar` in AI Chat.

Pattern: every serious productivity extension ships **search, my-items views, a create form, a
one-line quick-add, a menu-bar view, and AI tools**. Raycast-compatible clones (SuperCmd; Tinycast **unverified**)
run these extensions unmodified, so one Moduo Raycast extension reaches several launchers.

---

## 3. Alfred (now Alfred 6, not 5)

**Status.** The brief asked about Alfred 5; **Alfred 6.0 shipped on 18 November 2026** (6.0.5 on 3 Dec
2026). Headline: an "Alfred UI" toolkit for building native interfaces from JSON (buttons, fields,
markdown, data views, web views, even separate Dock apps), refreshed preferences with Light Mode and
Liquid Glass elements, rebuilt contacts search (diacritics, phonetic, CJK, any word order), typed query
history under the `!` keyword, fallback searches opened to free users, macOS 12+ minimum. The 6.0
changelog mentions no AI features; third-party roundups mention an AI feature using your own API key
**(unverified)**.

**Price.** Powerpack £40 single licence (v6) or £70 Mega Supporter (lifetime upgrades); older licences
upgrade at a discount (alfredapp.com/powerpack). Core launching and file search are free.

**Ways in and keys (Alfred cheatsheet).** ⌥Space shows Alfred. **⌘1–⌘9 act on the result at that
position.** ⌘O open, ⌘↩ reveal in Finder, ⇧ or ⌘Y Quick Look, Esc back out of a stacked view, ⌘Esc hide.
**Universal Actions** ⌥⌘\ on any selection (text, URL, files) anywhere in macOS, or → on a result
inside Alfred; 60+ built-in actions filtered by type, more via workflows. ⌥⌘C clipboard viewer
(Powerpack), "snip" for snippets.

**Scoping.** Keywords: `open`/`find`/`in` for files (`open` and `find` documented), `~` and `/` start
file navigation (⌘↓ browse, ⌫ up, ⇥ autocomplete, a File Buffer collects several files to act on at
once). Workflows add keyword triggers, hotkeys, Script Filters.

**Create model.** Through workflows (shell, AppleScript, JSON Script Filters) and Universal Actions;
no OS-level App Intents layer. Fuzzy matching: capitals ("gc" for Google Chrome) or full fuzzy from any
word boundary. Fallback searches (Google, Wikipedia, Amazon by default). Ranking learns from use (an
Alfred help article on result sorting exists; details **unverified**).

---

## 4. LaunchBar 6 (Objective Development)

**Keys and concepts (LaunchBar help).** ⌘Space activates. **Abbreviation search**: type "GB" for
GarageBand. **Adaptive learning**: pick a lower-ranked result and LaunchBar registers your preference
for that abbreviation; type a longer abbreviation and each time you open the item it needs a shorter
one; ⌥⌘A assigns one explicitly; scores combine where letters match with past usage. **Browsing**: a
right triangle means sub-items (folder contents, an app's recent documents, an album's songs); → enters
them. **Sub-search**: select a collection (category, index rule, folder) and search inside it, which
also trains short abbreviations; the exact trigger key was not stated on the help page **(unverified)**.
**Send To**: Tab sends the selected item to a target (app, action, contact, folder, search template).
**Instant Send**: *hold* ⌘Space (or a modifier tap) to send the current selection from any app into
LaunchBar, then type an abbreviation for the target; holding the last letter opens it at once (e.g.
hold ⌘Space, then M, attaches selected files to a Mail message).

**Latest and price.** 6.24 (TidBITS). Price about $35 per TidBITS listing **(unverified on vendor
site)**; free to use with occasional reminders after a 30-day trial (vendor).

LaunchBar is the clearest example of *verb-object* grammar (select a thing, then send it to an action)
and of learning that rewards short abbreviations.

---

## 5. Smaller and newer Mac launchers (2025–2026)

- **Sol** (ospfranco, MIT, Homebrew): minimal, native, fast; app search, custom shortcuts, translate,
  emoji. Plugin system only planned. No AI.
- **Monarch**: "command center" for apps, files, clipboard, notes, bookmarks with its own index (works
  when Spotlight doesn't). Still 0.9.x; sold via Setapp (subscription) and reportedly as a $20–30
  one-time licence **(price unverified)**. Users compare it below Raycast.
- **Kunkun** (kunkunsh): open-source, cross-platform (Tauri + SvelteKit); JS extensions with React/Vue/
  Svelte UIs; extensions declare permissions shown before install, run sandboxed. Early stage.
- **SuperCmd** (MIT, Electron + React): ships an `@raycast/api` compatibility shim so Raycast
  extensions run unmodified; imports Raycast backups. **Tinycast** (AGPL) reportedly does the same
  **(unverified)**.

---

## 6. Windows

**PowerToys Command Palette** (Microsoft Learn, updated Oct 2026). Win+Alt+Space by default
(rebindable; can also take the Copilot key). Optional **compact search box** that expands when results
or nested pages need room, with a **quick access shelf** of pinned and recent commands. Prefixes:
`>` run command, `??` web search, `=` calculator, `$` Windows Settings, `file ` for files; built-ins for
window switching, clipboard history, WinGet, services, registry, Remote Desktop, performance metrics.
Home page shows pinned commands (right-click → Pin to Home) and recents. **Alt+1–9 runs the Nth visible
result**, Alt+Shift+1–9 selects it; Ctrl+Enter secondary command; **Ctrl+K opens the context menu**;
Ctrl+Shift+Enter run as admin. Bookmarks accept `{query}` placeholders prompted inline. A **Dock**
(v0.98, March 2026) pins commands to a screen edge, per monitor since v0.100. Extensions are standalone
.NET apps in their own process, talking over a WinRT API via an out-of-process COM server, registered by
app manifest, installed from a built-in Extension Gallery (v0.100); they provide top-level commands,
fallback commands, context-menu items and List, Detail, Form, Markdown and Grid pages. That Command
Palette succeeds PowerToys Run is widely reported; Microsoft's page cross-references Run's calculator
but I did not find an explicit deprecation **(unverified)**.

**Flow Launcher** (free, open source; 2.1.4, Sep 2026). Alt+Space default. Plugins in C#, F#, Python,
JS, TS with **action keywords** (system plugins use `*`, rebindable per plugin; dedicated keywords keep
noise out of global results). Files via Everything or Windows Search. Context menu with → or right-click
(Shift+Enter in developer docs); Ctrl+Enter opens containing folder; Tab autocompletes.

## 7. Linux, briefly

**KRunner** (KDE Plasma 6): Alt+Space/Alt+F2, plugin "runners", ongoing 2026 discussion about optional
trigger words per plugin. **Albert** (C++/Qt, desktop-agnostic, extensible). **Ulauncher v6**: Python
extensions, mostly backwards compatible with v5, extension API still settling. None adds a create model
beyond plugin-defined commands. (Brief; current versions **unverified**.)

---

## 8. Cross-cutting comparison

**Ways in.** One global summon key everywhere; Raycast and Alfred add per-command global hotkeys;
LaunchBar overloads its key (tap = open, hold = Instant Send); Spotlight adds quick keys typed inside
the bar; Raycast adds deeplinks; Command Palette adds a Dock and a shelf.

**Scoping.** Four models: (a) *category keys* (Spotlight ⌘1–4); (b) *type-then-Tab* into an app
(Spotlight) or into an item (LaunchBar →, Alfred ⌘↓); (c) *keyword/prefix* (Alfred `open`, Command
Palette `>`/`=`/`$`, Flow action keywords, Raycast aliases); (d) *enter a command view* with its own
search and a ⌘P dropdown filter (Raycast). Spotlight is the only one using modifier+digit for scope.

**Create model.** Spotlight: App Intents with inline parameters, any adopting app, background create
returning an open intent. Raycast: extension commands with forms and arguments, quick-add text, AI tools,
natural language via AI or per-extension parsers. Alfred: workflows. LaunchBar: Send To / Instant Send
into actions. Command Palette: Form pages and placeholder prompts. Flow, Sol, KRunner: plugin-defined
only.

**Ranking.** Frecency plus learned query→item mapping: Raycast and LaunchBar (documented), Spotlight
(per reviewers). Alfred's ⌘digit picks depend on rank, so rank stability matters to muscle memory.

**Teaching.** Raycast shows every action's shortcut beside it in the action panel and suggests hotkeys
from usage; Raycast shows ⌘digits while ⌘ is held (AI chats); Spotlight reveals category icons on
pointer move and offers "Add quick keys" on results; Command Palette's shelf teaches pins.

**AI.** Spotlight 27: Siri AI in the bar (or ChatGPT). Raycast: the deepest (Quick AI, agents,
extension tools, MCP both ways). Alfred 6: no AI in changelog. Command Palette: none native found.

**Privacy.** Spotlight runs on-device with an option to stop sharing queries with Apple and to exclude
clipboard and Internet results (MacStories). Raycast excludes password apps from clipboard by default
and computes hotkey suggestions locally; storage and encryption of clipboard data not confirmed here
**(unverified)**. Kunkun: permission prompts and sandboxing.

---

## 9. Feature matrix

Legend: Y = yes, P = partial/plugin, N = no, ? = unverified.

| Feature | Spotlight 26/27 | Raycast 2.x | Alfred 6 | LaunchBar 6 | Cmd Palette | Flow | Sol |
|---|---|---|---|---|---|---|---|
| Default summon | ⌘Space | ⌘Space or ⌥Space (docs differ) / Alt Space | ⌥Space | ⌘Space | Win+Alt+Space | Alt+Space | ? |
| Category switch keys | ⌘1–4 | N (⌘P dropdown inside commands) | N | N | N (prefixes) | N (keywords) | N |
| ⌘/Alt+digit meaning | category | AI chat N | Nth result | ? | Nth result (Alt) | ? | ? |
| Scope into app/item | App + Tab | open command | ⌘↓ / keywords | → browse, sub-search | nested pages | action keyword | N |
| Actions on a result | limited (path, reveal ⌘R) | ⌘K panel, ⌘↵, ⌥↵ | → / ⌥⌘\ Universal Actions | Tab Send To | Ctrl+K, Ctrl+↵ | → / Shift+↵ | N |
| Act on selection from any app | Shortcuts on selected files | AI commands on selection | Universal Actions | Instant Send | N | N | N |
| Create in other apps | Y (App Intents) | Y (extensions) | P (workflows) | P (actions) | P (forms) | P | N |
| Natural-language create | Y via Siri AI (27) | Y via AI or extension parsers | P | N | N | N | N |
| Aliases | quick keys (≤12) | Y | keywords | abbreviations (learned) | N ? | action keywords | custom shortcuts |
| Per-command global hotkeys | N (Shortcuts only ?) | Y | Y (Powerpack) | ? | N | N | ? |
| Frecency / learning | Y | Y (documented) | Y ? | Y (documented) | recents | ? | ? |
| Fallbacks when no match | web/Siri | Y (editable) | Y | ? | Y (extension fallbacks) | Y (web) | ? |
| Clipboard history | Y (30 min–7 days) | Y (3 mo free, unlimited Pro) | Y (Powerpack) | Y | Y | P | ? |
| Snippets | N | Y | Y (Powerpack) | Y | N | P | N |
| File search | Y | Y | Y | Y | Y | Y (Everything) | N |
| Menu item search | Y | P (extension) | P | ? | N | N | N |
| Window management | N | Y | P | N | P (switcher) | N | ? |
| Notes | N | Y (Raycast Notes) | N | N | N | N | N |
| Calendar in launcher | via actions | Y (My Schedule) | P | N | N | N | N |
| AI built in | Siri AI / ChatGPT (27) | Y (deep, MCP) | ? (BYO key, unverified) | N | N | N | N |
| Deeplinks / URL scheme | x-callback via Shortcuts ? | raycast:// | alfred:// ? | ? | command links | ? | ? |
| Third-party extension model | App Intents + Core Spotlight | TS/React store | workflows, Alfred UI | actions (scripts) | .NET COM/WinRT | C#/Py/JS plugins | N |
| Price | free (OS) | Free; Pro $10/mo | Free; £40 / £70 | ~$35 ? | free (OSS) | free (OSS) | free (MIT) |
| Platforms | macOS | macOS, Windows, iOS | macOS | macOS | Windows | Windows | macOS |

## 10. What each does best

- **Spotlight:** zero-install reach; category keys; type-then-Tab scoping; inline-parameter actions that
  any app can join through App Intents; quick keys with no modifier.
- **Raycast:** the action panel (primary/secondary/⌘K) and the command-as-view navigation stack; the
  extension ecosystem with search + create per app; AI that uses extensions; deeplinks; hotkey
  suggestions.
- **Alfred:** stable, fast, local; Universal Actions on any selection; file navigation and File Buffer;
  now native UI building in workflows; one-time pricing.
- **LaunchBar:** learned abbreviations; verb-object Send To and Instant Send; browsing into items.
- **Command Palette:** compact box that expands; pinned shelf and Dock; extension isolation (own
  process); placeholder prompts inline.
- **Flow Launcher:** action keywords that keep results clean; multi-language plugins.
- **Sol:** minimalism and speed as the product.

## 11. Implications for Moduo (for the designer to weigh)

1. **⌘digit for module scope** has a strong precedent in Spotlight (⌘1–4 = scope), but the most
   power-user launcher (Alfred) trains ⌘digit = "open the Nth result". Moduo should not also use
   ⌘digit for result picking. If "everything" stays ⌘1, it differs from Spotlight (⌘1 = Apps); that
   is fine inside Moduo, which has no "apps" category. In a browser build ⌘N is reserved by Chrome and
   never reaches the page (Chromium bug tracker); whether ⌘1–9 reach a page is **unverified**.
2. **Result actions** need a key other than ⌘K. Candidates with precedent: → (Alfred, Flow), ⌘↵ for
   the secondary action (Raycast), Tab (LaunchBar Send To, but Tab is wanted for scoping). Showing
   each action's shortcut beside it is the teaching pattern all good launchers use.
3. **Type-then-Tab** (Spotlight) is a second, text-first way to scope: "notes⇥" = ⌘2.
4. **Create** should follow Apple's split: a create that completes in the bar (title, maybe one or two
   fields, natural language where it is reliable) and then offers "open it". This is exactly what
   Spotlight users will expect from Moduo's own App Intents.
5. **What Moduo must expose (native app):**
   - App Intents per module: Create Task, Create Note, Create Event, Compose Email/Message, Add
     Contact, each with a parameter summary covering required params, background `perform`, and an
     opens-intent returning the matching Open intent.
   - App Entities (task, note, event, email thread, contact, chat channel) with suggested entities
     (today's tasks, upcoming events), `EntityStringQuery`, and `IndexedEntity`/Core Spotlight indexing
     so Spotlight's Tab-into-Moduo works; App Schemas (task management, communication) so Siri AI in 27
     can act on them; on-screen entity via `NSUserActivity`; `PredictableIntent`.
   - Indexing only surfaces content the user has seen or used (Apple, WWDC26): plan for that.
6. **Raycast extension** (also reaches SuperCmd/Tinycast users): Search everything, per-module search
   with a ⌘P module dropdown, My Tasks/Today, Quick Add (natural language), Create forms, menu-bar
   Today, AI tools and @-mentions, deeplinks into Moduo. Moduo's existing MCP server is the natural
   backend.
7. **Global keys in the native app:** off by default or opt-in, with conflict detection; avoid ⌘Space,
   ⌥Space, ⌥⌘Space, ⇧⌘Space, ⌥⌘\. LaunchBar's tap-vs-hold trick (open vs send selection) is a cheap
   way to give one key two jobs.

## 12. Could not verify

Everything marked **(unverified)** above, chiefly: Spotlight's Liquid Glass/compact-bar specifics and
web results; what re-pressing an active ⌘digit category does; Raycast's Windows GA date and true Mac
default hotkey; Alfred 6 AI; LaunchBar and Monarch prices; whether browsers let pages capture ⌘1–9.

---

## Sources

- Apple Mac User Guide, Spotlight shortcuts (macOS 26): https://support.apple.com/guide/mac-help/mh26783/26/mac/26
- Apple Mac User Guide, Spotlight shortcuts (macOS 27): https://support.apple.com/guide/mac-help/mh26783/27/mac/27
- Apple, Narrow your search results in Spotlight: https://support.apple.com/guide/mac-help/mchl4d69efd3
- WWDC25 session 260, Develop for Shortcuts and Spotlight with App Intents: https://developer.apple.com/videos/play/wwdc2025/260/
- WWDC24 session 10134, What's new in App Intents (IndexedEntity): https://developer.apple.com/videos/play/wwdc2024/10134/
- WWDC26 Apple Intelligence guide: https://developer.apple.com/wwdc26/guides/apple-intelligence/
- WWDC26 session 345, Discover new capabilities in the App Intents framework: https://developer.apple.com/videos/play/wwdc2026/345/
- WWDC26 session 240, Build intelligent Siri experiences with App Schemas: https://developer.apple.com/videos/play/wwdc2026/240/
- MacStories, macOS 26 Tahoe review (Spotlight page): https://www.macstories.net/stories/macos-26-tahoe-the-macstories-review/3/
- MacStories, Tahoe public beta preview: https://www.macstories.net/stories/macos-tahoe-the-macstories-public-beta-preview/
- MacRumors, Do More With Spotlight in macOS Tahoe: https://www.macrumors.com/how-to/do-more-with-spotlight-in-macos-tahoe/
- MacRumors, Spotlight clipboard settings in 26.1: https://www.macrumors.com/2025/11/04/more-spotlight-clipboard-settings-macos-26-1/
- MacRumors, macOS Golden Gate announced: https://www.macrumors.com/2026/06/08/apple-announces-macos-golden-gate/
- MacRumors, macOS Golden Gate hands-on: https://www.macrumors.com/2026/06/12/macos-golden-gate-hands-on/
- MacRumors, 50 new macOS Golden Gate features: https://www.macrumors.com/2026/09/17/new-features-changes-macos-27/
- Computerworld, Spotlight in macOS Tahoe: https://www.computerworld.com/article/4041433/spotlight-is-much-better-in-macos-tahoe-heres-whats-new.html
- AppleInsider, The last macOS Tahoe review: https://appleinsider.com/articles/26/05/22/the-last-macos-tahoe-review----neither-terrible-nor-great
- 9to5Mac, Spotlight clipboard vs Keyboard Maestro: https://9to5mac.com/2025/06/18/spotlight-clipboard-manager-keyboard-maestro/
- Office Watch, macOS 26 clipboard history: https://office-watch.com/2025/macos-26-clipboard-history/
- Six Colors, macOS Tahoe coverage: https://sixcolors.com/post/2025/06/apple-keeps-checking-items-off-my-mac-wishlist/
- Fenn, WWDC26 Spotlight in macOS 27 (secondary): https://www.usefenn.com/blog/wwdc-26-apple-spotlight-macos-27
- Raycast pricing: https://www.raycast.com/pricing
- Raycast macOS changelog: https://www.raycast.com/changelog
- Raycast 2.0 release notes: https://www.raycast.com/changelog/macos/2-0
- Raycast Windows changelog: https://www.raycast.com/changelog/windows
- Raycast developer changelog: https://developers.raycast.com/misc/changelog
- Raycast manual (full text): https://manual.raycast.com/llms-full.txt
- Raycast manual, keyboard shortcuts: https://manual.raycast.com/keyboard-shortcuts.md
- Raycast manual, action panel: https://manual.raycast.com/action-panel
- Raycast manual, aliases and hotkeys: https://manual.raycast.com/command-aliases-and-hotkeys
- Raycast manual, clipboard history: https://manual.raycast.com/clipboard-history.md
- Raycast manual, calendar: https://manual.raycast.com/calendar
- Raycast API, List (search bar accessory): https://developers.raycast.com/api-reference/user-interface/list
- Raycast deeplinks: https://developers.raycast.com/information/lifecycle/deeplinks
- Raycast Linear extension: https://www.raycast.com/linear/linear
- Raycast Todoist extension: https://www.raycast.com/doist/todoist
- Raycast Notion extension: https://www.raycast.com/notion/notion
- Raycast Things extension: https://www.raycast.com/loris/things
- Raycast Quick Event extension: https://www.raycast.com/mblode/quick-event
- Wikipedia, Raycast (software): https://en.wikipedia.org/wiki/Raycast_(software)
- Alfred changelog: https://www.alfredapp.com/changelog/
- Alfred Powerpack: https://www.alfredapp.com/powerpack/
- Alfred cheatsheet: https://www.alfredapp.com/help/getting-started/cheatsheet/
- Alfred Universal Actions: https://www.alfredapp.com/help/features/universal-actions/
- Alfred default results: https://www.alfredapp.com/help/features/default-results/
- LaunchBar product page: https://www.obdev.at/products/launchbar/index.html
- LaunchBar help, introduction: https://www.obdev.at/resources/launchbar/help/Introduction.html
- LaunchBar help, abbreviation search: https://www.obdev.at/resources/launchbar/help/AbbreviationSearch.html
- LaunchBar help, Instant Send: https://www.obdev.at/resources/launchbar/help/InstantSend.html
- TidBITS, LaunchBar 6.24: https://tidbits.com/watchlist/launchbar-6-24/
- Sol README: https://raw.githubusercontent.com/ospfranco/sol/main/README.md
- Monarch on Setapp: https://setapp.com/apps/monarch
- Kunkun docs: https://kunkun-docs.pages.dev/guides/get-started
- SuperCmd README: https://raw.githubusercontent.com/SuperCmdLabs/SuperCmd/main/README.md
- Microsoft Learn, Command Palette overview: https://learn.microsoft.com/en-us/windows/powertoys/command-palette/overview
- Microsoft Learn, Command Palette extensibility: https://learn.microsoft.com/en-us/windows/powertoys/command-palette/extensibility-overview
- BetaNews, PowerToys v0.98 (Dock): https://betanews.com/article/microsoft-releases-powertoys-v0-98-0-with-new-command-palette-dock-and-updated-keyboard-manager/
- BetaNews, PowerToys v0.100 (Extension Gallery): https://betanews.com/article/microsoft-releases-powertoys-v0-100-0-with-new-command-palette-extension-gallery-new-shortcut-guide-and-more/
- Flow Launcher: https://www.flowlauncher.com/
- Flow Launcher README: https://raw.githubusercontent.com/Flow-Launcher/Flow.Launcher/dev/README.md
- KDE Planet, porting KRunner plugins: https://planet.kde.org/alexander-lohnau-2025-01-03-reworking-and-porting-my-krunner-plugins
- Chromium bugs, reserved browser shortcuts: https://groups.google.com/a/chromium.org/g/chromium-bugs/c/Ntc1byZXHfU
