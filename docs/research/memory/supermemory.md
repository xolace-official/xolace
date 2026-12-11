# Supermemory: versioned memories, expiry, review, a bounded profile

Source: `sample apps/supermemory-main`. Read 2026-12-11. Overview: [README.md](README.md).

**The memory engine is not in this repo.** Its docs say the self-hosted server's source
is not public (`apps/docs/self-hosting/local-vs-enterprise.mdx`). The repo holds the web
app, the MCP server, SDKs, a memory-graph viewer (`packages/memory-graph`) and detailed
docs (`apps/docs`). So this is a study of its **data model and API design**, not its
algorithms. Its benchmark and latency claims ("#1", "~50ms profiles") are its own and
unchecked. Everything is **[D]** unless tagged.

## Model

- **Documents** are what you send (raw); **memories** are atomic facts extracted from
  them; the **profile** is a per-namespace summary (`concepts/how-it-works.mdx`).
- **Versioned memories.** A new memory relates to old ones as **updates** (replaces, keeps
  history), **extends** (adds detail) or **derives** (inferred from several)
  (`concepts/graph-memory.mdx`). Fields seen in `packages/memory-graph/src/api-types.ts`
  **[V]**: `version`, `parentMemoryId`, `rootMemoryId`, `isLatest`, `isStatic`,
  `isForgotten`, `forgetAfter`, `forgetReason`, `isInference`.
- **Typed lifespans.** Facts persist until updated, preferences strengthen with
  repetition, episodes decay unless significant.
- **Automatic forgetting**: time-based (`forgetAfter`: "exam tomorrow" expires),
  contradiction (superseded by an update), noise filtering.
- **Namespaces are hard isolation, metadata is a soft filter.** Their rule: one namespace
  per user, never one big namespace filtered by metadata (`concepts/rules.mdx`). We
  already do this.

## Profile (`concepts/user-profiles.mdx`, `user-profiles/buckets.mdx`)

- **Static** (stable facts) and **dynamic** (recent context, each entry dated).
- **Buckets**: a topic axis (preferences, goals, relationships, health, values…), filled
  by a classifier steered by each bucket's description. The default `preferences` bucket
  takes explicit first-person statements only, never inferred traits.
- **Bounded.** When a bucket grows, older entries are folded into a summary entry
  (id `aggregated_…`); newer ones stay individual until the next fold.
- **Filterable by source**, like search.
- **The case for profiles:** some facts are needed whatever the query ("call me Dhravya")
  and no search for "plan a trip" will find them. Our `buildSessionContext` already
  renders the semantic profile whole for this reason.

## Writing

- **"Dreaming"**: `dynamic` (default) batches related documents before extracting;
  `instant` processes one at once for when the next step needs it.
- **Stable ids**: re-sending a document with the same `id` and the same prefix processes
  only the new part (`concepts/rules.mdx`, "single-threaded chatbots").
- **Extraction steering**: an org-wide `organizationalContext` and a per-namespace
  `supportingContext` say what to extract and what to skip (`concepts/customization.mdx`).
- **`taskType: "superrag"`**: reference material is chunked and searched but never
  becomes a memory or touches the profile (`concepts/super-rag.mdx`).

## Reading (`recall/search.mdx`)

`searchMode` `hybrid` (memories and chunks), `memories` or `chunks`; a similarity
`threshold` (default 0.3); optional reranking and query rewriting; `include.related`
returns parent, child and sibling memories. Forgotten and expired memories are excluded
unless asked for.

## Review and forgetting

- **Inference review** (`recall/memory-review.mdx`): derived memories carry
  `isInference: true` and wait in a queue ordered by how many sources support them
  (`parentCount`). **Approve** clears the flag, **decline** forgets it, **undo** returns it
  to the queue.
- **Forget** by id, or **by meaning** with a required `dryRun` preview whose ids are then
  forgotten exactly, at most 100 per batch (`recall/memory-operations.mdx`). Forgetting is
  a soft delete.

## Measuring (`memorybench/memscore.mdx`)

MemoryBench scores accuracy (an LLM judge), search latency and context tokens, and
reports them side by side ("MemScore"), never merged into one number, with per-question
-type breakdowns.

## What to borrow for Xolace [U]

| Idea | Xolace use |
|---|---|
| Version chains with `isLatest` | "It was my brother, not my dad": a precise correction that keeps history. Facts only, never feelings |
| `forgetAfter` | One dated item drives the follow-up ("how did the exam go?") and then expires |
| Inference review queue | "My guess" items wait for approval; declined ones are gone |
| Static, dynamic and buckets, folded when large | A profile of fixed size however long someone stays. Xolace buckets: people, what weighs, what helps, goals, coping |
| Profile filters by source | A Talk profile without crisis-derived items |
| Forget by meaning with a preview | "Forget what I said about my ex" as a card listing exactly what goes. For us, real deletion, not a soft delete |
| Dynamic vs instant processing | The mirror's memory stays instant; items and profile updates batch |
| Stable id, diff-only processing | Long Talk sessions process only new turns |
| Extraction steering | A written policy of what never becomes an item |
| Accuracy, latency, tokens | The three numbers for our eval set |

**Not for us:** a memory graph shown to users (clashes with calm surfaces; possibly an
admin debugging view), and Supermemory as a vendor: people's most sensitive words would go
to a third party, outside our deletion and consent guarantees.
