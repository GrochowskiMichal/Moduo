import { DI_COLORS, isDiColor, isDiFace } from "@contracts/vocabularies";
import { cva } from "class-variance-authority";
import { Plug } from "lucide-react";
import { Avatar as AvatarPrimitive } from "radix-ui";
import type * as React from "react";

import { initialsOf, teamLettersOf } from "@/lib/initials";
import { cn } from "@/lib/utils";

import { DiFace } from "./di-face";
import { ModuoMark } from "./moduo-mark";

function Avatar({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root> & {
  /** `icon` sits on the icon rung (`--icon`, density-scaled): an avatar
   * inline with 16 px icons, e.g. a task row's assignee. */
  size?: "default" | "sm" | "lg" | "icon" | "feed";
}) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      data-size={size}
      className={cn(
        "group/avatar relative flex size-8 shrink-0 overflow-hidden rounded-avatar select-none data-[size=lg]:size-10 data-[size=sm]:size-6 data-[size=icon]:size-icon data-[size=feed]:size-(--avatar-feed)",
        className,
      )}
      {...props}
    />
  );
}

function AvatarImage({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn("aspect-square size-full object-cover", className)}
      {...props}
    />
  );
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "flex size-full items-center justify-center rounded-avatar bg-muted text-sm text-muted-foreground group-data-[size=sm]/avatar:text-xs group-data-[size=icon]/avatar:text-3xs group-data-[size=icon]/avatar:font-medium",
        className,
      )}
      {...props}
    />
  );
}

function AvatarBadge({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="avatar-badge"
      className={cn(
        "absolute right-0 bottom-0 z-10 inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background select-none",
        "group-data-[size=sm]/avatar:size-2 group-data-[size=sm]/avatar:[&>svg]:hidden",
        "group-data-[size=icon]/avatar:size-1.5 group-data-[size=icon]/avatar:[&>svg]:hidden",
        "group-data-[size=default]/avatar:size-2.5 group-data-[size=default]/avatar:[&>svg]:size-2",
        "group-data-[size=lg]/avatar:size-3 group-data-[size=lg]/avatar:[&>svg]:size-2",
        className,
      )}
      {...props}
    />
  );
}

/** The presence shapes (chat v2 §10, AC11.1): one neutral badge for every
 *  state, a sixth ("In a call") ready for Calls (§18). */
type PresenceShape = "reachable" | "away" | "dnd" | "focusing" | "in_call" | "offline";

const PRESENCE_WORDS: Record<PresenceShape, string> = {
  reachable: "Online",
  away: "Away",
  dnd: "Do not disturb",
  focusing: "Focusing",
  in_call: "In a call",
  offline: "",
};

/**
 * Where you'd message someone, this says whether they're reachable now. Only
 * green means one thing (reachable); everything else is grey and told apart
 * by shape: an outline (away), a thick bar (do not disturb), a target
 * (Focusing), a dot (in a call), nothing (offline). Sits on an avatar's
 * corner inside a `relative` wrapper; `inline` draws it in a row of text.
 * The state's words are its accessible name.
 */
function PresenceBadge({
  state,
  size = "sm",
  inline = false,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  state: PresenceShape;
  /** `sm` beside an icon-rung avatar, `lg` on a large one. */
  size?: "sm" | "lg";
  inline?: boolean;
}) {
  if (state === "offline") return null;
  return (
    <span
      data-slot="presence"
      data-state={state}
      role="img"
      aria-label={PRESENCE_WORDS[state]}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full ring-2 ring-card",
        inline ? "relative" : "absolute -right-0.5 -bottom-0.5",
        size === "lg" ? "size-3" : "size-2.5",
        state === "reachable" && "bg-presence-reachable",
        (state === "dnd" || state === "in_call") && "bg-muted-foreground",
        (state === "away" || state === "focusing") && "border-2 border-muted-foreground bg-card",
        className,
      )}
      {...props}
    >
      {state === "dnd" ? (
        <span className="h-0.5 w-3/5 rounded-full bg-card" aria-hidden />
      ) : state === "focusing" ? (
        <span className="size-1 rounded-full bg-muted-foreground" aria-hidden />
      ) : state === "in_call" ? (
        <span className="size-1 rounded-full bg-card" aria-hidden />
      ) : null}
    </span>
  );
}

function AvatarGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="avatar-group"
      className={cn(
        "group/avatar-group flex -space-x-2 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background",
        className,
      )}
      {...props}
    />
  );
}

function AvatarGroupCount({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="avatar-group-count"
      className={cn(
        "relative flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm text-muted-foreground ring-2 ring-background group-has-data-[size=lg]/avatar-group:size-10 group-has-data-[size=sm]/avatar-group:size-6 [&>svg]:size-4 group-has-data-[size=lg]/avatar-group:[&>svg]:size-5 group-has-data-[size=sm]/avatar-group:[&>svg]:size-3",
        className,
      )}
      {...props}
    />
  );
}

// ── Identity: people round, teams square (tasks-v3 calls 43 + 95, DS-6) ────────

