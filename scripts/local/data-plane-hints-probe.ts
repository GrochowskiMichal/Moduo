// DP-6 lane-hints probe (specs/data-plane.md AC11) against the LOCAL stack's
// real Realtime server, with 20261214180000_dp6_lane_hints.sql applied.
// `bun run local:up` first, then
//
//   bun scripts/local/data-plane-hints-probe.ts
//
// Four throwaway local people: owner O and member M of a fresh workspace,
// outsider X, and R, a member who is removed before joining. It checks that a
// change O saves reaches M's client as a lane hint and that M's pull of that
// lane lands within a second; that the hint carries lane names only; that X
// and R can't join the workspace topic, nor anyone another person's topic;
// and that nobody can send on either. Everything it made is deleted at the
// end. Local only: it refuses any non-local URL.

import { randomBytes, randomUUID } from "node:crypto";

import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";

function supabaseStatusEnv(): string {
  const r = Bun.spawnSync(["supabase", "status", "-o", "env"], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (!r.success) throw new Error("Command failed: supabase status -o env");
  return r.stdout.toString();
}
const env = Object.fromEntries(
  supabaseStatusEnv()
    .split("\n")
    .map((l) => /^([A-Z_]+)="?(.*?)"?$/.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => [m[1], m[2]]),
);
const URL_ = env.API_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(URL_ ?? "")) {
  console.error("✗ The local stack isn't running (bun run local:up), or it isn't local.");
  process.exit(1);
}
const DB = "postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres";
const psql = (sql: string) => {
  const r = Bun.spawnSync(["psql", DB, "-X", "-q", "-v", "ON_ERROR_STOP=1"], {
    stdin: Buffer.from(sql),
    stderr: "inherit",
  });
  if (!r.success) throw new Error(`Command failed: psql "${DB}" -X -q -v ON_ERROR_STOP=1`);
  return r.stdout;
};

const admin = createClient(URL_, env.SECRET_KEY, { auth: { persistSession: false } });
const run = randomBytes(4).toString("hex");
const password = randomBytes(18).toString("hex");
const wsId = randomUUID();
const projectId = randomUUID();
const taskId = randomUUID();
const TITLE = `Hint probe secret ${run}`;

