# Chat v1: scale architecture from Signal-Server, Mattermost, Rocket.Chat and Bluesky

Researched 2026-12-20 for [#1258](https://github.com/xolace-official/xolace/issues/1258)
(map: [#1256](https://github.com/xolace-official/xolace/issues/1256)). Research to inform
decisions, not a decision. Convex limits change; re-check them before building.

**Question.** How do these chat backends handle message ordering, fan-out, read state
and unread counts, rate limits, and retention and deletion at scale? How does each
pattern map onto Convex's limits: OCC conflicts on hot documents, per-function read
limits, reactive paginated queries, the scheduler and the workpool? Which patterns
should a Convex chat core adopt, given that it must later carry **huddles** (small
time-boxed group chats with an AI facilitator) and **announcements** (one staff writer,
every user reads)?

**Builds on** [../in-house-chat.md](../in-house-chat.md). That doc already covers the
client-side lessons from these apps (membership-row read state, client ids, tombstones,
content-free pushes; "Lessons from the sample apps"), the candidate schema and send
path, and a first pass at Convex limits ("Scale"). This doc goes into the server and
data side and does not repeat that material.

**Sources and tags.**
- **[V]** means checked this session in source code or on Convex's own docs or
  component READMEs.
- **[I]** means inferred, for example a server contract worked out from a client.
- **[U]** means unverified.
- Sample-app paths are relative to `/Users/nathan/Developer/XolaceInc/sample apps/`.
  `SS/` is short for
  `Signal-Server-main/service/src/main/java/org/whispersystems/textsecuregcm/`.
- Mattermost and Rocket.Chat are **clients only**, so their server behaviour is
  inferred from the endpoints and events the clients use.
- Bluesky's chat lexicons are vendored as JSON under `social-app-main/lexicons/chat/bsky/`.
- **Signal-Server.** This copy has finished moving message storage from Redis and
  DynamoDB to **FoundationDB**. The Redis classes older write-ups describe
  (`MessagesCache`, `MessagePersister`) are gone [V].

**Terms.** Huddle, announcement and Xolacer chat follow the map issue. They are not in
`GLOSSARY.md` yet as of `df35e3470`.

## TL;DR

1. **Order by a server sequence, never a clock.**
   - Signal orders each device's queue by database commit order. Bluesky gives every
     message and event an opaque, comparable `rev`.
   - Mattermost and Rocket.Chat order by millisecond timestamps with no tie-breaker.
     Both clients also leak the device clock into ordering or read marks.
   - In Convex: a per-conversation `seq` assigned in the send mutation, paged through
     an index on `(conversationId, seq)`. Convex appends `_creationTime` to every index
     as a tie-breaker, so a single-writer feed can skip `seq` entirely.
2. **Store each message once and let reactive queries do the fan-out (fan-out on read).**
   - Signal writes one copy per device because of E2EE. Bluesky writes one entry per
     member into a per-user event log because clients poll.
   - Neither reason applies on Convex: a write invalidates every subscription whose read
     set covers it.
   - Fan-out on write remains only for **pushes**, run as a paginated or workpool job.
3. **Keep read state as counters, and mark read by message id, not by the
   conversation.**
   - Unread is the conversation's count minus the member's count (Mattermost).
   - Mark-read takes `upToMessageId` (Bluesky `updateRead`, Rocket.Chat `{until}`). It
     reads that message's counted index and raises the member's count. It never reads
     or writes the hot conversation document, so read receipts never conflict with
     sends.
   - Count the badge in **conversations, capped** (Bluesky: muted convos excluded,
     capped at 100), not in messages.
4. **Rate limits are token buckets with several keys** (sender, sender→conversation,
   conversation inbound).
   - They return a structured retry-after and log abuse for moderators.
   - On Convex the per-conversation bucket also protects the conversation document from
     an OCC retry storm.
5. **Deletion is a watermark or a tombstone first and a batched purge later.**
   - Status clears history by a per-chat clock watermark. Rocket.Chat prunes with one
     predicate event. Signal expires messages with a crawler that range-clears in
     batches.
   - On Convex, per-member `joinedAtSeq` and `clearedBeforeSeq` become the **lower
     bound of the index range**, so hidden rows are never scanned.
   - Hard deletes run as self-rescheduling batches that respect transaction metrics,
     and only on closed conversations.
6. **Announcements are the one wide shape**, and they work only if the documents every
   reader watches are written rarely.
   - Keep reactions and their counts off the announcement and channel documents.
     Store one row per user, and roll counts up into the post on a schedule.
   - Push fan-out goes through a workpool.

## How each backend does it

### Ordering

| System | What orders messages | Ties and clock skew | Source |
|---|---|---|---|
| **Signal-Server** | Each device queue is keyed `M/{aci}/{deviceId}/Q/{versionstamp}`, inserted with `SET_VERSIONSTAMPED_KEY`, so order is FDB commit order. There is **no per-conversation sequence**. `server_timestamp` comes from `clock.millis()`; the client's timestamp is passed through untouched | The commit version is unique, so there are no ties. While a queue is moving between shards, streams are merged by `server_timestamp`, and the code accepts slight misordering then | `SS/storage/foundationdb/package-info.java:18-29`; `SS/storage/foundationdb/FoundationDbMessageStore.java:361-363`; `SS/entities/IncomingMessage.java:52`; `SS/storage/foundationdb/FoundationDbMessageStream.java:61-62` [V] |
| **Bluesky chat** | Every `messageView`, `deletedMessageView`, `systemMessageView`, `convoView` and log event has a required opaque `rev`, separate from `sentAt`. The history cursor and the event-log cursor are both revs | The client compares revs as plain strings ("revs are fixed-width") and drops events with `rev ≤ latestRev`. Whether a rev is a TID is not stated [U] | `lexicons/chat/bsky/convo/defs.json:42-53,183-195`; `src/state/queries/messages/list-conversations.tsx:975-977`; `src/state/messages/convo/agent.ts:1066-1083` [V] |
| **Mattermost** | The server stamps `create_at`: the client sends `create_at: 0`. Pages arrive as an `order` array of ids plus `prev_post_id` | Local queries sort by `create_at` only, with no id tie-breaker. Thread mark-read sends the device's `Date.now()` as the read timestamp, so a skewed device clock marks threads read at the wrong point | `app/actions/remote/post.ts:89-102`; `types/api/posts.d.ts:149-153`; `app/queries/servers/post.ts:148,194`; `app/actions/remote/thread.ts:132-139` [V] |
| **Rocket.Chat** | `ts` desc. The client sets `ts` from `new Date()` and keeps it until the server echo overwrites it | Load-more stubs sit at `ts − 1 ms`, and duplicates are removed by `_id`. The room-list cursor `roomsUpdatedAt` is the **client** clock | `app/lib/methods/sendMessage.ts:114,124`; `app/views/RoomView/List/hooks/useMessages.ts:63`; `app/sagas/rooms.ts:50,68` [V] |
| **Status** | A Lamport `clock` per message, plus a `timestamp` | Peer-to-peer, so there is no server order to lean on | `status-app-master/src/app_service/service/message/dto/message.nim:104,113` [V] |

**Lesson.** The two server-ordered designs (Signal, Bluesky) never need a tie-breaker.
The two timestamp-ordered ones carry workarounds for ties and skew. Wherever a client
clock is used as a cursor or read mark, it is a latent bug.

### Fan-out and delivery

| System | Shape | Detail | Source |
|---|---|---|---|
| **Signal-Server** | **Fan-out on write, one copy per recipient device** | The sender supplies one envelope per device; the server returns 409 or 410 if the device set is wrong. Group sends (`PUT /v1/messages/multi_recipient`) write one envelope per recipient device, grouped by shard into transactions of about 1 MB. The server keeps **no group membership** | `SS/push/MessageSender.java:132-139`; `SS/controllers/MessageController.java:434-515`; `SS/storage/foundationdb/FoundationDbMessageStore.java:101,232-261` [V] |
| | Live delivery | Each insert bumps a per-account watch key. A connected stream drains the backlog, sends `queue/empty`, then loops watch → read → publish | `FoundationDbMessageStore.java:378-383`; `FoundationDbMessagePublisher.java:469-491` [V] |
| | Push fallback | Push is sent only when the device isn't present. Ephemeral messages are never stored for absent devices. Background pushes are limited to 1 per 20 min per device. Payloads carry no content, and urgent pushes share collapse id `incoming-message` | `MessageSender.java:139-148`; `PushNotificationScheduler.java:79`; `APNSender.java:42-49,130-132`; `FcmSender.java:95-118` [V] |
| **Bluesky chat** | **Fan-out on write into a per-user event log** | `getLog` returns about 30 event types phrased per viewer ("the viewer muted…"; "Only the owner gets this"), so each member's log holds different events for one action. Events embed full views. Clients **poll**: 4 s for an open convo, 30 s for the list, 60 s default, 5 min in the background. After 3 full catch-up pages the client declares a gap and resyncs | `lexicons/chat/bsky/convo/getLog.json:16-46`; `defs.json:273,342,701,963`; `src/state/messages/events/const.ts:1-11`; `src/state/messages/convo/const.ts:3-5`; `src/state/messages/events/agent.ts:403-419` [V] |
| **Mattermost** | **Store once; one socket per user; the server filters each event by `broadcast{user_id, channel_id, team_id, omit_users}`** | `posted` carries the full post and the **server-computed** `mentions` list, so the client only adds 1 to its counts. Socket messages carry `seq`; a skipped seq or a new `connection_id` triggers a full REST resync. In large channels, typing stops at `MaxNotificationsPerChannel`, and an `@all` warning appears above 5 members | `types/api/websocket.d.ts:4-16`; `app/actions/websocket/posts.ts:71,175-192`; `app/client/websocket/index.ts:331-368`; `app/components/post_draft/post_input/post_input.tsx:271-279` [V] |
| **Rocket.Chat** | **Store once; a per-room stream only for the open room; a per-user stream for everything else** | `stream-room-messages/<rid>` carries the full message. `stream-notify-user/<uid>` carries `subscriptions-changed` and `rooms-changed` with full documents, so the room list is fed from the room's `lastMessage`. The `broadcast` and `ro` room flags only gate posting | `app/lib/services/sdk.ts:233-249`; `app/lib/methods/subscriptions/rooms.ts:333-396`; `app/lib/methods/helpers/isReadOnly.ts:19-37` [V] |

**Lesson.** Fan-out on write exists for reasons Xolace doesn't have:
- Signal can't share ciphertext across devices.
- Bluesky's clients poll a log.

The two server-readable systems store each message once and fan out notifications of
the change. Convex's subscriptions are exactly that notification layer.

### Read state and unread counts

| System | Model | Badge | Source |
|---|---|---|---|
| **Signal-Server** | **None on the server.** Read receipts are ordinary encrypted messages. The server's only receipt is a delivery receipt, generated when the client acks and the server deletes the message from the queue | Client-side | `SS/websocket/WebSocketConnection.java:273-282`; `SS/push/ReceiptSender.java:45-72` [V] |
| **Mattermost** | `unread = total_msg_count[_root] − msg_count[_root]`, with mention, root-mention and urgent-mention counts kept by the server. Threads have their own `unread_replies` and `unread_mentions`. `set_unread` returns the recomputed counts. `view` with `channel_id = ''` clears the user's active channel, which the server probably uses to suppress pushes [I] | The client sums channel and thread mentions. Channels set to `mark_unread='mention'` don't add to the dot | `types/api/channels.d.ts:34-37,72-93`; `app/actions/websocket/posts.ts:390-433`; `app/actions/remote/channel.ts:772-776`; `app/queries/servers/team.ts:417-438` [V] |
| **Rocket.Chat** | The subscription row holds `ls`, `lr`, `alert`, `unread`, `userMentions`, `groupMentions`, and `tunread[]` (thread ids, not counts). `subscriptions.read`, debounced 300 ms, fires on every incoming message while the room is open. Read receipts are `messagesRead {until}` | Number = `unread \|\| tunread.length`; colour by mention priority. `hideUnreadStatus` leaves only direct mentions | `app/definitions/ISubscription.ts:48-66`; `app/lib/methods/subscriptions/room.ts:140-143,219-221`; `app/containers/UnreadBadge/index.tsx:54-60` [V] |
| **Bluesky chat** | `convoView.unreadCount` (messages). `updateRead(convoId, messageId?)` marks read **up to a message** and writes `logReadConvo` to the reader's own log so their other devices sync. `updateAllRead` returns `updatedCount` | `getUnreadCounts` returns **conversations, not messages**: `unreadAcceptedConvos` and `unreadRequestConvos`, each "Capped at 100". Muted and locked convos are excluded, and so are convos with blocked or deactivated peers | `lexicons/chat/bsky/convo/updateRead.json:9-43`; `defs.json:344-367`; `convo/getUnreadCounts.json:14-36` [V] |
| **Status** | Per chat: `readMessagesAtClockValue` (watermark), `unviewedMessagesCount` and `unviewedMentionsCount`. `markMessageAsUnread` returns the new counts | Per-section totals | `src/app_service/service/chat/dto/chat.nim:75-101`; `src/backend/messages.nim:44-46` [V] |

### Rate and size limits

| System | Limits | On exceed | Source |
|---|---|---|---|
| **Signal-Server** | Named token buckets in one enum: `messages` 60/s, `stories` 5000/8 s, `inboundMessageBytes` 128 MiB. Keyed by **sender→recipient pair** (`src__dst`), by **recipient** (inbound bytes) or by **IP**. Implemented as a Redis Lua token bucket that refills on read and deletes keys at full capacity. Each limiter is `failOpen` or not. Limits can be overridden through dynamic config without a deploy. A pluggable `SpamChecker` runs on every send (a no-op in this repo) | HTTP 429 with `Retry-After` = shortfall ÷ refill rate | `SS/limits/RateLimiters.java:24-28,52`; `resources/lua/validate_rate_limit.lua:9-66`; `SS/limits/RateLimiter.java:41-42`; `SS/mappers/RateLimitExceededExceptionMapper.java:20-38`; `MessageController.java:352-361` [V] |
| **Bluesky chat** | Text up to 1000 graphemes / 10000 bytes. `sendMessageBatch` up to 100 items. Pages up to 100. Group member limit sent at runtime as `groupMemberLimit` (the schema allows 10,000; "Bluesky currently supports up to 100"). The server logs `eventRateLimitExceeded {actorDid, endpoint}` to its **moderation stream** | The client treats a 429 as a recoverable network error | `defs.json:375-378`; `sendMessageBatch.json:13-20`; `actor/getStatus.json:23-25`; `group/createGroup.json:26-27`; `moderation/subscribeModEvents.json:293-320` [V] |
| **Mattermost** | `MaxPostSize` (falls back to 4000) and `MaxNotificationsPerChannel` come from server config | No 429 handling in the REST layer; a native retry with exponential backoff | `app/constants/post_draft.ts:4`; `app/managers/network_manager.ts:68-73` [V] |
| **Rocket.Chat** | Server-side, not visible in the client | The client regex-parses `[error-too-many-requests]` and the seconds out of the **error text** | `app/lib/methods/helpers/info.ts:13-18` [V] |

### Retention and deletion

| System | Mechanism | Source |
|---|---|---|
| **Signal-Server** | No per-row TTL. `ClearExpiredFoundationDbMessagesCommand` crawls accounts 10,000 at a time and issues **one range clear per device** for everything older than `--message-ttl-days`. A "versionstamp clock" maps wall-clock time to versionstamps, and the transactions are batch-priority with retries. `TrimOversizedFoundationDbMessageQueuesCommand` trims queues over 10 GB in 1 GB chunks. Account deletion takes a distributed lock, then clears the account's whole subspace asynchronously with one range clear. An orphan sweep and an idle-account sweep (120 days) round it out | `SS/workers/ClearExpiredFoundationDbMessagesCommand.java:53-64,90-98`; `FoundationDbMessageStore.java:558-587,707-798`; `SS/storage/AccountsManager.java:1584-1646`; `SS/workers/RemoveExpiredAccountsCommand.java:30` [V] |
| **Mattermost** | Soft delete with `delete_at`; the content is blanked. The catch-up feed `?since=` advances on `max(create_at, update_at, delete_at)`, and the code notes that a since-fetch is "the only path that receives deletions". Retention policy is per channel, then per team, then global (`post_duration` days). The client purges its local copy daily, and otherwise keeps a 14-day local cache by default. Edit window: `PostEditTimeLimit`. **Burn-on-read** posts use `metadata.expire_at`, with a sweep every 15 min | `app/utils/post/index.ts:142-147`; `app/actions/remote/post.ts:359-381`; `app/client/rest/general.ts:88-107`; `app/actions/local/systems.ts:256-361`; `app/utils/bor.ts:25-32` [V] |
| **Rocket.Chat** | A single delete removes the row and sends `deleteMessage {_id}`. **A bulk prune is one predicate event**, `deleteMessageBulk {rid, ts range, users[], excludePinned, ignoreDiscussion, ids?}`, which the client applies as a local query. The delete window is checked against the client clock, and a force-delete permission bypasses it | `app/lib/methods/subscriptions/room.ts:146-217`; `app/containers/MessageActions/index.tsx:155-205` [V] |
| **Bluesky chat** | **Delete for self only** (`deleteMessageForSelf` returns a tombstone with no text). Moderators read without membership: `moderation.getMessageContext(messageId, before=5, after=5)` returns the surrounding messages for a report, and `getActorMetadata` returns messages sent and received and convos started **per day, per month and all time**. `updateActorAccess` is a chat ban. Leaving a DM never removes membership; leaving a group does. Join-point history: replies to messages from before you joined show a placeholder. Groups have `lockStatus: unlocked \| locked \| locked-permanently` | `convo/deleteMessageForSelf.json:24-40`; `moderation/getMessageContext.json:27-58`; `moderation/getActorMetadata.json:9-66`; `moderation/updateActorAccess.json:9-23`; `convo/leaveConvo.json:25-51`; `defs.json:98-149,1285-1289` [V] |
| **Status** | Clear history sets `deletedAtClockValue`: "messages with lower clock value of this should be discarded". That is a **watermark, not a delete** | `src/app_service/service/chat/dto/chat.nim:75-101` [V] |

### Contention and hot keys

- **Signal designs hot write keys out.**
  - Versionstamped keys and atomic `ADD` mean concurrent inserts never conflict.
  - The read counter is bumped "in its own transaction to avoid read/write conflicts"
    (`FoundationDbMessagePublisher.java:366-369,462-466`) [V].
  - Storage is sharded by a hash of the account id across up to 64 FDB clusters
    (`FoundationDbMessageStore.java:605-633`) [V].
  - Signal also spreads writes over time: the day-rounded `lastSeen` is written at most
    once a day, at a per-account random offset, "instead of all at UTC midnight"
    (`SS/auth/AccountAuthenticator.java:125-147`) [V].
- **Bluesky caps fan-in.**
  - Groups are limited to 100 members, with the limit supplied at runtime.
  - New accounts can't create groups (`group/createGroup.json:44`) [V].

## Convex's limits, as they bear on chat

All checked on Convex's own pages on 2026-12-20 [V]. Numbers already tabled in
[../in-house-chat.md#scale](../in-house-chat.md#scale-what-convex-handles-and-what-would-be-hard)
aren't repeated here. The new findings:

- **Order within an index is free.**
  - "The `_creationTime` field is automatically added to the end of every index to ensure
    a stable ordering", and "`_creationTime` will always be the final tie breaker"
    ([indexes](https://docs.convex.dev/database/reading-data/indexes/)).
  - Whether `_creationTime` order always matches commit order under concurrency is
    **[U]**. For a single-writer feed it doesn't matter.
- **A range you read is in your read set.**
  - Inserts into that range conflict with a mutation that read it. The error page's
    example: reading all of `tasks` means "any change to the `"tasks"` table will
    conflict" ([error](https://docs.convex.dev/error);
    [how Convex works](https://stack.convex.dev/how-convex-works)).
  - The same read set decides which subscriptions re-run
    ([realtime](https://docs.convex.dev/realtime)).
  - So a mutation that reads "the latest messages" conflicts with every send. A query
    that reads a frequently written document re-runs for every subscriber.
- **Retries, then errors.**
  - "Convex internally does several retries", but if calls arrive faster than they can
    run, "some of the invocations will eventually throw".
  - The guidance: read only what you need, through selective index ranges, and "Design
    your data model such that it doesn't require making many writes to the same
    document" ([error](https://docs.convex.dev/error)).
  - Split hot fields into their own table
    ([queries that scale](https://stack.convex.dev/queries-that-scale);
    [high-throughput mutations](https://stack.convex.dev/high-throughput-mutations-via-precise-queries)).
- **Paginated queries are defined by key ranges, not counts.**
  - After the first call, `paginate` "will return all items in the original query range"
    so pages stay adjacent ([OrderedQuery](https://docs.convex.dev/api/interfaces/server.OrderedQuery)).
  - `maximumRowsRead` / `maximumBytesRead` can return a page with `SplitRecommended` or
    `SplitRequired`, and `splitCursor` splits it
    ([PaginationResult](https://docs.convex.dev/api/interfaces/server.PaginationResult)).
  - A cursor is valid only for the exact query that produced it
    ([pagination](https://docs.convex.dev/database/pagination)).
  - A query "currently can't keep track of multiple pagination cursors in one query"
    ([stack: pagination](https://stack.convex.dev/pagination)).
- **The query cache is shared.** "If many clients request the same query, with the same
  arguments, they will receive a cached response"
  ([query functions](https://docs.convex.dev/functions/query-functions)).
  - Whether reading `ctx.auth` makes the cache per-user is **[U]**; only community
    answers say so.
  - It matters for announcements: a feed query that doesn't depend on the viewer could
    be served once for everyone.
- **Scheduler.**
  - Scheduling is atomic with the mutation.
  - Scheduled mutations run exactly once; scheduled actions run at most once.
  - A mutation may schedule up to 1,000 functions.
  - The per-mutation total argument size is **8 MB** on the
    [scheduling page](https://docs.convex.dev/scheduling/scheduled-functions) but
    16 MiB on the [limits page](https://docs.convex.dev/production/state/limits). Plan
    for 8 MB.
  - Up to 1,000,000 scheduled functions can be outstanding.
  - Concurrent scheduled jobs: 8 on Free/Starter, 256 on Professional.
- **Workpool** ([README](https://github.com/get-convex/workpool)).
  - It bounds parallelism, and "With limited parallelism, you can reduce write conflicts
    from mutations that read and write the same data".
  - Actions retry with exponential backoff and jitter. `onComplete` runs in its own
    transaction.
  - Batch enqueue is available.
  - Keep total `maxParallelism` across all pools and workflows under 100 on Pro.
- **Bulk work.**
  - Batch in separate transactions through the scheduler.
  - `ctx.meta.getTransactionMetrics()` reports what has been used and what remains, so
    a delete loop can reschedule itself before it hits a limit
    ([writing data](https://docs.convex.dev/database/writing-data)).
- **Counters.**
  - The sharded counter spreads increments over shards (16 by default). Its `count()`
    reads every shard, so a subscribed count re-runs on every increment; `estimateCount`
    reads one shard ([README](https://github.com/get-convex/sharded-counter)).
  - With the aggregate component, time-keyed inserts "will wait for each other"; use a
    namespace per conversation ([README](https://github.com/get-convex/aggregate)).
- **Rate limiter** ([README](https://github.com/get-convex/rate-limiter)).
  - Token bucket or fixed window, per key.
  - Changes roll back with the mutation.
  - It can be sharded for throughput, and `reserve` avoids starvation.

## Patterns worth adopting

**Fit** columns: **X** = Xolacer chat (2 writers), **H** = huddle (about 5–12 members
plus the AI facilitator), **A** = announcement (1 writer, every user reads).

| # | Pattern | Seen in | Convex mapping (and the limit it respects) | X | H | A |
|---|---|---|---|---|---|---|
| 1 | **A server-assigned per-conversation order key; never a client clock** | Signal (versionstamp), Bluesky (`rev`). Mattermost and Rocket.Chat show the cost of leaving it out | `seq = conversation.lastSeq + 1` in the send mutation, paged through `by_conversation_and_seq`. The conversation document is written by every send, so it is an OCC hot spot with N writers. That is fine for X and H, and A has one writer. A pure feed can rely on the implicit `_creationTime` tie-breaker | ✓ | ✓ | ✓ (or `_creationTime`) |
| 2 | **Store once; fan out on read** | Mattermost, Rocket.Chat (store once, filtered socket) | One `messages` row. Every member's paginated query over `(conversationId, seq)` is re-run by the insert, because it falls inside their read set. No per-user log, so a send costs O(1) writes, not O(members) | ✓ | ✓ | ✓ (essential) |
| 3 | **Fan out on write only for pushes, bounded and content-free** | Signal (push only if the device isn't present; collapse id; 1 background push / 20 min) | Schedule push jobs from the send. Use a **workpool** for H (more than a few dozen) and for A, paginating recipients, because 1,000 scheduled functions per mutation and 8 MB of arguments cap a direct fan-out. Skip a push when presence says the member is viewing that conversation (Mattermost's active channel) | ✓ | ✓ | ✓ (workpool) |
| 4 | **Mark read up to a message id, without touching the conversation document** | Bluesky `updateRead(convoId, messageId)`, Rocket.Chat `messagesRead {until}` | Stamp each counted message with its `countedIndex` at send time. `markRead({conversationId, upToMessageId})` reads **that message** (already written, rarely changed) and patches the caller's member row to `readCount = max(readCount, countedIndex)`. With no read of the conversation document, mark-read never conflicts with sends. Debounce on the client (Rocket.Chat: 300 ms) | ✓ | ✓ | ✓ (pointer row) |
| 5 | **Count the badge in conversations, capped; skip muted** | Bluesky `getUnreadCounts` (convos, capped at 100, muted and locked excluded) | Badge query = the caller's member rows (bounded by caps) joined to their conversations, counting rows where unread > 0. A capped, conversation-level number is cheaper to keep right than a message sum | ✓ | ✓ | + 1 dot |
| 6 | **Mentions are counted on the server, separately from unread** | Mattermost (`mention_count`, `urgent_mention_count`, server-computed `mentions`), Status | Only if H gains @-mentions or the facilitator addresses someone: a `mentionCount` on the member row, bumped in the send mutation for the named members. That is a few member-row writes per send, so keep it to H's size | – | later | – |
| 7 | **Token buckets on several keys, structured retry-after, abuse logged** | Signal (pair, recipient and IP keys; 429 + `Retry-After`; dynamic overrides), Bluesky (`eventRateLimitExceeded` on the moderation stream) | `@convex-dev/rate-limiter` with keys `user`, `user:conversation` and `conversation`. The **per-conversation inbound bucket doubles as an OCC guard** on the conversation document. Throw a `ConvexError` carrying `retryAfter`, not text a client must parse (Rocket.Chat's regex). Record exceedances as moderation signals for admin. Limits live in a config row so they change without a deploy | ✓ | ✓ (stricter for new members) | staff only |
| 8 | **Runtime capability and limit values sent to clients** | Bluesky (`groupMemberLimit`, `chatDisabled` in `getStatus`), Mattermost (`MaxPostSize`) | One query returns per-viewer `canPost`, member limit and max length. Raising a limit then needs no store release (store-gap friendly) | ✓ | ✓ | ✓ |
| 9 | **Per-member watermarks as the lower bound of the index range** | Status (`deletedAtClockValue`), Bluesky (join-point history), Rocket.Chat (`ls`) | `joinedAtSeq` (H: no history before joining) and `clearedBeforeSeq` (clear history) go in as `q.eq("conversationId", c).gt("seq", floor)`, so hidden rows are **never scanned** (32,000-document scan limit) and no `.filter` is needed | ✓ | ✓ | `joinedAt` optional |
| 10 | **Tombstone first; catch-up carries deletions** | Mattermost (`max(create, update, delete)` cursor; since-fetch "the only path that receives deletions"), Bluesky `deletedMessageView` | Delete patches `deletedAt` / `deletedBy` and blanks the body. A hard purge waits until the tombstone has outlived the offline cache window, or a device never learns of the delete | ✓ | ✓ | ✓ |
| 11 | **A bulk purge is one predicate over a closed range, batched** | Signal (range clear per queue, crawler in batches), Rocket.Chat `deleteMessageBulk` | When a huddle closes: freeze it (Bluesky `locked`), then purge by index range in **self-rescheduling mutations** that check `getTransactionMetrics()`. Only purge conversations nobody writes to any more, so the purge doesn't contend with live sends. Clients see one status change, not N delete events | – | ✓ | retention policy |
| 12 | **Lock states for a time-boxed conversation** | Bluesky `lockStatus: unlocked / locked / locked-permanently` (an owner can't leave until it is locked) | Huddle `status` with `locked` (read-only, still visible) before `closed` or purged. The send mutation checks it in the same transaction as the write | – | ✓ | – |
| 13 | **Moderator reads without membership, with a context window** | Bluesky `getMessageContext(before=5, after=5)`, `getActorMetadata` per day / month / all time, `updateActorAccess` | An admin query in `convex/admin/*` reads `seq ± k` around a reported message through the same index. Per-profile daily send counters (one writer: the sender) feed abuse review. A chat-access flag is checked in send | ✓ | ✓ | – |
| 14 | **Delete for self ≠ delete for everyone; keep text for moderation** | Bluesky (self-delete only; moderators still need context) | Author delete tombstones it for everyone, but a report snapshot keeps evidence until resolved (already sketched as `chat_reports.evidence`). Hide-for-me is a per-member row, if ever needed | ✓ | ✓ | – |
| 15 | **Keep hot fields off widely read documents** | Signal (counter in its own transaction; `lastSeen` once a day at a jittered time), Convex's own guidance | Typing, presence and "last active" never go on `conversations` or `messages`. Reaction counts on announcements are **per-user rows plus a scheduled rollup** into a `reactionSummary`, written at most every N seconds, so thousands of reactors don't re-run every reader's feed query. A raw sharded-counter `count()` in the feed would re-run it on every reaction | – | – | ✓ (critical) |
| 16 | **Make the announcement feed query independent of the viewer** | (Convex-specific) | Split it in two: a feed query whose result doesn't depend on who is asking, and a tiny per-user pointer query for unread. If the shared cache applies [U], N readers cost one execution per post. If not, the feed still reads only a few posts | – | – | ✓ |
| 17 | **Cap and gate group size at creation** | Bluesky (100 members; new accounts can't create groups) | A huddle member cap in config (pattern 8). Huddle creation is gated on account age and standing. This keeps every H conversation inside the "few writers" envelope that patterns 1 and 4 rely on | – | ✓ | – |

## Patterns that don't transfer

| Pattern | Seen in | Why not for a Convex chat core |
|---|---|---|
| A per-device message queue with delete-on-ack | Signal | It exists because each device gets its own ciphertext and the server must forget it once delivered. Xolace stores readable text once, for moderation, and Convex subscriptions deliver state, not a queue |
| Fan-out-on-write copies for groups (`multi_recipient`) | Signal | O(members) writes per send. That is pointless when the server can share one row, and fatal for announcements |
| A per-user event log with client polling and gap detection | Bluesky | Polling plus a log replaces the push channel Bluesky's clients lack. Convex queries are live and consistent, so a log would be N writes per send for nothing. Keep the *idea* of per-viewer events only for the offline cache's reconcile (`updatedAt`), not as a table |
| Versionstamps and atomic `ADD` to avoid conflicts | Signal (FDB) | Convex has no blind atomic increment; every counter is read-modify-write under OCC. Use a per-conversation `seq` where writers are few, `_creationTime` for single-writer feeds, and the sharded counter or a rollup where writers are many |
| Sharding storage across clusters, distributed locks | Signal | Convex runs the storage; there are no shards or lock leases to manage. Its equivalents are a key per entity (rate limiter, aggregate namespaces) and bounded parallelism (workpool) |
| A fail-open or fail-closed choice per rate limiter | Signal (Redis can be down) | The Convex limiter is a document in the same transaction. There is no separate store to fail, so the choice disappears |
| Socket sequence numbers and resync-on-skip | Mattermost | The Convex client's sync protocol already guarantees a consistent snapshot per subscription |
| Client-clock timestamps as order, cursor or read mark | Rocket.Chat (`ts`, `roomsUpdatedAt`), Mattermost (thread read `Date.now()`) | This is the bug to avoid. Every cursor and read mark is a server value (seq, message id, server `updatedAt`) |
| Membership for "every user" (Town Square, broadcast room) | Mattermost, Rocket.Chat | Already rejected in [../in-house-chat.md](../in-house-chat.md#unread-and-the-badge): announcements use lazily created read pointers, not member rows |
| Client-side retention purge as the enforcement point | Mattermost | Retention has to be enforced on the server. Xolace's offline cache is disposable and only follows the server |
| Lamport clocks, advisory deletes | Status | Peer-to-peer only. Xolace has a single server of record |
| Burn-on-read | Mattermost | Wrong fit for a moderated safety surface: it removes evidence a review may need. Use huddle-level retention instead |

## Open questions for the spec

- **A seq on huddles, or `_creationTime`?**
  - A `seq` makes `joinedAtSeq`, `clearedBeforeSeq` and mark-read exact, at the price
    of the conversation document being written on every send.
  - With about 12 members plus a facilitator, that should be fine, but the
    conversation-document write rate under a burst is unmeasured [U]. Measure it with a
    load test before locking huddle size.
- **The cache for announcement feed queries.** Whether auth-dependent queries share
  Convex's cache across users [U] decides how pattern 16's feed query is written.
- **Retention numbers.** How long huddle messages, Xolacer chat messages and
  tombstones are kept is a policy decision, not research. Pattern 11 only says how to
  enforce it.
- **The offline cache window.** It decides the minimum tombstone lifetime in pattern 10.
