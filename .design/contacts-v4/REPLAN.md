# Contacts v4: the rebuild plan

> **Status (2026-12-08, overnight): research lanes running. Phase 1 (design, with Maciej). No product code, no migrations.**
> - Branch `t/maciej/contacts-replan` (from `origin/maciej` @ f7fa8a4fd), worktree `.claude/worktrees/contacts-replan`.
> - Maciej's ask (2026-12-08, before sleeping): fully revamp Contacts into something closer to a real CRM that uses Moduo's modules, serving client work and personal contacts (friends, solo users), with competitors (Macro first), user research (Reddit, forums), gap analysis incl. visual coherence and UX, and mature decision artifacts for one morning pass. "This pass should be the last one before we release an alpha version."
> - Absorbs Mike's unratified **Contacts v4 direction (2026-10-16)** from `docs/decisions/contacts.md`: each of its elements becomes a keep / adjust / reverse call here, so Maciej's answer is the record.
> - **Re-entry point for a fresh session:** this status block, then §8 (the calls).

## 0. How to read this

| § | What it covers |
| --- | --- |
| §1 | Diagnosis: what Contacts is today, what's strong, what's missing |
| §2 | The benchmark in one table (full tables in `research/`) |
| §3 | What people want (user voice) |
| §4 | The proposed shape of Contacts v4 |
| §5 | What only Moduo can do: the links |
| §6 | Technical decisions the agent takes (never asked) |
| §7 | For Mike, and cross-module seams |
| §8 | The calls, by round |
| §9 | What happens next |

**Who decides:** Maciej decides product (features, UX, UI, copy, keys, feel). Mike owns systems. Agent's choices are marked as such.

_Sections fill in as the research lanes land._
