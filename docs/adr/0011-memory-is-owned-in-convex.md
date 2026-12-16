---
status: accepted
---

# Memory is built and kept in Convex, not bought from a memory vendor

Xolace's **memory** (episodes, memory items, the memory profile, insights) holds people's most sensitive words. Hosted memory engines (Supermemory, Mem0, Zep and the like) would send those words to a third party, outside our consent rules, our crisis privacy and the wipe-parity tests that prove a deletion reaches every derived row. So memory is built on what we already run: Convex tables, `@convex-dev/rag` for vector and keyword search, and Convex components for background work (Batch Worker, Workpool, Workflow, Migrations, Action Cache). Outside systems (EverOS, Supermemory, Private Mind; `docs/research/memory/`) are a source of design ideas only. We revisit this only if the memory eval set shows a quality wall our own stack cannot pass.

Decided in [Memory v2](https://github.com/xolace-official/xolace/issues/1073), from the research in `docs/research/memory/`.

## Considered options

- **A hosted memory API.** Faster to start, with extraction, versioning and a profile included. But deletion and "forget" would rest on a vendor's promise rather than our tests, crisis sessions would still leave the building, and the most personal data in the product would be locked into a vendor's model.
- **Community Convex memory components** (an EverOS port, a Supermemory wrapper). Unreviewed, and the Supermemory one calls the vendor anyway.

## Consequences

- Extraction, hybrid search, versioning and expiry are ours to build and to measure, which is why the memory eval set comes first.
- Model and embedding spend is ours to track: a small per-user cost ledger, shaped after the AI Budget component so a later move to the Convex AI Gateway is a swap, not a redesign.