/** The label hues an avatar or team mark may take (tokens.css §13b), the same
 *  list an agent's colour takes (DI_COLORS). Gray is kept for "no one", red for
 *  errors; the rest are spread by a hash. */
const AVATAR_HUES = DI_COLORS;
type AvatarHue = (typeof AVATAR_HUES)[number];

/** A stable hue for a person or a team. Key it on the id (a rename keeps the
 *  colour); fall back to the name. FNV-1a, so it is the same on every device. */
function avatarHue(key: string): AvatarHue {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return AVATAR_HUES[(hash >>> 0) % AVATAR_HUES.length];
}

// Initials sit on the label hue mixed into the card (bg-label-fill), in the
// foreground colour, one type step per rung: two letters must fit 16 px.
// `identityFill` is for a bare element (the team mark). Inside an Avatar the
// fallback already carries `group-data-[size=…]/avatar:` type steps, which are
// more specific than a plain `text-3xs` and survive tailwind-merge (a different
// variant), so `personFill` sets each rung through the same variants.
const personFill = cva(
  "bg-label-fill font-sans font-semibold leading-none tracking-normal text-foreground",
  {
    variants: {
      size: {
        icon: "group-data-[size=icon]/avatar:font-semibold group-data-[size=icon]/avatar:text-3xs",
        sm: "group-data-[size=sm]/avatar:text-2xs",
        default: "text-xs",
        lg: "text-sm",
        // A feed's person (`--avatar-feed`: 32 / 28 / 24 by density).
        feed: "group-data-[size=feed]/avatar:text-xs",
      },
    },
    defaultVariants: { size: "default" },
  },
);

const identityFill = cva(
  "bg-label-fill font-sans font-semibold leading-none tracking-normal text-foreground",
  {
    variants: {
      size: {
        icon: "text-3xs",
        sm: "text-2xs",
        default: "text-xs",
        lg: "text-sm",
      },
    },
    defaultVariants: { size: "default" },
  },
);

type IdentitySize = "icon" | "sm" | "default" | "lg";
/** A person also has the feed rung: density-scaled, beside a message. */
type PersonSize = IdentitySize | "feed";

type PersonAvatarProps = Omit<React.ComponentProps<typeof AvatarPrimitive.Root>, "children"> & {
  /** The person's name; `null` draws the empty "unassigned" ring. */
  name: string | null;
  /** Their id: keys the colour, so a rename keeps it. Defaults to the name. */
  id?: string | null;
  /** Their profile photo, when they have one. The initials show while it
   *  loads, and stay when it fails (Radix mounts the img only once loaded). */
  src?: string | null;
  size?: PersonSize;
  /**
   * The person's D.I. acting (ANW-3, spec decision 7): the same round avatar
   * in the same colour, "D.I." instead of the initials and never the photo.
   * No new shape and no new colour (brand 40a): the name beside it says who.
   */
  di?: boolean;
};

/**
 * A person, round: their profile photo when they have one (MOD-96), else two
 * initials on a stable colour (call 43), which also stand in while the photo
 * loads or when it can't. Pass `src` wherever the person's photo is known;
 * the colour is keyed on the id either way. Decorative by default (`aria-hidden`),
 * since a name almost always sits beside it and the initials would otherwise
 * join that row's accessible name (gotchas §UI). Pass `aria-hidden={false}`
 * with an `aria-label` when it stands alone.
 */
function PersonAvatar({
  name,
  id,
  src,
  size = "icon",
  di = false,
  className,
  "aria-hidden": ariaHidden = true,
  ...props
}: PersonAvatarProps) {
  if (name === null) {
    return (
      <Avatar
        size={size}
        data-unassigned=""
        aria-hidden={ariaHidden}
        className={cn("border border-dashed border-subtle-foreground", className)}
        {...props}
      />
    );
  }
  const initials = di ? "D.I." : initialsOf(name);
  return (
    <Avatar
      size={size}
      // Someone the app can't name (a former member) is "?" on gray.
      data-label={!di && initials === "?" ? "gray" : avatarHue(id || name)}
      data-di={di ? "" : undefined}
      aria-hidden={ariaHidden}
      className={className}
      {...props}
    >
      {src && !di ? <AvatarImage src={src} alt="" /> : null}
      <AvatarFallback className={personFill({ size })}>{initials}</AvatarFallback>
    </Avatar>
  );
}

type DiAvatarProps = Omit<React.ComponentProps<typeof AvatarPrimitive.Root>, "children"> & {
  /** The agent's label, for the fallback (never drawn as letters on a face). */
  name: string;
  /** Its person's id: keys the colour when the agent has none, and the fallback's. */
  personId?: string | null;
  /** The live agent's face and stored colour; null or undefined for a removed or unknown one. */
  agent?: { face?: string | null; color?: string | null } | null;
  size?: PersonSize;
};

/**
 * An agent of the crew (CREW-3, specs/anw-crew.md M1, M2): its drawn face on
 * its own colour, round like a person (brand 40a reversed for agents only). No
 * stored colour takes its person's hue, as `TeamMark` takes its id's. A
 * removed or unknown agent, or a face outside the set, falls back to the
 * person's round "D.I." avatar. Decorative by default, like `PersonAvatar`.
 */
