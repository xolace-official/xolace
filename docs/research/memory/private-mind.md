# Private Mind: hybrid search with diversity

Source: `sample apps/private-mind-main`, Software Mansion's fully on-device LLM chat.
Read 2026-12-08. First noted in [sample-apps/features.md](../sample-apps/features.md#memory-and-understanding)
("Hybrid retrieval with diversity"). Overview: [README.md](README.md).

## What it does [V]

Retrieval runs in three steps (`utils/hybridRetrieval.ts`, `utils/rankFusion.ts`, knobs in
`constants/retrieval.ts`):

1. **Two searches.** Vector search plus SQLite FTS5 keyword search
   (`database/keywordIndex.ts`), with a candidate pool of 20.
2. **Reciprocal rank fusion.** Each result scores `weight / (60 + rank)` per list, summed.
   Ranks, not raw scores, so cosine and BM25 don't need a common scale. A term-coverage
   boost (`relevance *= 1 + 0.5 * coverage`) rewards results containing more of the
   query's words.
3. **Maximal marginal relevance.** Picks results one at a time, each scoring
   `0.7 * relevance - 0.3 * (highest similarity to anything already picked)`. A
   near-duplicate of an earlier pick loses. A per-document cap stops one source filling
   every slot.

It also gates weak matches (a cosine floor of 0.40, with the top 5 kept above 0.25) and
trims the tail once relevance drops below 45% of the previous result ("adaptive k").

## Why it matters for Xolace [U]

- **Exact words.** Names ("Tobi", "mum"), specific events ("the interview") and rare
  words ("eviction") are what keyword search finds and meaning search blurs.
- **Variety.** Three different relevant memories (the low, what helped, the trigger) are
  worth more to the articulator than three near-copies of one heavy day.
- **A healthier feedback loop.** Importance feedback would land on a wider set instead of
  reinforcing one cluster.
- **Offline.** Its keyword index runs on the phone with no network or model. For us that
  could be offline search in Moments, or the search layer of a future Vault mode. That is
  a separate, later project.

## How it maps onto our code

`@convex-dev/rag` 0.7.8 already provides keyword search and rank fusion
([xolace-today.md](xolace-today.md#what-our-rag-package-can-already-do)), so the work is in
how `searchEpisodicMemory` calls it:

- Run the vector search (keeps real similarity for `topScore`) and a text search (no
  embedding cost), then fuse with the exported `hybridRank`. Don't use `"hybrid"` mode
  directly: its position-based scores break `topScore`.
- Pass the raw text to the mirror path's search; it only receives a vector today.
- For variety, `rag.search` doesn't return embeddings, so exact MMR would need
  re-embedding. Cheaper proxies: at most one result per `primaryEmotion` or per week, or
  overlap of the "their words" and theme tags. Fetch about 10, keep 3.
- Keep our choice not to gate weak matches. Private Mind drops them; our articulator
  wants them flagged instead (see the comment in `episodicSearch.ts`).

What doesn't change: deletion (keyword text lives on the same chunks the purge helpers
delete), crisis privacy (metadata-only entries have only the metadata line to match) and
the client contract (backend only).

EverOS 1.8 later showed a better way to score the fused list: see
[everos.md](everos.md#search).
