// The parity seed's SQL (NV-1): the fixture (fixture.ts) as statements for one
// transaction, run by seed.ts. Every value is fixed relative to PARITY_NOW
// and every id comes from parityId, so two runs write the same rows.

import {
  type FixtureTask,
  PARITY_FIXTURE,
  PARITY_NOW,
  PARITY_PASSWORD,
  PARITY_PEOPLE,
  PARITY_TODAY,
  PARITY_TZ,
  PARITY_WORKSPACE,
  PARITY_WORKSPACE_ID,
  parityId,
  type PersonKey,
} from "./fixture";

type People = Record<PersonKey, string>;
type Ctx = { ws: string; me: string; people: People; add: (sql: string) => void };

export const lit = (v: string | null | undefined) =>
  v == null ? "null" : `'${v.replaceAll("'", "''")}'`;
const uuid = (v: string | null | undefined) => (v == null ? "null" : `'${v}'`);
/** A value, or SQL null when there is none. */
const opt = <T>(v: T | undefined, f: (v: T) => string) => (v === undefined ? "null" : f(v));
const day = (offset: number) => `(date '${PARITY_TODAY}' + ${offset})`;
/** A local wall time in PARITY_TZ, offset days from today. */
const at = (offset: number, time: string) =>
  `((date '${PARITY_TODAY}' + ${offset}) + time '${time}') at time zone '${PARITY_TZ}'`;
const NOW = `timestamptz '${PARITY_NOW}'`;
const minutesAgo = (m: number) => `(${NOW} - interval '${m} minutes')`;
const DAY = 24 * 60;

const pid = (name: string) => parityId("project", name);
const tid = (handle: string) => parityId("task", handle);
const bucketId = (name: string) => (name === "Inbox" ? parityId("inbox", "me") : pid(name));

/** The parity workspace and everything in it (foreign keys cascade). Tasks
 *  first: their project reference refuses a cascade from under them. */
function wipe(c: Ctx): void {
  c.add(`delete from public.tasks where workspace_id = '${c.ws}';`);
  c.add(`delete from public.workspaces where id = '${c.ws}';`);
}

/** The people: password, name, preferences (the welcome seen, the zone fixed). */
function people(c: Ctx): void {
  const pw = lit(PARITY_PASSWORD);
  for (const person of PARITY_PEOPLE) {
    const id = c.people[person.key];
    c.add(`update auth.users set encrypted_password = extensions.crypt(${pw}, extensions.gen_salt('bf'))
      where id = '${id}' and (encrypted_password is null or encrypted_password = ''
        or encrypted_password <> extensions.crypt(${pw}, encrypted_password));`);
    c.add(`update public.profiles set display_name = ${lit(person.name)}
      where id = '${id}' and display_name is distinct from ${lit(person.name)};`);
  }
  // Both apps seed a person's starter views ("Done last week") and teaching tasks once per
  // workspace unless these stamps say it happened: stamped, the workspace holds only the fixture's.
  const prefs = JSON.stringify({
    tasksOnboarding: {
      welcomeSeenAt: PARITY_NOW,
      roleAt: PARITY_NOW,
      seeded: { [c.ws]: PARITY_NOW },
      viewsSeeded: { [c.ws]: PARITY_NOW },
    },
  });
  c.add(`delete from public.user_preferences where user_id = '${c.me}';`);
  c.add(`insert into public.user_preferences (user_id, preferences, preferences_updated_at, appearance_updated_at,
      focus_updated_at, calendar_updated_at, email_updated_at, time_zone, time_zone_manual, created_at)
    values ('${c.me}', ${lit(prefs)}::jsonb, ${NOW}, ${NOW}, ${NOW}, ${NOW}, ${NOW}, ${lit(PARITY_TZ)}, true, ${NOW});`);
}