function DiAvatar({
  name,
  personId,
  agent,
  size = "icon",
  className,
  "aria-hidden": ariaHidden = true,
  ...props
}: DiAvatarProps) {
  const face = agent && isDiFace(agent.face) ? agent.face : null;
  if (!agent || !face) {
    return (
      <PersonAvatar
        name={name}
        id={personId ?? undefined}
        size={size}
        di
        aria-hidden={ariaHidden}
        className={className}
        {...props}
      />
    );
  }
  const picked = isDiColor(agent.color) ? agent.color : null;
  return (
    <Avatar
      size={size}
      data-label={picked ?? avatarHue(personId || name)}
      data-face={face}
      aria-hidden={ariaHidden}
      className={className}
      {...props}
    >
      <AvatarFallback className="bg-label-fill p-px text-foreground">
        <DiFace face={face} />
      </AvatarFallback>
    </Avatar>
  );
}

// The plug sits a little under the initials' size on each rung: two letters
// fill about 60% of the circle, one glyph reads at about the same weight.
const APP_GLYPH: Record<IdentitySize, string> = {
  icon: "size-2.5",
  sm: "size-3.5",
  default: "size-4",
  lg: "size-5",
};

// The Moduo mark's drawing keeps its clear space inside its square (the mark
// is 72% of the box's width), so the box sits just inside the circle and the
// mark spans about 63% of it, the weight the plug and the initials have. The
// icon rung follows density with the circle (14 / 14 / 12.5 px in 16 / 15 / 14).
const MODUO_GLYPH: Record<IdentitySize, string> = {
  icon: "size-icon-sm",
  sm: "size-5",
  default: "size-7",
  lg: "size-9",
};

/** Who an `AppAvatar` stands for: a connected app, or Moduo itself. */
type AppAvatarKind = "app" | "moduo";

/**
 * Not a person (MOD-149). `kind="app"` (the default) is a connected app,
 * what an API key wrote through the connector: the same gray circle a former
 * member gets, with a small plug instead of "?", so an app never reads as a
 * missing person. `kind="moduo"` is Moduo's own work (a repeat's catch-up, a
 * waiting-on that came in; MOD-149 follow-up): the Moduo mark on that gray circle, in the
 * foreground colour, drawn from the small master like every mark under
 * 24 px. No hue and no AI badge (brand decision 40a): the words beside it
 * say who ("Claude Code (app)", "Maciej · via Claude Code", "Moduo").
 * Decorative by default, like `PersonAvatar`.
 */
function AppAvatar({
  kind = "app",
  size = "icon",
  className,
  "aria-hidden": ariaHidden = true,
  ...props
}: Omit<React.ComponentProps<typeof AvatarPrimitive.Root>, "children"> & {
  kind?: AppAvatarKind;
  size?: IdentitySize;
}) {
  return (
    <Avatar
      size={size}
      data-kind={kind}
      data-label="gray"
      aria-hidden={ariaHidden}
      className={className}
      {...props}
    >
      <AvatarFallback className="bg-label-fill text-foreground">
        {kind === "moduo" ? (
          <ModuoMark small aria-hidden className={MODUO_GLYPH[size]} />
        ) : (
          <Plug aria-hidden className={APP_GLYPH[size]} />
        )}
      </AvatarFallback>
    </Avatar>
  );
}

type TeamMarkProps = Omit<React.ComponentProps<"span">, "children" | "color"> & {
  /** The team's name. */
  name: string;
  id?: string | null;
  /** The team's own letters, when someone edited them. */
  letters?: string | null;
  /** The colour picked for the team (one of the avatar hues); else a stable
   *  one from its id. */
  color?: string | null;
  size?: IdentitySize;
};

/**
 * A team: two letters on a stable colour in a rounded square (call 95). People
 * are round and teams are square, so the two never read alike in one row.
 */
function TeamMark({
  name,
  id,
  letters,
  color,
  size = "icon",
  className,
  "aria-hidden": ariaHidden = true,
  ...props
}: TeamMarkProps) {
  const picked = color && (AVATAR_HUES as readonly string[]).includes(color) ? color : null;
  return (
    <span
      data-slot="team-mark"
      data-size={size}
      data-label={picked ?? avatarHue(id || name)}
      aria-hidden={ariaHidden}
      className={cn(
        "inline-flex size-8 shrink-0 select-none items-center justify-center rounded-sm",
        "data-[size=icon]:size-icon data-[size=sm]:size-6 data-[size=lg]:size-10",
        identityFill({ size }),
        className,
      )}
      {...props}
    >
      {(letters?.trim() || teamLettersOf(name)).slice(0, 2).toUpperCase()}
    </span>
  );
}

export type {
  AppAvatarKind,
  AvatarHue,
  DiAvatarProps,
  PersonAvatarProps,
  PresenceShape,
  TeamMarkProps,
};
export {
  AppAvatar,
  AVATAR_HUES,
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
  avatarHue,
  DiAvatar,
  initialsOf,
  PersonAvatar,
  PresenceBadge,
  TeamMark,
  teamLettersOf,
};
