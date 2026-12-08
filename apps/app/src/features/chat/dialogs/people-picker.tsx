// The people picker the add-people dialog uses: chips for who is picked and a
// field that finds people by name (Enter adds the first match).

import { useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { ChatPerson } from "../model";
import { pickable } from "../panel/details-model";

/** Chips for who's picked, and a field that finds people by name (↵ adds the first). */
export function PeoplePicker({
  id,
  label,
  people,
  picked,
  onChange,
  selfId,
  autoFocus,
}: {
  id: string;
  label: string;
  people: readonly ChatPerson[];
  picked: string[];
  onChange: (ids: string[]) => void;
  selfId?: string;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const byId = new Map(people.map((p) => [p.userId, p]));
  const offers = focused || query ? pickable(people, picked, query) : [];
  const add = (userId: string) => {
    onChange([...picked, userId]);
    setQuery("");
  };
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {picked.length > 0 ? (
        <div className="flex flex-wrap gap-1" data-slot="picked-people">
          {picked.map((userId) => {
            const p = byId.get(userId);
            const name = p?.name ?? "Member";
            return (
              <Chip
                key={userId}
                shape="full"
                icon={<PersonAvatar name={name} id={userId} src={p?.avatarUrl} size="icon" />}
                onRemove={() => onChange(picked.filter((x) => x !== userId))}
                removeLabel={`Remove ${name}`}
              >
                {userId === selfId ? `${name} (you)` : name}
              </Chip>
            );
          })}
        </div>
      ) : null}
      <Input
        id={id}
        autoFocus={autoFocus}
        placeholder="Add people by name"
        value={query}
        autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && query.trim()) {
            e.preventDefault();
            const first = offers[0];
            if (first) add(first.userId);
          } else if (e.key === "Backspace" && !query && picked.length > 0) {
            onChange(picked.slice(0, -1));
          }
        }}
      />
      {offers.length > 0 ? (
        <ul
          aria-label="Suggestions"
          className="flex max-h-48 flex-col gap-px overflow-auto rounded-md border border-hairline p-1"
        >
          {offers.map((p) => (
            <li key={p.userId}>
              <button
                type="button"
                // Before the field's blur closes the list.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => add(p.userId)}
                className="flex h-(--row-h-sm) w-full min-w-0 items-center gap-2 rounded-sm px-2 text-left text-sm outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-ring"
              >
                <PersonAvatar name={p.name} id={p.userId} src={p.avatarUrl} size="icon" />
                <span className="min-w-0 truncate">
                  {p.userId === selfId ? `${p.name} (you)` : p.name}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
