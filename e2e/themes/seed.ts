// The themes visual pass's own workspace (specs/themes.md, TH-7, AC14): two
// throwaway people and a Duo workspace holding a little of everything the
// anchor pages draw — a project of tasks across every status with priorities,
// due dates, tags and an assignee; today's and this week's events; a note
// with real body text; contacts in each status at a company; a chat
// conversation. Tasks, projects, events, notes and contacts go in through the
// app's own ops as the owner (RLS applies); tags and tag links by table POST as
// the owner; the mate's live message through chat_op_send as the mate; the
// people, plan tier, membership, chat history and appearance as the service
// role, scoped to these two people. LOCAL stack only. Each run soft-deletes the owner's earlier
// workspaces first and makes a fresh one; it touches no one else's rows.

import { makeChatRoom, seedHistory, sendAs } from "../tests/support/chat-room";
import { rest, rpc, type Session } from "../tests/support/local-stack";

export const THEMES_OWNER = {
  email: "themes-visual@moduo.local",
  password: "localthemesvisual",
  name: "Theo Visual",
};
export const THEMES_MATE = {
  email: "themes-visual-mate@moduo.local",
  password: "localthemesmate",
  name: "Mara Tint",
};

export type ThemesWorkspace = {
  owner: Session;
  mate: Session;
  ws: string;
  general: string;
  project: string;
  /** The task the Tasks shot opens in the detail panel. */
  task: string;
  note: string;
  contact: string;
};

const one = <T>(rows: T | T[]): T => (Array.isArray(rows) ? (rows[0] as T) : rows);

/** A local calendar date `ahead` days from today, as YYYY-MM-DD. */
function day(ahead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + ahead);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Today (local) at hh:mm, moved `ahead` days. */
function at(ahead: number, hh: number, mm = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + ahead);
  d.setHours(hh, mm, 0, 0);
  return d;
}

