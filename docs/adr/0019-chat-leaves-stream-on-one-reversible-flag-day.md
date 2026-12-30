---
status: accepted
---

# Chat leaves Stream on one reversible flag day

Xolacer chat moves from Stream to Convex for everyone at once. One server switch is flipped as soon as the first Chat v1 build is live in both stores. Stream is deleted 30 days after both stores' minimum supported version reaches that build. The two systems can't share a conversation: a message sent through Stream on an old build never reaches a v1 build, and the reverse is just as true. Any window where both are live splits pairs without telling them, so the cut has to be one moment. Chat is on in production, so real users see it. The switch keeps that moment reversible until Stream is gone.

Decided in [The switch-over plan](https://github.com/xolace-official/xolace/issues/1270).

## The rules

**The switch**
- `CHAT_V1_LIVE` is a Convex env var that a person sets, never an agent or a pipeline.
- Flipped on, it does two things at the same moment: it cuts Xolacer chat in the old `xolacerChat.*` functions, and it turns on v1 chat for new builds.
- Flipped off, it undoes both, for as long as Stream exists. Messages sent in v1 while it was on don't appear on Stream.
- The backend tells old and new builds apart by which functions they call (old: `xolacerChat.*` and Stream; v1: `chat/*`), with no version check.
- `XOLACER_CHAT_ENABLED` stays on. Turning it off blanks the whole Connect tab on every store build from 1.8.0, announcements included.

**Before the flip**
- The v1 backend deploys dark. It is additive, and it carries the old-build gate, the push-token app-version arg, and `blockConversation` closing the Convex rows before it freezes Stream as a best-effort step.
- A v1 build shows one holding screen across all of Connect, announcements included.
- The flip waits for three things: Zero Data Retention confirmed on the OpenAI project, the Decisions API's p95 under the ~1.5s fail-open budget (ADR 0017), and a staging rehearsal with an old build and a v1 build that flips both ways.

**At the flip**
- **Old builds** keep announcements and lose Xolacer chat. `directory` returns `[]`, `myConversations` returns only the announcements row, and request, resume and accept refuse with a message to update.
- **Announcements:** staff post one last Stream announcement telling people to update, and nothing more there. Convex announcements start empty with a welcome post. Nothing is imported.
- **Pairs' Stream channels** aren't frozen (owner's decision, 30 December 2026). Someone on an old build with a chat open can go on writing there, and a person on v1 never gets it. Building a freeze and its way back wasn't worth delaying v1; the raised minimum ends it for builds from 1.18 on.
- **Existing rows:** requests and chats carry over as they are. The flip time is stored once, and a chat that started before it opens with one line saying earlier messages aren't available.
- **Pushes:** v1 announcement pushes use a new type and go only to push tokens registered with an app version, which only v1 builds send. Old builds never get a push they can't open.
- **The intro screen:** v1 shows it once per person, before the chat list on the first visit to Connect. It covers what's new, that earlier messages are gone, that chat isn't end-to-end encrypted and why, and the policy change. The new privacy policy goes live on the web at the same moment.

**After the flip**
- Each store's minimum supported version goes up to v1 as soon as v1 is live there, outside the usual every-fifth-minor cadence. Builds from 1.18 on then show "Update to continue".
- 30 days after both minimums are raised, a person sets the Convex env var `STREAM_GONE`, the Stream app is deleted and the switch can no longer go back.
- The old public functions and `/webhooks/stream` stay alive without Stream, once `STREAM_GONE` is on:
  - `getStreamToken` throws a clean "chat has moved" error.
  - The webhook returns 200 and does nothing.
  - The rest keep their flip-day answers.
  - Each gets a `DEPRECATIONS.md` entry, `remove-after: app >= <first Chat v1 version>`.
- `integrations/stream.ts`, the Stream SDK, and the Stream-only moderation (the `contact_leak` blocklist, URL detection, the Haiku `moderateChatMessage` path) are removed. After the flip they run only for what old builds with a chat open still write there.
- Stream comes off the sub-processor list.

## Considered options

- **Cut Xolacer chat now and leave it dark for the whole rebuild.** It's simpler and the founder allowed it, but every active pair would be stranded for weeks instead of hours.
- **Cut at the v1 backend deploy.** The backend ships before the store builds clear review, so everyone would lose chat while they wait for builds they can't install yet.
- **Turn off `XOLACER_CHAT_ENABLED`.** It's already there, but it takes announcements down with Xolacer chat on every old build.
- **Run Stream and Convex side by side, or post announcements to both.** That keeps old builds whole, but pairs split across the two systems, and it's the long-lived hybrid the rebuild set out to end.
- **Keep the minimum on its every-fifth-minor cadence.** Builds from 1.18 on would lose Xolacer chat without being told why, when "Update to continue" could tell them.

## Consequences

- Builds older than 1.18 never see "Update to continue". Once Stream is deleted, their announcements show "Messages couldn't load". That's accepted.
- Rollback ends on deletion day. Any v1 problem found after that is fixed forward.
- Push token registration gains an app version (additive). Later pushes that need a minimum client can reuse it.
