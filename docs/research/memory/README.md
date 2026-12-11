# Memory: what three outside systems teach us

Researched 2026-12-08 to 2026-12-11. This is research to inform a decision, not a plan.
Nothing here is built. One decision is made: memory comes before support kits
([support-kits.md](support-kits.md)). Tags: **[V]** checked in the code this session,
**[D]** taken from a project's own docs (not verified in code), **[U]** our inference.

We looked at how three outside projects handle AI memory, and compared them with what
Xolace does today:

| File | What it covers |
|---|---|
| [xolace-today.md](xolace-today.md) | How Xolace's memory works now: what is stored, how it is searched, what it costs |
| [private-mind.md](private-mind.md) | Private Mind's hybrid search with diversity, and how far our RAG package already supports it |
| [everos.md](everos.md) | EverOS 1.6 and 1.8: atomic facts, a quote-backed profile, reflection, deletion guarantees |
| [supermemory.md](supermemory.md) | Supermemory: versioned memories, expiry, an inference review queue, a bounded profile |
| [support-kits.md](support-kits.md) | Why memory comes before support kits, and what memory items must make room for so kits plug in later |

Paths to sample code are relative to `sample apps/` next to this repo, except EverOS
1.8.0, which was a separate, newer download of the same repo.

## TL;DR

Xolace's memory is already sound in shape: an always-on narrative profile, one
searchable memory per session, strong privacy rules (crisis text is never embedded,
deletion reaches every embedding) and a feedback loop that learns which memories help.
Its weak points are in the middle:

1. **One embedding per session dilutes specific topics.** A vent that is mostly about
   work, with one line about mum, is hard to find later by "mum".
2. **Search is meaning-only and returns near-duplicates.** Names and rare words are
   missed, and the top 3 are often three versions of the same heavy day.
3. **There is nothing between a session and the profile.** No small, individually
   correctable facts, so a person can't confirm, correct or forget one thing.
4. **The profile is prose.** No item has evidence, so "you told me" and "my guess" can't
   be told apart, and nothing can be removed on its own.
5. **Nothing knows about dates ahead**, and nothing ever expires.

All three projects converge on the same answer: a layer of small **memory items**
between sessions and the profile, searched by keyword and meaning together, with a
profile built from items that each carry evidence.

## Proposed shape

| Layer | Holds | Idea from |
|---|---|---|
| **Sources** | Sessions and turns, as today | Xolace |
| **Episodes** | The per-session memory and a summary, as today | Xolace, EverOS |
| **Memory items** (new) | One sentence each: a fact, preference, upcoming event, person or tool (a support-kit item). Each has a type, its source (a session, a kit install or the person directly), a quote, stated or inferred, a version chain, `isLatest`, an expiry date, a status (suggested, confirmed, declined) and an importance weight | EverOS, Supermemory |
| **Profile** | Static and recent facts, sorted into Xolace buckets, as items with evidence. Summarised when a bucket grows. Keeps a "do not record" list and a "waiting for a second sighting" list | EverOS 1.8, Supermemory |
| **Patterns** | The compounding insights we already have, linked to their evidence | Xolace, Private Mind |

**Reading:** the profile is always in context and never searched. Search runs only when a
turn needs it: keyword, episode and item lanes, fused by rank, scored 0 to 1, then
picked for variety.

**Writing:** the per-session memory is written at once, because the mirror needs it.
Items and profile updates are batched off the critical path. Long Talk sessions process
only their new turns.

**Lifecycle:** items expire, corrections replace with history, "forget X" previews what
it will remove, and every deletion path has a test that proves nothing derived survives.

**Measurement:** a memory eval set of synthetic histories, scored on accuracy, latency and
context tokens side by side.

## Where the scale comes from [U]

None of this needs new infrastructure; Convex and `@convex-dev/rag` carry it. The gains
come from design:

- Most turns read one small precomputed profile and run no search.
- The profile can't grow without limit, because large buckets are summarised.
- Memory can't grow without limit, because items expire, corrections replace stale facts
  and duplicates are dropped.
- Model calls are fewer and cheaper: background work is batched and long sessions process
  only what is new.
- Each token of context is worth more: small items, hybrid search, a calibrated score and
  diversity put better memories into a shorter prompt.

## Suggested order

1. **A memory eval set.** Without it, none of the rest can be shown to help.
2. **Hybrid search with diversity** in `ai/helpers/episodicSearch.ts`, ranked the way
   EverOS 1.8 does it. Backend only; no client contract change.
3. **Memory items** extracted once per session, searched by best-matching item. This also
   unlocks memory cards the person can approve. Build in the `tool` type, a source that
   isn't always a session, and outcome events from day one, so support kits plug in
   without reshaping memory ([support-kits.md](support-kits.md#build-into-memory-items-from-day-one)).
4. **Profile as items**, with EverOS 1.8's rules: a quote for every item, a second
   sighting before a pattern, a "do not record" list.
5. **Upcoming events with dates**, feeding follow-ups and outreach, expiring afterwards.

**Then support kits.** The founders chose to finish the memory infrastructure first
(2026-12-11). Kits then install as `tool` items, get offered at the right moment by the
same search, and learn from follow-up answers what helps each person.

## Open questions

- **Merging memories (EverOS reflection).** Lossy, rewrites a person's words, and in
  EverOS a merged story survives deletion of its source session, which breaks our
  wipe-parity rule. Only worth it with a delete-the-closure rule.
- **"Forget" should mean deletion.** Supermemory soft-deletes. When someone in a
  mental-health app says "forget that", the content should go.
- **Corrections apply to facts, not feelings.** "It was my brother, not my dad" replaces a
  fact. Two sad Sundays don't contradict each other.
- **What may never become an item:** crisis details, details that identify third
  parties, ID and account numbers. This needs an explicit extraction policy.
- **Older sessions and keyword search.** Chunks stored before our RAG package saved
  keyword text may need the existing backfill to become keyword-searchable.
