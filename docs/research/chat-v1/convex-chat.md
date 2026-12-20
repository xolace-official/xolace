# convex-chat: adopt, fork or borrow?

Researched 2026-12-20 for [#1257](https://github.com/xolace-official/xolace/issues/1257) on the Chat v1 map ([#1256](https://github.com/xolace-official/xolace/issues/1256)). Compares the `convex-chat` component with the sketch in [`../in-house-chat.md`](../in-house-chat.md) ("Candidate tables", "The send path", "Unread and the badge", "Chat as a local Convex component, or a domain folder?").

Source read: `sample apps/convex-chat-main` (paths below are relative to it), which matches npm `convex-chat@0.1.0`, the `latest` tag. Tags: **[V]** checked on a primary source this session (the component's code, its docs, npm, the GitHub API, Convex docs, this repo), **[I]** my inference from that code, **[U]** unverified. Line numbers are from the local copy.

Vocabulary follows the map: a **Xolacer chat** is seeker ↔ Xolacer 1:1 (the sketch's `xolacer_dm`); an **announcement** is the Xolace channel (the sketch's `broadcast`); a **huddle** is a small group (the sketch's `circle`). `GLOSSARY.md` does not define these terms yet [V].

## Answer

**Borrow. Don't adopt it, and don't fork it.**

- **Adopting fails on day one.** v1 needs things the component can't do through its API, and Xolace can't add them without changing the component:
  - writing a crisis card or any system message;
  - holding a message until the classifier clears it;
  - letting a moderator hide a message;
  - offering Xolace's seven reactions (its reaction list is hard-coded emoji).
- **Forking costs more than the domain folder.** We would rewrite most of `messages.ts` and the schema to add the above, then keep the component boundary's costs: string ids instead of `v.id`, no reads of blocks or profiles, and no documented way to migrate component tables. `in-house-chat.md` already leans against a component for v1 for exactly those costs.
- **It is good code.** Several of its patterns are better than our sketch: read-through-a-sequence, idempotency conflicts, revisions, parts with fallback text, and the access projection. Copy those into `convex/chat/`.

It is not unsafe or sloppy. It is a reusable human-chat core that deliberately leaves moderation, blocking, AI senders and system messages to the host ([roadmap](#maturity)). Those are the parts Xolace chat is built around.

## Maturity

| Signal | Value |
|---|---|
| Version | `0.1.0` stable, 2026-09-02 (`CHANGELOG.md`). Path: `0.0.1` → `0.1.0-alpha.0` (2026-08-08) → `rc.1` → `rc.2` → `0.1.0`. No release since [V] (npm) |
| Activity | Repo created 2026-08-07. The only commits since the release are docs and a repo transfer to `clipinfit` (2026-12-19) [V] (GitHub API) |
| People | One contributor (21 commits), 2 stars, 0 forks, 0 open issues [V] (GitHub API) |
| Use | 204 npm downloads, 2026-11-20 to 2026-12-19 [V] (npm downloads API) |
| Stability promise | Pre-1.0: "versions below `1.0.0` may include documented breaking changes in a minor release" (`UPGRADING.md`) [V] |
| Quality | Arg and return validators everywhere. Authorization, concurrency, idempotency, pagination and limit tests (`src/component/*.test.ts`). A written security review (`SECURITY_REVIEW.md`), a frozen contract (`apps/web/content/docs/reference/supported-contract.mdx`) and an API snapshot [V] |
| Publisher | CLIPIN, which also publishes `@clipin/convex-credits`. Xolace already runs that at `1.0.1` (`packages/backend/package.json:58`, `convex/convex.config.ts`) [V] |

**`in-house-chat.md` is out of date here.** It quotes "early alpha … API and data model may change" (lines 376, 860). The component is now a tested `0.1.0`, but it still has one maintainer and almost no users. The sketch's advice still holds: "don't depend on them for a safety-critical surface".

The roadmap itself lists what isn't built yet (`apps/web/content/docs/reference/roadmap.mdx`) [V]:

- membership lifecycle: invite, leave, remove, roles;
- archive and delete;
- sending data and system parts;
- notification events;
- per-chat mute;
- admin deletion and moderation hooks;
- blocking hooks;
- retention.

It says "blocking policy, moderation decisions, push delivery" stay in the host, and lists bots and AI agents as "deliberately outside this sequence".

## Area by area

### Data model

**What it has.** Four tables (`packages/convex-chat/src/component/schema.ts`) [V]:

- **`conversations`:** `scopeId`, `kind` (`direct | group`), `externalKey`, `state` (`active | archived | deleting`), `nextSequence`, `lastUnreadOrdinal`, the last-message denormals and `revision`.
- **`memberships`:** `subjectId`, `role`, `state` (`invited | active | left | removed`), `access` (`read_write | read_only | none`), `historyStartsAtSequence`, delivered and read watermarks, `manualUnreadFromSequence`, `inboxUpdatedAt` and `revision`.
- **`messages`:** `sequence`, an optional `unreadOrdinal`, an optional `authorSubjectId`, `clientMessageId`, `parts[]`, `quoteSnapshot`, `status` (`published | redacted`), `revision`, and edit and redaction stamps.
- **`messageReactions`:** one row per (message, subject).

Message content is a union of parts (`validators.ts:41-68`): `text`, `data` (`dataType`, `schemaVersion`, `data: v.any()`, `fallbackText`), `system` (`eventType`, `schemaVersion`, `data`, `fallbackText`) and `attachment` (a storage descriptor plus `fallbackText`).

**Better than the sketch:**

- **Parts with their own fallback text.** The sketch renders any unknown `kind` as a generic "Update Xolace to see this" bubble. With `fallbackText` on every non-text part, an old build shows real words instead.
  - For a crisis card, the fallback can carry the helpline line itself, so a client that can't draw the card still shows the help [I].
  - `schemaVersion` per part lets a card's payload change shape without a new kind. This suits the store-gap rule better than `kind` + `payload: v.any()`.
- **`revision` on conversations, members and messages.** Edits, deletes and access changes all take an `expectedRevision`. The sketch has nothing like it.
- **`unreadOrdinal` separate from `sequence`.** Ordering and unread counting are two counters. That is the sketch's `lastSeq` / `countedMessages` split, put on the message itself (see [Read state](#read-state-and-unread)).
- **`quoteSnapshot` records `sourceRevision`.** The reply view also reports `sourceDeleted`, and hides the quote's text when the source sits before the viewer's history start (`messages.ts:625-645`). The sketch's `replyTo.snapshot` is a bare string.
- **No names or avatars stored.** Subjects are opaque strings, so per-pair camper tags are resolved by the host when it renders. That is the identity-leak fix the sketch wants (`in-house-chat.md` "Identity leakage").

**Worse than the sketch, or missing:**

- **No visibility state.** `status` is `published | redacted` only. There is no `held` and no moderator-`hidden`.
- **No author kind.** `authorSubjectId` is an optional string. An AI facilitator or Xolace speaking has to be a fake member subject, which is the Stream `XOLACE_SYSTEM_USER_ID` hack the sketch exists to avoid (`in-house-chat.md` "The AI participant").
- **No `deletedBy`.** `redactedBySubjectId` exists, but only the author can redact.
- **No per-member hide or archive.** Today `xolacer_conversations` has `archivedByUserAt` / `archivedByXolacerAt` and `deletedByUser` / `deletedByXolacer` (`packages/backend/convex/xolacers/tables.ts:51-64`) [V]. The component has nothing that maps to them.
- **No edit history.** An edit overwrites the text part. The sketch keeps `message_revisions` as moderation evidence.

### The send path

**What it does.** `insertMessage` (`messages.ts:428-544`) [V]:

1. Validates `clientMessageId`.
2. Calls `requireMembership(write: true)`, which requires an active membership with `read_write` access (`model.ts:30-70`).
3. Requires `conversation.state === "active"`.
4. **Idempotency.** Looks up `(conversationId, authorSubjectId, clientMessageId)`. If found and the parts and reply target match, it returns the existing message. If they differ, it throws `IDEMPOTENCY_CONFLICT` (`:449-477`).
5. Snapshots the reply target.
6. Allocates `sequence = nextSequence` and `unreadOrdinal = lastUnreadOrdinal + 1`.
7. Inserts the message and patches the conversation.
8. **Patches every active membership** with `inboxUpdatedAt`, and the sender's row with delivered and read set to the new message (`:515-535`).

Only `sendText` and `sendAttachment` exist. There is no function that writes a `data` or `system` part.

**Better than the sketch:**

- **The idempotency key includes the author,** and a reused id with different content is an error, not a silent no-op. The sketch's step 2 returns the existing id whatever the payload. Take both.
- **Every invariant has a concurrency test:** unique ordered sequences under concurrent sends, and one commit for concurrent retries (`invariants.test.ts:41-77`).

**Worse than the sketch, or fights Xolace:**

- **Each send writes one document per member.** With 2 members that is fine. In a 12-person huddle, every send rewrites 12 rows. That re-runs every member's inbox query, and it conflicts (Convex OCC) with any member's `markReadThrough` on their own row at the same moment [I].
  - The sketch writes only the message, the conversation and the sender's row.
  - Keep the sketch's shape. Sort the inbox from the conversation's `lastMessageAt`: inbox caps are 8 open chats per Xolacer and 3 per seeker, so it's small.
- **No hook for policy before the write.** Blocks, rate limit, the contact-leak regex and the held decision would all run in the host wrapper. That part is fine, because component calls are sub-transactions of the host mutation ([Convex: Understanding components](https://docs.convex.dev/components/understanding)). But the outcome "write it as `held`" has nowhere to go in the component.
- **No side effects.** Push and moderation scheduling are the host's job. The roadmap's "notification event hooks" don't exist yet. A host wrapper can schedule them after the call, which is the sketch's step 7 anyway.

### Read state and unread

**What it does** [V]:

- **Unread for a conversation** is `conversation.lastUnreadOrdinal − membership.lastReadUnreadOrdinal` (`conversations.ts:203-206`).
- **`markReadThrough(sequence)`** (`messages.ts:383-426`):
  - clamps the sequence to the conversation's last one;
  - takes the max with the current watermark, so read state never moves backwards;
  - reads the newest message at or before that sequence and adopts its `unreadOrdinal`;
  - also advances the delivered watermark.
- **Reading a page acknowledges nothing.** Only the explicit mutation does.
- **Monotonicity under concurrent acks is tested** (`invariants.test.ts:103`).

**Better than the sketch:**

- **Mark read by the position the viewer saw.** The sketch's mark-read "sets `readCount` to `countedMessages`". If a message lands between the screen rendering and the mutation running, that marks an unseen message read.
  - `markReadThrough(sequence)` can only mark what was on screen.
  - It also derives the count from the position, so the sketch's two fields, `readCount` and `lastReadSeq`, can't drift apart.
  - **Adopt this.**
- **Read implies delivered.** There is a delivered watermark (`lastDeliveredSequence`), ready for "delivered" ticks later at no extra cost.
- **Manual unread is modelled.** `manualUnreadFromSequence` is the sketch's missing "mark unread" flag (cross-cutting pattern 2 in `in-house-chat.md`). The component doesn't expose it yet.

**A flaw to fix if we borrow it.** `unreadOrdinal` is optional, so that uncounted messages can be stored. But `markReadThrough` uses `message?.unreadOrdinal ?? membership.lastReadUnreadOrdinal` from the **newest** message at or before the sequence [V].

- If that newest message is uncounted (a crisis card, a "joined" event), the watermark doesn't advance past the counted messages before it. Unread then stays stuck above zero [I].
- Today it can't happen, because every send gets an ordinal.
- Our fix: store on **every** message the running counted total as of that message (counted messages add one; cards and events carry the previous total). Mark-read then reads one document and is always right.

**Missing:**

- No total across conversations for the tab badge. `conversations.list` returns per-conversation counts for up to 100 conversations.
- No notion of announcements. A single-writer feed read by every user doesn't fit a model with 100 members at most (`limits.ts:11`) and a membership row per reader.
- The sketch's `broadcast_reads` pointer stays our design.

### Pagination

**What it does.** `messages.list` takes an optional `beforeSequence` and a `limit` of up to 100, and runs `.withIndex("conversation_sequence").order("desc").take(limit)`, filtered to the viewer's `historyStartsAtSequence` (`messages.ts:103-150`) [V]. There is no Convex `.paginate()`.

The contract: pass a page's first sequence as `beforeSequence` and you get the next older page "without overlap when new messages arrive" (`supported-contract.mdx`). A test covers this (`invariants.test.ts:138`).

The inbox (`conversations.list`) does a `take` per access value, merges, then runs one `collect()` of members per conversation (`conversations.ts:153-214`). That is N+1, and capped at 100.

**Compared with the sketch:**

- **Cursor by sequence is a real option, not a shortcut.** A page with a fixed `beforeSequence` never shifts, unlike a Convex cursor that's bound to its exact query. It also avoids the components rule that "a query can only make one paginated call across all app and component `runQuery` calls" ([Convex: Authoring components](https://docs.convex.dev/components/authoring), re-checked today [V]).
- **The cost is the newest window.** A newest page with no `beforeSequence` slides forward as messages arrive. Its oldest rows drop out, and the client must stitch them back in (for example, re-anchor the newest page at a sequence once older pages are loaded) [I].
  - Neither example app loads older pages at all (no `beforeSequence` in `apps/example*`) [V]. That stitching is untested in a real client.
- **For v1, either works.** Our timeline lives in the app, not a component, so the sketch's `.paginate()` + `usePaginatedQuery` route is available. Pick when the thread UI ticket decides how the list virtualises. The useful idea to keep is "a page is anchored at a sequence".
- **Thread pages are plain sequence ranges.** Messages carry a dense `sequence`, so the offline cache (sketch "Offline") can reconcile pages by sequence range too.

### Auth boundary

**What it does.** Every component function takes `scopeId` + `subjectId` as plain strings. The host must derive them from `ctx.auth`, because a component has no `ctx.auth` ([Convex: Authoring components](https://docs.convex.dev/components/authoring) [V]).

- `exposeChatApi(component, { authenticate })` wraps each actor function as a host query or mutation that calls `authenticate(ctx)` first (`src/client/index.ts:30-208`). Its doc comment: "Never accept subjectId from an untrusted browser here."
- The component then re-checks membership on every call.
- A non-member, an inactive member and `access: none` all get the same `CHAT_NOT_FOUND`, so a conversation's existence never leaks (`model.ts:57-64`).
- `conversations.create` and `setMemberAccess` are "trusted system" functions that a host must not expose (`SECURITY_REVIEW.md`).

**Better than the sketch:**

- **The access projection fits Xolace's lifecycle.** `setMemberAccess` (`conversations.ts:250-315`) lets the host push its own policy down as `read_write | read_only | none`, guarded by `expectedRevision`, "so a stale lifecycle operation can't restore access after a newer change" (`supported-contract.mdx`). Each Xolacer-chat status has a mapping:

  | Xolacer-chat status | Access |
  |---|---|
  | `open` | `read_write` |
  | `resting` | `read_write`, or `read_only` if resting means "no new messages" |
  | `closed` (any reason, including `blocked`) | `read_only` |
  | deleted for one side | `none` for that side |

  The sketch's single `canPost: boolean` is coarser. Take the three-value access field and the revision guard.
- **Uniform not-found.** Copy the not-found-for-everything rule into the wrapper queries.
- **The wrapper shape matches the sketch's lean.** "The core takes profile ids as arguments and never calls `ctx.auth`; app wrappers do" (`in-house-chat.md`, component vs folder). It's a working example of that rule.

**Fights Xolace:** messages and summaries return raw subject ids (`authorSubjectId`, `memberSubjectIds`).

- If the subject is an `emotional_profiles` id, the client receives the counterpart's profile id.
- Xolace's wrappers must map ids to per-conversation aliases (camper tags) before returning anything.
- With `exposeChatApi` used as-is, they leak. Xolace couldn't use `exposeChatApi` unchanged.

### Typing and presence

The component installs its **own** `@convex-dev/presence` child (`convex.config.ts`).

- **Online:** one presence room **per subject** (`presence.ts:220-226`).
- **Typing:** one room **per conversation**, with heartbeats (`presence.ts:93-157`).

Xolace's `convex/presence.ts` uses one app-wide room. Its design note warns that rooms per purpose multiply heartbeats (cited in `in-house-chat.md` "Typing and presence"). Keep our room and the sketch's `typing` row.

## Where it fights Xolace's rules

| Rule | What the component does | Adopt | Fork |
|---|---|---|---|
| **Crisis cards and other cards** | Schema allows `data` / `system` parts. No function writes them, and every message counts as unread | Impossible | Add an internal "send parts" with uncounted messages |
| **Messages held until the classifier clears them** | `published \| redacted` only. Every message on a page is visible to every member | Only by keeping held messages outside the component and sending on release. The sender's own bubble would come from a second store, and `sequence` would reflect release time [I] | Add a visibility state and filter by viewer |
| **Blocks** | Per-conversation access only. No person-level block and no way to hide one member's messages from another | Works for Xolacer chats (block → `read_only` or `none`). Not for huddles: a blocked person's messages still appear and still count as unread | Add an author filter to pages and unread, which pulls app data (blocks) into every read |
| **Camper tags** (per pair) | Stores no names: good. Returns raw subject ids: the wrapper must alias them | Works with custom wrappers | Same |
| **Moderator hide, the admin review page** | Only the author may edit or delete (`messages.ts:169, 233`). "Admin deletion and moderation hooks" is roadmap | Impossible | Add a moderator redaction with `deletedBy` |
| **The AI facilitator** (huddles, v2) | No author kind. It would have to be a fake member | A fake member subject | Add an author union |
| **The seven curated reactions** | `ALLOWED_REACTIONS = ["👍","❤️","😂","😮","😢","🙏"]` hard-coded (`messages.ts:16`). Xolace's set is 🫂 ❤️ 🙏 🌱 🔥 😊 😂 (`apps/mobile/src/features/connect/reactions.ts`) [V]. One reaction per member matches our `enforceUniqueReaction` [V] | Impossible (🫂 🌱 🔥 😊 are rejected) | One-line change, but it's a fork |
| **Per-side archive and delete** | No per-member hide | Only by keeping the hide in the app and filtering the inbox | Add fields |
| **Account deletion** | No "purge this subject" function, though an `scope_author_createdAt` index exists | Impossible to purge text; only conversation access can be cut | Add a bounded purge |
| **Store-gap** (additive changes only) | Clients call Xolace's wrappers, so the API stays ours. But every new field (visibility, author kind, `deletedBy`, moderation refs) is a change to the component's schema | Waits on upstream. Pre-1.0 minors may break | We own the schema, but in a component: string ids, no joins, and migrating component tables isn't documented ([Convex: Authoring components](https://docs.convex.dev/components/authoring) covers schema only as "only accessible by the component" [V]) |
| **Announcements** | 100 members at most, a membership row per reader, no single-writer kind | Doesn't fit | Doesn't fit; separate design either way |

## Why not fork

A fork means vendoring about 1,200 lines (`messages.ts` 770, `conversations.ts` 315, `presence.ts` 227, plus helpers) as a local component, then:

- replacing the reaction list;
- adding visibility, author kinds, a send path for cards and events, moderator redaction, per-member hide and account purge;
- removing the per-member write on every send;
- dropping the nested presence.

That is most of `messages.ts` and a new schema. What's left is the boundary the sketch already weighed and turned down for v1 (`in-house-chat.md` "How it fits Xolace"):

- blocks, profiles, restrictions and escalation passed in as arguments on every call;
- string ids;
- an admin review page that needs extra component functions;
- undocumented migrations for the component's tables.

The sketch's other worry, a crowded `schema.ts`, is now solved in this repo: each feature has its own `tables.ts` spread into `defineSchema`, and a test catches duplicate table names (`packages/backend/convex/schema.ts`, refactor #1226) [V]. A `convex/chat/tables.ts` gets the tidiness without a component.

## Patterns to borrow into `convex/chat/`

Each one changes the sketch in `in-house-chat.md`:

1. **`markRead(conversationId, throughSeq)`, clamped and monotonic.**
   - Store `unreadOrdinal` on every message as the running counted total. Uncounted messages carry the previous total. This fixes the flaw [above](#read-state-and-unread).
   - The member row keeps `lastReadSeq` + `lastReadOrdinal`. Unread is `conversation.countedMessages − member.lastReadOrdinal`.
   - This replaces the sketch's "set `readCount` to `countedMessages`".
2. **Idempotency keyed `(conversationId, author, clientId)`.**
   - Return the existing message when the payload matches; throw `IDEMPOTENCY_CONFLICT` when it differs.
   - Widen the sketch's `by_conversation_and_clientId` index to include the author.
3. **`revision` + `expectedRevision`** on messages (edit, delete, moderator hide) and on member access changes.
4. **Content as parts, each with `fallbackText` and `schemaVersion`.**
   - Cards and events become `data` / `system` parts with validated payloads, written only by internal functions.
   - An old client draws the fallback text instead of a generic bubble.
   - Keep the sketch's `author` union, `visibility` and `deletedBy` on top.
5. **A member `access` of `read_write | read_only | none`,** projected from `xolacer_conversations.status` under a revision guard.
   - It replaces `canPost`.
   - `none` and non-members get the same not-found.
6. **Quote snapshots with `sourceRevision`.** Mark the reply `sourceDeleted`, and hide the quote's text when its source sits before the viewer's history start.
7. **A delivered watermark next to the read watermark,** so "delivered" can ship later without a schema change.
8. **A limits table and stable error codes:**
   - bounded identifiers, text, page size and member count;
   - `ConvexError({ code })` codes that clients branch on, never English text.
9. **Concurrency tests named after invariants:** ordered sequences under concurrent sends, one commit per retried send, monotonic read watermarks and atomic reaction swaps (`invariants.test.ts`). Copy the list as the test plan for `convex/chat/`.
10. **`UPGRADING.md`'s staged migration discipline:** add optional fields, dual-write, backfill in bounded batches, switch reads, remove later. It agrees with our store-gap rule. Cite it when chat's schema first changes after launch.

**Don't borrow:**

- the per-member write on every send;
- a separate presence instance or rooms per conversation;
- raw subject ids returned to clients;
- `conversations.list`'s member lookup per row;
- the hard-coded reaction list.

## What would change this

- **A later convex-chat ships visibility, moderator redaction, a send path for system and data parts, and configurable reactions.** Then adopting it for the generic store becomes worth a second look, especially if Convex has documented component-table migrations by then. That is still post-v1: Xolace's rules would stay in the app either way.
- **Xolace decides to extract chat into a local component** (`in-house-chat.md`'s "what would change the lean"). Then convex-chat's `exposeChatApi` / `scopeId`-`subjectId` boundary is the template to copy, not the code.

## Sources

- convex-chat source and docs: `packages/convex-chat/src/component/{schema,validators,model,limits,messages,conversations,presence,convex.config}.ts`, `packages/convex-chat/src/client/index.ts`, `packages/convex-chat/src/component/{chat,invariants,authorization,limits}.test.ts`, `packages/example-backend/convex/chat.ts`, `README.md`, `CHANGELOG.md`, `UPGRADING.md`, `SECURITY_REVIEW.md`, `apps/web/content/docs/reference/{supported-contract,roadmap}.mdx` [V].
- npm: `npm view convex-chat` (versions, dist-tags); `api.npmjs.org/downloads/point/last-month/convex-chat` [V].
- GitHub API: `repos/clipinfit/convex-chat` (stars, forks, issues, dates), its commits and contributors [V].
- Convex docs: [Authoring components](https://docs.convex.dev/components/authoring) (no `ctx.auth`, one paginated call per query, no cross-component `v.id`, local components supported, migrations not covered), re-checked 2026-12-20 [V]; [Understanding components](https://docs.convex.dev/components/understanding) (sub-transactions), as cited in `in-house-chat.md`.
- This repo: `packages/backend/convex/schema.ts`, `packages/backend/convex/xolacers/tables.ts`, `packages/backend/convex/convex.config.ts`, `packages/backend/package.json`, `packages/backend/AGENTS.md` (store-gap), `apps/mobile/src/features/connect/reactions.ts`, `docs/research/in-house-chat.md` [V].
