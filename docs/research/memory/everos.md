# EverOS: atomic facts, a quote-backed profile, deletion guarantees

Sources: EverOS 1.6.0 (`sample apps/EverOS-main`) and a newer download of 1.8.0 plus
unreleased changes (`CHANGELOG.md` up to `[Unreleased]`). An open-source, local-first
memory engine in Python. Read 2026-12-09 and 2026-12-10. Overview: [README.md](README.md).

## Architecture

- **Markdown is the truth, everything else is a projection** (`docs/memory-lifecycle.md`,
  invariant I2). Memory files are Markdown on disk; SQLite holds state; LanceDB holds the
  vector and BM25 indexes and can be rebuilt from the Markdown. [D]
- **Units of memory** (`src/everos/memory/models.py`) [V]:
  - **memcell**: a slice of conversation, each message in exactly one (I1);
  - **episode**: the story of a memcell or session;
  - **atomic fact**: one sentence, linked to its parent episode;
  - **profile items**: traits and preferences, each with evidence;
  - **clusters**: groups of related episodes.
- **Reflection** (`docs/reflection.md`): a weekly job that merges related episodes and
  soft-archives the originals with `deprecated_by`, only after their facts have been
  extracted again. [D]

## What changed from 1.6 to 1.8 [V]

- **Foresight removed.** Its predictions of future events were off by default from 1.2.3
  and are gone in 1.8.
- **Search became three lanes** (below).
- **The profile got strict.** Built from episodes. Every item needs a quote grounded in an
  episode; a pattern waits in `pending` until it is seen a second time; no new implicit
  traits are inferred; a `do_not_record` list holds what the user withdrew, so it is
  never written again; 12+ digit IDs are dropped.
- **Facts extracted once per memcell**, not again on every pass.
- **Summaries moved offline**, off the write path.
- **A raw input log** (`.input_log/`) records what came in, and a **purge** covers it.
- **`docs/memory-lifecycle.md`** lists five invariants, each pinned to named tests.

## Search

From the docstring of `src/everos/memory/search/hierarchy.py` [V]:

- three lanes: BM25 over episodes, dense recall over episode vectors, and an atomic-fact
  lane where an episode scores by its best-matching fact (`recall/maxsim.py`);
- **L1** fuses BM25 and dense by RRF; **L3** fuses L1 with the fact lane and cuts to
  `top_k` episodes;
- **L4** gives each kept episode one score, a logistic regression over (cosine, BM25)
  calibrated to 0 to 1. The cosine is the better of the episode's own and its best
  fact's; when the fact wins, it is attached to the episode;
- `top_k` counts episodes, and each carries at most one fact, so no episode crowds the
  result with its own facts. `min_score` filters on the calibrated score.

**Why this suits us:** best-matching fact recall fixes topic dilution (the line about mum
finds its session), and the calibrated score replaces raw cosine as `topScore` with
something that means the same across queries. The weights would need fitting on our own
eval set. [U]

## Deletion

Invariant I3, "deletion removes the closure, everywhere": a session deletion removes its
memcells, episodes, facts and cluster membership; a by-id deletion also removes what was
merged into the episode; a purge covers every store, the input log included. Pinned by
`tests/unit/test_service/test_delete_session.py`, `test_purge/` and a property test. [V]

The gap that matters to us: deleting a merged episode by id takes its sources with it,
but deleting one of its source sessions keeps the merged episode (`docs/reflection.md`,
"Soft-archive, never delete"). EverOS treats that as by design; our wipe-parity rule
can't accept it, so merging would need a delete-the-closure rule before we copy it. [V]

## Benchmarks

EverOS ships evaluation runners for LoCoMo and LongMemEval. [D] The point for us is the
habit, not the benchmark: their changes are argued with numbers.

## What to borrow, in order [U]

1. **Atomic facts with parent links**, searched by best match. Unlocks approvable memory
   cards and precise correction.
2. **The three-lane ranking with a calibrated score.**
3. **The 1.8 profile rules:** a quote for every item, a second sighting before a pattern,
   `do_not_record`, no stored ID numbers. This maps onto "you told me" vs "my guess" and
   "correct memory by talking" (`sample-apps-claude-code.md`, S54 and S55).
4. **Lifecycle invariants pinned by tests**, extending what `lib/sessionCascade.test.ts`
   already does.

**Not yet:** reflection merging (lossy, rewrites a person's words, breaks wipe parity), and
"latest state wins" as a rule for feelings.
