import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { getRuntime } from "../../../lib/runtime";
import { caldavLiveErrorText, caldavNeedingPassword } from "../booking/caldav-live";
import type { CalendarAccountModel } from "../events";

// Under "Checked calendars hide times": a CalDAV calendar the link counts asks
// once for its password, so guests see its times live with Moduo closed
// (booking-live-availability). Asked only when the link counts one.

export function CaldavLivePrompt({
  accounts,
  busyIds,
}: {
  accounts: CalendarAccountModel[];
  busyIds: string[];
}) {
  const counts = accounts.some((a) => a.provider === "caldav" && busyIds.includes(a.id));
  const [live, setLive] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!counts) return;
    const read = getRuntime()?.calendar.caldavLiveCalendars;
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

  const needing = caldavNeedingPassword(accounts, busyIds, live);
  if (needing.length === 0) return null;
  return (
    <>
      {needing.map((account) => (
        <CaldavPasswordRow
          key={account.id}
          account={account}
          onSaved={() => setLive((prev) => new Set([...(prev ?? []), account.id]))}
        />
      ))}
    </>
  );
}

function CaldavPasswordRow({
  account,
  onSaved,
}: {
  account: CalendarAccountModel;
  onSaved: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const label = account.displayLabel || "This CalDAV calendar";

  const save = async () => {
    const store = getRuntime()?.calendar.storeCaldavPassword;
    if (!store || sending.current || !password) return;
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      await store({ accountId: account.id, password });
      setPassword("");
      onSaved();
    } catch (err) {
      setError(caldavLiveErrorText(err));
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm text-muted-foreground">
        {label} only updates while Moduo is open. Enter its password once to keep its times live for
        guests.
      </p>
      <div className="flex items-center gap-2">
        <Input
          type="password"
          autoComplete="current-password"
          aria-label={`Password for ${label}`}
          value={password}
          disabled={saving}
          onChange={(event) => setPassword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            }
          }}
        />
        <Button size="sm" disabled={saving || !password} onClick={() => void save()}>
          {saving ? "Checking…" : "Keep live"}
        </Button>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
