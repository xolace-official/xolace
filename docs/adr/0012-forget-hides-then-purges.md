---
status: accepted
---

# Forget hides at once, purges after seven days, and keeps a do-not-record list

When a user asks Xolace to **forget** a memory item or a topic, every reader stops seeing it at once, through the one memory gate. It stays hidden for seven days so the user can undo it, then its content, its version history and everything derived from it (memory profile lines, insights that cite it) are hard-deleted. The episodes it came from are rebuilt without it, since the session itself stays the user's. What stays is an entry on the user's **do-not-record list**, in their own words, so the next extraction does not learn it again; the user can see and clear that list. Deleting a session, a data wipe and account deletion stay hard and immediate, as before.

Decided in [Memory v2](https://github.com/xolace-official/xolace/issues/1073), from the research in `docs/research/memory/`.

## Considered options

- **Hard delete at once.** The simplest promise, but a forget chosen by meaning can catch more than intended and could not be undone, and with the source session still there the next extraction would learn the same thing again.
- **Soft delete for good** (Supermemory's choice). Gives undo and blocks relearning, but keeps exactly what a person in a mental-health app asked us to drop, keeps it in scope of erasure and access requests, and relies on every reader filtering it: the memory-toggle leaks found in December 2026 show how one missed filter exposes it.

## Consequences

- Forget is a multi-step job (hide, wait, purge, rebuild episodes), run as a durable workflow and pinned by the same closure tests as session deletion.
- The do-not-record list is itself personal data: it goes with a data wipe and account deletion.
