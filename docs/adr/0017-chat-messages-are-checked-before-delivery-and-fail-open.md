---
status: accepted
---

# Chat messages are checked before delivery, and the check fails open

Every chat message is checked before the other person can see it. If the check breaks or runs late, the message goes through anyway, and a crisis is never blocked. A check that runs only after delivery comes too late: the other person may already have read the message, and a push preview on a lock screen can't be taken back. A check that blocks broadly, or that holds messages whenever the provider is down, would silence people in a peer-support app at the worst moment. Those people are describing abuse, self-harm or assault they lived through, or they are in crisis.

Decided in [Moderation policy](https://github.com/xolace-official/xolace/issues/1267).

## The rules

**The send path**
- `send` writes the message as pending. The author sees it at once. Nobody else sees it, and no push or unread count goes out yet.
- At the same moment, a scheduled action runs three checks:
  - the contact regex (`lib/contactPatterns.ts`);
  - OpenAI's moderation endpoint;
  - OpenAI's Decisions API.
- The check releases the message, or blocks it. A blocked message is shown only to its author, as "This message wasn't sent", with the reason and a way to edit it.
- If nothing has decided within about 1.5s, a fallback releases the message (fail open). The one exception is a message that may share contact details, which stays blocked (below).
- A check that failed or was lost by then runs again, up to three times in about 17 minutes, so a short outage doesn't hide a crisis. One that outlasts them still can: nothing looks at the message after the last. What a recheck finds brings help and never changes what was released.
- Push and unread fire when a message is released, never when it is written.

**What blocks**
- A contact-detail regex hit, even in a message from someone in crisis (owner's decision, 25 December 2026). Its author sees why at once and can edit it; waiting for the crisis answer would hold up every block. Chat makes two exceptions, which letters don't (owner's decision, 25 December 2026):
  - A helpline listed in `lib/crisisResources.ts` is never a hit, however it is written, if it is the whole number: with a loose digit written against it, it blocks, since a short code can sit inside somebody's number. Opening hours, a list's marker and other listed numbers may stand beside it. Every other number blocks, a real helpline's too: the Decisions API was tried on them, and gave a personal number called "this helpline" the same 0.00 as a real one.
  - A mention of Instagram with no handle or link is judged by its meaning. It goes out only if the Decisions API is clear that nobody shares contact details (0.15 or less). A higher score, no answer by 1.5s, a refusal or a failure blocks it. **This is the one place the check fails closed**: a contact detail can't be taken back once it is read, and its author can still send the message without the name. Where it was blocked for want of an answer, its author is told that it couldn't be checked, not that it shares contact details (owner's decision, 29 December 2026).
- Moderation endpoint hits:
  - `sexual/minors` above its threshold;
  - `harassment/threatening`, `violence` or `sexual`, but only at high confidence. The first two don't block when it also hears self-harm, which it can mistake for them; the Decisions API still can. The faintest hint of self-harm (0.1) is enough for that, so if the Decisions API is then slow, fails or refuses, a message that moderation hears as a threat or violence goes through at 1.5s. The owner accepts that trade (25 December 2026): blocking someone in crisis is the worse mistake.
- Any of the Decisions API's severe questions, if it answers within the 1.5s limit.
- Self-harm and crisis signals **never** block, hide or open a report against the author. They show the author a private crisis-resources card. If the author is the seeker, the Xolacer gets a private card on how to respond. At the crisis level, the server also raises an escalation as sessions do: an `escalation_events` row with the source `chat`, the staff email, and an acute follow-up card. An escalation never unlocks the transcript. A message blocked for its contact details still brings its author the card and the escalation, but the Xolacer gets no card, which would reveal that a hidden message exists.
- The author's own card comes from either check, as soon as one hears self-harm. Telling anyone else takes more (owner's decision, 25 December 2026): the staff alert, the follow-up and the Xolacer's card need the Decisions API to hear it. Moderation's self-harm scores count for those only when the Decisions API fails, leaves a question open or hasn't answered at 1.5s, so an outage can't silence an alert. Moderation scores what a message is about, so it alerted staff about someone who had written "Kill yourself" to the other person. That person still gets a card they don't need: the owner prefers that to a missed crisis that brings nothing.

**After release**
- A Decisions API answer that arrives after release still acts on the message:
  - a high-confidence harm to others hides it and opens a report;
  - anything lower opens a report and leaves the message up;
  - crisis signals drive the cards above.
- Its input is the message plus the 10 messages before it, with camper tags in place of names. Each category is its own `predicate` question with its own threshold.

**Reports**
- A report is one record with a source: a member or the safety classifier.
- There is no separate "flag". Long-press "Flag" and the thread menu's "Report a concern" become "Report message" and "Report [name]".
- Every report freezes an evidence snapshot, as ADR 0016 describes.

## Considered options

- **Check only after delivery.** It adds no delay, but the other person may see the message, and pushes leak its text, before it can be hidden.
- **A regex check before delivery and the classifier after.** A regex catches exact patterns such as contact details. It can't recognise sexual content or a threat.
- **Fail closed, holding every message until it is checked.** That's safer against a provider outage, but chat would go down whenever OpenAI does. Huddles (v2) may choose fail closed. Xolacer chats don't, but for a possible contact detail.
- **Hold messages from new members for review.** Not needed while a Xolacer chat only starts when the Xolacer accepts. Huddles decide this for themselves.
- **Keep the Haiku classifier.** It can be given our own categories, but it generates text: it is slower, it is charged for output, and it can't fit in the 1.5s limit. The Decisions API returns a probability per question with no output charge, and it takes the conversation as input.

## Consequences

- ADR 0016's "one message at a time" becomes "one message plus the 10 before it" for the safety classifier. No other AI reads chat.
- The OpenAI project needs Zero Data Retention requested. The Decisions API's p95 is measured on test conversations before the 1.5s limit is tuned. Today the docs give no latency figures.
- Stream's `contact_leak` blocklist, its URL detection, and the Haiku `moderateChatMessage` path are retired at cutover.