/** The workspace, its teammates, the Inbox, areas, projects, tags and views. */
function workspace(c: Ctx): void {
  const { ws, me } = c;
  c.add(`insert into public.workspaces (id, owner_id, name, task_key, created_at)
    values ('${ws}', '${me}', ${lit(PARITY_WORKSPACE.name)}, ${lit(PARITY_WORKSPACE.taskKey)}, ${minutesAgo(90 * DAY)});`);
  c.add(`insert into public.workspace_members (workspace_id, user_id, role)
    values ('${ws}', '${c.people.ana}', 'member'), ('${ws}', '${c.people.ben}', 'member');`);
  c.add(`insert into public.buckets (id, workspace_id, owner_id, name, is_system, position, created_at)
    values ('${bucketId("Inbox")}', '${ws}', '${me}', 'Inbox', true, 'a', ${minutesAgo(90 * DAY)});`);
  PARITY_FIXTURE.areas.forEach((a, i) =>
    c.add(`insert into public.areas (id, workspace_id, name, color, position, created_by, created_at)
      values ('${parityId("area", a.name)}', '${ws}', ${lit(a.name)}, ${lit(a.color)}, ${i}, '${me}', ${minutesAgo(80 * DAY)});`),
  );
  PARITY_FIXTURE.projects.forEach((p, i) =>
    c.add(`insert into public.buckets (id, workspace_id, owner_id, name, position, area_id, color, status,
        lead_id, starts_on, target_on, archived_at, created_at)
      values ('${pid(p.name)}', '${ws}', '${me}', ${lit(p.name)}, 'p${i}', ${uuid(p.area && parityId("area", p.area))},
        ${lit(p.color)}, 'active', ${uuid(p.lead && c.people[p.lead])}, ${opt(p.starts, day)}, ${opt(p.target, day)},
        ${opt(p.archivedDaysAgo, (d) => minutesAgo(d * DAY))}, ${minutesAgo((70 - i) * DAY)});`),
  );
  for (const t of PARITY_FIXTURE.tags) {
    c.add(`insert into public.tags (id, workspace_id, owner_id, name, color, created_at)
      values ('${parityId("tag", t.name)}', '${ws}', '${me}', ${lit(t.name)}, ${lit(t.color)}, ${minutesAgo(60 * DAY)});`);
  }
  PARITY_FIXTURE.views.forEach((v, i) =>
    c.add(`insert into public.task_views (id, workspace_id, owner_id, name, scope, project_id, seed, filters, display, position, created_at)
      values ('${parityId("view", v.name)}', '${ws}', '${me}', ${lit(v.name)}, ${lit(v.scope)}, ${uuid(v.project && pid(v.project))},
        ${lit(v.seed)}, ${lit(JSON.stringify(v.filters ?? []))}::jsonb, ${lit(JSON.stringify(v.display))}::jsonb, ${i + 1}, ${minutesAgo(20 * DAY)});`),
  );
}

/**
 * A seeded repeat's rule, kept out of the server's roll-over (`tasks__roll_over`, every 15
 * minutes): the fixture's days sit around its frozen "now", long before the wall clock, so the
 * roll-over would move them mid-run. Every one carries a far `nextOccurrence` (a done repeat
 * comes back only once its pointer is due; and an insert that names a pointer keeps the rule as
 * written, `tasks__rule_changed`), and an open one `endedRule` too (the server's mark for
 * "no occurrence left to move to": the rule and its empty dtstart). Neither app draws either.
 */
function seededRule(rrule: string, state: FixtureTask["state"]) {
  const nextOccurrence = "2099-12-31T00:00:00.000Z";
  return state === "done"
    ? { rrule, nextOccurrence }
    : { rrule, nextOccurrence, endedRule: `${rrule}|` };
}

/** One task row, its completion and its tags. */
function task(c: Ctx, t: FixtureTask): void {
  const id = tid(t.handle);
  const b = bucketId(t.project);
  const assignee = uuid(t.assignee && c.people[t.assignee]);
  const recurrence = opt(
    t.rrule,
    (rrule) => `${lit(JSON.stringify(seededRule(rrule, t.state)))}::jsonb`,
  );
  const category = t.state;
  c.add(`insert into public.tasks (id, workspace_id, owner_id, assignee_id, bucket_id, parent_id, title, description,
      status_id, priority, energy_level, due_on, due_time, scheduled_at, duration_minutes, recurrence, position, created_at)
    values ('${id}', '${c.ws}', '${c.people[t.owner ?? "me"]}', ${assignee}, '${b}', ${uuid(t.parent && tid(t.parent))},
      ${lit(t.title)}, ${lit(t.description ?? "")},
      (public.tasks__first_status('${c.ws}', public.tasks__status_set('${b}'), '${category}')).id,
      ${lit(t.priority)}, ${lit(t.energy)}, ${opt(t.due, day)}, ${opt(t.dueTime, (v) => `time '${v}'`)},
      ${opt(t.scheduled, (s) => at(s.day, s.time))}, ${opt(t.scheduled, (s) => String(s.minutes))}, ${recurrence},
      ${lit(`m${t.handle.slice(4).padStart(4, "0")}`)}, ${minutesAgo(t.createdDaysAgo * DAY + 30)});`);
  if (t.state === "done") {
    const by = t.assignee ? assignee : `'${c.me}'`;
    c.add(`update public.tasks set completed_at = ${at(-(t.doneDaysAgo ?? 0), "11:30")}, completed_by = ${by}
      where id = '${id}';`);
  }
  for (const tag of t.tags ?? []) {
    c.add(`insert into public.tag_links (id, workspace_id, tag_id, entity_type, entity_id)
      values ('${parityId("tag_link", `${t.handle}:${tag}`)}', '${c.ws}', '${parityId("tag", tag)}', 'task', '${id}');`);
  }
}

