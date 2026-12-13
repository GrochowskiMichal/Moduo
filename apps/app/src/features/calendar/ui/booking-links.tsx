// Booking links on the calendar rail. Several named links, weekly hours, which
// calendars count as busy, and the guest questions. Video is Google Meet,
// Zoom, or the guest's choice of the two; Moduo video stays visible, disabled.

import { normalizeGuestReminderMinutes } from "@contracts/vocabularies";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "../../../components/ui/button";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { IconButton } from "../../../components/ui/icon-button";
import { isTauriRuntime } from "../../../lib/runtime";
import type { ModuoRuntime } from "../../../lib/runtime.types";
import { supabaseClient } from "../../../lib/runtime.web.client";
import { onLifecycle } from "../../../lib/sync/conductor/lifecycle";
import { withBundleHold } from "../../updater/bundle-holds";
import { useWorkspace } from "../../workspaces/workspace-context";
import { defaultBusyIds } from "../account-picks";
import { busyIdsFromJson, questionsFromJson, slugFor } from "../booking/model";
import { bookingPublicUrl } from "../booking/public-origin";
import { DEFAULT_WEEKLY_HOURS, normalizeWeeklyHours } from "../booking/slots";
import { VIDEO_LABEL, videoBlocker, videoSetting } from "../booking/video";
import { connectErrorText } from "../connect-error";
import {
  CONNECT_FINISHED_EVENT,
  finishConnectReturn,
  rememberConnectStart,
} from "../connect-return";
import type { CalendarAccountModel } from "../events";
import { startWebGoogleConnect } from "../google-web";
import {
  BookingLinkDialog,
  DEFAULT_GUEST_REMINDER_MINUTES,
  type GuestReminderMinutes,
  type LinkDraft,
} from "./booking-link-dialog";
import type { CreatedLink } from "./booking-link-ready";
import { BookingLinkRow } from "./booking-link-row";
import {
  BOOKING_LINK_EDIT_EVENT,
  BOOKING_LINKS_CHANGED_EVENT,
  takePendingBookingEdit,
} from "./use-booking-panel";

/** A failed Google sign-in in words; the raw code goes to the console. */
function signInFailure(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  console.warn("[booking-links] google sign-in", raw);
  return connectErrorText("google", raw);
}

type Props = {
  runtime: ModuoRuntime | null;
  workspaceId: string;
  userId: string;
  accounts: CalendarAccountModel[];
};

type LinkRow = {
  id: string;
  slot_id: string;
  slug: string;
  name: string;
  description: string;
  duration_minutes: number;
  buffer_before_minutes: number;
  buffer_after_minutes: number;
  date_range_days: number;
  min_notice_minutes: number;
  host_timezone: string;
  weekly_hours: unknown;
  busy_calendar_ids: unknown;
  note_enabled: boolean;
  guests_enabled: boolean;
  /** TX-6; absent on a database without the column. */
  guest_reminder_minutes?: number | null;
  questions_json: unknown;
  paused: boolean;
  video_provider: string | null;
};

export type ZoomState = { configured: boolean; connected: boolean };

/** Where Zoom sends the host back. The desktop app hands off to the web app. */
export function connectOrigin(): string {
  return isTauriRuntime() ? "https://app.moduo.app" : window.location.origin;
}

export async function zoomRequest(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseClient.functions.invoke("booking-zoom-connect", { body });
  if (error) throw new Error(error.message || "Zoom is unavailable.");
  return (data ?? {}) as Record<string, unknown>;
}

function connectedVideo(googleOn: boolean, zoomOn: boolean) {
  return { google_meet: googleOn, zoom: zoomOn };
}

type Draft = LinkDraft;

function emptyDraft(accounts: CalendarAccountModel[]): Draft {
  return {
    id: null,
    slotId: null,
    slug: null,
    name: "",
    description: "",
    durationMinutes: 30,
    bufferBefore: 0,
    bufferAfter: 0,
    horizonDays: 14,
    minNoticeMinutes: 240,
    hostTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    weeklyHours: normalizeWeeklyHours(DEFAULT_WEEKLY_HOURS),
    busyCalendarIds: defaultBusyIds(accounts),
    noteEnabled: true,
    guestsEnabled: true,
    questions: [],
    paused: false,
    video: "google_meet",
    guestReminderMinutes: DEFAULT_GUEST_REMINDER_MINUTES,
    cohostIds: [],
    savedCohostIds: [],
  };
}

