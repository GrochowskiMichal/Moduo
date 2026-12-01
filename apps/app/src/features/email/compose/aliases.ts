// Send-as aliases with per-alias signatures (E39/E40, AC23). The signature
// lives in a marked block so switching From swaps only it, never your text.

export type MailAlias = {
  id: string;
  accountId: string;
  address: string;
  name: string;
  isDefault: boolean;
  signatureHtml: string;
  /** Mail v4 (16 b): addresses this From adds to Bcc by itself ("added by this account"). */
  autoBcc?: string[];
};

const SIG_OPEN = '<div data-moduo-signature="">';
const SIG_RE = /<div data-moduo-signature="">[\s\S]*?<\/div><!--\/sig-->/;
/** Where a v4 quoted original starts (compose/quote.ts's marker). */
const QUOTE_RE = /<div data-moduo-quote="(?:reply|forward)">/;

export function signatureBlock(signatureHtml: string): string {
  return signatureHtml.trim() ? `${SIG_OPEN}${signatureHtml}</div><!--/sig-->` : "";
}

/** The alias to send from: one the original was addressed to, else the account default. */
export function pickAlias(
  aliases: MailAlias[],
  accountId: string,
  addressedTo: string[] = [],
): MailAlias | null {
  const mine = aliases.filter((a) => a.accountId === accountId);
  const to = new Set(addressedTo.map((a) => a.toLowerCase()));
  return (
    mine.find((a) => to.has(a.address.toLowerCase())) ??
    mine.find((a) => a.isDefault) ??
    mine[0] ??
    null
  );
}

/**
 * A compose opens from its alias (specs/mail-v3.md §9): the one the original was
 * addressed to, else the account's default, with that alias's signature inserted.
 * Without aliases for the account the spec is unchanged.
 */
export function openWithAlias<
  T extends { accountId: string; fromAddr: string; fromName: string | null; bodyHtml: string },
>(spec: T, aliases: readonly MailAlias[], addressedTo: string[] = [], opts: SignatureOpts = {}): T {
  const alias = pickAlias([...aliases], spec.accountId, addressedTo);
  if (!alias) return spec;
  return {
    ...spec,
    fromAddr: alias.address,
    fromName: alias.name || spec.fromName,
    bodyHtml: swapSignature(spec.bodyHtml, alias, opts),
  };
}

/** `atEnd` (Mail v4): the body holds only what you wrote (the quoted original sits apart,
 *  compose/quote.ts), so a blockquote in it is yours and the signature goes after it (W8). */
export type SignatureOpts = { atEnd?: boolean };

/** Replaces the signature block (or appends one) with the new alias's signature. */
export function swapSignature(
  html: string,
  next: MailAlias | null,
  opts: SignatureOpts = {},
): string {
  // v4: a quoted original (compose/quote.ts) is never touched; the signature goes before it.
  const quoteAt = opts.atEnd ? html.search(QUOTE_RE) : -1;
  if (quoteAt >= 0) return swapSignature(html.slice(0, quoteAt), next, opts) + html.slice(quoteAt);
  const block = signatureBlock(next?.signatureHtml ?? "");
  if (SIG_RE.test(html)) {
    if (!opts.atEnd) return html.replace(SIG_RE, block);
    return html.replace(SIG_RE, "") + block;
  }
  if (!block) return html;
  const quote = opts.atEnd ? -1 : html.indexOf("<blockquote");
  return quote >= 0 ? html.slice(0, quote) + block + html.slice(quote) : html + block;
}
