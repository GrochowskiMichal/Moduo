// The Task capture (tasks-v3 §10, calls 33, 33a, 90–94, 20a; TV-U14): what ⌘⇧K,
// ⌘N, "+ New" and `c` open. Prototype round-2b frame 6.
//
// - A destination row: the type chip, "Inbox ▾" / "Acme rebrand › Design ▾",
//   and a removable "From: …" chip for the email, note, event or contact that
//   was open (93, linked by default).
// - The title with live tokens (`@` people · teams · projects · things, `#`
//   tags, `/` commands; date words marked), a description that grows to about
//   six lines (the one description editor, Markdown, call #15), subtasks
//   typed inline, four pills and More.
// - ⏎ creates, ⌘⏎ creates more (keeps the pills and the destination), ⇧⏎ goes
//   to the description; in the description ⏎ creates too and ⇧⏎ starts a new
//   line (MOD-117). Esc closes a menu, then undoes the last recognition, then
//   closes and keeps the draft.
// - A team needs a project its members can see (94): the team's default fills
//   in, else Create waits for one. `@person` with no project keeps it unfiled
//   and shows the empty project slot (20a).
// - A pasted list offers "Create n tasks?" (indentation = subtasks, ≤ 500,
//   one Undo).

import { $createTextNode, type NodeKey } from "lexical";
import { Circle, LayoutTemplate, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { descriptionPlainText } from "../../../../../../supabase/functions/_shared/description-markdown";
import { Button } from "../../../components/ui/button";
import { Chip } from "../../../components/ui/chip";
import { Input } from "../../../components/ui/input";
import { Kbd } from "../../../components/ui/kbd";
import { dispatchOpenCapture } from "../../../lib/capture-open";
import type { CaptureBodyProps } from "../../../lib/capture-registry";
import { isMacPlatform } from "../../../lib/shortcuts";
import { useStoreSnapshot, useWorkspaceStore } from "../../../lib/sync/react";
import { localDayOf } from "../../../lib/task-rows";
import { formatDay, formatDayTime } from "../../../lib/time-format";
import { undoToast } from "../../../lib/undo-toast";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { dragHasFiles, filesFromDataTransfer } from "../../attachments/files";
import { EntityTextEditor, type EntityTextEditorApi } from "../../spine/editor/entity-text-editor";
import type { MenuPickApi } from "../../spine/editor/mention-menu-plugin";
import { dateCommandDay } from "../../spine/grammar";
import type { MentionCandidate } from "../../spine/mention";
import { useReferences } from "../../spine/references/context";
import { openReferenceFull } from "../../spine/references/open";
import { useAssignees } from "../assignees";
import { positionsAfter } from "../helpers";
import type { Task } from "../model";
import {
  captureDates,
  type CaptureToken,
  type ClearedDateField,
  keepOnClear,
  resolveTitle,
  segmentsFromLine,
  SINGLE_VALUE_KINDS,
  type TitleSegment,
  tokenText,
  undoToken,
  undoWordSpans,
} from "../parse/capture-tokens";
import { isPastedList, keepAsOne, parsePastedList } from "../parse/paste-list";
import { type BarPill, barPills, taskAdds } from "./bar-pills";
import {
  type CapturePlan,
  type CaptureResult,
  type CaptureTaskPlan,
  mentionsStillIn,
  newTaskId,
  runCapture,
  undoCapture,
} from "./capture-create";
import {
  type CaptureDraft,
  clearDraft,
  type DraftFields,
  draftHasContent,
  EMPTY_DRAFT,
  EMPTY_FIELDS,
  goneDestination,
  loadDraft,
  restoredWords,
  sameOpenRestored,
  saveDraft,
  startDestination,
} from "./capture-draft";
import {
  captureAttachments,
  type CaptureTemplateChoice,
  type CaptureTemplateProvider,
  captureTemplates,
} from "./capture-hooks";
import {
  type CapturePerson,
  commandEntries,
  type EntryEffect,
  mentionEntries,
  tagEntries,
} from "./capture-menus";
import {
  BarPillsRow,
  CaptureFiles,
  DateSuggestion,
  DescriptionAdd,
  DestinationMenu,
  MakeEventRow,
} from "./capture-parts";
import {
  CapturePills,
  type OpenPill,
  type PillChange,
  type PillValues,
  TaskAddPills,
} from "./capture-pills";
import { captureFooterHint, CaptureSourceChip, OFFER_NOTE, sourceStartsOn } from "./source-chip";
import { $tokensToText, type MenuPick, TitleEditor, type TitleEditorApi } from "./title-editor";
import { $createCaptureTokenNode, type TokenPerson, TokenPersonContext } from "./token-node";

/**
 * The title's words as the Task body last told the shell (a prefilled open's
 * words never land here: they're its own, in `held`). When the shell's
 * draft still matches, the stored draft (with its tokens) is the one to
 * restore; when it doesn't, the words were changed under another type (⌘2,
 * then back) and come along as words.
 * It outlives a test's cleanup: a test that seeds `draft` with the words an
 * earlier test typed gets an empty line. Give each test its own words.
 */
let lastTitleWords = "";

/** The open Task capture's way to take a refused capture back ("Restore"). */
let openBody:
  ((draft: CaptureDraft, files: File[], slot: { json: string } | null) => boolean) | null = null;

/**
 * A refused capture's files (AT-3): the draft slot on the device keeps words
 * and ids only, so its files wait here, in memory, for its Restore (or the
 * next capture that opens with it) — per person and workspace.
 */
let refusedFiles: { key: string; files: File[]; restoring?: boolean } | null = null;

function takeRefusedFiles(
  userId: string | null,
  workspaceId: string | null,
  onlyRestoring = false,
): File[] {
  const key = `${userId ?? ""}:${workspaceId ?? ""}`;
  if (!refusedFiles || refusedFiles.key !== key) return [];
  if (onlyRestoring && !refusedFiles.restoring) return [];
  const { files } = refusedFiles;
  refusedFiles = null;
  return files;
}

/** What a refused capture's Restore started from: its slot (as read) and files. */
type RefusedOrigin = { json: string; files: File[] };

/** A refused capture's files, left waiting (a Restore that may be closed unmade). */
function peekRefusedFiles(userId: string | null, workspaceId: string | null): File[] {
  const key = `${userId ?? ""}:${workspaceId ?? ""}`;
  return refusedFiles?.key === key ? refusedFiles.files : [];
}

/**
 * The capture's task as the file seam needs it (AT-3): made on the server,
 * waiting on this device to sync (offline: the files wait with it), or not
 * made at all (refused: nothing to attach to).
 */
export function taskForFiles(
  sending: Promise<{ created: readonly Pick<Task, "id">[]; queued: readonly string[] }>,
  id: string,
): Promise<{ id: string; queued: boolean } | null> {
  return sending
    .then(({ created, queued }) =>
      created.some((t) => t.id === id)
        ? { id, queued: false }
        : queued.includes(id)
          ? { id, queued: true }
          : null,
    )
    .catch(() => null);
}

/** The plain words of a title (tokens as their words): what the shell carries between types. */
function plainText(segments: readonly TitleSegment[]): string {
  return segments
    .map((s) => ("text" in s ? s.text : tokenText(s.token)))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** Where each date highlight sits: inside which text segment, from where to where. */
function highlightsBySegment(
  segments: readonly TitleSegment[],
  starts: Map<number, number>,
  spans: ReadonlyArray<[number, number]>,
): Array<{ index: number; start: number; end: number }> {
  const out: Array<{ index: number; start: number; end: number }> = [];
  for (const [a, b] of spans) {
    for (const [index, start] of starts) {
      const segment = segments[index];
      if (!segment || !("text" in segment)) continue;
      const end = start + segment.text.length;
      if (b <= start || a >= end) continue;
      out.push({ index, start: Math.max(a, start) - start, end: Math.min(b, end) - start });
    }
  }
  return out;
}

export function TaskCaptureBody({
  draft: shellDraft,
  onDraftChange,
  writable,
  onDone,
  context,
  typeChip,
  registerEscape,
  bar,
}: CaptureBodyProps) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId } = useWorkspace();
  const { assignees } = useAssignees();
  // What the workspace holds, from its shared store (TV-D11a): the app shell
  // keeps it warm, so projects, sections, teams and tags are there at once.
  const store = useWorkspaceStore(runtime, userId, workspaceId, writable);
  const snapshot = useStoreSnapshot(store);
  const bundle = snapshot.loaded ? snapshot.bundle : null;
  const isMac = isMacPlatform();
  // The draft belongs to whoever opened the capture, where they opened it:
  // a switch while it's open never files it under another (the shell closes).
  const [owner] = useState(() => ({ userId, workspaceId }));

  // ── the draft (restored on open, research §1.8) ──────────────────────────
  const held = context?.held;
  /** Forget the draft this capture writes to (a prefilled open's own, or the kept one). */
  const forgetDraft = () => {
    if (held) held.current = null;
    else {
      clearDraft(owner.userId, owner.workspaceId);
      lastTitleWords = "";
    }
  };
  /**
   * A restored refused capture was handed off (made, or waiting to sync): it's
   * no longer kept. Only if its slot and files are still the ones it started
   * from (another capture refused meanwhile keeps its own).
   */
  const consumeRefused = () => {
    const from = held?.from as RefusedOrigin | undefined;
    if (!held || !from) return;
    held.from = undefined;
    const now = loadDraft(owner.userId, owner.workspaceId, "refused");
    if (now && JSON.stringify(now) === from.json) {
      clearDraft(owner.userId, owner.workspaceId, "refused");
    }
    if (peekRefusedFiles(owner.userId, owner.workspaceId) === from.files) {
      takeRefusedFiles(owner.userId, owner.workspaceId);
    }
  };
  const [initial] = useState(() => {
    // An opener that prefills the line (chat's T, `/task`) starts a fresh
    // task in its own draft (`held`, this open's only): the person's kept
    // draft is never read, written or cleared by it.
    if (held) {
      const mine = held.current as CaptureDraft | null;
      // A refused capture's Restore (`fromRefused`): it starts from this
      // owner's refused one, read (not taken) from its slot, files and all;
      // both stay kept until it's made (`consumeRefused`). None here (a
      // switch of workspace since): it starts empty, not with another's words.
      if (!mine && context?.fromRefused) {
        const refusedHere = loadDraft(owner.userId, owner.workspaceId, "refused");
        held.from = refusedHere
          ? {
              json: JSON.stringify(refusedHere),
              files: peekRefusedFiles(owner.userId, owner.workspaceId),
            }
          : undefined;
      }
      const from = held.from as RefusedOrigin | undefined;
      let start: CaptureDraft =
        mine ??
        (from
          ? (JSON.parse(from.json) as CaptureDraft)
          : context?.fromRefused
            ? EMPTY_DRAFT
            : {
                ...EMPTY_DRAFT,
                segments: shellSegments(shellDraft, Boolean(bar && context?.literalDraft)),
              });
      // Typed under another type (⌘2, then back): those words come along.
      if (mine && shellDraft.trim() && shellDraft !== plainText(mine.segments)) {
        start = { ...start, segments: [{ text: shellDraft }] };
      }
      // Its files, while they still wait (a type switch and back too).
      const waiting = from ? peekRefusedFiles(owner.userId, owner.workspaceId) : [];
      const files = from && waiting === from.files ? waiting : [];
      return { draft: start, restored: false, files };
    }
    const stored = loadDraft(owner.userId, owner.workspaceId);
    // A capture the server refused comes back when nothing else is waiting.
    const refused = loadDraft(owner.userId, owner.workspaceId, "refused");
    const restored =
      stored && draftHasContent(stored)
        ? stored
        : refused && draftHasContent(refused)
          ? refused
          : null;
    const refusedNow = restored === refused;
    // The same open mounted again (the bar's words before its line took focus): what the
    // first mount found decides, or its own save would read as "Draft restored".
    const restoredHere = sameOpenRestored(Boolean(bar), context, Boolean(restored));
    if (refusedNow) clearDraft(owner.userId, owner.workspaceId, "refused");
    let start: CaptureDraft = restored ?? EMPTY_DRAFT;
    // Typed under another type (⌘2, then back): those words come along.
    if (shellDraft.trim() && shellDraft !== lastTitleWords) {
      start = { ...start, segments: [{ text: shellDraft }] };
    }
    // A filtered scope pre-fills its tags, assignee and priority (U2-5); a
    // List group's "+" its team, due day or status (TV-U10).
    const seed = context?.seed;
    if (!restored && seed) {
      start = {
        ...start,
        fields: {
          ...EMPTY_FIELDS,
          ...(seed.assigneeId !== undefined ? { assigneeId: seed.assigneeId } : {}),
          ...(seed.priority ? { priority: seed.priority } : {}),
          ...(seed.teamId ? { teamId: seed.teamId } : {}),
          ...(seed.dueDay ? { dueDay: seed.dueDay } : {}),
          ...(seed.status ? { status: seed.status } : {}),
          // A Board column's own status (TV-U11) rides with its category.
          ...(seed.status && seed.statusId
            ? { statusId: seed.statusId, statusName: seed.statusName ?? null }
            : {}),
          tags: (seed.tagIds ?? []).map((id) => ({ id, name: "" })),
        },
      };
    }
    return {
      draft: start,
      restored: restoredHere,
      // A refused capture opened again (or by its Restore) brings its files
      // back too (AT-3).
      files: refusedNow
        ? takeRefusedFiles(owner.userId, owner.workspaceId)
        : restoredHere
          ? takeRefusedFiles(owner.userId, owner.workspaceId, true)
          : [],
    };
  });
  const [segments, setSegments] = useState<TitleSegment[]>(initial.draft.segments);
  const [segmentKeys, setSegmentKeys] = useState<Array<NodeKey | null>>([]);
  const [keep, setKeep] = useState<string[]>(initial.draft.keep);
  // The description is Markdown, typed in the one description editor (call
  // #15). What it holds right now is read through a ref: ⏎ in it creates
  // before React has re-rendered the last keystroke (MOD-117).
  const [description, setTypedDescription] = useState(initial.draft.description);
  const descriptionNow = useRef(description);
  const descriptionApi = useRef<EntityTextEditorApi | null>(null);
  // In the bar the description waits for ⇧↵ or its "+ Description" (AC23, AC24).
  const [showDescription, setShowDescription] = useState(false);
  const revealDescription = () => {
    setShowDescription(true);
    window.setTimeout(() => descriptionApi.current?.focus(), 0);
  };
  const eventRow = useRef<HTMLButtonElement | null>(null);
  // A chat message's dates, offered and not applied (47 a).
  const [dateOffer, setDateOffer] = useState<string[]>(() =>
    bar && context?.literalDraft && shellDraft.trim()
      ? resolveTitle([{ text: shellDraft }]).phrases
      : [],
  );
  /**
   * People `@`-mentioned in the description: told once the task exists. The
   * draft keeps each one's label (the words the menu wrote into the
   * description, which the draft holds anyway: a name, or an email for
   * someone without one); an older draft's id-only entry reads its name off
   * the member list at create.
   */
  const [mentioned, setMentioned] = useState<Array<{ id: string; label: string | null }>>(
    () => initial.draft.mentions ?? [],
  );
  const onDescriptionTyped = (value: string) => {
    descriptionNow.current = value;
    setTypedDescription(value);
  };
  /** Put a description in from outside the editor (a restored draft, a clear). */
  const setDescription = (value: string) => {
    onDescriptionTyped(value);
    descriptionApi.current?.setValue(value);
    if (!value) setMentioned([]);
  };
  const [subtasks, setSubtasks] = useState<string[]>(initial.draft.subtasks);
  const [fields, setFields] = useState<DraftFields>(initial.draft.fields);
  const [destination, setDestination] = useState<{
    projectId: string | null;
    sectionId: string | null;
  }>(() => startDestination(Boolean(bar), context, initial.draft.fields.destination));
  const [keptDestination] = useState(() => initial.draft.fields.destination ?? null);
  const [sourceOn, setSourceOn] = useState(() => sourceStartsOn(context?.source, Boolean(bar)));
  const [restoredNotice, setRestoredNotice] = useState(initial.restored);
  const [pasted, setPasted] = useState<string | null>(initial.draft.pasted ?? null);
  const pastedRef = useRef(pasted);
  useEffect(() => {
    pastedRef.current = pasted;
  });
  const [hint, setHint] = useState<string | null>(null);
  const [openPill, setOpenPill] = useState<OpenPill>(null);
  const [destinationOpen, setDestinationOpen] = useState(false);
  const [files, setFiles] = useState<File[]>(initial.files);
  // A task template picked (`/template`, More → Template…, TV-D15).
  const templateProvider = runtime?.tasks.applyTaskTemplate ? captureTemplates() : null;
  const [template, setTemplate] = useState<CaptureTemplateChoice | null>(null);
  const [pickingTemplate, setPickingTemplate] = useState(false);
  /** A template's tasks are being made: the capture waits (it's online only). */
  const [applyingTemplate, setApplyingTemplate] = useState(false);
  // What `/` offers is read inside a stable callback: through a ref.
  const templateDue = Boolean(template?.dated && template.anchor === "due");
  const templateOn = useRef(false);
  templateOn.current = Boolean(templateProvider) && !template;
  const titleApi = useRef<TitleEditorApi | null>(null);
  const subtaskRefs = useRef<Array<HTMLInputElement | null>>([]);
  const createListRef = useRef<HTMLButtonElement>(null);
  /** The token just recognised: Esc right after turns it back into words. */
  const justInserted = useRef<{ key: NodeKey; baseline: string | null } | null>(null);
  const effects = useRef<Record<string, Map<string, EntryEffect>>>({});

  // Keep the draft on the device as it changes (a prefilled open: in its own).
  useEffect(() => {
    const now = {
      segments,
      keep,
      description,
      subtasks,
      // Only the bar's Task type changes where the kept draft was going: the Inbox keeps it
      // (it's kept per type), and so does the old dialog (⌘⇧K is "here", never kept).
      fields: { ...fields, destination: bar && !context?.inbox ? destination : keptDestination },
      pasted,
      mentions: mentioned,
    };
    if (held) held.current = now;
    else saveDraft(owner.userId, owner.workspaceId, now);
  }, [
    owner,
    held,
    segments,
    keep,
    description,
    subtasks,
    fields,
    destination,
    keptDestination,
    context?.inbox,
    pasted,
    mentioned,
  ]);

  // The title takes the caret once the dialog has settled.
  useEffect(() => {
    const id = window.setTimeout(() => titleApi.current?.focus(), 30);
    return () => window.clearTimeout(id);
  }, []);

  // A hint ("@Acme moved into the destination") fades after a moment.
  useEffect(() => {
    if (!hint) return;
    const id = window.setTimeout(() => setHint(null), 4000);
    return () => window.clearTimeout(id);
  }, [hint]);

  // ── what the bundle knows ─────────────────────────────────────────────────
  const projects = useMemo(
    () =>
      (bundle?.buckets ?? [])
        .filter((b) => !b.isSystem && !b.deletedAt)
        .sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0)),
    [bundle],
  );
  const sections = useMemo(
    () =>
      [...(bundle?.sections ?? [])].sort(
        (a, b) => a.position - b.position || a.name.localeCompare(b.name),
      ),
    [bundle],
  );
  const teams = useMemo(() => bundle?.teams ?? [], [bundle]);
  const tags = useMemo(() => (bundle?.tags ?? []).filter((t) => !t.deletedAt), [bundle]);
  const people = useMemo(
    () =>
      assignees.map((a) => ({
        userId: a.userId,
        name: a.isMe ? a.fullName || "You" : a.name,
        fullName: a.fullName,
        avatarUrl: a.avatarUrl,
        isMe: a.isMe,
        canTakeTasks: a.canTakeTasks,
      })),
    [assignees],
  );
  // The title's person tokens look their photo and own name up here (MOD-96).
  const tokenPerson = useMemo(() => {
    const byId = new Map<string, TokenPerson>(
      assignees.map((a) => [a.userId, { avatarUrl: a.avatarUrl, name: a.fullName || "?" }]),
    );
    return (id: string) => byId.get(id) ?? null;
  }, [assignees]);
  const menuPeople = useMemo<CapturePerson[]>(() => people.filter((p) => p.canTakeTasks), [people]);

  // ── a restored draft's names, looked up again (it keeps ids only) ─────────
  // A linked thing's title comes from References, per reader: one the person
  // can no longer open reads "Private item" on its chip, and leaves the title
  // and the links.
  const restoredThings = useMemo(
    () =>
      segments.flatMap((s) =>
        "token" in s && s.token.kind === "thing" && !s.token.label ? [s.token.ref] : [],
      ),
    [segments],
  );
  const referenceState = useReferences(restoredThings);
  const titleSegments = useMemo<TitleSegment[]>(
    () =>
      segments.map((s) => {
        if (!("token" in s) || s.token.kind !== "thing" || s.token.label) return s;
        const state = referenceState(s.token.ref);
        if (state?.status === "ready") return { token: { ...s.token, label: state.facts.title } };
        if (state && state.status !== "loading") return { text: "" };
        return s;
      }),
    [segments, referenceState],
  );
  // People, teams and tags get their names back once the lists are here; one
  // that's gone (a member who left, a deleted tag) leaves the title.
  const hydrated = useRef(false);
  useEffect(() => {
    // Only once the store has answered: an empty bundle would read as "gone".
    if (hydrated.current || !bundle || people.length === 0) return;
    hydrated.current = true;
    titleApi.current?.mapTokens((token) => {
      if (token.kind === "person" && !token.label) {
        const p = people.find((x) => x.userId === token.userId);
        return p ? { ...token, label: p.name } : null;
      }
      if (token.kind === "team" && !token.label) {
        const t = teams.find((x) => x.id === token.teamId);
        return t ? { ...token, label: t.name, letters: t.mark || null, color: t.color } : null;
      }
      if (token.kind === "tag" && token.tagId && !token.label) {
        const t = tags.find((x) => x.id === token.tagId);
        return t ? { ...token, label: t.name, color: t.color } : null;
      }
      return token;
    });
  }, [bundle, people, teams, tags]);

  // ── what the title says ───────────────────────────────────────────────────
  const manualDates = useMemo(
    () => ({
      dueDay: fields.dueDay ?? null,
      scheduledAt: fields.scheduledAt ?? null,
      recurrence: fields.recurrence ?? null,
    }),
    [fields.dueDay, fields.scheduledAt, fields.recurrence],
  );
  const resolved = useMemo(
    () => resolveTitle(titleSegments, { keep, manualDates }),
    [titleSegments, keep, manualDates],
  );
  const dates = captureDates(resolved, manualDates);
  const highlights = useMemo(
    () => highlightsBySegment(titleSegments, resolved.segmentStarts, resolved.highlights),
    [titleSegments, resolved],
  );

  const tagValues = useMemo(() => {
    const out: PillValues["tags"] = [];
    const seen = new Set<string>();
    const add = (t: { id: string | null; name: string; color?: string | null }) => {
      const key = t.id ?? `new:${t.name.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      const known = t.id ? tags.find((x) => x.id === t.id) : null;
      out.push({ id: t.id, name: known?.name ?? t.name, color: known?.color ?? t.color ?? null });
    };
    for (const t of fields.tags) add(t);
    for (const t of resolved.tags) add({ id: t.tagId, name: t.label, color: t.color });
    return out.filter((t) => t.name);
  }, [fields.tags, resolved.tags, tags]);

  const values: PillValues = {
    assigneeId: resolved.single.person ? resolved.single.person.userId : fields.assigneeId,
    teamId: resolved.single.team?.teamId ?? fields.teamId ?? null,
    dueDay: dates.dueDay,
    scheduledAt: dates.scheduledAt,
    recurrence: dates.recurrence,
    priority: resolved.single.priority?.level ?? fields.priority ?? null,
    estimateMinutes: resolved.single.estimate?.minutes ?? fields.estimateMinutes ?? null,
    remindAt: resolved.single.remind?.at ?? fields.remindAt ?? null,
    tags: tagValues,
    waitingOn: fields.waitingOn,
    status: fields.status ?? null,
    statusName: fields.statusId ? (fields.statusName ?? null) : null,
  };

  // ── where it goes ─────────────────────────────────────────────────────────
  // A kept draft's project may be gone since (deleted, or no longer shared with you):
  // in the bar it lands "here" instead (the old dialog runs unchanged, spec §16).
  const inBar = Boolean(bar);
  useEffect(() => {
    const back = goneDestination(inBar && Boolean(bundle), projects, destination, context);
    if (back) setDestination(back);
  }, [inBar, bundle, projects, destination, context]);
  const team = teams.find((t) => t.id === values.teamId) ?? null;
  const teamDefault = team?.defaultProjectId
    ? (projects.find((p) => p.id === team.defaultProjectId) ?? null)
    : null;
  const chosen = destination.projectId
    ? (projects.find((p) => p.id === destination.projectId) ?? null)
    : null;
  const projectId = destination.projectId ?? (team ? (teamDefault?.id ?? null) : null);
  const sectionId = destination.projectId ? destination.sectionId : null;
  /** A team task needs a project its members can see (94). */
  const needsProject = Boolean(team) && !destination.projectId && !teamDefault;
  const assigneeOther =
    values.assigneeId && values.assigneeId !== userId ? values.assigneeId : null;
  /** `@person` with no project: unfiled, the empty project slot shows (20a). */
  const unfiledFor = !projectId && !team && assigneeOther ? assigneeOther : null;
  const personName = (id: string) => people.find((p) => p.userId === id)?.name ?? "them";
  const sectionName = sectionId ? sections.find((s) => s.id === sectionId)?.name : null;

  const destinationLabel = (() => {
    if (needsProject) return "Pick a project";
    if (destination.projectId) {
      const name = chosen?.name ?? "Project";
      return sectionName ? `${name} › ${sectionName}` : name;
    }
    if (teamDefault) return teamDefault.name;
    if (unfiledFor) return "No project";
    return "Inbox";
  })();

  const title = resolved.title.trim();
  const canCreate = writable && title.length > 0 && !needsProject;

  // ── the menus ─────────────────────────────────────────────────────────────
  const mentionCandidates = useCallback(
    (query: string, base: MentionCandidate[]) => {
      const entries = mentionEntries(query, base, {
        people: menuPeople,
        teams,
        projects,
        sections,
      });
      effects.current["@"] = entries.effects;
      return entries.candidates;
    },
    [menuPeople, teams, projects, sections],
  );
  const tagCandidates = useCallback(
    (query: string, base: MentionCandidate[], loading: boolean) => {
      const entries = tagEntries(query, base, { tags, projects }, loading);
      effects.current["#"] = entries.effects;
      return entries.candidates;
    },
    [tags, projects],
  );
  const commandCandidates = useCallback((query: string, base: MentionCandidate[]) => {
    const entries = commandEntries(query, base, { templates: templateOn.current });
    effects.current["/"] = entries.effects;
    return entries.candidates;
  }, []);

  /** A hand pick clears the field's own hand value when a token takes it over. */
  const clearHandValue = (kind: CaptureToken["kind"]) => {
    setFields((f) => {
      switch (kind) {
        case "person":
          return { ...f, assigneeId: undefined };
        case "team":
          return { ...f, teamId: undefined };
        case "due":
          return { ...f, dueDay: null };
        case "schedule":
          return { ...f, scheduledAt: null };
        case "repeat":
          return { ...f, recurrence: null };
        case "priority":
          return { ...f, priority: null };
        case "estimate":
          return { ...f, estimateMinutes: null };
        case "remind":
          return { ...f, remindAt: null };
        default:
          return f;
      }
    });
  };

  const openField = (field: Extract<EntryEffect, { kind: "open" }>["field"]) => {
    if (field === "due") setOpenPill("due");
    else if (field === "priority") setOpenPill("priority");
    else if (field === "template") openTemplate();
    else setOpenPill("more");
  };

  const pickDestination = (projectIdPicked: string, section: string | null, label: string) => {
    setDestination({ projectId: projectIdPicked, sectionId: section });
    setHint(`@${label} moved into the destination`);
  };

  /** A token in place of the typed `@word` (one per single-value field). */
  const tokenEdit =
    (token: CaptureToken) =>
    (api: MenuPickApi): void => {
      api.removeQuery();
      // One value per field: an earlier token of the kind falls back to words.
      if (SINGLE_VALUE_KINDS.has(token.kind)) $tokensToText((t) => t.kind === token.kind);
      const node = $createCaptureTokenNode(token);
      api.insert([node, $createTextNode(" ")]);
      justInserted.current = { key: node.getKey(), baseline: null };
    };
  /** The typed `@word` goes, and something else happens (the destination, a pill). */
  const elsewhere =
    (run: () => void) =>
    (api: MenuPickApi): void => {
      api.removeQuery();
      run();
    };

  const onPick: MenuPick = (candidate) => {
    const token = ((): CaptureToken | null => {
      switch (candidate.kind) {
        case "person":
          return {
            kind: "person",
            userId: candidate.memberId,
            label: people.find((p) => p.userId === candidate.memberId)?.name ?? candidate.label,
          };
        case "team":
          return {
            kind: "team",
            teamId: candidate.teamId,
            label: candidate.label,
            letters: candidate.letters,
            color: candidate.color ?? null,
          };
        case "entity":
          return candidate.ref.type === "bucket"
            ? null
            : { kind: "thing", ref: candidate.ref, label: candidate.label };
        case "tag":
          return {
            kind: "tag",
            tagId: candidate.tagId,
            label: candidate.label,
            color: candidate.color,
          };
        case "command": {
          const day = candidate.command === "date" ? null : dateCommandDay(candidate.command);
          return day ? { kind: "due", day, label: candidate.label } : null;
        }
        case "action": {
          const effect = effectOf(candidate.id);
          return effect?.kind === "token" ? effect.token : null;
        }
        default:
          return null;
      }
    })();
    if (token) {
      clearHandValue(token.kind);
      return tokenEdit(token);
    }
    if (candidate.kind === "entity" && candidate.ref.type === "bucket") {
      const { id } = candidate.ref;
      const label = candidate.label;
      return elsewhere(() => pickDestination(id, null, label));
    }
    if (candidate.kind === "command" && candidate.command === "date") {
      return elsewhere(() => setOpenPill("due"));
    }
    if (candidate.kind === "action") {
      const effect = effectOf(candidate.id);
      if (effect?.kind === "destination") {
        return elsewhere(() => pickDestination(effect.projectId, effect.sectionId, effect.label));
      }
      if (effect?.kind === "open") return elsewhere(() => openField(effect.field));
    }
    return null;
  };
  const effectOf = (id: string): EntryEffect | undefined =>
    effects.current["/"]?.get(id) ?? effects.current["@"]?.get(id) ?? effects.current["#"]?.get(id);

  // ── title changes ─────────────────────────────────────────────────────────
  const onTitleChange = (next: TitleSegment[], keys: Array<NodeKey | null>) => {
    setSegments(next);
    setSegmentKeys(keys);
    const words = plainText(next);
    // The kept draft's words (a prefilled open's are its own, in `held`).
    if (!held) lastTitleWords = words;
    onDraftChange(words);
    const just = justInserted.current;
    if (just) {
      const now = JSON.stringify(next);
      if (just.baseline === null) just.baseline = now;
      else if (just.baseline !== now) justInserted.current = null;
    }
  };

  // ── hand picks ────────────────────────────────────────────────────────────
  /**
   * A date cleared by hand stays cleared (MOD-133): the words that would set
   * it again on the next read (its token's, the date words it came from) are
   * kept as words, as Esc keeps a highlight.
   */
  const keepCleared = (field: ClearedDateField) => {
    const phrases = keepOnClear(titleSegments, field, { keep, manualDates });
    if (phrases.length === 0) return;
    setKeep((k) => [...k, ...phrases.filter((p) => !k.includes(p))]);
  };
  const onPillChange = (change: PillChange) => {
    const api = titleApi.current;
    const words = (kind: CaptureToken["kind"]) => api?.tokensToText((t) => t.kind === kind);
    switch (change.field) {
      case "assignee":
        words("person");
        setFields((f) => ({ ...f, assigneeId: change.value }));
        return;
      case "team":
        words("team");
        setFields((f) => ({ ...f, teamId: change.value }));
        return;
      case "due":
        if (change.value === null) keepCleared("due");
        words("due");
        setFields((f) => ({ ...f, dueDay: change.value }));
        return;
      case "schedule":
        if (change.value === null) keepCleared("schedule");
        words("schedule");
        setFields((f) => ({ ...f, scheduledAt: change.value }));
        return;
      case "repeat":
        if (change.value === null) keepCleared("repeat");
        words("repeat");
        setFields((f) => ({ ...f, recurrence: change.value }));
        return;
      case "priority":
        words("priority");
        setFields((f) => ({ ...f, priority: change.value }));
        return;
      case "estimate":
        words("estimate");
        setFields((f) => ({ ...f, estimateMinutes: change.value }));
        return;
      case "remind":
        if (change.value === null) keepCleared("remind");
        words("remind");
        setFields((f) => ({ ...f, remindAt: change.value }));
        return;
      case "status":
        // A List group's "+" set it (TV-U10); its chip's × clears it, with
        // a Board column's own status (TV-U11).
        setFields((f) => ({ ...f, status: change.value, statusId: null, statusName: null }));
        return;
      case "tag": {
        const { tag, on } = change;
        if (on) {
          setFields((f) =>
            f.tags.some((t) => t.id === tag.id) ? f : { ...f, tags: [...f.tags, tag] },
          );
        } else {
          api?.tokensToText((t) => t.kind === "tag" && t.tagId === tag.id);
          setFields((f) => ({ ...f, tags: f.tags.filter((t) => t.id !== tag.id) }));
        }
        return;
      }
      case "waiting":
        setFields((f) => ({
          ...f,
          waitingOn: change.on
            ? [...new Set([...f.waitingOn, change.userId])]
            : f.waitingOn.filter((id) => id !== change.userId),
        }));
        return;
    }
  };

  // ── templates and files (seams for TV-D15 and AT-2/AT-3) ──────────────────
  const openTemplate = () => {
    if (!templateProvider) return;
    setOpenPill(null);
    setPickingTemplate(true);
  };
  /** A template picked: its title when none is typed, its project when none is picked. */
  const pickTemplate = (choice: CaptureTemplateChoice) => {
    setTemplate(choice);
    setPickingTemplate(false);
    if (!title.trim()) titleApi.current?.setSegments([{ text: choice.title ?? choice.name }]);
    if (!destination.projectId && choice.project && projects.some((p) => p.id === choice.project)) {
      setDestination({ projectId: choice.project, sectionId: null });
    }
    // What was typed below the title waits until the template is removed.
    if (description.trim() || subtasks.some((line) => line.trim())) {
      setHint("Your description and subtasks are set aside while the template is on.");
    }
    titleApi.current?.focus();
  };

  const takeFiles = (incoming: File[]) => {
    if (incoming.length === 0) return false;
    if (!captureAttachments()) {
      toast("Add files from the task once it's created.");
      return true;
    }
    setFiles((prev) => [...prev, ...incoming]);
    return true;
  };

  // ── creating ──────────────────────────────────────────────────────────────
  const lineContext = useMemo(
    () => ({
      people: menuPeople.map((p) => ({ userId: p.userId, name: p.name })),
      teams: teams.map((t) => ({
        id: t.id,
        name: t.name,
        letters: t.mark || null,
        color: t.color,
      })),
      tags: tags.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    }),
    [menuPeople, teams, tags],
  );

  /**
   * Who a task goes to: the person named, else the one picked on the pill,
   * else nobody when it's for a team (so the team can claim it, 54), else you.
   */
  const assigneeFor = (person: string | undefined, teamId: string | null) =>
    person !== undefined
      ? person
      : values.assigneeId !== undefined
        ? values.assigneeId
        : teamId
          ? null
          : undefined;

  /** A team's default project, when this person can see it. */
  const defaultProjectOf = (teamId: string | null): string | null => {
    const team = teamId ? teams.find((t) => t.id === teamId) : null;
    const id = team?.defaultProjectId ?? null;
    return id && projects.some((p) => p.id === id) ? id : null;
  };

  /**
   * One typed line (a subtask, a pasted line) as a task, under its own words.
   * A top-level line takes the pills; a subtask takes its parent's project,
   * section and person (U14-6), unless it names its own person.
   */
  const lineTask = (
    line: string,
    base: { bucketId: string; parent: CaptureTaskPlan | null; position: string },
  ): CaptureTaskPlan | null => {
    const read = resolveTitle(segmentsFromLine(line, lineContext));
    const words = read.title.trim();
    if (!words) return null;
    const own = captureDates(read);
    const hasOwnDate = Boolean(own.dueDay || own.scheduledAt || own.recurrence);
    const parent = base.parent;
    const ownPerson = read.single.person?.userId;
    if (parent) {
      // A parent routed to a team in a project this person can't see: the
      // subtask goes with the team too, so the server files it beside it.
      const routedUnseen = Boolean(parent.teamId) && !parent.projectId;
      return {
        id: newTaskId(),
        title: words,
        description: "",
        projectId: parent.projectId,
        sectionId: parent.sectionId,
        teamId: routedUnseen ? parent.teamId : null,
        assigneeId: ownPerson !== undefined ? ownPerson : parent.assigneeId,
        parentId: parent.id,
        position: base.position,
        dueDay: hasOwnDate ? own.dueDay : null,
        dueTime: hasOwnDate ? own.dueTime : null,
        scheduledAt: hasOwnDate ? own.scheduledAt : null,
        recurrence: hasOwnDate ? own.recurrence : null,
        priority: null,
        estimateMinutes: null,
        tags: read.tags.map((t) => ({ id: t.tagId, name: t.label })),
        links: [],
        fromSource: false,
        remindAt: null,
        waitingOn: [],
      };
    }
    const teamId = read.single.team?.teamId ?? values.teamId;
    // A line routed to its own team, with no project picked: the team's default.
    const projectId = base.bucketId || (read.single.team ? (defaultProjectOf(teamId) ?? "") : "");
    return {
      id: newTaskId(),
      title: words,
      description: "",
      projectId,
      sectionId: projectId === base.bucketId ? sectionId : null,
      teamId,
      assigneeId: assigneeFor(ownPerson, teamId),
      parentId: null,
      position: base.position,
      dueDay: hasOwnDate ? own.dueDay : values.dueDay,
      dueTime: hasOwnDate ? own.dueTime : dates.dueTime,
      scheduledAt: hasOwnDate ? own.scheduledAt : values.scheduledAt,
      recurrence: hasOwnDate ? own.recurrence : values.recurrence,
      priority: values.priority,
      estimateMinutes: null,
      tags: [...values.tags, ...read.tags.map((t) => ({ id: t.tagId, name: t.label }))],
      links: [],
      fromSource: sourceOn && Boolean(context?.source),
      remindAt: null,
      waitingOn: [],
    };
  };

  /** A pasted line as the preview shows it. */
  const describeLine = (line: string): { title: string; facts: string[] } => {
    const read = resolveTitle(segmentsFromLine(line, lineContext));
    const when = captureDates(read);
    const facts: string[] = [];
    if (when.scheduledAt) facts.push(formatDayTime(when.scheduledAt));
    else if (when.dueDay) facts.push(`Due ${formatDay(new Date(`${when.dueDay}T00:00:00`))}`);
    if (read.single.person) facts.push(read.single.person.label);
    if (read.single.team) facts.push(read.single.team.label);
    for (const t of read.tags) facts.push(`#${t.label}`);
    return { title: read.title || line, facts };
  };

  const currentDraft = (): CaptureDraft => ({
    segments,
    keep,
    description,
    subtasks,
    fields,
    mentions: mentioned,
  });

  // A capture the server refused comes back: straight into this capture when
  // it's open and empty; otherwise it's kept in its own slot on the device
  // (never over what's being typed now) and the toast offers "Restore", which
  // puts it into the open capture or opens one with it (U14-11).
  const mounted = useRef(true);
  const segmentsRef = useRef(segments);
  useEffect(() => {
    segmentsRef.current = segments;
  });
  const fill = (kept: CaptureDraft, keptFiles: File[] = []) => {
    titleApi.current?.setSegments(kept.segments);
    setKeep(kept.keep);
    setDescription(kept.description);
    setMentioned(kept.mentions ?? []);
    setSubtasks(kept.subtasks);
    setFields(kept.fields);
    setPasted(kept.pasted ?? null);
    setFiles(keptFiles);
    setRestoredNotice(false);
    titleApi.current?.focus();
  };
  const fillRef = useRef(fill);
  useEffect(() => {
    fillRef.current = fill;
  });
  // This open's own draft cell (the shell keeps it for the open: stable).
  const heldRef = useRef(held);
  useEffect(() => {
    // Answers whether the refused slot stays kept: a prefilled open's draft
    // isn't on the device, so it keeps the refused one there until it's made.
    const restore = (kept: CaptureDraft, keptFiles: File[], slot: { json: string } | null) => {
      fillRef.current(kept, keptFiles);
      const mine = heldRef.current;
      if (!mine || !slot) return false;
      mine.from = { json: slot.json, files: keptFiles };
      return true;
    };
    openBody = restore;
    return () => {
      mounted.current = false;
      if (openBody === restore) openBody = null;
    };
  }, []);
  const putBack = (kept: CaptureDraft, message: string, keptFiles: File[] = []) => {
    const empty = segmentsRef.current.every((x) => "text" in x && !x.text.trim());
    const { userId: who, workspaceId: where } = owner;
    if (mounted.current && empty && !pastedRef.current) {
      fill(kept, keptFiles);
      if (held) {
        // A prefilled open's draft isn't on the device: the refused one is
        // kept in its slot too (Esc loses nothing), and making it ends that.
        saveDraft(who, where, kept, "refused");
        refusedFiles =
          keptFiles.length > 0 ? { key: `${who ?? ""}:${where ?? ""}`, files: keptFiles } : null;
        const now = loadDraft(who, where, "refused");
        held.from = now
          ? { json: JSON.stringify(now), files: refusedFiles?.files ?? [] }
          : undefined;
      }
      toast.error(message, { description: "Your capture is back: change it and try again." });
      return;
    }
    saveDraft(who, where, kept, "refused");
    // Its files can't go in the device slot: they wait in memory for Restore.
    refusedFiles =
      keptFiles.length > 0 ? { key: `${who ?? ""}:${where ?? ""}`, files: keptFiles } : null;
    toast.error(message, {
      description: "Your capture is kept on this device.",
      action: {
        label: "Restore",
        onClick: () => {
          const waiting = loadDraft(who, where, "refused");
          if (!waiting) return;
          if (!openBody && draftHasContent(loadDraft(who, where) ?? EMPTY_DRAFT)) {
            // The person keeps another draft: it stays where it is, and the
            // refused capture opens in its own; it stays kept in its slot
            // until it's made (Esc, or an open that doesn't happen, loses
            // nothing).
            dispatchOpenCapture({
              type: "task",
              draft: plainText(waiting.segments),
              fromRefused: true,
            });
            return;
          }
          if (openBody) {
            const keeps = openBody(waiting, peekRefusedFiles(who, where), {
              json: JSON.stringify(waiting),
            });
            if (!keeps) {
              clearDraft(who, where, "refused");
              takeRefusedFiles(who, where);
            }
          } else {
            clearDraft(who, where, "refused");
            // The capture that opens takes the files with the draft.
            if (refusedFiles) refusedFiles.restoring = true;
            saveDraft(who, where, waiting);
            lastTitleWords = "";
            dispatchOpenCapture();
          }
        },
      },
    });
  };

  /** Clear for the next one; "Create more" keeps the pills and the destination. */
  const resetForMore = () => {
    setFields((f) => ({
      ...EMPTY_FIELDS,
      assigneeId: values.assigneeId,
      teamId: values.teamId,
      priority: values.priority,
      tags: values.tags.flatMap((t) => (t.id ? [{ id: t.id, name: t.name, color: t.color }] : [])),
      waitingOn: f.waitingOn,
    }));
    titleApi.current?.setSegments([]);
    setKeep([]);
    setDescription("");
    setSubtasks([]);
    setFiles([]);
    setRestoredNotice(false);
    titleApi.current?.focus();
  };

  /** Save a plan behind the closed capture; answers with what was created and
   *  what waits on this device to sync (offline). */
  const send = async (
    plan: CapturePlan,
    kept: CaptureDraft | null,
    batch: boolean,
    /** The capture's files: they come back with it if nothing was made. */
    keptFiles: File[] = [],
  ): Promise<{ created: Task[]; queued: readonly string[] }> => {
    if (!runtime) return { created: [], queued: [] };
    const deps = { runtime, userId, store };
    let result: CaptureResult;
    try {
      result = await runCapture(plan, deps);
    } catch (error) {
      result = { created: [], queued: [], error, extrasFailed: 0 };
    }
    const landed = result.created.length + result.queued.length;
    const undoSaved = () => {
      void undoCapture(deps, plan.workspaceId, result.created).then(({ error }) => {
        if (error) toast.error("Some weren't undone. Delete them from the list.");
      });
    };
    if (result.error) {
      // The network never fails a capture (it waits on the device); this is
      // the server saying no. With nothing saved, the capture comes back.
      const message =
        result.error instanceof Error ? result.error.message : "Couldn't create the task.";
      if (landed === 0) {
        if (kept) putBack(kept, message, keptFiles);
        else toast.error(message);
      } else if (batch && result.created.length > 0) {
        // Part of a list: what saved can go again with one Undo.
        undoToast(`${landed} of ${plan.tasks.length} saved`, {
          description: message,
          onUndo: undoSaved,
        });
      } else {
        toast.error(`${landed} of ${plan.tasks.length} saved`, { description: message });
      }
      return { created: result.created, queued: result.queued };
    }
    if (result.queued.length > 0) {
      // Offline: they wait on this device and go once it's back (default g).
      const queued = queuedToast(plan.tasks, result.queued.length, placeLabel, Boolean(bar));
      toast(queued.title, { description: queued.description });
      return { created: result.created, queued: result.queued };
    }
    if (batch) {
      const n = result.created.length;
      undoToast(`${n} ${n === 1 ? "task" : "tasks"} created`, { onUndo: undoSaved });
      return { created: result.created, queued: result.queued };
    }
    const first = result.created[0];
    if (!first) return { created: result.created, queued: result.queued };
    if (result.extrasFailed > 0) {
      toast.error("The task is saved, but a link or reminder didn't save.");
    }
    madeToast(first, summaryText, Boolean(bar), undoSaved);
    return { created: result.created, queued: result.queued };
  };

  const placeLabel = destination.projectId || teamDefault ? destinationLabel : "Inbox";
  const summaryText = summaryFor(values, placeLabel, Boolean(bar));

  const submit = (more: boolean) => {
    if (pasted) {
      createPasted(more);
      return;
    }
    if (!title) return;
    if (!runtime || !workspaceId) {
      toast.error("Pick a workspace first.");
      return;
    }
    if (!writable) {
      toast.error("You have view-only access to tasks.");
      return;
    }
    if (template) {
      createFromTemplate(template, more);
      return;
    }
    if (needsProject) {
      setHint("A task for a team needs a project its members can see. Pick one above.");
      setDestinationOpen(true);
      return;
    }
    // "" is your Inbox; the position is set on the way, first in its list.
    const bucketId = projectId ?? "";
    const describedAs = descriptionNow.current.trim();
    // What the description references is linked by the server when the task
    // is saved (spine__sync_refs); the title's things are linked from here.
    const main: CaptureTaskPlan = {
      id: newTaskId(),
      title,
      description: describedAs,
      projectId: bucketId,
      sectionId,
      teamId: values.teamId,
      assigneeId: assigneeFor(undefined, values.teamId),
      parentId: null,
      position: "",
      dueDay: values.dueDay,
      dueTime: dates.dueTime,
      scheduledAt: values.scheduledAt,
      recurrence: values.recurrence,
      priority: values.priority,
      estimateMinutes: values.estimateMinutes,
      tags: values.tags,
      links: resolved.things.map((t) => ({ ref: t.ref, label: t.label })),
      // A person whose "@Name" was taken out again isn't told.
      mentions: mentionsStillIn(
        mentioned.flatMap((p) => {
          // A restored draft's person: their name as the members list has it.
          const label = p.label ?? assignees.find((a) => a.userId === p.id)?.fullName ?? null;
          return label ? [{ id: p.id, label }] : [];
        }),
        descriptionPlainText(describedAs),
      ),
      fromSource: sourceOn && Boolean(context?.source),
      remindAt: values.remindAt,
      waitingOn: values.waitingOn,
      status: values.status,
      // A Board column's own status belongs to the project it was opened
      // in: filed elsewhere, the task takes that project's first of the
      // category (TV-U11).
      // (Your Inbox is "no project" on both sides: the default set's.)
      statusId:
        values.status &&
        fields.statusId &&
        (projectId ?? null) === (context?.destination?.projectId ?? null)
          ? fields.statusId
          : null,
    };
    const lines = subtasks.map((s) => s.trim()).filter(Boolean);
    const childPositions = positionsAfter(lines.length, []);
    const children = lines.flatMap((line, i) => {
      const task = lineTask(line, { bucketId, parent: main, position: childPositions[i] });
      return task ? [task] : [];
    });
    const plan: CapturePlan = {
      workspaceId,
      tasks: [main, ...children],
      source: context?.source ?? null,
      queueTop: Boolean(context?.queueTop),
    };
    const kept = currentDraft();
    const handler = files.length > 0 ? captureAttachments() : null;
    const filesNow = files;
    consumeRefused();
    // The capture closes (or clears) at once; the task saves behind it.
    if (more) resetForMore();
    else {
      forgetDraft();
      onDraftChange("");
      onDone();
    }
    const sending = send(plan, kept, false, filesNow);
    // Files go up once the task exists, or wait with it on this device when
    // it was made offline (the AT-3 seam): the task is always created first.
    if (handler && userId) {
      handler({ workspaceId, userId, task: taskForFiles(sending, main.id), files: filesNow });
    }
    // The opener asked to hear about it (chat's `/task` puts a chip there).
    const onCreated = context?.onCreated;
    if (onCreated) {
      void taskForFiles(sending, main.id).then((made) => {
        if (made) onCreated({ type: "task", id: main.id }, main.title);
      });
    }
  };

  /**
   * Create from the picked template (TV-D15): the task and its subtasks are
   * made on the server from the template, with the title typed, the
   * destination, Due as the date its dates count from, and Assign.
   */
  const createFromTemplate = (choice: CaptureTemplateChoice, more: boolean) => {
    if (!templateProvider || !runtime || !workspaceId || !store || !userId || applyingTemplate) {
      return;
    }
    // A template brings its own tags, priority, dates and the rest: what the
    // title or More set beyond the person and Due would be lost, so it says so.
    const extra =
      values.tags.length > 0 ||
      values.priority !== null ||
      values.scheduledAt !== null ||
      values.recurrence !== null ||
      values.remindAt !== null ||
      values.estimateMinutes !== null ||
      values.waitingOn.length > 0 ||
      values.teamId !== null ||
      resolved.things.length > 0 ||
      (!templateDue && values.dueDay !== null);
    if (extra) {
      setHint(
        "With a template, only the person" +
          (templateDue ? " and Due" : "") +
          " apply. Remove the other words, or the template.",
      );
      return;
    }
    // The one date: Due when the template counts from its due date; today
    // when it counts from the day it's made; none when it has no dates.
    const date = !choice.dated
      ? null
      : choice.anchor === "due"
        ? (values.dueDay ?? null)
        : localDayOf(new Date().toISOString());
    const where = placeLabel;
    const madeTitle = title;
    const handler = files.length > 0 ? captureAttachments() : null;
    const filesNow = files;
    setApplyingTemplate(true);
    const applying = templateProvider.apply(
      { runtime, store, workspaceId, userId },
      {
        templateId: choice.id,
        id: newTaskId(),
        title: madeTitle,
        projectId: projectId ?? null,
        sectionId,
        date,
        ...(values.assigneeId !== undefined ? { assigneeId: values.assigneeId } : {}),
      },
    );
    // The capture's files go on the task the template makes (made on the
    // server, so never one waiting offline).
    if (handler && userId) {
      handler({
        workspaceId,
        userId,
        task: applying.then((id) => (id ? { id, queued: false } : null)).catch(() => null),
        files: filesNow,
      });
    }
    void applying.then((created) => {
      // The opener asked to hear about it (chat's `/task`).
      if (created) context?.onCreated?.({ type: "task", id: created }, madeTitle);
      // Made: a restored refused capture is no longer kept (even if closed meanwhile).
      if (created) consumeRefused();
      if (!mounted.current) return;
      setApplyingTemplate(false);
      // Refused or offline (the provider said why): the capture stays as it was.
      if (!created) return;
      if (more) {
        setTemplate(null);
        resetForMore();
      } else {
        forgetDraft();
        onDraftChange("");
        onDone();
      }
      toast(madeTitle, {
        description: `From “${choice.name}”${bar ? ", in " : " · "}${where}`,
        action: {
          label: "Open",
          onClick: () => openReferenceFull({ type: "task", id: created }),
        },
      });
    });
  };

  const pastedList = useMemo(() => (pasted ? parsePastedList(pasted) : null), [pasted]);

  const createPasted = (more: boolean) => {
    if (!pastedList || pastedList.count === 0 || !workspaceId || !runtime) return;
    if (!writable) {
      toast.error("You have view-only access to tasks.");
      return;
    }
    if (needsProject) {
      setHint("A task for a team needs a project its members can see. Pick one above.");
      setDestinationOpen(true);
      return;
    }
    const bucketId = projectId ?? "";
    const tasks: CaptureTaskPlan[] = [];
    pastedList.items.forEach((item) => {
      const parent = lineTask(item.title, { bucketId, parent: null, position: "" });
      if (!parent) return;
      tasks.push(parent);
      const childPositions = positionsAfter(item.children.length, []);
      item.children.forEach((child, j) => {
        const sub = lineTask(child, { bucketId, parent, position: childPositions[j] });
        if (sub) tasks.push(sub);
      });
    });
    // Kept, the list comes back if the server refuses it.
    const kept: CaptureDraft = { ...EMPTY_DRAFT, fields, pasted };
    const handler = files.length > 0 ? captureAttachments() : null;
    const filesNow = files;
    consumeRefused();
    setPasted(null);
    if (more) setFiles([]);
    else onDone();
    const sending = send(
      { workspaceId, tasks, source: context?.source ?? null, queueTop: Boolean(context?.queueTop) },
      kept,
      true,
      filesNow,
    );
    // Files with a pasted list go on its first task (AT-3).
    const first = tasks[0]?.id;
    if (handler && userId && first) {
      handler({ workspaceId, userId, task: taskForFiles(sending, first), files: filesNow });
    }
  };

  const keepPastedAsOne = () => {
    if (!pasted) return;
    const one = keepAsOne(pasted);
    setPasted(null);
    titleApi.current?.setSegments([
      ...segments,
      { text: segments.length ? ` ${one.title}` : one.title },
    ]);
    if (one.description) {
      const d = descriptionNow.current;
      setDescription(d ? `${d}\n${one.description}` : one.description);
    }
    titleApi.current?.focus();
  };

  /** The highlighted date words the caret sits right after (only spaces between), if any. */
  const phraseBeforeCaret = (caret: { key: NodeKey; offset: number } | null): string | null => {
    if (!caret) return null;
    const index = segmentKeys.indexOf(caret.key);
    const segment = titleSegments[index];
    if (index < 0 || !segment || !("text" in segment)) return null;
    for (const h of highlights) {
      if (h.index !== index || h.end > caret.offset) continue;
      if (segment.text.slice(h.end, caret.offset).trim() === "") {
        return segment.text.slice(h.start, h.end);
      }
    }
    return null;
  };

  // ── Esc: a menu, then the last recognition, then close (keeping the draft) ─
  const handleEscape = () => {
    if (pasted) {
      setPasted(null);
      titleApi.current?.focus();
      return true;
    }
    const api = titleApi.current;
    if (api?.closeMenu()) return true;
    // The description's `@ # /` menus close first too (call #15).
    if (descriptionApi.current?.closeMenu()) return true;
    if (!api?.hasFocus()) return false;
    const just = justInserted.current;
    if (just) {
      justInserted.current = null;
      if (api.tokenToText(just.key)) return true;
    }
    // Only words recognised right before the caret ("tomorrow 3pm|"); dates
    // further back stay as they are and Esc closes.
    const phrase = phraseBeforeCaret(api.caret());
    if (phrase) {
      setKeep((k) => [...k, phrase]);
      return true;
    }
    return false;
  };
  const escapeRef = useRef(handleEscape);
  useEffect(() => {
    escapeRef.current = handleEscape;
  });
  useEffect(() => {
    registerEscape?.(() => escapeRef.current());
    return () => registerEscape?.(null);
  }, [registerEscape]);

  // The list panel takes ⏎ for "Create n".
  useEffect(() => {
    if (pasted) createListRef.current?.focus();
  }, [pasted]);

  // ── the bar's pills row (SN-8): each undoes itself on a click (38 a) ──────
  const barPillList = bar
    ? barPills({
        segments: titleSegments,
        highlights,
        fields,
        values,
        personName,
        teamName: (id) => teams.find((t) => t.id === id)?.name ?? "Team",
        dueTime: dates.dueTime,
      })
    : [];
  const undoPill = (pill: BarPill) => {
    const api = titleApi.current;
    if (pill.undo.kind === "pick") onPillChange(pill.undo.change);
    else if (pill.undo.kind === "token")
      api?.setSegments(undoToken(titleSegments, pill.undo.index));
    else api?.setSegments(undoWordSpans(titleSegments, pill.undo.spans));
    api?.focus();
  };
  /** The offered dates read after all: the words that hold them stop being literal. */
  const takeDateOffer = () => {
    const holds = (text: string) => dateOffer.some((p) => text.includes(p));
    titleApi.current?.setSegments(
      titleSegments.map((x) => ("text" in x && x.literal && holds(x.text) ? { text: x.text } : x)),
    );
    setDateOffer([]);
    titleApi.current?.focus();
  };

  const discardDraft = () => {
    forgetDraft();
    titleApi.current?.setSegments([]);
    setKeep([]);
    setDescription("");
    setSubtasks([]);
    setFields(EMPTY_FIELDS);
    setRestoredNotice(false);
    titleApi.current?.focus();
  };

  const footerHint = captureFooterHint({
    bar: Boolean(bar),
    needsProject,
    unfiledFor: unfiledFor ? personName(unfiledFor) : null,
    // A restored draft's "Clear" comes first; the offer's line waits for it.
    offered: Boolean(context?.source?.offer) && !sourceOn && !restoredNotice,
  });
  const status = !writable ? (
    "You have view-only access to tasks."
  ) : hint ? (
    hint
  ) : footerHint && !(bar && footerHint === OFFER_NOTE) ? (
    footerHint
  ) : restoredNotice ? (
    <>
      {restoredWords(Boolean(bar))}
      <button
        type="button"
        className="underline-offset-2 hover:text-foreground hover:underline"
        onClick={discardDraft}
      >
        Clear
      </button>
    </>
  ) : null;

  const destinationMenu = (
    <DestinationMenu
      bar={Boolean(bar)}
      open={destinationOpen}
      onOpenChange={setDestinationOpen}
      label={destinationLabel}
      attention={needsProject || Boolean(unfiledFor)}
      muted={(Boolean(unfiledFor) || (!destination.projectId && !teamDefault)) && !needsProject}
      inInbox={!projectId && !needsProject}
      teamDefault={Boolean(teamDefault && !destination.projectId)}
      inboxLabel={unfiledFor ? "No project" : "Inbox"}
      inboxDisabled={Boolean(team)}
      projects={projects}
      sections={sections}
      onPick={setDestination}
    />
  );
  const templateChip = template ? (
    <Chip
      size="sm"
      icon={LayoutTemplate}
      onRemove={() => setTemplate(null)}
      removeLabel="Don't use the template"
      className="max-w-64"
    >
      Template: {template.name}
    </Chip>
  ) : null;
  const sourceChip = (
    <CaptureSourceChip
      source={context?.source}
      on={sourceOn}
      setOn={setSourceOn}
      titleApi={titleApi}
      offerAlways={Boolean(bar)}
    />
  );
  const titleEditor = (
    <TokenPersonContext value={tokenPerson}>
      <TitleEditor
        apiRef={titleApi}
        initial={initial.draft.segments}
        runtime={runtime}
        workspaceId={workspaceId}
        placeholder={bar?.placeholder ?? "Task title"}
        mentionCandidates={mentionCandidates}
        tagCandidates={tagCandidates}
        commandCandidates={commandCandidates}
        onPick={onPick}
        onChange={onTitleChange}
        onSubmit={submit}
        onShiftEnter={revealDescription}
        onPaste={(text, pastedFiles) => {
          if (pastedFiles.length > 0 && takeFiles(pastedFiles)) return true;
          if (!isPastedList(text)) return false;
          setPasted(text);
          return true;
        }}
        highlights={highlights}
        segmentKeys={segmentKeys}
      />
    </TokenPersonContext>
  );
  const pills = (
    <CapturePills
      bar={Boolean(bar)}
      values={values}
      people={people}
      teams={teams}
      tags={tags}
      me={userId}
      onChange={onPillChange}
      open={openPill}
      onOpenChange={setOpenPill}
      onTemplate={templateProvider && !template ? openTemplate : undefined}
      templateMode={Boolean(template)}
      templateDue={templateDue}
    />
  );
  const addPills = bar ? (
    <TaskAddPills
      values={values}
      people={people}
      teams={teams}
      tags={tags}
      me={userId}
      onChange={onPillChange}
      open={openPill}
      onOpenChange={setOpenPill}
      onTemplate={templateProvider && !template ? openTemplate : undefined}
      onSubtasks={() => {
        setSubtasks((prev) => (prev.length > 0 ? prev : [""]));
        window.setTimeout(() => subtaskRefs.current[0]?.focus(), 0);
      }}
      adds={taskAdds(values)}
    />
  ) : null;
  // The description (call #15) shows in the dialog always, in the bar once asked
  // for (⇧↵ or its "+ Description") or once it holds words.
  const descriptionShown = !bar || showDescription || Boolean(description.trim());
  const middle = (
    <>
      {pickingTemplate && templateProvider ? (
        <TemplatePickPanel
          provider={templateProvider}
          onPick={pickTemplate}
          onCancel={() => {
            setPickingTemplate(false);
            titleApi.current?.focus();
          }}
        />
      ) : null}
      {template ? <TemplateNote template={template} dueSet={Boolean(values.dueDay)} /> : null}
      {pastedList ? (
        <PastePanel
          list={pastedList}
          describe={describeLine}
          bar={Boolean(bar)}
          buttonRef={createListRef}
          onCreate={() => createPasted(false)}
          onKeep={keepPastedAsOne}
          onCancel={() => {
            setPasted(null);
            titleApi.current?.focus();
          }}
        />
      ) : null}
      {template ? null : (
        <>
          {/* The one description editor (call #15): Markdown as you type,
              `@ # /` like the panel's. ⏎ creates and ⇧⏎ starts a new line
              (MOD-117); ⌘⏎ creates more. Grows to about six lines, then
              scrolls (56); a pasted screenshot becomes a file chip (AT3-2).
              What it references links once the task is made. */}
          {descriptionShown ? (
            <div data-capture-description="" className="max-h-36 overflow-y-auto py-1">
              <EntityTextEditor
                apiRef={descriptionApi}
                value={description}
                editable
                format="markdown"
                runtime={runtime}
                workspaceId={workspaceId}
                source={null}
                currentUserId={userId}
                ariaLabel="Description"
                placeholder="Add a description…"
                surface="bare"
                className="min-h-0 font-sans text-base"
                placeholderClassName="font-sans text-base"
                onChange={onDescriptionTyped}
                onEnter={submit}
                onFiles={(dropped) => {
                  takeFiles(dropped);
                }}
                onMentionPerson={(memberId, label) => {
                  setMentioned((prev) => [...prev, { id: memberId, label }]);
                }}
              />
            </div>
          ) : null}
          <Subtasks
            lines={subtasks}
            hideEmpty={Boolean(bar)}
            refs={subtaskRefs}
            onChange={setSubtasks}
            onSubmit={submit}
            onDone={() => titleApi.current?.focus()}
          />
        </>
      )}
      <CaptureFiles
        files={files}
        onRemove={(i) => setFiles((prev) => prev.filter((_, j) => j !== i))}
      />
    </>
  );

  // A drop zone for files (the AT-2/AT-3 seam); the keyboard path is paste.
  const dropZone = {
    onDragOver: (e: React.DragEvent) => {
      if (dragHasFiles(e.dataTransfer)) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      // The description's editor takes a drop on its text and lets it bubble on:
      // one drop attaches once. Folders are left out (AT-3).
      const inDescription =
        e.target instanceof Element && e.target.closest("[data-capture-description]");
      if (inDescription && e.nativeEvent.defaultPrevented) return;
      const dropped = filesFromDataTransfer(e.dataTransfer);
      if (dropped.length === 0) return;
      e.preventDefault();
      takeFiles(dropped);
    },
  };

  if (bar) {
    const offerEvent = Boolean(bar.makeEvent && values.scheduledAt && resolved.single.person);
    return (
      <div className="flex flex-col" data-slot="bar-new-task" {...dropZone}>
        <div data-slot="bar-new-line" className="flex min-w-0 items-start gap-2 px-3 pt-2.5 pb-1">
          {bar.token}
          {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- ↓ from the line to the row under it */}
          <div
            className="min-w-0 flex-1 py-0.5 text-base"
            onKeyDown={(e) => {
              if (e.key !== "ArrowDown" || e.defaultPrevented || !offerEvent) return;
              e.preventDefault();
              eventRow.current?.focus();
            }}
          >
            {titleEditor}
          </div>
          {destinationMenu}
        </div>
        {bar.tabs}
        <BarPillsRow pills={barPillList} onUndo={undoPill}>
          {sourceChip}
          {templateChip}
          {dateOffer.length > 0 ? (
            <DateSuggestion words={dateOffer.join(" ")} onTake={takeDateOffer} />
          ) : null}
        </BarPillsRow>
        <div className="flex flex-col px-3">{middle}</div>
        <div data-slot="bar-adds" className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-2">
          {template ? pills : addPills}
          {descriptionShown || template ? null : <DescriptionAdd onAdd={revealDescription} />}
        </div>
        {offerEvent && bar.makeEvent ? (
          <MakeEventRow
            shortcut={bar.makeEvent.key}
            onTake={bar.makeEvent.take}
            rowRef={(el) => {
              eventRow.current = el;
            }}
            onBack={() => titleApi.current?.focus()}
          />
        ) : null}
        {status ? (
          <p className="truncate px-3 pb-2 text-xs text-muted-foreground" aria-live="polite">
            {status}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col" {...dropZone}>
      {/* The destination row (91): the type, where it goes, what it came from. */}
      <div className="flex min-w-0 items-center gap-1 px-2 pt-2">
        {typeChip}
        <span className="text-muted-foreground" aria-hidden>
          ·
        </span>
        {destinationMenu}
        <span className="grow" />
        {templateChip}
        {sourceChip}
      </div>

      <div className="flex flex-col gap-1 px-4 pt-1">
        {titleEditor}
        {dateOffer.length > 0 ? (
          <div className="py-1">
            <DateSuggestion words={dateOffer.join(" ")} onTake={takeDateOffer} />
          </div>
        ) : null}
        {middle}
        <div className="pt-1 pb-3">{pills}</div>
      </div>

      <div className="flex items-center gap-3 border-t border-border px-4 py-2 font-sans text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate" aria-live="polite">
          {status}
        </span>
        <Button variant="ghost" size="sm" disabled={!canCreate} onClick={() => submit(true)}>
          Create more
          <Kbd>{isMac ? "⌘⏎" : "Ctrl ⏎"}</Kbd>
        </Button>
        <Button size="sm" disabled={!canCreate} onClick={() => submit(false)}>
          Create
          <Kbd className="border-primary-foreground/25 bg-transparent text-primary-foreground/80">
            ⏎
          </Kbd>
        </Button>
      </div>
    </div>
  );
}

/** The opener's words; a chat message's stay words, its dates offered (47 a). */
/** The toast's second line: when, then where ("Due Fri, in Acme website" in the bar). */
function summaryFor(
  values: { scheduledAt: string | null; dueDay: string | null },
  placeLabel: string,
  bar: boolean,
): string {
  const when = values.scheduledAt
    ? formatDayTime(values.scheduledAt)
    : values.dueDay
      ? `Due ${formatDay(new Date(`${values.dueDay}T00:00:00`))}`
      : null;
  // The bar's copy has no middle dot.
  if (bar) return when ? `${when}, in ${placeLabel}` : `In ${placeLabel}`;
  return [when, placeLabel].filter(Boolean).join(" · ");
}

/** Saved offline: what waits, and where it goes once back (the bar's copy has no "·"). */
function queuedToast(
  tasks: readonly { title: string }[],
  n: number,
  placeLabel: string,
  bar: boolean,
): { title: string; description: string | undefined } {
  if (tasks.length > 1) {
    return { title: `${n} ${n === 1 ? "task" : "tasks"} waiting to sync`, description: undefined };
  }
  return {
    title: tasks[0]?.title ?? "Task",
    description: bar ? `Waiting to sync, in ${placeLabel}` : `Waiting to sync · ${placeLabel}`,
  };
}

/** Made: the bar's New offers Open and Undo (AC23); the old dialog keeps its Open. */
function madeToast(first: Task, summary: string, bar: boolean, onUndo: () => void) {
  const openIt = () => openReferenceFull({ type: "task", id: first.id });
  if (bar) {
    undoToast(first.title, {
      description: summary,
      onUndo,
      link: { label: "Open", onClick: openIt },
    });
    return;
  }
  toast(first.title, { description: summary, action: { label: "Open", onClick: openIt } });
}

function shellSegments(text: string, literal: boolean): TitleSegment[] {
  if (!text) return [];
  return [literal ? { text, literal: true } : { text }];
}

/** What a picked template brings (TV-D15), under the line. */
function TemplateNote({ template, dueSet }: { template: CaptureTemplateChoice; dueSet: boolean }) {
  return (
    <p className="py-1 font-sans text-sm text-muted-foreground">
      {template.subtasks > 0
        ? `With its ${template.subtasks} ${template.subtasks === 1 ? "subtask" : "subtasks"}, description, tags and priority.`
        : "With its description, tags and priority."}
      {!template.dated
        ? ""
        : template.anchor === "due"
          ? dueSet
            ? " Due is the date its dates count from."
            : " Pick Due, or it's made without dates."
          : " Its dates count from today."}
    </p>
  );
}

/**
 * The task templates to pick from (TV-D15): yours and the shared ones, by
 * name, with a filter. Its own component so the provider's list hook always
 * runs while it's open.
 */
function TemplatePickPanel({
  provider,
  onPick,
  onCancel,
}: {
  provider: CaptureTemplateProvider;
  onPick: (choice: CaptureTemplateChoice) => void;
  onCancel: () => void;
}) {
  const { runtime } = useAuth();
  const { selectedWorkspaceId } = useWorkspace();
  const { loaded, choices } = provider.useChoices(runtime, selectedWorkspaceId);
  const [query, setQuery] = useState("");
  const shown = choices.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section
      aria-label="Templates"
      className="motion-pop flex flex-col gap-2 rounded-lg border border-hairline p-2"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <Input
        autoFocus
        aria-label="Find a template"
        placeholder="Find a template…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && shown[0]) {
            e.preventDefault();
            onPick(shown[0]);
          }
        }}
      />
      {loaded && choices.length === 0 ? (
        <p className="px-1 font-sans text-sm text-muted-foreground">
          No task templates yet. Save one from a task's ⋯ → Save as template.
        </p>
      ) : (
        <ul className="flex max-h-48 flex-col overflow-y-auto">
          {shown.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onPick(c)}
                className="flex h-(--row-h) w-full min-w-0 items-center gap-2 rounded-md px-2 text-left font-sans text-base text-foreground outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LayoutTemplate
                  className="size-icon-sm shrink-0 text-muted-foreground"
                  aria-hidden
                />
                <span className="truncate">{c.name}</span>
                <span className="shrink-0 font-sans text-xs text-muted-foreground">
                  {c.subtasks > 0
                    ? `${c.subtasks} ${c.subtasks === 1 ? "subtask" : "subtasks"}`
                    : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function PastePanel({
  list,
  describe,
  bar,
  buttonRef,
  onCreate,
  onKeep,
  onCancel,
}: {
  list: ReturnType<typeof parsePastedList>;
  /** In the bar's New: its copy has no middle dot. */
  bar: boolean;
  /** What a line becomes: its title, and what its words set ("Due Oct 12"). */
  describe: (line: string) => { title: string; facts: string[] };
  buttonRef: React.RefObject<HTMLButtonElement | null>;
  onCreate: () => void;
  onKeep: () => void;
  onCancel: () => void;
}) {
  const n = list.count;
  const preview = list.items.slice(0, 4);
  const sep = bar ? ", " : " · ";
  return (
    <section
      aria-label={`Create ${n} tasks?`}
      className="motion-pop flex flex-col gap-2 rounded-lg border border-hairline p-3"
    >
      <p className="font-display text-base text-foreground">{`Create ${n} ${n === 1 ? "task" : "tasks"}?`}</p>
      <ul className="flex flex-col gap-0.5 font-sans text-sm text-muted-foreground">
        {preview.map((item, i) => {
          // Each line as it will be made, so "Send March report → due 1 March" shows first.
          const line = describe(item.title);
          const facts = [
            ...line.facts,
            ...(item.children.length ? [`${item.children.length} subtasks`] : []),
          ];
          return (
            // eslint-disable-next-line react/no-array-index-key -- pasted lines can repeat
            <li key={`${i}-${item.title}`} className="truncate">
              <Circle className="me-1.5 inline size-icon-xs" aria-hidden />
              <span className="text-foreground">{line.title}</span>
              {facts.length ? `${sep}${facts.join(sep)}` : ""}
            </li>
          );
        })}
        {list.items.length > preview.length ? (
          <li>{`and ${list.items.length - preview.length} more`}</li>
        ) : null}
      </ul>
      {list.skippedDone || list.overCap ? (
        <p className="font-sans text-xs text-muted-foreground">
          {[
            list.skippedDone ? `${list.skippedDone} already done, left out` : null,
            list.overCap ? `${list.overCap} past the 500 limit, left out` : null,
          ]
            .filter(Boolean)
            .join(sep)}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button ref={buttonRef} size="sm" onClick={onCreate} disabled={n === 0}>
          {`Create ${n}`}
        </Button>
        <Button variant="ghost" size="sm" onClick={onKeep}>
          Keep as one
        </Button>
        <span className="grow" />
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function Subtasks({
  lines,
  refs,
  onChange,
  onSubmit,
  onDone,
  hideEmpty = false,
}: {
  /** The bar keeps "Add subtasks" under More (§4.3): no button until there's one. */
  hideEmpty?: boolean;
  lines: string[];
  refs: React.MutableRefObject<Array<HTMLInputElement | null>>;
  onChange: (lines: string[]) => void;
  onSubmit: (more: boolean) => void;
  onDone: () => void;
}) {
  const focusAt = (i: number) => window.setTimeout(() => refs.current[i]?.focus(), 0);
  if (lines.length === 0) {
    if (hideEmpty) return null;
    return (
      <div>
        <Button
          variant="ghost"
          size="sm"
          className="-ms-2.5 gap-1.5 text-muted-foreground"
          onClick={() => {
            onChange([""]);
            focusAt(0);
          }}
        >
          <Plus aria-hidden />
          Add subtasks
        </Button>
      </div>
    );
  }
  return (
    <ul aria-label="Subtasks" className="flex flex-col">
      {lines.map((line, i) => (
        // eslint-disable-next-line react/no-array-index-key -- lines are edited in place by position
        <li key={i} className="flex items-center gap-2">
          <Circle className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
          <Input
            ref={(el) => {
              refs.current[i] = el;
            }}
            value={line}
            aria-label={`Subtask ${i + 1}`}
            placeholder="Subtask"
            onChange={(e) => onChange(lines.map((l, j) => (j === i ? e.target.value : l)))}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text/plain");
              if (!isPastedList(text)) return;
              e.preventDefault();
              const pastedLines = parsePastedList(text).items.flatMap((it) => [
                it.title,
                ...it.children,
              ]);
              // Into an empty line they take its place; after a line with words.
              const here = line.trim() ? [line] : [];
              const next = [
                ...lines.slice(0, i),
                ...here,
                ...pastedLines,
                ...lines.slice(i + 1),
              ].filter((l) => l.trim() !== "");
              onChange(next.length ? next : [""]);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (e.metaKey || e.ctrlKey) {
                  onSubmit(true);
                  return;
                }
                if (line.trim() === "") {
                  // An empty line ends the list.
                  onChange(lines.filter((_, j) => j !== i));
                  onDone();
                  return;
                }
                onChange([...lines.slice(0, i + 1), "", ...lines.slice(i + 1)]);
                focusAt(i + 1);
              } else if (e.key === "Backspace" && line === "") {
                e.preventDefault();
                onChange(lines.filter((_, j) => j !== i));
                if (i > 0) focusAt(i - 1);
                else onDone();
              }
            }}
            className="h-(--ctrl-h-sm) border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
        </li>
      ))}
    </ul>
  );
}
