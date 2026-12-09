// What Chat's Search asks for (CF-9): the link's filters with the box's typed
// ones on top (a typed filter wins its dimension), the bar's chips for both,
// and the server call; none while a typed name names nobody or several.

import { useMemo } from "react";

import type { ChatSearchQuery } from "../model";
import { conditionsFromParams, searchDimensions, type SearchParams, searchQuery } from "./model";
import { readTypedFilters, type TypedContext } from "./typed-filters";

export function useSearchInputs(
  workspaceId: string | null,
  params: SearchParams,
  ctx: TypedContext,
) {
  const q = params.q ?? "";
  const { people, conversations, selfId } = ctx;
  const read = useMemo(
    () => readTypedFilters(q, { people, conversations, selfId }),
    [q, people, conversations, selfId],
  );
  const filtersKey = JSON.stringify(read.filters);
  // The link's filters with the typed ones on top; the words without tokens.
  const effective = useMemo<SearchParams>(
    () => ({ ...params, ...read.filters, q: read.words }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys stand for the objects
    [JSON.stringify(params), filtersKey, read.words],
  );
  const conditions = useMemo(() => conditionsFromParams(effective), [effective]);
  const dimensions = useMemo(
    () => searchDimensions({ people, conversations, date: effective.date }),
    [people, conversations, effective.date],
  );
  // The date filter's start moves with the clock; it is read when the words or filters change.
  const query = useMemo<Omit<ChatSearchQuery, "before" | "limit"> | null>(
    () => (workspaceId && !read.problem ? searchQuery(workspaceId, effective, new Date()) : null),
    [workspaceId, effective, read.problem],
  );
  return { read, conditions, dimensions, query };
}