/** The saved reminder: off (null), 1 hour or 24 hours; anything else reads as the default. */
export function reminderFromRow(value: number | null | undefined): GuestReminderMinutes {
  return normalizeGuestReminderMinutes(value);
}

/** PostgREST's answer when a written column doesn't exist (the migration isn't applied yet). */
export function isMissingReminderColumn(
  error: { code?: string; message?: string } | null,
): boolean {
  return (
    !!error &&
    (error.code === "PGRST204" || error.code === "42703") &&
    (error.message ?? "").includes("guest_reminder_minutes")
  );
}

function draftFromRow(row: LinkRow): Draft {
  return {
    id: row.id,
    slotId: row.slot_id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    durationMinutes: row.duration_minutes,
    bufferBefore: row.buffer_before_minutes,
    bufferAfter: row.buffer_after_minutes,
    horizonDays: row.date_range_days,
    minNoticeMinutes: row.min_notice_minutes,
    hostTimeZone: row.host_timezone || "UTC",
    weeklyHours: normalizeWeeklyHours(row.weekly_hours),
    busyCalendarIds: busyIdsFromJson(row.busy_calendar_ids),
    noteEnabled: row.note_enabled,
    guestsEnabled: row.guests_enabled,
    questions: questionsFromJson(row.questions_json),
    paused: row.paused,
    video: videoSetting(row.video_provider),
    guestReminderMinutes: reminderFromRow(row.guest_reminder_minutes),
    cohostIds: [],
    savedCohostIds: null,
  };
}

function publicUrl(slug: string): string {
  return bookingPublicUrl(slug, window.location);
}

/** What still stops guests booking a link, or null when nothing does. */
function bookingBlocker(draft: Draft, googleOn: boolean, zoomOn: boolean): string | null {
  if (draft.paused) return "This link is paused.";
  return videoBlocker(draft.video, connectedVideo(googleOn, zoomOn));
}

/** A just-created link as the ready step shows it. */
function createdLink(
  draft: Draft & { slug: string },
  googleOn: boolean,
  zoomOn: boolean,
): CreatedLink {
  const place = draft.video === "guest_choice" ? "Their choice of video" : VIDEO_LABEL[draft.video];
  return {
    name: draft.name.trim(),
    url: publicUrl(draft.slug),
    summary: `${draft.durationMinutes} min · ${place}`,
    blocker: bookingBlocker(draft, googleOn, zoomOn),
  };
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return fallback;
}

