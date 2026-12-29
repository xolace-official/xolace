# Working a ticket for an orchestrator

You build one ticket of a spec, in your own worktree, on a branch an orchestrator
session cut for you. The orchestrator checks your work against the spec and carries
every decision to the owner. Your brief adds what this file can't know: what you
build on, what to leave for later, and the owner's latest decisions.

## Setup

- Read the ticket and the spec in full: `gh issue view <n> --json title,body,comments`.
- Read `GLOSSARY.md` and use its exact terms, then the rule files the root
  `AGENTS.md` "Read when" names for the areas you touch, and each touched package's
  `AGENTS.md`.
- A backend change needs this worktree's own Convex dev deployment:
  `bun run setup:worktree --convex new`.

## Build

- Follow the `/mattpocock-skills:implement` skill your brief starts with. If it
  didn't load, ask the owner, in this session, to run it with the ticket number.
- Test behaviour at the public seam: Convex functions through convex-test with the
  model mocked, mobile through its screens and models. Pure helpers are covered by
  the tests of what calls them.
- Iterate with `bun run check:changed`; the last run before you report is without
  `--quick`.
- Before a live run, confirm that no paid service the test doesn't need is set on the
  deployment (speech, music, talk agents), set a spending cap, and stop when it is
  reached (`.agents/rules/testing.md`).
- Run the code review the implement skill calls for, and fix what it finds.
- Commit on your branch: Conventional Commits, one logical change each. Keep the
  branch local until the orchestrator relays the owner's go-ahead for the PR.
- Use only the simulator your brief names.
- One native build and one device at a time: never run the iOS and Android builds
  together, and never have the iOS simulator and the Android emulator booted together.
  Finish with one and shut it down before starting the other.

## Report back

End your turn with this report; the orchestrator reads it instead of your diff:

1. Branch, and commits since your source branch (`git log --oneline <source>..`).
2. Files changed against your source branch (`git diff --stat <source>...` totals).
3. Tests you added, each with what it asserts, and the commands you ran with results.
4. Review findings: fixed, or declined with why.
5. Store-gap: each Convex arg, return or schema change, and why it is additive.
6. Couldn't verify: what tests and the simulator can't prove, or "nothing".
7. Questions for the owner, each with your recommendation.

## Review fixes and the PR

The orchestrator sends findings as a numbered list. First merge any branch it names
(merge, never rebase). Fix each finding in its own commit, then report back the same
way, with a line per finding: fixed (commit) or declined (why).

Once you own the batch PR with Auto-fix on: fix the CI failures and review comments
that are right, reply on each thread you settle and resolve it, and send the
orchestrator anything that needs the owner or falls outside the batch.
