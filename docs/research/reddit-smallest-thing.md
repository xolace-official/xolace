# What people already do: a Reddit thread

Researched 2026-11-26. These are idea sparks, not decisions or port plans.

**Source.** We posted "What's the smallest thing that has ever made you feel less
stretched?" in r/selfcare (Mental health flair). After 44 days it had about 12k views,
16 upvotes and 26 comments. Seven comments had a substantive answer; two more were
removed by moderators and one was deleted by its author.

**Why it matters.** Xolace has always said it wants to give people the support they
already use in their real life. This thread is a small, direct sample of what that
support actually is. Read it next to the two sample-app sweeps:
[`sample-apps-claude.md`](sample-apps-claude.md) and
[`sample-apps-claude-code.md`](sample-apps-claude-code.md).

## What people said

| Answer | How long | What kind of thing | Whose is it |
|---|---|---|---|
| A playlist from 3 years ago "untangles something"; a reply adds "it's never the song you expect either" (top comment, 11 upvotes) | Seconds | Music, memory, chance | Their own old music |
| Crocheting, noticing the yarn and the hook instead of rushing to finish (joint top, 11 upvotes) | A few minutes | Hands, attention | Their existing hobby |
| A nap or a tea break | Minutes | Rest | An everyday ritual |
| Pausing to ask "oh, what am I doing?" when everything feels bigger than it is | Seconds | Seeing it at its real size | Their own head |
| Venting to her husband, who "offers commentary that makes me feel silly for even being worried, and that helps" | Minutes | A person, perspective, humour | Her partner |
| A 1-minute, "110% effort" dance break, from someone who is "not a dancer"; repeat pick: Cascada, "Everytime We Touch" | 1 minute | Movement, getting energy up | Their anthem |
| "A quick check-in from someone you didn't expect" | Seconds | Being thought of | Another person |

We closed the thread by asking: "Do you save these for rough days, or are they part of
your routine?" It got no visible answers.

## Patterns

1. **Nobody named an app.** Every answer was something the person already had: their
   playlist, their yarn, their tea, their husband, their song. This backs the "support
   people already use" thesis more strongly than the sample-app research does. Xolace's
   job is mostly to **remember, permit, accompany and route** people to what they
   already have, not to supply new content.
2. **Everything was tiny.** Seconds to one minute. Most Xolace flows (Reflect, the
   mirror, Talk) take much longer, so every core action probably needs a version that
   takes under 60 seconds.
3. **Almost nothing was verbal.** Music, hands, tea, sleep and dancing are all
   non-verbal. Venting was the only exception, and even that went to a person. Xolace
   leans heavily on words.
4. **Not everything is calm.** The dance break is high-energy and silly, while wellness
   apps default to slowing you down. Some people need their state lifted, not settled.
5. **Surprise matters.** "A random playlist", "never the song you expect", "someone you
   didn't expect": three separate comments credit the unexpected. A recommender that
   serves the expected pick misses this.
6. **Seeing it at its real size.** "Everything is much more than it is" and "makes me
   feel silly for worrying" are the same mechanism: things shrink back to their real
   size. That's two of seven answers, and the mirror's validating default doesn't do it.
7. **Interrupting, not processing.** The pause, the dance and the song switch your state
   rather than work through what happened. Xolace is built mostly for working things
   through.
8. **Asking is itself the feature.** People answered eagerly, and reading others'
   answers helped too ("got to try this", "definitely looking that up"). Our own
   takeaway in the thread: "people are always willing to share what helps them, they
   just rarely get asked."

## What it confirms in the existing research

- **[Teach Xolace your thing](sample-apps-claude.md#teach-xolace-your-thing)** and
  **S16 Your playbook, learned from you** (`sample-apps-claude-code.md`). Every comment
  is a playbook entry. This is the strongest validation in the thread.
- **S20 Onboarding that seeds the toolkit.** "What do you already do when it's hard?" is
  literally the Reddit question, and it worked.
- **S21 Community "little things"** and
  **[Kit Commons](sample-apps-claude.md#kit-commons)**. The thread is the format: people
  borrowed from each other, and two strangers bonded over the same song.
- **Mindful kettle** (`sample-apps-claude.md`, section C). Tea and crochet confirm the
  "keep them company during their own ritual" idea.
- **[Next small step chips](sample-apps-claude.md#next-small-step-chips)** and **S39
  Tap-to-act next steps**. "Tell your husband" and "play your anthem" are exactly the
  chips these people would want.
- **S62 Depth dial and response lenses.** "Help me zoom out" and "be playful" are the
  husband's role. The thread is evidence those lenses matter.

## What it challenges

- **[Sound of Right Now](sample-apps-claude.md#sound-of-right-now)** (big bet #1). The
  music that worked was **familiar and personal**, not new. Generated music isn't ruled
  out, but the evidence says to resurface the user's own music first and generate
  second. **[Iso Journey](sample-apps-claude.md#iso-journey)** should also run toward
  energy, not only toward calm.
- **The "be careful with the user" default.** "Makes me feel silly" works because it
  comes from someone who loves her. Coming from an AI, it can feel dismissive. It needs
  to be opt-in and earned, not a default tone.

## New ideas (not in either sweep)

1. **Songs that untangled me.** Resurface the user's own music from years ago, picked
   at random on purpose. Spotify's saved-tracks endpoint includes an `added_at` date,
   which would let Xolace find "what you were saving in 2023". Spotify's
   developer-access rules for new apps have tightened, so check that before planning on
   it. The fallback is a list the user keeps themselves. Builds on L30 (warm start from
   imports) in `sample-apps-claude-code.md`.
2. **Your anthem + 1-minute reset.** One pinned song plus a 60-second "move however"
   timer. It counts as showing up and goes toward energy rather than calm.
3. **Company for your thing.** Mindful kettle, generalised: crochet, dishes, a nap,
   gardening. Xolace adds a timer and one sensory prompt ("notice the yarn"), and the
   activity counts as showing up. For naps, a gentle wake.
4. **The 10-second pause.** One tap (Action button or lock screen) brings up one
   question: "What am I doing right now?" It interrupts rather than processes, and it's
   smaller than any current flow.
5. **Right-size it lens.** "Is this as big as it feels?", opt-in, possibly in the voice
   of the user's own person ("what would Kofi say?"). It ties into Trusted Bridge.
6. **Be someone's unexpected check-in.** Xolace suggests one person you haven't spoken
   to in a while, with a drafted message. The sender gets the benefit of helping, and
   the other person gets the moment the commenter described. Xolace's own outreach is
   scheduled, so it can never feel unexpected; letters and people can.
7. **Question of the week** in Camp. Reuse the Reddit format inside Xolace. Answers feed
   the community little-things pool, and with consent each person's own answer seeds
   their playbook. A curated "what Xolacers said helps" roundup could also fit in a
   gist, since a gist is the same for everyone and carries nothing about the reader.

## Caveats

- **The sample is small.** About seven substantive answers, from r/selfcare: a
  self-selected crowd that already practises self-care.
- **Three answers are missing.** Two comments were removed by moderators and one was
  deleted by its author.

## Next question to ask

"Do you save these for rough days, or are they part of your routine?" went unanswered.
The answer decides whether Xolace offers these things reactively, in follow-ups, or
proactively, as routines. Ask it as its own post, ideally in a broader subreddit than
r/selfcare.