let failed = 0;
function check(ok: boolean, label: string) {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function person(tag: string) {
  const email = `dp6-${tag.toLowerCase()}-${run}@moduo.local`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error(`create ${tag}: ${error?.message}`);
  // The way supabase/seed.sql sets the dev login: the local auth server
  // doesn't take an admin-set password here.
  psql(`UPDATE auth.users SET encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf'))
        WHERE id = '${data.user.id}';`);
  const client = createClient(URL_, env.PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw new Error(`sign in ${tag}: ${signIn.error.message}`);
  await client.realtime.setAuth();
  return { id: data.user.id, client };
}

type Heard = { event: string; payload: Record<string, unknown>; at: number };
function listen(client: SupabaseClient, topic: string) {
  const heard: Heard[] = [];
  const channel = client.channel(topic, { config: { private: true } });
  const status = new Promise<string>((resolve) => {
    channel
      .on("broadcast", { event: "*" }, (m) =>
        heard.push({
          event: m.event,
          payload: m.payload as Record<string, unknown>,
          at: performance.now(),
        }),
      )
      .subscribe((s) => {
        if (s !== "CLOSED") resolve(s);
      });
    setTimeout(() => resolve("TIMED_OUT"), 8000);
  });
  return { channel, heard, status };
}

const people: Array<{ id: string; client: SupabaseClient }> = [];
const channels: Array<{ client: SupabaseClient; channel: RealtimeChannel }> = [];
try {
  const O = await person("O");
  const M = await person("M");
  const X = await person("X");
  const R = await person("R");
  people.push(O, M, X, R);
  psql(`
    INSERT INTO public.workspaces (id, owner_id, name) VALUES ('${wsId}', '${O.id}', 'DP-6 probe ${run}');
    INSERT INTO public.workspace_members (workspace_id, user_id, role)
    VALUES ('${wsId}', '${M.id}', 'member'), ('${wsId}', '${R.id}', 'member')
    ON CONFLICT (workspace_id, user_id) DO NOTHING;
    INSERT INTO public.buckets (id, workspace_id, owner_id, name, is_system)
    VALUES ('${projectId}', '${wsId}', '${O.id}', 'Probe project', false);
    INSERT INTO public.resource_grants (workspace_id, resource_type, resource_id, subject_type, subject_id, level, created_by)
    VALUES ('${wsId}', 'bucket', '${projectId}', 'member', '${M.id}', 'view', '${O.id}');
    DELETE FROM public.workspace_members WHERE workspace_id = '${wsId}' AND user_id = '${R.id}';
  `);

  const topic = `ws:${wsId}`;
  const m = listen(M.client, topic);
  const own = listen(M.client, `u:${M.id}`);
  const spy = listen(X.client, topic);
  const removed = listen(R.client, topic);
  const peek = listen(M.client, `u:${O.id}`);
  channels.push(
    { client: M.client, channel: m.channel },
    { client: M.client, channel: own.channel },
    { client: X.client, channel: spy.channel },
    { client: R.client, channel: removed.channel },
    { client: M.client, channel: peek.channel },
  );
  const [ms, os, xs, rs, ps] = await Promise.all([
    m.status,
    own.status,
    spy.status,
    removed.status,
    peek.status,
  ]);
  check(ms === "SUBSCRIBED", `M joins the workspace topic (${ms})`);
  check(os === "SUBSCRIBED", `M joins their own person topic (${os})`);
  check(xs !== "SUBSCRIBED", `X, outside the workspace, can't join it (${xs})`);
  check(rs !== "SUBSCRIBED", `R, removed from the workspace, can't join it (${rs})`);
  check(ps !== "SUBSCRIBED", `M can't join O's person topic (${ps})`);

  // ── O saves a task; M hears the lane and pulls it ──
  const since = new Date(Date.now() - 60_000).toISOString();
  const t0 = performance.now();
  const saved = await O.client.from("tasks").insert({
    id: taskId,
    workspace_id: wsId,
    bucket_id: projectId,
    owner_id: O.id,
    title: TITLE,
    status: "todo",
  });
  check(!saved.error, `O saves a task (${saved.error?.message ?? "ok"})`);
  let landedAt: number | null = null;
  for (let i = 0; i < 40 && landedAt === null; i += 1) {
    const hint = m.heard.find(
      (h) =>
        h.event === "changed" &&
        Array.isArray(h.payload.lanes) &&
        h.payload.lanes.includes("tasks"),
    );
    if (hint) {
      const pulled = await M.client.rpc("sync_pull", {
        p_workspace_id: wsId,
        p_lanes: [{ lane: "tasks", since, part: null, after: null, limit: 100 }],
      });
      const rows = ((pulled.data as Array<{ rows: Array<{ id: string }> }> | null)?.[0]?.rows ??
        []) as Array<{ id: string }>;
      if (rows.some((r) => r.id === taskId)) landedAt = performance.now();
    } else {
      await wait(25);
    }
  }
  const ms1 = landedAt === null ? null : Math.round(landedAt - t0);
  check(
    ms1 !== null && ms1 < 1000,
    `M's pull lands O's task within 1 s of the save (${ms1 ?? "never"} ms)`,
  );

  const hints = m.heard.filter((h) => h.event === "changed");
  const text = JSON.stringify(hints.map((h) => h.payload));
  check(
    hints.length > 0 &&
      hints.every((h) => Object.keys(h.payload).every((k) => k === "lanes" || k === "id")) &&
      !text.includes(taskId) &&
      !text.includes(TITLE) &&
      !text.includes(wsId),
    `the hint carries lane names only (${text})`,
  );

  // ── Nobody sends ──
  const forged = M.client.channel(topic, { config: { private: true } });
  const sendHttp = await forged.httpSend("changed", { lanes: ["tasks"], forged: true }).then(
    () => "sent",
    (e: Error) => e.message,
  );
  await M.client.removeChannel(forged);
  await wait(800);
  check(
    sendHttp !== "sent" && !m.heard.some((h) => h.payload.forged === true),
    `a member can't send on the workspace topic (${sendHttp})`,
  );
  await m.channel.send({
    type: "broadcast",
    event: "changed",
    payload: { lanes: ["x"], forged: true },
  });
  await wait(800);
  check(
    !m.heard.some((h) => h.payload.forged === true),
    "a broadcast over the socket reaches nobody",
  );
  check(spy.heard.length === 0 && removed.heard.length === 0, "X and R heard nothing");
} catch (e) {
  failed += 1;
  console.log(`FAIL: ${e instanceof Error ? e.message : String(e)}`);
} finally {
  for (const { client, channel } of channels) await client.removeChannel(channel).catch(() => {});
  try {
    psql(`
      DELETE FROM public.tasks WHERE id = '${taskId}';
      DELETE FROM public.resource_grants WHERE workspace_id = '${wsId}';
      DELETE FROM public.buckets WHERE workspace_id = '${wsId}';
      DELETE FROM public.workspace_members WHERE workspace_id = '${wsId}';
      DELETE FROM public.workspaces WHERE id = '${wsId}';
    `);
  } catch (e) {
    console.warn("cleanup (rows) failed:", e instanceof Error ? e.message : e);
  }
  for (const p of people) await admin.auth.admin.deleteUser(p.id).catch(() => {});
}
console.log(failed === 0 ? "\n✓ DP-6 lane hints probe passed" : `\n✗ ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
