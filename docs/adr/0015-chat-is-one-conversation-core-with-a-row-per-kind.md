---
status: accepted
---

# Chat is one conversation core with a row per kind, and a Xolacer chat starts at accept

In-house chat has one shared core for every **conversation** (Xolacer chat, huddle, announcements). It owns the timeline, membership, per-person state, reads, reactions, blocks, moderation hooks and the composer state. Each kind keeps its own row for what only it has: for a Xolacer chat, `xolacer_conversations` keeps the request, why it rested or ended, the camper tag and the rating, and points at its core row. A kind's mutation writes both rows in one transaction. The core checks status and never decides a transition. Membership (role, access, the name shown, the `seq` joined at) is split from per-person state (read position, mute, archive), because in Convex every mark-read would otherwise re-run each query that reads the roster. Announcements have per-person state but no members.

Unlike every reference app, a Xolacer chat's conversation is created only at the Xolacer's **first accept**. Rocket.Chat queues a room, Bluesky and Signal let messages wait in a request, and Chatwoot opens a conversation at the first message. In peer support, nothing a seeker writes should reach a Xolacer before they say yes, so a request carries no timeline. There is one conversation per seeker–Xolacer pair, ever: asking again after a rest, a decline or an expiry reopens the same timeline, as the row per pair does today.

Decided in [The chat domain model](https://github.com/xolace-official/xolace/issues/1263), from studying Rocket.Chat, Chatwoot, Mattermost, Status, Signal, Bluesky and the Convex chat samples.

## Considered options

- **One flat conversation record with optional per-kind fields** (Rocket.Chat's rooms, Signal iOS before `GroupRecord`). Simpler at first, but it grows sideways with each kind, and Signal later moved group data out anyway.
- **Messages before accept, held from side effects** (Bluesky, Signal message requests). That gives a natural home for a request note, but it lets unasked content reach a Xolacer. If a request note is ever added, it is one screened field on the request, which becomes the first message only on accept.
- **A new conversation for each chat with the same pair.** Each chat would get a clean history and rating, but it would break today's rules (decline cooldown, "can't reopen after the Xolacer left"), and the seeker would lose their history with that Xolacer.

## Consequences

- Huddles in v2 add a `huddles` row and a kind value, with no change to the core's tables.
- The core status union (`upcoming | open | resting | closed`) has no `requested`: requests live only in the kind's row.
- A moderation lock sits beside the lifecycle status, so a takedown never overwrites it.