export function BookingLinks({ runtime, workspaceId, userId, accounts }: Props) {
  const { members } = useWorkspace();
  const teammates = members
    .filter((m) => m.isActive && !m.removedAt && m.userId !== userId)
    .map((m) => ({ userId: m.userId, name: m.displayName || "Member" }));
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [pendingHost, setPendingHost] = useState<{ linkId: string; name: string }[]>([]);
  const [googleOn, setGoogleOn] = useState(false);
  const [zoom, setZoom] = useState<ZoomState>({ configured: false, connected: false });
  const [draft, setDraft] = useState<Draft | null>(null);
  // A link just created: the dialog shows it ready to share (with the draft, for Edit link).
  const [created, setCreated] = useState<{ link: CreatedLink; draft: Draft } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    // Back from Google or Zoom: let the connect finish before reading status.
    await finishConnectReturn();
    const [rows, connected] = await Promise.all([
      supabaseClient
        .from("exposed_slot_links")
        .select("*")
        .eq("owner_user_id", userId)
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true }),
      supabaseClient.rpc("booking_google_connected"),
    ]);
    if (!rows.error && rows.data) setLinks(rows.data as LinkRow[]);
    if (!connected.error) setGoogleOn(Boolean(connected.data));
    try {
      const status = await zoomRequest({ action: "status" });
      setZoom({ configured: status.configured === true, connected: status.connected === true });
    } catch {
      setZoom({ configured: false, connected: false });
    }
  }, [userId, workspaceId]);

  useEffect(() => {
    let cancelled = false;
    void supabaseClient
      .from("booking_link_hosts")
      .select("link_id, status")
      .eq("user_id", userId)
      .eq("status", "pending")
      .then(async ({ data, error }) => {
        if (cancelled || error || !data?.length) {
          if (!cancelled) setPendingHost([]);
          return;
        }
        const ids = data.map((row) => row.link_id as string);
        const links = await supabaseClient
          .from("exposed_slot_links")
          .select("id, name")
          .in("id", ids);
        if (cancelled) return;
        setPendingHost(
          (links.data ?? []).map((row) => ({ linkId: row.id as string, name: row.name as string })),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Back in the desktop window after connecting in the browser. `?zoom=` is the
  // old callback's result, before the app finished the connect itself; drop it
  // once booking-zoom-connect with the finish step is deployed.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("zoom");
    if (result) {
      if (result === "failed") setError("Zoom didn't connect. Try again.");
      params.delete("zoom");
      const query = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
      );
    }
    const onFocus = () => void refresh();
    const stopHearing = onLifecycle((event) => {
      if (event === "focus") onFocus();
    });
    window.addEventListener(CONNECT_FINISHED_EVENT, onFocus);
    return () => {
      stopHearing();
      window.removeEventListener(CONNECT_FINISHED_EVENT, onFocus);
    };
  }, [refresh]);

  const connectZoom = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload = await zoomRequest({ action: "start", origin: connectOrigin() });
      const url = typeof payload.url === "string" ? payload.url : "";
      if (!url) {
        throw new Error(
          payload.error === "zoom_not_configured"
            ? "Zoom isn't set up for Moduo yet."
            : "Zoom didn't return a sign-in page.",
        );
      }
      if (isTauriRuntime() && runtime) await runtime.window.openExternalUrl(url);
      else {
        rememberConnectStart(url);
        window.location.href = url;
      }
    } catch (e) {
      setError(errorText(e, "Could not connect Zoom."));
    } finally {
      setBusy(false);
    }
  };

  const disconnectZoom = async () => {
    setBusy(true);
    setError(null);
    try {
      await zoomRequest({ action: "disconnect" });
      await refresh();
    } catch (e) {
      setError(errorText(e, "Could not disconnect Zoom."));
    } finally {
      setBusy(false);
    }
  };

  const connectGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      if (isTauriRuntime()) {
        const { invoke } = await import("@tauri-apps/api/core");
        let accountId = accounts.find((account) => account.provider === "google")?.externalId;
        if (!accountId) {
          // The sign-in waits on the browser: no UI bundle reload meanwhile (SF-5, AC12).
          const result = await withBundleHold("oauth", () =>
            invoke<{ accountId: string; email: string; displayName: string }>(
              "calendar_google_oauth_start",
            ),
          ).catch((e: unknown) => {
            throw new Error(signInFailure(e));
          });
          accountId = result.accountId;
          if (runtime) {
            await runtime.calendar.upsertAccount({
              workspaceId,
              provider: "google",
              externalId: result.accountId,
              displayLabel: result.email || result.displayName,
              color: null,
              status: "ok",
              lastSyncAt: new Date().toISOString(),
            });
          }
        }
        await invoke("calendar_google_publish_booking_token", { accountId });
        await refresh();
      } else {
        await startWebGoogleConnect().catch((e: unknown) => {
          throw new Error(signInFailure(e));
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not connect Google.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) {
      setError("Give the link a name.");
      return;
    }
    const videoProblem = videoBlocker(draft.video, connectedVideo(googleOn, zoom.connected));
    if (videoProblem) {
      setError(videoProblem);
      return;
    }
    setBusy(true);
    setError(null);
    let createdSlug: string | null = null;
    try {
      const user = await supabaseClient.auth.getUser();
      const profile = await supabaseClient
        .from("profiles")
        .select("display_name, avatar_url")
        .eq("id", userId)
        .maybeSingle();
      // A failed read is not "no name, no photo": saving the fallbacks would replace
      // the host's public name and picture on the link (644-1). Fail the save instead.
      if (user.error || profile.error) {
        throw new Error(
          "Couldn't read your profile, so the link wasn't saved. Check your connection and try again.",
        );
      }
      const email = user.data.user?.email ?? null;
      const payload = {
        name,
        link_name: name,
        description: draft.description.trim(),
        duration_minutes: draft.durationMinutes,
        buffer_before_minutes: draft.bufferBefore,
        buffer_after_minutes: draft.bufferAfter,
        date_range_days: draft.horizonDays,
        min_notice_minutes: draft.minNoticeMinutes,
        host_timezone: draft.hostTimeZone,
        weekly_hours: draft.weeklyHours,
        busy_calendar_ids: draft.busyCalendarIds,
        note_enabled: draft.noteEnabled,
        guests_enabled: draft.guestsEnabled,
        questions_json: draft.questions.filter((question) => question.label.trim()),
        paused: draft.paused,
        video_provider: draft.video,
        location_type: "video",
        schedule_type: "weekly",
        conflict_calendars: JSON.stringify(draft.busyCalendarIds),
        owner_email: email,
        owner_display_name: profile.data?.display_name || email || "Host",
        owner_avatar_url: profile.data?.avatar_url ?? null,
        updated_at: new Date().toISOString(),
      };
      // TX-6's column; a database without it yet saves the rest (the reminder
      // then stays at the default the migration gives every link).
      const withReminder = { ...payload, guest_reminder_minutes: draft.guestReminderMinutes };
      if (draft.id) {
        let { error: updateError } = await supabaseClient
          .from("exposed_slot_links")
          .update(withReminder)
          .eq("id", draft.id);
        if (isMissingReminderColumn(updateError)) {
          ({ error: updateError } = await supabaseClient
            .from("exposed_slot_links")
            .update(payload)
            .eq("id", draft.id));
        }
        if (updateError) throw updateError;
      } else {
        const fresh = {
          slot_id: crypto.randomUUID(),
          slug: slugFor(name),
          owner_user_id: userId,
          owner_handle: (email ?? "host").split("@")[0] || "host",
          workspace_id: workspaceId,
        };
        let { data: inserted, error: insertError } = await supabaseClient
          .from("exposed_slot_links")
          .insert({ ...withReminder, ...fresh })
          .select("id")
          .single();
        if (isMissingReminderColumn(insertError)) {
          ({ data: inserted, error: insertError } = await supabaseClient
            .from("exposed_slot_links")
            .insert({ ...payload, ...fresh })
            .select("id")
            .single());
        }
        if (insertError || !inserted) throw insertError ?? new Error("Could not save the link.");
        draft.id = inserted.id;
        createdSlug = fresh.slug;
      }
      // Send the co-host list whenever it changed — including to empty, which
      // turns a collective link back into a solo one. Unchanged lists are not
      // re-sent, so editing the title never re-pauses an accepted link.
      const saved = draft.savedCohostIds;
      const cohostsChanged =
        saved === null
          ? draft.cohostIds.length > 0
          : saved.length !== draft.cohostIds.length ||
            draft.cohostIds.some((id) => !saved.includes(id));
      if (cohostsChanged && draft.id) {
        const { error: hostError } = await supabaseClient.rpc("booking_hosts_set", {
          p_link_id: draft.id,
          p_user_ids: draft.cohostIds,
        });
        if (hostError) throw hostError;
      }
      if (createdSlug) {
        const saved = { ...draft, slug: createdSlug };
        setCreated({ link: createdLink(saved, googleOn, zoom.connected), draft: saved });
      }
      setDraft(null);
      window.dispatchEvent(new Event(BOOKING_LINKS_CHANGED_EVENT));
    } catch (e) {
      setError(errorText(e, "Could not save the link."));
    } finally {
      setBusy(false);
    }
  };

  // Soft delete: the slug stops working, cancel links for booked meetings keep working.
  const deleteLink = async (id: string) => {
    const { error: deleteError } = await supabaseClient
      .from("exposed_slot_links")
      .update({ deleted_at: new Date().toISOString(), paused: true })
      .eq("id", id);
    if (deleteError) throw deleteError;
    window.dispatchEvent(new Event(BOOKING_LINKS_CHANGED_EVENT));
  };

  const remove = async () => {
    if (!draft?.id) return;
    setBusy(true);
    setError(null);
    try {
      await deleteLink(draft.id);
      setDraft(null);
    } catch (e) {
      setError(errorText(e, "Could not delete the link."));
    } finally {
      setBusy(false);
    }
  };

  /** Pause or publish from the rail; a failure says so and leaves the link as it was. */
  const setPaused = async (link: LinkRow, paused: boolean) => {
    const { error: pauseError } = await supabaseClient
      .from("exposed_slot_links")
      .update({ paused })
      .eq("id", link.id);
    if (pauseError) {
      toast.error(paused ? "Couldn't pause the link." : "Couldn't publish the link.");
      return;
    }
    window.dispatchEvent(new Event(BOOKING_LINKS_CHANGED_EVENT));
  };

  const openEditor = (link: LinkRow) => {
    setError(null);
    setDraft(draftFromRow(link));
    void supabaseClient
      .from("booking_link_hosts")
      .select("user_id")
      .eq("link_id", link.id)
      .then(({ data }) => {
        if (!data) return;
        setDraft((current) =>
          current?.id === link.id
            ? {
                ...current,
                cohostIds: data.map((row) => row.user_id as string),
                savedCohostIds: data.map((row) => row.user_id as string),
              }
            : current,
        );
      });
  };

  // The panel's Edit… opens this editor (also when it unfolded the rail to get
  // here, so the link waits until this mounts); its quick edits ask for a refresh.
  useEffect(() => {
    const onEdit = () => {
      const row = takePendingBookingEdit();
      if (row) openEditor(row as LinkRow);
    };
    onEdit();
    const onChanged = () => void refresh().catch(() => {});
    window.addEventListener(BOOKING_LINK_EDIT_EVENT, onEdit);
    window.addEventListener(BOOKING_LINKS_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(BOOKING_LINK_EDIT_EVENT, onEdit);
      window.removeEventListener(BOOKING_LINKS_CHANGED_EVENT, onChanged);
    };
  });

  const copy = async (slug: string) => {
    await navigator.clipboard.writeText(publicUrl(slug));
    setCopied(slug);
    window.setTimeout(() => setCopied((current) => (current === slug ? null : current)), 1500);
  };

  return (
    <section aria-label="Booking links" className="flex flex-col gap-0.5">
      <div className="flex items-center gap-0.5 pl-1">
        <Eyebrow as="h2" className="flex-1">
          Booking links
        </Eyebrow>
        <IconButton
          icon={Plus}
          label="New booking link"
          onClick={() => {
            setError(null);
            setDraft(emptyDraft(accounts));
          }}
        />
      </div>
      {pendingHost.map((ask) => (
        <div key={ask.linkId} className="flex items-center gap-1 px-1">
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            Host {ask.name} with you?
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              void supabaseClient
                .rpc("booking_host_respond", { p_link_id: ask.linkId, p_accept: true })
                .then(() =>
                  setPendingHost((rows) => rows.filter((row) => row.linkId !== ask.linkId)),
                )
            }
          >
            Accept
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              void supabaseClient
                .rpc("booking_host_respond", { p_link_id: ask.linkId, p_accept: false })
                .then(() =>
                  setPendingHost((rows) => rows.filter((row) => row.linkId !== ask.linkId)),
                )
            }
          >
            Decline
          </Button>
        </div>
      ))}
      {links.map((link) => (
        <BookingLinkRow
          key={link.id}
          name={link.name}
          paused={link.paused}
          blocker={videoBlocker(
            videoSetting(link.video_provider),
            connectedVideo(googleOn, zoom.connected),
          )}
          copied={copied === link.slug}
          onCopy={() => void copy(link.slug)}
          onEdit={() => openEditor(link)}
          onTogglePause={() => void setPaused(link, !link.paused)}
          onDelete={() =>
            void deleteLink(link.id).catch(() => toast.error("Couldn't delete the link."))
          }
        />
      ))}

      <BookingLinkDialog
        draft={draft}
        accounts={accounts}
        googleOn={googleOn}
        zoom={zoom}
        busy={busy}
        error={error}
        created={created?.link ?? null}
        onEditCreated={() => {
          if (!created) return;
          setDraft(created.draft);
          setCreated(null);
        }}
        onOpenChange={(open) => {
          if (open) return;
          setDraft(null);
          setCreated(null);
        }}
        onChange={setDraft}
        onConnect={() => void connectGoogle()}
        onConnectZoom={() => void connectZoom()}
        onDisconnectZoom={() => void disconnectZoom()}
        onSave={() => void save()}
        onDelete={() => void remove()}
        teammates={teammates}
      />
    </section>
  );
}