export async function seedThemesWorkspace(): Promise<ThemesWorkspace> {
  const room = await makeChatRoom(THEMES_OWNER, THEMES_MATE, "Studio North");
  const { owner, member: mate, ws, general } = room;
  const call = <T>(fn: string, args: Record<string, unknown>) =>
    rpc<T>(owner, fn, { p_workspace_id: ws, ...args });

  // ── Tasks: one project, every status, the cells a row can draw ──────────
  const project = one(
    await call<{ id: string }>("projects_op_create", { p_project: { name: "Website relaunch" } }),
  ).id;
  const tags: Record<string, string> = {};
  for (const [name, color] of [
    ["Design", "violet"],
    ["Copy", "amber"],
    ["Bug", "red"],
    ["Client", "teal"],
    ["Research", "blue"],
  ] as const) {
    const [row] = await rest<Array<{ id: string }>>(owner, "tags", {
      method: "POST",
      body: { workspace_id: ws, owner_id: owner.user.id, name, color },
    });
    tags[name] = row!.id;
  }
  const task = async (t: Record<string, unknown>, tagNames: string[] = []) => {
    const id = one(
      await call<{ id: string }>("tasks_op_create", { p_task: { bucket_id: project, ...t } }),
    ).id;
    for (const name of tagNames) {
      await rest(owner, "tag_links", {
        method: "POST",
        body: { workspace_id: ws, tag_id: tags[name], entity_type: "task", entity_id: id },
        prefer: "return=minimal",
      });
    }
    return id;
  };
  const hero = await task(
    {
      title: "Hero section layout",
      status: "in_progress",
      priority: "high",
      due_on: day(0),
      assignee_id: owner.user.id,
      estimate_minutes: 90,
      description:
        "Two columns on desktop: the headline and the product shot. Keep the call to action above the fold.",
    },
    ["Design", "Client"],
  );
  await task({ title: "Pricing page copy", status: "todo", priority: "medium", due_on: day(2) }, [
    "Copy",
  ]);
  await task(
    {
      title: "Fix the broken footer links",
      status: "todo",
      priority: "high",
      due_on: day(-1),
      assignee_id: mate.user.id,
    },
    ["Bug"],
  );
  await task({ title: "Interview three customers", status: "backlog", priority: "low" }, [
    "Research",
  ]);
  await task({ title: "Pick the typeface", status: "done", assignee_id: mate.user.id }, ["Design"]);
  await task({ title: "Animated logo", status: "wont_do" });
  await task({ title: "Case study: Northwind", status: "in_progress", due_on: day(4) }, [
    "Copy",
    "Client",
  ]);
  await task({ title: "Accessibility audit", status: "todo", energy_level: "high" }, ["Research"]);
  await call("tasks_op_queue_add", { p_task_id: hero, p_at: "end" });

  // ── Calendar: this week, a few kinds, one later today for Home ───────────
  const event = (
    title: string,
    start: Date,
    minutes: number,
    extra: Record<string, unknown> = {},
  ) =>
    call("calendar_op_event_create", {
      p_title: title,
      p_starts_at: start.toISOString(),
      p_ends_at: new Date(start.getTime() + minutes * 60_000).toISOString(),
      p_all_day: false,
      p_rrule: null,
      p_description: "",
      ...extra,
    });
  await event("Design review", at(0, 21), 45, { p_location: "Studio" });
  await event("Standup", at(0, 9, 30), 15);
  await event("Client call: Northwind", at(1, 11), 60);
  await event("Focus: hero section", at(1, 14), 120);
  await event("Lunch with Mara", at(-1, 12, 30), 60);
  await event("Retro", at(2, 16), 45);
  await event("Workshop", at(3, 10), 180);

  // ── Notes: one with a real body ─────────────────────────────────────────
  const noteId = crypto.randomUUID();
  await call("notes_op_import", {
    p_rows: [
      {
        id: noteId,
        title: "Relaunch plan",
        bodyMd: [
          "# Relaunch plan",
          "",
          "The new site goes live after the client signs off on the hero and pricing pages.",
          "",
          "## This week",
          "",
          "- Finish the hero section layout",
          "- Write the pricing page copy",
          "- [ ] Book the Northwind call",
          "- [x] Pick the typeface",
          "",
          "> Keep the call to action above the fold.",
          "",
          "Open question: do we ship the case studies on day one, or a week later?",
        ].join("\n"),
        bodyText:
          "Relaunch plan The new site goes live after the client signs off on the hero and pricing pages.",
        inInbox: false,
      },
    ],
  });

  // ── Contacts: a company and people in each status ───────────────────────
  const company = one(
    await call<{ id: string }>("companies_op_create", {
      p_name: "Northwind Studio",
      p_domains: ["northwind.example"],
      p_website: "https://northwind.example",
      p_notes_inline: "",
    }),
  ).id;
  const contact = async (name: string, status: string, title: string, email: string) =>
    one(
      await call<{ id: string }>("contacts_op_create", {
        p_name: name,
        p_email: email,
        p_phone: null,
        p_title: title,
        p_company_id: company,
        p_status: status,
        p_notes_inline: "",
      }),
    ).id;
  const lead = await contact(
    "Ines Okafor",
    "active",
    "Head of Marketing",
    "ines@northwind.example",
  );
  await contact("Pavel Novak", "lead", "Founder", "pavel@northwind.example");
  await contact("June Park", "dormant", "Designer", "june@northwind.example");
  await contact("Omar Haddad", "archived", "Developer", "omar@northwind.example");

  // ── Chat: a short conversation in General ───────────────────────────────
  await seedHistory(room, [
    { author: mate, body: "Morning! The hero mock is in the project.", minutesAgo: 180 },
    { author: owner, body: "Looks great. Can we try the darker product shot?", minutesAgo: 170 },
    { author: mate, body: "Sure, I'll post both versions after lunch.", minutesAgo: 165 },
  ]);
  await sendAs(mate, general, "Both versions are up. I prefer the second one.");

  return {
    owner,
    mate,
    ws,
    general,
    project,
    task: hero,
    note: noteId,
    contact: lead,
  };
}

/** Soft-delete the workspace at the end of a run and drop its Home layout. */
export async function removeThemesWorkspace(seed: ThemesWorkspace | undefined): Promise<void> {
  if (!seed) return;
  await rest("service", `dashboard_layouts?workspace_id=eq.${seed.ws}`, { method: "DELETE" });
  await rest("service", `workspaces?id=eq.${seed.ws}`, {
    method: "PATCH",
    body: { deleted_at: new Date().toISOString() },
  });
}
