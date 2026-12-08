# Community research: what people love, hate and want in launchers and command bars

Research lane for the Moduo search (⌘K) and create (⌘N) bar redesign. Compiled 2026-12-08.

## How to read this

- **Sources.** Mostly Reddit and Hacker News threads from 2025–2026, plus product writing (Superhuman, Linear, Maggie Appleton, GitHub, Raycast), news coverage and WebKit bugs.
- **Evidence tiers.** Every theme carries one.
  - **[R] read in full:** the raw comment text was retrieved, so the quote is verbatim.
  - **[S] model summary:** the page was read through a summarising fetch, so treat wording as paraphrase unless marked "verified".
  - **[T] title or snippet only.**
- **Frequency.** A rough strength rating per theme.
  - **Strong:** several independent threads, or one thread with 100+ upvotes plus corroboration.
  - **Moderate:** two or three threads, or one thread with clear agreement.
  - **Thin:** a single voice, or inference.
- **Quotes.** Quotes are short fragments under 15 words, attributed and dated. Everything else is paraphrase.
- **Theme IDs.** Themes have IDs (L = loves, P = pain points, W = wants, X = expectations by persona) so the implications at the end can cite them.

---

## 1. Loves

### L1. One hotkey, instant, everything in one place. Strong [R][S]

- In the July 2025 HN thread on a Raycast-compatible Linux launcher, MisterSandman listed time-zone, currency and date maths. His point was that "the only shortcut you need to know is Cmd-Space" ([HN, 2025-07-13](https://news.ycombinator.com/item?id=44552168), verified).
- In the same thread, eviks framed the value as frequency. It is one key press for an action you repeat many times a day (HN, 2025-07-14 [S]).
- In the macOS Tahoe thread, TomaszZielinski compared typing to clicking icons. "Typing two letters and pressing enter would take 10x faster" ([HN, 2025-09-16](https://news.ycombinator.com/item?id=45256953), verified).
- Superhuman's essay on palette design builds its first rule on this, with the line "one shortcut rules them all" ([Tim Boucher, Superhuman blog, 2021-10-12](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/), verified).

### L2. Speed measured in keystrokes, not features. Strong [R]

- A Jan 2026 thread asked "Is Raycast faster than Alfred yet?" The poster said each Raycast trial felt slower to launch and search, and added that "the milliseconds add up". The top reply said Alfred is faster and needs fewer keys, while Raycast is more powerful ([u/danielshuster96](https://www.reddit.com/r/raycastapp/comments/1qho1yr/comment/o0onh3l/), r/raycastapp, 2026-01-20 [R]).
- A Jan 2025 newcomer thread drew the same reply from a ten-year Alfred user. Raycast took longer for the things they do instinctively ([u/unfunfionn](https://www.reddit.com/r/macapps/comments/1i7r7go/comment/m8q8u8v/) [R]). Another said everything in Raycast "takes just a little longer with more taps and clicks" ([u/freeradicalH](https://www.reddit.com/r/macapps/comments/1i7r7go/comment/m8q9j9o/), r/macapps, 2025-01-23 [R]).
- In the same thread, [u/Mstormer](https://www.reddit.com/r/macapps/comments/1i7r7go/comment/m8ns2sq/) (no coding background) found Alfred "much snappier", with fewer steps to do things.

Power users count keystrokes and notice regressions immediately.

### L3. ⌘K as a navigator, not a search page. Strong [R]

Slack's ⌘K, the "jump to" switcher, is fiercely loved because it navigates in a couple of keystrokes rather than producing a results page.

- In Dec 2025 Slack quietly remapped ⌘K to open global search for some users. A 42-upvote thread followed (r/Slack, 2025-12-08 [R]). Replies included "I hit cmd+K probably 50+ times a day easily" ([u/BillBumface](https://www.reddit.com/r/Slack/comments/1phmls4/comment/nt0v3v2/)) and "Horrible change if they keep it" ([u/ItoroNevio](https://www.reddit.com/r/Slack/comments/1phmls4/comment/nt3t1ca/)). One user got support to revert it.
- In a separate thread, a user defended the switcher: a few keys open anything, and pressing down-arrow once falls through to full search (r/Slack, 2025-11-19 [R]).

### L4. Title-first, recency-aware matching. Strong [R]

Obsidian's Quick Switcher is loved and its full Search is resented, for the same reason in both cases.

- The OP of a Dec 2025 thread (150 upvotes) said the Quick Switcher "prioritizes recent files first" and feels "flawless". Search, by contrast, frustrates navigation ([u/Llew2](https://www.reddit.com/r/ObsidianMD/comments/1pmxhvh/i_finally_figured_out_why_obsidian_search_is/), r/ObsidianMD, 2025-12-15 [R]).
- The top replies push back, which matters. One said jumping by title and searching content are different jobs ([u/yanbasque](https://www.reddit.com/r/ObsidianMD/comments/1pmxhvh/comment/nu3ntd7/), 106 points). Another said Quick Switcher is for when you know the title and Search is for when you don't ([u/CaliLemonEater](https://www.reddit.com/r/ObsidianMD/comments/1pmxhvh/comment/nu3ospl/), 45 points). A third (17 points) almost never knows titles and finds things by content.
- The takeaway: **do title-jump well when the query looks like a title; content search is a different job.**
- Superhuman's essay asks for forgiving fuzzy matching that tolerates misspellings, plus aliases so users' own words find the product's terms (2021-10-12, verified phrase "Users prefer search to menus").
- Fuzzy matching can overshoot. One Obsidian user was "losing my mind" when fuzzy letter-scatter matches in body text outranked real headings ([r/ObsidianMD, 2026-03-21](https://www.reddit.com/r/ObsidianMD/comments/1rzxb8u/losing_my_mind_trying_to_find_a_nonfuzzy_quick/) [R]).

### L5. Natural-language quick add that "just works". Strong [R]

Todoist's one-line Quick Add is its most-cited strength and the main reason people miss it elsewhere.

- Praise threads call its natural-language processing "top tier" ([r/todoist, 2024-02-13](https://www.reddit.com/r/todoist/comments/1apm2oq/lets_here_some_praise_for_todoist/kq7nnp9/) [R]). Others cite its shortcuts and natural language as the low-friction capture path (r/productivity, 2026-01-02 [R]).
- The flip side shows up in a 36-upvote r/thingsapp thread, "The lack of natural language input is killing this app for me" ([u/ps-73](https://www.reddit.com/r/thingsapp/comments/1ki05w5/the_lack_of_natural_language_input_is_killing/), 2025-05-08 [R]). The poster came from Todoist and counted the taps needed in Things to set date, time, tags and deadline.
- Fantastical is the benchmark people name for date inference, including recurrences with an end ("every week starting next wednesday… ending after 10 weeks") ([u/rakedbdrop](https://www.reddit.com/r/todoist/comments/1ihe691/comment/maxfjyt/), r/todoist, 2025-02-04 [R]).

### L6. Being taught the shortcuts. Moderate [R][S]

- When r/webdev asked which web app has the best keyboard UX, the top answer was Linear. Its onboarding walks you through the command palette and its fuzzy search for actions and shortcuts ([u/AmSoMad](https://www.reddit.com/r/webdev/comments/1pu471y/comment/nvm3n1j/), 2025-12-23 [R]).
- Others named Superhuman, which "forces you to learn the keyboard shortcuts" ([u/wdb94](https://www.reddit.com/r/webdev/comments/1pu471y/comment/nvm3b9g/) [R]), and Trello and GitLab for their "?" cheat sheets.
- Linear's own changelog introduces the command menu to every new team member in onboarding (Linear changelog, 2019-05-09 [S]).
- Superhuman's essay asks palettes to display each command's shortcut so users graduate to it [S].

### L7. Capture that knows where you are. Thin [R]

- Things users love Quick Entry ("Quick Entry with Autofill" grabs the current context) but want presets. One user wants a hotkey that pre-fills the area ("Work") or the date ("Today"), instead of ⌃Space followed by ⌘S and ⇧⌘M ([u/vers_le_haut_bateau](https://www.reddit.com/r/thingsapp/comments/1dir007/quick_entry_with_prefilled_date_project_or_area/), r/thingsapp, 2024-06-18 [R]).
- The workarounds people offered (Things URL scheme plus an Alfred hotkey, Shortcuts, Keyboard Maestro) suggest an unmet need, though it is one low-traffic thread.

### L8. Acting on other apps without opening them. Moderate [R]

- The most-upvoted Raycast farewell post (335 upvotes, 2026-09-14) said the real value was never the AI. It was extensions that let him work with Linear, Jira, Notion and GitHub without opening a browser ([u/__thehiddentruth__](https://www.reddit.com/r/raycastapp/comments/1wfxkny/goodbye_raycast/), r/raycastapp [R]).
- A Raycast enthusiast in the newbie thread listed snippets, quicklinks, the calculator, window management, the schedule and notes ([u/Dantnad](https://www.reddit.com/r/macapps/comments/1i7r7go/comment/m8opcu6/), 2025-01-23 [R]).
- Spotlight in macOS 26 added Actions, Quick Keys and clipboard history for the same reason [T].

---

## 2. Pain points

### P1. Latency, jank and resource weight. Strong [R][S]

**Raycast**
- Raycast 2.0 (React in a native web view plus Rust, out of beta 2026-08-25) uses more memory than v1. Raycast's own technical post gives about 350–450 MB against 200–300 MB for v1 [S].
- r/raycastapp has a run of RAM threads [T].
- Commenters on the farewell post said their Raycast "lags, uses unreasonable amount of memory" and no longer feels native ([u/Agile-March-509](https://www.reddit.com/r/raycastapp/comments/1wfxkny/comment/p9swlni/), 2026-09-14 [R]).
- On HN, Adrig said Raycast was often eating RAM (2025-11-23 [S]).

**Notion**
- In an April 2025 HN thread, users said a navigation could take "a minute or two" and that pages took "MINUTES to load", then left for Obsidian or Linear (HN 43694692 [S]).

**Spotlight (Tahoe)**
- Users report it is "so much slower now" even with sources trimmed ([u/Margot550](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/nwqcb0d/), r/MacOS, 2025-12-30 [R]).
- A launcher-comparison thread complains it is "slow AF" with too many animations ([u/dziad_borowy](https://www.reddit.com/r/macapps/comments/1t6wz22/comment/okl99uw/), r/macapps, 2026-05-08 [R]).

### P2. The wrong top result and flat, mixed lists. Strong [R]

This is the single loudest complaint about Spotlight in macOS 26 Tahoe.

- The OP of a 79-upvote [r/MacOS thread](https://www.reddit.com/r/MacOS/comments/1pofyvi/am_i_missing_something_or_is_the_spotlight_update/) (2025-12-16 [R]) used Spotlight as a pure app launcher. Now they get "an undifferentiated list" with 12-year-old calendar events and file cruft. Before, it was "a ranked, categorized index".
- Replies catalogue broken expectations:
  - Typing "mail" doesn't list Mail ([u/theonlijuan](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/odbjf2z/), 2026-03-30).
  - "m" no longer opens Messages ([u/Apprehensive_Sun1864](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/nvyljuo/)).
  - The newest TurboTax version used to be top after one letter and is now near the bottom ([u/JFrankParnell64](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/o5jeu5n/), 2026-02-15).
  - An exact spreadsheet filename loses to 2010 emails ([u/bwehman](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/o5wqdlu/), 2026-02-17).
  - "5000" for a calculation pulls up developer files ([u/t0astter](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/oosmhy8/), 2026-05-30).
- HN echoes it. socalgal2 had "pho" fail to show Photoshop with apps-only results on ([HN, 2025-09-16](https://news.ycombinator.com/item?id=45258089), verified).
- One commenter offered a diagnosis: a single prompt box cannot tell whether you want an app, a file or text inside a document, so it cannot prioritise ([u/bvinla](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/ocqd6qg/), 2026-03-27 [R]).
- The anti-launcher camp says the same from the other side. throwawayffffas typed "teams" and wants the Teams app, not a Wikipedia entry and news. Extra results "add cognitive load" ([HN, 2025-07-14](https://news.ycombinator.com/item?id=44558100) [S]).

### P3. Unreliable recall and indexing. Strong [R][S]

**Spotlight**
- Installed apps go missing until a reindex: Terminal not found ([u/Depoldan](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/o18exzh/), 2026-01-23 [R]).
- A Tahoe thread titled "Spotlight Search is Completely broken" offers fixes like deleting metadata or `killall Spotlight` [T].
- HN commenters say it is "always indexing and hogging your CPU" (2025-09-16 [S]).
- A macOS 27.0.1 thread calls it "extremely buggy" (r/MacOS [T]).

**Notion**
- A new page isn't findable until later that day because indexing lags ([u/Outrageous_Permit154](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/my0sltq/), r/Notion, 2025-06-16 [R]).
- Older threads report pages missing from search even with exact titles (r/Notion [T]).

**PowerToys Command Palette**
- One user must toggle it off and on every morning before it finds anything ([u/ChrystalRainbow](https://www.reddit.com/r/PowerToys/comments/1p1aj82/comment/o4l1npv/), r/PowerToys, 2026-02-10 [R]).

### P4. Changing muscle memory under people. Strong [R][S]

- Slack's ⌘K remap (L3) and Apple's removal of Launchpad in macOS 26 drew the same reaction.
  - On Launchpad, one Tahoe user said "the new Spotlight undid all that work" of grouping apps ([u/manuelhe](https://www.reddit.com/r/MacOS/comments/1pofyvi/comment/nzr7y67/), r/MacOS, 2026-01-15 [R]).
  - An Apple Developer Forums user with memory and scanning difficulties calls app categories an accessibility need [S].
  - The Mac Observer reports users hate the macOS 26 replacement (403 on fetch [T]); AppleMagazine reports macOS 27 does not bring Launchpad back [T].
- Some users simply prefer browsing to searching. "search based UIs are really despised by some people (me)" ([gedy, HN, 2025-09-15](https://news.ycombinator.com/item?id=45256272), verified). Others want several paths: forgotten names, visual grouping, muscle memory (pdntspa, HN [S]).

### P5. AI displacing keyword search, and AI upsell. Strong [R]

**Notion**
- In a 66-upvote thread, ["NOTION SEARCH IS TERRIBLE"](https://www.reddit.com/r/Notion/comments/1lcbc1v/notion_search_is_terrible/) (2025-06-15 [R]), the OP's anger was that Notion should fix search "before trying to SELL AI".
- One user says keyword search got worse while the app pushes "ai search" ([u/MaddoScientisto](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/mzibddt/)).
- Another has to fight the AI to search their own notes database rather than the internet ([u/ActiveFew6672](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/p8dq1h2/), 2026-09-07).
- Some say AI search "works insanely well" ([u/Spodenator](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/mxzepkt/)) or answers from connected Drive files (u/bjblyth).
- The split is real. Small workspaces are fine; people with "hundreds and hundreds of documents" say keyword search fails ([u/keevosavvy](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/nwuyefs/), 2025-12-31).

**Slack**
- The same split appears: "Slack search is awesome if you're using Slack AI" versus complaints from companies without it ([r/Slack, 2025-11-19](https://www.reddit.com/r/Slack/comments/1p1h4hr/comment/npq8649/) [R]).

**Raycast**
- The 2026 pricing change put bring-your-own-key and MCP behind a paywall and drew a wave of public cancellations in that thread (P6).
- A recurring wish: a tier with sync and "ZERO AI features" surfaced in the UI, with no upsells ([u/ihorvorotnov](https://www.reddit.com/r/raycastapp/comments/1wfxkny/comment/p9ro7j0/), 2026-09-14 [R]).
- "force injecting AI is literally no use" ([u/veejay-muley](https://www.reddit.com/r/raycastapp/comments/1wfxkny/comment/p9qg66h/) [R]).

### P6. Business model, trust and telemetry. Strong [R][S]

- The Raycast farewell post (335 upvotes) and its replies:
  - Never "paywall a feature that was previously free" ([u/liamdun](https://www.reddit.com/r/raycastapp/comments/1wfxkny/comment/p9pzn7y/), 28 points).
  - Terms changed mid-cycle on annual plans ([u/ProfDokFaust](https://www.reddit.com/r/raycastapp/comments/1wfxkny/comment/p9qgjva/)).
  - A founder tweet was read as contemptuous of users.
  - People named their exits: Tinycast, Spotlight, waiting for Alfred 6.
- On HN, nalekberov "couldn't prevent Raycast from phoning home" even with AI and telemetry off, and blocked it with Little Snitch ([HN, 2025-11-23](https://news.ycombinator.com/item?id=46025531), verified).
- Others cite VC funding as the reason to avoid it (AndroidKitKat [S]), and some dumped it for Alfred on price ([howmayiannoyyou](https://news.ycombinator.com/item?id=46025432), verified).
- A newcomer deleted Raycast over VC funding, subscriptions and AI privacy, and rules out Electron-based alternatives ([u/stb76](https://www.reddit.com/r/macapps/comments/1i7r7go/comment/m8y3kc9/), r/macapps, 2025-01-24 [R]).

### P7. Natural-language parsing failures. Strong [R]

Doist's own call for feedback (["Help us improve date parsing"](https://www.reddit.com/r/todoist/comments/1ihe691/help_us_improve_date_parsing_in_todoist/), 95 upvotes, 2025-02-04 [R]) is the best single catalogue. The top comment (127) is actually about durations, not parsing. The parse failures are these:

- **Eating title words.** "electric bill is due tomorrow" became the task "electric bill is" ([u/cracker2338](https://www.reddit.com/r/todoist/comments/1ihe691/comment/mawoqa6/), 35).
- **24h shorthand.** "2031", "20h" or "20u" should mean 20:00 ([u/nn2597713](https://www.reddit.com/r/todoist/comments/1ihe691/comment/mawijz5/), 67). People want "tod 15" without "at" ([u/SanMichel](https://www.reddit.com/r/todoist/comments/1ihe691/comment/mawk54e/), 19). An older thread is titled "only designed for US users?" ([r/todoist, 2023-04-21](https://www.reddit.com/r/todoist/comments/12tv3g3/why_todoist_natural_language_due_datereminder_is/) [R]); replies show "at 15" works when the app is set to 24h, so discoverability is part of the problem.
- **AM default.** "3:00" at 10am should mean 3pm, not 3am tomorrow ([u/cheetuzz](https://www.reddit.com/r/todoist/comments/1ihe691/comment/mawjpzo/), 18).
- **Day.month without a year.** "1.5." and "25.12." don't parse without a year. The same commenter wants localised day names, such as the Czech "po, ut, st" ([u/robyer](https://www.reddit.com/r/todoist/comments/1ihe691/comment/mawqeu1/), 9).
- **Late-night "tomorrow".** Between midnight and about 5am, "tomorrow" should mean the coming day ([u/axschech](https://www.reddit.com/r/todoist/comments/1ihe691/comment/maxgv91/), 16).
- **Ranges and ISO dates.** "3-4pm", "330-430pm" and "2025-02-04".
- **Unwanted parsing of imported text.** A Slack message "Can we set a time to meet next Monday?" sent to Todoist should not get a Monday due date ([r/todoist comment, 2025-02-04](https://www.reddit.com/r/todoist/comments/1ihe691/comment/may72om/) [R]).

Todoist ties recognition to the app language, and Polish is supported ("jutro"). A date typed in a language other than the app's is not recognised (Todoist help, Polish edition [S]).

### P8. Hotkey conflicts and non-English keyboards. Thin for launchers, high stakes for Moduo [R][S]

- **Polish layout.** Polish letters are typed with right-Alt plus a letter (Alt+S gives ś, Alt+N gives ń). Any app that binds ⌥/Alt+letter steals them.
  - On Windows, right-Alt+S opened the Snipping Tool and right-Alt+N opened an Evernote note, because Evernote's Ctrl+Alt+letter shortcuts also fired on AltGr ([u/thegreatshu](https://www.reddit.com/r/WindowsHelp/comments/1g2l6vr/keyboard_shortcuts_for_polish_letters_doesnt_work/), r/WindowsHelp, 2024-10-13 [R]).
  - A KDE user on a Polish layout lost both ś and their screenshot shortcut on the same day ([r/cachyos, 2025-06-19](https://www.reddit.com/r/cachyos/comments/1lfjawv/shortcutsspecial_characters_im_on_a_polish_layout/) [R]).
- **macOS Option characters.** The Alfred forum shows the Mac equivalent: an Option+S hotkey collides with "ß" [S].
- **⌃Space.** It is the system input-source switcher, and macOS 26 has a reported bug where the switch reverts after 100–500 ms (Apple Developer Forums FB24297598 [S]).
- **⌘Space.** Users must free ⌘Space from Spotlight before a launcher can take it (Raycast manual [S]).
- **Open question.** A commenter in the [Raycast-vs-Alfred speed thread](https://www.reddit.com/r/raycastapp/comments/1qho1yr/is_raycast_faster_than_alfred_yet/) (2026-01-20 [R], author not retrieved) notes Raycast won't open while the cursor is in a password field, while Alfred does. This is probably macOS secure input.

### P9. Discoverability: people don't know the bar exists. Moderate [S]

- GitHub announced deprecating its Command Palette for "low usage" (changelog, 2025-07-15). Users answered that it was hidden behind a feature-preview flag, and "most users don't even know the command palette exists" ([edwin-shdw](https://github.com/orgs/community/discussions/166528), verified). GitHub paused the deprecation on 2025-07-28.
- Alfred's biggest weakness, per a long-time user, is that everything is hard to discover unless you set out to learn it. Raycast's "What's in my Raycast" videos fill that gap ([u/gaufde](https://www.reddit.com/r/macapps/comments/1i7r7go/comment/m8o2xiv/), r/macapps, 2025-01-23 [R]).
- Maggie Appleton's "Command K Bars" (c. Nov 2022) names the core trade-off. A GUI shows available actions; a command bar needs you to know what to ask for [S].
- Linear's "Invisible details" post starts from the same pain. Users had to open the menu and search to find a forgotten shortcut [S].

### P10. Accessibility in web-view palettes. Thin but critical [S]

WebKit has a long trail of bugs where VoiceOver in Safari does not announce `aria-activedescendant` options as the user arrows through a combobox or listbox. That is exactly how cmdk-style palettes work, and the same failures do not appear in Chrome, Firefox, NVDA or JAWS.

- The workarounds: keep the listbox in the DOM, set `aria-selected` correctly, and add a live-region announcement.
- A 2024 fix landed (WebKit bug 269026), but version coverage is unverified.
- Moduo's macOS app renders in WKWebView, so this known platform trap applies directly.

### P11. Two engines that disagree. Moderate [R]

Obsidian (L4) and Slack (⌘K vs ⌘G vs ⌘T) both show the same thing. When "jump to" and "search" behave differently, users hit the wrong one and blame the app. One Slack commenter observed that ⌘K, ⌘T and ⌘G all do the same once you type; only the recent items differ ([r/Slack, Dec 2025](https://www.reddit.com/r/Slack/comments/1phmls4/cmdctrl_k_is_the_most_useful_keyboard_shortcut/) [R]).

### P12. Finding the item but not the place. Moderate [R]

- Notion search finds the page, not the match. Users want every match with a clear link, plus find-in-page ([u/goulashsoup23](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/orlnu15/), 2026-06-14 [R]; r/Notion "sequential search" thread [T]).
- A keyword hidden in a long table isn't shown ([u/Smart-Plantain4032](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/my5n3uo/) [R]).
- Obsidian users ask for inline previews that show which heading matched (r/ObsidianMD, 2026-03-21 [R]).

---

## 3. Wants and feature requests

- **W1. Scopes with keys you choose.** Tahoe's Spotlight split into ⌘1 Apps, ⌘2 Files, ⌘3 Actions and ⌘4 Clipboard. The second-most-upvoted comment (21) on a 261-upvote launcher thread asks Apple to make those hotkeys configurable, so non-power users wouldn't need third-party launchers ([u/Thick_Replacement876](https://www.reddit.com/r/macapps/comments/1t6wz22/comment/okku5p1/), r/macapps, 2026-05-08 [R]). Others answer Spotlight complaints with "press ⌘1" (r/MacOS [R]). Scopes cost a keystroke people resent when default ranking is wrong. Moderate.
- **W2. User control over ranking and order.** PowerToys Command Palette users ask to customise the list order and to set their own result weighting, as the older PowerToys Run allowed. One user says "shutdown" lands 4th or 5th instead of first (r/PowerToys, 2025-11 [R]). Moderate.
- **W3. Saved searches and filters.** Requested for Notion, to stop re-excluding databases each time ([u/Chibikeruchan](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/mxzy7xz/) [R]). Praised in dedicated file-search apps (HoudahSpot, FAF; [u/amerpie](https://www.reddit.com/r/macapps/comments/1t6wz22/comment/okm1usy/), 32 points [R]). Obsidian has bookmarked searches (60-point tip [R]). Moderate.
- **W4. Capture presets and pre-filled context.** See L7. Moderate.
- **W5. Remappable shortcuts.** In the r/webdev keyboard-UX thread the OP noted they had never seen a web app that lets you customise shortcuts. An open-source Superhuman clone made every shortcut remappable (r/chrome_extensions, 2026-07 [R]). Jira is named "the worst" for accidental single-key shortcut triggers while typing ([u/Tontonsb](https://www.reddit.com/r/webdev/comments/1pu471y/comment/nvlya6b/) [R]). Thin.
- **W6. Privacy and local-first, AI optional.** See P5 and P6. Spotlight's clipboard history stores copied passwords unless turned off, while Alfred and Raycast skip password-manager content (u/Downtown-Art2865's post body, r/macapps, 2026-05-08 [R]; Apple's own warning, MacRumors [T]). Strong.
- **W7. A compact or minimal mode.** Asked for repeatedly for PowerToys Command Palette, alongside centralised hotkeys for extensions (r/PowerToys, 2025-11 [R]). Thin to moderate.
- **W8. Clipboard history, snippets, quicklinks, calculator and unit maths.** Cited as daily-use features (L8; MisterSandman on HN). A calculator that "couldn't even handle commas" was a reason to leave Alfred ([u/SummonerOne](https://www.reddit.com/r/macapps/comments/1i7r7go/comment/m8nsyyv/) [R]). For Moduo, the subset is date maths and links to its own objects. Moderate.
- **W9. One place to search and act across tools.** This is L8 restated as a want, plus praise for Notion AI over connected Drive files and Slack enterprise search (r/Notion, r/Slack [R]). Moduo owns its modules' content, so it can be that launcher for itself. Strong.

---

## 4. Expectations by persona

- **X1. Keyboard power users.** These are the Alfred, Raycast and Linear people. They measure keystrokes and milliseconds (L2), want deterministic ranking so muscle memory works (P2), rebindable keys (W5) and aliases. They tolerate a learning curve if it pays off ("Once learned is very fast", [u/heycarles](https://www.reddit.com/r/thingsapp/comments/1ki05w5/comment/mrbiypn/) on Things shortcuts, 13 points [R]). They punish regressions and changes to defaults hard (P4).
- **X2. Casual users.** They find Alfred "purely overwhelming at first glance" and Raycast friendlier because it walks them through what is possible ([u/Crunchnuggz OP](https://www.reddit.com/r/macapps/comments/1i7r7go/alfred_vs_raycast_for_a_newbie/); [u/bambibol](https://www.reddit.com/r/macapps/comments/1i7r7go/comment/m8pvrdx/), r/macapps, 2025-01 [R]). The same user found Alfred "too outdated" in look, a recurring knock on its dated appearance. Some never adopt search at all and want visual browsing (gedy, HN). The bar must be optional, guided at first, and never the only path.
- **X3. Switchers from Todoist and Things.** They expect one-line natural-language capture with tokens for project, label, priority and date (L5, P7). Things refugees count taps.
- **X4. Switchers from Linear and Superhuman.** They expect ⌘K to show the shortcut beside each command and to execute on the selected object. One Superhuman user admitted they only ever used the shortcuts, ⌘K and split inbox (r/chrome_extensions, 2026-07 [R]). One post with no replies, so this is thin, but it hints the palette and shortcuts carry value out of proportion to their surface area.
- **X5. Switchers from Slack.** ⌘K is a navigator to conversations and unreads (L3). Hijacking it for search is a betrayal.
- **X6. Switchers from Notion.** They arrive with low expectations of search ("Reddit trained me to bury my expectations", [u/CircleDragon](https://www.reddit.com/r/Notion/comments/1lcbc1v/comment/mxz4zwr/), r/Notion [R]) and specific scars: slow results (P1), late indexing (P3), no in-page match (P12) and AI pushed over keyword (P5). Beating Notion here is a clear win.
- **X7. Teams and agencies.**
  - Raycast's spread inside teams came from screen-sharing ("people would notice how I was using it", [u/Zealousideal-Hat-68](https://www.reddit.com/r/raycastapp/comments/1wfxkny/comment/p9q0bjl/), 65 points [R]), so visible keyboard fluency sells the product within teams.
  - Large shared workspaces are where search breaks (Notion, P5).
  - Agencies run many clients and projects, so per-client scoping (W1, W3) and permission-aware results matter. That last part is inference: no community thread was found specifically on agencies.

---

## 5. Evidence gaps and caveats

- **Ranking that changes under the cursor.** I found no direct community thread. The closest evidence is Spotlight users' frustration with slow, late-arriving results and an Orbitiny request that Enter launch the highlighted app. Any requirement about rank stability below is **inference** from P2/P3 and the Superhuman essay's "follow" ordering rules.
- **Losing typed text when a palette closes.** No thread was retrieved. An Alfred forum thread titled "Alfred 4 losing first keystroke after using Hotkey" exists but returned 403 [T]. Requirements on draft persistence and keystroke buffering are **inference** plus that title.
- **Polish-specific launcher threads.** None found. The Polish evidence is OS-level right-Alt diacritic conflicts (P8) and Todoist's language-bound parsing.
- **Sources not retrieved.** MacStories and Six Colors reviews of Tahoe Spotlight could not be found. Spotlight evidence comes from Reddit, HN and news coverage (MacRumors, 9to5Mac, TechRadar, AppleInsider, mostly [T]).
- **Raycast v2 memory.** The r/raycastapp "V2 is out of Beta – memory usage" thread returned empty, so it is snippet-only. Memory figures come from Raycast's own post via summaries.
- **The 261-upvote r/macapps Tahoe post.** Its factual claims are corroborated elsewhere. Its body is used for facts only (W6); only its comments are used as user voice.
- **Brief items with no evidence found.** Modal stacking, multi-select actions, AZERTY/QWERTZ layouts, cross-device settings sync, app-store reviews, and specific complaints about Linear or Superhuman ⌘K (only praise surfaced).
- **Self-selection.** Reddit and HN over-represent power users and complainers. Casual-user sentiment (X2) is thin.

---

## Sources

Dates are post or comment dates. [R], [S] and [T] are as defined above.

**Reddit, read in full**
- r/macapps, "Raycast vs Alfred vs Spotlight after Tahoe…", 2026-05-08: https://www.reddit.com/r/macapps/comments/1t6wz22/raycast_vs_alfred_vs_spotlight_after_tahoe_what/
- r/raycastapp, "Goodbye Raycast", 2026-09-14: https://www.reddit.com/r/raycastapp/comments/1wfxkny/goodbye_raycast/
- r/MacOS, "Am I missing something, or is the Spotlight update truly terrible?", 2025-12-16: https://www.reddit.com/r/MacOS/comments/1pofyvi/am_i_missing_something_or_is_the_spotlight_update/
- r/Notion, "NOTION SEARCH IS TERRIBLE", 2025-06-15: https://www.reddit.com/r/Notion/comments/1lcbc1v/notion_search_is_terrible/
- r/todoist, "Help us improve date parsing in Todoist!", 2025-02-04: https://www.reddit.com/r/todoist/comments/1ihe691/help_us_improve_date_parsing_in_todoist/
- r/todoist, "Why Todoist Natural language… only designed for US users?", 2023-04-21: https://www.reddit.com/r/todoist/comments/12tv3g3/why_todoist_natural_language_due_datereminder_is/
- r/thingsapp, "The lack of natural language input is killing this app for me", 2025-05-08: https://www.reddit.com/r/thingsapp/comments/1ki05w5/the_lack_of_natural_language_input_is_killing/
- r/thingsapp, "Quick Entry with pre-filled date, project or area", 2024-06-18: https://www.reddit.com/r/thingsapp/comments/1dir007/quick_entry_with_prefilled_date_project_or_area/
- r/Slack, "cmd(ctrl) + K is the most useful keyboard shortcut…", 2025-12-08: https://www.reddit.com/r/Slack/comments/1phmls4/cmdctrl_k_is_the_most_useful_keyboard_shortcut/
- r/Slack, "Why is Slack's search bar so bad?", 2025-11-19: https://www.reddit.com/r/Slack/comments/1p1h4hr/why_is_slacks_search_bar_so_bad/
- r/ObsidianMD, "I finally figured out why Obsidian search is still deeply unintuitive", 2025-12-15: https://www.reddit.com/r/ObsidianMD/comments/1pmxhvh/i_finally_figured_out_why_obsidian_search_is/
- r/ObsidianMD, "Losing my mind trying to find a non-fuzzy quick switcher", 2026-03-21: https://www.reddit.com/r/ObsidianMD/comments/1rzxb8u/losing_my_mind_trying_to_find_a_nonfuzzy_quick/
- r/PowerToys, "Command Palette is actually good now", 2025-11-19: https://www.reddit.com/r/PowerToys/comments/1p1aj82/command_palette_is_actually_good_now/
- r/webdev, "What web app has a great keyboard UX?", 2025-12-23: https://www.reddit.com/r/webdev/comments/1pu471y/what_web_app_has_a_great_keyboard_ux_shortcuts/
- r/raycastapp, "Is Raycast faster than alfred yet?", 2026-01-20: https://www.reddit.com/r/raycastapp/comments/1qho1yr/is_raycast_faster_than_alfred_yet/
- r/macapps, "Alfred Vs. Raycast for a newbie", 2025-01-23: https://www.reddit.com/r/macapps/comments/1i7r7go/alfred_vs_raycast_for_a_newbie/
- r/WindowsHelp, "Keyboard shortcuts for polish letters doesn't work", 2024-10-13: https://www.reddit.com/r/WindowsHelp/comments/1g2l6vr/keyboard_shortcuts_for_polish_letters_doesnt_work/
- r/cachyos, "Polish layout, Alt+S doesn't type Ś", 2025-06-19: https://www.reddit.com/r/cachyos/comments/1lfjawv/shortcutsspecial_characters_im_on_a_polish_layout/
- r/chrome_extensions, "I open sourced the parts of Superhuman I actually used", 2026-07: https://www.reddit.com/r/chrome_extensions/comments/1upvxtp/i_open_sourced_the_parts_of_superhuman_i_actually/
- r/todoist, "Let's here some praise for Todoist" (comment), 2024-02-13: https://www.reddit.com/r/todoist/comments/1apm2oq/lets_here_some_praise_for_todoist/kq7nnp9/

**Reddit, title or snippet only**
- r/MacOS, "Tahoe Spotlight Search is Completely broken": https://www.reddit.com/r/MacOS/comments/1nn6co4/tahoe_spotlight_search_is_completely_broken/
- r/MacOS, "Spotlight Search on macOS 27.0.1 is extremely buggy": https://www.reddit.com/r/MacOS/comments/1x7o66w/spotlight_search_on_macos_2701_is_extremely_buggy/
- r/raycastapp, "V2 is out of Beta – memory usage and performance…": https://www.reddit.com/r/raycastapp/comments/1vuuura/v2_is_out_of_beta_memory_usage_and_performance/
- r/raycastapp, "High memory usage → 2GB+": https://www.reddit.com/r/raycastapp/comments/1wngil3/high_memory_usage_2gb_is_this_expected/
- r/Notion, "Does Notion still not support sequential search": https://www.reddit.com/r/Notion/comments/1pmzuvb/does_notion_still_not_support_sequential_search/

**Hacker News (quotes verified against the Algolia API where marked)**
- "macOS Tahoe", 2025-09-15/16: https://news.ycombinator.com/item?id=45252378
- "Show HN: A Raycast-compatible launcher for Linux", 2025-07-13: https://news.ycombinator.com/item?id=44551762
- "Raycast for Windows", 2025-11-23: https://news.ycombinator.com/item?id=46024754
- Notion Mail thread (Notion speed), 2025-04-15: https://news.ycombinator.com/item?id=43694692
- "Is Raycast open source at all?", 2025-02: https://news.ycombinator.com/item?id=43202110

**Essays, product writing and docs**
- Tim Boucher, "How to build a remarkable command palette", Superhuman, 2021-10-12: https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/
- Maggie Appleton, "Command K Bars", c. 2022: https://maggieappleton.com/command-bar
- Linear, "Invisible details": https://linear.app/blog/invisible-details
- Linear changelog, first-time user experience, 2019-05-09: https://linear.app/changelog/2019-05-09-first-time-user-experience
- GitHub community discussion on the Command Palette deprecation, 2025-07-17 to 2025-07-28: https://github.com/orgs/community/discussions/166528
- GitHub changelog, Command Palette deprecation, 2025-07-15: https://github.blog/changelog/2025-07-15-upcoming-deprecation-of-github-command-palette-feature-preview/
- Raycast, "A Technical Deep Dive Into the New Raycast", 2026: https://www.raycast.com/blog/a-technical-deep-dive-into-the-new-raycast
- Raycast Manual, hotkey: https://manual.raycast.com/hotkey
- Todoist help (Polish), dates and times: https://www.todoist.com/pl/help/articles/introduction-to-dates-and-time-q7VobO

**macOS 26 Spotlight and Launchpad coverage**
- 9to5Mac, 2025-06-10: https://9to5mac.com/2025/06/10/macos-26-spotlight-gets-actions-clipboard-manager-custom-shortcuts/
- MacRumors how-to: https://www.macrumors.com/how-to/do-more-with-spotlight-in-macos-tahoe/
- Mac Observer (403): https://www.macobserver.com/news/launchpad-is-gone-in-macos-26-and-users-hate-the-replacement/
- Apple Developer Forums, Launchpad request: https://developer.apple.com/forums/thread/801089
- AppleMagazine, macOS 27 and Launchpad: https://applemagazine.com/macos-27-launchpad/
- Apple Developer Forums, ⌃Space input-source revert bug: https://developer.apple.com/forums/thread/841799

**Alfred forum**
- Option+Space, hotkey behaviour: https://www.alfredforum.com/topic/19430-alfred-hotkey-set-to-command-space-but-alfred-triggering-only-via-option-space/
- "Alfred 4 losing first keystroke after using Hotkey" [T]: https://www.alfredforum.com/topic/14767-alfred-4-losing-first-keystroke-after-using-hotkey/

**Accessibility**
- WebKit bug 269026, VoiceOver on Mac and `aria-activedescendant`: https://bugs.webkit.org/show_bug.cgi?id=269026
- Headless UI issue on Safari/VoiceOver combobox options: https://github.com/tailwindlabs/headlessui/issues/2129

---

## Implications for Moduo

These are concrete requirements derived from the evidence above. Each cites its themes. Items marked *(inference)* rest on the gaps in section 5, not on direct community evidence.

1. **Open instantly and never drop a keystroke.** The bar must appear on the first frame after ⌘K or ⌘N. Characters typed before it renders are buffered into the field. *(L1, L2, P1; keystroke buffering is inference from the Alfred first-keystroke thread)*
2. **Exact title beats everything.** When the query matches the start of an object's title exactly (task, note, contact, channel, project), that object ranks first, ahead of body-text and fuzzy matches. Among equal title matches, the most recent wins. *(L4, P2)*
3. **Grouped, capped results, never a flat list.** Group results by type (Go to, Tasks, Notes, People, Messages, Actions), show a few per group, and offer "more" per group. *(P2, L4)*
4. **⌘K stays a navigator, with one route to deep search.** The first results jump to places and objects. Full-text results sit below, and one key (↓ past the last item, or a "Search all" row) opens the full results view. Don't run two engines that disagree. *(L3, P11, P12)*
5. **Never change what ⌘K or ⌘N do once shipped.** Any change to default behaviour is opt-in and announced. *(P4, X5)*
6. **Stable ranking while the user acts.** Once the user moves the selection, or after a short settle time, rows already shown don't reorder. Late async results append within their group, never above the highlighted row. Enter always runs the row that was highlighted when it was pressed. *(P2, P3; inference)*
7. **Learn from choices, visibly and reversibly.** Boost items the user picks for a given query (frecency). Allow pinning an item to a query, and allow "reset learning". *(L4, W2)*
8. **Forgiving, diacritic-aware matching.** Treat ą/a, ć/c, ę/e, ł/l, ń/n, ó/o, ś/s, ź/z and ż/z as matches, so "zolw" finds "Żółw". Tolerate one-letter typos and swaps. Never let scattered-letter matches outrank a real word or prefix match. *(L4, P8, Obsidian non-fuzzy complaint)*
9. **Fresh and reliable.** An object is findable the moment it is created or renamed, with no indexing lag. Search keeps working offline from a local index. *(P3, W6, X6)*
10. **Land on the match, not just the item.** Selecting a content hit opens the note, message or email scrolled to the matching text with the match highlighted. Each row shows a snippet with the hit marked. *(P12, X6)*
11. **Keyword search is the default; AI is a separate, labelled lane.** AI answers, if any, appear only on explicit request (a distinct row or key). They never replace or reorder keyword results, and there is no upsell inside the bar. *(P5, P6, W6)*
12. **No ⌥/AltGr+letter bindings anywhere in the bar.** Polish users type ą, ś, ż, ł and others with Option or right-Alt plus a letter. Reserve ⌘ and ⌘⇧ combinations. Avoid ⌃Space, the system input-source switch. Every bar shortcut is rebindable in Settings, and conflicts are detected and warned about. *(P8, W5)*
13. **⌘N parsing is shown, not guessed.** Recognised dates, times, projects, people and tags appear as inline tokens while typing. Any token can be removed with one keystroke (Backspace on it, or a toggle) to keep the words literal. The title shown is exactly what will be saved, so "due" can't be silently eaten. *(L5, P7)*
14. **Bilingual, 24-hour-first date grammar.** Parse Polish and English regardless of UI language: jutro/tomorrow, pon–nd/mon–sun, "15", "15:30", "1530", "15h", "25.12." with no year (meaning the next occurrence), ranges ("15-16:30") and ISO dates. A bare time means its next occurrence. Between midnight and about 4am, "tomorrow" or "jutro" means the coming day. Unit-test this as a contract. *(P7, X3)*
15. **Don't auto-parse pasted or imported text.** When ⌘N or "create task from…" is seeded from an email, message or clipboard, parse only what the user types. Seeded text stays literal unless the user accepts a suggested date. *(P7)*
16. **Capture never loses text.** Text in ⌘N survives Esc, clicking away, switching modules, app restart and crashes, as a draft that comes back when the bar reopens, with a clear "discard" option. *(inference; L7, X3)*
17. **Context-aware create.** ⌘N pre-fills the current module, project, list, contact or thread, and shows the pre-fill as a removable token. Saved presets (for example "Task → Today", "Note → Client X") can be bound to their own shortcuts. *(L7, W4, X7)*
18. **Teach shortcuts.**
    - Every command row shows its shortcut.
    - Onboarding introduces the bar first, as Linear does.
    - "?" opens a searchable shortcut sheet.
    - After a user runs a command from the bar several times, a quiet one-time hint shows its direct shortcut.
    *(L6, P9, X4)*
19. **Make the bar discoverable for people who never press ⌘K.** Show a visible search entry point in the shell. The empty state shows recent items and a few useful commands, and users' own words work as aliases ("remove" finds Delete, "usuń" finds Delete). *(P9, X2)*
20. **Act on results without opening them.** A secondary action key (for example ⌘↵ or →) offers actions for the selected object: complete or schedule a task, reply to or archive an email, copy a link, open in the side panel. *(L8, W9, X4)*
21. **Scoped search with a visible, removable scope chip.** A prefix or key narrows to one module (Tasks, Notes, Mail, People, Chat), and a saved scope narrows to a client or project. Saved searches are one keystroke away. Scope keys are configurable, the request Apple users keep making of Spotlight. *(W1, W3, X7)*
22. **Permission-aware and workspace-labelled for teams.** Results show which workspace or project they belong to, never leak items the user can't open, and stay fast in large shared workspaces. *(P1, P5, X6, X7)*
23. **Lightweight and quiet.** Keep a memory and CPU budget for the bar, and test it on large accounts. No decorative motion beyond a short open and close. Consider a compact density option. *(P1, W7)*
24. **VoiceOver works in WKWebView.** Test the bar with VoiceOver on the macOS desktop build, not just in Chrome. Keep the listbox mounted, set `aria-selected` on the active option, and announce the active row and result count through a polite live region. *(P10)*
25. **The bar is an accelerator, never the only path.** Everything it does must also be reachable by visible UI. Some users "despise" search-first interfaces and others need visual grouping for accessibility; removing browsable paths (Launchpad) caused lasting backlash. *(P4, X2)*
