// Draft parts of data.js that don't depend on the research lanes (merged into data.js at the end).
window.STATIC = {
  grammar: {
    cols: [
      { k: "1", w: "Home, everything" },
      { k: "2", w: "Notes" },
      { k: "3", w: "Tasks" },
      { k: "4", w: "Calendar" },
      { k: "5", w: "Email" },
      { k: "6", w: "Contacts" },
      { k: "7", w: "Chat" },
    ],
    rows: [
      { k: "⌘1–7", w: "alone", cells: ["<b>Go to Home</b>", "<b>Go to Notes</b>", "<b>Go to Tasks</b>", "<b>Go to Calendar</b>", "<b>Go to Email</b>", "<b>Go to Contacts</b>", "<b>Go to Chat</b>"] },
      { k: "⌘K", w: "Search, then a number", cells: ["<b>Everything</b>Every module, places, commands", "<b>Notes</b>Titles and text", "<b>Tasks</b>Tasks and projects", "<b>Calendar</b>Events, past and future", "<b>Email</b>Mail, with dates and has:", "<b>Contacts</b>People and companies", "<b>Chat</b>Conversations and messages"] },
      { k: "⌘N", w: "New, then a number", cells: ["<b>Task in your Inbox</b>Quick capture's job", "<b>Note</b>Opens the editor", "<b>Task</b>Again: Project", "<b>Event</b>The composer; again: Booking link", "<b>Email</b>Opens the composer", "<b>Person</b>Again: Company", "<b>Message</b>Again: Channel"] },
    ],
    note: "⌘K or ⌘N alone works on the module you're in. Inside the bar the numbers switch module; holding ⌘ shows them. ⌘K and ⌘N swap the verb and keep what you typed.",
  },
  siblings: [
    ["“Search at the bottom bar is global and always will be. We have tabs inside it that can filter modules if needed. By default it should open filtering by calendar.”", "Calendar C37, 29 Nov", "One search for the whole app that opens on the module you're in (call 2 a). Results stay in the bar (call 10)."],
    ["“/ follows the app (⌘K on Events)”", "Calendar C55 a, 8 Dec", "`/` opens Search on the module you're in, everywhere (call 10)."],
    ["“Maybe we should work on the cmd+k popup to make it great for all kinds of potential links, not force something unique here?”", "Calendar C27, 29 Nov", "Linking anything to anything goes through the bar (call 34)."],
    ["“Exactly like the new-event box”; “task …” at the start makes a session", "Calendar C10 a, 29 Nov", "New → Event in the bar is Calendar's composer (calls 6, 23)."],
    ["“Ok for now, but with the cmd+k changes that I want to explore it could change in the future.”", "Calendar C38, 29 Nov", "The new-event box may change with this plan; nothing here changes it."],
    ["“Yes, but as an offer. Better to make the user click once than automatically link something unrelated.”", "Mail 32 a, 26 Nov", "What you create while something is open is offered as a link, not linked (call 33 now recommends b)."],
    ["“…it should be changed in settings. It's where keyboard shortcuts should be edited for all modules.”", "Mail 21 a, 26 Nov", "Settings → Keyboard is the one place; presets per module (call 16)."],
    ["Search · Quick capture · New in every module, about the module you're in; “⌘K stays app-wide”", "Mail 49 a, 26 Nov", "Superseded twice: Live capsules moved New and Search to the top bar, and C37 made the one Search open on the module you're in (call 2)."],
    ["Mail asks for its verbs, with their keys and old names, to be findable in Search", "Mail 168, open", "Commands carry synonyms (call 12)."],
    ["Mail waits for this sheet before its last block", "Mail 149, open", "Mail follows whatever you decide here."],
    ["Welcome email tip: “Press ⌘K to find anything, or ⌘N to add anything.”", "TX-9a copy, merged 8 Dec", "⌘N adds anything (calls 4, 6). The email is right if Quick capture retires."],
    ["⌘N on Home belongs to the bar", "Home H14 a", "Settled (call 6)."],
    ["Home pages have names and can be about a project, client, person or tag", "Home H6 b, H7 b", "“Here” on a scoped page is its subject (call 21); pages are places in Search (call 26)."],
    ["Hide a tab; “A hidden module's ⌘ number still opens it.”", "Onboarding AO-9 (built)", "Numbers count the modules you may use (call 8)."],
    ["⌘+ ⌘− ⌘0 are desktop zoom", "Themes TH-6 (built)", "⌘0 can't be Home (call 1)."],
    ["New and Search in the top bar's right group, New first; Quick capture: “remove it or drop its button, whichever is better”", "Dock DI3 (built, LC-3)", "Button placement settled (call 17); Quick capture is call 4."],
    ["Snooze is H in Chat's Catch up; ⌘N in Chat = New message", "Chat final plan, calls 27, 11 (open)", "One key for putting off (call 31); Message type (call 23)."],
  ],
};
