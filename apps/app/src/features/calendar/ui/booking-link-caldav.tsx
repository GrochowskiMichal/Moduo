import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { getRuntime } from "../../../lib/runtime";
import { calendarLiveErrorText, calendarsNeedingCredential } from "../booking/caldav-live";
import type { CalendarAccountModel } from "../events";

// Under "Checked calendars hide times": a CalDAV calendar or ICS feed the link
// counts asks once for its password or address, so guests see its times live
// with Moduo closed (booking-live-availability). Asked only when the link
// counts one.

export function CaldavLivePrompt({
  accounts,
  busyIds,
}: {
  accounts: CalendarAccountModel[];
  busyIds: string[];
}) {
  const counts = accounts.some(
    (a) => (a.provider === "caldav" || a.provider === "ics") && busyIds.includes(a.id),
  );
  const [live, setLive] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!counts) return;
    const read = getRuntime()?.calendar.liveCalendarIds;
    if (!read) return;
    let gone = false;
    read()
      .then((ids) => {
        if (!gone) setLive(new Set(ids));
      })
      // A server without the function asks nothing.
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [counts]);

  const needing = calendarsNeedingCredential(accounts, busyIds, live);
  if (needing.length === 0) return null;
  return (
    <>
      {needing.map((account) => (
        <CredentialRow
          key={account.id}
          account={account}
          onSaved={() => setLive((prev) => new Set([...(prev ?? []), account.id]))}
        />
      ))}
    </>
  );
}

function CredentialRow({
  account,
  onSaved,
}: {
  account: CalendarAccountModel;
  onSaved: () => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const ics = account.provider === "ics";
  const label = account.displayLabel || (ics ? "This calendar feed" : "This CalDAV calendar");

  const save = async () => {
    const calendar = getRuntime()?.calendar;
    if (!calendar || sending.current || !value.trim()) return;
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      if (ics) {
        if (!calendar.storeIcsUrl) return;
        await calendar.storeIcsUrl({ accountId: account.id, url: value.trim() });
      } else {
        if (!calendar.storeCaldavPassword) return;
        await calendar.storeCaldavPassword({ accountId: account.id, password: value });
      }
      setValue("");
      onSaved();
    } catch (err) {
      setError(calendarLiveErrorText(err));
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm text-muted-foreground">
        {ics
          ? `${label} only updates while Moduo is open. Paste its address once to keep its times live for guests.`
          : `${label} only updates while Moduo is open. Enter its password once to keep its times live for guests.`}
      </p>
      <div className="flex items-center gap-2">
        <Input
          type={ics ? "url" : "password"}
          autoComplete={ics ? "off" : "current-password"}
          aria-label={ics ? `Address of ${label}` : `Password for ${label}`}
          value={value}
          disabled={saving}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            }
          }}
        />
        <Button size="sm" disabled={saving || !value.trim()} onClick={() => void save()}>
          {saving ? "Checking…" : "Keep live"}
        </Button>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
