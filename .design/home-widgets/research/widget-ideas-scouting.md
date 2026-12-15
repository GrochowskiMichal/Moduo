# Widget ideas scouting (2026-12-08)

New widget ideas from real products, checked against `round-2-catalogue.md` (W01 to W51), `REPLAN.md` and Lane 3 of `platforms-and-competitors.md`.

**Provenance labels**
- **Seen (page)**: the page was opened this session.
- **Seen (excerpt)**: the URL came back in a search this session and its excerpt was read, but the page itself was not opened.
- **Known**: from prior knowledge, not checked this session.

**Flags**
- **Outside data**: needs data Moduo doesn't have (health, music, money or markets, system stats, screen time). Moduo has no finance module and won't.
- **Brand**: animated or decorative, so it may collide with brand decision 53 (nearly all effects blocked). Flagged, not argued around.
- **Habits parked**: depends on Habits, parked since 2026-10-21 (W47).
- **Extends Wnn**: overlaps a catalogue widget. It's kept only because the source adds a new face or behaviour.

Popularity is given only where it was visible: Operations (122 followers, 102 upvotes, ended #14 on its launch day) and Reflect New Tab (362 followers). Everywhere else it was not visible.

---

## Section 1: found ideas (41)

| # | Idea | Where seen | What it does there | Why people like it | Moduo twist (reading across modules) | Notes |
|---|---|---|---|---|---|---|
| 1 | On this day | Day One widgets. Seen (page): https://dayoneapp.com/guides/day-one-ios/day-one-widgets-for-ios/ | Shows journal entries from this date in past years. | Memory and continuity at no effort. Popularity not visible. | "A year ago today": the client you first met, the project you kicked off, the decision you made, what you shipped. It draws on calendar, contacts, chat decisions, tasks done and notes. | New |
| 2 | Daily prompt | Day One widgets. Seen (page): same URL | A daily writing prompt. | Removes the blank page. | The prompt comes from yesterday's loose ends: "Your call with Acme has no notes", "Mia asked about the brief in chat, no reply". One tap opens the item. | New; close to W17's after-meeting state, but daily and across modules |
| 3 | Daily intention | Momentum. Seen (excerpt): https://momentumdash.com/blog/improve-daily-focus | Asks for your main focus today; it clears each morning. | One honest line beats a list. | The answer can be linked to a task, project or client, and it shows up in Done (W42) and Weekly review (W43) as "said vs did". | New; different from W09, which is a queue |
| 4 | Daily shutdown | Sunsama. Seen (excerpt): https://www.sunsama.com/features/daily-planning-and-shutdown and https://help.sunsama.com/docs/usage-guides/daily-highlights/. Akiflow Rituals. Seen (excerpt): https://product.akiflow.com/help/articles/0805246-rituals | An end-of-day flow that reviews the day and closes it, with a reminder at a set time. | It lets the day end. A first-class ritual in Sunsama. | Moduo can close the day across modules: unfinished tasks to roll, mail still owed a reply, follow-ups not sent, meetings with no notes, tomorrow's first event. Then "Day closed". | New; the daily twin of W43 |
| 5 | Healthy range band | Gentler Streak Activity Path. Seen (excerpt): https://docs.gentler.app/understanding-your-activity-path/interpret-the-activity-path and https://docs.gentler.app/using-gentler-streak-widgets/overview-of-available-gentler-streak-widgets | A green band of your recommended range, a dotted line of what you actually did; the widget says within, below or above. | Kind, not a target to beat. | Apply it to work load, not fitness: your usual band of meeting hours, planned task time and mail volume, against this week. "Above your range since Tuesday." | A face for W07/W08; needs no health data |
| 6 | Contribution heat grid | GitHub-style trackers (HabitKit guide; TickTick habit heat map). Seen (excerpt): https://habitkit.app/help/guides/github-style-habit-trackers and https://help.ticktick.com/articles/7055780404896202752 | A year of days as squares, shaded by volume. | A missed day is one empty square, not a broken streak. | Per client or person: every touch (mail, chat, meeting, task done for them) in one grid. Gaps show where a relationship went quiet. | New; could become a W20 Portfolio row face |
| 7 | Day pixels | Daylio Year in Pixels. Seen (excerpt): https://habitkit.app/help/guides/github-style-habit-trackers and https://year-in-pixels.com/year-in-pixels-apps/ | Each day of the year coloured by mood. | The whole year in one mosaic. | Colour each day by what it was, worked out with no input: meeting-heavy, deep work (Focus time), shipping (many tasks done), quiet. | New; uses existing data only |
| 8 | Time versus done | Indify Life Progress Bar. Seen (page): https://indify.co/. Life Widget. Seen (excerpt): https://www.lifewidget.app/ | Bars for how much of the day, week, year or life has passed. | It makes time feel physical. | Two bars for one project, retainer or quarter: time elapsed, and work done (tasks closed). "60% of the time gone, 35% done" is an early warning. | A face for W25 |
| 9 | Weeks grid | Memento mori apps (mori, Your Life Weekly). Seen (excerpt): https://mori-the-app.com/ and https://www.yourlifeweekly.com/ | Life as about 4,680 week squares; past weeks filled in. | Perspective. Many small paid apps exist, and widgets are often the paid part. | Narrow it to the year or quarter: each past week shaded by what you shipped or who you met, and weeks left until a project's end. | New; the "life" version is a personal choice, so offer it but never as the default |
| 10 | Days since | Reflect New Tab, age in real time. Seen (page): https://www.producthunt.com/products/reflect-new-tab-for-chrome (362 followers) | Your age ticking live. | A playful, personal number. | The reverse of Countdown (W46): days since your last touch with a client, since a deal moved, since the last release, since you last saw a teammate in a meeting. | New |
| 11 | Matrix | TickTick Eisenhower Matrix widget. Seen (excerpt): https://help.ticktick.com/articles/7055780404896202752 | Tasks in four quadrants, urgent by important. | A classic way to triage. | Urgency comes from due dates and meeting times; importance comes from client and priority. Flagged mail and chat asks fall into the same four boxes. | A face for W37 View |
| 12 | At risk | Motion. Known | Flags tasks that won't be done by their due date given the schedule. | Warns before it's late, not after. | Deadlines that can't fit: estimates set against free calendar time before the due date. "Acme deck: 6h needed, 2h free before Thu." | New; W05 counts down and W06 looks back, this predicts |
| 13 | Files for the next meeting | Fantastical. Seen (excerpt): https://flexibits.com/fantastical | Quick access to files you need for your next meeting or task. | Saves the hunt before a call. | The attachments and notes linked to the meeting's people, client and thread: the last deck sent to them, the open doc. | Extends W17 (before state) |
| 14 | Agent output pin | TerminalWidget (script output, sparklines and images in widgets). Seen (excerpt): https://www.producthunt.com/products/terminalwidget. Crest (Claude Code answers in the notch). Seen (excerpt): https://www.producthunt.com/products/crest-3 | Any script's latest output shown as a widget. | Your own data, glanceable. Popularity not visible. | Pin one D.I.'s latest run: a summary, a number or a small chart, rerun on its schedule. "Overnight mail triage: 4 need you." | New; the agents Board lists agents, this shows one agent's result |
| 15 | Ask this page | BaseTab AI (chat with Claude, ChatGPT or Gemini in a widget). Seen (excerpt): https://www.producthunt.com/products/basetab-ai | A chat box on the dashboard. | No context switch. | Scoped to the page's Hub: "What did we promise Acme last month?" is answered from their mail, chat, notes and decisions, with links. | New; must use the plain look, no AI colour or badge |
| 16 | Link shelf | Operations (project cards with links, notes and a browsable bookmark library). Seen (page): https://www.producthunt.com/products/operations (102 upvotes, ended #14, 122 followers) | Groups links by project instead of by topic. | The maker says it works because the unit of organising matches the unit of work. | Every outside link mentioned in a client's mail, chat, notes and tasks, gathered and deduped: Figma, Drive, staging URLs. | Extends W26 Files and W40 Link card |
| 17 | Snippets | Operations (vault for snippets). Seen (page): same URL | Text you keep copy-pasting, one click away. | Small, constant time saver. | Saved text blocks for mail and chat: booking link, company address, standard replies. They're the same blocks the mail composer uses. | New; never for secrets or tokens (the repo and app rule) |
| 18 | Counter | Indify Counters. Seen (page): https://indify.co/. Operations water tracker. Seen (page) | A number you tap up. | Satisfying and simple. | A tally that belongs to a task or goal: "Outreach calls 7/20" ticks the task's progress, and the count lands in Weekly review. | New |
| 19 | Resurface | Daily quote widgets (Indify, Dashly, Momentum). Seen (page): https://indify.co/ | A quote a day. | A small daily lift. | Your own words instead of a stranger's: a highlighted line from your notes, an old decision, or a client's thank-you from mail, resurfaced one per day. | New |
| 20 | Team postcards | Locket (live photos from friends on the Home Screen). Seen (excerpt): https://www.producthunt.com/products/locket-widget. Bubbl (friends' thoughts and statuses). Seen (excerpt): https://www.producthunt.com/products/bubbl-widget | Friends' photos or one-liners appear on your Home Screen. | A portal to people you care about. | Teammates post one photo or line ("on site at Acme today"), seen on each other's Home, and it fades after a day. | Extends W28 Team now and W13 My status |
| 21 | Pass a note | Peek-a-Doodle (doodles that appear on a friend's Home Screen). Seen (excerpt): https://www.producthunt.com/products/peek-a-doodle-for-ios-ipados | Draw something and it lands on their Home. | A personal surprise. | Leave a sticky on a teammate's Home: thanks for a task, a heads-up before a meeting. It links to the item. | New; fits "async multiplayer" |
| 22 | Help signal | Cercle (a signal to your closest friends). Seen (excerpt): https://www.producthunt.com/products/cercle | One tap alerts your closest people. | Low-friction asking. | Mark a task blocked with "Need a hand", and it shows on chosen teammates' Home with the task and its context. | Close to W29 Up for grabs, but for a task you still own |
| 23 | Pets and aquariums | Tab Widgets pixel pets. Seen (excerpt): https://tabwidgets.com/blog/best-new-tab-extensions. Aquarium widgets. Seen (excerpt): https://www.producthunt.com/products/aquarium-widgets | Animated creatures you play with or watch. | Delight and calm. | A creature that reacts to the day: settles at inbox zero, perks up when tasks close. | Brand |
| 24 | Focus garden | Focus Garden (focused time grows a garden; gentle streak with freezes). Seen (excerpt): https://play.google.com/store/apps/details?id=com.focusgarden.focus_garden. Forest. Known | Focus sessions grow plants. | A visible reward that isn't a number. | Each plant is a project or client grown by Focus time on its tasks, so the garden shows where your attention went. | Brand if animated; a still illustration may pass. Uses Focus (W10), not Habits |
| 25 | Moodboard | Widgetsmith Prints (a photo stack like instant prints). Seen (excerpt): https://apps.apple.com/us/app/widgetsmith/id1523682319 | Your photos as a flippable stack of prints. | Tactile and personal. | A project's recent images from attachments, mail and chat, as a stack of prints. Useful for design and agency work. | Extends W41 Picture |
| 26 | Live page | Plash (a website as your desktop wallpaper, reloaded on an interval). Seen (excerpt): https://favtray.com/guides/mac-dashboard-apps | Any web page, live. | Your hosted dashboard, always visible. | A client's staging site or status page, live, on their Hub page. | Extends W40; outside data in the sense that it's a third-party page |
| 27 | Faces by time of day | Widgetsmith time-based widgets; Watchsmith triggers. Seen (excerpt): https://apps.apple.com/us/app/watchsmith/id1483088503 | One slot shows different widgets at set times. | More from one spot. | Mornings show Today, afternoons Waiting on, evenings Shutdown (#4). It's predictable because the user sets the schedule. | Collides with H9 stacks (later) and REPLAN's rejection of self-reordering; raise only as a later option |
| 28 | Drop shelf | Recall for Mac (temp shelf among other tools). Seen (excerpt): https://www.producthunt.com/products/recall-for-mac | Somewhere to park a file for a moment. | Less desktop clutter. | Drop a file, link or text on Home, then file it later into a task, note or client, or let it sit until Shutdown asks. | Extends W31 Quick capture to files |
| 29 | People who matter | Spark Priority widget. Seen (excerpt): https://sparkmailapp.com/help/tips-tricks/spark-widgets-on-ios16 | Mail from priority senders only. | Signal without the inbox. | Mail and chat from key clients and chosen people in one list, plus their open tasks, so channel doesn't matter. | New; W49 is mail only and W50 is chat only |
| 30 | Time-left disc | Tiimo visual timeline and timer widgets. Seen (excerpt): https://www.tiimoapp.com/ and https://www.tiimoapp.com/faq/widgets | A shrinking shape shows time left in the current block. | Time you can see, built for ADHD brains. | Time left in the current meeting or scheduled task block, then what's next, as one shrinking disc. | A face for W01/W02 |
| 31 | Wall mode | StandBy (Things and Fantastical show widgets when an iPhone is on its side and charging). Seen (excerpt): https://culturedcode.com/things/blog/2023/09/interactive-widgets-and-more/ and https://flexibits.com/fantastical | Big, glanceable widgets for a phone on a stand. | A bedside or desk clock that's also useful. | A Home layout for a second screen: a huge next meeting, Focus timer, team now, readable across the room. | A mode, not a widget; desktop-only rules apply |
| 32 | Next gap | Breathing and mindfulness widgets (Oak, Waking Up). Known | One tap starts a short session. | Gentle and quick. | The next free slot of 15 minutes or more today, with "Block it" (as focus or a break). Back-to-back days get a quiet nudge. | Close to W07 Day load; this is the next gap, not the total |
| 33 | Metric tile | KWGT (formula-driven custom widgets). Known. Linear dashboards' metric blocks (in Lane 3) | One number you define, styled your way. | Total control. | Any saved view counted, with a small trend: "Open tasks for Acme 12, down 4 this week", "Unreplied client mail 3". | A face for W37 View |
| 34 | My promises | Follow-up nudges in mail (Gmail nudges, Superhuman reminders). Known | Reminds you about mail you haven't answered or followed up. | Catches what slips. | Commitments you made in sent mail and chat ("I'll send it Friday"), found by a D.I. and offered as tasks with the due date filled in. | New; W14 is their side and W15 is assigned work, this is your own word |
| 35 | Daylight | Sun and moon widgets. Known | Sunrise, sunset and moon phase. | A calm sense of the day. | Daylight left set against work left today, and daylight in the cities of the people you meet. Worked out locally, no service. | New, small; fits beside W44/W45 |
| 36 | Going cold | Relationship strength in Attio, folk and Clay. Known | A score for how warm a relationship is, from interaction history. | Know who to call before they drift. | A strength meter per contact from mail, chat, meetings and tasks; the 1×1 shows the one cooling fastest. | Extends W21 People to reach |
| 37 | System stats | Tell (system stats as 3D objects). Seen (excerpt): https://www.producthunt.com/products/tell-2. Stats. Seen (excerpt): https://mac-stats.com/. Übersicht. Seen (excerpt): https://tracesof.net/uebersicht-widgets/ | CPU, memory, network and battery. | Nerdy satisfaction. | None worth building. | Outside data; Brand (3D) |
| 38 | Screen time | Opal widget. Seen (excerpt): https://apps.apple.com/us/app/opal-screen-time-control/id1497465230. Nothing OS screen time and pedometer widgets. Seen (excerpt): https://en.namu.wiki/w/Nothing%20OS | Time on your phone and apps. | Accountability. | Moduo's honest version is time in meetings against time in Focus, which W11 Time covers. | Outside data |
| 39 | Now playing | MD Vinyl and Music Widget. Seen (excerpt): https://www.producthunt.com/products/md-vinyl-2 and https://www.producthunt.com/products/music-widget-for-apple-music-on-macos | The current track as a record or player. | Beautiful and tactile. | At most a link from Soundspace (W12). | Outside data |
| 40 | Steps and health | Timedash (time, date, weather and steps in one). Seen (excerpt): https://www.producthunt.com/products/timedash-widget/alternatives. Gentler Streak. Seen (excerpt) | Activity numbers. | Health at a glance. | None; #5 borrows the shape without the data. | Outside data |
| 41 | Markets | Dashly (market charts). Seen (excerpt): https://www.producthunt.com/products/dashly-3. Tart Finance. Seen (excerpt): https://www.producthunt.com/products/tart-finance-3 | Stock prices and watchlists. | Traders check constantly. | None. | Outside data; finance is out of scope for good |

Also seen this session, already in the catalogue: Slack's Catch Up, Status and Launcher widgets (W50, W13, W38), Fantastical Openings (W18), Cardhop birthdays (W24), Notion Calendar and Superhuman calendar widgets (W02, W03), the Up Next countdown (W02), Pomodoro (W10), team time zones (W23).

---

## Section 2: the 12 most promising, ranked

**Rule.** Every idea must pass three tests:
1. It isn't already in the catalogue as a widget. A face for an existing widget counts, but ranks lower.
2. It needs no outside data.
3. It reads two or more modules.

Among those, ranking is by how often it would earn a look on an ordinary workday, then by how hard it would be to get the same thing elsewhere.

1. **Daily shutdown (#4)**: 2×2, grows to 4×4. It's the end-of-day twin of Today and the daily cousin of Weekly review. It gathers what's still open across Tasks, Mail, Chat and meetings (tasks to roll, replies owed, follow-ups, meetings without notes, tomorrow's first event) and ends on "Day closed". Sunsama treats this as the core ritual. Only an all-in-one can close the day across every channel.

2. **At risk (#12)**: 2×1, 2×2. It lists deadlines that won't fit: estimates set against free calendar time before each due date. Deadlines (W05) counts down and Slipped (W06) looks back, but nothing predicts. This is the clearest case of Tasks plus Calendar being worth more than either alone.

3. **My promises (#34)**: 2×2. A D.I. finds commitments you made in sent mail and chat and offers each as a task with the date filled in. It completes the pair with Waiting on (theirs) and On my plate (assigned), so all three sides of "who owes what" are covered. Each suggestion needs one-step accept or dismiss.

4. **Relationship heat grid (#6)**: 2×1 per client or person, and 4×2 as a Portfolio face. Every touch (mail, chat, meeting, task done for them) goes into one contribution grid. A quiet gap reads at a glance in a way a "last touch: 23 days" line never does. It's the spine made visible.

5. **People who matter (#29)**: 2×2. Mail and chat from key clients and chosen people in one list, with their open tasks. Inbox (W49) and Catch up (W50) each see one channel; this sees the person. It suits agency-first work, where five clients matter more than 200 unread.

6. **Healthy range band (#5)**: a face for Day load and Week ahead at 2×1, and a strip at 8×2. Meeting hours, planned task time and mail volume sit against your own usual band, and the widget says within, below or above. Gentler Streak shows that a band feels kinder than a target. It needs no health data, only Moduo's own.

7. **On this day (#1)**: 2×2. "A year ago today" across the spine: who you first met, what you kicked off, what you decided, what you shipped. It's low effort and high warmth, and it gets better the longer someone uses Moduo. That's a retention hook no single-module app can copy.

8. **Agent output pin (#14)**: 2×1, 2×2. It pins one D.I.'s latest result (a line, a number, a small chart) and reruns it on the D.I.'s schedule. The agents Board shows who is working; this shows what one agent found. It turns agents from a page you visit into something that's simply there.

9. **Loose-ends prompt (#2)**: 2×1. Each morning there's one prompt built from yesterday's gaps: a meeting with no notes, an unanswered question in chat, a task you touched but didn't finish. One tap opens the item. It's small and quiet, with one line a day.

10. **Days since (#10)**: 1×1, 2×1. The reverse of Countdown: days since your last touch with a client, since a deal moved, since the last release. A big number works well at 1×1 and fits the faces work (H35 display numbers).

11. **Time versus done (#8)**: a face for Project progress at 2×1. Two bars for a project, retainer or quarter: time elapsed and work done. When the first runs ahead of the second, you see it weeks before a deadline slips.

12. **Next gap (#32)**: 1×1, 2×1. It shows the next free slot of 15 minutes or more today, with "Block it" for focus or a break. It's the most actionable single fact in a busy day, and it complements Day load's total.

**Runners-up**:
- Moodboard (#25), strong for design and agency clients.
- Link shelf (#16).
- Pass a note (#21).
- Matrix face (#11).
- Day pixels (#7).
- Resurface (#19).

---

## Section 3: what makes widgets loved or abandoned

**Loved**
- **They save a tap.** In the Product Hunt thread on great home screen widgets, people keep widgets that save a tap or two and show just enough at a glance; anything more feels overwhelming. Seen (page): https://www.producthunt.com/p/general/what-makes-a-great-home-screen-widget-in-2025
- **They act in place.** The iOS 17 interactive-widget wave (Things, Tiimo, Structured, the Patterns habit tracker) made checking off in the widget the expected behaviour. Seen (excerpt): https://culturedcode.com/things/blog/2023/09/interactive-widgets-and-more/ and https://help.structured.app/en/articles/330498
- **They match how people work.** The Operations maker says people leave bookmark tools because "bookmarks don't match how I think": they work by project, not topic. That backs Hub-scoped pages (W19). Seen (page).
- **They ride an existing habit.** Operations commenters liked that a new tab is already a reflex. Home works the same way when it's where the app opens. Seen (page).
- **Gentle beats strict.** Focus Garden offers streak freezes; Gentler Streak shows a range band instead of a goal. Being forgiving keeps people coming back. Seen (excerpt).
- **Personal meaning sells.** There are dozens of life-in-weeks, countdown and progress apps, and widgets are often the paid tier (Your Life Weekly sells widgets as premium). Seen (excerpt).
- **People content sticks.** Locket, Bubbl and Peek-a-Doodle put people, not data, on the Home Screen. Seen (excerpt).

**Abandoned**
- **Stale or empty widgets.** Users report Structured widgets going empty, the Spark widget not updating until the app opens, and Notion Calendar's widget not refreshing. One stale widget teaches people to stop looking. Seen (excerpt): https://www.reddit.com/r/structuredapp/comments/1iifnv6/switching_to_tiimo/, https://www.reddit.com/r/SparkMail/comments/1dpv78g/does_the_widget_ever_show_newly_arrived_mail/ and https://www.reddit.com/r/Notion/comments/1cz5825/can_ios_widget_of_notion_calendar_update/
- **Things that move by themselves.** Smart Stack users complain about widgets they didn't add appearing in their stacks, and switch the suggestions off. This matches REPLAN's rejection of self-reordering. Seen (excerpt): https://www.reddit.com/r/iOSBeta/comments/nwn12b/keep_getting_random_widgets_added_to_my_smart/
- **Duplicates of something built in.** One r/nosurf tester uninstalled Opal because the built-in Screen Time did most of it free. Seen (excerpt). For Moduo, a widget that only repeats a module page earns less than one that joins two modules.
- **Cost.** Under CoolDock's launch, a commenter's first question was the battery and CPU cost of 160 live widgets. Seen (excerpt). Live faces need a quiet refresh budget.

**Customisation, faces and the collage risk**
- Customisers (Widgetsmith, Indify, WidgetBox, KWGT, Tabliss, Bonjourr) win on fonts, colours and themes. People build "aesthetic" Home screens and share them. Seen (excerpt and page).
- The risk is a collage: every widget in its own style looks like a scrapbook, not a tool. The answer seen in the best apps is one style system with a few faces per widget, not free styling per tile. That fits Moduo's token rule and the faces work (H30 to H43).
- Customise content, not chrome: which list, which client, which number. That's where the cross-module twists live (#11 and #33 are faces of View).
- Ambient and animated pieces (pets, aquariums, 3D stats, growing gardens) delight in launches, but they clash with a quiet tool and with brand decision 53. A still illustration that changes state is the most such a widget should do.
