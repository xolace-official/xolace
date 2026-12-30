# Mirror v2: build plan

> **Status: decided** by the owner on 26 December 2026, in a design interview (Q1 to Q20 below).
> The smaller defaults are under "Smaller defaults". The naming prototype comes later, and only
> naming waits for it. The work is tracked in
> [the Mirror v2 issue](https://github.com/xolace-official/xolace/issues/1382) and its tickets.

Domain terms are the root `GLOSSARY.md`'s: **reflection**, **opening question**, **opening
line**, **feeling name**, **kept question**, **follow-up**, **personal memory**. In code, admin
and app copy, never "handle" for a feeling name or "prompt" for a question a person sees.

## Problem

1. **The mirror doesn't know what was asked.** Reflect can show a monthly event's question, a
   library read's or the late-night one, but neither the classifier nor the mirror sees it. "My
   dad, mostly" reads as vague when it was a clear answer.
2. **New people are asked the same thing twice.** Onboarding asks "what's been sitting with you
   lately?", then Reflect asks "What's sitting with you right now?" What they said is weighing on
   them is saved, and only onboarding reads it.
3. **Nothing brings most people back.** Xolace opens a follow-up only when a session ends
   unresolved or repeats a pattern. Everyone else leaves with nothing waiting.

### What the data says

How often new people come back within 7 days didn't move when the style of the first mirror
changed. The groups may differ, so this isn't proof, but it suggests **a better mirror alone won't
bring people back**. That is why naming and the kept question are the centre of v2. The figures
are in PostHog and stay out of this file, because the repo is public.

## Goal and measures (Q1, Q13)

**Goal:** more new people reflect a second time within 7 days.

There are too few new people each month for an A/B test to show a clear change, so we decide on
earlier signs:

- how many people offered a name keep it, change it or skip it;
- how many keep a question, and how many come back and answer it;
- the share of first mirrors that reach;
- "That's it", as a guardrail only. It must not fall, and it is not a goal.

The kept question is switched on by itself, so its effect isn't mixed with the rest.

## What people will see

1. Reflect opens with a question that fits: one they chose, one for late at night, or one picked
   for them. "Ask me something else" swaps it. They can ignore it and write anything.
2. The mirror understands a short answer, because it knows the question.
3. After "That's it", Xolace may offer a name in their own words: "the Sunday brace". They keep
   it, change it or skip it.
4. They can keep one question to come back to: "How's the Sunday brace this week?" It waits on
   Today, with a reminder if they want one.
5. When the feeling returns, the mirror can say so: "The Sunday brace is back."

---

## Decisions

### 1. The mirror knows the question (Q2, Q3, Q4, Q8, Q10)

- **Background only.** The question explains a short answer. The person's words always win, and
  if they ignored the question, so does the mirror.
- **Never evidence.** The question's words are never treated as the person's: not for emotion,
  intensity or risk. Moderation keeps reading only what they wrote.
- **Opening lines are different.** An opening line ("You wrote: …") is the person's own words
  from another time. It is labelled as that, not as tonight's words.
- **Which one shows:** their opening line, then a question they chose (kept, library, monthly),
  then the late-night question, then one picked for them, then the default (`openingFor`,
  `apps/mobile/src/features/reflect/reflect-model.ts`).
- **Kept with the session, exactly as shown,** displayed above their words when they look back,
  and deleted with the session.

Contract, all additive:

- `sessions.opening`, an optional object: `kind` (`question` or `line`), `source` (`default`,
  `late`, `monthly`, `library`, `picked`, `kept`, `quote_reply`, `past_moment`), `text`, and an
  optional `ref`.
- `sessions.initiate` takes an optional `opening`. The app sends the text it displayed, because a
  monthly question can be carried for a week and edited meanwhile. The server caps its length.
  It reaches only that person's own mirror, as quoted data in the user message, never in the
  system prompt.
- An app that sends no `opening` gets today's behaviour.
- `sessions.initiate` also takes an optional `clerkUserId`, who sent it. Convex sends what waited
  for a connection as whoever is signed in by then, so the server refuses a mismatch before it
  stores the opening. An app that doesn't send it works as before.
- `sessions.customPrompt` is unused. Leave it; don't give it a new meaning.

Readers: the classifier, the mirror, its refinements (`ai/clarify.ts`) and memory extraction,
which already accepts what was `asked` when someone answers a follow-up. The question stays out
of the episode's embedding, the peer reflection distiller and analytics.

### 2. Better opening questions (Q5, Q6, Q7, Q9)

- **About 30 hand-written questions,** edited in admin and picked by simple rules: time of day,
  the onboarding topic for a first reflection, and not one they saw recently. No AI-written
  questions in v2.
- **The first reflection builds on onboarding** (`weighingOn`): work might get "What followed you
  home from work today?" A loss, health and identity get a gentle open question that doesn't
  name the topic.
- **The app gets a few at once,** so a swap is instant. If they haven't loaded, it shows the
  built-in default and never makes anyone wait to write.
- **A reaching mirror asks a better question.** Its closing question may draw on the opening
  question and the onboarding topic, with the same three exceptions. Today it "proposes nothing
  at all" for anyone without history.

### 3. Naming, and the question to come back to (Q12, Q19, Q20)

**A prototype comes before naming,** at a time the owner picks. Nothing else waits for it, the kept
question included (agreed on 28 December 2026). A good name feels like being understood and a bad one feels cheesy.
Run it on made-up entries, let the owner judge the names, then show the best version to 5 to 10
people. If the names don't land, naming is dropped and the kept question ships without it.

**Naming**

- Offered after "That's it", from their own words, by a separate model call. A weak name is
  never offered, and a failed call shows nothing and never delays or changes the mirror.
- Kept only if they accept or change it. A skipped name is not stored.
- Never offered in an elevated or crisis session, or with personal memory off.
- Stored as a new memory item type, so the memory gate, forget and the do-not-record list all
  apply. Only the person's choice creates one; extraction never does.

**Kept question**

- One at a time. Keeping a new one replaces the old one.
- It uses the feeling name when there is one, and a plain question when there isn't.
- It waits on Today, starts a reflection as its opening question, and can be let go.
- The reminder is off until they choose it, and follows the quiet window and reach settings.
- **A follow-up comes first.** If the session opened a follow-up, no question is offered, so
  nobody has two things waiting from one reflection.

**The limit to know about:** most first mirrors reach because there is little to go on, and a
name needs their own words. Expect many first sessions to get only the plain question at first.
Slice 2 is what should raise that, so it ships before this one.

### 4. Recognise it, and be honest (Q14, Q15)

**The eval comes first.** About 50 written cases, approved by the owner. A judge model looks for
invented facts, taking sides, advice, treating the question as the person's words, and using a
feeling name where it doesn't fit. It runs on PRs that change the mirror prompt, and each run
spends model credits.

**Recognising a name.** The mirror may say an accepted name when tonight's words clearly match
it. This is a narrow exception to "never reference past sessions explicitly", and it fits ADR 0013
because the person confirmed the name. It never counts ("the third Sunday"): that is v3.

**Honesty,** never in elevated or crisis sessions:

- Name a contradiction using their own words.
- In a conflict, name their feeling without ruling on the other person.
- Never confirm a harsh self-judgement as fact ("I'm a terrible mother").

### 5. A real line on "You're not alone" (Q16, Q18)

The card on "Where to from here?" always says "See what others have shared". It shows one real
peer reflection instead when there is a close match, and stays as it is when there isn't.

- Only real contributions, never seeded ones, never the person's own or one they reported.
- Never in elevated or crisis sessions.
- Tapping still opens the peer reflections screen, where hide and report live. The line shown
  must be on that screen, so it can be reported.

---

## Safety and privacy

- Crisis handling doesn't change. A crisis session gets no name, no kept question, no peer line.
- With personal memory off: no onboarding topic, no naming, no recognising.
- Deleting a session deletes its opening question, and any kept question or name that came from
  it. A data wipe and account deletion remove all of it.
- Analytics follow `.agents/rules/analytics.md`: never the text of a question, name or answer,
  never a `sessionId`. Which question was picked can give away the onboarding topic, so events
  carry only its `source`.

## Build slices

Mobile only (Q17). Each slice is its own PR or more, off `dev`.

| # | What ships | Evidence it needs |
|---|---|---|
| 1 | The mirror knows the question; it is saved and shown in the past moment | Backend tests: old app without `opening`, ordering, deletion. Intensity gate (the classifier prompt changes). iOS screenshots (the owner dropped Android for this slice) |
| 2 | The question set and its admin page, the onboarding-based first question, the swap, the better reaching question | Tests for each picking rule and the three gentle topics. Offline and slow loading checked |
| 3a | Naming prototype | The owner's judgement, then 5 to 10 people. **Go or no-go** |
| 3b | The kept question and its reminder, plain at first; doesn't wait for 3a | Tests: follow-up comes first, crisis, lapsing, deletion |
| 3c | Naming, and the kept question using the name | Tests: skip stores nothing, memory off, crisis, forget, deletion |
| 4 | The eval, then recognising a name, then the honesty rules | Eval baseline recorded before either prompt change |
| 5 | The peer line on the card, any time | Tests: seeded, own and reported lines never show |

**Rollback:** naming, the kept question and the peer line each get a server switch, as kits have
(`kits/switch.ts`), so they can be turned off without an app release.

## Not in v2

Counting patterns and showing memory more widely (v3), AI-written questions, a new felt-shift
step (the app already asks how they feel afterwards), and Talk, vents, the widget, web, desktop
and the CLI.

## Smaller defaults

Proposed while writing this and accepted by the owner. Easy to change during the build.

1. A kept question lapses after 14 days, the same as a standard follow-up.
2. The reminder goes out once, 3 days after they keep the question. Nothing is sent if they have
   already come back.
3. After a skipped name, the next reflection offers none, then offers resume. There is no timed
   pause (the owner turned down 30 days). Only the fact of a skip is stored, never the name.
4. Opening questions are at most 120 characters, and one isn't repeated within 14 days.
5. The peer line needs the same specific emotion, a similar intensity and at least one shared
   theme.
6. A session with only feeling words and nothing written never gets a name.
7. If a follow-up from an older session is waiting, Today shows it above the kept question.

## To check during the build

- How onboarding hands over to a first reflection, so slice 2 covers that path.
- How many real peer reflections exist. If there are few, slice 5 will rarely show anything.
