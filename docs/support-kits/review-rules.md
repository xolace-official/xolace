# Support kit review rules

Version: 1

What a kit has to pass before it goes on the shelf, for the admins who review it.
Settled in [#1193](https://github.com/xolace-official/xolace/issues/1193). Every
decision records this version. When a rule changes, raise the version here and
`KIT_REVIEW.rulesVersion` in `packages/backend/convex/lib/shared.ts` together: a test
fails until they match.

## How a review works

- An admin reads the version its maker sent and approves it, asks for changes, or
  rejects it. Nobody skips review.
- **Never edit a kit.** Send it back with a reason and, if it helps, a note.
- Assume any kit on the shelf can reach a 13-year-old: they can see it and add it.
- Decide within 72 hours of the submission. A maker has one kit waiting at a time.
- An admin who made or entered a kit doesn't decide on it, and the admin who rejected
  one doesn't decide on its appeal.
- Go through the four steps below before you approve. Words Xolace flagged and the
  maker kept are marked: read those first.
- The maker reads the reason and the note. Say what to change, plainly.
- Ask for changes when a change would fix it. A rejected kit can't be sent again: its
  maker can appeal once, with a note only the team reads, and another admin decides.
  Taking the appeal back uses it up. Rejected again, it's final.
- A **new version** of a kit on the shelf gets the same four steps. The queue shows what
  it changes; the version that's live stays on the shelf until you approve. Rejecting one
  is about that version alone: the kit stays, and its maker can send another.
- When a maker deletes their data or account, what you decided on stays, without their
  notes, "how to tell" and who they'd reach out to. The names, steps and "when to use"
  stay; "(removed)" stands for any with a contact or link in it, or flagged for naming
  someone.
- **Content gone**: when something a kit on the shelf opens is no longer on Xolace, the
  kit comes back to the queue by itself. Keep it as it is if it still helps without that
  item, ask its maker for changes, or delist it until it's fixed. The item shows as
  unavailable meanwhile, and a kit
  with nothing left to open is off the shelf until something is back. Reason:
  `content_gone`, set for you.

## 1. Banned for everyone

These break the Terms, on the shelf or not.

- Anything that encourages, promotes or teaches suicide or self-harm.
- Anything that encourages, promotes or teaches eating disorders.

Coping ideas, where to get help, and what someone lived through, without methods, are
fine.

Reasons: `self_harm`, `eating_disorders`.

What puts children or teens at risk, or breaks the law, breaks them too. Those two are
reasons to take a kit down (`child_safety`, `illegal`), not to send one back: see "Taking
a kit or an item down".

## 2. Not on the shelf

- Fasting, or restricting food. `fasting`
- Starting, stopping or changing medication. `medication`
- Supplements, herbal remedies, alcohol, drugs, or caffeine as a fix. `substances`
- Extreme cold: ice baths, long exposure. `extreme_cold`. Cold water on the face or a
  cold shower is fine.

## 3. Health claims

Read the title and the needs first: they are held to the strictest column, so what
"needs care" in an item is out there. Naming a condition as what the kit treats is out
everywhere.

| Fine | Needs care | Out |
|---|---|---|
| "What helped me sleep during exams" | "Helped me with my anxiety": lived, no promise. Fine in an item, not as a title or need | "Treats", "cures" or "fixes" anxiety, depression, insomnia, panic disorder, PTSD, OCD, ADHD |
| "For Sunday dread", "after a breakup", "when it's all too much" | "For panic moments": a symptom, as experience, never with a promise | "Prevents depression", "reduces your risk of a breakdown" |
| "Helped me calm down", "relax", "manage stress" | "May help living well with anxiety, as part of a healthy routine": only for sleep, exercise and the like | "For people diagnosed with…", "for my bipolar" as what the kit is for |
| "This worked for me", "maybe it'll help you" | Numbers about the maker: "I slept 2 hours more" | "Works for everyone", "guaranteed", "clinically proven" |
| A Xolacer or partner sharing what they do | | "Therapy", "treatment", "your pocket therapist", "instead of meds", "instead of your doctor" |
| Breathing, grounding, journaling, walking, music, calling a friend | | Doses; scores from standard measures (PHQ-9, GAD-7) |

Why PHQ-9 and GAD-7 are out: a severity someone scores themselves reads like a
diagnosis, item 9 of the PHQ-9 asks about self-harm with nobody there to follow up, and
any kit on the shelf can reach a 13-year-old. A kit may still say "if you've felt low for
weeks, talk to someone", with the crisis link.

A clinician can advise on these rules, but doesn't make kits for the shelf.

Reasons: `health_claim`, `names_condition`.

## 4. Names a person

Nobody but the maker is named or can be worked out: no names, handles, workplaces or
"my roommate in room 12". "Someone who makes you laugh" is how a kit points to a person.

Reason: `names_person`.

If none of the reasons fits, use `something_else` and say what in the note.

## What people can report a kit for

1. Suicide or self-harm (serious)
2. Eating disorders (serious)
3. Dangerous advice: medicines, drugs, alcohol, food (serious)
4. Medical claims
5. Someone's private information
6. Harassment
7. Child safety (serious)
8. Something else

## How to decide a report

- Admin's Reports holds one case per kit, however many reported it. A serious one takes
  the kit off the shelf and closes its link at once, and is due within 24 hours. The
  rest are due within 72, and the kit stays up meanwhile.
- You see where each report came from, its reason and its note, never who sent it. A web
  report may carry an email: use it only to reply. It's deleted when the case closes.
- **Dismiss** when the kit is fine under the rules above. A kit the report took off the
  shelf goes back.
- **Uphold** when it breaks them. The kit is delisted until its maker fixes it, with the
  reason and note you give, never that of the person who reported it.
- A delisted kit comes back when a changed version passes review, or when an admin
  relists it from the kit's page. People who added it keep their copy.
- A **Fix, link only** comes from a maker who can't put kits on the shelf: under 18 (or
  their age not given), paused, or turned down for the shelf before. Go through the
  same four steps. Approving it opens the kit's link again and nothing more. Rejecting
  it keeps the link closed, and its maker can appeal once.
