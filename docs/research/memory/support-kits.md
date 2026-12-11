# Support kits and memory

Written 2026-12-11. What support kits need from memory, and what memory must make room
for from the start so that kits plug in later without reshaping it. Overview:
[README.md](README.md).

## Decision: memory first

The founders decided (2026-12-11) to **build the memory infrastructure fully before
support kits**. Kits don't need all of it to start; a first version (make, share,
install, use as cards) could run without smart memory. But the part that makes a kit
worth having, **Xolace knowing when to offer it**, is a memory problem, and we would
rather settle that foundation once than build kits on a memory that is about to change.

Because memory comes first, whoever builds it must know what kits will ask of it. That
is the rest of this page.

## What a support kit is

The full idea is in [sample-apps-claude.md](../sample-apps-claude.md#support-kits) and
[Kit Commons](../sample-apps-claude.md#kit-commons). In short:

- A kit is a bundle of "what helps me" with stress, exams, a breakup, sleep: a Sit
  pattern, a sound, a Lantern read, a ritual, plain items like "call someone".
- Anyone can make one and share it. Others **install** it and get their own copy, which
  they can change; creator updates are opt-in, never silent.
- Kits live in a free Commons, browsed by need, ranked by **fit to the person**, not by
  installs. Creators see "helped 380 people", counted from follow-up answers of
  "lighter" after someone used the kit.
- Three tiers: Xolace's own, vetted partners (therapists, NGOs, campus counselling), and
  community kits, each safety-checked before it's published.
- Xolace items in a kit use the [Teach Xolace your thing](../sample-apps-claude.md#teach-xolace-your-thing)
  format: **when to use it, the steps, how to tell it worked**.

## What kits need from memory

1. **To know when.** A kit item's "when to use it" has to be findable by the same search
   that finds memories, so the current session (or a dated event: the night before an
   exam, Sunday evening) can surface the right tool.
2. **To learn what works for this person.** A follow-up answer of "lighter" after using
   an item should raise its weight for that person; items that never help should fade.
   This is the importance loop we already have (`episodicImportance.ts`), applied to
   tools.
3. **To count "helped" without exposing anyone.** The same outcome signal, counted
   across people, gives creators their number and the Commons its fit ranking.
4. **To remove cleanly.** Uninstalling a kit, or deleting an account, must remove
   everything the kit added, under the same wipe-parity rule as sessions.

## Build into memory items from day one

These go into the memory item design in step 3 of the [suggested order](README.md#suggested-order),
even though nothing uses them until kits arrive.

### 1. A `tool` type

Memory item types become: fact, preference, upcoming event, person, **tool**. A tool item
holds the "when to use it" text (what gets embedded and searched), the steps, and how to
tell it worked.

**Why now:** tools then flow through the same extraction, search, importance and deletion
paths as every other item. Xolace can also notice tools on its own before kits exist
("you said the walk helped") as *suggested* tool items, so the type earns its place
early.

### 2. A source that isn't always a session

Every item records where it came from, as a union rather than a required `sessionId`:

| Source | Example |
|---|---|
| `session` | Extracted from a session or a talk |
| `kit` | Added by installing a kit: the install, the kit and its version |
| `user` | Stated directly: a correction, "remember that I…", a tool the person adds |

**Why now:** adding an optional field later is allowed by our store-gap rule, so this is
not about the schema validator. It's about everything built on top. If items assume
"source = session", then indexes, purge helpers, wipe-parity tests, the profile builder
and the "you told me" evidence all assume it too, and kits would mean revisiting each of
them. With the union in place from the start, uninstalling a kit is one purge by install
id, and every deletion job already knows the shape.

### 3. Room for outcomes

An item's importance is already per person. Also keep a record of **outcome events**: a
follow-up answer linked to the tool item that was used before it. Without that link,
"lighter" can't be credited to a tool, for this person or across a kit.

## How they join later

1. Installing a kit writes its Xolace items as `tool` items with `source: kit`, status
   *confirmed* (the person chose them). Plain items stay as cards.
2. Search returns tool items alongside memories; the mirror, Talk and follow-ups can
   offer one in the moment. Dated items add timing.
3. Outcome events adjust weights for the person, and aggregate anonymously into "helped".
4. Uninstalling purges by install id; a creator update arrives as a new kit version the
   person can accept.

## Rules to keep

- **Never in a crisis.** No kit item is offered while the safeguard is engaged, and safety
  rules always outrank a kit.
- **Installing is private.** Which kits someone installed shows what they're going through.
  It is personal data: never shown on a public surface, never shared with the creator
  beyond the anonymous count.
- **A kit never writes facts about the person.** It adds tools, never items like "the
  person has exam anxiety".

## Open questions

- Should a person's edits to their copy (dropping a step) be a version of the tool item,
  or a separate override?
- What happens to installed copies when a kit is taken down for safety: removed, or kept
  with a notice?
- How does "helped" stay honest when people use more than one tool before answering?
