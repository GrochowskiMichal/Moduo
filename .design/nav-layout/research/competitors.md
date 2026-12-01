# Nav layout research: rails, top navigation and left-panel headers

Lane for [REPLAN.md](../REPLAN.md), 2026-11-29. Each row says whether it was checked against a source this session (✓) or is from product knowledge and not re-checked (◇).

## Where the module/app switcher lives, and what sits atop the left panel

| App | Module switcher | Top of the left panel | Global items (notifications, help, account) | Checked |
| --- | --- | --- | --- | --- |
| **Slack** (2023 redesign) | Left rail: workspace tile at the top, then Home, DMs, Activity, Later, More, a Create (+) button, avatar at the bottom. Icons with a small label under each | Workspace name with ▾ (the workspace menu) and a compose icon on the right | Search and history arrows stay in a slim top bar; account and status at the rail's foot | ✓ Slack help, Engadget, Stanford IT |
| **Discord** | Server rail (icon-only, round tiles), DMs at its top | Server name with ▾ (server menu) | User panel at the sidebar's foot (avatar, mute, deafen, settings) | ◇ |
| **Microsoft Teams** | Left app bar (Activity, Chat, Teams, Calendar…), icons with labels | The app's name ("Chat") with ⋯ and New on the right, then filter pills | Top bar: search, ⋯, avatar | ✓ partly (Microsoft support: the "Chat" header and its ⋯ menu) |
| **New Outlook** | Left app bar (Mail, Calendar, People…). Moved there from the foot of the folder pane; it can't be moved back or hidden in new Outlook | "New mail" button, then folders | Top bar: search, settings, account | ✓ Microsoft Q&A, Slipstick |
| **Gmail** (Workspace) | Left rail: Mail, Chat, Meet | Compose button, then labels | Top bar: search, help, settings, apps grid, avatar | ◇ |
| **Notion** (2026 sidebar) | Tabs at the top of the sidebar itself (Home, AI chats, Meetings, Library), no separate rail | Inbox and New pinned at the sidebar's top-right; the workspace name moved to the bottom | Inside the sidebar | ✓ Notion help, "Navigate with the sidebar" |
| **Linear** | No module switcher (one product). Sidebar sections (Inbox, My issues, Workspace, Teams) | Workspace name with ▾, then search and new-issue icons on the right | In the workspace menu | ✓ partly (2024 and 2026 refresh posts: sidebar dimmed, header bars made consistent); the header shape ◇ |
| **Notion Calendar** | None of its own; it opens Notion and Mail from links | Mini-month, then calendar accounts | Top bar: date navigation, settings | ◇ |
| **Superhuman** | No sidebar by default; split-inbox tabs across the top | (Sidebar is optional and minimal) | Command palette | ◇ |
| **Arc** | Spaces switch at the foot of the sidebar (icons) | URL field | In menus | ◇ (Arc is in maintenance since The Browser Company moved to Dia) |
| **Height** | Dropped: shut down on 2025-09-24 | — | — | ✓ AlternativeTo, Shortcut |

## What the evidence says

1. **Rails belong to apps with many destinations or many workspaces.** Slack, Discord, Teams and Outlook all use one, and all of them put the current place's name, with its menu, atop the left panel. With icon-only switchers, that header is the only place the module's name is written.
2. **Apps without a rail let the left panel open on content or on the workspace.** Linear and Notion lead with the workspace (Notion now puts it at the bottom), not a module name. Moduo today matches this group: the module's name is the highlighted tab in the top bar.
3. **Vertical nav scales, horizontal nav saves room.** NN/g: left vertical navigation suits a broad or growing top level and supports scanning (eyes spend about 80% of the time on the left half), at the cost of a lower content-to-chrome ratio. Seven labelled tabs fit a top bar at 1024 px, so Moduo isn't at the point where a top bar runs out of room.
4. **Labels drive discoverability, not position.** NN/g's discoverability point is about navigation being visible and labelled, not hidden. A labelled top bar is already as discoverable as a labelled rail; an icon-only rail is less discoverable than either.
5. **A forced move is resented.** Outlook moved its switcher to a left bar and users asked for months to move it back; new Outlook offers no choice. Slack collapsed the workspace stack and got criticism for making other workspaces harder to see. Both point the same way for Moduo: if it's offered at all, offer it as a choice and keep today's layout as the default.

## Sources

- [An overview of Slack's new design](https://slack.com/intl/en-au/help/articles/16764236868755-An-overview-of-Slacks-new-design)
- [Engadget: Slack's latest redesign](https://www.engadget.com/slacks-latest-redesign-has-a-dedicated-dm-tab-and-a-discord-style-activity-view-130032154.html)
- [Stanford UIT: Slack redesign, sidebar](https://uit.stanford.edu/service/slack/redesign2023/sidebar)
- [TidBITS on the Slack redesign](https://tidbits.com/?p=64071)
- [Microsoft Tech Community: new location for the Mail, Calendar, People modules](https://techcommunity.microsoft.com/blog/outlookglobalcustomerservice/new-location-for-the-mail-calendar-people-and-other-modules/3596278)
- [Slipstick: the app bar in Outlook](https://www.slipstick.com/outlook/app-bar-outlook-com/)
- [Microsoft Q&A: move the toolbar back to the bottom of the left pane](https://learn.microsoft.com/en-us/answers/questions/4617774/can-we-move-the-toolbar-back-to-bottom-of-left-sid)
- [NN/g: vertical navigation](https://www.nngroup.com/articles/vertical-nav/)
- [Notion help: navigate with the sidebar](https://www.notion.com/help/sidebar)
- [Microsoft support: the new chat and channels experience in Teams](https://support.microsoft.com/en-us/topic/d1036ef9-8295-41e4-848a-cb92e3431912)
- [Linear: behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh)
- [AlternativeTo: Height shuts down by September 2025](https://alternativeto.net/news/2025/3/height-project-management-tool-to-shut-down-by-september-2025)
