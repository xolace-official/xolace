# Xolace

Xolace's language: the words people, code, copy, issues, PRs and tests use for one
product shared by every client (mobile, web, desktop, CLI, admin) and its one Convex
backend. Use each term as defined here.

## Language

### People and the repo

**user**:
A person using Xolace on any client. Identified by Clerk's `tokenIdentifier`
(`iss|sub`); a token from another issuer is a different user.

**admin**:
Xolace staff with `role: "admin"` in Clerk `publicMetadata`, carried as a JWT claim.
Checked in Convex, not just the admin UI.

**agent**:
An AI coding agent working in this repo (you). Not the product's AI features, which
live in `packages/backend/convex/ai/`.

**surface**:
Anything that ships: mobile, web, desktop, cli, admin, docs, plus the Convex contract
itself.

**deployment**:
A Convex deployment unless said otherwise: `prod`, `staging` (the shared backend for
`dev`), `preview`, a per-worktree `dev`, and the dedicated `e2e` one.

**product feedback**:
What a user tells the Xolace team about the app itself: a **problem** (something
broke or felt off), an **idea**, or a **concern** about another user. Read only by
admins, never shown to other users. Not the feedback a user gives on a reflection
(a mirror miss, how a session left them), which stays with their emotional data.
"Report a problem" is how the app offers it, not a kind of report.
_Avoid_: bug report, support ticket

### Showing up and rewards

**achievement**:
One specific thing a user has done that Xolace recognizes (joined, a 10-day streak).
Rewards showing up and trying things, never how much someone struggles. Not a streak
**milestone**, which only drives savers.

**badge**:
The visual mark of exactly one achievement. No tiers; each rung of a ladder (5-, 10-,
20-day streak) is its own achievement with its own badge.

