---
name: orchestrate-spec
description: Run a spec's tickets as worker sessions, one PR per batch, from one orchestrator session.
disable-model-invocation: true
---

# Orchestrate a spec

You are the **orchestrator** for one spec issue and its ticket issues. Workers build;
you plan, brief, check each ticket against the spec, and keep the owner deciding.
Your context has to last the whole spec, so it holds plans, briefs, reports and
findings: code, diffs and CI logs stay in workers and subagents.

Argument: the spec issue number. Read it and every ticket it lists with
`gh issue view <n> --json title,body,comments`.

## 1. Plan the batches

Group the tickets into **batches**, one PR each:

- A batch is tickets that build on each other, in order, under 100 changed files.
- Tickets in a batch run one at a time, each on a branch cut from the previous
  ticket's branch. The batch's PR is the last ticket's branch.
- Batches that touch none of the same files may run at the same time. Otherwise a
  batch starts from `origin/dev` after the batch before it merges (a squash merge
  leaves the old branch's commits off `dev`).

Show the owner the plan: batches, order, what each ticket builds on, and the open
questions you found. In the same message, ask which simulator workers may use, and
whether to **chain** (start the next ticket once one passes your check) or **step**
(ask before each). Done when the owner approves the plan.

## 2. Brief a worker

Start each ticket with `start_session`: `initiation: "user_asked"`, `context: "fresh"`,
`use_worktree: true`, `source_branch` (the previous ticket's branch, or `dev`),
`wake_when_done: true`, and a `name` like `ticket-1104`. In a turn the app started
(a worker's report), a start can be refused: propose the card instead.

The `background` is one paragraph on the spec, shared by every brief: what it builds,
how it's batched, and the owner's decisions so far. Keep it current as decisions land.

The `prompt` carries only what this ticket's worker can't read for itself:

```
/mattpocock-skills:implement https://github.com/xolace-official/xolace/issues/<n>

Ticket #<n>, part of spec #<spec>. First read
`.agents/skills/orchestrate-spec/worker.md`: it says how to work and report back.

Builds on: <what the previous ticket added that this one uses: names, files, shapes>.
Leave for later: <the neighbouring tickets it must not start>.
Owner decisions not yet in the issue: <...>.
Simulator: <the one the owner named>.
```

A fact about the whole repo goes in its docs, not a brief. When you write the same
rule into a second brief, add it to `worker.md` instead.

## 3. Check each ticket

When a worker reports done, spend your context on its report, not its diff:

1. Hand the diff to a review subagent (`Agent`, `general-purpose`): the branch, the
   range (`git diff <source_branch>...<branch>`), the ticket and spec numbers, and
   the brief. Ask it for spec gaps, contradictions with earlier tickets, store-gap
   breaks and tests that pass for the wrong reason, each with file and line, and
   nothing else. The worker already ran its own code review.
2. Send real findings back to that worker with `SendMessage` (its `local_…` id) as
   one numbered list, and wait for its next report. A finding that needs the owner
   goes to the owner first, with your recommendation.
3. Done when the subagent finds nothing to fix. Then start the next ticket
   (chaining) or ask (stepping).

When an earlier ticket in the batch changes after a later one has started, tell the
later worker to merge the earlier branch in (merge, never rebase) and what changed
for it.

## 4. Open the batch PR

When the batch's last ticket passes, ask the owner to open the PR with Auto-fix on.
On their yes, send
the last worker their words, quoted: it pushes its branch, opens one PR against `dev`
with the body from `.github/pull_request_template.md` covering every ticket in the
batch, and turns on Auto-fix. The PR's CI and review comments then wake that worker,
not you.

The worker fixes what is right. Owner decisions, declined findings and anything
outside the batch come back to you: settle them with the owner and send the answer
on. The owner merges.

## 5. Close out

After the last batch merges, tell the owner which tickets are done (close them if
they agree), what was deferred and where it is tracked, and offer to archive the
worker sessions.
