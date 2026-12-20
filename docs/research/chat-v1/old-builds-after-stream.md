# What old builds do when Stream goes away

Researched 2026-12-20 for [#1261](https://github.com/xolace-official/xolace/issues/1261) on the Chat v1 map ([#1256](https://github.com/xolace-official/xolace/issues/1256)). It answers the **[U]** left in [in-house-chat.md, "Cutover and the store-gap rule"](../in-house-chat.md#cutover-and-the-store-gap-rule): what the builds in the stores show in Connect when `XOLACER_CHAT_ENABLED` is off, and when the Stream app is frozen or deleted. I only read code; nothing was run, and no prod or staging setting was read.

Tags, as in the parent doc: **[V]** read in the code at that release, **[S]** secondary (a repo doc, or Stream's docs), **[U]** not checked.

Words: **Xolacer chat** is the 1:1 chat between a seeker and a Xolacer. An **announcement** is a post in the app-wide channel the code calls "the Xolace channel" (`XOLACE_CHANNEL_ID`, Stream type `xolace-broadcast`). The Connect list draws it as a row named "Xolace · Camp announcements". `GLOSSARY.md` doesn't define these terms yet (the map lists them), so this doc uses the map's spelling.

## TL;DR

- **The flag hides announcements too.** No server switch exists for the announcements row alone. On every store build since chat shipped (1.8.0 on), `XOLACER_CHAT_ENABLED` off makes `xolacerChat.status` return `{ enabled: false }`. The whole Connect tab then shows one note: **"Nothing here yet / This space is still being prepared. Check back soon."** The announcements row disappears with Xolacer chat. Since 1.11.0, the Stream provider also refuses to connect. So the map's "old builds lose Xolacer chat by server switch, announcements freeze on Stream" **can't use that flag**. It needs a small additive backend change (see [Levers](#levers-the-cutover-can-pull)). **[V]**
- **What the cut needs instead.** Keep the flag on for old builds and stop Xolacer chat in the functions themselves:
  - `directory` returns `[]`;
  - `myConversations` drops the pair rows, or returns them closed;
  - `requestConversation` and `resumeConversation` refuse.

  `myConversations` already sends the announcements row from Convex (`xolace_channel_cache`), whatever the flag says. **[V]**
- **A frozen Stream app is graceful.** Old builds keep connecting and show past announcements, with no new ones. Reactions fail with no message to the user (Sentry only). **[V]** for the client and **[S]** for Stream's freeze rules.
- **A deleted Stream app is not graceful.** The Connect list still draws from Convex: the announcements row (last text from Convex), Xolacer chat rows and the roster. But opening the channel or a thread shows **"Messages couldn't load. Check your connection and try again."** with a **Try again** button that can never succeed. The copy blames the user's connection. A phone holding a cached token and an offline database instead shows its stale local copy, and the strip says "Can't reach chat right now." **[V]** for the client and **[U]** for how the SDK behaves exactly.
- **Never a crash or an endless spinner** on the paths I traced. Every Stream failure ends in a state the UI draws. **[V]**
- **Functions to keep alive:** 24 public functions and one HTTP route. The full list is under [Keep alive](#backend-functions-old-builds-call-keep-alive). Three of them call Stream's REST API and break when the app is deleted: `getStreamToken`, `acceptRequest` and `blockConversation`. **Block failing is a safety problem**: the Stream freeze runs *before* the Convex rows close, so a block made while Stream is down never lands. **[V]**
- **Flag off doesn't stop announcement pushes.** The webhook's announcement branch runs *before* the flag check, so a post still pushes every profile. The push opens `/xolace-channel`, which shows the error screen when the flag is off. Don't post announcements while the flag is off unless that path is gated too. **[V]**

## Which builds are "old"

- **No tags.** The repo has no git tags (`git tag` and `git ls-remote --tags` are both empty). A release is a merge of `dev` into `main` (`.agents/rules/release.md`). `apps/mobile/.eas/workflows/release.yml` then publishes an OTA if a store build with the same fingerprint exists, or else makes a store build. **[V]**
- **What I read instead.** I read the code at the release merges on `main`'s first-parent history, and `apps/mobile/CHANGELOG.md`:

| Release | `main` commit | Ships as | Chat shape |
|---|---|---|---|
| 1.19.0 | `c1fc25ca7` (2026-12-18) | store build (Expo SDK 58.1), CHANGELOG still says "Unreleased", so store review is [U] | `src/lib/stream-chat/`, `src/features/connect/` |
| 1.18.0 | `5afeb0def` (2026-12-16) | released | same as 1.19.0 (no diff in chat files) |
| 1.17.0 | `ba97967c9` (2026-11-22), then OTAs `fe84f36a4`, `7178d0137` | released | same files |
| 1.16.0 | `6a43422b8` (2026-11-05) | released | `src/features/xolacer-chat/` (pre-refactor) |
| 1.15.0 | `a08bf8b87` (2026-10-29) | released | same as 1.16.0 |
| 1.13.0 / 1.14.0 | `a33492224`, `fd1dc10fb` (2026-10-14) | pre-monorepo layout (`src/`, `convex/` at the root) | `src/features/xolacer-chat/` |
| 1.11.0 / 1.12.0 | `ca9f0c43c` (2026-09-21, the announcements channel lands), `defbbffef` | | first builds with the announcements row |
| 1.8.0 | `59a528b7e` (2026-08-01) | first store build with Stream chat (`16a76f52d`, 2026-07-25) | Xolacer chat only |

Two things make this the right set **[V]**:

- **Pre-1.14 binaries get no new JS.** `apps/mobile/AGENTS.md`: "store builds from before the switch (shipped `1.14.0`) get no fingerprint-runtime OTAs". Binaries from 1.8.0 to 1.13.0 run the JS they shipped with, or their last OTA, for as long as people keep them.
- **No version can be forced off yet.** The minimum-version check reaches only builds carrying it (1.18.0 on, `.agents/rules/release.md`). Raising the minimum can't retire 1.8.0 to 1.17.0, and the current minimum in prod is [U].

The chat behaviour below is the same across these releases unless a row says otherwise. I compared the gate, provider and channel-screen code at each commit listed.

## Case (a): `XOLACER_CHAT_ENABLED` off

How the switch works **[V]**:

- `chatEnabled()` is `process.env.XOLACER_CHAT_ENABLED === "true"` (`packages/backend/convex/xolacerChat.ts:158`).
- With it off:
  - `status` returns `{ enabled: false }`;
  - `getStreamToken` throws "Xolacer chat is not available";
  - `directory` returns `[]`;
  - `getConversation`, `xolacerProfile` and `myXolacerProfile` return `null`;
  - every chat mutation and action refuses or no-ops.
- `myConversations` skips the pair rows but **still pushes the announcements row** (`xolacerChat.ts` ~825).

What each surface shows:

| Surface | What a user sees | Code |
|---|---|---|
| Connect tab | One centred note, **"Nothing here yet" / "This space is still being prepared. Check back soon."** No segments, no announcements row, no roster. Letters (passed in as `letters`) still draw above it on 1.17.0+. The client shows this whenever `status.enabled` is false, before it looks at `myConversations` (whose announcements row is then never drawn). | current `features/connect/connect-model.ts` `connectState` → `phase: "disabled"`, `connect-screen.tsx`; 1.16.0 and 1.13.0 `xolacer-chat/components/connect-screen.tsx` ~l.112; 1.8.0 the same at l.72 **[V]** |
| While `status` loads | The list skeleton inside `<Loading>` (1.18.0+: "Can't load this right now." if Xolace is unreachable) | `connect-screen.tsx` **[V]** |
| Stream connection | 1.11.0+: `StreamChatProvider` sets `killed = liveStatus?.enabled === false`, so status is `"unavailable"` and the client is never handed out. With the flag off, `getStreamToken` is never called successfully. A phone whose cached `chatEnabledCached` is still `true` may start connecting with its cached token until `status` answers, then tears down. 1.8.0 to 1.10.x: the provider has no kill, but the Connect screen never activates it (`useChatWarmup(conversations, false)`). | `lib/stream-chat/stream-chat-provider.tsx`, `connect-plan.ts`; kill added in `4a5ce1024` (2026-09-11) **[V]** |
| Tab badge and app icon | The Connect tab badge is hidden (`useUnreadBadge` returns `null` without a ready client). The app-icon badge isn't reset, so it keeps whatever the last push set. | `use-unread-badge.ts`, `unread-icon-badge.tsx`, `components/app-tabs.tsx` **[V]** |
| An announcement push tap | Opens `/xolace-channel` (`lib/chatNotifications.ts` routes `xolace_message` there). The screen shows **"Messages couldn't load. Check your connection and try again."** + **Try again**, which retries nothing because the kill holds. | `channel/channel-model.ts` `channelState`, `channel-screen.tsx`; 1.16.0 `xolace-channel-screen.tsx` `MessagesUnavailable` **[V]** |
| A Xolacer chat push tap or deep link | `getConversation` returns `null`, so the thread shows **"This conversation isn't here" / "It may have been closed, or it isn't yours to open."** | `thread/thread-screen.tsx`, `thread/copy.ts` **[V]** |
| A Xolacer's profile and the session-end suggestion | The profile has no data and shows its unavailable state. No suggestion card. | `xolacerProfile` / `sessionSuggestion` return `null` **[V]** |

Two things the flag does **not** stop **[V]**:

- **Announcement pushes.** `notifyNewMessage` handles `XOLACE_CHANNEL_ID` before the `chatEnabled()` check (`xolacerChat.ts` ~1575). A post still schedules `broadcastXolaceChannelPush` to every profile, with a badge read from Stream.
- **Joining the channel at sign-up.** `users.getOrCreate` still schedules `streamSetup.addToXolaceChannel` (Stream REST, 4 tries, then logs and gives up).

## Case (b1): the Stream app frozen (no new posts, app alive)

Here "frozen" means the Stream app keeps running, the channels are frozen, and staff stop posting. Stream's docs say freezing "prevents users from sending new messages, editing existing messages, and adding or deleting reactions"; deleting messages still works, and the blocked calls return `403 Not Allowed` ([Stream: freezing channels](https://getstream.io/chat/docs/react-native/freezing_channels/)) **[S]**. Stream's docs describe no app-wide freeze; a channel-level freeze (or simply not posting) is the tool.

With the flag still **on**:

- **Connect list.** Normal. The announcements row shows the last post's text and time from `xolace_channel_cache`, which stops changing. Unread counts come from Stream and settle at whatever they were. **[V]**
- **The announcements channel.**
  - Old posts load from Stream.
  - A reaction tap fails with a 403. `use-post.ts` sends the error to Sentry only, with no toast, so the user sees the reaction not stick. The SDK applies a reaction optimistically, so it may appear and then drop. **[U]**
  - Nobody can post: only the broadcaster role could post anyway.
- **Xolacer chat threads.**
  - Whether the composer shows depends on the **Convex** conversation status (`thread-model.ts`: `open` → composer), not on Stream.
  - In a frozen Stream channel whose Convex row is still `open`, the composer shows and sends fail. The client has no frozen-channel handling (`grep frozen` finds none), so a send becomes a failed message with resend. **[V]**
  - The map's plan avoids this by switching Xolacer chat off for old builds first.
- **Still live:** `getStreamToken`, the webhook and `addToXolaceChannel` keep working against the live app.

## Case (b2): the Stream app deleted

With the flag still **on** **[V]** for the client code, **[U]** for exactly how Stream and the SDK fail:

- **Connect list.** It draws, because every row comes from Convex:
  - the announcements row (last text and time from `xolace_channel_cache`);
  - Xolacer chat rows with chips and the "requested", "resting" and "closed" lines;
  - the roster.

  Open rows lose their last-message preview (it comes from Stream, `chats-model.ts` `statusOf`). Every unread badge is blank. No error shows on the list itself.
- **Token fetch.** `getStreamToken` calls `upsertStreamUsers` (Stream REST) before it mints the JWT locally, so it throws. A phone with no cached credential then goes `"unavailable"`.
- **Opening the announcements channel or a thread:**
  - No cached credential: **"Messages couldn't load. Check your connection and try again."** + **Try again**. In a thread the composer is hidden while unavailable. The copy blames the user's connection, which is misleading.
  - A cached 30-day token and an open offline database (1.11.0+): the provider hands out the client even if the handshake fails (`persistUserOnConnectionFailure`, "the local copy stays readable"). The user sees the **stale local copy** of the channel or thread. The thread strip says **"Can't reach chat right now. Messages won't send until it's back."** Sends fail.
  - When the SDK next asks `tokenProvider` for a token, it calls `getStreamToken`, which throws each time. That means a stream of failing action calls and Sentry noise. **[U]**: how often the SDK retries.
- **Accept and block.**
  - `acceptRequest` (upsert + create channel) fails, so a Xolacer can't accept.
  - `blockConversation` runs `freezeStreamChannel` before `markBlocked`, so **a block fails and the Convex rows stay open**.
  - Account deletion's `purgeStreamUser` fails open (per the parent doc).
- **Server-side noise:**
  - `addToXolaceChannel` fails 4 times per sign-up.
  - Announcement pushes go out without a badge (`getStreamUnreadCount` throws; silent ones are skipped).

With the flag **off**, a deleted Stream app changes nothing a user can see: case (a) already hides everything, and nothing reaches Stream. The leftover risk is the cached-credential window before `status` answers on 1.11.0+, which ends in teardown.

Seen anywhere: a crash? None found. An endless spinner? None on 1.8.0+ once `status` answers: every Stream failure becomes `"unavailable"` or keeps the local copy (1.8.0 also has a connect timeout).

## Backend functions old builds call (keep alive)

Every public function in the chat surface that some store build from 1.8.0 to 1.19.0 calls. I grepped `api.*` in `src/` / `apps/mobile/src` at each release commit in the table above **[V]**. Under the store-gap rule (`packages/backend/AGENTS.md`), none may be deleted while the minimum supported version calls it. They can change behaviour, as long as old arguments still work.

**Call Stream (break when the app is deleted):**

| Function | Stream call | Note |
|---|---|---|
| `xolacerChat.getStreamToken` (action) | `upsertStreamUsers` REST, then a local JWT | Every build. Throws with the flag off. |
| `xolacerChat.acceptRequest` (action) | upsert users, create channel | Xolacer chat only |
| `xolacerChat.blockConversation` (action) | `freezeStreamChannel` **before** closing rows | Must not depend on Stream once Stream is going (safety) |

**Convex only (survive Stream's deletion as they are):**

- The switch and the list: `xolacerChat.status` and `xolacerChat.myConversations`. The second carries the announcements row; see [Levers](#levers-the-cutover-can-pull).
- Roster and profiles: `directory`, `xolacerProfile`, `myXolacerProfile`, `upsertMyXolacerProfile`, `generatePhotoUploadUrl`, `setXolacerPhoto`, `publishProfile`, `setXolacerActive`.
- Conversation lifecycle: `getConversation`, `requestConversation`, `declineRequest`, `resumeConversation`, `restConversation`, `archiveConversation`, `unarchiveConversation`, `deleteConversation`, `touchConversation`, `rateConversation`.
- Session-end suggestion:
  - `xolacerChat.sessionSuggestion`, called by 1.13.0 and earlier, already in `DEPRECATIONS.md` (remove-after 1.16.0). That cutoff can't be enforced on builds without the version check.
  - `ai.xolacers.suggest.sessionSuggestion`, called by 1.15.0 on.
- Flags and the age gate: `productFeedbackFlags.flagMessage` (the client also flags in Stream directly). `age.declarations.status` and `declare` (1.16.0 on) are the Xolacer gate, not Stream.

**Called by Stream, not by the apps:** the HTTP route `POST /webhooks/stream` (`http.ts` → `streamWebhook.streamEvents` → `notifyNewMessage`). It is needed for as long as the Stream app can still send `message.new`, since it refreshes `xolace_channel_cache` and sends announcement pushes. Internal functions (`addToXolaceChannel`, `broadcastXolaceChannelPush`, `sendXolaceChannelPush`, `purgeStreamUser`) aren't in the public contract. The parent doc's rule still holds for them: scheduled jobs keep the args they were scheduled with.

## Levers the cutover can pull

**Is there a server switch for the announcements row? Not on its own.** Today the row hangs on two things **[V]**:

1. **`status.enabled`.** False hides the whole tab, row included. This one switch covers both Xolacer chat and announcements.
2. **The row in `myConversations`.** Every build from 1.11.0 draws whatever `kind: "broadcast"` rows the server sends. If none come, nothing draws, and with no pair rows the list falls to the Xolacers segment (`landingSegment`). The text and time come from `xolace_channel_cache`. Opening the row still needs Stream.

So the backend can already *remove* the row for every old build by not sending it (a behaviour change old args accept). It can't keep the row while turning the rest of Connect off with today's flag.

For the map's "Clean cut", here is what each step costs on old builds:

- **Xolacer chat off, announcements kept:**
  - Leave `XOLACER_CHAT_ENABLED` on.
  - Add a second server-side gate, an env flag or a row in a settings table, that makes the old functions behave as if Xolacer chat were off: `directory` → `[]`; `myConversations` → the announcements row only (or pair rows forced to `closed`, so old threads show the closed bar instead of a composer); `requestConversation`, `resumeConversation` and `acceptRequest` refuse; `getConversation` → `null` or closed.
  - Old builds then show Connect with one announcements row and an empty roster ("No conversations yet" / "See who's listening" when there are no pairs).
  - All additive. New builds should read the new `chat/*` functions, so they don't care.
  - **[U]** whether the empty roster is acceptable copy-wise. "No conversations yet... See who's listening" over an empty Xolacers list reads oddly.
- **Announcements frozen on Stream:** stop posting to Stream once the new announcement feed launches. Old builds show the last Stream posts and the row text from the cache. Reactions fail silently. Keep `getStreamToken`, the webhook and the Stream app alive until old builds age out.
  - If new announcements must also reach old builds during the gap, the only route is the parent doc's dual-post.
- **Then delete Stream.** Before doing so:
  - **Either** have `myConversations` stop sending the announcements row to old builds and keep `status` on (the tab is then the empty Xolacers view);
  - **or** turn `XOLACER_CHAT_ENABLED` off ("Nothing here yet").
  - Make `getStreamToken` throw cleanly *before* calling Stream (it already does when the flag is off).
  - Make `blockConversation` close rows without Stream.
  - Stop `addToXolaceChannel` and the announcement pushes.

  Otherwise old builds that open the row hit "Messages couldn't load. Check your connection".

## Open questions

- **[U] Is `XOLACER_CHAT_ENABLED` on in prod today?**
  - `docs/foundation/xolace-system-map-2026-12-14.md` says "Chat is **on** in production", and that the Xolace channel "rides the same switch" **[S]**.
  - `in-house-chat.md` says Xolacer chat is "dark" and "no old binaries in production depend on them".
  - These can't both be right. If the system map is right, old builds use Xolacer chat today, and switching it off is a visible change for real seekers and Xolacers.
  - Check the prod setting (a human, not an agent).
- **[U] Is 1.19.0 public in the stores yet?** It merged to `main` on 2026-12-18 as a store build. Its behaviour matches 1.17.0 and 1.18.0, so the answer doesn't change anything above.
- **[U] What is the current minimum supported version in prod (`/app-version` in admin)?**

## Sources

All read in this repo at the commits named above, on 2026-12-20:

- Mobile (current paths; older releases have the same logic under `src/features/xolacer-chat/`):
  - `apps/mobile/src/lib/stream-chat/stream-chat-provider.tsx`, `connect-plan.ts`, `stream-credential.ts`, `use-unread-badge.ts`, `unread-icon-badge.tsx`
  - `apps/mobile/src/features/connect/`: `use-connect.ts`, `connect-model.ts`, `connect-screen.tsx`, `copy.ts`, `use-chat-warmup.ts`, `use-stream-snapshot.ts`, `list/chats-model.ts`, `channel/{use-channel.ts,channel-model.ts,channel-screen.tsx,copy.ts,posts/use-post.ts}`, `thread/{thread-model.ts,thread-screen.tsx,connection-strip-model.ts,copy.ts}`
  - `apps/mobile/src/components/app-tabs.tsx`
- Backend:
  - `packages/backend/convex/xolacerChat.ts` (`chatEnabled`, `status`, `myConversations`, `getStreamToken`, `acceptRequest`, `blockConversation`, `notifyNewMessage`)
  - `xolaceChannelNotifications.ts`, `streamSetup.ts` (`addToXolaceChannel`), `users.ts`, `http.ts`, `integrations/stream.ts`, `lib/chatNotifications.ts`, `packages/backend/DEPRECATIONS.md`
- Release mechanics: `.agents/rules/release.md`, `apps/mobile/AGENTS.md` ("Release"), `apps/mobile/.eas/workflows/release.yml`, `apps/mobile/CHANGELOG.md`, `git log origin/main --first-parent`.
- Stream: [Freezing channels](https://getstream.io/chat/docs/react-native/freezing_channels/) (fetched 2026-12-20).
- Secondary: `docs/foundation/xolace-system-map-2026-12-14.md` §6.15 and the env table.
