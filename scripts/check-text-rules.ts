/**
 * Text rules for `lint:tw` (DS-6, tasks-v3 AC14.1; calls 40 and 46a). Two
 * guards a per-line regex can't express, plus their one-line shapes:
 *
 * 1. **Text is never rotated** (call 46a). `writing-mode` / `text-orientation`
 *    and sideways values fail anywhere. A 90° / 270° rotation (`rotate-90`,
 *    `-rotate-90`, `rotate-[90deg]`, `rotate(90deg)`) fails unless the element
 *    it sits on is an icon: an `<svg>`, a lucide import, or a tag named
 *    `…Icon` / `Chevron…` / `Arrow…` / `Caret…`. A turned chevron is a glyph;
 *    a turned label is not.
 * 2. **Small caps never carry people's words** (call 40). `Eyebrow` and the
 *    menu labels built on its recipe are for fixed chrome only. Each one whose
 *    children hold an expression (`{name}`) must be on the reviewed allowlist
 *    below, unless the expression is plainly not words (a string literal, a
 *    count, a `.length`). A group named by a person uses `GroupHeader`
 *    (sentence case). `eyebrowVariants()` outside `src/components/ui` has the
 *    same rule. `capitalize` and `font-variant` small caps fail anywhere.
 */

type TextHit = {
  line: number;
  column: number;
  pattern: string;
  match: string;
  /** The allowlist key a small-caps hit is filed under. */
  expr?: string;
};

// ── shapes ───────────────────────────────────────────────────────────────────

const ROTATION =
  /(?<![\w-])-?rotate-(?:90|270|\[-?(?:90|270)deg\])(?![\w-])|rotate\(\s*-?(?:90|270)deg\s*\)|\brotate\s*:\s*["'`]-?(?:90|270)deg/g;

const VERTICAL_TEXT =
  /\[(?:writing-mode|text-orientation):[^\]]*\]|\bwritingMode\s*:|\btextOrientation\s*:|\b(?:vertical|sideways)-(?:rl|lr)\b/g;

