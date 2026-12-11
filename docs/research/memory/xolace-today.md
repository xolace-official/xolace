# Xolace memory today

Read from `packages/backend/convex` at `c54d2d65` (`dev`), 2026-12-08 to 2026-12-11. All claims
**[V]** unless tagged. Overview and proposals: [README.md](README.md).

## What is stored

**Episodic memory, one entry per session** (`episodicMemory.ts`). Each kept, classified
session is embedded into the RAG store under the person's namespace
(`emotionalProfileId`), keyed by `sessionId`. The text is one combined document:

1. the person's raw text;
2. the mirror text;
3. the distilled text, when it exists;
4. a metadata line: emotion, granular label, intensity, themes, "their words", temporal
   orientation.

Embeddings are OpenAI `text-embedding-3-small`, 1536 dimensions (`rag.ts`).

Privacy rules built into ingestion:

- **Burned sessions** (`kept === false`) are never embedded.
- **Crisis sessions** (and a talk at an elevated level) embed the metadata line only, no
  words (`keepsWordsPrivate`).
- **Personal memory switched off** also means metadata only. Replies to daily quotes are
  not embedded at all when it's off, and turning it off purges the ones already embedded
  (`purgeAllRepliesForProfile`).
- **Wipe parity:** the purge helpers run inside the same jobs that delete sessions
  (`jobs/dataRetention.ts`, `jobs/dataWipe.ts`, `jobs/accountDeletion*`), and
  `lib/sessionCascade.test.ts` asserts every key class has a purge call site.

**Daily quote replies** are a second key class in the same namespace, keyed
`reply:<quoteId>` and tagged `status: "reply"` (ADR 0007). The mirror's search filters
them out; the semantic-profile agent's search sees them.

**Learned importance** (`episodicImportance.ts`): each memory has a weight from 0.2 to 1,
default 1, replies seeded at 0.7. When a person confirms or rejects a mirror,
`applyMemoryFeedback` nudges the weights of the memories that informed it and re-embeds
them, because `@convex-dev/rag` has no in-place importance setter.

**The semantic profile** (`semantic_profiles` in `schema.ts`): versioned prose sections
written by the Reflection Agent:

- `recurringThemes`: what this person keeps carrying;
- `trajectory`: where things have been heading lately;
- `emotionalSignatures`: e.g. "anger usually masks fear";
- `calibration`: what lands, written by the tone loop.

Each version records which writer produced it (`writerVersion`).

**Writers** (`ai/reflectionAgent/`):

- a **light pass** after each completed session: one Haiku call that refreshes
  `trajectory` (`trigger.ts`);
- a **consolidation pass** when an activity gate opens: a durable Sonnet tool-use loop,
  at most 12 iterations, that reads evidence through tools and commits one new profile
  version (`consolidation.ts`).

## How it is read

**Always in context** (`ai/context.ts`, `buildSessionContext`): the current semantic
profile, rendered whole and never vector-searched, plus recent metadata, recent sessions
and preferences. This is already the "profile rides along with every prompt" pattern
Supermemory argues for.

**Searched per turn** (`ai/helpers/episodicSearch.ts`, `searchEpisodicMemory`):

- vector search only, in the person's namespace, filtered to `status: "n/a"` so replies
  never reach the mirror;
- fetches `4 + excluded` results (at most 50), drops the current session and anything
  already surfaced in this talk, keeps the **top 3**;
- reports `topScore`, the best raw similarity among the kept results, so the articulator
  can tell "memory connected" from "nearest but distant". There is deliberately no
  score threshold: weak memories still reach the articulator, flagged.

Callers: the mirror's first pass and refinements (`ai/process.ts`, `ai/clarify.ts`, which
pass a precomputed embedding), and talk recall (`talk/remember.ts`, which passes text).

## Where it falls short [U]

- **Topic dilution.** One embedding for a long combined document mostly encodes its main
  topic. A line about something else is hard to find later.
- **Meaning-only search** misses names, specific events and rare words, which carry a lot
  of weight in a journal.
- **Near-duplicates.** People return to the same feeling. The three nearest memories are
  often three versions of one heavy day, which gives the articulator redundant context.
- **A feedback loop on a narrow set.** Importance feedback boosts whatever was matched; if
  matches cluster, the same cluster keeps being boosted.
- **No unit smaller than a session.** A person can't confirm, correct or forget one fact.
- **A prose profile.** No line carries evidence, so stated and inferred claims look the
  same and can't be removed one by one.
- **No dates ahead, no expiry.** `temporalContext` labels a session future-focused but
  doesn't record what is coming or when; nothing expires.

## What our RAG package can already do

`@convex-dev/rag` 0.7.8 (installed; `package.json` asks for `^0.7.6`) supports
`searchType: "vector" | "text" | "hybrid"` with `textWeight` and `vectorWeight`, and exports
`hybridRank` (reciprocal rank fusion). Every chunk has a full-text index
(`searchableText`) that respects namespace and filters, and `rag.add` fills it from the
chunk text by default.

Two limits matter:

- **Hybrid mode returns position-based scores** (1.0 for the top result, then
  decreasing), not similarity, which would break `topScore`.
- **Text and hybrid modes need a string query.** The mirror path passes a precomputed
  vector today, though the raw text is available beside it.

Running the vector and text searches separately and fusing them with `hybridRank` avoids
both. Details: [private-mind.md](private-mind.md).
