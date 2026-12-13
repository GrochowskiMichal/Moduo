/** The REST limiter: the browser client's fetch lets at most 4 PostgREST
 * requests run at once, and writes (ops) go before queued reads, so a burst of
 * catch-ups can neither flood the API nor hold a write behind reads. Auth,
 * functions and storage pass straight through. */

import { isWriteRequest } from "../../min-build";
import { noteRetryAfter } from "./retry";

export const REST_SLOTS = 4;

/** "op" for a write (an `*_op_*` RPC, any other RPC min-build counts as a write,
 *  a non-GET table call), "read" for the rest of `/rest/v1/`, null for anything
 *  else (not limited). */
export function restPriority(method: string | undefined, url: string): "op" | "read" | null {
  const path = url.split(/[?#]/, 1)[0]!;
  const at = path.indexOf("/rest/v1/");
  if (at < 0) return null;
  const rest = path.slice(at + "/rest/v1/".length);
  if (rest.startsWith("rpc/")) {
    return rest.includes("_op_") || isWriteRequest(method, url) ? "op" : "read";
  }
  const verb = (method ?? "GET").toUpperCase();
  return verb === "GET" || verb === "HEAD" ? "read" : "op";
}

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const aborted = () => new DOMException("The operation was aborted.", "AbortError");

/**
 * The answer with its body read: a request holds its slot until the body has
 * arrived, not only its headers (a big page streams for a while, and the
 * browser counts it in flight all that time). PostgREST answers are JSON that
 * supabase-js reads whole anyway.
 */
async function whole(res: Response): Promise<Response> {
  if (!res.body) return res;
  const body = await res.arrayBuffer();
  const empty = res.status === 204 || res.status === 205 || res.status === 304;
  return new Response(empty ? null : body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}

/** Wrap a fetch so PostgREST requests share `max` slots, ops first. */
export function limitRest(base: Fetch, opts: { max?: number } = {}): Fetch {
  const max = opts.max ?? REST_SLOTS;
  let active = 0;
  const queues = { op: [] as (() => void)[], read: [] as (() => void)[] };
  const pump = () => {
    while (active < max) {
      const next = queues.op.shift() ?? queues.read.shift();
      if (!next) return;
      next();
    }
  };
  return (input, init) => {
    const isRequest = typeof Request !== "undefined" && input instanceof Request;
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const priority = restPriority(init?.method ?? (isRequest ? input.method : undefined), url);
    if (priority === null) return base(input, init);
    const signal = init?.signal ?? (isRequest ? input.signal : undefined);
    return new Promise<Response>((resolve, reject) => {
      if (signal?.aborted) return reject(aborted());
      const queue = queues[priority];
      const onAbort = () => {
        const i = queue.indexOf(go);
        if (i >= 0) queue.splice(i, 1);
        reject(aborted());
      };
      function go() {
        signal?.removeEventListener("abort", onAbort);
        active += 1;
        new Promise<Response>((r) => r(base(input, init)))
          .then(whole)
          .then((res) => {
            noteRetryAfter(res);
            resolve(res);
          }, reject)
          .finally(() => {
            active -= 1;
            pump();
          });
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      queue.push(go);
      pump();
    });
  };
}
