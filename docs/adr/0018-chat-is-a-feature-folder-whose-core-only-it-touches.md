---
status: accepted
---

# Chat is a feature folder whose core only it touches

In-house chat lives in a `convex/chat/` feature folder with its tables in `chat/tables.ts`, not in a local Convex component. A component would give chat a wall the platform enforces and hide its tables from the app schema. But almost every chat operation needs app data in the same transaction (profiles, blocks, restrictions, escalation, preferences, the push component), and inside a component `ctx.auth` is unavailable, ids from app tables become plain strings, and the migration and dashboard tooling for component tables is undocumented. The per-feature `tables.ts` already keeps the schema tidy, and nothing outside this one backend would reuse a chat component. So we keep the folder and build the wall ourselves: the **conversation core** is plain helper functions in `chat/core/`, the only code that reads or writes `chat_*` tables, and a boundary test enforces that.

Decided in [Backend shape: chat folder or component](https://github.com/xolace-official/xolace/issues/1269).

## The rules

**The core (`chat/core/`)**
- Plain functions that take `ctx` and ids, not registered Convex functions, so a send stays one transaction with full `v.id` typing.
- The only files that read or write `chat_*` tables. It imports only `lib/` and `_generated`, never moderation, a kind or another feature, and touches no table outside `chat_*`.
- Calls run one way: an entry function checks auth, then policy, then calls the core. The core never calls back into policy.
- A boundary test, modelled on `memory/boundary.test.ts`, enforces this with a named allow-list. The Stream-era `chat_moderation_events` in `xolacers/tables.ts` is on that list until Stream is deleted; new tables never reuse its name.

**What the core holds**
- The timeline, membership, per-person state, read position, unread counts and mute.
- Reactions, and cards in general: type, payload, and whether one member or everyone sees it.
- A message's states (pending, released, blocked), the fallback release, and the moderation lock beside the lifecycle status.
- The block record and the read filter it applies.
- The name shown on each member row, as an opaque value the core never interprets.
- The author union `member | facilitator | xolace`. The core never calls a model.

**What policy holds, outside the core**
- `chat/moderation/`: the checks of ADR 0017, reports, evidence snapshots, restrictions, strikes and bans. `/chat-reports` reads them through `convex/admin/*`.
- Crisis: escalates through `escalation/` with source `chat` and places its card through the core.
- Push: runs on release and reads mute from the core and preferences from the app.
- AI: the safety classifier is part of moderation. The facilitator (v2) writes through the core as the `facilitator` author.

**Kinds are their own feature folders**
- `xolacers/` keeps the whole Xolacer chat: request, accept, rest, pick back up, end, rating, the camper tag it writes as the name shown, and what a block does to the chat.
- Announcements have no lifecycle and one caller, staff, so they have no folder: they are read through `api.chat.*` and published by `admin/announcements.ts`, on `core/announcements.ts`. `huddles/` comes in v2.
- Kinds call the core's helpers and never touch `chat_*` tables.

**Public functions**
- What works the same in every conversation is `api.chat.*`: send, edit, delete, react, mark read, mute, archive, the thread page, the inbox and the composer state.
- A kind's lifecycle is under its folder: `api.xolacers.*` for request, accept, rest, pick back up, end, rate and block.
- The Stream-era functions stay as they are for old builds; the new API is added beside them.

## Considered options

- **A local `components/chat` component.** Its wall is real, and clients can't call it directly. It costs `ctx.auth`, `v.id` typing across the boundary, direct reads of blocks, profiles and escalation in one query, and known tooling. It would also need wrappers for every client and admin read. Revisit only if Convex documents migrations for component tables and the core has stopped changing.
- **A folder with no core inside it.** Simpler at first, but nothing would stop moderation, a kind or another feature from writing chat tables directly, and many agents edit this backend at once.
- **Kinds inside `chat/`.** A Xolacer chat's request, decline and cooldown come before any conversation exists (ADR 0015) and must stay in `xolacers/` for old builds, so the Xolacer chat flow would split across two folders.

## Consequences

- ADR 0015's "the core owns blocks and moderation hooks" means the block record and the pending, released and blocked states. What a block does to a Xolacer chat, and the moderation decisions, sit outside the core.
- The exact set of `chat_*` tables is left to the build plan.