const SMALL_CAPS_SHAPES =
  /\[font-variant(?:-caps)?:[^\]]*\]|\bfontVariant(?:Caps)?\s*:|(?<=["'`\s])capitalize(?=["'`\s])/g;

/** Labels that wear the eyebrow recipe (small caps) on their children. */
const SMALL_CAPS_TAGS = [
  "Eyebrow",
  "DropdownMenuLabel",
  "ContextMenuLabel",
  "SelectLabel",
  "WidgetSectionLabel",
];

/** Wrappers that put one prop into small caps: checked at every call site. */
const SMALL_CAPS_PROPS: Record<string, string> = { Field: "label", CommandGroup: "heading" };

// ── the reviewed allowlist ───────────────────────────────────────────────────
//
// `file → expressions` whose small caps were checked and hold fixed chrome
// (a section name the app chose, a weekday, a kind of thing), never a name a
// person typed. Each entry excuses ONE site: list an expression twice for two
// sites, so a generic name (`label`) can't excuse the next site in the same
// file, and a test fails when a file has fewer sites than its entries. Add an
// entry only after checking where the value comes from; a user word moves to
// `GroupHeader` instead. Paths outside Tasks also sit here because DS-5's
// sweep of the other modules was retired (tasks-v3, 2026-10-10): each one is
// read again when its module is rebuilt.
const SMALL_CAPS_CHROME: Record<string, string[]> = {
  // Home's gallery (HW-5): the list's head, a category name from
  // `registry/gallery.ts` or "N found".
  "src/features/dashboard/ui/gallery-dialog.tsx": ["listLabel"],
  // Settings: section and nav-group names the app defines; platform names;
  // the "This device" tag.
  "src/features/settings/settings-modal.tsx": ["group.label"],
  "src/features/settings/sections/api-keys-section.tsx": ["label"],
  "src/features/settings/sections/appearance-section.tsx": ["label"],
  "src/features/settings/sections/workspace-section.tsx": ["label"],
  "src/features/settings/sections/preferences-section.tsx": ["label"],
  "src/features/settings/sections/integrations-section.tsx": ["platform"],
  "src/features/settings/appearance/picker-row.tsx": ["tag"],
  // Tasks: no small caps any more (Focus since TV-F7; the Timeline's month
  // names are sentence case since TV-TL1).
  // Calendar: Plan's groups ("From earlier", "Due this week", …), a weekday on
  // the booking page.
  "src/features/calendar/ui/calendar-tasks-panel.tsx": ["title"],
  "src/features/calendar/booking/sentence-ui.tsx": ["parts.weekday"],
  // Spine: module names and relation kinds.
  "src/features/spine/ui/entity-hub.tsx": [
    "section.label",
    "RELATION_KIND_LABELS[row.relationKind]",
  ],
  // Contacts: the A–Z index letter; linked-section names ("Tasks", "Notes").
  "src/features/contacts/ui/contact-directory.tsx": ["letter"],
  "src/features/contacts/ui/linked-sections.tsx": ["label"],
  // Dashboard: entity types, relation kinds, widget sections.
  // Hub (HW-30): a block's name ("Open tasks, 1 late", "Latest"), the meeting
  // line ("Next meeting, in 50 min", "No meeting booked") and an item's kind
  // ("Note", "File"), all the app's own words from `hub.ts`.
  "src/features/dashboard/ui/widgets/hub-widget.tsx": ["label", "cap", "cap", "kind"],
  "src/features/dashboard/ui/widgets/hub-expanded.tsx": ["label", "cap", "kind"],
  // Activity (HW-35): the day labels ("Today", "Yesterday", "Earlier"), the
  // app's own words from `activityDay`.
  "src/features/dashboard/ui/widgets/activity-parts.tsx": ["day"],
  // Upcoming (HW-50): the day labels ("Earlier", "Today", "Wed 16 Dec",
  // "Later"), the app's own words from `upcomingDays`.
  "src/features/dashboard/ui/widgets/upcoming-parts.tsx": ["label"],
  // Month (HW-52): a day's label beside the month ("Today, Monday 14
  // December", "Wednesday 16 December"), the app's own words from `dayHeading`.
  "src/features/dashboard/ui/widgets/month-parts.tsx": ["label"],
  // Agenda (HW-51): the day labels ("Today", "Tomorrow", "Wed 16 Dec"), the
  // app's own words from `agendaDays`.
  "src/features/dashboard/ui/widgets/agenda-widget.tsx": ["label"],
  "src/features/dashboard/ui/widgets/widget-primitives.tsx": ["children"],
  // Today (HW-12): the countdown ("In 50 min", "Now", or Agenda's day name
  // when today is done) and the 8×2 lane names ("Meetings", "Personal",
  // "Your work"), all the app's own words.
  "src/features/dashboard/ui/widgets/today-widget.tsx": [
    "label ?? startsInLabel(item, nowMs)",
    "l.name",
  ],
  // Up next (HW-13): the countdown ("In 50 min", "Now, 18 min left", "Next
  // task"), the app's own words from `upNextLabel`.
  "src/features/dashboard/ui/widgets/up-next-widget.tsx": ["label"],
  // Focus timer (HW-11): the run's state word ("Ready", "Focus", "Paused",
  // "Break", "Long break"), the app's own words from `focusTimerView`.
  "src/features/dashboard/ui/widgets/focus-timer-widget.tsx": ["view.word"],
  // Deadlines (HW-14): the word under the big number ("days", "day late",
  // "due today"), the app's own words from `deadlineUnit`.
  "src/features/dashboard/ui/widgets/deadlines-widget.tsx": ["deadlineUnit(deadline.daysLeft)"],
  // On my plate (HW-21): the lifted item's age ("2 days", "20 min"), the
  // app's own words from `plateAge` (the studio's `.nx`).
  "src/features/dashboard/ui/widgets/on-my-plate-widget.tsx": ["plateAge(item.sinceMs, nowMs)"],
  // Time (HW-43): the running timer's time ("0:42") and the expanded view's
  // weekday names ("Mon"), the app's own words from `timeByProject`.
  "src/features/dashboard/ui/widgets/time-widget.tsx": ["time"],
  "src/features/dashboard/ui/widgets/time-expanded.tsx": ["d.label"],
  // Notes: tree sections ("Pinned", "Inbox", "Workspace", "Archive"); the
  // slash menu's command groups.
  "src/features/notes/editor/plugins/slash-menu-plugin.tsx": ["command.group"],
  // Email: snooze picker headings.
  "src/features/email/ui/email-snooze-picker.tsx": ["title"],
  // Mail list group headers: fixed labels ("Pinned", "Everything else", …).
  "src/features/email/ui/thread-list.tsx": ["label"],
  "src/features/transactional-email/ui/email-preview.tsx": ["title"],
  // Shared: a form field's label; the command palette's kind of result; the
  // paywall's plan names and its section eyebrow.
  "src/components/ui/field.tsx": ["label"],
  "src/components/app/result-row.tsx": ["TYPE_LABEL[row.entity_type] ?? row.entity_type"],
  // The one bar's result groups: a module's name from the tab row and its key (SN-3).
  "src/components/app/bar/find/find-body.tsx": [
    "groupTitle(group.heading, numberLabel(group.n))",
    'groupTitle("Everywhere", numberLabel(1))',
  ],
  "src/components/app/global-search-palette.tsx": [
    // Result groups from palette-search's fixed PALETTE_GROUPS ("Tasks", "Notes").
    "group.heading",
    // The action groups the palette names itself ("Navigate", "Workspace").
    "group.heading",
  ],
  "src/routes/pages/paywall-page.tsx": ["heading.eyebrow", "name"],
  // Stories demonstrate the recipe with sample text.
  "src/components/ui/drag-visuals.stories.tsx": ["children"],
};

/**
 * Known people's words in small caps, in modules the retired DS-5 sweep would
 * have reached (tasks-v3, 2026-10-10: guards only; each module adopts
 * `GroupHeader` when it is rebuilt). Never add a Tasks path or a new site
 * here: a test fails on either.
 */
const SMALL_CAPS_DEBT: Record<string, string[]> = {
  // A CalDAV / ICS account's own name heads its group in Settings (the
  // username or server, accounts.ts).
  "src/features/settings/sections/integrations-section.tsx": ["header"],
};

// ── helpers ──────────────────────────────────────────────────────────────────

function lineCol(content: string, index: number): { line: number; column: number } {
  let line = 1;
  let last = -1;
  for (let i = 0; i < index; i++) {
    if (content.charCodeAt(i) === 10) {
      line++;
      last = i;
    }
  }
  return { line, column: index - last };
}

/** Is `index` inside a `//` or block comment line (prose, not code)? */
function inComment(content: string, index: number): boolean {
  const lineStart = content.lastIndexOf("\n", index - 1) + 1;
  const before = content.slice(lineStart, index);
  return /^\s*(?:\/\/|\*|\/\*|\{\s*\/\*)/.test(before) || /(?:^|\s)\/\/\s/.test(before);
}

/** The opening tag starting at `start`, braces and strings respected. */
function openingTag(source: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === quote && source[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0) return source.slice(start, i + 1);
  }
  return source.slice(start);
}

/**
 * Top-level `{…}` expressions inside a run of JSX children: the text a label
 * renders, including inside nested elements, but not a nested element's
 * attributes (`<label htmlFor={id}>`).
 */
function childExpressions(children: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let quote: string | null = null;
  let inTag = false;
  for (let i = 0; i < children.length; i++) {
    const ch = children[i];
    if (quote) {
      if (ch === quote && children[i - 1] !== "\\") quote = null;
      continue;
    }
    if (depth > 0 && (ch === '"' || ch === "'" || ch === "`")) quote = ch;
    else if (inTag && depth === 0 && (ch === '"' || ch === "'")) quote = ch;
    else if (depth === 0 && ch === "<") inTag = true;
    else if (depth === 0 && inTag && ch === ">") inTag = false;
    else if (ch === "{") {
      if (depth === 0) start = i + 1;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start >= 0 && !inTag) out.push(children.slice(start, i).trim());
    }
  }
  return out;
}

/** Names imported from lucide-react in this file (aliases included). */
function lucideNames(content: string): Set<string> {
  const names = new Set<string>();
  const re = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']lucide-react["']/g;
  let m: RegExpExecArray | null;
  // The regex-drain idiom: assign and test in the loop condition.
  while ((m = re.exec(content))) {
    for (const part of m[1].split(",")) {
      const alias = part.trim().split(/\s+as\s+/);
      const name = (alias[1] ?? alias[0]).trim();
      if (name) names.add(name);
    }
  }
  return names;
}

