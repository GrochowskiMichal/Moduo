// An agent's line in the composer's @ menu (CREW-5, frame 4).

/** "<Person> · <role>", the person's first name; the person alone without a role. */
export function agentHint(
  personName: string | null | undefined,
  role: string | null | undefined,
): string {
  const person = personName?.trim().split(/\s+/)[0] || "A member";
  const line = role?.trim();
  return line ? `${person} · ${line}` : person;
}
