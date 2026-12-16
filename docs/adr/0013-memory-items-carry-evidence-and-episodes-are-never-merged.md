---
status: accepted
---

# Memory items carry their evidence, and episodes are never merged

Between a session's **episode** and the **memory profile** sits a new layer of **memory items**: one sentence each, with a type, a source (a session, a kit install or the user directly), a quote, whether the user said it or Xolace inferred it, a version chain and an expiry. The memory profile is built only from items, so every line in it can be traced to what the user said and removed on its own. Xolace speaks only from what the user stated or confirmed; an inference can steer search and timing but is never said back as fact, and a pattern needs repeat sightings before it reaches the memory profile. Episodes are never merged into combined stories, as EverOS's reflection does: a merged story rewrites the user's words in Xolace's, loses the odd detail, and outlives the deletion of a session it came from, which our wipe-parity rule forbids. Repetition is handled at read time instead, by search that favours variety, and across time by insights that cite their sessions.

Decided in [Memory v2](https://github.com/xolace-official/xolace/issues/1073), from the research in `docs/research/memory/`.

## Considered options

- **Keep the prose profile and per-session embeddings only.** No extraction cost, but nothing can be confirmed, corrected or forgotten on its own, stated and inferred claims look the same, and a single line about someone in a long session is hard to find again.
- **Merge related episodes periodically.** Fewer, stronger search hits and fewer tokens, at the cost of the user's own words and of clean deletion.

## Consequences

- Memory items are where support kits plug in later: a `tool` type, a source that is not always a session, and outcome events that credit a tool with a follow-up answer exist from day one.
- Crisis sessions produce no memory items; an elevated talk produces only upcoming events and people.