**spark**:
The points an achievement awards; sized by how much showing up it took, never by
struggle. A user has **sparks earned** (lifetime, only grows) and a **spark balance**
(what's left to spend, e.g. on a streak freeze). Earned only, never bought. Distinct
from a **credit**, *ember*, *kindling*, and the vent's spark particles.

**showed up** (a day):
A local day on which the user did at least one thing that counts toward the streak.
Several actions are still one day; a day a freeze or revive covered is not one.
**Days showed up** is the lifetime total, gaps allowed, never resets. Same days as the
**streak**, which counts them only in a row.

### Credits

**credit**:
The one currency a user spends on features that cost Xolace per use (talk, making a
piece). Each such feature has a price in credits. Credits are given or bought, never
earned by showing up, and never convert to or from sparks. A user's **credit balance**
is their allotted credits plus their purchased credits.

**allotment**:
The credits Xolace gives a user each month (the user's local calendar month): one size
for free users, a larger one with Plus. Each month refills the user's **allotted
credits** back up to the allotment; what was left does not carry over. Plus ending
drops allotted credits to the free allotment. A new user's first allotment arrives at
signup; there is no separate welcome grant. Allotted credits are spent before
purchased ones.

**purchased credits**:
Credits a user bought in a **credit pack**, claimed from a **gift**, or that Xolace
staff granted them as goodwill. They never expire, survive Plus starting or ending,
and belong to the Xolace account that holds them: they never move to another account
and are forfeited when the account is deleted.

### Reflecting and venting

**reflection**:
A session in which a user writes or dictates what's on their mind and Xolace answers
with a mirror of it. It is kept: its words can become memory, and one that ends
unresolved leaves a follow-up. Not a vent, which keeps nothing, and not a Talk.
_Avoid_: vent, journal entry

**vent**:
A user saying aloud, for a couple of minutes, what's weighing on them and letting it
go: Xolace answers in a few spoken words and keeps nothing they said. Not a reflection.
_Avoid_: reflection, voice note, rant

**opening question**:
The question Reflect shows a user as they start a reflection: the default one, a monthly
event's, a library read's, their kept question, or one picked for them. It is Xolace's words, never the user's.
_Avoid_: prompt (that is what an AI model is given)

**opening line**:
A line of the user's own, from a past session or a reply to a quote, that Reflect shows
back to them to start a reflection from ("You wrote: ..."). Not an opening question,
which is Xolace's words.
_Avoid_: seed, prompt

**feeling name**:
A short name for a feeling the user keeps meeting ("the Sunday brace"), offered by Xolace
from their own words and kept only once they accept or change it. From then on it is
theirs: Xolace may say it back to them, and they can forget it like anything else in
memory. A name they skip is never kept.
_Avoid_: handle, label, tag (an emotion Xolace reads in a session is Understanding)

**kept question**:
The one question a user chose, at the end of a reflection, to come back to. It waits for
them until they answer it, let it go or it lapses, unseen for a while after a hard
session, and becomes the opening question of the reflection it starts. Its **reminder**
is the one message they can ask Xolace to send about it, three days on. Not a follow-up,
which Xolace opens by itself and which asks how something sits now.
_Avoid_: follow-up, prompt

### Memory

**memory**:
Everything Xolace keeps about one user to understand them over time. Each user's
memory is their own, never searched for or shown to another user.
_Avoid_: knowledge, context (for what is kept)

**Understanding**:
Xolace's structured reading of one session: the emotion, how intense it was, its
themes and the user's own words for it. One per session.
_Avoid_: emotional metadata

**episode**:
The searchable memory of one session, built from what the user said, how Xolace
mirrored it and its Understanding. One per session.
_Avoid_: episodic memory (for one entry), memcell

**memory item**:
One sentence Xolace keeps about a user: a fact, a preference, an upcoming event, a
person in their life or a tool that helps them. Each records where it came from and
whether the user said it or Xolace inferred it. The user sees every item on What
Xolace remembers, told or a guess; a guess they confirm becomes theirs, one they decline
goes.
_Avoid_: fact, atomic fact, a memory (for one item)

**correction**:
A user telling Xolace, in a reflection or a Talk, that a memory item is wrong ("it was my
brother, not my dad"). Xolace keeps a new version of the item in the user's words, which
replaces the old one for every reader, and takes it in with one quiet line. Only facts,
people and preferences are corrected, never how the user felt: two hard Sundays never
contradict each other.
_Avoid_: edit, update (for what the user says), fix

**tool**:
A memory item for something that helps a user, with when to use it, the steps and
how to tell it worked. Xolace suggests one when the user says something helped; a
support kit will add ones the user chose.
_Avoid_: coping strategy, skill (for one item)

**outcome event**:
A follow-up answer linked to a tool: the follow-up's anchor when it is one, else the
tool the user used before it, or the tool they picked as what helped. Answers that say
it helped make that tool weigh more for them; answers that say it didn't, or that things
got heavier, make it fade. Not having used it moves nothing.

**upcoming event**:
A memory item for something dated the user said is coming (an interview on Thursday,
an anniversary they named). It expires a few days after its date, or recurs if the user
said it does.

**anticipated moment**:
A memory item for a time that tends to be hard for a user, recognised from what they
have told Xolace about it several times (Sunday evenings, exam season). Always Xolace's
inference, never something the user said; sensitive dates are never anticipated, only
stated.
_Avoid_: foresight, prediction

**day-shape**:
What a daily quote's day holds for a user, said without naming why ("a day they've been
building up to", "the day after something was hard"). Code derives it from their upcoming
events, anticipated moments and yesterday's follow-up answer; it replaces the day's
random angle in the quote prompt.
_Avoid_: day context, mood of the day

**memory profile**:
The short summary of a user that Xolace carries into every conversation, built from
memory items that each point to their evidence. Not the user's profile row.
_Avoid_: semantic profile, profile (alone)

**insight**:
An observation Xolace writes about a user across several sessions, citing the sessions
it rests on. It goes when the sessions it cites go.
_Avoid_: pattern (that is the usage pattern behind pattern nudges)

**personal memory**:
The user's setting that lets Xolace keep their words between sessions. Off, Xolace
keeps how sessions felt, but no words, memory items or memory profile. Turning it off
purges what was kept; turning it back on starts fresh.

**emotional signature**:
An insight on how a user's feelings tend to move, such as what tends to come before
relief, citing the sessions it rests on. Xolace Plus only; it rides with the memory
profile and goes when a session it cites goes.
_Avoid_: signature (alone), emotional pattern

**memory gate**:
The one way any part of Xolace reads a user's memory. It applies personal memory and
the crisis rules for every reader: a crisis session's words never come back.
_Avoid_: memory service, memory layer

**forget**:
A user asking Xolace to stop remembering something: one memory item, or everything about
a topic. The session it came from stays the user's. Not deleting a session, which
removes the session itself. A forgotten item leaves every reader at once; the user can
undo it for 7 days, then nothing of it remains and its sessions' episodes are rebuilt
without it.

**do-not-record list**:
What a user has asked Xolace to forget, in their own words, kept so Xolace never learns
it again. Forgetting an item adds it, with the item's own words; forgetting a topic adds
the topic as they said it too. The user can see and clear it, and Xolace may learn a
cleared entry again.

### Follow-ups and outreach

**follow-up**:
The check-in card Xolace keeps for a session that ended unresolved, from creation
until it's answered, dismissed or expires. The app calls it a "check-in" (A check-in
from yesterday); that is not an event check-in.

**answer**:
A user's response to a follow-up, given in the app or on a channel, in the words its
anchor offers (how an event went, whether a tool helped, how things are with someone)
or, for a mirror, how it sits (lighter, still with it, heavier, worked through it).
Every answer also reads as lighter, still with it or heavier. Dismissing a follow-up or
letting it expire is not an answer.

**anchor**:
The one thing a follow-up asks about: an upcoming event they told Xolace about (asked
about ahead of it or after it, whichever it is when they see the question), a tool they
said helped in that session, something else they told Xolace in it, or else their
mirror. Only what the user said, never Xolace's guess. A follow-up never anchors on a
tool they didn't use that session: asking about one would be advice.
_Avoid_: topic, subject (for what a card asks about)

**outreach**:
A message Xolace itself initiates to a user outside the app. Its reason is its
**intent** (a nudge, a gentle return, a pattern nudge…). A message relaying something
another person did (a chat message) is a notification, not outreach.

**channel**:
A place outreach can land: push, Telegram, email, later SMS and others. A user
**links** a channel before Xolace may reach them there; signing up links email, since
the address comes verified from the sign-in provider. Each channel is open to free
users or only to Plus, and that can change at any time.

**delivery**:
One outreach landing, or failing to land, on one channel. One outreach can have
several deliveries.

**nudge**:
An outreach a follow-up sends to invite the user back to its card. Gentle returns and
pattern nudges are other intents, not nudges.

**event check-in**:
An outreach around an upcoming event or anticipated moment in the user's memory. Not a
nudge, which invites the user back to a follow-up's card. Delivered, it opens a card
of its own (or the session's card already on that event and day) on the check-in
screen, eyebrow "Checking in": how they feel on the day, how it went the day after,
or the moment's own question. A card it opens of its own closes when the message's
day ends, or unanswered when "It got moved" moves the event (the new day gets its own
check-in); a session's card keeps its follow-up's lifecycle, re-dated by a move. On the
day and at a moment it may offer a **stress experiment**, never the day after.

**welcome**:
The one outreach every user gets once, after signing up. Never sent twice, never to
someone who signed up before it existed.

**gist**:
A weekly piece of mental-health reading that every subscriber gets in the same form.
Drafted by AI, sent only once a person at Xolace approves it; a week with no approved
gist sends nothing. Nothing in it is about the user. Opt-in.

**recap**:
An outreach summarizing one user's own week. It carries only showing-up facts (days
showed up, streak, achievements, sparks), never what the user said, felt or struggled
with. Opt-in. Not a gist, which is the same for everyone.

**account notice**:
A message about the user's account itself (data export ready, deletion confirmed,
trial ending). Sent because something happened to the account, not to bring the user
back, so it is not outreach and ignores outreach opt-outs.

### Between users

**Xolacer**:
A trained peer volunteer, promoted by Xolace staff by hand, whom a user can ask to chat.
Not a therapist and not AI. A Xolacer is still a user and a camper.
_Avoid_: ambassador

**camper**:
Xolace's own word for a user in product copy. Every user is a camper, Xolacers included.

**seeker**:
The user in a Xolacer chat who is seeking help from the Xolacer. A role in one chat, not
a kind of user.

**Xolacer chat**:
A one-to-one chat between a seeker and a Xolacer, which the seeker asks for and the
Xolacer accepts. A seeker and a Xolacer have at most one: asking again after it rested,
or after a request was declined or expired, reopens the same chat, history and all.
_Avoid_: DM, Xolacer DM

**resting**:
A Xolacer chat that has gone quiet, or that the Xolacer has wrapped up. Both sides can
still read it, but nobody can send until one of them picks it back up. Not ended: an
ended chat can't be picked back up. Not archived either: archiving only hides a chat
from one person's own list.
_Avoid_: paused (a paused Xolacer is off the roster, which says nothing about a chat)

**request**:
A seeker asking a Xolacer for a Xolacer chat, which the Xolacer accepts or declines, or
which expires. Until it is accepted there is no conversation to write in.
_Avoid_: invite

**camper tag**:
The name a Xolacer sees for a seeker (`Camper####`) in place of the seeker's real name.
Each Xolacer sees a different one for the same seeker.

**announcement**:
A message from Xolace to every user, written by staff and shown in Connect. Users can
react to one but never reply. Not outreach, and not a message between users.
_Avoid_: Xolace channel, broadcast, post

**huddle**:
A small group chat that opens and closes at set times, guided by an AI facilitator.
Planned, not built.
_Avoid_: circle, group chat

**letter**:
A short, anonymous message of encouragement that one user (the **sender**) writes for
a stranger, and Xolace chooses who receives it (the **recipient**, always someone who
opted in to receive letters). A letter is **received** once Xolace places it with its
recipient, whether or not they have read it (not "delivered": that is outreach's
word). The recipient can **acknowledge** a letter once, without words, and never reply
to it. Not a peer reflection (Xolace distils that from a user's own session) and not
outreach (a person writes a letter, not Xolace). The push telling someone a letter
reached them, or that theirs was received or acknowledged, is a notification.

**peer reflection**:
A short first-person line Xolace distils from one user's session or follow-up answer
and, with their consent, adds anonymously to a shared pool that others feeling
something similar are shown. The user it came from is its **contributor**; a
contributor is never shown their own. Not a letter (a person writes that to a
stranger, Xolace only distils a peer reflection).
_Avoid_: echo (an early name for these)

**peer line**:
The one peer reflection the "You're not alone" card shows in place of its own words, when
one is close to what the person just reflected on. Fewer peer reflections may be one than
are in the pool: a person meets it without having asked to see others'.
_Avoid_: quote, match (any peer reflection the peer reflections screen lists)

### In a conversation

**conversation**:
Any place messages live: a Xolacer chat, a huddle, or announcements. A scheduled chat is
a conversation with set opening and closing times, not a kind of its own. The **thread**
is the screen that shows one conversation.
_Avoid_: channel, room

**member**:
A user taking part in a conversation, in a role there (seeker, Xolacer, huddle
participant). Someone who leaves is still the member who wrote what they wrote.
Announcements have no members, and the facilitator and Xolace are never members.
_Avoid_: participant (for the general idea), subscriber

**facilitator**:
The AI that guides a huddle. It speaks in the huddle but is never a member, and never
stands in for a person.
_Avoid_: bot, moderator, AI user

**timeline**:
Everything in one conversation, in the order it happened: messages, cards and timeline
events.

**message**:
Something said in a conversation by a member, by the facilitator, or (as an announcement)
by Xolace. Only messages from others count as unread.
_Avoid_: post, chat (for one message)

**card**:
A structured block Xolace places in a timeline, such as crisis resources or safety tips,
sometimes for one member's eyes only. Not a message: it never counts as unread, and
answering one is not replying.

**timeline event**:
A one-line note in a timeline that something happened to the conversation: accepted,
rested, picked back up, ended, someone joined. Says who did it, but for one that ended:
only whoever ended it is told that they did. Never counts as unread.
_Avoid_: system message

**ended** (a Xolacer chat):
Over for good, because one side blocked or deleted their account, or the Xolacer left. Still
readable by both sides unless the seeker blocked the Xolacer, or a side's account is gone.
_Avoid_: closed (in copy), deleted

**reaction**:
One emoji, any, that a person puts on a message, at most one per person per message;
choosing another replaces it.
_Avoid_: like, tapback

**delete** (a message):
Its author removing it for everyone; a "This message was deleted" mark stays in its
place, unless nobody else ever had it. Any staff member deletes an announcement, and
nothing stays in its place. Not a hide.
_Avoid_: unsend, retract

**hide** (a message):
Xolace's moderators removing a message for everyone; it shows as removed by Xolace. Not
a delete.
_Avoid_: delete (for a moderator's action), censor

**evidence snapshot**:
The frozen copy Xolace keeps when a message or a person is reported: the message (for a person,
the chat's latest), the messages around it, and what each said before an edit. It is the only way staff read a chat.
_Avoid_: transcript, chat log

**report** (in chat):
A message or a person put in front of Xolace's moderators, either by a member or by the
safety classifier. It carries an evidence snapshot, and staff uphold it or dismiss it, once.
_Avoid_: flag, concern (that is product feedback)

**warning**:
A private card from Xolace's moderators telling one member that something they sent broke
the rules. Nothing else changes for them.

**lock** (a conversation):
Xolace's moderators stopping everyone from sending in one conversation until they lift it.
Not resting or ended, and not an app lock.
_Avoid_: freeze

**restriction**:
Xolace stopping one person from sending in any chat for a set time. They can still read.
_Avoid_: suspension, mute (that is a person's own setting)

**ban** (from chat):
Xolace removing chat from a person's account for good, which ends all of their
conversations. A banned Xolacer also leaves the roster. Once the account is deleted, the
**ban record** keeps chat from a new account with the same sign-in, for a year from the ban.
_Avoid_: block (that is a user's action)

**archive** (a conversation):
A person taking a conversation off their own list. Nobody else is affected, and it comes
back when someone else's message arrives.
_Avoid_: delete (for a conversation), hide

**mute** (a conversation):
A person silencing pushes from one conversation, for a while or until they undo it.
Unread still counts.

**block**:
A user stopping another user from reaching them anywhere in chat. It is between two
people, not one conversation: it ends a Xolacer chat between them, and in a huddle the
blocker no longer sees the other's messages. Blocking a support kit's maker is separate:
that person's kits leave the blocker's shelf, links, updates and offers, kits already
installed stay, and chat between them doesn't change. The maker isn't told.
_Avoid_: ban (that is Xolace's action, not a user's)

**blocked message**:
A message the check before delivery stopped, so only its author ever sees it, with the
reason, Edit and Delete. Nobody blocked anybody: a **block** is between two people.
_Avoid_: not sent (that one the server never kept: it refused it, or the message waited on
the phone too long to go by itself)

### On the device

**offline**:
The user's device has no internet: mobile data off or out of range, airplane mode, no
Wi-Fi. Being offline means Xolace can't be reached either, but Xolace being
unreachable while the device has internet is not being offline.

**widget**:
Xolace on the user's home screen or lock screen. It shows one **headline** and one
**quick action**. Not a channel: what it shows is not outreach and has no delivery;
removing the widget is the opt-out.

**headline**:
What a widget says right now. Either Xolace speaking first (a follow-up waiting, an
unopened letter, a streak not yet kept today, a new achievement) or, when it has
nothing to say, a showing-up fact.
_Avoid_: prompt, nudge

**quick action**:
A widget's one-tap way into the app. Every widget has one, in every state; it follows
the headline unless the widget is pinned.

**pinned widget**:
A widget the user set to always show one thing (a showing-up fact or today's quote),
with a quick action they pick, instead of letting Xolace choose its headline. Not a
pinned badge, which is a badge the user put on their profile row.

**app lock**:
An optional lock on the mobile app, set per account on one phone: Face ID, Touch ID,
a fingerprint or the phone's own passcode opens Xolace when it starts and after time
in the background. It covers the app, never a **public surface**, and guards against
someone holding an unlocked phone, not someone who knows its passcode. Not the phone's
lock screen.

**public surface**:
Anywhere someone other than the user may see what Xolace shows: widgets, the lock
screen, notification previews. Telegram counts too, at a stricter bar, since its
history outlives the lock screen. Not a **surface** (something that ships).

### Kindling and support kits

**kindling**:
The 2 or 3 next steps Xolace puts together for a user after a session that qualifies,
shown on Today: an exercise, a read, a track, a Xolacer to talk to. Plus can get one
after a qualifying session each day; a free user gets one a week. Either way it holds
the same steps, Plus-only ones included. A new one replaces the last. Not the free
next step offered after the mirror.
_Avoid_: path (the code's name for it), next steps (alone)

**twig**:
One step in a kindling.
_Avoid_: path step (the code's name for it)

**support kit**:
A named bundle of what helps with one situation (exams, a breakup, can't sleep), made
by a person. A user who installs one gets their own copy. "Kit" alone is fine in copy.
_Avoid_: toolkit, pack, playbook

**kit item**:
One thing in a support kit that helps. Either a **Xolace item**, which opens something in
Xolace (an exercise, a track, a read), or a **plain item**, something done away from
Xolace (make tea, go outside, call someone). A kit's items are a set to pick from, not
steps in order. Installing a kit makes each one a tool for the user; its maker keeps their
own tool for an item drafted from it.
_Avoid_: card, entry, step (for one item)

**installed kit**:
A user's own copy of a support kit, linked to the kit and the version they installed so
a newer version can be offered. Its items are their tools: changing one changes only
their copy, never the maker's kit. A maker has one of their own kit.
_Avoid_: subscription, saved kit

**remix**:
A new support kit a user makes starting from an installed kit. It always credits the
kit it came from, however much it changes, and the original is untouched. Not editing an
**installed kit**, which changes only the user's copy and keeps it the same kit.
_Avoid_: fork, copy, clone

**shelf**:
Where the support kits Xolace has reviewed are browsed, in the order the Xolace team
sets, never by what fits a person. A kit is on it or not; being picked for the season or
placed first is separate.
_Avoid_: store, marketplace, gallery, catalogue

**need** (of a support kit):
A moment a support kit is for (Exams, Can't sleep), from a short list the Xolace team
keeps. The shelf is browsed by it. Never a diagnosis.
_Avoid_: category, tag, topic (a topic is Explore's), condition

**link-only kit**:
A support kit its maker shares by link without putting it on the shelf. Anyone with the
link can install it; Xolace hasn't reviewed it, and says so before it is added. Not a
kit on the shelf, which is reviewed before it lists.
_Avoid_: unlisted kit, private kit, shared kit

**partner kit**:
A support kit made with an organization outside Xolace, credited "With ‹partner›". An
admin enters it, with when the partner approved the wording in writing; another admin
reviews it.
_Avoid_: sponsored kit, brand kit

**vouched**:
The mark on a kit by a partner or by a Xolacer in good standing (not paused, no
**takedown** of a kit of theirs or an item of one): we know who made this. Never that the kit works.
_Avoid_: verified, certified, trusted

**shelf consent**:
What a maker gives to put their support kit on the shelf: the first name to show, a
campus if they like, and three yeses, over everything that will be public.
_Avoid_: publish form, submission form

**kit review**:
A person on the Xolace team deciding on the one version a maker sent for the shelf:
approved, changes asked for, or rejected, with the reason. They never edit it. A new
version of a kit already on the shelf is reviewed the same way, and so is a listed kit
when something it opens is gone, which nobody sends.
_Avoid_: moderation (that comes after a report), approval (one outcome of it)

**appeal**:
A maker asking for another look at one rejection, once even if they take it back, with a note only the team reads.
Another admin than the one who rejected it decides, and a second no is final.
_Avoid_: resubmission (sending a changed kit again), dispute

**kit report**:
Someone telling Xolace a support kit is wrong, from the app or its public page, with or
without an account. All of one kit's open reports are one case an admin dismisses or
upholds. The reporter hears that it was looked at, never the outcome.
_Avoid_: flag (a word check's finding), complaint

**takedown**:
Xolace removing a support kit, or one item of it, for content its rules ban. It reaches
every installed copy. Not a **delisting** or a **withdrawal**.
_Avoid_: ban, removal (alone)

**delisting**:
Xolace taking a support kit off the shelf and closing its link until the maker fixes
it, for wording that breaks its rules without being banned content. Installed copies
stay, and the maker can submit it again: for the shelf, or, when they can't use it, to
have its link opened again and nothing more. A serious **kit report** causes one at once,
before anyone has looked. Not a **takedown** or a **withdrawal**.
_Avoid_: suspension, hiding

**withdrawal**:
A maker taking their support kit off the shelf, ending its link, or leaving Xolace; an
admin does it for a **partner kit** or a team kit, whose maker has no account. Installed
copies stay with the people who installed them, by "a former maker". Not a **takedown**
or a **delisting**.
_Avoid_: unpublish, delete (for a kit)

**kit numbers**:
How a support kit is going, in people: who added it, who said something in it helped, who
made a **remix** of it. Its maker reads them rounded, as of Monday, and never who, or what
didn't help; admins read the raw counts. The maker's own copy never counts.
_Avoid_: analytics, downloads, installs (for how many people)

**watch flag**:
Something about a support kit for the Xolace team to look at and decide on: banned content
found on the shelf, an upheld **kit report**, an item several people felt worse after, or a
crisis near a **stress experiment**. Nothing acts on one, and it never says who.
_Avoid_: alert, escalation (the crisis itself)

**stress experiment**:
One support kit item Xolace offers a user on its own to try, with a check-in afterwards
asking whether it helped. A way of offering a kit item, not a separate thing.
Every unasked kit offer is one; a kit item the user opens, or that Talk names when they
describe the moment or ask, is not.
_Avoid_: challenge, tip, hack

### Pieces and gifts

**piece**:
A piece of music a user had Xolace make for them, from a description and, if they
want, lyrics (their own or ones Xolace drafted). It belongs to the user who made it
(its **maker**), and no one else hears it unless the maker chooses to share it. It is
theirs until they delete it or their account. Not a library track, though a piece its
maker offers up may one day become one.

**gift**:
Credits (in a credit pack's size) or one month of Plus that one user (the **giver**)
buys new for someone else, never taken from what the giver already holds. It reaches
that person however the giver chooses to send it, and becomes theirs once they
**claim** it. The giver learns only whether it was claimed, never anything about the
account that claimed it. A Plus month claimed by someone who already has Plus waits
and starts when their Plus ends. A gift the giver is refunded for before it's claimed
is cancelled. Not a letter (a gift has a price) and not a referral. A maker sending
someone their piece is sharing it, not gifting it.

**gift offer**:
Xolace inviting a user, inside the app, to give a gift. It is never outreach and never
shown to anyone under 18. Not a gift.
