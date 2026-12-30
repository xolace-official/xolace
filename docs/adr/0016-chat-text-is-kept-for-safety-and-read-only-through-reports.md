---
status: accepted
---

# Chat text is kept on the server for safety, and staff read it only through reports

Once Convex holds message text, Xolace keeps it in plain text on the server so it can protect people. The safety classifier can read each message as it is sent, a report can carry the real words, and removed text is kept long enough to act on. In return, three limits hold:
- staff read chat only through a report's **evidence snapshot**, and every view is audited;
- AI other than the safety check never reads chat;
- text nobody can see any more is purged on a fixed clock.

Xolacer chats exist to support someone, not as general messaging, so safety outweighs hiding content from Xolace.

Decided in [Who holds the message text](https://github.com/xolace-official/xolace/issues/1266).

## The rules

**How long text lives**
- A Xolacer chat's text is kept while at least one member can still see the conversation. Once no member can, for example when both accounts are deleted, the conversation is purged. Archiving doesn't count, because an archived chat comes back.
- Announcements are kept indefinitely.
- Each later kind states its own retention. Huddles (v2) settle theirs with the huddle design, using `retainUntil`.

**Removed text is held for 30 days**
- Removed text means three things:
  - a deleted message's original;
  - every edit revision, which is text the others had until an edit replaced it;
  - the messages of a member who deleted their account.
- A blocked message counts too, once its author deletes it or sends another in its place.
- The words of an edit that never went out are not removed text. When its author gives it up, replaces it or deletes the message, they are deleted at once, and only the safety check's verdict stays.
- Other people see a tombstone straight away. The server keeps the original text for 30 days, admin-only, then purges it.
- Within those 30 days, a tombstoned message can still be reported, and its evidence snapshot is taken from the held text.
- If the author has an open report against them or a moderation restriction, the hold lasts until those are resolved, plus 30 days. Deleting an account can't erase evidence that's already in play. A ban is never over, so it holds the text for 30 days from the day it was made.
- When one member deletes their account, the conversation stays for the other person. Their own messages stay, and an "ended" timeline event is written. Today's purge deletes the whole conversation for both people. That is a bug, and this rule replaces it.

- A ban outlives its account, or deleting it would be the way round one: for a year from the ban, Xolace keeps codes made from the person's sign-ins with a secret key, and no text, name or address (#1416).

**Reports and staff access**
- When a message is reported, the server freezes an evidence snapshot:
  - the reported message;
  - its revisions;
  - the 10 messages before it and the 5 after.
- Staff read chat only through evidence snapshots, never by browsing a conversation. Every view writes a `chat_evidence_viewed` row to `admin_audit_log`, kept for 365 days, as letter views are. The `admin` role is enough for v1.
- A snapshot is kept until its report is resolved, plus 30 days. What the reporter wrote goes with it, and staff notes a year after the report is resolved. It survives both the reporter and the reported person deleting their accounts.
- What creates a report (a person, a classifier hit) and what staff can do with one belong to [Moderation policy](https://github.com/xolace-official/xolace/issues/1267).
- Only named people can open the prod Convex dashboard, and the list of them is written down. That access is the one route to message text that the audit log can't see.

**AI**
- In v1, only the safety classifier reads chat: each message as it's sent, with the 10 messages before it as context (ADR 0017).
- Chat never reaches Understanding, Memory, Xolacer suggestions, embeddings or model training.
- The v2 huddle facilitator reads only its own huddle, and the huddle tells people that before they join.

**The person's own controls**
- "Delete all my data" leaves chat alone, and the screen says so. A chat belongs to two people. A person can delete any message of their own, or delete their account.
- A data export includes every conversation the person can still see, exactly as the app shows it. Tombstones stay tombstones, and hidden text and revisions are left out. In v1 an export is still requested by email to privacy@. An in-app "export my chats" stays on the Later list.

## Considered options

- **End-to-end encryption.** Nobody at Xolace could read a chat, but we would lose:
  - the server-side classifier and crisis card;
  - reports we can trust, since evidence would be only what the reporter's phone sends;
  - moderator review and hiding a message;
  - the huddle facilitator;
  - easy history on a new device, web and desktop.

  It would also cost months of key handling. Ruled out of scope for the whole effort.
- **Encrypting text in the app layer.** It adds no noticeable latency (microseconds per message with Web Crypto in Convex). It also protects little: the key lives in the same deployment, and the server has to decrypt to classify, snapshot and export. Limiting dashboard access to named people covers the same risk at no build cost.
- **Wiping a deleted account's text at once.** That keeps "everything goes" literally true, but someone could harass a person, delete their account, and leave nothing to report.
- **Keeping all text indefinitely, or letting staff read any chat.** That gives the most evidence and breaks the promise that a chat is private between two people. A report is the only way in.

## Consequences

- The in-app privacy policy and settings copy change at cutover, as a step of [The switch-over plan](https://github.com/xolace-official/xolace/issues/1270):
  - Xolace stores chat text, and AI screens it for safety;
  - staff see part of a chat, the reported message and those around it, only if one of the two or that screening reports it;
  - "all personal data is permanently purged" gains an exception for removed text held 30 days and for open reports;
  - the sub-processor list changes, with Stream off once it is deleted.
- Removed text needs its own admin-only storage with a purge time, kept apart from what clients can read.
- Reports need the snapshot record and an audit write on every read.