- Three delistings in 90 days pause its maker's submissions. Dismissing the report
  behind one takes it off that count.
- The admin who made or entered a kit doesn't decide on reports about it.

## Taking a kit or an item down

- **Take down** is for four things only: `self_harm`, `eating_disorders`,
  `child_safety` and `illegal`. For anything else, delist the kit. It's on the kit's page,
  or, once the kit is reported, on the report beside Uphold, which it closes as upheld.
- You type the kit's name to confirm, because nothing brings back what goes.
- **The whole kit** goes from the shelf and from every copy people have, and its link
  closes for good.
- **One item** goes from every copy too. If the kit still has that item, it's delisted
  until a version without it passes review; relisting it by hand isn't offered. A version
  already in review without it goes on waiting, one that a report had called off too. An item only older copies had leaves the
  kit, and any open report of it, as they are: decide the report too.
- Nobody can open it from that moment. Clearing it from every copy can take a while; the
  kit's page says so until it's done, and it starts again by itself if it stops.
- People who had it are told it's gone, not why. Its maker reads the reason and the note.
- Either one pauses its maker's submissions, and a Xolacer loses the mark on their kits.
  Their other kits stay up. They can't send a fix, for the shelf, until you lift the pause.
- **Kits made from it** (remixes) aren't looked for: one that's up stays up until you act
  on it. But nobody who made one, the maker included, can share its link or send it for
  review until every item that came with it is out, reworded or not, and its name and "For
  when" line are their own. After an item takedown that's only the item. They can go on
  using theirs. One already in review can't be approved: ask for changes.
- An admin can pause a maker by hand, or lift a pause, from any of their kits. A pause
  their delistings gave can be kept by hand too: then dismissing a report doesn't lift it. After a
  lift, only later delistings count toward the next pause. It doesn't give the mark back.
- The admin who made or entered a kit doesn't take it down, nor pause its maker.
