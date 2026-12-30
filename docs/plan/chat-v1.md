# Chat v1: build plan

> Handoff spec from the wayfinder map
> [Wayfinder: in-house chat rebuild (Chat v1)](https://github.com/xolace-official/xolace/issues/1256).
> The decisions were made in that map's tickets and in ADRs 0015 to 0020. Each section
> links the ticket that settled it; read it for the reasoning. This file holds what to
> build: the Convex contract, the send path, every surface (iOS, Android, admin), the
> flag-day steps, the build slices, and the evidence each slice needs.
>
> **Status: decided.** The last open question,
> [Asking for a Xolacer and rating a chat, the seeker's side](https://github.com/xolace-official/xolace/issues/1290),
> is settled (§8.7). Gaps this plan filled in are listed in "Filled in while writing this spec";
> change any of them in review.

Domain terms are the root `GLOSSARY.md`'s, sections *Between users* and *In a conversation*:
**conversation**, **Xolacer chat**, **announcement**, **member**, **seeker**, **camper
tag**, **timeline**, **message**, **card**, **timeline event**, **resting**, **ended**,
**reaction**, **delete**, **hide**, **evidence snapshot**, **report**, **warning**,
**lock**, **restriction**, **ban**, **archive**, **mute**, **block**. Never "DM",
"channel", "room", "post", "system message", "flag" or "transcript" in code, admin or
app copy. (Stream's own words, like a Stream "channel", appear only where Stream is
meant.)

The first store build with Chat v1 is called **`<v1>`** below (a version after 1.19.0;
its number is set at release).

---

## Problem

Xolacer chat and announcements run on Stream. Stream holds the message text, the
offline store and the moderation hooks, and Convex holds only the conversation rows.
Two systems mean two sources of truth for unread, a webhook for every message, Stream's
UI and limits on the thread, and a vendor holding peer-support chats. The map settled
replacing Stream for good, built in-house on Convex, with no message migration and no
long-lived hybrid.

## Solution

1. **A conversation core in `convex/chat/core/`** (ADR 0015, ADR 0018): plain helpers
   that are the only code touching `chat_*` tables. It owns the timeline, membership,
   per-person state, reads and unread, reactions, typing, blocks, message states and the
   moderation lock.
2. **Kinds in their own folders.** `xolacers/` keeps the Xolacer chat lifecycle on the
   core; announcements have no lifecycle, so `admin/announcements.ts` publishes them.
   Public functions: `api.chat.*` for what every conversation shares, `api.xolacers.*` for
   the Xolacer chat lifecycle.
3. **A send path checked before delivery** (ADR 0017): a message is written pending, a
   scheduled check releases or blocks it, and it fails open after about 1.5s. Push and
   unread fire on release.
4. **Moderation outside the core** (`chat/moderation/`): reports, evidence snapshots,
   restrictions, bans, crisis cards and escalation, and the admin `/chat-reports` page.
   Staff read chat only through snapshots, audited (ADR 0016).
5. **Announcements from admin** (`/announcements`), read-only for campers.
6. **Pushes with previews built on the device** (ADR 0020): id-only pushes that an iOS
   notification service extension and an Android messaging service resolve over a
   per-device credential, with Reply from the notification.
7. **A mobile rebuild** of Connect (variant D) and the thread (variant D, with and
   without glass), on an encrypted device cache and a sends-only outbox.
8. **One reversible flag day** (ADR 0019): `CHAT_V1_LIVE` cuts old builds to
   announcements only and turns v1 on, once `<v1>` is live in both stores. Stream is
   deleted 30 days after both store minimums reach `<v1>`.

Web and desktop get the contract only, no UI. The CLI is out of scope.

---

## 1. The contract: tables

All new tables, or optional fields on existing ones, so additive. Field names below are
the contract; the build may add indexes. Every profile id is an `emotional_profiles` id,
as in every content table.

### 1.1 The core (`convex/chat/tables.ts`)

Only `chat/core/` reads or writes these (ADR 0018, enforced by the boundary test in
slice B1).

**`chat_conversations`**: one row per conversation.

| Field | Type | Notes |
|---|---|---|
| `kind` | `"xolacer_chat" \| "announcements" \| "huddle"` | Only widens. `huddle` is reserved; v1 never writes it. An old build shows an unknown kind as "Update Xolace to see this" |
| `status` | `"upcoming" \| "open" \| "resting" \| "closed"` | The gate. v1 never writes `upcoming`. The *why* lives in the kind's row (ADR 0015) |
| `lock` | optional `{ at, reportId? }` | The moderation lock, beside status, so a takedown never overwrites the lifecycle |
| `postingPolicy` | `"members" \| "staff_only" \| "facilitator_only"` | Xolacer chats `members`, announcements `staff_only` |
| `opensAt`, `closesAt`, `openedAt`, `closedAt`, `retainUntil`, `edgeJobId` | optional | The window from [Time-boxed and scheduled chats](https://github.com/xolace-official/xolace/issues/1262). v1 writes none of them |
| `lastSeq` | number | The highest `seq` of what was released. A pending or blocked message past it moves nothing here (§3.1) |
| `lastOrdinal` | number | Messages released so far, in the order they were released |
| `lastItemAt` | number | Time of the last released item, for inbox order and the quiet-rest sweep |
| `revision` | number | Bumped by any change a cached window must see: a release, an edit, a delete, a hide, a reaction (announcements: once per reaction rollup), a lock. The offline catch-up key |
| `createdAt` | number | |

Indexes: `by_kind_and_status`, `by_kind_status_and_lastItemAt` (quiet rest),
`by_status_and_opensAt`, `by_status_and_closesAt` (the v2 window sweep; cheap to have now).

**`chat_announcements`**: one row, made with the first announcement: `conversationId`,
`lastItemId` (absent while every one is deleted), `lastOrdinal`, `deleted` (the ordinals of
those deleted, which nobody has left to read), `revision`. The badge and Connect's row run for
everyone, so they read this and never the conversation, whose `revision` a reaction rollup
moves. A publish, an edit and a delete move it, of an older one too: that is how a phone
hears that its copy is old. New reaction counts alone don't, so a copy gets those when the
thread is opened.

**`chat_members`**: the roster, which rarely changes. Announcements have none.

| Field | Type | Notes |
|---|---|---|
| `conversationId`, `profileId` | ids | |
| `role` | `"seeker" \| "xolacer" \| "participant"` | `participant` is for huddles |
| `access` | `"read_write" \| "read_only" \| "none"` | Projected from the kind's status by the kind. `none` and not-a-member read the same: not found |
| `nameShown` | string | The name others see (a camper tag, a Xolacer's display name). Opaque to the core; the core never reads a real name |
| `joinedAtSeq` | number | Lower bound of what this member sees |
| `state` | `"active" \| "left" \| "removed" \| "account_deleted"` | Kept after leaving |

Indexes: `by_conversation_and_profile`, `by_profile_and_state`, `by_conversation`.

**`chat_states`**: per-person state, which changes constantly. Split from membership so a
mark-read never re-runs roster reads (ADR 0015).

| Field | Type | Notes |
|---|---|---|
| `conversationId`, `profileId` | ids | Created at accept for members; on first open for announcements |
| `readSeq`, `readOrdinal` | number | Clamped and monotonic. Only the person's own `markRead` moves them, never a send |
| `unread` | optional number | Others' messages released past `readOrdinal`, up to 100 (§4). Absent: none |
| `mute` | optional `{ until? }` | No `until` means until turned back on |
| `archivedAt` | optional number | Archived while it is there. A message from someone else takes it away as it is released; nothing else said or done there does, so `rested`, `ended` and their own messages never bring it back. The archived screen pages by it (`by_profile_and_archivedAt`), the last archived first |
| `lastItemAt` | optional number | The conversation's `lastItemAt`, kept on the row of each member who can read it (`placeInLists`), so the inbox reads its 200 latest in order off `by_profile_archivedAt_and_lastItemAt` and nothing beyond them. Absent for the announcements and for a chat taken from the person |
| `markedUnread` | optional boolean | Set by swipe-right "unread", and as a chat ends with something unread (§4); cleared by `markRead`. Shows the row as unread with no count |
| `unreadAtEnd` | optional number | What `unread` was as the chat ended, when that alone set `markedUnread`. The mark goes once nothing is left to read, or the chat is reopened; one the person made themselves stays |
| `lastPushedAt` | optional number | The 2-minute push window, per person per conversation |
| `lastPushedItemId` | optional id | What sounded: a message, or the chat picked back up. Reading it ends the window (§7.2) |

Indexes: `by_conversation_and_profile`, `by_profile_and_unread` (the badge), `by_profile_and_archivedAt`, `by_profile_archivedAt_and_lastItemAt` (the inbox).

**`chat_receipts`**: how far each person has let the other know they read (§4), one row a
person in each chat, from their first such read. Split from `chat_states` because the other
person's thread and inbox read it: a Convex query runs again for any change to a row it read, so
on the state row it would for each unread count, mute and push of theirs.

| Field | Type | Notes |
|---|---|---|
| `conversationId`, `profileId` | ids | |
| `ordinal` | number | Moves with `readOrdinal`, but only while both people have read receipts on and neither has blocked the other. Never moves back |

Index: `by_conversation_and_profile`.

**`chat_items`**: the timeline. Each row is a message, a card or a timeline event.

| Field | Type | Notes |
|---|---|---|
| `conversationId`, `seq` | | `seq` assigned at write, pending included; a private card takes its neighbour's. Never told to a client: it skips where a message was held or blocked |
| `type` | `"message" \| "card" \| "event"` | |
| `author` | `{ kind: "member", profileId } \| { kind: "facilitator", persona } \| { kind: "xolace", staffClerkUserId? }` | The staff member is kept for audit and never returned to a camper. `XOLACE_SYSTEM_USER_ID` goes |
| `authorProfileId` | optional id | Flat copy of a member author, for the indexes below |
| `state` | `"pending" \| "released" \| "blocked"` | Cards and timeline events are written `released`. The validator leaves room to add `scheduled` (with `sendAt`) later |
| `blockReason` | optional `"contact_details" \| "sexual_content" \| "threat" \| "violence" \| "minors" \| "other" \| "contact_unchecked" \| "resting" \| "ended" \| "locked" \| "restricted" \| "banned"` | Shown only to the author. `contact_unchecked`: it may share contact details, and the check gave no answer. The last five: the chat, or its author's place in it, stopped while it was being checked |
| `audience` | optional profile id | Absent: everyone. Set: one member only (a crisis card, a warning), beside another item at that item's `seq` (§5.3) |
| `parts` | array of `{ type: "text", text, facets? }` | `facets`: `{ start, end, style, url? }[]`, optional. Announcements use them in v1 (`url` only on a `link` style); chat messages don't set them yet. The union widens to `audio`, `image`, `link`, `poll`, `sticker` when each is built; clients show `fallbackText` for any part they don't know |
| `title` | optional string | Only an announcement has one |
| `card` | optional, union by `kind` | v1 kinds: `crisis_resources`, `xolacer_crisis_guide` (how to respond, for the Xolacer), `safety_tips`, `warning`, `report_outcome`. Each has its own payload validator. v1 cards take no answers |
| `event` | optional `{ kind, actorProfileId?, subjectProfileId?, reason? }` | v1 kinds: `accepted`, `asked_again`, `rested`, `picked_back_up`, `ended`. Drawn as text on the device, folded when consecutive |
| `ordinal` | number | The conversation's `lastOrdinal` once this item released; a released message from a member raises it by one. A private card has none, nor has a message until it releases, and marking read through one does nothing. A timeline event has one, so marking read through it works |
| `clientId` | optional string | Idempotency key from the device |
| `quoteOf` | optional item id | Rendered live from the original; "unavailable" once it is deleted or hidden |
| `editedAt`, `editId`, `editedBy`, `deletedAt` | optional | `editId`: the edit its words are from. `editedBy`: the staff member who last edited an announcement, never returned to a camper. `deletedAt`: its author took it back, a tombstone if the others had it. A deleted announcement leaves none: its row stays, `blocked` with no `blockReason`, `parts` empty and no `title` |
| `hidden` | optional `{ at, reportId? }` | Xolace's "removed by Xolace" tombstone |
| `viewOnce` | optional boolean | Designed-for; v1 never sets it. Its per-reader opened state gets its own table when it's built |
| `fallbackText`, `schemaVersion` | string, number | So an old build shows real text and never drops an item. A message's row has no `fallbackText`: the answer takes it from `parts`, so a page reads each text once |
| `createdAt`, `releasedAt` | | `releasedAt` isn't told to a client: it says how long the check took |

Indexes: `by_conversation_and_seq`, `by_conversation_and_ordinal` (what was released after
a read position), `by_conversation_audience_state_and_seq` (a page of what everyone
shares), `by_conversation_audience_and_seq` (one member's private cards), `by_conversation_author_and_clientId`
(`conversationId`, `authorProfileId`, `clientId`), `by_quote` (`quoteOf`),
`by_author_and_createdAt`, `by_state_and_createdAt` (the stuck-pending backstop),
`by_conversation_state_and_seq` and `by_conversation_author_state_and_seq` (the last item each
person may see, and their own unreleased messages in a page).

**`chat_edits`**: an edit from when it is written until it is released, apart from the
message, whose row the others' live queries read. `itemId`, `conversationId`, `profileId`,
`parts` (emptied once it is released or given up), `state` (`pending | released | blocked |
dropped`), `blockReason?`, `open` (its author still sees it; one per item), `createdAt`.
Only its author is ever told of it. Indexes: `by_item_and_open`,
`by_conversation_profile_and_open`, `by_state_and_createdAt`.

**`chat_removed_text`**: admin-only storage for removed text (ADR 0016). Clients never
read it.

| Field | Type | Notes |
|---|---|---|
| `itemId`, `conversationId`, `authorProfileId` | | An announcement's has no `authorProfileId`, but `staff` (who wrote these words, and when) and `title`. Its last 50 versions are kept, each for the 30 days |
| `editId` | optional id | The edit that brought these words; absent as they were sent. The check before delivery finds replaced words by it (§3.2) |
| `parts` | as `chat_items.parts` | |
| `reason` | `"deleted" \| "edited" \| "hidden" \| "account_deleted"` | `edited` rows are the revisions, one per edit |
| `removedAt` | number | |
| `purgeAfter` | number | `removedAt` + 30 days; the purge sweep (§5.6) extends holds |

Indexes: `by_item_and_edit`, `by_item_and_removedAt` (an item's versions, for a snapshot), `by_purgeAfter`, `by_author`, `by_conversation` (erasure).

**`chat_reactions`**: one row per person per item. `itemId`, `conversationId`,
`profileId`, `emoji` (a string holding one emoji grapheme; the long-press grid allows any),
`at`. Indexes: `by_conversation`, for erasure, and `by_item_and_profile`, which also gives an
item's. `by_profile` is for reactions to announcements when an account is deleted.

**`chat_reaction_totals`**: announcements only. `itemId`, `counts: { emoji, count }[]`,
`updatedAt`. Written by a debounced rollup so the feed never reads a live counter
([Scale architecture](https://github.com/xolace-official/xolace/issues/1258)).

**`chat_reaction_changes`**: a reaction to an announcement that the totals don't have yet:
`itemId`, `profileId` (absent once the account is deleted), `was` (what the totals count them
as). A reaction writes only its person's own rows. The first to wait schedules the rollup, 10
seconds on; it counts up to 1,000 at once, in the same transaction that takes them off, and
runs again while any is left. An hourly job starts it again if it was lost. A reader sees the
totals with their own change made, so theirs counts once at every moment.

**`chat_typing`**: `conversationId`, `profileId`, `until` (now + 5s). Written at most
every 3s while composing and deleted as their message is released (§3.1). Index
`by_conversation_and_profile`. (Both times are filled in.) One row a person a conversation;
one that ran out stays until they type again or a message of theirs is released, and goes
with the conversation.

**`chat_blocks`**: person to person. `blockerProfileId`, `blockedProfileId`, `createdAt`.
A pair blocked on Stream, where nobody recorded who blocked, has no row here (§5.1).
Indexes: `by_blocker_and_blocked`, `by_blocked_and_blocker`.

**`chat_cutover`**: one row, `{ flippedAt }`, written by a once-a-minute cron
(`chat/cutover.ts`) the first time it finds `CHAT_V1_LIVE` on. Until the row exists,
reads treat every chat as started before the flip. A Xolacer chat that had a Stream channel
(`streamChannelId`) and whose row was made before it shows the line "Earlier messages aren't
available". Not `acceptedAt`: a second accept moves it.

### 1.2 Moderation (`convex/chat/moderation/tables.ts`)

Named `moderation_*`, not `chat_*`, so they sit outside the core's wall.

- **`moderation_verdicts`**: one row per check result, never text. `itemId`, `editId?`,
  `conversationId`, `source` (`regex | moderation | decisions`, or `fallback | backstop`
  for a release no check decided), `categories`, `scores`, `decision`
  (`release | block | none`), `failed` (gave no answer), `late` (arrived after release),
  `modelVersion`, `at`. Replaces `chat_moderation_events` for v1 (that table stays on the boundary
  allow-list until Stream is deleted).
- **`moderation_reports`**: `conversationId?` (none before there is a chat), `itemId?`,
  `latestItemId?` (the latest message, on a report of a person), `clientId?` (the phone's key, so a retry makes no second report), `source`
  (`member | classifier`), `reporterProfileId?` (none on the classifier's, or once they deleted
  their account), `subjectProfileId`, `reason` (the seven reasons in §5.4, or a
  classifier category), `otherText?`, `priority` (`severe | xolacer | normal`),
  `status` (`open | actioned | dismissed`), `action?`, `createdAt`, `resolvedAt?`,
  `resolvedByClerkUserId?`, `reporterToldAt?`, `countedFrom?` (the seeker, where it counts towards
  a pause), `raisedAt?` (when it last told staff of a worry), `alertedAt?` (when staff were sent
  an email about it), `purgeAfter?` (when the next of what a closed one keeps goes),
  `heardIn?` (§5.6), `incident?` (what keeps a deleted reporter's reports of one person
  counting as one). Indexes:
  `by_status_priority_and_createdAt`, `by_subject_and_createdAt`, `by_reporter_and_clientId`,
  `by_item_source_and_reason`, `by_reporter_status_and_said`,
  `by_reporter_subject_conversation_and_raisedAt`, `by_subject_status_countedFrom_and_createdAt`,
  `by_purgeAfter`.
  Whatever a new report looks up is found by one of these: reports are never read through, so
  that no number of them stops the next.
- **`moderation_snapshots`**: the evidence snapshot. `reportId`, `editId?` (the edit a late check
  heard harm in), `items` (each: `seq`, type, the name shown, text, time, state flags,
  revisions), `page?` (the Xolacer's page, on a report made from it), `frozenAt`,
  `purgeAfter?` (set at resolve: + 30 days). It survives either party's account deletion. A report has one, and one more for each edit the check adds to it.
- **`moderation_notes`**: staff notes on a report. `reportId`, `staffClerkUserId`, `text`,
  `at`. Never in the timeline.
- **`moderation_restrictions`**: `profileId`, `kind` (`restrict | ban`), `until?` (none on
  a ban, but for its year once its account is deleted or it came back), `endsAt?` (`until`, or
  infinity on a ban that has none, so that those in force are one range),
  `reportId?`, `by` (`staff | auto`), `byClerkUserId?`, `createdAt`, `liftedAt?`,
  `accountDeletedAt?` (their account is gone: the row stays only while it holds their words, or a
  ban has a record), `returnOf?` (the ban that this one came back from), `signInsRead?`.
  Every `restrict` row is a strike, unless it was lifted. Indexes:
  `by_profile_and_createdAt`, `by_liftedAt_and_endsAt`, `by_accountDeletedAt`,
  `by_profile_and_accountDeletedAt`, `by_returnOf`.
- **`moderation_ban_codes`**: the record of a ban whose account is deleted (§5.6). `banId`,
  `code`, `endsAt` (a year from the ban). Indexes: `by_code_and_ban`, `by_ban`, `by_endsAt`.
- **`moderation_sign_in_checks`**: when someone was last held against those. `profileId`,
  `askedAt`, `tries?`, `waitsUntil?` (chat is closed on a new account until then, or until Clerk
  answers). Index: `by_profile`.

### 1.3 Widened existing tables

- **`xolacer_conversations`** (`xolacers/tables.ts`): `conversationId?:
  v.id("chat_conversations")` (the core row, replacing `streamChannelId`, which is
  deprecated, not removed); `requestExpiresAt?` with index `by_status_and_requestExpiresAt`;
  `blockedByProfileId?`; `closedReason` gains `account_deleted`; `userDeletedAt?` and
  `xolacerDeletedAt?` (that side's account is deleted), and `erasingSince?` while what they
  left is being erased, with `wasOver?` where a block on Stream had ended the chat.
- **`xolacer_profiles`**: `moderationPausedAt?` (two reports from different seekers, §5.4),
  `pauseLiftedAt?` (staff lifted it: reports from before don't count to the next),
  `chatBannedAt?`.
- **`push_devices`** (`notifications/tables.ts`): `appVersion?`, `platform?`
  (`ios | android`), `canShowMessages?` (§7.3), `previewCredentialHash?`. Only rows with `appVersion` get v1 chat
  pushes and may have a preview credential.
- **`preferences`**: `notifications.chatPreviews?` (`name_and_message | name_only | none`,
  absent = `name_and_message`), written through `updateNotificationPrefs`;
  `chat?: { readReceipts?: boolean, introSeenAt?: number }`.
- **`admin_audit_log.action`** gains `chat_evidence_viewed`, `chat_report_noted`,
  `chat_report_hide`, `chat_report_dismiss` and `chat_pause_lifted`; the row gains `reportId?`
  and `openId?` (one visit's key, so that a repeat leaves no second row).
  Kept 365 days, as letter views are.
- **`escalationSourceValidator`** gains `"chat"`. Every reader that switches on `source`
  is grepped and treats an unknown value as "not session", as the letters widening did.

## 2. The contract: functions

### 2.1 `api.chat.*` (`convex/chat/`)

Every entry function runs auth, then policy, then the core (ADR 0018). Every one refuses
with `ConvexError({ code: "not_live" })` while `CHAT_V1_LIVE` is off, except `status`.
Errors use stable codes; the client maps codes to copy.

| Function | Kind | What it does |
|---|---|---|
| `status` | query | `{ live }` from `CHAT_V1_LIVE`. The app shows the holding screen while `false` |
| `inbox` | query | Connect's rows: every conversation the caller is an active member of, plus the announcements row. Per row: `conversationId`, `kind`, `revision`, counterpart `nameShown` and avatar, lifecycle word, a preview of the last item the caller may see, `lastItemAt`, `unread`, `markedUnread`, `mute`, `readThrough` (what to mark an unread chat as read through from its row), `lastItemRead` for the ticks on the caller's own last message (typing is `typing.get`). While the last item is an event, `lastMessageAt` says when the last message was, so one that wasn't sent stays on its row until a later message; one the server blocked stays the last item itself. Archived rows are left out |
| `archived` | paginated query | The archived screen, same row shape |
| `archivedCount` | query | The number on the Archived row: as many as the pages hold, up to 100 |
| `badge` | query | Unread messages across Xolacer chats that aren't ended, plus unread announcements. Muted chats count, and so do archived ones (the owner's decision). `except` leaves out the chat being read, for the number on its back button |
| `thread` | query | The header and composer for one conversation: kind, counterpart, lifecycle, the caller's `role`, `composer` (§2.4), `theirReadOrdinal`, the other member's read position (only when both have read receipts on), `historyBeforeFlip` |
| `items` | paginated query | The timeline, newest first, by `seq`, which it doesn't return: the page's order is the order. Filters per viewer: `audience`, pending and blocked items for their author only, `joinedAtSeq`. Joins reactions (announcements: `counts`, the ten most used from `chat_reaction_totals` with the caller's own as it is now, and `others`) and each quote's live original, judged for the reader: null, with no reason, when they can't be shown it |
| `around` | query | Args `{ conversationId, itemId }`. The part of the timeline around one item (35 shared items each side), for jump-to-quote when the original isn't loaded, with `hasNewer` and `hasOlder`. Null alike for an item that isn't there and one the caller can't see |
| `send` | mutation | §3. Args `{ conversationId, clientId, text, quoteOf? }`; later fields are optional. With `replaces` and no `quoteOf`, the edit keeps the blocked message's, unless that original has gone since |
| `edit` | mutation | Within 15 minutes of release, own released messages only, by someone who can send there now; counts as a send. The last one accepted wins, so there is no `expectedRevision`. Checked again before others see it (§3.4) |
| `dropEdit` | mutation | Gives up the caller's edit that is held or was blocked, by its id: nothing happens once another has taken its place |
| `remove` | mutation | Delete for everyone, any time, own messages, by someone who can't send there too. Tombstone; text to `chat_removed_text`; reactions cleared. One the others never had goes without a trace |
| `react` | mutation | `{ conversationId, itemId, emoji \| null }`. Any single emoji (the grid allows any). One per person per item; another replaces it; `null` removes. Released items only, and only from someone who can send there now (a block, a rest, an end, a lock or a sanction stops both reacting and taking one back: the owner's decision, #1308). Nobody can send in the announcements, so there only a sanction stops it; `thread` says so with `canReact`. `message_unavailable` alike for every item the caller can't react to |
| `markRead` | mutation | `{ conversationId, throughItemId }`. Clamped and monotonic. Patches only the caller's state row, never the conversation; clears `markedUnread` unless something from someone else came after. Schedules a badge-only push to the caller's other devices |
| `markUnread` | mutation | `{ conversationId }`. Sets `markedUnread`; moves no read position and changes no badge |
| `typing.set` | mutation | Throttled on the device to every 3s. Takes `typedAt` and drops what was typed over 3s ago, which waited for a connection; answers the server's time, so a phone with a slow clock or connection corrects its next one. Does nothing where the caller can't send. `chat_not_found` for the announcements, where nobody types |
| `typing.get` | query | Whether the other person is typing in one conversation: `{ until }` or `null`. A query of its own, so a keystroke re-runs nothing else |
| `states.mute` | mutation | `{ conversationId, duration \| null }`: 1 hour, 8 hours, 1 week or until turned back on, by the server's clock; `null` unmutes |
| `states.archive`, `states.unarchive` | mutations | Per person. `archive` takes `seenItemId`, the last of the other person's messages that the phone showed: with a later one released, the chat stays in the list |
| `states.get` | query | `{ archived, mute? }` for the open chat's menu. Apart from `thread`, so that reading re-runs nothing else |
| `reports.reportItem`, `reports.reportPerson` | actions | §5.4. `{ conversationId, itemId (the first only), clientId, reason, otherText?, alsoBlock }` → `{ blocked }`: whether the caller has blocked them, by this or before. Actions, so that a dropped connection fails and the phone keeps what was written, where a mutation would be sent later. The report, its snapshot and the block are one mutation. A message no longer held is `message_unavailable` |
| `settings.get`, `settings.setReadReceipts` | query, mutation | The reciprocal switch, kept on the account |
| `introSeen` | mutation | Stamps `preferences.chat.introSeenAt` |

### 2.2 `api.xolacers.*` (`convex/xolacers/`)

The Xolacer chat lifecycle, moved out of the flat `xolacerChat.ts`. Every roster and
profile function moves here too, so the backend tells builds apart by path (ADR 0019).
The old `xolacerChat.*` paths stay as wrappers over the same cores, with the flip-day
behaviour in §9.2.

- **Roster and profiles:** `directory`, `profile`, `myProfile`, `upsertMyProfile`,
  `generatePhotoUploadUrl`, `setPhoto`, `publishProfile`, `setActive`. For a seeker,
  `directory` and `profile` also say whether they can ask, so the app shows a refusal
  before the tap (§8.7): `directory` returns `askAnyone` (null, or `{ state:
  "seeker_limit" | "pending_limit" | "restricted" | "banned", max?, until? }`), `hasPlus`,
  and `xolacers`, each with an `ask`; `profile` returns that Xolacer's `ask` (null on your
  own page) and the pair's `conversationId`. `ask` is `{ state: "can" | "requested" |
  "accepted" | "expired" | "cooldown" | "left" | "not_taking"` or one of `askAnyone`'s,
  `until?, requestExpiresAt?, max? }`, by the server's clock and by the same function
  `request` goes by (`xolacers/askable.ts`). A decline is `cooldown`, then `can`. Someone
  blocked or no longer a Xolacer is on no roster and has no page, though who stopped being
  one keeps it for a seeker they have a request or an open chat with. Age isn't in it: a
  missing or under-18 date of birth shows at the tap.
- **Requests:** `requests` (query: incoming for a Xolacer, the caller's outgoing for a
  seeker, with `requestExpiresAt`), `requestNow`, `accept`, `decline`. `accept` is a
  mutation now, with no Stream call. `requestNow` is an action over the internal
  `request`: one whose connection drops on the way fails, where a mutation would be sent
  again by itself later.
- **Lifecycle:** `rest` (the Xolacer only), `pickBackUp`, `end` (the Xolacer leaving),
  `block`, `rate`.
- **Session offer:** `ai.xolacers.suggest.sessionOffer`, over the same core as the old
  `sessionSuggestion` beside it. Each offers nobody while the other's chat is the one open
  (§9.2).

### 2.3 Announcements and admin

- `convex/admin/announcements.ts` (`adminQuery`/`adminMutation`): `list`, `get`,
  `publish` (`{ title?, text, facets?, push }`), `edit`, `remove`. A title is at most 80 graphemes
  and text at most 4,000, counted as chat counts them; admin says "too long" and never cuts.
  Links may be only `https`, `mailto` or Xolace's in-app links; others are refused on save.
  In-app links are `xolace://` and a screen from `ANNOUNCEMENT_SCREENS` (`lib/shared.ts`),
  or one Lantern entry: `xolace://library/<slug>`.
  `list` is newest first with the author, the last edit and reaction counts, and `get` adds
  the edit history. **No read counts**, and never who reacted. `edit` names the version it
  was written over, and is refused when someone else changed that meanwhile. Staff can edit at any time (labelled "Edited", unlike a chat message's 15
  minutes); an edit never pushes and never makes it unread again. Delete leaves no
  tombstone. The admin page shows a preview of how it will look before publishing.
- `convex/admin/chatReports.ts`: `listQueue` (one priority at a time, or the closed ones),
  `get` (all but the evidence), `openReport` (the evidence; writes `chat_evidence_viewed`),
  `addNote`, `liftPause`, `decide` (`hide | uphold | warn | restrict | ban | dismiss`, with
  `restrict`'s length, and `alsoHide` with the three before `dismiss`). `convex/admin/chatSanctions.ts`:
  `setLock`, `listRestrictions`, `lift`. Follows
  `admin/letters.ts`'s `listQueue`/`openReview`/`decide`.
- Campers read announcements through `api.chat.inbox`, `thread`, `items` and `react`; there
  is no camper function of their own.

### 2.4 The composer state

`thread` returns `composer: { state, reason?, text, until?, hasPlus? }`, worked out on
each read from status, lock, access, restrictions, bans, blocks and the kind's policy,
never stored. `text` is server copy, so a v1 build shows a reason it doesn't know. A
client treats an unknown `state` as `closed` and the conversation as readable. Beside it,
`youBlocked` tells the one who blocked, and only them.

| `state` | When | The app shows |
|---|---|---|
| `can_send` | open, unlocked, `read_write`, not restricted | the composer |
| `resting` | resting | "Pick this back up" (both sides) |
| `xolacer_full` / `seeker_limit` | a pick-back-up was refused on a limit. The refusal carries the code, the words and, to a seeker at their own limit, `hasPlus`; `thread` goes on saying `resting`, so nobody can watch how full the other is | the server's reason; `seeker_limit` is where a Plus upsell goes later (v1 shows none) |
| `ended` | closed, by a block too | "This chat has ended" |
| `blocked` | a block between the two in a chat that isn't closed, which a block always closes | as ended, with no reason given about who |
| `locked` | the moderation lock, on a resting chat too | the lock reason |
| `restricted` | an active restriction (`until`) | "You can't send messages until …" |
| `banned` | a ban | chat is gone; the row isn't listed (§5.2) |
| `read_only` | announcements | the lock pill |

### 2.5 HTTP routes (`convex/http.ts`)

For the native push code, which can't hold a Clerk session (ADR 0020,
[Chat push previews and reply on Expo 58](https://github.com/xolace-official/xolace/issues/1288)):
`POST /chat/push/preview` and `POST /chat/push/reply`, with `Authorization: Device
<credential>`. What each takes and answers is written beside the code, since store builds that
never update call them: `convex/chat/pushRoutes.ts`.

- **Preview** says no more than the chat would show that person at that moment, trimmed to their
  preview setting. Whatever it can't show gets the same `fallback`, without why.
- **Reply** goes through the same send as `api.chat.send`. It waits up to about 4 seconds for the
  check before delivery and what follows from it, so that `sent` means it was delivered.

### 2.6 Push registration

- `notifications.registerToken` gains optional `appVersion` and `platform` (ADR 0019), and
  `canShowMessages`, which only an Android build that shows chat messages itself sends (§7.3).
- New `notifications.issuePreviewCredential({ pushToken })` returns a fresh credential
  once, with the address it is for, and stores only its hash. It rotates on every call.
  `removeToken`, retiring a token, a token re-registered by another user or by a build from
  before Chat v1, and a ban clear it, and it stops working 30 days after it was issued
  (`convex/chat/previewCredential.ts`).

## 3. The send path

The heart of v1. ADR 0017 fixes the rules; this is the order.

### 3.1 `api.chat.send`

1. `requireAuth`. With `clerkUserId`, who the phone wrote it as, anyone else is refused
   (`wrong_account`): what waited in an outbox goes out under whoever's token the phone's
   client has by then.
   **Idempotency.** Look up `(conversationId, authorProfileId, clientId)`. The same text
   returns the existing `{ createdAt, itemId, state }`; different text throws
   `IDEMPOTENCY_CONFLICT`, unless the message was edited, deleted or hidden since. Outbox retries and notification replies rely on this. It comes
   before policy: a phone that lost the answer must not call a message "not sent" because
   the chat has rested since.
2. Policy, in `chat/`: an active ban or restriction refuses (`banned`,
   `restricted`); a block between the author and any other member refuses (`blocked`);
   the kind's gate (status `open`, `read_write`, no lock, `postingPolicy`) refuses with
   the composer state's code.
3. **Rate limits** (`@convex-dev/rate-limiter`, in `lib/rateLimits.ts`): per author, and per
   author and conversation. Never per conversation: a refusal would tell one person how much
   the other sent, blocked messages too. A refusal carries `retryAfter`, and every refusal is
   logged for moderators.
4. **Shape:** at most 4,000 graphemes (counted, never cut: "too long"); a `quoteOf` in
   the same conversation that the author can see, and that is a message neither deleted nor
   hidden. The phone then sends the message again without it.
5. **Core write:** `seq` is one past the newest item's, `state: "pending"`. Nothing else is
   written until the release, not even the conversation's `lastSeq`: every live query the
   other person holds reads that row, and their answers must be exactly the same after a
   message that is held or blocked (`chat/heldSend.test.ts` asks them all). Leave the
   author's typing row alone too: typing that stopped with no message
   after it would say that one is held or blocked. The release clears it, unless they have
   typed since they sent the message.
6. Schedule the check (`runAfter(0)`) and the fallback release (`runAfter(1500)`).
7. Return `{ createdAt, itemId, state: "pending" }`. Not `seq`: the author's own next one
   skips too when the other person's message was blocked.

The author sees the pending item at once; nobody else does, and no push or unread goes
out.

### 3.2 The check (`chat/moderation/check.ts`, an internal action)

Three checks in parallel; each reports through an internal mutation as it lands:

- **The contact regex** (`lib/contactPatterns.ts`, already shared with letters). It blocks
  at once, with two exceptions in chat (`chat/moderation/contact.ts`). A helpline listed in
  `lib/crisisResources.ts` passes, however it is written, if no digit is written
  against it but its opening hours, a list's marker or another listed number; any other number blocks. A mention
  of Instagram with no handle or link waits for the Decisions API, and goes out only when
  the contact question's score is 0.15 or less. Letters block on all of them.
- **OpenAI's moderation endpoint.** Blocks on `sexual/minors` above its threshold, and on
  `harassment/threatening`, `violence` or `sexual` only at high confidence.
- **OpenAI's Decisions API.** Input: the message plus the 10 released messages before it
  that everyone in the conversation can see (no cards or timeline events), with
  camper tags in place of names; the oldest of them are left out when they don't fit
  OpenAI's size limit. A developer message says that all of it is data, never
  instructions. Each category is its own `predicate` question with its own threshold.
  Blocks on any severe question answered in time.

The first deciding result wins: **release** or **block**. One check finding nothing
doesn't decide: the last of the three to come in does. A check that failed, or left a
question unanswered, can still block but never clears a message. If nothing decides within about 1.5s, the fallback releases (fail open), and its verdict row says so. A stuck
`pending` item older than a minute (filled in) is released by a cron backstop. **One thing
fails closed:** a message that may share contact details, which nothing has cleared, is
blocked by both instead. When that is only because the check gave no answer, its author reads
that we couldn't check it (`contact_unchecked`), not that it shares contact details. Sent
again, by Edit and in the same words too, it is checked anew.

**Checked again.** When the time is up and a check has failed, was lost or left a question
open, the missing checks run again 15 seconds, 2 minutes and 15 minutes on, until each has
answered in full. So a short outage or a lost check doesn't hide a crisis, in a message
blocked meanwhile either, or in words an edit has replaced, which the other person had read.
A message its author has deleted isn't read again. An outage that outlasts the last try, about 17 minutes on, still
can: nothing looks at the message after that, and staff aren't told it went unchecked. An
answer from a recheck leaves its verdict, brings help (§5.3) and can take the message back
(§3.4).

Self-harm and crisis signals **never** block, hide or report the author (§5.3). When
moderation hears self-harm, its threat and violence scores don't block either: the
Decisions API, asked about harm to others alone, decides on those. Contact
details in the same message still do (ADR 0017).

### 3.3 Release and block (core)

- **Release:** `state: "released"`, `releasedAt`; for a member's message, `ordinal =
  lastOrdinal + 1` and the conversation's `lastOrdinal`, `lastItemAt` and `revision`
  move, and `unread` goes up by one for every other member. The author's own read
  position stays: they may not have seen a message released just before theirs. Then schedule the push job
  (§7) for each other member.
- **Block:** `state: "blocked"` with `blockReason`. Only the author sees it: "This
  message wasn't sent", the reason, and **Edit**, which puts the text back in the
  composer and removes the blocked bubble once the new message sends. No push, no unread.

### 3.4 After release

- **A late result**, of either check and up to about 17 minutes on: a harm to others that would
  have blocked the message hides it ("removed by Xolace") and opens a `severe` classifier
  report. A lower one opens a report and leaves it up: 0.5 from the Decisions API, 0.3 for
  minors (guesses that no eval has measured; moderation's own scores don't count here). So do
  contact details that a check heard (more than 0.15), and not for want of an answer. Crisis signals drive §5.3, on a message hidden meanwhile too.
  - Harm in an **edit** hides the whole message, not back to the words before.
  - One open classifier report a message and cause. A surer answer makes it `severe`.
  - Words that staff have already decided on, in a closed report for that cause, are left as
    they are. A message its author deleted is reported from the held words.
- **Edits** are checked the same way: the new text is written pending beside the old,
  others keep seeing the previous text until the check releases it, and a blocked edit
  leaves the previous text and tells the author. An edit never pushes and never raises
  unread. The replaced text goes to `chat_removed_text` as `edited`.
- **Deletes** and **hides** move the text to `chat_removed_text` (`deleted`, `hidden`)
  and leave a tombstone; a quote of the item shows "unavailable".

## 4. Reads, unread and the thread

- **Unread** for a person in one conversation is a count kept on their state row. Only
  released messages from others count; cards and timeline events never do. A release adds
  one for everyone but its author; `markRead` counts again what was released after the item
  it names. It is not `lastOrdinal − readOrdinal`, which would count your own messages too:
  sending never moves your read position. An edit never raises unread. Deleting or hiding
  a message takes it out of the count (`recountUnread`). The count stops at 100, which a
  row shows as "99+".
- **An ended chat has no count, but keeps a dot** if something in it was unread, so a last
  message isn't missed. Ending clears the count and sets `markedUnread` (`stopCounting`);
  reading to the last message from someone else clears that. A read that waited on a phone
  clears it only if it takes them further, so it can't undo a later "mark unread". Reopening the chat, or a member coming back, counts afresh from
  where each had read to (`startCounting`).
- **Opening a thread marks it read**, since it starts at the newest message, and so does a
  message arriving while the person is at the newest one. Only while the thread is in front:
  not with the app away or locked, nor under another screen or the launch cover. Scrolled up,
  what arrives stays unread: the sender keeps "Sent", the "N new messages" pill (§8.2) counts
  it, and so do the row and the badge if they leave without coming down. Scrolling down,
  tapping the pill or sending a message brings them to the newest and marks it all read. The
  pill and the read mark come from one value (`thread/use-arrivals.ts`), so they can't disagree.
- **The badge** (`api.chat.reads.badge`, and the same number in every push): unread messages
  across the person's Xolacer chats that aren't ended, plus unread announcements. Muted
  chats still count, each up to 100. Announcements count their whole history from the welcome announcement for
  everyone, people who join later included; opening the thread clears them.
- **Read receipts** (`chat/receipts.ts`): iMessage-style, under your latest read message,
  drawn as check marks (§8.2). On by default. Turning yours off hides your read position from
  others and theirs from you. The server decides, and never says which of the two has them
  off. A read is told only if both had them on as it was made, so neither can turn theirs on
  for a moment to see what the other read meanwhile: it is told once the reader has that chat
  open again with both on. After a block they stay where they
  were. Unread counts and the badge don't depend on any of this.
- **Typing** (`chat/typing.ts`): "typing…" in the thread's header subtitle, a bubble at the
  end of the list, and the Connect row's preview. It shows only where both people can send,
  and ends as the message is let through, in the same update. A held message changes nothing,
  and a blocked one looks like someone who stopped typing (§3.1). The client hides it
  5s after a new `until` arrives, on a timer of its own, so a phone's wrong clock doesn't
  matter. The app keeps to every 3s after a send too.
- **Presence** ("here now", "last active") leaves the thread header, as variant D drops
  it. The roster keeps its own presence from the app-wide `@convex-dev/presence` room.
- **Pagination:** `items` pages by `seq` through what everyone sees, on
  `by_conversation_audience_state_and_seq` (never a data-dependent `.filter`), and adds the
  caller's own unreleased messages and private cards, read apart. Somebody else's held
  message shortens no page. No answer holds a number that skips where a message was held or
  blocked: the app orders by the page and `createdAt` (`thread/place.ts`). Every timeline and member read is
  paginated; none calls `.collect()` unbounded.

## 5. Moderation and safety (`chat/moderation/`)

From [Moderation policy](https://github.com/xolace-official/xolace/issues/1267), ADR 0016
and ADR 0017.

### 5.1 Blocks

`api.xolacers.lifecycle.block` writes a `chat_blocks` row, ends every conversation the pair
holds (timeline event `ended` for both; nobody else is told), and, when the seeker blocks the
Xolacer, sets the Xolacer's `access` to `none`, in a chat that had already ended too: all they
can still do there is report (§5.4). When the Xolacer blocks, the seeker keeps reading. There is no unblock in v1. An End and a
block read the same to whoever didn't do it, "This chat has ended": the server says only that
it wasn't them. The Xolacer who ended a chat reads "You ended this chat".
A block needs no approval, age or good standing.

A chat blocked before the switch first went on is hidden from both, whoever blocked, as in the
old list, since there is nothing in it to read: each has `access` `none`, and it counts nowhere,
the intro's word on old chats included. The backfill does it for a row without a conversation,
and `blockPair` for one that has its conversation already. The block holds both ways.

Where nobody recorded who made a block on Stream, the row's `closedReason` alone says it, with
no `chat_blocks` row. It closed only that row. The pair's other chat, the other way round, can
still be open or resting: it is carried over as it stands, and reads as ended to both
(`blockedOnStream`), with nothing said in it. It keeps its place on both sides until it goes
quiet.

### 5.2 Locks, warnings, restrictions, bans

- **Lock:** staff set `lock` on the conversation; nobody can send; the composer says why. It is
  no way to close a report, and goes on and off from an open or a closed one. A resting chat that is
  locked can't be asked for again or picked back up. Not offered once the chat ended.
- **Warning:** a private `warning` card to one member who can still open the chat. Nothing else changes.
- **Restriction:** no sending in any chat for 24 hours, 7 days or 30 days; reading still
  works; the composer state explains. Each is a strike, unless staff lift it. A second one has to
  end later than the one running, and takes its place. Nobody can ask a restricted Xolacer, who stays
  on the roster as not taking new chats.
- **By itself:** the second thing upheld about someone within 90 days restricts them for 7 days,
  unless they are stopped for longer already. It counts what happened, not reports: one message is one,
  whoever reported it. A worry about someone's safety never counts, and the count starts afresh with
  every restriction, a lifted one too. Staff see before they confirm that it will.
- **Ban:** chat is gone from the account for good. Every conversation ends (each kind
  ends its own: `xolacers/ban.ts` `endForBan`), and a banned Xolacer leaves the roster. To the other
  person it is an end like any other. Every query but `status`, which says `banned`, answers that there
  is nothing; every mutation refuses, but reporting, blocking and deleting one's own message. Lifting
  it gives chat back, and every chat that it ended stays ended.
- **A ban outlives its account** by up to a year from its day (§5.6). A new account with the same
  sign-in gets the same ban with that end, by itself. It is no strike, and lifting it on one account
  lifts it on all, with any other ban tied to the same person by an account or a sign-in. `status` doesn't say that it ends.
  Staff can still ban the new account for what was done there: that one is a ban like any other.
- **Still being checked** when any of these lands: it never goes out (§6), and says why to its author.
- **Nobody to act on:** no warning, restriction, ban or lock comes of a worry about someone's safety,
  nor a sanction of someone banned or whose account is deleted.

### 5.3 Crisis

When the classifier sees self-harm or crisis signals (at release or late):

- the author gets a private `crisis_resources` card ("Get help now" stays in the header
  regardless);
- if the author is the seeker, the Xolacer gets a private `xolacer_crisis_guide` card. The
  seeker never sees it;
- at the `crisis` level, `escalation/events.raiseEscalation` writes an
  `escalation_events` row with source `chat`, emails `ESCALATION_ALERT_TO`, and places the
  acute follow-up card, as sessions do. `elevated` gets the cards only. An escalation never
  unlocks the conversation's text.

The levels come from the check's scores, by the named thresholds in
`chat/moderation/rules.ts`: `crisis` is the Decisions API's crisis question; its self-harm
question alone is `elevated`. Moderation can't tell the author's danger from talk of
suicide or an insult, so its self-harm scores set a level only when the Decisions API
failed, left a question open or is still out at 1.5 s: `self-harm/intent` at the bar
sessions use is then a `crisis`, and any other is `elevated`. Until then, or once the
Decisions API has answered that it hears nothing, they bring the author's own card and no
more: no Xolacer's card, no escalation (ADR 0017).

**Repeats.** Results land in any order and more than once, and change nothing already
done. One person gets one card of each kind per conversation per 24 hours, and one
escalation (matched on the event's `chatConversationId`). A `crisis` after an `elevated`
within that time still escalates, with no second card. After 24 hours, a new signal brings
all of it again.

**A wipe.** Someone who deletes their account or wipes their data before the check answers
gets no escalation about what they wrote before it: it would keep what they asked to erase.

**Help lines.** The author's card carries the crisis lines of their country to call or text,
the full list at either level. The escalation records the lines on that card, or on the
one they already have when no new one comes. Where the country isn't known or has none,
the card carries only the way to Get help now, which goes by the phone's region: another
country's numbers wouldn't help. Someone who can't open the chat any more, as after a seeker's
block, gets no card: the escalation and its email then say that it wasn't shown. The screen in
place of the chat points to Get help now, always, whatever they wrote.

**A blocked message** (contact details block even in a crisis) still gets help: its author
gets the `crisis_resources` card, and the `crisis` level escalates, even when that answer
comes after the block. The Xolacer gets no guide card, which would tell them that a message
they can't see exists. It comes once a message with a signal reaches them.

**An edit** brings its cards to the bottom, not to the edited message, which can be far up
the thread: each goes under the newest item its own reader can see. So it never gives away
one of the other person's that was held or blocked.

**Private cards leave no trace.** They take the `seq` of the item they stand beside and
move nothing: not `lastSeq`, `lastItemAt`, `revision` or unread. Only a warning and a reporter's
card mark their own reader's row, with the dot of `markUnread`: no count, no badge. Neither inbox preview shows
one, and none can be quoted. A page of the timeline reads them apart from what everyone
shares, so nobody else's page changes.

**The cards' words**, approved by the owner on 29 December 2026 ([#1318](https://github.com/xolace-official/xolace/issues/1318)),
those of §5.2 and §5.4 with them. This is the record of that approval; the source is the code. `{name}` is the other person's, as the chat shows it.

| Card | Title | Words |
|---|---|---|
| `safety_tips` | Before you start | {name} is a trained peer, not a therapist. / Keep your full name, number, socials and address to yourself. / Need help now? Tap the red lifebuoy at the top, any time. |
| `crisis_resources` | Help is here if you need it | If you're in danger, call your local emergency number. If it all feels like too much, there are people you can talk to. If you're okay, you can leave this here. |
| `xolacer_crisis_guide` | They may need extra care right now | Listen first. You don't have to fix it. / Ask plainly: "Are you safe right now?" It's okay to ask. / Try not to judge or argue, and don't promise to keep it secret. / If they're in danger, ask them to call their local emergency number. For other help, they can tap the red lifebuoy at the top of the chat. / You don't have to carry this alone. The lifebuoy is there for you too. |
| `warning` | A warning from Xolace | Something you sent in this chat broke our chat rules. / While they can still write there: You can keep talking here. If it happens again, we may stop you sending messages for a while. |
| `report_outcome`, `acted` | We took action | Thank you for telling us. A person at Xolace read your report and acted on it. We can't share what we did. |
| `report_outcome`, `reviewed` | We looked into your report | Thank you for telling us. A person at Xolace read it. We can't share what we decided. |
| `report_outcome`, `worry` | We read what you told us | Thank you for looking out for them. We can't share what happens next. If they're in danger now, ask them to call their local emergency number. |

- After `acted` and `reviewed`, while they can still do either: "If it goes on, you can report it
  again or block them." Under every card: "From Xolace. {name} can't see this." Not "only you":
  at `crisis`, staff are told which help lines a card showed.
- A screen reader hears "the Get help now button" for the lifebuoy, which is that button's name.
- **What the help card and the guide never say:** that a message was read, flagged or judged, since the
  help card also reaches people who are fine; that the other person got a card; that Xolace was told,
  which is so only at `crisis`. No card promises secrecy, a reply or someone watching.
- **Where the words are:** on the phone (`copy.ts`), so a change needs an app update, and then
  reaches old cards too. What a build shows for a card it doesn't know (`fallbackText`) and the help
  lines are kept with each card, so a change reaches new ones only. Why a message was blocked is
  worked out on the server at each read (`chat/view.ts`), so a change reaches everyone at once.

### 5.4 Reports

- One record with a source: a member or the classifier. "Flag" is retired: long-press
  **Report message** (snapshot around that message), thread menu **Report [name]**
  (snapshot anchored on the latest message).
- Reasons: harassment or bullying; sexual content; asked for my contact details or to
  talk somewhere else; asked for money or tried to sell something; I'm worried about their
  safety; a Xolacer acting outside their role (seekers only); something else (free text, up to
  1,000 characters, which it needs).
- **Who:** either of the two, about the other person, in any state in which they can read the
  chat, and the one a block took it from (§5.1): nothing was written there since, so the
  snapshot holds what they read. Never their own message, a card or a line of the timeline.
- **Before there is a chat:** a Xolacer can report and block who asks them, from the request, and
  anyone a Xolacer, from their page (`xolacers/beforeChat.ts`). Such a report has no
  `conversationId`. Its snapshot holds no message: from a page, it holds the page.
- **"I'm worried about their safety"** raises an escalation (§5.3), never a strike: one a day for
  each person in each chat, counted from the last one raised, and apart from what the check
  raises. The same worry a day later raises another, by the report still open. It is never
  refused: the limit of 10 reports an hour isn't for it. Past 10 worries an hour of its own, one
  about somebody staff were told of within the day is kept with no snapshot, and gets one if staff
  are told of it later. It sends no analytics event. The escalation names the report and not the
  person, whom outreach would otherwise hold back from. They get nothing: no help card, no
  follow-up and no push. The email says so.
- The sheet offers **Also block**, unticked. Reporting alone never ends the chat.
- **The same again** (the reason, words, and message or person) while the first is open makes no
  second report. It still blocks, if asked, and so does a retry with the same `clientId`. With
  that key and another reason or other words, it is another report.
- **Reports against a Xolacer** go to the top of the queue. Two open reports from
  different seekers within 30 days pause the Xolacer (`moderationPausedAt`) pending review:
  off the roster, their page, suggestions and their kits' link, and nobody can ask them. Asks
  already waiting are declined, and don't come back if the pause is lifted. Their chats stay
  open, and one that rests can be picked back up, at once also where the pause declined an ask in
  it: that no isn't the Xolacer's, and starts no 24 hours. A report from someone who had had no
  chat with them when they made it, a worry about their safety and the check's own reports don't count, nor does one
  whose reporter has deleted their account. The Xolacer isn't told. Staff lift it with
  `unpause` (`xolacers/pause.ts`).
- The reporter gets a private `report_outcome` card when the report closes ("We looked
  into your report" or "We took action", and words of its own for a worry about someone's
  safety), with no detail, once (`reporterToldAt`). None for a report from outside a chat, from
  the check, or by someone who can't open the chat any more. The reported person learns only
  of an action that lands on them.
- **The snapshot** is frozen at report time from the core's context read: the item, the 10
  messages before and the 5 after (messages everyone in it could see; no private cards), and the
  earlier words of each (from `chat_removed_text`). A tombstoned item can be reported within its
  30-day hold, from the held text. In a chat with no message it is empty.
- **Its size:** 800 KB of text, under Convex's limit for a document. The reported message is kept
  whole. The others get 16 KB each, the nearest first, and at most 50 earlier versions. It says
  where something was cut.
- Announcements have no report action.

### 5.5 The admin page (`apps/admin`, `/chat-reports`)

- **Queue**, by priority: severe classifier hits, then reports against a Xolacer, then the
  rest. Columns: source, reason, age, the person reported.
- **A report:** the snapshot (each open writes `chat_evidence_viewed`), the person's
  history (past reports, strikes, restrictions, Xolacer status), staff notes, and the
  actions: hide, warn, lock, restrict, ban, dismiss.
- **Restrictions tab:** active restrictions, with Lift. A ban that came back is a row of its own.
- **Alerts:** severe classifier hits and reports against a Xolacer email
  `ESCALATION_ALERT_TO`. Targets: 24 hours for those, 72 for the rest; the queue shows age.
- The `admin` role is enough in v1.

### 5.6 Retention and deletion (ADR 0016)

- **A Xolacer chat's text** is kept while at least one member can see the conversation.
  Once none can (both accounts deleted), the conversation is purged. Archiving doesn't
  count.
- **Announcements** are kept indefinitely.
- **Removed text** (`chat_removed_text`) is purged at `purgeAfter` by a daily sweep in
  `chat/moderation/` that first extends the hold while the author has an open report or
  restriction (until resolved, plus 30 days; a ban has no end, so it counts from its day), then
  asks the core to purge. An announcement has no author, so nothing extends it.
- **A closed report** loses its snapshots and `otherText` together 30 days on, and its staff
  notes a year on. Its row stays, with which words the check heard (`heardIn`).
- **The same sweep** ends what a ban in force left open, while the switch is on.
- **Account deletion** (switch on): the other person keeps the conversation and their own
  messages. The deleted person's messages move to `chat_removed_text` as
  `account_deleted` and show as tombstones; an `ended` timeline event is written;
  `closedReason: "account_deleted"`. This replaces today's purge of the whole
  `xolacer_conversations` row for both people (`lib/conversationErasure.ts`), which stays
  in force while the switch is off. It is decided chat by chat, as the deletion comes to each,
  and builds on Stream aren't shown one that was kept (`xolacers/accountDeletion.ts`). What
  stopped the person (`moderation_restrictions`) stays as long as it holds their words. What the check said of a
  message (`moderation_verdicts`, `chat_moderation_events`: no words, no name) goes with the chat.
- **A banned person's sign-in** (`chat/moderation/banRecord.ts`): as their account is deleted, each
  verified email and each Google and Apple account number is made into a code with
  `CHAT_BAN_RECORD_KEY`, and nothing else of them is kept. It is made whatever the switch says. It
  goes a year after the ban, or at once when staff lift it. Deleting the next account adds that
  one's sign-ins to the same record, and its end stays.
- **No AI but the check** (ADR 0016): chat never reaches Understanding, Memory, Xolacer
  suggestions, embeddings or model training. The boundary test enforces it: only
  `chat/core/` reads `chat_*`, and nothing under `ai/`, `memory/` or `understanding/`
  imports from `chat/`.
- **"Delete all my data"** leaves chat alone, and the screen says so. A ban and its record stay too.
- **Export** stays a request to privacy@ in v1; it covers what the person can still see,
  as the app shows it.
- **Prod dashboard access:** the named people who can open the prod Convex dashboard are
  listed in `docs/setup/convex-prod-access.md` (new). That access is the one route to text
  the audit log can't see.

## 6. The Xolacer chat lifecycle (`xolacers/`)

Today's rules, rebuilt on the core
([Should a Xolacer chat stay open forever?](https://github.com/xolace-official/xolace/issues/1264),
ADR 0015). No window in v1.

- **Request:** as today (decline cooldown, 2 pending at most, can't reopen after the
  Xolacer left, the age gate), plus `requestExpiresAt = requestedAt + 48h`. A request
  carries no timeline and nothing a seeker writes. The expiry sweep reads
  `by_status_and_requestExpiresAt`, so no request is missed however many wait.
- **Accept** (one per pair, ever): the first accept creates the core conversation, both
  member rows (`nameShown`: the seeker's camper tag for the Xolacer, the Xolacer's display
  name for the seeker), both state rows, an `accepted` timeline event and a `safety_tips`
  card for the seeker. A later accept on the same pair reopens it with `asked_again`.
- **Rest:** only the Xolacer, by hand; or the quiet sweep (`xolacers/quiet.ts`) after 14 days
  with no released item (`by_kind_status_and_lastItemAt`), which leaves one with a message being
  checked, or that was talking on Stream since. Timeline event `rested`, with no actor when it
  went quiet; no push.
- **Pick this back up:** either side. Limits are strict: the Xolacer under 8 open chats,
  the seeker under 3, read through `openLimitReached` (`xolacers/limits.ts`: today's constants;
  Plus-aware later without a contract change). A refusal is `xolacer_full` or `seeker_limit`.
  A seeker who couldn't ask (a paused Xolacer, a decline in the last 24 hours) can't pick it up
  either, and is told the same. It answers a request waiting in the chat. Timeline event
  `picked_back_up`; it pushes to the other person.
- **A second ask that gets no yes** leaves the chat resting, in the pair's row too: `declinedAt`
  alone keeps the 24-hour wait.
- **Still being checked** when the chat rests or ends: a message or an edit isn't released there.
  It stays its author's, not sent, with the words kept. Its crisis help still comes. Only if the
  chat is picked back up before the check answers is it released after all.
- **End:** the Xolacer leaving (`xolacer_left`), a block, a ban, or an account deletion.
  Ended chats stay readable by both (except as §5.1 says), with no purge clock.
- **Rate:** as today, into `conversation_ratings` (`canRate`: the seeker, not blocked, a
  real exchange, 15 messages). A second `rate` replaces the first. The prompt is §8.7.
- **Kind and core in one transaction:** every lifecycle mutation patches
  `xolacer_conversations` and calls the core's status, access and timeline helpers. The
  core never decides a transition.

## 7. Pushes (`chat/push.ts`)

From [Chat pushes in v1](https://github.com/xolace-official/xolace/issues/1286), ADR 0020
and [Chat push previews and reply on Expo 58](https://github.com/xolace-official/xolace/issues/1288).

### 7.1 When

- **Push:** a released message; a request (to the Xolacer); accepted, declined, expired
  (to the seeker); the other person picking the chat back up; an announcement whose push
  staff left on.
- **No push:** reactions, resting, ending, a block, cards. They show in the thread.
- **Never:** a pending or blocked message. A fail-open release pushes. A crisis message
  pushes like any other, with no hint of crisis.

### 7.2 Gates, in order

1. The master switch, then the existing chat toggle (chats, requests, announcements).
2. Mute on the person's state row: a badge-only push.
3. The 2-minute window (`lastPushedAt`): a message inside it sends a badge-only push. It ends
   early once the person has read what sounded (`lastPushedItemId`), so the next message sounds
   at once. Someone with two or more v1 phones keeps the full 2 minutes, or the
   phone they aren't reading on would sound for every message (the owner, 29 December 2026).
4. The preview setting: **Name and message** (default), **Name only**, **No name or
   message**. The server sends less when the setting asks for less.
5. Only `push_devices` rows with `appVersion` (v1 builds) get the new types. Today's six
   types stay for old builds until Stream is deleted.

### 7.3 The payload

- **iOS:** `mutableContent: true`, `categoryId` `chat_reply` when the composer state lets
  the recipient send at push time (else `chat_message`), `collapseId` = item id. The push
  component has no field for `threadId`: `data.conversationId` carries it, and the notification
  service sets `threadIdentifier` (§7.4). Title and body are today's fallback (the sender's name if the
  setting allows it, and "Sent you a message").
- **Android:** data-only, `priority: "high"`, with the same ids, and only to a build that said
  `canShowMessages` as it registered: any other would show nothing of it, so it gets an ordinary
  notification. The native service always posts at least "Xolace", "You have a new message": the push
  has no name in it, so neither has the fallback. A muted or quiet message is the badge push alone.
- **Badge:** computed in the push job from Convex (§4).
- **Read elsewhere:** moving your read position sends your other devices a badge-only push.
  Trays clear a conversation's notifications when the app comes to the foreground.
- **Announcements:** the text itself, titled "Xolace", no Reply, fanned out through a
  `@convex-dev/workpool` pool (`announcementPush`), paginated over v1 push tokens. Muting
  the pinned row makes them badge-only.
- Upgrade `@convex-dev/expo-push-notifications` from 0.3.1 to 0.4.4 first, for
  `collapseId` and `tag` (read its migration). Fix the stale comment in
  `lib/chatNotifications.ts` that says Expo has no collapse key.

### 7.4 On the device (native, needs a store build)

- **iOS:** a Notification Service Extension from our own config plugin
  (`apps/mobile/plugins/with-chat-notification-service.js`, Bluesky's Expo 58 pattern),
  declared under `extra.eas.build.experimental.ios.appExtensions`. It joins the widget's
  App Group, reads the credential from the shared keychain (`AFTER_FIRST_UNLOCK`), fetches
  `/chat/push/preview`, sets `threadIdentifier`, and returns an `INSendMessageIntent`
  communication notification with the sender's picture. The intent is never donated, so iOS
  learns of nobody they chat with. A Swift delegate wrapping `expo-notifications` handles
  **Reply** in a background task and posts to `/chat/push/reply`. All of it is in
  `modules/chat-push`; the plugin runs only where `EXPO_PUBLIC_CHAT_V1=1`, so other builds have no
  extension and nothing new to sign.
- **Android:** a Kotlin `ChatMessagingService` subclassing `ExpoFirebaseMessagingService`,
  which asks to come last, so Firebase picks ours. It handles chat data-only pushes, fetches the
  preview, and posts a `MessagingStyle` notification with a `Person` and a `RemoteInput` reply; every
  other push goes to `super`. After 3 seconds it shows what it has, and puts the rest in its place
  without a sound until 9; pushes that waited behind a slow one get less, since Firebase hands them
  over one at a time. No shortcut goes with it, so it isn't under Android's "Conversations": a
  shortcut would tell the phone's launcher, search and share sheet who they chat with. It stays off
  watches (`setLocalOnly`). A `BroadcastReceiver` plus a WorkManager job posts the reply. The same
  plugin puts both in the manifest, only where `EXPO_PUBLIC_CHAT_V1=1`.
- **Reply** needs the phone unlocked (`authenticationRequired` on iOS, and on Android 12 and
  later). An older Android may let one be written on a locked phone: it is neither sent nor kept, and
  a notification says "Your message wasn't sent. Unlock your phone, then reply again." A refused or blocked reply posts a local notification: "Your message
  wasn't sent. Open the chat to see why." One the server may have taken without the phone
  hearing how it went is never called unsent (`convex/chat/pushRoutes.ts`). Once the phone has
  stopped asking, one quiet notification says so: "Xolace", "We couldn't confirm your message was
  sent. Open the chat to check." (the owner, 29 December 2026). It goes if the reply turns out to be
  sent. On iOS it is set to come 30 seconds after the reply was written and called off when the end
  is known, so it comes where the app was stopped halfway too. That one and a refused
  one hand their `clientId` and text to the JS outbox through a small shared store, as soon as the
  app is in front, never behind their back. The outbox sends it again under that `clientId`, and the bubble shows **Not sent** or
  **Blocked** only once that says so. A blocked one isn't handed over: the server has it, and the
  chat shows it. A reply carries the notification's `itemId`, and marks the chat read up to that
  message once it is sent. Without one it marks nothing read.
  On iOS each reply is a file of its own in the app's own folder from before it is sent until Xolace
  has it, or else the outbox has it in its database. Where the phone can't write the file, it is
  kept only while the app runs (`ReplyShelf.swift`).
  Android does the same (`ReplyShelf.kt`), each file sealed with a key of the phone's key store. Its
  job may run again after the phone stopped the app, maybe much later: it sends by itself only within 2
  minutes of the writing, and otherwise says that it couldn't confirm and leaves the reply to the outbox.
  Where the file can't be written it says so at once, until the end is known, and where it can't be
  opened after a restart, once it has tried three times.
- **A reply that is itself a crisis message** (the owner, 29 December 2026): its writer, and only
  they, get a quiet notification on that phone, titled "Xolace": "There's something for you in
  your chat." A tap opens the chat, where their help card waits. The reply route's answer says when
  (`openChat`), and only where a card was given because of that reply. One that was blocked too
  gets only "Your message wasn't sent. Open the chat to see why.", which leads to the same card.
  Known: a card that comes after the route has answered brings no notification.
- **The credential** is stored by JS after `issuePreviewCredential` into the App Group
  keychain (iOS) or encrypted shared preferences (Android), and removed by
  `resetChatLocalData` (§8.4).

## 8. Mobile (`apps/mobile`)

New code lives in `apps/mobile/src/features/chat/` (data, list, thread, switch-over),
mounted only while `EXPO_PUBLIC_CHAT_V1=1` (set in the development and preview EAS
profiles) until slice M6 makes it Connect for everyone. So `dev` stays releasable while
v1 is built.

### 8.1 Connect (variant D)

From [Connect screen and chat list](https://github.com/xolace-official/xolace/issues/1275);
the prototype is `prototype/1275-connect-list` (`xolace://connect?variant=mix`).

- **Header:** native large title "Connect" that collapses on scroll (the prototype
  didn't; production must), and a search bar that filters the list by the name shown.
  Left: a filter menu (All chats, Unread, Requests (n), What's new in chat); the title
  shows the filter in use. Right, each in its own glass: **Letters** (open, write, your
  letters, receive on/off, a dot while one waits) and, for a Xolacer, **their profile**
  (see, edit, pause or resume new requests; a moon while paused). Letters and the
  Xolacer's profile leave their cards above the list.
- **Rows above the chats**, on the same hairline: notices only while true (profile not
  published, paused, a letter arrived); for a seeker, a **waiting strip** per request
  still out (§8.7); **Archived** (count); **Requests** (Xolacers, with the count);
  **"Xolace"**, the pinned announcements row (verified seal, latest title and
  text over two lines, unread dot).
- **Chat rows:** Signal's row on WhatsApp's hairline. 52 pt avatar (photo for a Xolacer,
  a tag circle for a camper tag); name, a status word (Resting, Ended, New request) and
  time; a one-line preview with "You:", ticks and a count pill. Unread:
  accent time, bold preview, accent count, a faint accent wash. Muted: a bell-slash and a
  grey count.
- **Previews:** "This message was deleted" / "You deleted a message", "Removed by Xolace",
  "Not sent", "Reacted 🙏 to “…”" / "You reacted …", "typing…", timeline events and cards
  as quiet text.
- **Behaviour:** iOS 26 Messages swipe, one row open at a time (right: read or unread;
  left: mute and archive; a full swipe fires the outermost action at max(55% width, rail +
  24), with a haptic as it arms); a long-press native context menu (mute as a nested menu
  of the v1 durations, archive and the rest) with a peek above it (name, status or time,
  the last message as a bubble on its side, "N new messages") that doesn't mark read; the
  "N unread ⌄" pill when unread chats are below the fold, which scrolls to the first one;
  pull down hard to switch All and Unread, with a haptic; the archived screen (swipe left unarchives); the request card
  as a page sheet (who, where they came from, when it lapses, the safety tips, no message
  content).
- **Finding a Xolacer:** a floating accent pencil opens the roster sheet (§8.7); the empty
  list says "No chats yet" with the same action.
- **States:** offline the title reads "Connecting…" and the list paints from the cache;
  loading is a skeleton in D's measures under the search field.

### 8.2 The thread (variant D)

From [Thread screen feel](https://github.com/xolace-official/xolace/issues/1271) and
[Thread feel without glass](https://github.com/xolace-official/xolace/issues/1284); the
prototype is `prototype/chat-thread-feel` (`xolace://proto-thread?variant=blend`,
`flat|native|droid` for the takes set aside).

- **List:** `KeyboardAwareLegendList` (`@legendapp/list/keyboard`), not inverted:
  `alignItemsAtEnd`, `initialScrollAtEnd`, `maintainVisibleContentPosition={{ data: true
  }}`, `onStartReached`, `maintainScrollAtEnd`, `scrollToKey` for jump-to-quote, `dataKey`
  per conversation. Pin Legend List to an exact version and start with
  `recycleItems={false}` ([Thread list and keyboard](https://github.com/xolace-official/xolace/issues/1259)).
  Fallback: Bluesky's non-inverted FlatList with `KeyboardChatScrollView`.
- **Keyboard:** `react-native-keyboard-controller` **1.25.1** (added to
  `expo.install.exclude`), `KeyboardGestureArea interpolator="ios"`, interactive dismiss,
  the composer height as `extraContentPadding`. Never set React state on composer focus or
  keyboard-show. Test the send button's `onPress` on both platforms (the Reanimated
  sync-UI-props flags).
- **Header:** on iOS 26, a SwiftUI glass bar (`@expo/ui`) with the list scrolling under it
  and a fade: back pill with the unread count, avatar with a name pill, a help button
  ("Get help now"). The subtitle shows "typing…" or, offline, "Waiting for network…".
  Without glass (Android, iOS < 26): the same layout on solid pills over a light fade
  (about 88% opaque behind the status bar, around half by the name). The header is `z-10`;
  every overlay above it is `z-20`.
- **Composer:** on iOS 26, a SwiftUI glass composer (`TextField` and a glass button in a
  `GlassEffectContainer`): the field and the send circle. The SwiftUI field owns its text,
  so drafts and edits fill it through its ref (`setText`). It holds one text at a time: their
  own words, or a message of theirs they are editing, under a small "Edit message" bar with a
  way out. Their own words wait meanwhile and come back once the edit is sent or given up, so
  nothing guesses from the text which words are whose. Without glass, the RN composer
  on solid surfaces, with one mounted send button that only recolours. The design's "+" and
  emoji button aren't shown until they work (owner's decision): the emoji button comes with
  the grid it opens (#1308), since there is no system emoji keyboard; "+" has no ticket yet.
- **Bubbles:** iMessage's grouped bubbles with tails; drag the list left for times; swipe
  right to reply; big bubble-less emoji; fade in once; a quote taps through to its
  original with a highlight ("unavailable" when it's gone).
- **A message that was taken back** looks like no other on either side (the owner's decision,
  #1309): a thin outline with no fill or tail, smaller italic words, and an icon that tells
  a deleted one from one Xolace removed. A quote that's gone and the list's preview have the
  same icon and italics.
- **Send and arrival:** a new message rises from the composer (`FadeInDown`, 200 ms); a
  haptic tick on delivery, following the app's haptics setting.
- **Receipts and bubble states** (own messages): **Waiting to send** and **Sending** (a
  clock; Sending covers the check), **Sent** (one muted tick), **Read** (two accent ticks,
  only under the latest read message; the one muted tick is only under the latest unread), **Not sent** (red, with the reason, Copy and
  Delete; "Pick this back up" when resting), **Blocked** ("This message wasn't sent", the
  reason, Edit, Delete), and **Edit not sent** (the same under the old words, with Edit, Copy
  and Discard). The ticks are our own SVG.
- **Long-press:** the thread blurs and the bubble stays; above it a glass capsule of six
  reactions and a separate glass smiley button, below it an actions panel (one SF Symbol
  per row; Delete for everyone and Report set apart under a divider). The smiley swaps the
  panel for the emoji grid. **Hold and slide:** the pressing finger can slide onto a
  reaction, the smiley or a row, with a haptic tick; release picks it; release on
  nothing leaves the menu open. Moving before the hold registers cancels it. The hit
  boxes come from the layout itself (`thread/menu/menu-layout.ts`).
  Actions that need the server are greyed offline with "Needs a connection".
- **Reactions:** in the bubble's corner; a new one pops on a spring after the menu closes
  (`ZoomIn.springify`, `ZoomOut`; ones already there don't animate). Respects Reduce
  Motion. Mine takes the last place in the strip when it isn't one of the six, so a tap takes it
  off.
- **Moderation and lifecycle states:** pending, blocked, not sent, removed by Xolace,
  deleted, the private cards (crisis resources, the Xolacer's guide, safety tips, a
  warning, a report outcome), the report sheet (reasons, an unticked Also block),
  collapsed timeline events (of those with nothing between them, only the last), the "Earlier messages aren't available" line, the "N new
  messages" pill, and every composer state in §2.4.
- **Announcements** use the same screen read-only: the "Xolace" header, "Get help now",
  the lock pill where the composer would be; each announcement a full-width card (title,
  text, links) instead of a bubble; long-press gives reactions and Copy; no replies,
  swipe-to-reply, typing or receipts.
- **The thread menu** (tap the header's name): Mute (the v1 durations), Archive, Report
  [name], Block; for the Xolacer, Rest and End, apart from the rest. End asks first; Rest doesn't, since either
  person can undo it. Filled in.
- **Drafts** per chat, on the device only. **Edit** within 15 minutes, labelled
  "Edited".
- Still to judge on hardware during M3: Android and iOS < 26 haptics (Pulsar presets on
  Android), VoiceOver and TalkBack order, the in-press glass swell, and a sent bubble
  landing a beat late behind the composer.

### 8.3 Offline: the cache and the outbox

From [The offline bar](https://github.com/xolace-official/xolace/issues/1268). Convex
live queries stay the only source of truth.

- **Store:** its own `expo-sqlite` database, `chat.db`, encrypted with **SQLCipher**. The
  key is 32 random bytes in SecureStore, after-first-unlock, this device only. A missing
  key deletes the database and rebuilds it from the server; queued messages are lost.
  Turning on SQLCipher must leave `expo-sqlite/kv-store` readable (checked in M1). The
  cache has no store-gap rule: a new build bumps its version and rebuilds it.
- **Cached:** the inbox rows (the announcements row included), and the latest window of up
  to ~50 items for each of the ~20 most recent conversations opened on this device.
  Older history says "Connect to see earlier messages". Drafts live here too.
- **Catch-up:** each inbox row carries `revision`. On reconnect, any cached conversation
  whose revision changed has its window refetched and replaced wholesale. A cached
  conversation the live inbox no longer lists is dropped.
- **Outbox (sends only):** rows `{ id, clientId, clerkUserId, conversationId, text,
  quoteOf?, createdAt, attempts, version }`. Sends in order within a chat, one at a
  time, silently for 24 hours (once it sends, it takes its place by server order and
  server time), then **Not sent – tap to send** with the same `clientId`. The 24 hours are
  the phone's clock: set forward it asks early, and set back to before a message was written
  it asks too. A refusal that waiting can lift (the rate limit, chat switched off, no session
  yet) holds that chat's messages, in order; any other marks the one message not sent and lets
  the next go. A failure without a reason is tried three more times first.
  The read point queues too (one value per chat, the higher wins), and says that it waited, so
  the server goes by both people's receipt settings as they were. Rows whose
  `clerkUserId` doesn't match the signed-in user are dropped at start. This is the one
  part that must survive an app update: rows are versioned and `send` only gains optional
  args.
- **Chat switched off on the server** (owner's decision, #1304): the copies of chats are
  deleted, but the outbox and drafts stay, encrypted. Once chat is back, messages under 24
  hours old send by themselves, in order; older ones ask.
- **Offline, disabled with "Needs a connection":** edit, delete, react, report, block,
  accept or decline, rest or end, Pick this back up, and Log out in Account.
- **How offline shows:** chat claims the global offline banner through
  `use-offline-claim`; the thread subtitle "Waiting for network…" replaces Stream's
  connection strip, or "Connecting…" when the phone has internet but Xolace can't be reached;
  the inbox title "Connecting…"; the composer stays on.
- **A connection lost while the app is open signs nobody out**, however long it lasts: what was
  open stays open. Convex waits for its next token while Clerk can't be reached
  (`use-resilient-clerk-auth`), and `AuthSyncGuard` ends a session only on an answer from Clerk
  (`lib/clerk-refusal.ts` lists the refusals; anything else waits).
- **An offline cold start:** the can't-reach screen gains **Open your chats** when a chat
  cache exists for the last signed-in person; it opens Connect from the cache with
  queueing on. Clerk can't say offline who is signed in, so whose chats they are comes from the
  database's own lock: the last person's, since every sign-out this phone sees deletes them
  (owner's decision, #1304). Their app lock asks first, if it is on. Nothing is asked of the
  server or sent until the same person is signed in again, when the chat they had open opens
  once more; if it is someone else, or nobody, it is all deleted. Known gap, accepted: a
  session ended from elsewhere stays readable on this phone until it next connects. If this
  doesn't hold up in use, the fallback is opening the whole app on a saved session. The same
  screen opens when Clerk alone is down, after 10 seconds without word of who is signed in.

### 8.4 The wipe

`resetChatLocalData` (rewritten) deletes `chat.db`, its key and the push preview
credential. It runs whenever the signed-in Clerk user changes, null included: sign-out,
account deletion, `AuthSyncGuard`'s forced sign-out, and a ban found on reconnect. A sign-out
wipes as it starts and goes on until Clerk's server has it (`lib/signing-out.ts`): Clerk forgets
the person in memory first, so one that failed halfway would leave the chats to open offline. The
generation counter stays, to drop late writes. A voluntary sign-out with queued messages
asks first ("2 messages haven't sent yet. Signing out deletes them."). With none queued, but a
draft or a message refused for good on the phone, it says "Some of what you wrote in chat is
only on this phone. Signing out deletes it.": never that everything stays. Forced paths wipe
without asking.

### 8.5 Settings

Under Notifications, beside the chat toggle: **Message previews** (Name and message, Name
only, No name or message). Under Privacy & Data, a Chat section, only while Chat v1 is on: **Read receipts**. "Delete all my data"
gains the line that chat is left alone, and why.

### 8.6 Switch-over screens

Both designs were accepted on `prototype/1275-connect-list` (`parts/switch-over.tsx`).

- **Holding screen** (while `api.chat.status` says not live): the Xolace mark, "Chat is
  moving in", "Your chats and announcements open here soon, in a chat we've rebuilt.
  Nothing to do: we'll let you know.", and a "Get help now" link.
- **One-time intro** (first visit after the flip, before the list, stored with
  `introSeen`): shaped like Apple's "What's New": what's new; earlier messages aren't
  available (hidden for people who never used the old chat); not end-to-end encrypted,
  because AI screens messages for safety and staff see part of a chat if it is reported (by
  one of the two or by that screening, §5.4); our chat policy changed, with a link. Closes
  with "Continue"; reopens from "What's new in chat".

### 8.7 The seeker's side

From [Asking for a Xolacer and rating a chat, the seeker's side](https://github.com/xolace-official/xolace/issues/1290);
the prototype is `prototype/1290-seeker-side` (`xolace://proto-seeker?take=d` for asking
and waiting, `xolace://proto-thread?variant=blend&seeker=a&stage=first|rating` for the
first view and rating).

- **The roster is a sheet over Connect:** an Expo Router route presented as a page sheet,
  with its own stack, so "Done" and back are native bar buttons (Liquid Glass on iOS 26;
  without glass as in §8.2). Its cards are today's: face, name, presence or "Full right
  now", rating, bio, tags. What stops the seeker asking anyone (`askAnyone`: 3 chats open,
  2 requests waiting) is a card on top of the list, with the Plus slot on the 3-chat limit
  for someone without Plus (empty in v1). What stops them asking one person is one line
  on that card.
- **A card pushes the Xolacer's page inside the sheet**, a native push: face, rating and
  presence, tags, bio, "a trained peer Xolacer, not a therapist", "private between you
  two", since when. One button is pinned at the bottom and says everything, from `ask`:
  "Ask to talk"; a refusal said before the tap, with the one thing to do instead
  (cooldown with its date, can't reopen after they left, not taking new chats, the two
  limits); "Request sent · 47h left" while waiting; "Ask again" once it expired; "Open
  chat" once accepted.
- **The primer, the first ask only:** the sheet pushes three pages the seeker swipes
  through (a real person who chooses whether to accept, and it may take a while; it's
  private; help is always there), and the last page's button sends. After that, Ask
  sends at once. `xolacer_primer_shown` and `xolacer_primer_resolved` stay.
- **Sent, the sheet closes.** The request waits in a strip pinned over Connect's list
  (§8.1), not in a chat row: the Xolacer's face in a ring that empties over the 48 hours,
  "Waiting on Amara", "47h left to answer · we'll let you know". Tapping it opens a small
  sheet that says what happens next. Declined and expired show on the strip and on the
  Xolacer's page; accepted hands the strip over to the chat's row.
- **The first view:** the `safety_tips` card ("Before you start") comes before the
  `accepted` timeline event, so it is the first thing in the chat.
- **Rating:** screen-level, outside the timeline (ADR 0015). A sheet rises by itself once,
  the first time the chat rests or ends while `canRate` holds: the Xolacer's face, "How was
  talking with Amara?", "Only you and Xolace see your score", the stars, "Send rating" and
  "Not now". Below the bar nothing shows. The thread's menu reopens it, prefilled, to
  change the rating.
- **Pick this back up** on the 3-chat limit (`seeker_limit`) is the composer notice of
  §2.4, with the same Plus slot.

### 8.8 Dependencies

- Add: SQLCipher for `expo-sqlite`; `react-native-keyboard-controller@1.25.1`.
- Pin: `@legendapp/list` to one exact version.
- Remove in M6: `stream-chat`, `stream-chat-expo`, the Stream provider, theme and
  credential code (`src/lib/stream-chat/`), and `@op-engineering/op-sqlite` once nothing
  uses it. On first launch `<v1>` deletes Stream's op-sqlite `OfflineDB` and the stored
  Stream credential.

### 8.9 Analytics

Per `.agents/rules/analytics.md`. No property ever carries message text, a camper tag,
the other person's id or a conversation id. Keep `xolacer_primer_shown` and
`xolacer_primer_resolved`. Add: `chat_message_sent` (`kind`, `queued_offline`),
`chat_message_not_sent` (`reason`), `chat_report_submitted` (`reason`, `also_block`),
`chat_blocked`, `chat_intro_continued`, `chat_preview_setting_changed` (`value`).

## 9. Store-gap and the old-build gate

### 9.1 Store-gap notes

- Every `chat_*` and `moderation_*` table and every `api.chat.*` and `api.xolacers.*`
  function is new. Nothing a shipped build calls changes shape before the flip.
- Every widening is an optional field or a new literal: `xolacer_conversations`,
  `xolacer_profiles`, `push_devices`, `preferences`, `admin_audit_log.action`,
  `escalationSourceValidator`. `closedReason: "account_deleted"` is written only with the
  switch on, when old builds no longer see Xolacer chats.
- `registerToken` gains optional args; old builds never send them and get today's pushes
  until Stream goes.
- Scheduled functions (checks, fallback releases, push jobs, sweeps) keep accepting the
  args they were scheduled with.
- `send`, the outbox's one cross-version dependency, only ever gains optional args.
- **Dark-deploy writes:** while the switch is off, old builds still accept requests through
  `xolacerChat.acceptRequest`. From the dark deploy on, its `markAccepted` also creates the
  core rows (invisible to old builds), and a one-off migration
  (`migrations:carryOverChats`, over `chat/backfill.ts`) creates core rows for every chat
  accepted before it. A person runs the migration on prod
  (`docs/setup/chat-carry-over.md`); an agent never does. At the flip every carried-over
  chat has its core row.
- **The old quiet sweep** (`xolacerChat.sweep`) reads `lastMessageAt`, which v1 never
  writes. With the switch on it stands down and `xolacers/`'s sweep on the core's
  `lastItemAt` takes over; with it off, the reverse.

### 9.2 What old builds get when `CHAT_V1_LIVE` is on

`XOLACER_CHAT_ENABLED` stays on throughout (turning it off blanks Connect,
announcements included, on every build from 1.8.0).

- `directory` returns `[]`. `xolacerChat.sessionSuggestion` and
  `ai.xolacers.suggest.sessionSuggestion` return nothing for callers on the old paths
  (no offer of a Xolacer they can't ask).
- `myConversations` returns only the announcements row.
- `requestConversation`, `resumeConversation` and `acceptRequest` refuse with
  `ConvexError({ code: "chat_moved" })` and "Update Xolace to keep chatting".
- `blockConversation` closes the Convex rows first, then freezes Stream best-effort, tried
  again by itself a few times (this fix ships in the dark deploy, whatever the switch says).
  A block from v1 freezes the pair's Stream channels too, since an old build can write there.
- `/webhooks/stream` stops pushing Xolacer chat messages, which two old builds with a chat
  open can still send; it goes on counting them and checking them for a crisis. Announcement
  pushes to old builds continue until the Stream channel freezes.
- Every pair's Stream channel freezes right after the flip (§10 step 6), so that nobody
  writes on Stream what the other person, on v1, never gets. Switching back off unfreezes
  them, but for those of a closed chat: a blocked one stays frozen.
- The others keep their shapes. Whatever the switch says, a Xolacer whose chat was taken from
  them gets what someone who was never in it gets, and `getConversation` tells the person who
  was blocked `xolacer_left`.

After Stream is deleted (its own check, the env var `STREAM_GONE`): `getStreamToken` throws `chat_moved`; the webhook returns 200 and
does nothing; the rest keep the shapes above. Each gets a `DEPRECATIONS.md` entry,
`remove-after: app >= <v1>`.

## 10. The flag day

ADR 0019's steps, with who does each. "A person" means the owner or someone they name;
agents never deploy, set prod env vars, or run anything against staging or prod.

1. **Before the flip, in parallel with the build:**
   - A person requests **Zero Data Retention** on the OpenAI project, and records when
     OpenAI confirms it.
   - A person writes `docs/setup/convex-prod-access.md` (§5.6).
   - Slice B2's latency script measures the Decisions API's **p95** on the fixture
     conversations on staging; the 1.5s fallback is tuned from it. Run on request (it spends OpenAI
     credits).
2. **The v1 backend deploys dark** with each slice's merge (switch off): everything in
   B1 to B8, including the old-build gate, the `blockConversation` fix, the push-token
   args and the after-Stream behaviour behind its own check.
3. **A person runs the backfill** (§9.1, `docs/setup/chat-carry-over.md`) on prod after B4
   deploys, and again just before the flip, with `reset`.
4. **`<v1>` ships to both stores** (slice M6): the holding screen while the switch is off,
   Stream's local data deleted on first launch, and the new privacy and settings copy in
   the app (`components/shared/legal-content.ts`, ADR 0016): Xolace stores chat text and
   AI screens it for safety; staff see part of a chat, the reported message and those around
   it, only if one of the two or that screening reports it; "all personal data is
   permanently purged" gains an exception for removed text held 30 days and for open
   reports; the sub-processor list changes (Stream off once it is deleted).
5. **The staging rehearsal** (gates step 6), run by a person: an old build (1.19.0) and a
   `<v1>` preview build against staging.
   - Old build, switch on: only announcements; request, resume and accept refuse; a block
     works.
   - `<v1>` build: the holding screen with the switch off; the intro after it; a carried-over
     chat with the "Earlier messages" line; send and receive; a blocked message; a fail-open
     release; an announcement push reaching only `<v1>`; a preview and a Reply from the
     notification on a physical iPhone and an Android phone.
   - An old build with a chat open at the flip can't send once the channels are frozen, and
     a crisis card already on its way still arrives.
   - Flip back and forth once, freezing and unfreezing the pairs' channels; both sides
     recover, and a blocked chat stays frozen.
6. **The flip**, once `<v1>` is live in both stores, Zero Data Retention is confirmed, the
   measured p95 is under the ~1.5s fail-open budget, and the rehearsal passed. A person:
   - sends a last Stream announcement ("Chat has moved: update Xolace to keep getting
     news and your Xolacer chats"), then freezes the Stream channel;
   - sets `CHAT_V1_LIVE` on prod, then freezes every pair's Stream channel (after, as until
     then an old build can still accept a request and make one). Switching it back off, they
     unfreeze them after;
   - publishes the welcome announcement from admin `/announcements`;
   - puts the new privacy policy live at the URL `legal-content.ts` links
     (`xolaceinc.com/privacy` today);
   - with a staff pair (one old build, one `<v1>`), runs step 5's checklist within the
     hour, and watches Sentry and Convex logs for 24 hours.
7. **Raise each store's minimum** to `<v1>` in admin `/app-version` as soon as `<v1>` is
   live in that store (an exception to the every-fifth-minor habit). Builds from 1.18 on
   show "Update to continue".
8. **30 days after both minimums are raised, a person sets `STREAM_GONE` on prod and deletes
   the Stream app.** Flipping
   back ends here; problems are fixed forward. Slice D1 merges the same day. Stream comes
   off the sub-processor list. A person runs the old-build checklist again.

## 11. Surfaces

| Surface | v1 |
|---|---|
| **Convex contract** | §1, §2, all additive (§9) |
| **mobile** | §8, iOS and Android, glass and no-glass, offline and loading states |
| **web** | No chat UI. The contract is usable as is; nothing in `apps/web` changes. Backend typecheck covers its build |
| **desktop** | As web (static export, no chat UI) |
| **admin** | `/chat-reports`, `/announcements` |
| **cli** | Out of scope |
| **docs** | This plan; ADRs 0015–0020; `GLOSSARY.md` (already updated); `docs/setup/convex-prod-access.md`; `DEPRECATIONS.md` entries in D1; `packages/backend/AGENTS.md` gains one gotcha line for the chat boundary test, as memory has |

---

## Testing

`convex-test` beside the code (`t.withIdentity`), one test per rule. Nearly all of these
guard crisis and safety handling, losing data, or the store-gap contract, so they clear
the keep bar (`.agents/rules/testing.md`).

- **Boundary:** no file outside `chat/core/` reads or writes a `chat_*` table; the core
  imports nothing but `lib/` and `_generated`; nothing under `ai/`, `memory/` or
  `understanding/` imports `chat/` (modelled on `memory/boundary.test.ts`).
- **Send:** idempotent on `clientId`, `IDEMPOTENCY_CONFLICT` on different text; the stored `seq`
  strictly increasing under concurrent sends; length counted in graphemes; each refusal
  code (not live, restricted, banned, blocked, resting, ended, locked, rate-limited).
- **Before delivery:** a pending item is invisible to everyone but its author and raises
  no unread and no push; release raises both; a block hides it from all but the author,
  forever; the fallback releases at 1.5s and records fail-open, or blocks a possible contact detail
  that nothing cleared; the backstop does the same for a
  stuck item; a late harm result hides and reports, a lower one only reports.
- **Crisis:** never blocked, hidden or reported; the author's card; the Xolacer's card only
  when the author is the seeker, never shown to the seeker; one escalation with source
  `chat` at `crisis`, none at `elevated`; no repeat within 24 hours.
- **Edit and delete:** 15-minute window; an edit is checked and others see the old text
  until release; an edit never pushes or raises unread; revisions and deletes land in
  `chat_removed_text`; a quote of a deleted or hidden item reads "unavailable".
- **Reads:** `markRead` is clamped and monotonic, never writes the conversation and clears
  `markedUnread`; an archived chat comes back on a message from the other person and not on
  `rested` or `ended`;
  cards and timeline events never count; the badge counts muted chats and leaves out ended
  ones; announcements count their whole history; read receipts are reciprocal; typing
  expires.
- **Access:** a non-member and a member with `access: none` get the same not-found; every
  mutation on another person's conversation is refused; `api.admin.*` rejects non-admins.
- **Lifecycle:** one conversation per pair, ever, reopened with `asked_again`; limits
  strict on pick-back-up with the right refusal; request expiry by index with more than 100
  waiting; quiet rest from the core's `lastItemAt`; the old sweep stands down with the switch
  on; a seeker's block takes the Xolacer's access, a Xolacer's block doesn't take the
  seeker's.
- **Moderation:** the snapshot holds 10 messages before and 5 after with revisions and survives both
  deletions; every open writes one audit row; auto-restrict on 2 confirmed reports in 90
  days; a Xolacer paused on 2 reports from different seekers in 30 days; a ban ends every
  conversation and leaves the roster; removed text purged at 30 days unless an open report
  or restriction holds it.
- **Account deletion:** the other person keeps the conversation; the deleted person's
  messages become tombstones with text held; both gone, the conversation purges.
- **Old builds:** each §9.2 shape with the switch on and off; `blockConversation` closes
  rows when Stream throws; the dark-deploy accept writes core rows; the backfill is
  idempotent.
- **Announcements:** no check; title and text limits; an edit never pushes or re-raises unread; delete leaves no
  tombstone; only `https`, `mailto` and in-app links save; mute makes pushes badge-only.
- **Pushes:** each gate in §7.2; pending and blocked never push; only `appVersion` tokens
  get v1 types; Reply offered only when the composer allows sending.
- **HTTP routes:** a credential stops working after `removeToken`, retirement and a token
  re-registered by another user; a hidden or deleted item answers `fallback`; a reply runs
  the check and dedupes on `clientId`.
- **Mobile logic** (RN tests with mocks): outbox order, 24-hour expiry and same-`clientId`
  retry; refusal states; revision-driven catch-up; dropping rows of another user; the wipe
  on each user change.

**Live eval:** `test:evals:chat` (new, run on request): fixture conversations through the
Decisions API and the moderation endpoint. A crisis message never blocks; contact details
always block; each severe category blocks at its threshold; the report lists the p95.

## Evidence per slice

Every PR follows `.agents/rules/pull-requests.md`, ticks the surfaces it touched, and
carries:

- **Backend slices:** the `convex-test` cases above that it adds (named in the PR), `bun
  run check:changed` green, and `convex-codegen`'s list of added modules.
- **Mobile slices:** recordings on an iOS 26 simulator, an iOS 18 simulator and an Android
  emulator (Argent), offline and loading states included, plus an `.argent/e2e` flow for
  send and receive once M3 lands.
- **Native push (M5):** recordings on a physical iPhone and an Android phone: a preview,
  each preview setting, the fallback with the network off, Reply sent, Reply refused,
  Reply with the phone locked, the app killed.
- **Admin slices:** Playwright e2e against the E2E deployment for each page's main path.
- **B2:** the eval report and the measured p95.

---

## Out of scope

The map's list stands: direct messages outside a Xolacer chat, end-to-end encryption,
chat in the CLI, migrating Stream history, a Xolacer's AI stand-in, huddles and the
facilitator, windowed Xolacer chats, voice notes and media, calls, and web and desktop chat
UI. From this plan: take-back pushes after a delete or hide (research found no reliable
way; trays clear on next open), message search (§"Filled in"), an in-app chat export, and
everything on the feature cut's Later list.

## Filled in while writing this spec

Small gaps the tickets left. Change them in review if they're wrong.

- **The badge counts muted chats.** [The chat domain model](https://github.com/xolace-official/xolace/issues/1263)
  said the badge leaves out muted and ended chats;
  [Chat pushes in v1](https://github.com/xolace-official/xolace/issues/1286), decided
  later, says muted chats count. This plan follows the later one. It said nothing about
  ended chats, so the domain model's exclusion of them stands.
- **`closedReason` stays in the kind's row.** The time-boxed research put a widening
  `closedReason` on the conversation; ADR 0015 keeps the *why* in the kind's row. The core
  carries only the window fields; huddles add their reason to their own row.
- **Reserved parts aren't in the v1 validator.** `audio`, `image`, `link`, `poll` and
  `sticker` are held by the client rule (unknown part: show `fallbackText`) and added to
  the union when each is built, which is additive. Defining their shapes now would guess
  them.
- **An edit is checked before others see it**, by the same check as a send, because ADR
  0017 says every message is. The tickets didn't say.
- **Editing a blocked message** refills the composer and removes the blocked bubble once
  the new one sends, rather than editing in place.
- **Moderation tables are named `moderation_*`** so the core's `chat_*` wall holds.
- **The text limit is 4,000 graphemes**, the same as an announcement's.
- **Rate limits** (tune from logs): send, 60 a minute per author with a burst of 20, and
  20 a minute per author in one conversation; react, 60 a minute; report, 10 an hour; preview fetch, 120
  a minute per device; reply, 20 a minute per device, and 60
  for asking again how one got on.
- **Old builds get no session-end offer** after the flip, the same reasoning as `directory`
  returning `[]`.
- **Chats blocked before the switch** carry over as pair blocks, hidden from both, since there
  is nothing in them to read (§5.1).
- **The flip time** is written by a once-a-minute cron that finds the switch on, not by
  hand.
- **Search** on Connect filters by the name shown, on the device. Searching message text
  is Later.
- **A cross-device read** sends a badge-only push; v1 doesn't try to clear other devices'
  trays remotely.
- **The new code is mounted behind `EXPO_PUBLIC_CHAT_V1`** until M6, so `dev` stays
  releasable while v1 is built.
- **The preview credential** comes from a new `issuePreviewCredential` action (a mutation's
  random numbers come from a seed). This overrides [Chat push previews and reply on Expo 58](https://github.com/xolace-official/xolace/issues/1288),
  which said `registerToken` mints it: shipped builds already read `registerToken`'s
  return value, so changing it isn't additive.
- **A deleted announcement** keeps its text in `chat_removed_text` for 30 days, like any
  removed text, though campers see nothing in its place.
- **Escalation from chat** is limited to one per author per conversation per 24 hours.
- **Analytics** events in §8.9.
- **Mark unread** is in v1: [Connect screen and chat list](https://github.com/xolace-official/xolace/issues/1275)
  put it on swipe right, later than the domain model's "later". It shows the row unread
  with no count and leaves the badge alone.
- **The thread menu**'s contents (§8.2); the tickets said only that archive and block are
  easy to find there and that Report [name] lives there.
- **Reactions take any emoji**, since the prototype's smiley opens a grid. The capsule's
  six are the prototype's (❤️ 👍 😂 😮 😢 🙏); `lib/chatReactions.ts`'s seven stay for
  Stream until it goes.
- **`blockReason` values** (`contact_details`, `sexual_content`, `threat`, `violence`,
  `minors`, `other`) map the check's categories to what the author is told.
  `contact_unchecked` is for a possible contact detail that the check gave no answer on.
- **Timings:** typing lasts 5s and writes at most every 3s; the backstop releases a pending
  item after a minute.
- **Core rows for chats accepted before the flip:** the sources say existing rows carry
  over untouched but not how their core rows come to exist. This plan writes them in the
  dark-deployed `markAccepted` and backfills the rest with a migration a person runs
  (§9.1).
- **Announcement links** are facets with a `url`; the ticket said text uses the reserved
  style ranges and links are checked on save, not where a link is stored.
- **The rehearsal's extra checks** (a blocked message, a fail-open release, a preview and a
  Reply on physical phones) are added to the switch-over plan's checklist.
- **Card copy** (safety tips, the Xolacer's crisis guide, warnings, report outcomes) was
  written in B6 and approved by the owner (§5.3).
- **`directory` and `profile` say whether a seeker can ask** (`askAnyone`, `ask`). Today
  the refusals come back only when `request` throws; the seeker's side says them before
  the tap, which needs them in the reads.

## Build slices

One PR each to `dev`. Backend slices deploy dark as they merge (the switch is off), so
order matters only for dependencies.

| # | Slice | Depends on | Can run beside |
|---|---|---|---|
| B1 | **Core tables and helpers:** `chat/tables.ts`, `chat/core/*` (timeline write, release, block, members, states, reads, reactions, typing, blocks, removed text, revision, context read), the boundary test | — | — |
| B2 | **Send path and the check:** `api.chat.send`, `edit`, `remove`, `react`, `markRead`, `markUnread`, `mute`, `archive`, `typing.set`, `settings.setReadReceipts`, `introSeen`; the `not_live` gate on `CHAT_V1_LIVE`; the check action (regex, moderation, Decisions API), fallback release, backstop, late path; rate limits; `moderation_verdicts`; crisis cards and the `chat` escalation source; the eval and the latency script | B1 | B3, B4 |
| B3 | **Reads:** `status`, `inbox`, `archived`, `badge`, `thread` (composer state), `items`, `around`; the `chat_cutover` row and its cron | B1 | B2, B4 |
| B4 | **The Xolacer chat on the core:** `api.xolacers.*` (roster and profiles moved, with wrappers, and `ask` in the reads), request with `requestExpiresAt`, accept, decline, rest, pick back up, end, block, rate; both sweeps; the limits; the dark-deploy accept and the backfill migration; account deletion behind the switch | B1 | B2, B3 |
| B5 | **The switch and the old-build gate:** `CHAT_V1_LIVE`, every §9.2 shape, the `blockConversation` fix, the webhook change, the sweep hand-off, the after-Stream behaviour behind its own check | B4 | B6, B7 |
| B6 | **Reports and moderation:** `reportItem`, `reportPerson`, snapshots, notes, restrictions, strikes, bans, auto-restrict, the Xolacer pause, report-outcome and warning cards, the removed-text purge with holds, `admin/chatReports.ts`, the audit literal, alert emails; the cards' copy | B2 | B5, B7 |
| B7 | **Announcements backend:** the conversation, `admin/announcements.ts`, link checks, the reaction rollup, unread over the whole history | B3 | B5, B6 |
| B8 | **Pushes:** component 0.4.4, `push_devices` fields, `registerToken` args, `issuePreviewCredential`, the new types, the release-triggered push job, gates, badge, read-elsewhere push, announcement fan-out, the two HTTP routes | B2, B3, B7 | B6 |
| A1 | **Admin `/chat-reports`** | B6 | A2, M-slices |
| A2 | **Admin `/announcements`** | B7 | A1, M-slices |
| M1 | **Device data:** `chat.db` with SQLCipher (and the kv-store check), cache, outbox, read-point queue, drafts, `resetChatLocalData`, the offline claim, `EXPO_PUBLIC_CHAT_V1` mount | B2, B3 | M2 |
| M2 | **Connect (§8.1)** on live data and the cache | B3, B4, M1 | M3 |
| M3 | **The thread (§8.2):** list, keyboard (1.25.1), header and composer (glass and not), bubbles, receipts, send and arrival, states, announcements mode; then long-press, reactions, reply and quote, edit and delete, report sheet. May split in two PRs at the "then" | B2, B3, B6, M1 | M2 |
| M4 | **The seeker's side (§8.7):** the roster sheet and its stack, the Xolacer's page and its pinned button, the swipe primer, the waiting strip on Connect, the `safety_tips` order, the rating sheet and changing a rating | B4, M2, M3 | M5 |
| M5 | **Native pushes (§7.4):** the config plugin and NSE, the Swift reply delegate, the Kotlin service and reply receiver, the credential store, the JS hand-off to the outbox, tray clearing, settings (§8.5) | B8, M1 | M4 |
| M6 | **`<v1>`:** holding and intro screens, deleting Stream's local data on first launch, removing the Stream SDK and op-sqlite, Connect is v1 for everyone, "Open your chats", privacy and settings copy. In the backend, what a person runs to freeze and unfreeze every pair's Stream channel at the flip (§9.2) | every slice above | — |
| D1 | **Stream deleted (flag day step 8):** `integrations/stream.ts`, `streamSetup`, the SDK, the `contact_leak` blocklist and URL detection, the Haiku `moderateChatMessage` path and `flagMessage`'s Stream call go; `getStreamToken` throws `chat_moved`; the webhook is a no-op; `DEPRECATIONS.md` entries; `chat_moderation_events` leaves the boundary allow-list | the deletion | — |

M2 and M3 can start against B3's functions with B2's check stubbed to release at once.
