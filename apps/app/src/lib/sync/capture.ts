// A captured task through the shared store (TV-D11a): ⌘⇧K, Home's quick
// capture and Chat's "make a task". It lands at the end of your Inbox as the
// store holds it (no read of its own), shows at once on every surface, and
// offline it waits on this device under its own id, sent once you're back.

import { endPosition, makeTask, type NewTaskFields } from "../../features/tasks/helpers";
import type { Task } from "../../features/tasks/model";
import type { WorkspaceStore } from "./store";

export type CapturedFields = Pick<
  NewTaskFields,
  "title" | "scheduledAt" | "dueDate" | "recurrence"
>;

export async function captureTaskToStore(
  store: WorkspaceStore,
  fields: CapturedFields,
  /**
   * `queue`: also line it up in my Focus (offline, once it's sent; online, the caller adds it).
   * `bucketId`: a project to capture into instead of my Inbox (Home's scoped page, HW-6);
   * one the store doesn't hold falls back to the Inbox.
   */
  opts: { queue?: boolean; bucketId?: string } = {},
): Promise<{ saved: Task | null; queued: boolean; taskId: string; bucketId: string }> {
  await store.whenLoaded();
  if (store.isDisposed()) throw new Error("Signed out.");
  const { bundle } = store.getSnapshot();
  const chosen = opts.bucketId
    ? (bundle.buckets.find((b) => b.id === opts.bucketId && !b.deletedAt) ?? null)
    : null;
  const systems = bundle.buckets.filter((b) => b.isSystem && !b.deletedAt);
  let bucket = chosen ?? systems.find((b) => b.ownerId === store.userId) ?? systems[0] ?? null;
  // A workspace whose Inbox doesn't exist yet: make it (needs the network).
  bucket ??= await store.runtime.tasks.seedInbox(store.workspaceId);
  const inBucket = bundle.tasks.filter((t) => t.bucketId === bucket.id && !t.deletedAt);
  const task = makeTask({
    ...fields,
    workspaceId: store.workspaceId,
    bucketId: bucket.id,
    position: endPosition(inBucket),
  });
  task.id = crypto.randomUUID();
  task.creatorId = store.userId;
  // An assignee left unchosen is the creator (as before TV-D1).
  if (task.assigneeId === "") task.assigneeId = store.userId;
  const { queue } = opts;
  const sent = await store.sendCreate(task, { queue });
  // The id it's sent under (an offline capture keeps it once it's sent).
  return { ...sent, taskId: sent.saved?.id ?? task.id, bucketId: bucket.id };
}