/** Blockers, waits and the agent session: what refers to other rows. */
function links(c: Ctx, t: FixtureTask): void {
  const id = tid(t.handle);
  for (const blocker of t.blockedBy ?? []) {
    c.add(`insert into public.task_relations (id, workspace_id, blocker_task_id, blocked_task_id)
      values ('${parityId("relation", `${blocker}>${t.handle}`)}', '${c.ws}', '${tid(blocker)}', '${id}');`);
  }
  if (t.waiting) {
    const on = t.waiting;
    const ref = "person" in on ? `'${c.people[on.person]}'` : "null";
    const kind = "person" in on ? "person" : "text";
    const label = "text" in on ? lit(on.text) : "null";
    c.add(`insert into public.task_waiting (id, workspace_id, task_id, kind, ref, label, since, created_by, created_at)
      values ('${parityId("waiting", t.handle)}', '${c.ws}', '${id}', '${kind}', ${ref}, ${label},
        ${minutesAgo(2 * DAY)}, '${c.me}', ${minutesAgo(2 * DAY)});`);
  }
  if (t.agent) {
    c.add(`insert into public.agent_sessions (id, workspace_id, task_id, user_id, agent, state, note, step, steps,
        links, earlier, started_at, created_at)
      values ('${parityId("agent", t.handle)}', '${c.ws}', '${id}', '${c.me}', 'Claude', ${lit(t.agent.state)}, ${lit(t.agent.note)},
        ${t.agent.step}, ${t.agent.steps}, '[]'::jsonb, '[]'::jsonb, ${minutesAgo(25)}, ${minutesAgo(25)});`);
  }
}

/** Attachments, comments with reactions, and tracked time. */
function activity(c: Ctx, t: FixtureTask): void {
  const id = tid(t.handle);
  (t.attachments ?? []).forEach((a, i) =>
    c.add(`insert into public.attachments (id, workspace_id, entity_type, entity_id, uploader_id, file_name, mime,
        size_bytes, object_path, status, created_at)
      values ('${parityId("attachment", `${t.handle}:${a.name}`)}', '${c.ws}', 'task', '${id}', '${c.me}', ${lit(a.name)},
        ${lit(a.mime)}, ${a.bytes}, ${lit(`${c.ws}/task/${id}/${a.name}`)}, 'ready', ${minutesAgo(3 * DAY - i)});`),
  );
  (t.comments ?? []).forEach((m, i) => {
    const cid = parityId("comment", `${t.handle}:${i}`);
    const body = m.body.replace("@Ana Kowalska", `[@Ana Kowalska](moduo://person/${c.people.ana})`);
    c.add(`insert into public.comments (id, workspace_id, entity_type, entity_id, body, created_by, author_kind, created_at)
      values ('${cid}', '${c.ws}', 'task', '${id}', ${lit(body)}, '${c.people[m.by]}', 'user', ${minutesAgo(m.minutesAgo)});`);
    for (const r of m.reactions ?? []) {
      c.add(`insert into public.comment_reactions (comment_id, user_id, reaction, workspace_id, created_at)
        values ('${cid}', '${c.people[r.by]}', ${lit(r.emoji)}, '${c.ws}', ${minutesAgo(m.minutesAgo - 5)});`);
    }
  });
  if (t.tracked) {
    const end = `(${at(-t.tracked.daysAgo, "16:00")})`;
    c.add(`insert into public.task_time_entries (id, workspace_id, task_id, user_id, kind, started_at, ended_at, seconds, created_at)
      values ('${parityId("time", t.handle)}', '${c.ws}', '${id}', '${c.me}', 'focus',
        ${end} - interval '${t.tracked.minutes} minutes', ${end}, ${t.tracked.minutes * 60}, ${end});`);
  }
}

/** The Focus queue, and Recently deleted at a fixed time (the trash stamp takes the wall clock). */
function queueAndTrash(c: Ctx): void {
  PARITY_FIXTURE.tasks
    .filter((t) => t.queued)
    .forEach((t, i) =>
      c.add(`insert into public.task_queue (id, workspace_id, user_id, task_id, position, queued_at)
        values ('${parityId("queue", t.handle)}', '${c.ws}', '${c.me}', '${tid(t.handle)}', 'q${i}', ${minutesAgo(4 * 60 - i)});`),
    );
  const deleted = PARITY_FIXTURE.tasks.filter((t) => t.deleted).map((t) => `'${tid(t.handle)}'`);
  if (deleted.length === 0) return;
  const ids = deleted.join(", ");
  c.add(`update public.tasks set deleted_at = now() where id in (${ids});`);
  c.add("set local session_replication_role = replica;");
  c.add(`update public.tasks set deleted_at = ${minutesAgo(3 * DAY)} where id in (${ids});`);
  c.add("set local session_replication_role = origin;");
}

/** The whole fixture as SQL, for one transaction. */
export function fixtureSql(ids: People): string {
  const out: string[] = [];
  const c: Ctx = {
    ws: PARITY_WORKSPACE_ID,
    me: ids.me,
    people: ids,
    add: (s) => out.push(s.trim()),
  };
  wipe(c);
  people(c);
  workspace(c);
  // Tasks one statement each, in handle order (the workspace numbers them 1, 2, 3…).
  for (const t of PARITY_FIXTURE.tasks) task(c, t);
  for (const t of PARITY_FIXTURE.tasks) {
    links(c, t);
    activity(c, t);
  }
  queueAndTrash(c);
  return out.join("\n");
}
