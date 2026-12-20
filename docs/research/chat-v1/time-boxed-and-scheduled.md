# Time-boxed and scheduled chats: what the v1 model must carry

Researched 2026-12-20 for [#1262](https://github.com/xolace-official/xolace/issues/1262) on the Chat v1 map ([#1256](https://github.com/xolace-official/xolace/issues/1256)). This is research to inform a decision, not a decision. Tags follow [in-house-chat.md](../in-house-chat.md): **[V]** checked on a primary source this session (docs, or the code itself), **[S]** secondary only, **[U]** unverified or my inference.

Sample-app paths are relative to `/Users/nathan/Developer/XolaceInc/sample apps/`; line numbers are approximate. In [in-house-chat.md](../in-house-chat.md) a "circle" is what is now called a **huddle**.

## The answer in short

1. **Put the clock on the conversation, not in a job.** Every chat carries an optional window: `opensAt` and `closesAt` (planned) and `openedAt` and `closedAt` (what actually happened). Scheduler jobs flip the status at each edge. They are only a convenience: the send mutation checks the time itself, and a cron sweeps up any job that misses.
2. **Give the status union every state now, including one v1 never writes:**
   - `upcoming`: booked, not open yet;
   - `open`;
   - `resting`: a Xolacer chat that has gone quiet and can be picked back up;
   - `closed`: read-only, still readable.

   A new status value breaks shipped clients that switch on status. A new optional field does not.
3. **The server decides who may post, and says why.** Each thread query returns a composer state: `open` or `read_only`, plus a reason code and fallback text. A v1 client then shows the right banner for a v2 reason it has never heard of. Chatwoot (`canReply` plus a warning), Status (`canPost`) and Rocket.Chat (the footer state machine) all work this way.
4. **What a user sees comes from timestamps, rendered on the device.** A Convex query is not re-run as time passes. So "opens in 12 min" and "closes in 5 min" are countdowns the client draws from `opensAt`/`closesAt`. The server writes the status at each edge, plus a timeline event and a push near the end.
5. **Scheduled messages need nothing in v1.** They get their own table later (Mattermost's shape), which is a purely additive change. Disappearing messages are not worth copying. A huddle's transcript instead gets a retention time at the conversation level (`retainUntil`).

## What the reference apps do

### Chatwoot: status, snooze, SLA

- **States.** `ConversationStatus = 'open' | 'resolved' | 'pending' | 'snoozed'` (`chatwoot-mobile-app-develop/src/types/common/ConversationStatus.ts:1`) [V]. The conversation also carries:
  - `snoozedUntil: UnixTimestamp | null`;
  - `waitingSince`, `firstReplyCreatedAt`, `lastActivityAt`;
  - `canReply: boolean` (`src/types/Conversation.ts:13-50`) [V].
- **Snooze.** The mobile app only ever sends `snoozed_until: null` (`ConversationActions.tsx:97`, `ChatHeaderContainer.tsx:162`) [V]. That is "snooze until the next reply". The client never reopens a conversation itself: it applies `conversation.status_changed` events from the server (`utils/actionCable.ts:267-270`) [V]. The server owns the clock [U].
- **Resolved but readable.** A resolved conversation stays readable. Whether you can reply depends on `canReply`, not on the status. When `canReply` is false, a `ReplyWarning` banner shows above the composer, reading "You cannot reply due to…" or "24 hour message window restriction" (`ReplyBoxContainer.tsx:697`, `i18n/en.json:672-678`) [V]. This is the pattern Xolace should copy: the server computes whether you can post, and the client renders the reason.
- **SLA.**
  - The server computes absolute due times: `slaFrtDueAt`, `slaNrtDueAt`, `slaRtDueAt`, plus `slaStatus: 'hit' | 'missed'` (`src/types/common/SLA.ts`) [V].
  - The client draws "FRT due: 15m" or "FRT missed: 2h" from `dueAt - now`, re-evaluating every 60 s (`utils/slaUtils.ts:78-190`, `ChatHeaderContainer.tsx:90-100`) [V].
  - Lesson: store deadlines as timestamps and let the device count down.
- **Bot/pending handover.** No code ties `pending` to a bot in the mobile app. "Bot" is only a label [V]. Nothing to copy.

### Mattermost: scheduled posts, drafts, archived channels

- **Scheduled posts get their own table, not a flag on posts.** `scheduled_post` has `channel_id`, `root_id`, `message`, `files`, `scheduled_at`, `processed_at`, `error_code` and `repeat_type: '' | 'weekly'` (`mattermost-mobile-main/app/database/models/server/scheduled_post.ts:19-67`) [V].
  - There is no status enum. An empty `error_code` means pending; any other value means it failed (`utils/scheduled_post/index.ts:75-79`) [V].
  - A sent post is deleted and replaced by a real post [V].
- **The server sends at the scheduled time.** The client only does CRUD and listens for `scheduled_post_*` websocket events (`client/rest/scheduled_post.ts`, `constants/websocket.ts:102-104`) [V]. Weekly repeats advance in `repeat_timezone` on the server (comment at `utils/scheduled_post/index.ts:86-97`) [V].
- **Failure reasons are codes, each with its own label** (`utils/scheduled_post/index.ts:98-143`) [V]:
  - `channel_archived` ("Channel Archived");
  - `no_channel_member` ("Not In Channel");
  - `no_channel_permission`, `thread_deleted`, `unable_to_send`, `unknown`.

  A Xolace scheduled message needs the same, for example when the chat closed or a block happened before the send time.
- **UI.**
  - In the channel, a clock banner reads "# scheduled message(s) in channel. See all." It counts only pending posts (`components/scheduled_post_indicator/index.tsx:56-95`) [V].
  - A "Scheduled" tab sits beside "Drafts". Its actions are Reschedule, Send now and Delete (`screens/draft_scheduled_post_options/…:60-130`) [V].
  - The picker offers "Tomorrow at 9am", "Monday at 9am" and "Custom Time" (`screens/scheduled_post_options/core_options/core_options.tsx`) [V].
- **Archived channels.** The composer is replaced by "You are viewing an **archived channel**. New messages cannot be posted." (`components/post_draft/archived/index.tsx:63-115`) [V]. This is the closed-but-readable state.
- **Timed status.** Custom status has `expires_at` and `duration ∈ thirty_minutes | one_hour | four_hours | today | this_week | date_and_time` (`types/api/users.d.ts:129-133`) [V]. It stores an absolute time plus the preset the user picked.

### Signal: disappearing messages, stories, scheduled send, announcement-only

- **Disappearing messages.**
  - The conversation setting has `durationSeconds`, `isEnabled` and `timerVersion` (`Signal-iOS-main/SignalServiceKit/Contacts/DisappearingMessagesConfigurationRecord.swift:79-85`) [V]. A change with a stale version is dropped (`DisappearingMessagesConfigurationStore.swift:72-89`) [V].
  - Each message copies the timer and gets `expireStartedAt` and `expiresAt = expireStartedAt + expiresInSeconds*1000` (`TSMessage.m:495-502`) [V].
  - The countdown starts when an incoming message is read, or once an outgoing one is sent (`TSIncomingMessage.m:228-245`, `TSOutgoingMessage.swift:326-335`) [V].
- **One timer for the next deadline, not one per item.**
  - iOS: `ExpirationJob` reads `WHERE expiresAt > 0 ORDER BY expiresAt`, sleeps until the first one, deletes it and restarts (`SignalServiceKit/…/Expiration/ExpirationJob.swift:70-136`, `InteractionFinder.swift:177-186`) [V].
  - Android: `ExpiringMessageManager` does the same with a sorted queue [V].
  - Each device owns its own clock. Xolace's server owns the clock, but the idea carries over: index on the deadline and take the earliest.
- **Timer changes become timeline events.** "You set disappearing message time to %@." and "Messages in this chat will disappear after %@." (`OWSDisappearingConfigurationUpdateInfoMessage.swift`) [V]. Every edge a member did not cause should appear in the thread as a system event.
- **Stories expire after 24 h** (`StoryManager.storyLifetimeMillis = .dayInMs`, `StoryMessageExpirationJob.swift:20-31`) [V]. Android archives them or deletes them (`service/ExpiringStoriesManager.kt`) [V].
- **Scheduled send (Android).**
  - A scheduled message is an ordinary message row with `scheduled_date` set. Ordinary rows have `-1` (`Signal-Android-main/…/database/MessageTable.kt:231, 306`) [V].
  - The thread count and unread indexes exclude scheduled rows (`WHERE … $SCHEDULED_DATE = -1`, `MessageTable.kt:363-365`) [V].
  - `ScheduledMessageManager` sets an alarm for the earliest one, then clears the scheduled flag and queues the send job (`service/ScheduledMessageManager.kt:38-70`) [V].
  - Convex has no partial indexes, and a message's `seq` and counters are assigned at send. For both reasons, Mattermost's separate table fits Xolace better.
- **Announcement-only groups.** With `isAnnouncementsOnly` set, the composer is replaced by "Only admins can send messages" (iOS `BlockingAnnouncementOnlyView`, Android `ConversationFragment.kt:2101`) [V]. A posting policy is set per conversation, separately from its status.

### Rocket.Chat: read-only, archived, on hold

- **Read-only rules.** A room has `ro`, `archived`, `muted[]`, `unmuted[]`, `reactWhenReadOnly`, and for omnichannel `open`, `closedAt`, `onHold` and `waitingResponse` (`Rocket.Chat.ReactNative-develop/app/definitions/IRoom.ts`) [V]. `isReadOnly` is true when:
  - the room is archived;
  - the user is muted;
  - the room is `ro` and the user has neither `post-readonly` nor a place in `unmuted` (`app/lib/methods/helpers/isReadOnly.ts`) [V].
- **One footer state machine** (`useRoomFooterState.ts`) [V]. It runs `onHold` → `takeOrJoin` → `airgapped` → `preview` → `composer`:
  - read-only shows "This room is read only";
  - on hold shows "This chat is on hold due to inactivity" with a **Resume** button (`OnHold.tsx`, `i18n/locales/en.json:184`).

  On hold is the same state as Xolace's `resting`, which validates it.
- **System events** mark each change: `room-archived`, `room-set-read-only`, `livechat-close`, `omnichannel_placed_chat_on_hold` (`containers/message/utils.ts:174-217`) [V].
- **No retention notice** in the mobile client [V]. Nothing to copy.

### Status: timed mutes

- **The client sends a preset; it never runs a timer.** Mute presets are `For15min, For1hr, For8hr, For1week, TillUnmuted, For1min` (`status-app-master/src/app_service/service/community/dto/community.nim:25-32`) [V]. The menu adds "For 24 hours" and "Until I turn it back on" [V]. The client sends the preset (`muteChatV2 {chatId, mutedType}`, `src/backend/chat.nim:168-180`) [V]. Threads come back with `muteTill: int64`, where the zero date means indefinite (`message/dto/thread.nim:20-50`) [V]. Expiry happens in status-go, which is not vendored here [U].
- **Per-member `canPost`.** Chats also carry `canPost`, `canView` and `canPostReactions`. When posting isn't allowed, the composer says why: "Sorry, you don't have permissions to post in this channel." (`ui/app/AppLayouts/Chat/views/ChatColumnView.qml:770-786`) [V].

### Convex: scheduler, workflow, crons

- **Scheduler.**
  - `runAfter` and `runAt` return an `Id<"_scheduled_functions">` (`convex/dist/esm-types/server/scheduler.d.ts:80-83`) [V].
  - Scheduling from a mutation is atomic with it: "if the mutation succeeds, the scheduled function is guaranteed to be scheduled" [V].
  - Scheduled mutations run "exactly once"; actions run at most once [V].
  - Cancel stops a job that hasn't started [V]. Since `convex` 1.50, a scheduled mutation cannot cancel itself [V].
  - One function can schedule up to 1000 others; results are kept 7 days [V].
  - The docs speak of scheduling "minutes, days, and even months in the future" and give no maximum [V].
  - Source: [docs.convex.dev/scheduling/scheduled-functions](https://docs.convex.dev/scheduling/scheduled-functions).
- **Time in queries.** "The query is not re-run when `Date.now()` changes." The docs suggest "a coarser field … that you update from a scheduled function", or passing the time in from the client rounded to the minute [V] ([best practices](https://docs.convex.dev/understanding/best-practices/)). This is why the edges must be written as status, and why countdowns belong on the device.
- **Crons.** "At most one run of each cron job can be executing at any moment." Overrunning runs "may be skipped". Times are UTC [V] ([cron jobs](https://docs.convex.dev/scheduling/cron-jobs)).
- **`@convex-dev/workflow` (0.4.10 installed).**
  - It offers `step.sleep`, a `runAt`/`runAfter` option on each step, `awaitEvent`, `cancel` and `onComplete` [V].
  - The README warns: "If the implementation of the workflow meaningfully changes (steps added, removed, or reordered) then it will fail with a determinism violation. The implementation should stay stable for the lifetime of active workflows." [V]
  - Renaming a step's function also fails a resumed workflow [V] (`node_modules/@convex-dev/workflow/README.md`, "Limitations" and "custom name").
  - A huddle booked three weeks out and held by a sleeping workflow would break at the first deploy that touches the workflow.

### This repo today

- **States.** `xolacer_conversations.status` is `requested | open | resting | closed`. Next to it sit `restingReason: manual | quiet` and `closedReason: declined | expired | blocked | xolacer_left` (`packages/backend/convex/xolacers/tables.ts:49-98`) [V].
- **Resting.** A 6-hourly cron runs `xolacerChat.sweep`, which rests `open` rows quiet for 14 days (`RESTING_AFTER_MS`, `xolacerChat.ts:141, 2063-2079`, `crons.ts:128-133`) [V].
- **Request expiry.** The same sweep closes requests after 48 h (`REQUEST_EXPIRY_MS`, `lib/conversationGating.ts:72-77`) [V]. Two weaknesses to fix in the rebuild:
  - The deadline is computed from `requestedAt` and a code constant. Changing the constant moves every live deadline, and clients cannot show "expires in 5 h" without copying the constant.
  - Requested rows are read with `by_status_and_lastMessageAt` and checked in code with `.take(100)` (`xolacerChat.ts:2081-2099`) [V]. Once there are more than 100 pending requests, the oldest may never be reached. An index on the deadline (`by_status_and_closesAt`) avoids both problems.
- **Resting edges.** `restConversation` and `resumeConversation` are the manual edges. A resting thread keeps its composer, and the copy reads "Pick this back up" (`xolacerChat.ts:1273-1499`, `apps/mobile/src/features/connect/thread/copy.ts:41, 58-67`) [V].
- **Re-checking when the job runs.** `letters/push.ts` reschedules itself with `ctx.scheduler.runAt(quietUntil, …)` and runs `stillApplies` first when it fires (`letters/push.ts:52-70`) [V]. Xolace's edge mutations should copy this.
- **Workflow precedent.** `followUps.ts` drives a multi-day card with `step.sleep` stages, and cancels it when the card is superseded (`followUps.ts:63-110, 337-359`) [V]. Its comment warns that racing `awaitEvent` against `sleep` deadlocks the workflow (`followUps.ts:82-84`) [V].

## Fields, states and transitions for the v1 core

These are proposed additions to the `conversations` sketch in [in-house-chat.md](../in-house-chat.md#candidate-tables). Every field is optional and v1 writes only what it needs. The rule: **anything a shipped client must understand goes in now; anything only the server reads can come later.**

```ts
// illustrative, not code to paste
conversations: defineTable({
  kind: v.union(v.literal("xolacer_chat"), v.literal("announcement")
                /* v2 widens: v.literal("huddle") */),
  status: v.union(
    v.literal("upcoming"),   // window booked, not yet open. v1 never writes it; v1 clients render it.
    v.literal("open"),
    v.literal("resting"),    // xolacer_chat only: quiet or wrapped up, resumable
    v.literal("closed"),     // read-only; readable until retainUntil
  ),
  // The window. Absent = no clock (today's Xolacer chat, announcements).
  opensAt: v.optional(v.number()),
  closesAt: v.optional(v.number()),
  // What actually happened (may differ: early close, late open, moderator).
  openedAt: v.optional(v.number()),
  closedAt: v.optional(v.number()),
  closedReason: v.optional(v.union(
    v.literal("window_ended"), v.literal("ended_early"), v.literal("expired"),
    v.literal("declined"), v.literal("blocked"), v.literal("left"), v.literal("moderator"),
  )),                                   // widenable; clients fall back on generic text
  restingReason: v.optional(v.union(v.literal("manual"), v.literal("quiet"))),
  // Who may post while open, separate from status (Signal announcement-only, RC `ro`).
  postingPolicy: v.union(
    v.literal("members"), v.literal("staff_only"), v.literal("facilitator_only"),
  ),
  // How long a closed conversation stays readable; absent = indefinitely.
  retainUntil: v.optional(v.number()),
  // Pending edge job, so a reschedule or early close can cancel it.
  edgeJobId: v.optional(v.id("_scheduled_functions")),
  ownerRef: /* as in the sketch: xolacer_conversations, later huddles / bookings */,
  // …lastSeq, countedMessages, lastMessageAt, settings as in the sketch
})
  .index("by_status_and_opensAt", ["status", "opensAt"])
  .index("by_status_and_closesAt", ["status", "closesAt"])
  .index("by_status_and_lastMessageAt", ["status", "lastMessageAt"]),
```

Notes:

- **A window is a property, not a kind.** A huddle is a kind that always has a window. A scheduled chat is a Xolacer chat with a window, so it needs no new kind. Announcements never have one.
- **Xolacer requests stay on the domain row.** v1 keeps `requested`, and its deadline, on `xolacer_conversations`, as the [sketch](../in-house-chat.md#candidate-tables) already has the domain row owning lifecycle. The rebuild should store that deadline as a timestamp, `requestExpiresAt`, rather than derive it from a constant. That takes this repo's fix and Chatwoot's due-at pattern together.
- **Member-level fields** are as in the sketch: `mutedUntil` (an absolute time, plus the preset the user picked, as Mattermost and Status do), `joinedAt`, `leftAt`.
- **Fields that can wait for v2**, because only the server reads them:
  - a huddle's `joinClosesAt` (no late joiners after this time);
  - `capacity`;
  - the facilitator's script.

  Adding them later is additive.

### Transitions

| From → to | Trigger | Guard (re-checked when the job runs) |
|---|---|---|
| `upcoming → open` | `runAt(opensAt)` edge job; cron backstop on `by_status_and_opensAt` | status still `upcoming` and `now ≥ opensAt` |
| `open → closed` (`window_ended`) | `runAt(closesAt)` edge job; cron backstop on `by_status_and_closesAt` | status still `open` and `now ≥ closesAt` |
| `open → closed` (`ended_early`, `moderator`, `blocked`, `left`) | mutation | role allowed; cancel `edgeJobId` |
| `open → resting` | quiet sweep (14 days) or manual rest | `xolacer_chat` only; no window |
| `resting → open` | `resumeConversation` | caps, blocks, availability (today's rules) |
| reschedule (`upcoming`) | mutation | patch `opensAt`/`closesAt`, cancel old job, schedule new |
| `closed → purged` | `runAt(retainUntil)` or cron | delete messages in batches; keep the row as a tombstone |

**The send mutation enforces the window by time**, as `status === "open" && (closesAt === undefined || now < closesAt)`. The edge job only makes the status visible to readers. If the job is late, the window still holds, and a message sent one second after `closesAt` is refused even before the job runs.

**Why scheduler jobs and not a sleeping workflow.**

- The times live on the row, and the edge mutations are short, idempotent and re-check state when they run. A deploy can't break them, and rescheduling means a patch plus a cancel.
- A workflow is still the right tool *inside* an open huddle: the facilitator's prompts across one hour, kept short-lived and with named steps. Even then, a deploy during a running huddle can hit the determinism rule, so keep workflow bodies stable and put changing logic in the steps.

## What a user sees at each edge

| Edge | Thread | List / push |
|---|---|---|
| **Upcoming** | Header: "Opens Tue 7:00 pm". The composer is replaced by an "Opens in 2 h" bar (a client countdown, ticking each minute and each second in the last minute). Rules or intro card readable. | Row shows the start time. Push at T-10 min ("starting in 10 minutes"). This is a notification, not outreach (GLOSSARY "outreach"). |
| **Open** | Normal composer. Header quietly shows "Until 8:00 pm" when a window exists. | Normal. |
| **Closing soon** (T-10 min, a client-side threshold) | Header countdown. A server-written timeline event, "This huddle closes in 10 minutes" (Signal and Rocket.Chat style). The facilitator's closing card can go here. | Optional push to members who have the thread closed. |
| **At close, mid-typing** | The send is refused with reason `closed`. The draft stays in the composer with "This huddle closed before your message was sent". Nothing is lost silently (Mattermost's error codes). | — |
| **Closed but readable** | Timeline event "Closed at 8:00 pm". The composer is replaced by a banner: "This huddle has ended. You can read it until 3 Jan." (Mattermost archived channel, Chatwoot `ReplyWarning`). No reactions or typing. | Row moves to an "Ended" section and is greyed. |
| **Resting** (Xolacer chat) | Unchanged from today: the composer stays, with "Pick this back up" (`thread/copy.ts`). Rocket.Chat's "on hold … Resume" confirms the pattern. | "Resting · last spoke 3 weeks ago". |
| **Purged** (after `retainUntil`) | The row stays, with one line saying the messages are no longer available. This is the same line the cutover uses for pre-Convex history (map #1256). | Row stays until archived. |

To keep this store-gap safe, each thread query returns `composer: { state: "open" | "read_only" | "hidden", reason: string, text: string, until?: number }`.

- A v1 client renders `text` for any `reason` it does not know.
- A v1 client that meets an unknown `status` treats it as `closed` and readable.
- Together these mean a v1 binary opening a v2 huddle degrades to "you can read it, the banner says why", never a crash.

## Scheduled messages and disappearing messages

- **Scheduled messages (v2, if ever).** They would get a new table, `scheduled_messages`:
  - fields: `conversationId`, `authorProfileId`, `body`, `scheduledAt`, `errorCode`;
  - an index on `scheduledAt`;
  - a `runAt` job.

  When the job fires it calls the normal send path, so seq, counters, moderation and push all apply. It then deletes the scheduled row, or writes an `errorCode` (`conversation_closed`, `not_member`, `blocked`). This copies Mattermost, and it keeps scheduled rows out of unread counts, which Signal handles with partial indexes that Convex lacks. Adding it is purely additive, so v1 needs nothing for it.
- **Disappearing messages: don't copy.** Signal's per-message timers exist because of end-to-end encryption and a clock on every device. Xolace needs server-side review and crisis detection, so a per-message timer would only fight moderation evidence. The founder's "chats that aren't endless" maps to **windows and `retainUntil` at the conversation level**. If per-message expiry is ever wanted, an optional `expiresAt` on messages is additive.

## Open questions for the grilling tickets

- When a scheduled Xolacer chat's window ends, does it **close** or go **rest**? Should the user be able to extend it, and if so, how many times? An `onWindowEnd: "close" | "rest"` field could carry the answer, and is additive later.
- What should `retainUntil` default to for huddles: N days after close, or never? This interacts with chat moderation evidence retention and account deletion (`lib/conversationErasure.ts`).
- Show times in the device's local time zone, and keep booking times in UTC? Mattermost stores `repeat_timezone` for recurring posts. Recurring huddles would need the same.
- Should the T-10 "closing soon" threshold be fixed, or set per huddle by its facilitator config?