/**
 * The JSX element whose opening tag holds `index` (a class on that element),
 * or null when `index` sits anywhere else (a `const` of classes, a child).
 */
function owningTag(content: string, index: number): string | null {
  const from = Math.max(0, index - 3000);
  const re = /<([A-Za-z][\w.]*)\b/g;
  let last: { tag: string; at: number } | null = null;
  let m: RegExpExecArray | null;
  const before = content.slice(from, index);
  // The regex-drain idiom: assign and test in the loop condition.
  while ((m = re.exec(before))) last = { tag: m[1], at: from + m.index };
  if (!last) return null;
  const open = openingTag(content, last.at);
  return last.at + open.length > index ? last.tag : null;
}

function isIconTag(tag: string | null, icons: Set<string>): boolean {
  if (!tag) return false;
  return (
    tag === "svg" || icons.has(tag) || /Icon$/.test(tag) || /^(?:Chevron|Arrow|Caret)/.test(tag)
  );
}

/**
 * An expression that plainly isn't words: a literal, a count, a length, a
 * template whose holes are counts, or a choice between two such values.
 */
function isNotWords(expr: string): boolean {
  const e = expr.trim();
  if (e === "" || e.startsWith("/*")) return true;
  if (/^(["'])(?:(?!\1).)*\1$/.test(e)) return true;
  if (/^\d+$/.test(e)) return true;
  if (/\.length$/.test(e)) return true;
  // A count: the last segment is `count` / `total` or ends in `…Count` /
  // `…Total` (`openCount`, `item.count`), never a name that merely contains
  // the letters (`accountName`, `contact.country`, `discount`).
  const last = e.split(/\?\.|\./).pop() ?? "";
  if (/^(?:count|total)s?$/.test(last) || /[a-z0-9](?:Count|Total)s?$/.test(last)) return true;
  const template = /^`([^`]*)`$/.exec(e);
  if (template) {
    return [...template[1].matchAll(/\$\{([^}]*)\}/g)].every((hole) => isNotWords(hole[1]));
  }
  // cond ? a : b, both branches plainly not words (the condition isn't shown).
  const choice = /^[^?]+\?\s*((["'`])[\s\S]*?\2)\s*:\s*((["'`])[\s\S]*?\4)$/.exec(e);
  if (choice) return isNotWords(choice[1]) && isNotWords(choice[3]);
  return false;
}

const normalise = (expr: string) => expr.replace(/\s+/g, " ").trim();

/** How many sites of `expr` the allowlists excuse in `file`. */
function allowance(file: string, expr: string): number {
  const key = normalise(expr);
  const count = (list: Record<string, string[]>) =>
    (list[file] ?? []).filter((e) => e === key).length;
  return count(SMALL_CAPS_CHROME) + count(SMALL_CAPS_DEBT);
}

// ── the scan ─────────────────────────────────────────────────────────────────

/**
 * Every rotated-text and small-caps hit in one file. `useAllowlist: false`
 * reports the allowlisted sites too (the "allowlists stay honest" test).
 */
function scanTextRules(
  content: string,
  file: string,
  { useAllowlist = true }: { useAllowlist?: boolean } = {},
): TextHit[] {
  const hits: TextHit[] = [];
  const push = (index: number, pattern: string, match: string, expr?: string) =>
    hits.push({ ...lineCol(content, index), pattern, match, ...(expr ? { expr } : {}) });
  // Each allowlist entry excuses one site, in file order.
  const used = new Map<string, number>();
  const allowlisted = (_file: string, expr: string) => {
    if (!useAllowlist) return false;
    const key = normalise(expr);
    const n = used.get(key) ?? 0;
    if (n >= allowance(file, key)) return false;
    used.set(key, n + 1);
    return true;
  };

  const icons = lucideNames(content);
  for (const m of content.matchAll(ROTATION)) {
    if (inComment(content, m.index ?? 0)) continue;
    if (isIconTag(owningTag(content, m.index ?? 0), icons)) continue;
    push(m.index ?? 0, "rotated-text", m[0]);
  }
  for (const m of content.matchAll(VERTICAL_TEXT)) {
    if (inComment(content, m.index ?? 0)) continue;
    push(m.index ?? 0, "rotated-text", m[0]);
  }
  for (const m of content.matchAll(SMALL_CAPS_SHAPES)) {
    if (inComment(content, m.index ?? 0) || allowlisted(file, m[0])) continue;
    push(m.index ?? 0, "small-caps", m[0], m[0]);
  }

  const tagRe = new RegExp(`<(${SMALL_CAPS_TAGS.join("|")})\\b`, "g");
  for (const m of content.matchAll(tagRe)) {
    const start = m.index ?? 0;
    const open = openingTag(content, start);
    if (open.endsWith("/>")) continue;
    const close = content.indexOf(`</${m[1]}>`, start + open.length);
    if (close < 0) continue;
    for (const expr of childExpressions(content.slice(start + open.length, close))) {
      if (isNotWords(expr) || allowlisted(file, expr)) continue;
      push(start, "small-caps-user-words", `<${m[1]}>{${normalise(expr)}}`, normalise(expr));
    }
  }

  for (const [tag, prop] of Object.entries(SMALL_CAPS_PROPS)) {
    for (const m of content.matchAll(new RegExp(`<${tag}\\b`, "g"))) {
      const start = m.index ?? 0;
      const open = openingTag(content, start);
      const attr = new RegExp(`\\b${prop}=\\{`).exec(open);
      if (!attr) continue;
      const expr = childExpressions(open.slice(attr.index + prop.length + 1))[0] ?? "";
      if (isNotWords(expr) || allowlisted(file, expr)) continue;
      push(
        start,
        "small-caps-user-words",
        `<${tag} ${prop}={${normalise(expr)}}>`,
        normalise(expr),
      );
    }
  }

  if (!file.startsWith("src/components/ui/")) {
    for (const m of content.matchAll(/\beyebrowVariants\(/g)) {
      const index = m.index ?? 0;
      const lineStart = content.lastIndexOf("\n", index) + 1;
      if (/^\s*(?:import|\/\/|\*|\/\*)/.test(content.slice(lineStart, index))) continue;
      if (allowlisted(file, "eyebrowVariants()")) continue;
      push(index, "small-caps-user-words", "eyebrowVariants()", "eyebrowVariants()");
    }
  }
  return hits;
}

export type { TextHit };
export {
  childExpressions,
  isNotWords,
  openingTag,
  SMALL_CAPS_CHROME,
  SMALL_CAPS_DEBT,
  scanTextRules,
};
