# Ideas from the sample apps: 2026-12-31 sweep

Researched 2026-12-31. These are idea sparks, not decisions, specs or port plans.

This is a dated snapshot, meant to be compared with the sweeps before and after it. It covers
all **55 apps** in `sample apps/` (42 folders and 13 apps that exist only as zips). About 25 of
them are new since November: messengers, team chat, support desks, AI companions, a pad studio
and an arcade game.

The earlier sweeps still stand:
[`sample-apps-claude-code.md`](sample-apps-claude-code.md) (2026-11-14, ideas S, L and N) and
[`sample-apps-claude.md`](sample-apps-claude.md) (2026-11-16). This document does not repeat
their ideas. Where one builds on an earlier idea, it says "extends". Ideas here are numbered
**D1, D2…** (D for December).

As asked, nothing was removed for being odd, risky or privacy-heavy. Risk is written beside an
idea; it never took one off the list. **⚠ marks an idea that could hurt a vulnerable person if
built carelessly**, with the reason.

## The short version

**What the new apps teach.** The best material did not come from wellness. It came from tools
built around someone waiting, handing over, or being interrupted: support desks, messengers and
apps that supervise many agents. They have worked-out answers to "who has this now?", "what if
nobody comes?" and "when does this end?". Care has the same questions, usually with no answer.

**Ten to look at first**

| | Idea | In one line | Effort |
|---|---|---|---|
| 1 | D1 The relay | If a Xolacer goes quiet, your request moves on by itself. It never sits for 48 hours. | M |
| 2 | D21 Know it by heart | Practise your first step on calm days until you no longer need the phone. | S–M |
| 3 | D34 Ripple check | "My father died" quietly puts away everything that assumed he was alive. | M |
| 4 | D23 My leaving line | Decide at noon when you'll leave the dinner. Get your own words back in one tap at 8:40pm. | M |
| 5 | D9 The Supporter Line | Someone who loves you gets one small thing to do, with nothing to install. | M |
| 6 | D33 Tender words | Mute a subject everywhere for 30 days, after a miscarriage for example. | M |
| 7 | D22 Can you get to it from there? | Your kit is tested against 3am, no data, can't talk. | M |
| 8 | D44 We got cut off | A dropped call is not a goodbye, and Xolace knows the difference. | S |
| 9 | D40 Who held you | Shows the balance between Xolace, your own tools and people. | M |
| 10 | D48 Come in on the next bar | Two people make one piece of music, a layer each, and neither can be off-beat. | L |

**Cheapest to try** (small, on things that exist): D44 We got cut off, D32 Two
tries then a person, D29 This one ends Friday, D17 It's 3am where they are,
D19 Take my line back, D14 Nothing to answer, D50 You be the guide, D43 How
much of this was yours?

**Needs a decision soon.** If huddles will let a group choose what a newcomer can see, the
"history starts here" field belongs in the huddle schema **before it ships**. It is small now
and hard to add later. See D77.

**Also here:** [developers, people's own bots, and growing Xolacers](#developers-bots-and-growing-xolacers)
(D174 to D190), and [visiting helpers](#visiting-helpers): D191, a helper Xolace brings in for one
job, and D192, one who knows your insights and answers your questions about you.

## How to read this

| Fit | Meaning |
|---|---|
| **Strongest fit** | Serves two or more pillars, and builds on something Xolace has or could soon have. Any dependency is named in the entry. |
| **Nice to have** | Good, but secondary, dependent on something not built yet, or already common elsewhere. |
| **Lowest fit** | Off to the side, heavy for what it gives, or carrying a large safety risk. Kept so you can disagree. |

**Pillars:** *preventive* care, *proactive* care, support that *fits* the person, human
*connection*.

**Novelty:** `NEW` (we know of nothing like it), `RARE` (a few things come close), `COMMON`
(exists; listed for its angle). A ✓ means it was checked with a web search on 2026-12-31, in the
[market check](#market-check). **Without ✓, the tag is a guess.** Confirm it before using it in a
pitch.

**Effort:** S is days, M is a few weeks, L is longer. These are rough guesses.

**Sources** look like `SA/lock/SignalPinReminders.java`. The letters are the app; the
[coverage table](#coverage-every-app-and-how-far-we-read) says which. People in the examples are
invented.

---

## Strongest fits

### Reaching out always leads somewhere

Today a request goes to one Xolacer and expires after 48 hours, with a push saying others are
here (`packages/backend/convex/lib/conversationGating.ts`,
`packages/backend/convex/lib/chatNotifications.ts`). That is a long silence for someone who has
just found the nerve to ask. This was the clearest gap in the whole sweep: several of the readers
arrived at it separately, from different apps.

#### D1. The relay

- **Moment.** It's 11pm. Ama taps "Whoever's free" instead of choosing a face. Kojo accepts, then
  his bus arrives and he goes quiet. Six minutes later: "Kojo got pulled away. Esi is with you
  now." Ama never has to ask twice.
- **From.** Rocket.Chat moves a chat on if the agent never writes; any human message cancels it,
  and it happens only once (`RC/apps/meteor/ee/server/lib/omnichannel/AutoTransferChatScheduler.ts`).
  Cal.com has triggers for things that *didn't* happen, such as a host not joining
  (`CAL/packages/cli/src/commands/team-workflows/types.ts`).
- **Serves** proactive, connection. **Builds on** requests, the roster. `RARE ✓` · M
- **Risk.** Being passed on can feel like rejection. One move only, never the word "declined",
  then Xolace and the crisis card. It needs enough Xolacers online.
- Extends L29: that routes a person to a human; this covers the route failing.

#### D2. The host

- **Moment.** While Kojo waits: "Your request is with them. Most answers come in the morning. Want
  company until then?" He picks a quiet track and writes one line the Xolacer will read first.
- **From.** In Arcade Empire a host walks to the longest queue and stands with whoever is waiting.
  The queue is no shorter, but patience stops draining (`AE/logic/src/staff.rs`,
  `AE/logic/src/sim.rs`).
- **Serves** support, connection. **Builds on** requests, kits, kindling. `NEW` · M
- **⚠** Waiting must never look like being monitored. Give a time only if real data supports it.

#### D3. Listening hours and the uncovered night

- **Moment.** Connect says "Someone is usually here 8 to 11 tonight" instead of showing grey dots.
  Separately, a few Xolacers are asked: "Sundays after midnight are often empty. Could you take
  one a month?" A Xolacer can also set "one new person a day, nothing after 22:00", or light a
  lamp: "Around until 21:40".
- **From.** Rocket.Chat business hours
  (`RC/apps/meteor/server/lib/omnichannel/business-hour/filterBusinessHoursThatMustBeOpened.ts`),
  Cal.com host limits (`CAL/apps/mobile/components/event-type-detail/tabs/LimitsTab.tsx`) and
  Bluesky's "live now", which ends by itself (`BS/src/features/liveNow/components/GoLiveDialog.tsx`).
- **Serves** connection, care for helpers. **Builds on** the roster. Today every Xolacer has the
  same cap of 8 open chats and a pause switch. `RARE` · M
- **Risk.** An advertised hour with nobody there breaks trust. Say "usually", and pair it with
  D4.

#### D4. Will it reach me?

- **Moment.** Before Kojo's listening hour counts as covered, Xolace sends his phone a test knock
  and he taps it. If notifications are off, it says so and opens the right setting.
- **From.** Rocket.Chat's push troubleshooting screen
  (`RN/app/views/PushTroubleshootView/index.tsx`).
- **Serves** preventive. **Builds on** notifications, event check-ins. The check is `COMMON`;
  making it a condition of promising care is not. · S
- **Risk.** A phone reachable at 6pm may be off at 9pm. Never call it a guarantee.

#### D5. Cover

- **Moment.** Ama sets "Away until Sunday 20:00, Yaw is covering". Her seekers read: "Yaw can sit
  with you until then. Would you like that?" Those who say yes choose what Yaw sees. On Sunday it
  ends by itself.
- **From.** Expensify's vacation delegate
  (`EX/docs/articles/new-expensify/settings/Delegate-when-out-of-office.md`).
- **Serves** connection, care for helpers. **Builds on** chat, gist. `RARE` · M
- **Risk.** History shared without consent: the stand-in sees nothing until the seeker agrees.
- Extends L4 Away mode, with an end date, consent and a visible "covering for" label.

#### D6. Same face first

- **Moment.** Three months on, Kofi opens Connect: "Abena is around. You talked in September. Pick
  it up with her, or meet someone new?" Both choices are the same size.
- **From.** Rocket.Chat's order: your contact manager, then your last agent, then anyone
  (`RC/apps/meteor/ee/server/hooks/omnichannel/handleNextAgentPreferredEvents.ts`).
- **Serves** connection. **Builds on** resting chats, ratings. `RARE` · S
- **Risk.** Dependence on one person. Never offer someone after a low rating, block or report.

#### D7. Nobody's first words go unanswered

- **Moment.** Someone sends a first letter, two lines long. By the next evening a person has
  acknowledged it. If nobody had, a Xolacer would have been asked to.
- **From.** dev-null.sh counts a poster as activated only once somebody *responds*
  (`DN/PRODUCT_METRICS.md`).
- **Serves** connection, preventive. **Builds on** letters, requests, admin. `RARE` · S–M
- **Risk.** Too few people to keep the promise. An AI must never fill the gap pretending to be a
  person.

#### D8. A shift that protects the helper

- **Moment.** Esi finishes a hard chat. Xolace holds new requests for 20 minutes, then restores
  what she had set: letters yes, live chats yes, voice no. If a crisis card came up, she gets four
  small steps of her own, and two days later: "Is that chat still with you?"
- **From.** Rocket.Chat's stacked, expiring presence
  (`RC/ee/packages/presence/src/lib/presenceEngine.ts`), Chatwoot's per-channel availability
  (`CW/src/screens/settings/hooks/useWorkPreferences.ts`) and Mattermost checklists where a
  skipped step leaves the list (`MM/app/products/playbooks/utils/progress.ts`).
- **Serves** preventive care for Xolacers. **Builds on** pause, kits, follow-ups. `RARE` · M.
  The aftercare half could start as a support kit.
- **Risk.** Others see only "not free right now", never that a chat was heavy.

### The people around them

#### D9. The Supporter Line

- **Moment.** Ama taps "let Kojo help this week". Kojo's Telegram says: "Ama picked you. One small
  thing: send a voice note about anything except how they're doing." Buttons: *Done*, *Can't
  today*, *Give me another*. Another day it turns "I'm here for you" into something a camera could
  film: "leave dinner at the door on Thursday."
- **From.** Telegram buttons (`TG/README.md`) and Endlessly, which writes values as visible acts
  (`EN/constants/moral.ts`).
- **Serves** connection, support. **Builds on** channels, outreach, kits for supporting someone.
  `RARE ✓` · M
- **⚠** A supporter may be unsafe or controlling. The person chooses them, previews every message
  and can stop it silently.

#### D10. "I've got tonight"

- **Moment.** Kojo's sister taps "I've got tonight, until 8am". Two friends see "Efua has tonight"
  and sleep. Being someone's person can also be handed over, and until the next person says yes
  Kojo sees "Still finding someone", not a false sense of cover.
- **From.** agentmemory leases that lapse if you go quiet (`AM/src/functions/leases.ts`) and
  Status, where ownership must be accepted or declined
  (`ST/ui/app/AppLayouts/Communities/popups/FinaliseOwnershipPopup.qml`).
- **Serves** connection, proactive. **Builds on** trusted people (not built). `NEW` · M
- **⚠** A lapsed hold could leave someone thinking they're covered. It never stands in for crisis
  help.
- Extends the care rota: held for a set time and visibly open when nobody has it.

#### D11. Take one thread

- **Moment.** Kofi can't face the landlord. He hands that one thread to his sister. She sees only
  that, in his words, and her first screen has one thing to send: "I've got this one. What would
  help?"
- **From.** Orca: whoever takes over with no goal does nothing except ask
  (`OR/src/shared/bots/work/bot-take-over.ts`).
- **Serves** connection, support. **Builds on** Trusted Bridge, chat. `NEW` · L
- **⚠** A controlling partner could use it for access. One thread at a time, never crisis content,
  silently revocable.

#### D12. Ask me before you say more

- **Moment.** You ask Xolace to tell your sister it's a rough week. A card lists exactly what it
  may share: "not sleeping", "would like company Saturday". She asks, "Is it about work?" It
  answers, "Let me check with them," and asks you. In a Xolacer chat the same rule works in two
  steps: may I look in your reflections, then which of these lines may they see?
- **From.** Rakazo's approved list of facts for a phone call
  (`RK/packages/adapters/src/phone-calls/phone-call-request.ts`) and Mattermost's separate consent
  for running a tool and for using its result
  (`MM/app/products/agents/components/tool_card/index.tsx`).
- **Serves** connection, support. **Builds on** memory items, chat, requests. `NEW ✓` · M
- **Risk.** "Let me check" can itself reveal something, so use the same words for every unlisted
  question. Never tell the other person that something was held back.
- One pattern for every feature where Xolace speaks for someone.

#### D13. Where to start me from

- **Moment.** Meeting a new Xolacer, you choose: "From today", "From the move in March", or
  "Everything I've shared", and preview exactly what they'll see. Or make a bare outline: four
  lines in your own words and two blanks to fill in together.
- **From.** openbot's history window for newcomers
  (`OB/docs/architecture/channels-and-messaging.md`) and Inkigo, which turns a polished AI image
  into plain outlines a human artist finishes (`IK/src/app/api/nano/stencil+api.ts`).
- **Serves** support, connection. **Builds on** requests, gist, reflections. `RARE` · M
- **⚠** Leaving something out could hide a safety concern, so safety checks never depend on it.
- Extends S49 and S51.

#### D14. Nothing to answer

- **Moment.** Ama sends "Rough week. Nothing to answer." Kofi's screen has no reply box, only one
  quiet tap: "I read this." Neither owes the other anything.
- **From.** openbot separates notes that ask nothing from requests
  (`OB/docs/architecture/channels-and-messaging.md`).
- **Serves** connection. **Builds on** chat, letters. `RARE ✓` · S
- **⚠** Someone in danger might use it. The safety check still runs, and a flagged note loses the
  label.

#### D15. The Frosted Line

- **Moment.** You write the hard sentence and send it behind frosted glass. Your Xolacer sees only
  "something is here when you're ready". An hour later you wipe it clear, or take it back unread.
- **From.** native-cook's re-maskable glass
  (`NC/react-native/src/blocks/cards/reeded-glass-reveal/ReededGlass.tsx`).
- **Serves** connection. **Builds on** chat. `NEW` · M
- **⚠** The hidden text may be a crisis. Check it on sending, offer help at once, and tell the
  person it is checked.

#### D16. Both answer, then both open

- **Moment.** Ama and her sister get the same question on Sunday: "How heavy was your week?" Neither
  sees the other's answer until both are in. On the phone her sister had said "fine". Here she chose
  "heavy".
- **From.** Bluesky's polls hide results until you can't change your vote
  (`BS/src/features/polls/PollCard.tsx`).
- **Serves** connection, preventive. **Builds on** feeling names, trusted people; a link works for
  someone without the app. `NEW` · M
- **⚠** Pressure to answer in a controlling relationship. Skipping looks the same as not having
  opened it.

#### D17. It's 3am where they are

- **Moment.** Under your unanswered message: "It's 3:10am for Ama. Probably asleep." When she
  wakes, she sees "sent at 11pm their time".
- **From.** dev-null.sh (`DN/resources/js/components/timestamp-tooltip.tsx`) and Expensify
  (`EX/src/pages/inbox/report/ParticipantLocalTime.tsx`).
- **Serves** connection. **Builds on** chat. `COMMON` in work chat, unusual as reassurance. · S
- **Risk.** A time zone hints at location. Show the time, never the city, and allow turning it off.

#### D18. Never someone I know

- **Moment.** Before a first letter, Adwoa taps "Keep people I know out". Letters, chats and
  huddles never pair her with her aunt, her ex or her manager. The app says only: "Done. I won't
  tell you who's here."
- **From.** Bluesky's contact matching, turned inside out (`BS/src/components/contacts/contacts.ts`).
- **Serves** connection. **Builds on** letters, requests, huddles. `NEW` · M–L
- **⚠** The exclusion can leak who uses Xolace. Never show a count or "someone was skipped". Hashed
  phone numbers can be guessed, so this needs a proper private design.

#### D19. Take my line back

- **Moment.** Months ago Nana let a line become a peer reflection. Today it feels too close. One
  tap: "Take it back everywhere."
- **From.** Bluesky lets authors detach their post from other people's quotes
  (`BS/src/state/queries/postgate/util.ts`).
- **Serves** connection. **Builds on** peer reflections. Letters can already be withdrawn; I found
  no equivalent for pooled lines. `RARE` · S
- **Risk.** Lines pooled without an author tag (`packages/backend/convex/lib/reflectionAuthor.ts`)
  can't be found this way.

#### D20. The late notice

- **Moment.** While Abena showers, their partner opens Xolace and adds themself as a trusted
  person. Two hours later, when the phone is probably back in Abena's hand: "Something changed in
  your settings today."
- **From.** Signal sends its "new device linked" notice after a random one to three hours
  (`SA/jobs/NewLinkedDeviceNotificationJob.kt`). The code doesn't say why; this reading is ours.
- **Serves** preventive. **Builds on** app lock, future trusted people. `NEW` · S
- **⚠** The other person may still be there, so the wording reveals nothing. New access stays off
  until reviewed.

### Ready before the bad night

#### D21. Know it by heart

- **Moment.** A calm Tuesday: "Quick one: when it gets loud, what's your first step?" Ama types
  "cold water, then call Kojo". "You've got it. I'll ask again in two weeks." Now and then there is
  a two-minute dry run of the hard-day buttons, where nothing really sends. In March, mid-panic
  with no signal, Ama already knows.
- **From.** Signal's PIN practice, with gaps that grow when you remember and shrink when you don't
  (`SA/lock/SignalPinReminders.java`, `SA/keyvalue/PinValuesExt.kt`), and Nimvo's practice mode
  (`NV/CHANGELOG.md`).
- **Serves** preventive, proactive. **Builds on** kits, follow-ups, crisis cards. `NEW ✓` · S–M,
  and no AI needed.
- **⚠** Never say "wrong", and never run it on a hard day. The practice screen must look different,
  with the real crisis line live on it.
- With a supporter it doubles: they practise *their* line too. "When Ama goes quiet, what do they
  want from you?"

#### D22. Can you get to it from there?

- **Moment.** Yaw's kit says "call my sister" and "go for a walk". Xolace asks: "It's 3am, no data,
  and you can't face talking. Which can you still do?" Neither. Yaw adds a saved track and a text
  already written. Months later, when a contact is removed: "Two things in your kit went through
  them. Swap them now?"
- **From.** Arcade Empire won't let you place something guests can't reach, or that blocks what
  they could (`AE/logic/src/build.rs`).
- **Serves** preventive, support. **Builds on** kits. `RARE ✓` · M
- **⚠** It can show someone how little support they have. Always put a fix beside the gap, only on
  steady days, with no score.

#### D23. My leaving line

- **Moment.** Before the family dinner Kwesi sets: "If it goes past a 7, or anyone brings up the
  divorce, I go. I say I have an early start." At 8:40pm, one tap on the widget: "This is your
  line. You decided this at noon, clear-headed."
- **From.** Status's swap limits, agreed before the price moves
  (`ST/ui/app/AppLayouts/Wallet/popups/swap/SwapSlippagePopup.qml`).
- **Serves** preventive, support. **Builds on** event check-ins, upcoming events, widget. It gives
  event check-ins something to do *during* the event. `RARE ✓` · M
- **⚠** It could feed avoidance, so ask afterwards "Was the line in the right place?" Leaving a
  violent partner needs specialist guidance, not a script.

#### D24. Something to hold

- **Moment.** On a bad evening, menus are too much. Maame taps a tag on their keys to the phone and
  the kit opens at step one. A brother gave it to them, with the first item already chosen.
- **From.** Status Keycard (`ST/ui/imports/shared/popups/KeycardChannelDrawer.qml`) and the camera
  example's scan-once code (`CX/src/camera/barcode-mode.ts`).
- **Serves** support, connection. **Builds on** kits, gifts, partner kits. `RARE ✓` · S with a
  printed QR, M with NFC
- **Risk.** The object can give its owner away. Keep it unbranded, with a link that is useless to a
  stranger.

#### D25. Hold this until

- **Moment.** 1am: "I'm quitting tomorrow." Xolace offers: "Want me to hold this until you've
  slept?" At 10am it returns once, in their words: "You asked me to keep this. Still true?"
- **From.** agentmemory's one-shot watchers (`AM/src/functions/sentinels.ts`).
- **Serves** preventive, proactive. **Builds on** kept question, anticipated moments. `RARE` · S–M
- **⚠** Never hold something that needs help now, such as leaving danger or self-harm.
- Extends the worry shelf: this waits for a condition, not a snooze time.

#### D26. Every wall gets a door

- **Moment.** At 1am Ama mutes three chats, leaves a huddle and turns off outreach. It all happens
  at once, no questions. Then one line: "All quiet. Want to leave one door open?" Ama picks Kofi
  for one knock tomorrow, or nobody, and that is the end of it. Next morning: "Last night you
  changed five things. Keep them, or put some back?"
- **From.** When a wall would seal a room, Arcade Empire puts a doorway in it
  (`AE/logic/src/build.rs`); undo restores the layout but not the wear
  (`AE/logic/src/objects.rs`).
- **Serves** proactive, connection. **Builds on** mute, huddles, outreach settings. `NEW` · M
- **⚠** They may be shutting out someone unsafe. Never suggest a blocked person, never delay a
  block, never pre-tick anything, tell nobody.

### Proactive, and quiet when it should be

#### D27. Ask, act or stay quiet

- **Moment.** Mostly nothing, which is the point. One bad night looks like a dip, so Xolace looks
  again a day later. It was a late film. Another time Esi says she'll be fine tomorrow, but the
  last three were hard: "You feel steady, and past ones ran heavy. Shall I check in after, or leave
  it?"
- **The rule.** (1) Too little history: stay quiet. (2) In line with their usual: stay quiet.
  (3) Only one sighting: look again tomorrow. (4) Their words and their history agree: act. They
  disagree: ask. (5) Someone is already helping: stay quiet. **Safety signals skip all five.**
- **From.** Signal's second check before a warning (`SA/jobs/CheckKeyTransparencyJob.kt`),
  Oddswell's gap between two estimates (`OD/utils/futbolConfidence.ts`), and the Expensify fork's
  minimum of three periods (`EF/src/pages/Insights/details/getInsightsAverageComparison.ts`).
- **Serves** proactive, preventive. **Builds on** outreach. It would sit under the sentinel (S1),
  which has no stated rule for silence. `NEW` · M
- **⚠** Waiting a day is right for drift and wrong for danger.

#### D28. Your Usual

- **Moment.** A shaded band says "your usual". You drag past its edge: "Heavier than your usual,
  second day running. Want tonight to be lighter?"
- **From.** `NC/react-native/src/blocks/sliders/exertion-spectrum-slider/ExertionSpectrumSlider.tsx`.
- **Serves** preventive. **Builds on** Today, the widget, follow-ups. `RARE` · S–M
- **⚠** If someone's normal is very low, "usual" is not "fine". A heavy usual must itself prompt
  care.

#### D29. This one ends Friday

- **Moment.** "Check on me each evening until the funeral's over." On the last evening: "This is the
  last one, like you asked. Want a few more days, or shall I step back?" No answer means it stops.
- **From.** openbot (`OB/docs/architecture/agents.md`) and rakazo
  (`RK/packages/adapters/src/routines/routine-end.ts`).
- **Serves** proactive. **Builds on** outreach, event check-ins. `RARE` · S
- **⚠** Ending during a bad stretch can feel like being dropped, so the last message leaves the
  door open.

#### D30. Only promises it can keep

- **Moment.** Xolace says "I'll check in Thursday evening" and a card appears with the time. If
  alerts are off: "I can't reach you while alerts are off. It'll be here when you open me."
- **From.** openbot (`OB/src/backend/agent/work-promise.ts`).
- **Serves** proactive. **Builds on** follow-ups, Talk. `NEW` · S–M
- **Risk.** A safety rule may later cancel the promise, so there must be a kind way to say it
  moved.

#### D31. Whose move is it?

- **Moment.** Ama's list says "Scan result: waiting on the clinic, by Friday. Nothing for you to
  do." On Thursday evening: "Tomorrow might be the day. Want company tonight?" If no date was
  given, none is invented.
- **From.** openbot's grounded waits (`OB/src/backend/follow-ups/reply-watch.ts`) and Orca's waits
  that name what ends them (`OR/src/shared/automations/item-wait-events.ts`).
- **Serves** proactive, preventive. **Builds on** upcoming events, follow-ups. `RARE` · M
- **⚠** "Not yours" is wrong when acting early matters, such as a symptom getting worse. Keep an
  "it's changed" option.
- Extends S59 and S8.

#### D32. Two tries, then a person

- **Moment.** Breathing didn't help. Neither did the walk. "I've offered two things and neither
  touched it. This might want a person."
- **From.** Orca's loop, capped at two fixes before handing over (`OR/src/main/bots/turns/bot-preamble.ts`).
- **Serves** support, connection. **Builds on** outcome events. Follow-ups already avoid
  re-offering what just failed (`packages/backend/convex/followUps/nextStep.ts`); I found no "two
  misses" rule. `RARE` · S
- **Risk.** It can feel like being given up on. Xolace stays, and offers a person only when one can
  answer.

#### D33. Tender words

- **Moment.** After a miscarriage, Efua types "babies, due dates, Mother's Day" and picks 30 days.
  Letters, peer reflections, quotes, Lantern and announcements stop bringing it up. At day 30:
  "Still tender, or ready to let these back in?"
- **From.** Bluesky's muted words, which expire and also filter banners and the widget
  (`BS/src/components/dialogs/MutedWords.tsx`).
- **Serves** preventive, support. **Builds on** everything that shows words. The do-not-record list
  controls what Xolace *learns*; I found nothing that controls what *reaches* you. `RARE ✓` · M
- **Risk.** Safety content is never muted. The list is itself sensitive and stays behind app lock.

### Memory that helps and doesn't hurt

#### D34. Ripple check

- **Moment.** Ama tells Xolace her father died. The Sunday "call Dad" check-in stops, the kit item
  "ring Dad" is set aside, and a question about his birthday won't surface. "I've put away three
  things that mentioned him. You can look whenever you want."
- **From.** agentmemory marks everything built on a replaced memory as stale
  (`AM/src/functions/cascade.ts`).
- **Serves** preventive, support. **Builds on** corrections, event check-ins, kits, outreach.
  `NEW` · M
- **Risk.** Hiding something they wanted. Set aside, never delete.
- It prevents a hurt Xolace could cause by itself.

#### D35. How you got through it

- **Moment.** The night before results: "You've had three nights like this. On two, you walked
  first and messaged Yaw after. Want to see them?" Each step opens the night it came from. A hard
  moment never returns alone: what met it comes too, or "I don't have what came after. Do you
  remember?"
- **From.** EverOS turns finished episodes into skills
  (`EV/src/everos/memory/strategies/extract_agent_skill.py`); Private Mind recalls a question with
  its answer (`PM/utils/recall/recallSelection.ts`).
- **Serves** support, preventive. **Builds on** outcome events, kits. `RARE` · M. The "comes with
  its answer" rule could ship first.
- **⚠** It could learn a harmful way of coping. Filter, and ask before keeping a step.
- Extends S16 and S19.

#### D36. When this was true

- **Moment.** "In spring you said nobody would stay. The last time you said it was 11 June." No
  verdict, only the dates.
- **From.** agentmemory's dated relationships (`AM/src/functions/temporal-graph.ts`).
- **Serves** support, preventive. **Builds on** Mirror v2, timeline. `NEW` · M
- **⚠** Silence is not recovery. "Last said", never "you got over it", and never in a crisis.

#### D37. Where did I get you wrong?

- **Moment.** He taps "not quite". "I think I misheard. I took *Sam* to be your brother." "Sam's my
  boss", and it stays fixed.
- **From.** EverOS walks a wrong answer back to the step that failed
  (`EV/examples/memtrace/README.md`).
- **Serves** support. **Builds on** corrections, mirror evidence. `NEW` · M
- **Risk.** Facts only. If a *feeling* was misread, accept it and don't investigate.
- Extends S55.

#### D38. It used to be hard

- **Moment.** "In March you asked for help before every phone call. You've now told me about three
  you just made." No badge, no score.
- **From.** Clarity counts a word as mastered only if it was once missed (`CL/lib/stats.ts`).
- **Serves** preventive, support. **Builds on** event check-ins, outcome events. `RARE` · M
- **Risk.** They may be avoiding calls. Count only what they said they did.
- Extends S38.

#### D39. Better together

- **Moment.** Efua's kit holds a riddle: "A drink, some air, and someone who doesn't need an
  explanation." On Sunday she has tea on the step with her brother, and marks it. It becomes "The
  Step", and on a bad day Xolace offers that, not twelve tips.
- **From.** Arcade Empire's riddle combos (`AE/combos.json`, `AE/logic/src/combos.rs`).
- **Serves** support, preventive. **Builds on** kits, "did it help". `NEW` · M
- **Risk.** "These went together on good days", never proof of cause. No completion percentage.

#### D40. Who held you

- **Moment.** Once a month: "In your hard moments: Xolace 9, your own tools 5, a person 0. I'm glad
  to be here. Is there someone you'd want in that third column?"
- **From.** The Expensify fork's "Who's doing the work"
  (`EF/src/pages/Insights/charts/InsightsHandledByTable.tsx`), reversed. There, fully automated is
  a win. Here it is the thing to notice.
- **Serves** connection, preventive. **Builds on** sessions, outcome events, chat, letters.
  `NEW ✓` · M. It also gives Xolace a way to measure its fourth pillar.
- **⚠** A zero can hurt a lonely person. Never show one without a step they can take, or after a
  hard session.

#### D41. Tools that say "not today"

- **Moment.** Someone opens a fasting or sleep-restriction tool from a shared kit. Two questions
  later: "This one isn't right for you just now. Here's something gentler, and who to ask."
- **From.** Mora's calculator refuses some goals and points to a clinician
  (`MO/src/features/goals/estimate.ts`).
- **Serves** preventive, support. **Builds on** exercises and shared kits. I found no cautions on
  either today. `RARE` · S–M
- **⚠** Wrong gates give false comfort. A clinician writes them.

#### D42. Maybe it's the rule

- **Moment.** For the fourth week, Adjoa says she failed because she didn't answer everyone the same
  day. Xolace doesn't offer a better routine: "You keep breaking one rule: reply to everybody today.
  Who set it? Want to rewrite it?"
- **From.** In the Expensify fork, a repeated violation links to the setting behind it
  (`EF/src/pages/Insights/details/InsightsViolationRule.tsx`).
- **Serves** preventive, support. **Builds on** reflections, insights. `RARE` · M
- **⚠** Some rules protect people: sobriety, medication, a safety plan. Never offer to loosen those.

#### D43. How much of this was yours?

- **Moment.** "It's all my fault." Xolace draws one bar, 100% Kojo. "Who or what else had a hand?"
  The late brief, the manager, the flu. His part shrinks as he adds, and 15% stays "I don't know".
- **From.** Expensify's split expenses: one total, locked parts, and no duty to account for it all
  (`EX/docs/articles/new-expensify/reports-and-expenses/Split-Expenses.md`).
- **Serves** support. **Builds on** tools, Reflect; could be a kit item. `RARE` (close to the
  responsibility pie in cognitive therapy) · S
- **⚠** Asking for "your share" after abuse or assault is harmful. Don't offer it there, and never
  suggest a number.
- With D42 it covers both sizes: this for the moment, that for the pattern. Leave days between.

### Being listened to properly

#### D44. We got cut off

- **Moment.** You're mid-sentence about your brother when the train enters a tunnel. A minute
  later: "We got cut off. I'm still here if you want to finish." Had you said goodbye, nothing
  would come.
- **From.** Nimvo separates an ending from a lost connection and waits 60 seconds
  (`NV/Companion/DisconnectPolicyEngine.swift`).
- **Serves** support, proactive. **Builds on** Talk, where every disconnect currently finishes the
  session the same way (`apps/mobile/src/features/talk/use-talk.ts`). `NEW` · S
- **Risk.** The notification carries no topic. If crisis words came first, the safety path decides.

#### D45. Take your time

- **Moment.** You stop halfway: "I just... I don't". Eleven seconds pass and nobody fills the gap.
  You sob, and it isn't taken as your turn. In text, "hey / never mind / actually / I think I
  ruined it" gets one answer, to the last line.
- **From.** opensky (`OS/PRODUCT.md`), Freefall's "was that meant for me?"
  (`FF/src/freefall/decide/addressed.py`), and spectrum-ts waiting out a burst
  (`SP/docs/best-practices/inbound-pipeline.mdx.vel`).
- **Serves** support. **Builds on** Talk, vent. Telegram already waits six seconds
  (`packages/backend/convex/outreach/telegram/caps.ts`), so voice is the gap. `RARE` · M
- **⚠** Crisis words are always heard and checked at once.

#### D46. Did I read that right?

- **Moment.** You type "im now okay". "Did you mean *now* okay, or *not* okay?" Two taps.
- **From.** openbot checks for a slip when two readers disagree
  (`OB/src/backend/agent/unclear-message-check.ts`).
- **Serves** support, preventive. **Builds on** Reflect, Talk transcripts. `NEW` · S–M
- **⚠** Until answered, treat the worse reading as true.

#### D47. Finish the loop, or cut it

- **Moment.** Mid-Talk, Abena wants out. One tap: "Finishing this thought, then we'll stop." A
  double tap stops at once, with no "are you sure".
- **From.** Padify's two ways to stop a loop (`PD/Prisma/StudioEngine.swift`).
- **Serves** support. **Builds on** Talk, sessions. `RARE` · S
- **⚠** The hard stop must always work. After crisis words, leave the crisis card on screen.

### Together, without needing words

#### D48. Come in on the next bar

- **Moment.** Ama doesn't know what to say today. She taps "rain" and a low hum, and sends that. At
  lunch her Xolacer hears it looping and taps a soft piano. It waits, then slides in on the next
  bar. They have been with each other for a minute without a sentence.
- **From.** Padify queues every tap to the next shared bar, so late or clumsy input lands in time
  (`PD/Prisma/Audio/SoundDSP.swift`).
- **Serves** connection, support. **Builds on** chat, pieces; later huddles. `RARE ✓` · L, or M with
  bundled loops
- **Risk.** An unanswered layer can feel like rejection. Never show "waiting for them".

#### D49. Hold still, together

- **Moment.** Fireflies blink at random. You rest your thumb and they fall into one pulse. A second
  glow appears: your friend is holding still too, and the swarms begin to blink as one.
- **From.** `NC/react-native/src/blocks/playground/firefly-swarm/FireflySwarm.tsx`.
- **Serves** connection. **Builds on** Explore, Xolacers. `NEW ✓` · M, S alone
- **⚠** Stillness raises panic for some. Letting go must look just as lovely.

#### D50. You be the guide

- **Moment.** A flat evening: "Give me the tour of your street that only locals know." Nii talks for
  a minute and Xolace asks one curious question.
- **From.** Clarity's "teach something" prompts (`CL/constants/topics.ts`).
- **Serves** connection, preventive. **Builds on** opening questions, Talk, letters. `RARE` · S
- **Risk.** A tour can reveal an address. Strip places before sharing.
- Most prompts ask about pain. This one lets someone be needed.

#### D51. Something else to look after

- **Moment.** On Saturday you say "watered the fern, a few yellow leaves", and that's the entry. In
  a flat week when you say you did nothing: "The fern got watered. Twice."
- **From.** openbot's care log
  (`OB/marketplace/production-catalog/skills/care-log/SKILL.md`).
- **Serves** preventive, proactive. **Builds on** follow-ups, widget. `RARE` · S
- **⚠** A dead plant or lost pet can become proof of failure. Never "overdue"; if a pet dies, stop
  at once.

### For the team, not the user

#### D52. Bots live here first

- **What.** Before an outreach rule ships, a hundred scripted campers live through 60 simulated
  days: one drifts, one over-uses, one hits a crisis on day 12. The report says: "The drifting
  camper got 9 nudges in 6 days."
- **From.** Arcade Empire's bots play for an hour before people do
  (`AE/logic/tests/economy.rs`); Signal runs new logic silently beside the old and counts
  mismatches (`SS/experiment/Experiment.java`).
- **Serves** safety under everything else. **Builds on** outreach, follow-ups. · M
- **Risk.** It catches rule bugs, not whether something feels kind.

---

## Nice to have

Shorter entries. Each says what it is, where it came from and the main worry.

### Company and presence

- **D53. Quiet look ⚠.** Raise your wrist and see that your sister is "around this morning".
  She isn't notified. "Resting" looks the same whatever the reason. `NV/Companion/QuietLook.swift`.
  *Worry:* a tool for control. Both opt in, no times or places, and leaving is silent. · M
- **D54. The light in their messages ⚠.** One card in your brother's messages that quietly
  changes from "Rough day. No need to do anything." to "Bit lighter."
  `SP/docs/providers/imessage/messaging-features/apps.mdx.vel`. *Worry:* an old card read as "she's
  fine". It must show its age and fade. · L
- **D55. 24-hour weather ⚠.** Tell three people "Low battery. Not in danger, just quiet." Gone
  tomorrow, with no replies expected. `SA/stories/archive/StoryArchiveDuration.kt`. Apps like this
  exist `COMMON ✓`; the twist is that you privately keep yours. *Worry:* a crisis posted here meets
  silence. · M
- **D56. Keep me posted, you hold the dial.** Your sister asks to know when you've shown up. You
  answer "only that, until May". `BS/src/screens/Settings/ActivityPrivacySettings.tsx`. *Worry:* never
  report a missed day. · M
- **D57. How to be with me right now.** One link people already have, which now reads "This
  week: short texts, no advice, food is welcome." `JO/readme/apps/publish_note.md`. *Worry:* links get
  forwarded, so let it expire. · S–M
- **D58. Shift notes.** Siblings who share the care of a parent hand over in three lines, and the
  parent reads and edits it first. `OR/src/shared/bots/bot-template-catalog/ops-personal.ts`. · M
- **D59. Easy to answer.** A mother's long worried message becomes "Food tonight: yes, no, or want
  me to bring some?" `OR/src/shared/bots/items/bot-item-ask-advice.ts`. *Worry:* flattening her voice, so
  advice only. · S
- **D60. Replies you owe, without the shame.** After three bad weeks: "Yaw would probably be happiest
  to hear anything", with a first line that skips the apology. Same Orca file as D58. *Worry:*
  "not this person" must be permanent. · S
- **D61. Knock first.** Send a sit-with-me link. The friend waits at the door, and a no reads
  "Not right now, and thank you for coming." Signal's call links (interface text only). · M
- **D62. Lit windows.** At 2am you see a dark building with some windows lit: "People were here
  tonight." `NC/react-native/src/blocks/progress/rebuild-fund-progress/index.tsx`. *Worry:* never an
  empty building, and never invented people. · M
- **D63. Company radius.** Pull a circle outward: someone silent nearby, then a letter, then a
  walk with a friend. Let go where it feels possible.
  `NC/react-native/src/blocks/pickers/walk-radius-dial/WalkRadiusDial.tsx`. · M
- **D64. Side by side ⚠.** A letter in two halves that opens only with both phones on one
  table. From Signal's device transfer (interface text only). *Worry:* pressure to meet someone
  unsafe, so the reader can always open it alone. · L
- **D65. A slot in the door.** A button on a shared family tablet takes a vent and shows only "Got
  it". Nothing can be read back there. Friends can use a slot too. `AB/convex/appIntents.ts`.
  *Worry:* abuse can come in through it. · M
- **D66. The other half of the story.** A letter about a first Christmas without Mum reaches
  someone on their third. It matches by *stage*, not similarity. `EV/docs/use-cases.md`. *Worry:*
  rare details can identify someone. · M
- **D67. What helped, without who.** One line, "eating before opening the results helped",
  approved by you and then a reviewer, left for strangers.
  `RK/packages/adapters/src/memory/memory-suggestions.prompt.ts`. · M

### Xolacers and waiting

- **D68. "I've got you" ⚠.** An urgent ask that keeps knocking for three named people until one
  taps "I've got you"; the others stand down. `MM/app/hooks/persistent_notification_props.ts`.
  *Worry:* silence from all three. After a few minutes it must give way to the crisis card. · M
- **D69. Kept promises.** "20 minutes, Thursday" shows as *held for you*. If it can't happen it is
  released with two new times and never just vanishes.
  `CR/apps/web/content/docs/lifecycle.mdx`. *Worry:* care turning into debt, so no scores. · M
- **D70. The waiting-side clock.** One private nudge to a Xolacer, only while the other person
  is waiting: "Reply, or let him know when you will?" `CW/src/utils/slaUtils.ts`. *Worry:* guilt. · S
- **D71. A second listener.** Kojo asks Ama, "Could Esi, who knows grief well, join us?" Ama
  chooses, and picks between a new room of three and opening the old one.
  `RC/docs/features/video-conference-persistent-chat/README.md`. · M
- **D72. Someone real says hello.** Linger on Connect and a line appears from a Xolacer who is
  actually free, in their own saved words. `RC/packages/livechat/src/lib/triggerActions.ts`.
  *Worry:* if they aren't free, it is a lie. · S
- **D73. The fallback ladder.** Campus listener, then Xolacer, then helpline, with a limit on how
  often you're moved. `RC/apps/meteor/ee/server/hooks/omnichannel/onTransferFailure.ts`. Needs
  partner organisations. · L
- **D74. Standing that heals.** A warning says which rule, and when it fades. A different person
  reads the appeal. `BS/src/screens/ModerationInbox/components/AccountStatus.tsx`. · M
- **D75. Who looked.** "Your chat was opened once, on 4 March, because of a report."
  `RC/apps/meteor/ee/server/lib/audit/functions.ts`. *Worry:* exposing the reporter, so delay it. · M
- **D76. An ordinary phone call.** When data runs out, your Xolacer's call arrives as a normal
  call and neither number shows.
  `MM/app/products/calls/components/user_call_options.tsx` (hiding numbers is our addition). · L

### Huddle ideas, for when huddles are built

- **D77. What a newcomer can see.** The group is asked "Start them from today, or from last
  week?" The strictest answer wins. `CC/packages/convex-chat/src/component/schema.ts`
  (`historyStartsAtSequence`). **Decide this field before the schema ships.** · S now, L later
- **D78. Just listening today.** A label you pick at the door: "first time", "here for my
  brother". The facilitator doesn't call on listeners, and raised hands are taken in order.
  `SA/groups/memberlabel/MemberLabel.kt`, `MM/app/products/calls/types/calls.ts`. · S
- **D79. Three of us feel that ⚠.** When three people tap "me too" close together, everyone's
  screen glows softly. No names, no count.
  `SI/Signal/Calls/UserInterface/ReactionsBurstView.swift`. *Worry:* never amplify hopeless
  statements. · S
- **D80. The quiet one in the room.** Xolace says nothing in a huddle unless called by name.
  `RK/packages/adapters/src/messaging/team-chat/team-chat-judge.prompt.ts`. · S–M
- **D81. The host stepped out.** "We lost the facilitator. Your place is kept. Here's a slow
  breath while we wait." A dropped line never reads as "left".
  `ST/ui/app/AppLayouts/Communities/panels/ControlNodeOfflineCenterPanel.qml`. · S
- **D82. A run sheet that bends.** Someone shares a loss, and the facilitator's plan swaps the
  exercise for "slow down". `MM/app/products/playbooks/types/api.d.ts`. · M
- **D83. The safety pulse.** One anonymous question afterwards: "Did this feel safe tonight?"
  `RC/apps/meteor/server/services/nps/service.ts`. *Worry:* its plain hash can be reversed; use a
  secret key. · S
- **D84. A room where your no is complete.** "Don't keep me" removes your words from everyone's
  recap. Required if huddles keep any memory. `EV/docs/device-assistant.md`. · M
- **D85. A mark without a name ⚠.** The kite, shell and lemon person is back this week. A different
  mark in every huddle. `ST/src/app_service/service/visual_identity/`. *Worry:* re-identification. · S
- **D86. A goodbye that is written.** Leaving after eight weeks, you see what the group wrote in
  week one: "Nobody owes a reason." Shown only after you've left.
  `ST/ui/app/AppLayouts/Communities/controls/OutroMessageInput.qml`. · S
- **D87. A room going quiet.** "It's been quiet here. Does this room still help?" Keep it, add
  a gentle prompt, or end it well.
  `RC/apps/meteor/ee/server/lib/engagementDashboard/channels.ts`. · S
- **D88. Covered arrival.** Speak in a softened voice, and if the effect fails you go silent, not
  exposed. `RC/docs/features/native-video-conference/README.md` (for cameras there; voice is our
  step). *Worry:* never call it anonymous. · L

### Proactive and daily

- **D89. Two kinds of quiet.** Away nine days with a letter waiting: "It will keep." Away two
  months with nothing waiting: "Nothing to catch up on."
  `SS/workers/IdleWakeupEligibilityChecker.java`. Return greetings already vary by how long someone
  was gone (`apps/mobile/src/features/coming-back/copy.ts`); this varies by what is waiting. · S
- **D90. Held for you.** After an exam or a hard hour: "3 things waited." Nothing waited, no
  tile, and never "no one wrote". `NB/server/ambient.ts`. · S–M
- **D91. One at a time, then it's over.** "Four small things waited. Go through them together?"
  The list can't grow, and it ends. `EF/src/libs/HomeTodoReviewUtils.ts`. *Worry:* cap it at five,
  with "let them all go" first. · S–M
- **D92. Next word by ⚠.** After a rough night you pick "tomorrow by noon". If you stay silent, a
  friend gets the line you wrote for that moment.
  `MM/app/products/playbooks/screens/post_update/post_update.tsx`. Missed check-in apps are
  `COMMON ✓`; choosing your own rhythm and words is the twist. *Worry:* false alarms, and control by
  a partner. · M
- **D93. Fed, rested, then the rest ⚠.** "Two quick ones. Eaten? Slept?" "Then let's not decide what
  today means yet." `AE/logic/src/sim.rs`. *Worry:* never delays crisis words, and never asks about
  food after an eating disorder. · S
- **D94. Unless you say otherwise.** "I'll move tonight's check-in to Sunday unless you tell me by
  six." `EX/docs/articles/travel/travel-policy/Approving-Travel.md`. *Worry:* only for small,
  reversible things inside Xolace. · S–M
- **D95. Should I stop asking?** "I've asked about sleep six times and you've skipped it six
  times." `OB/marketplace/production-catalog/skills/routine-healthcheck/SKILL.md`. *Worry:* skipping
  can mean "worse". · M
- **D96. Two things you said.** Your own two lines about Thursday, side by side. "Which one can
  move?" `OB/plans/019-proactive-assistance.md`. Plans only, never feelings. · M
- **D97. Look around for me.** Up to three small offers, already worded. Dismissed ones never
  return. `OR/src/main/bots/look-around/bot-look-around-prompt.ts`. · M
- **D98. One hour, then it's gone.** "Water. Shower. Sit outside." An hour later the card has
  faded, with nothing left undone. `AM/src/functions/sketches.ts`. · S
- **D99. The one that unlocks the rest.** Eleven worries become: "Six of these wait on the
  landlord's reply." `AM/src/functions/frontier.ts`. · M
- **D100. What moves together.** "In 4 of the 5 weeks you slept badly, you also stopped replying
  to Adjoa." Counts, never causes. `AM/src/functions/patterns.ts`. · M
- **D101. An ordinary week is news.** "In line with your usual. Nothing to fix."
  `EF/src/pages/Insights/details/getInsightsAverageComparison.ts`. *Worry:* never call a heavy usual
  fine. · S
- **D102. Only these people.** "Exam week" lets in Mum, one Xolacer and the morning follow-up.
  `SA/notifications/profiles/NotificationProfile.kt`. Phone Focus modes cover part of it. · M
- **D103. Muted, not lost.** "Two people wrote while you were quiet. No rush." Once.
  `SA/service/UnreadReminderManager.kt`. · S
- **D104. Read never presses.** Reading without answering only ever makes Xolace quieter.
  `WA/src/component/webhook.ts`. *Worry:* "read" is never proof that someone is safe. · S
- **D105. Now there's something to protect.** App lock is offered after the first long vent, not in
  onboarding. `SA/payments/backup/PaymentsRecoveryStartFragment.java`. · S
- **D106. It counted anyway.** The choir's QR code says you went. Two days later: "What was the
  room like?" `CK/src/client/index.ts`. *Worry:* must never become attendance tracking. · M

### Memory, mirror and self-knowledge

- **D107. Pinch the mirror.** Pinch, and six paragraphs become one line. Spread, and each line flies
  back to your own sentence.
  `NC/react-native/src/blocks/gestures/pinch-to-summarize/ArticlePage.tsx`. *Worry:* never drop a hard
  sentence silently. · M–L
- **D108. Bring the paper page.** Photograph the four pages from the hospital waiting room and start
  from there, in exactly those words. `JO/packages/transcribe/src/core/HtrCli.ts`. Handwriting plus AI
  is now `COMMON ✓`; the twist is adding nothing and marking what it couldn't read. · M
- **D109. Notes for one person.** "With Dad: don't suggest calling him." Used only when Dad comes
  up. `FF/src/freefall/app_notes.py`. *Worry:* safety checks never read these notes. · S
- **D110. What only you can change.** "Never bring up my dad first" sits under Your rules, and no
  tidying touches it. `OR/src/shared/bot-memory-line-kinds.ts`. · M
- **D111. What would okay look like?** In March: "when I can walk past the office." In June you mention
  walking past it. Xolace shows you your own line. `OR/src/main/bots/turns/bot-preamble.ts`. *Worry:* never
  show progress, only a match. · M
- **D112. Loose ends.** You say it's over. "Two things are still attached: Saturday's check-in and the
  unsent letter. Let them go too?" `OR/src/main/bots/items/bot-item-close-guard.ts`. · S
- **D113. You did the hard part.** "Did you go?" comes before "How did it land?" The timeline keeps
  "You went". `OR/docs/site/content/docs/cli/orchestration.mdx`. · S
- **D114. Close a whole chapter.** "Everything about Daniel: 14 memories, 3 insights. Look first?"
  Then an honest receipt, including what couldn't be removed. `AM/src/functions/governance.ts`. · M
- **D115. Written on a steadier day.** At 2am you delete "people who love me" from a kit. The next
  day: "The earlier version is here if you want it." `JO/readme/dev/spec/history.md`. · S
- **D116. Leave that out of the picture.** A bleak month without work in it. "1 thing left out",
  never named. `EF/src/pages/Insights/insightsExclusions.ts`. *Worry:* a lens, not advice. · M
- **D117. You've changed that twice.** After you soften "angry" to "tired" again: "Should I reach for
  'tired' first?" `EX/src/libs/actions/MerchantRuleSuggestion.ts`. *Worry:* the softer word can help
  someone hide. · M
- **D118. Where did that sentence come from? ⚠** "The first time you wrote 'I ruin everything' here
  was 4 May." `AM/plugin/skills/commit-context/SKILL.md`. *Worry:* may reopen trauma. Only when
  asked. · M
- **D119. The shape stays, the words go.** "Words from March fade on 30 June. What stays: March was
  heavy, and you showed up 11 days." `AN/src/component/maintenance.ts`. *Worry:* opt-in, with clear
  notice. · L
- **D120. Make the label.** Press out D-R-E-A-D letter by letter and stick it on a jar.
  `NC/react-native/src/blocks/inputs/dymo-label-input/DymoLabelInput.tsx`. Name the feeling, never the
  self. · M
- **D121. The barometer's second hand.** Today's needle beside where you left it on Sunday, with no
  numbers. `NC/react-native/src/blocks/charts/barometer-needle-chart/BarometerNeedleChart.tsx`. · S–M
- **D122. You laughed here.** A small mark on last week's Talk, beside the line about your sister.
  Freefall strips laughs as noise (`FF/src/freefall/audio/utterance.py`); some of that noise is the
  message. *Worry:* mark it, never interpret it. · M
- **D123. Off the record.** Mid-Talk, pull down a side panel, ask, and close it. It never joins the
  conversation or memory. `OB/docs/architecture/servers.md`. *Worry:* the crisis check still runs. · M
- **D124. I may sound a little different.** A warning before the model or voice changes, and what
  stays the same. `PM/utils/retiredModelNotices.ts`. · S

### Tools, making and rituals

- **D125. The rests are part of the song.** Your time with Xolace as coloured tracks. Five weeks away
  is a rest, and you come back in on the same line. `PD/Prisma/Models/ProjectModels.swift`. *Worry:*
  never call the silence peaceful. · M
- **D126. Pads of my people ⚠.** Your grandmother's kitchen, the pan, a laugh, the radio, as sounds you
  layer until you fall asleep in it. `PD/Prisma/StudioEngine.swift`. *Worry:* the voice of someone who
  died can wound. Never autoplay it. · M
- **D127. Keep the nine seconds ⚠.** From a four-minute voicemail, keep only "drive safe, my boy".
  `PD/Prisma/Views/SoundImportView.swift`. Same worry. · S–M
- **D128. Cover-up, not erase ⚠.** Draw over "You're too much" until its strokes are part of a tree.
  `IK/src/app/api/prompt/improve+api.ts`. *Worry:* words only, never skin imagery. · M
- **D129. Hold the record.** Press and the sound winds down to nothing. Let go and you're where the
  song is now: "The song kept your place." `PD/Prisma/Audio/SoundEffects.swift`. · M
- **D130. A place that needs little ⚠.** A tiny café whose visitors teach you to spot needs early.
  "She needed soup. How's your own soup situation?" `AE/logic/src/crowd.rs`. *Worry:* no timers, no
  currency, nobody suffers while you're away. · L; test it on paper first
- **D131. Breathe by torchlight ⚠.** At 3am the phone's torch becomes a slow breath on the ceiling.
  `PM/modules/phone-controls/index.ts`. *Worry:* photosensitive epilepsy. Slow fades only. · S
- **D132. Show it once.** Do your routine while Xolace watches and get a kit with the private parts
  left blank for a friend to fill. `OS/app/workflow-learning.js`. · M
- **D133. Xolace tends the most worn thing.** One small fix a week, offered and undoable: "Your
  evening check-in goes unanswered. Move it to lunch?" `AE/logic/src/staff.rs`. · M
- **D134. Put it down.** Stop a kit halfway, no "are you sure". Later: "March: too much. April:
  helped a bit." `MD/docs/medley-product-review.md`. · S–M
- **D135. The words you can't say yet ⚠.** Practise "diagnosis" inside a gentle paragraph about a
  morning. `CL/convex/passagePrompt.ts`. *Worry:* close to exposure work; needs a clinician. · S
- **D136. In your own words, but steadier.** The angry draft comes back calmer and still yours,
  with a reason for each change. `OB/marketplace/production-catalog/skills/voice-edit/SKILL.md`. · M
- **D137. Point, don't do.** Share the 40-field form. Xolace circles one box: "Only this."
  `OS/PRODUCT.md`. *Worry:* private data in the screenshot. · M
- **D138. The message you can't open ⚠.** Xolace reads your ex's text first: "It's short. It's about
  picking up a box." `PM/modules/message-notifications/index.ts`, Android only. *Worry:* avoidance,
  and threats must be shown plainly. · M–L
- **D139. Same night, two notes ⚠.** Two people each write what happened; Xolace shows what both
  already agree on, and the one difference. `JO/readme/dev/spec/conflict_auto_merge.md`. Two-sided
  conflict apps exist `COMMON ✓`; starting from shared ground is the twist. *Worry:* dangerous where
  one partner controls the other. · L
- **D140. A moment in the mirror ⚠.** Two minutes before the interview: your face, and last night's
  line, "I've done harder things." Notchling's pre-call camera (`NB/server/ambient.ts`). *Worry:*
  body image. Words-only version first. · S
- **D141. A companion shaped like your comfort.** You write "my grandmother's teapot" and it grows
  eyes. `OA/skills/generate-avatar/SKILL.md`. *Worry:* someone will draw a person who died. · M
- **D142. It rests when you rest.** Flux dozes when you do, and after nine days opens its eyes as if
  you'd been gone a minute. `NB/web/controller.ts`. · S–M
- **D143. Developing letter.** Words come up as you gently rock the phone, and you can stop
  halfway. `NC/react-native/src/blocks/media/darkroom-tray-develop/DarkroomTrayDevelop.tsx`. *Worry:*
  dread; always offer "show it all". · M
- **D144. Gone by morning.** A campfire note that forms from smoke, is read, and blows away.
  `NC/react-native/src/blocks/notifications/smoke-signal-toast/SmokeSignalToast.tsx`. *Worry:* hides
  abuse unless it can be reported first. · M
- **D145. Care stays docked.** The rain keeps playing in a small pill while you write.
  `XU/src/examples/mini-player/index.tsx`. · S–M
- **D146. Your first take is real.** Onboarding ends with a sound you made, still playing.
  `PD/Prisma/Views/OnboardingViews.swift`. *Worry:* "I need help now" must come first. · M

### Reach and safety

- **D147. Text first.** A campus poster opens Messages with "Hey" already typed. Nothing to
  install on a bad day. `SP/docs/best-practices/imessage-deliverability.mdx.vel`. *Worry:* messages sit
  on a shared phone, and carriers handle them. · L
- **D148. Call the number you text.** Hands shaking, you press call on the same contact.
  `SP/docs/providers/voice.mdx.vel`. *Worry:* its docs say call audio is not encrypted on the way to
  the app. Not ready. · L
- **D149. Your wrist, my voice.** Talk from the watch, phone in the bag, no words on screen.
  `OB/docs/architecture/watch-voice.md`. Needs a native watch app. · L
- **D150. After a hard night ⚠.** A student has died. Everyone in the hall gets the same small kit
  that evening, unasked. `ST/ui/app/AppLayouts/Communities/views/EditAirdropView.qml`. *Worry:*
  careless wording after a suicide raises risk. Specialist-written, and a person decides to send. · M
- **D151. Things I never send.** Your address is on your list, kept only on the phone. "Xolacers
  will never need this." `SA/backup/v2/ui/warning/RecoveryKeyPasteGuard.kt`. *Worry:* never block
  sharing a location with emergency help. · S–M
- **D152. Someone opened this ⚠.** "Your letter to Kofi was opened on a new phone."
  `JO/packages/server/src/views/emails/newSignInTemplate.ts`. *Worry:* the alert can expose
  someone. · M
- **D153. Nobody knows who took it.** A help pool where nothing records who accepted. The simple version
  is never storing the link. `SS/storage/DonationPermitsManager.java`. · S
- **D154. Ask when it went wrong.** After a bad ending: "Are you all right to carry on?" first,
  feedback second. `SI/Signal/Calls/CallQualitySurvey.swift`. · S

## Lowest fits

Kept, as asked. Several have a sound idea inside a risky or oversized shape.

- **D155. Tomorrow's change ⚠.** Safety changes made at 2am take effect in the morning. It could keep
  an abuser connected for hours. The safe part, an undo, is in D26.
  `SS/storage/ChangeNumberWaitingPeriodManager.java`
- **D156. Panic cover.** One gesture locks Xolace at once. Few need it, but they need it badly.
  `SA/service/PanicResponderListener.kt`
- **D157. Wait on hold for me.** Xolace waits through the clinic's hold music and rings you when a person
  answers. Rakazo really makes calls, in the US and Canada only, but bringing you onto the line would
  be ours to build. `RK/packages/adapters/src/phone-calls/call-agent.prompt.ts`
- **D158. Notes on a bad night ⚠.** A plain timeline of a hard night. It risks reliving a crisis and
  conflicts with crisis words never returning.
  `OR/src/shared/bots/bot-template-catalog/ops-personal.ts`
- **D159. A memory book for two ⚠.** For someone with dementia and their carer. Different user, different
  duty of care. A carer's partner kit is the reachable half. `EV/docs/use-cases.md`
- **D160. The quiet promise.** A dated statement of what Xolace has never done with people's words. Needs
  legal advice. `JO/readme/canary.md`
- **D161. Words that landed.** Lines Xolacers found helpful, which can't be sent unedited. Better as
  training than in live chat. `RC/packages/core-typings/src/IOmnichannelCannedResponse.ts`
- **D162. One tap for a bad day.** A chain you build when well. Few will set it up, and it makes
  withdrawing easy. `CW/src/utils/macroUtils.ts`
- **D163. The climb ⚠.** A sky that rises as a session settles. If you end low, the sky says you failed.
  `OS/app/sky.js`
- **D164. A first word to borrow.** A grey "Today was…" on an empty page. Opening questions already do
  this. `OB/docs/prompt-suggestions.md`
- **D165. A minute that disappears ⚠.** A video to yourself, gone unless kept. Hard for people with
  body-image distress. `CX/src/camera/video-mode.ts`
- **D166. Close it to quieten it.** Folding the phone dims the sound. Few phones fold.
  `PD/Prisma/Views/EffectsViews.swift`
- **D167. Too loud in here.** The phone notices a loud room and offers a reason to step out. Needs
  microphone trust, and the listening isn't in the source.
  `NC/react-native/src/blocks/progress/noise-level-meter/NoiseLevelMeter.tsx`
- **D168. The ON AIR lamp.** An old tablet on the door glows "Back in ten minutes" while you vent.
  `NC/react-native/src/blocks/toggles/on-air-toggle/OnAirToggle.tsx`
- **D169. Someone brought you here.** A shorter start for people who arrive through a shared kit.
  `EF/src/pages/home/GettingStartedSection/InviteeGettingStartedSection.tsx`
- **D170. Hands at the table.** See where friends are while building a kit together. People don't make
  kits that way yet. `OB/docs/architecture/servers.md`
- **D171. The standing word ⚠.** A weekly "thinking of you" that asks you to renew it. Care on
  repeat can go hollow, or land after a death.
  `MM/app/screens/scheduled_post_options/scheduled_post_picker.tsx`
- **D172. Small tools that say what they read.** Partner tools inside kits, each listing what it can
  see. Needs several partners first. `RC/packages/apps-engine/src/definition/metadata/AppPermissions.ts`
- **D173. Two organisations, one huddle.** Night-shift nurses from two hospitals share a room, and
  neither employer sees the other's names. `RC/ee/packages/federation-matrix/src/allowList.ts`

## Developers, bots, and growing Xolacers

Added the same day, after a follow-up from Nathan. The first pass read the coding-agent apps for ideas
for everyone, not for developers themselves. This part covers three things: helping developers where
they work, letting people's own bots connect to Xolace, and getting enough Xolacers.

**Already covered elsewhere, so not repeated:** `xolace checkin`, the Claude Code plugin, the MCP server
(a standard way for AI tools to call a service) and late-night signals are in
[`b2b-surface-and-dev.md`](b2b-surface-and-dev.md). Between Turns, the supervision-load meter,
wellbeing webhooks and `xolace sound` are in
[`sample-apps-claude.md`](sample-apps-claude.md#h-developers-cli-and-desktop). The CLI today only signs
in, signs out and shows who you are.

**Is the need real?** Reporting in 2026 describes "AI brain fry" from supervising several agents at
once ([Axios](https://www.axios.com/2026/04/04/ai-agents-burnout-addiction-claude-code-openclaw),
[Built In](https://builtin.com/articles/ai-brain-fry-software-developers)). The tools found are mostly
break reminders, such as [Mind Reader](https://rjroy.github.io/projects/vibe-garden/mind-reader) for
Claude Code. None found leads to a person. That is the gap.

### Your bot can talk to Xolace

Nathan's idea: someone has a bot in OpenBot or a similar app, and that bot talks to Xolace. **It makes
sense, and the sample apps already have the doors for it.**

| App | How Xolace gets in | Can Xolace start the conversation? |
|---|---|---|
| Rakazo | A public GitHub repository with two small files that point to our MCP server, plus an optional skill (`RK/docs/build-a-plugin.md`) | Yes, if the person gives us a key: an outside service can start a task (`RK/docs/bot-api.md`) |
| OpenBot | The same MCP server. The user can add it by hand; the built-in catalog takes additions only through OpenBot's own repository (`OB/docs/plugin-distribution.md`) | Yes: a signed webhook can start a routine (`OB/docs/webhooks.md`) |
| Orca | A webhook that starts one of the bot's automations (`OR/docs/site/content/docs/bots/connectors.mdx`) | Yes, by that webhook |

**Why this matters.** The October research found that coding agents almost never let an outside service
speak first. These bots do. So one Xolace MCP server, plus one signed "something is waiting" webhook,
could reach people through a bot they already talk to every day.

#### D174. Xolace for your bot

- **Moment.** Kofi tells his bot, "Check in with me through Xolace." He signs in once and picks what the
  bot may do. On Thursday his bot says, "Xolace has a check-in for you. Want it here or in the app?"
- **From.** The doors above, and T3 Code's access levels, which can be revoked at any time
  (`T3/docs/user/outside-agents.md`).
- **Serves** proactive, support. **Builds on** follow-ups, outreach, the planned MCP server. `RARE`
  (mental-health MCP servers exist, but none found leads to people) · M
- **⚠** Whatever the bot reads goes to its AI provider. By default the bot learns only that something is
  waiting, and the person opens Xolace to see it.

#### D175. Hand me to a person

- **Moment.** At 1am Esi has been telling her bot about her divorce for an hour. It says, "I'm not the
  right one for this. Want me to open Xolace so you can talk to a person?" She taps, reads the short
  note it drafted, removes a line, and sends the request herself.
- **From.** In Orca, an owner hands work over with the goal in their own words
  (`OR/src/shared/bots/work/bot-take-over.ts`). Here the bot hands over to a person. Pairs with D13 and D12.
- **Serves** connection, support. **Builds on** requests. `NEW` · M
- **⚠** Three fixed rules. A bot never sends the request by itself. A Xolacer never talks to a bot
  pretending to be a person. In a crisis the bot shows the local helpline straight away, because a
  Xolacer may not be there.
- **Why it's strong.** People already confide in general bots. This gives those bots somewhere good to
  send them, and it brings Xolace people who would never have searched for it.

#### D176. The kindness file

- **Moment.** A developer adds one free file to their bot. Now when someone writes "I can't do this
  anymore", the bot slows down, asks one plain question, doesn't diagnose, and knows when to point to a
  person.
- **From.** Skills are plain folders that many agents read, including Claude Code, Codex and Cursor
  (`OB/docs/architecture/skills-and-plugins.md`).
- **Serves** preventive, support. **Builds on** Xolace's own voice and safety rules. `RARE` · S
- **⚠** It must not claim to make a bot safe. It needs a clinician's review and a date, because old
  copies will live on.
- **Why it's strong.** It helps people who never install Xolace, needs no account or backend, and is the
  cheapest way for developers to hear about us.
- **First draft:** written, but kept out of this repo until a clinician has reviewed it.

### Helping developers

#### D177. Someone who's been on call

- **Moment.** Ama took production down on Friday and can't stop replaying it. She sees two Xolacers who
  "have broken production too".
- **From.** The layoffs, outages and maintainer pressure that everyone in this job recognises. Open
  source has tried it: maintainers started
  [peer support calls in 2019](https://medium.com/open-collective/maintaining-the-maintainers-open-source-peer-support-group-523e908e75b9).
- **Serves** connection, support. **Builds on** Xolacer profiles and what they listen to. `RARE` · S once
  the people exist
- **⚠** Never a colleague or their manager. Needs D18.

#### D178. On call for people

- **Moment.** Yaw gives Tuesday 8 to 10pm. While he codes, his terminal shows one quiet mark: "Someone
  is waiting." He answers on his phone.
- **From.** Developers already know on-call rotas: hours, a backup, a handover. D3 and D5 use the same
  shape.
- **Serves** connection. **Builds on** the CLI sign-in, Xolacer requests. `NEW` · S–M
- **⚠** No names or words in the terminal, since screens get shared. People don't carry a pager for
  strangers forever, so shifts end.
- **Why it's strong.** It helps developers *and* adds Xolacers. It is the bridge between the two halves
  of this section.

#### D179. Settle the day

- **Moment.** At 6:40pm Kwame types `xolace done`. "What's still open in your head?" He writes three
  lines. "Kept until 9 tomorrow." The next morning they are there, and he drops one.
- **From.** T3 Code's *settle*: a finished thread leaves the list and comes back only if something new
  happens (`t3 thread settle` in `T3/docs/user/outside-agents.md`).
- **Serves** preventive. **Builds on** the CLI, D25. `RARE` (shutdown rituals are common advice) · S
- Also works on mobile for anyone. The terminal is just where a developer's day ends.

**Nice to have**

- **D180. The issue you don't have to read ⚠.** A maintainer gets an abusive comment. Their bot shows
  "One angry comment, no threat, no new information" and hides the words until asked. Extends D15.
  *Worry:* threats must always be shown plainly. · M
- **D181. A quiet link for maintainers.** One line for a project's support page: "Is this project
  wearing you out? Talk to someone who has maintained one." · S, but only once D177 has people
- **D182. A person button for other apps ⚠.** Any app adds a button that opens a Xolace request.
  [ThroughLine](https://developer.throughlinecare.com/general) already does this for crisis helplines,
  and ChatGPT uses it, so ours should be for the much larger group who need company, not a crisis line.
  *Worry:* it can send more people than we can answer. · L

**Lowest**

- **D183. Your bot visits a huddle ⚠.** Everyone else would be talking in front of someone's AI provider.
- **D184. Bots as Xolacers.** Recorded so nobody proposes it again: the promise of a Xolacer is that a
  person is there.

### Getting enough Xolacers

Nathan's steer: **the number we have today shouldn't decide which ideas are good.** The idea stands, and
the work is getting the people. So D1 to D8 stay where they are, and this is how to get there.

**How many people is enough?** Assume each Xolacer gives two hours a week and two are on at a time:

| Promise | Xolacers needed | With a quarter spare for illness and holidays |
|---|---|---|
| One evening a week, two hours | 2 | 3 |
| Every evening, 7 to 11pm | 28 | 35 |
| Day and night | 168 | 210 |

The first promise needs three people. So the relay can be tried now, for real, on one evening. Time zones
also help: one region's evening is another's night.

**What others reached.** Crisis Text Line and its UK partner Shout report
[nearly 116,000 trained volunteers](https://www.crisistextline.org/volunteer-impact/) by July 2026, asking
for [four hours a week up to 200 hours](https://www.crisistextline.org/volunteer/). A study of 7 Cups
quotes [320,000 volunteers since 2013](https://par.nsf.gov/servlets/purl/10408804), and also found the
training wasn't enough for hard conversations. **People will volunteer in large numbers. Preparing them
and keeping them is the harder part.** (Mostly the organisations' own figures.)

**Where it stands in Xolace.** The app describes offering to listen as five short steps, and staff then
promote each person by hand with an internal command (`packages/backend/convex/admin/xolacers.ts`). That
is a good safety check and a bottleneck at 35 people. No application queue was found.

- **D185. Helped, then helping.** Weeks after a good Xolacer chat ends, Xolace asks once: "Someone
  listened to you in March. Would you ever want to do that for someone?" *Strongest.* ⚠ Never soon after
  a hard time, and "no" ends it for good. · S
- **D186. Smaller first steps.** Write a letter, then sit in on training, then take one evening beside an
  experienced Xolacer, then your own hours. Nobody goes from reading to a stranger's worst night.
  *Strongest.* · M
- **D187. Practise on a pretend seeker.** New Xolacers rehearse with an AI playing someone in distress,
  then a person reviews it with them. *Strongest*, because it answers the 7 Cups finding directly. ⚠ It
  prepares people, and a human still approves them. · M
- **D188. Recruit for the gap.** D3 shows which hours are uncovered, so ask for exactly that: "We need two
  people who speak Twi on Sunday nights." *Strongest.* Specific requests are easier to say yes to. · S
- **D189. Join as a group.** Ten psychology students or one developer community train together and own one
  evening. Partners could offer a letter confirming their hours. *Strongest.* · M, mostly people work
- **D190. Bring one person.** After ten chats, a Xolacer may suggest one person they would trust with their
  own bad night. They still go through every check. *Nice to have.* · S

**Keeping them** matters as much. Guidance on peer supporters links regular supervision and time to
debrief with [staying engaged](https://ldatmodules.adf.org.au/pages/peer-supporter-supervision) and with
[retention](https://iowapeersupport.sites.uiowa.edu/sites/iowapeersupport.sites.uiowa.edu/files/2024-02/Peer%20Support%20Worker%20Supervision%20and%20Retention%20REPORT.pdf).
So D8 (a shift that protects the helper) is part of recruiting. Paying Xolacers is a separate open
question in [`earn-while-helping.md`](earn-while-helping.md).

**A path**

1. **Now: one evening a week.** Three to six Xolacers, advertised as "Thursdays, 8 to 10pm". Try D1, D2
   and D5 there. Move on when nearly every request that evening is answered within minutes.
2. **Next: every evening.** About 35 people, from D185, D188 and one D189 group. Needs an application
   queue, D186 and D187 first.
3. **Later: day and night.** About 210 people across time zones. Only promise it when the hours are
   really covered.

**Where I'd start across all three:** D176, the kindness file, because it is small and needs nobody else.
Then Thursday evenings. Then D174 and D175 together, once there is someone for a bot to hand people to.

## Visiting helpers

Added the same day, after Nathan asked whether the sample apps' "several bots, each with a role" had
anything for Xolace. It pulls together ideas we already had:
[one face, many specialists](sample-apps/features.md#ideas-from-the-multi-bot-setup), and L17 Inner council,
L18 Specialists behind one face and S36 Rehearse the hard conversation in
[`sample-apps-claude-code.md`](sample-apps-claude-code.md). What is new is that the helper **visits, does
one job, and leaves**.

#### D191. Someone for this bit

- **Moment.** Ama has to tell her mother she isn't coming home for Christmas. She's told Xolace twice that
  she keeps putting it off. Xolace asks: "Want to practise it? I can bring in a practice partner, someone
  who'll push back a little. You can stop any time." She says yes. A different voice says, "I'm an AI
  practice partner, not your mum. How does she usually push back?" "She goes quiet, then says 'fine'."
  They try it three times. Then the partner goes, and Xolace is back: "The third time, you said it
  without apologising. Want to keep that line?" On Sunday it asks how the call went.
- **From.** Four apps, each with a different piece (table below). The closest match is Rakazo's
  short-lived helpers, which "finish with the task" and keep no chat or memory of their own
  (`RK/docs/groups.md`).
- **Serves** preventive, support, connection. **Builds on** Talk, follow-ups, requests. `RARE ✓` · M for
  the first helper, L for several
- **Why it's strong.** Users get focused help without having to manage a team of bots. Each visit has an
  end, and aims at something in the person's real life: a call, a message, a person.

**How a visit works**

1. **Xolace asks first,** and says who is coming and why. "No" is easy, and it doesn't ask again that day.
2. **One helper at a time, one job.** It says it is an AI, and sounds different, so nobody wonders who is
   speaking.
3. **It knows only what the job needs.** Xolace shows the line it will pass on ("Ama wants to tell her
   mother she isn't coming"), and she can change it.
4. **It leaves** when the job is done, when she says stop, or after about ten minutes. Xolace always comes
   back to close.
5. **She chooses what to keep.** What was said in practice is never remembered as something she really said,
   or something her mother did.

**What each app adds.** We looked again at OpenBot and the new Orca on 2026-12-31.

| App | How its bots work together | What it gives this idea |
|---|---|---|
| **OpenBot** | Every agent is written as one job plus a list of what it never does. Work next door belongs to another agent, and it says so (`OB/marketplace/production-catalog/skills/agent-designer/SKILL.md`). | Each helper gets one job and a short "never" list, which someone clinical can review line by line. |
| **OpenBot** | An agent offers before involving another, writes it a note that stands on its own, and reports back itself. "Stop" stops everyone (`OB/marketplace/production-catalog/skills/working-with-teammate-agents/SKILL.md`). | Steps 1, 3 and 4 above, already worked out in detail. |
| **OpenBot** | Its Call Coach backs every score with an exact quote. If something never came up, it says so and gives no low mark (`OB/marketplace/production-catalog/skills/call-scorecard/SKILL.md`). | After practice, the partner quotes your own words back. We'd leave out the scores. |
| **Orca** | A new bot says one short greeting that ends in a question. No tour, no list of what it can do (`OR/src/main/bots/turns/bot-preamble.ts`). | How a helper arrives: one line, then straight to it. |
| **Orca** | Its "Look around" job can read but never post or change anything (`OR/docs/site/content/docs/bots/index.mdx`). | The insights helper in D192 may read, never change. |
| **T3 Code** | A helper can never have more access than the thread that started it, and stopping the main thread stops the helpers (`T3/docs/user/subagents.md`). | A helper never knows or does more than Xolace may. |
| **Rakazo** | Bots are told to weigh what another bot says, because one bot's mistake can reach the user "confirmed by another" (`RK/packages/core/src/bots/bot-messages.prompt.ts`). | Xolace agreeing with its own helper is not proof. |

**What we'd leave behind.** In all of these the user runs the team: naming bots, building groups, choosing
who answers. That suits work. Someone having a hard night shouldn't have to manage staff. People who want
their own small helper already have an idea to look at: "If-this-then-care" in
[`sample-apps-claude.md`](sample-apps-claude.md#if-this-then-care).

**Who could visit**

| Helper | Its one job | When |
|---|---|---|
| **Someone who knows your insights** | Answers your questions about you: see [D192](#d192-ask-about-you) | First |
| **Practice partner** | Lets you try a hard conversation before you have it | Second |
| **Word finder** | Helps you write the message you keep deleting. You send it yourself. | Third |
| **A Xolacer** | A real person, when a person is what would help. They get a request like any other and can say no. | As soon as an evening is covered |
| **Sleep, money or cooking helper** (L18) | Practical help with one thing | Later: these give advice, which Xolace doesn't do today |
| **Inner council** (L17) | Lets you hear your future self or a wise grandparent | Later, after clinical review |

The Xolacer row matters most. The helpers should lead towards people, not become a reason to avoid them.
Always call a Xolacer a person, never a helper, so nobody mistakes one for a bot.

**Two rules in today's companion to respect** (`packages/backend/convex/ai/prompts/companion.ts`)

- *It won't role-play a real person,* such as a parent or a friend. So the partner never becomes "Mum". It
  plays an invented person with one habit Ama picks: goes quiet, changes the subject, gets angry. That is
  enough to practise on, and avoids putting words in her mother's mouth. **Recommended: keep the rule.**
- *It never gives advice or exercises.* The partner can say what it heard ("you apologised twice"), not
  what she should say. Offering practice at all still stretches this rule, so it needs a decision.

**⚠ What could go wrong**

- **Practising with someone dangerous.** If there is any sign of fear, violence or control, don't offer
  practice. Standing up to that person could put them at risk. Point to people trained in it.
- **Something real said in practice.** Safety checks must keep running on everything the person says. If
  one fires, the partner stops at once and Xolace answers as itself. "It was only practice" is never assumed.
- **It hurts.** Pushback stays mild, with no insults or threats, and "stop" ends it straight away.
- **Practice replaces the call.** After three rounds, stop offering another and ask about the real thing.
- **No partner for someone who has died.** That is a different idea and needs its own clinical review.

**Is it new?** Rehearsal alone is not, so S36's "New" tag is out of date. Several apps do it, and
[Tough Talk](https://apps.apple.com/app/id6760141356) even plays your ex. Teams of care bots exist as
research, such as [Copewell](https://www.alphaxiv.org/abs/2607.02245). None found has a companion that knows
you bring in a helper for one job, then follows up on the real conversation, with a person as one of the
options. That combination is the idea.

**Does practice help?** One [trial with 86 people](https://arxiv.org/abs/2402.12556) points to yes, with a
catch. Practising with an AI helped people feel more confident, but only those who also got feedback got
better at it. So the short "what I heard" at the end matters. It was a single session, did not include
people with certain mental health conditions, and doesn't show that real conversations went better. We read
the abstract and a summary, not the full paper.

**Smallest first version**

1. **By hand.** Write the partner's instructions and try them on made-up conversations, including unsafe
   ones. No app work. Show the results to the clinical reviewer.
2. **One helper, one door.** After a Talk, a card offers "Practise this?". It opens a separate short Talk
   with the partner's voice, because a Talk's voice is chosen when it starts. It ends with what
   the partner heard and one follow-up.
3. **Only then** let Xolace offer it mid-conversation, and add the word finder.

**How we'd know it works:** when Xolace asks afterwards, did they have the conversation, and are they glad
they practised? Not how many practices they did.

#### D192. Ask about you

Nathan's idea, 2026-12-31: a specialist in your own insights. Instead of reading a dashboard, you ask.

- **Moment.** Kwesi opens You and sees that work has been less steady. He taps "Ask about this" and types,
  "Why are Sundays so bad?" The answer: "Four of your last six Sundays were heavier. On three of them you
  mentioned Monday's meeting. I'm only going on six Sundays, so hold it loosely. Does that fit?" He taps
  "three of them" and sees his own reflections from those days. "Not quite," he says. "It's the drive back
  from my dad's." Xolace takes that in, and it changes what it says next time.
- **From.** Rakazo draws a chart inside the chat when asked (`RK/packages/adapters/src/tools/plot-tool.ts`).
  Oddswell lets code work out the numbers and the AI only explain them
  (`OD/app/api/analysis/futbol+api.ts`).
- **Serves** preventive, support. **Builds on** insights, steadiness, What Xolace remembers. `COMMON ✓` as
  "chat with your journal"; `RARE` for the way it answers · M
- **Extends** L16 Charts on request and S53 Evidence, confidence, and numbers from code. Neither was a
  helper you could ask anything.
- **Why it's strong.** Graphs show *what* changed. People want to know *why*, and whether it's true. It
  also starts from the person's own curiosity, so nothing is being pushed at them.

**What people could ask**

| Kind | For example |
|---|---|
| Patterns | "What usually comes before a bad week?" |
| What helps | "What's worked when I couldn't sleep?" |
| Then and now | "How was I about this in June?" |
| People | "How do I sound when I talk about my sister?" |
| Checking a belief | "Am I always this tired, or does it just feel like it?" |
| Checking Xolace | "Why did you say that about me?" |

The fifth is the special one. On a low day, people often remember the past as worse than it was. A
plain "No. Nine of the last fourteen days were lighter" can help, if it is true and said kindly.

**How it answers**

1. **Code counts, the AI explains.** It never makes up a number.
2. **Every answer shows where it came from,** and one tap opens those entries.
3. **It says how sure it is,** and "I don't know enough yet" is a good answer.
4. **It says what went together, not what caused what.**
5. **It ends by asking if that fits.** The person knows their life better than the data does.
6. **A picture only when it helps:** one small chart in the answer, not a dashboard.
7. **A second check before it speaks.** OpenBot has a separate check compare an agent's answer with the work
   behind it (`OB/docs/architecture/agents.md`). Here it would ask: do these entries really say this? If
   not, the answer isn't shown.
8. **It can look, never change.** Correcting or forgetting something stays the person's own action.

**It respects what's already decided.** Anything forgotten stays forgotten. Words from a crisis session never
come back. With personal memory off, it can speak about how sessions felt, but not what was said. Talk is
told never to mention scores or labels, so this helper uses plain words too.

**⚠ What could go wrong**

- **"What's wrong with me?" or "Am I depressed?"** It doesn't diagnose. It can offer a short summary to
  take to a doctor, or a person to talk to.
- **"Will I ever get better?"** This isn't a data question. It stops looking things up and Xolace listens.
  The same goes for any sign of danger.
- **Going over it again and again.** Asking the same painful question every night can feed worry. After a
  few, it says so gently and offers something else.
- **The honest answer is hard.** "Yes, it has been heavier since March" needs warmth and a next step.
- **Free and Plus.** Written insights and each life area's number are Plus today. "Why did you say that
  about me?" should be free for everyone, because it is about trust.

**Is it new?** Asking questions of your own journal is common:
[Journey](https://blog.journey.cloud/introducing-journey-odyssey-ai-deepening-your-self-understanding-through-ai-journal-based-responses/),
[Reflectr](https://apps.apple.com/us/app/reflectr-ai-lock-diary/id6446969075) and
[Day One](https://dayoneapp.com/guides/labs/ai-features/) all offer a form of it. Their pages, as summarised in our search,
don't say that answers link to the exact entries. So "chat with your data" is not the pitch. The pitch is:
*it shows its evidence, admits what it doesn't know, lets you correct it, and can lead you to a person.*

**Smallest first version.** An "Ask about this" button on one insight, with three ready-made questions: "Where
did this come from?", "When was it different?" and "What helped?". Each insight already records the sessions
it rests on, so the first is mostly a matter of showing them. Open typing comes after that is trusted.

**With D191.** This helper is the exception to "visit, then leave": it lives on You, and you go to it.
Xolace can still bring it into a conversation: "Want to look at whether that's true?" It is also the
safest of the helpers to build first, because it reports and never advises.

## Combinations

Some of these are stronger than any single idea in them.

1. **The unbroken line.** D3 hours + D4 test knock + D1 relay + D2 host + D5
   cover. The promise: *if you reach out, something answers.* The strongest thing in this document, and
   it depends on having enough Xolacers. Start with one advertised evening a week and an admin view of
   uncovered hours.
2. **The dinner, start to finish.** D21 practise the exit line, D23 set the line at noon,
   D24 carry the tag. The next morning's event check-in asks one thing: was the line in the right
   place? It turns an existing feature into something you'd tell a friend about.
3. **After the loss.** One sentence, "Mum died", runs D34 and offers D33. D57 saves
   repeating the news. Much later, never that day, D66 brings a letter from someone further
   along.
4. **A person, not another exercise.** D32 admits the limit, D1 finds someone with room,
   D13 saves retelling the story. Over months, D40 shows whether it is working.
5. **Everyone knows their part.** D10 + D9 + D21, practised by both sides. Your
   sister knows what you want when you go quiet, because she rehearsed it too.
6. **Care with edges.** D29 + D112 + D113. Support with a beginning, a middle and an end. The
   cheapest combination here.
7. **A gentle way in.** D14 first note, D13 starting point, D29 a week of check-ins.
   Three small steps for someone who can't face "talking to someone".
8. **The small-town screen.** D18 + D33 + D19 as one page: "What reaches you, and what
   leaves you."
9. **The long-distance room.** D48 + D126. Her traffic and his crickets lock into one place, and
   either can visit while the other sleeps.
10. **Learn it, blank it, practise it, pass it on.** D132 + D21 + D22. A kit you receive
    becomes something you've done, not something you own.

## Market check

Web searches on 2026-12-31. They cover product listings, launch pages and some papers, so vendor claims
are unverified, and "none found" means only that these searches found none.

| Idea | Found | Tag |
|---|---|---|
| D1 The relay | Rerouting is common in sales chat ([Chili Piper](https://help.chilipiper.com/hc/en-us/articles/40008316418707)). None found in peer support. | RARE |
| D21 Know it by heart | Safety-plan apps are established ([VA Safety Plan](https://mobile.va.gov/app/safety-plan)). A [2025 JMIR paper](https://mental.jmir.org/2025/1/e63497/PDF) supports repetition. No spaced rehearsal found. | NEW |
| D22 Can you get to it from there? | Clinicians already ask how likely a plan is to be used and what could block it ([Stanley-Brown](https://apps.apple.com/us/app/safety-plan/id695122998)). No app found that tests a plan against a state such as 3am with no data. | RARE |
| D23 My leaving line | Exit timers exist ([GottaBounce](https://apps.apple.com/us/app/gottabounce/id6446806481)) and exit plans are common advice ([CHADD](https://chadd.org/attention-article/always-have-an-exit-plan/)). None found that return your own limit and words. | RARE |
| D24 Something to hold | [Stimz Connect](https://apps.apple.com/app/id6785089282) uses NFC tags, but for helpers to scan. None found that open your own plan. | RARE |
| D9 The Supporter Line | [PsychScope](https://apps.apple.com/us/app/psychscope/id1463398596) gives a support team tips and missions. None found that work without an install. | RARE |
| D12 Ask me before you say more | None found that approve a companion's facts line by line. | NEW |
| D14 Nothing to answer | Common advice, and quiet check-ins exist ([Dot Okay](https://apps.apple.com/us/app/-/id6757492332)). No message type found that removes the reply. | RARE |
| D33 Tender words | Brands offer opt-outs from sensitive emails ([NPR](https://whyy.org/npr-story/in-a-grief-filled-year-brands-from-etsy-to-pandora-let-you-skip-mothers-day-emails/)), and 72% of 166 pregnancy apps ignored loss ([UMSI](https://si.umich.edu/about-umsi/news/pregnancy-apps-and-online-spaces-fail-support-individuals-grieving-pregnancy-loss)). No app-wide mute found in a care app. | RARE |
| D40 Who held you | Researchers recommend watching the AI-versus-people balance ([arXiv](https://arxiv.org/html/2509.22505v1)). No shipped product found. | NEW |
| D48 Come in on the next bar | Research and devices ([MUZE](https://carleton.ca/positivetechlab/2025/muze-multisensory-music-sharing-for-emotional-wellbeing-and-connection/)) and music toys ([Soloist](https://www.producthunt.com/posts/1032429)). None found inside a support relationship. | RARE |
| D49 Hold still, together | Related research only ([PubMed](https://pubmed.ncbi.nlm.nih.gov/32837856/)). | NEW |
| D191 Someone for this bit | Rehearsal apps are common ([Tough Talk](https://apps.apple.com/app/id6760141356), [Boundary Trainer](https://apps.apple.com/us/app/id6757921278)). Care-bot teams are mostly research ([Copewell](https://www.alphaxiv.org/abs/2607.02245)). None found that visit for one job, follow up, and can lead to a person. | RARE |
| D192 Ask about you | **Exists** as chat over journal entries: [Journey](https://blog.journey.cloud/introducing-journey-odyssey-ai-deepening-your-self-understanding-through-ai-journal-based-responses/), [Reflectr](https://apps.apple.com/us/app/reflectr-ai-lock-diary/id6446969075), [Day One](https://dayoneapp.com/guides/labs/ai-features/). Linking each answer to its entries wasn't mentioned in what we saw. | COMMON |
| D55 24-hour weather | **Exists:** [Emote](https://hunted.space/product/emote-4), [Cercle](https://www.producthunt.com/products/cercle?launch=cercle). Moved down a tier. | COMMON |
| D92 Next word by | **Exists:** missed check-in alerts such as [Snug](https://apps.apple.com/app/id1122758716). Moved down. | COMMON |
| D139 Same night, two notes | **Exists:** [BetterCouple](https://apps.apple.com/app/id6754328830), [Find Common Ground AI](https://www.producthunt.com/p/find-common-ground-ai/find-common-ground-ai). Moved down. | COMMON |
| D108 Bring the paper page | **Exists:** [Mindsera](https://play.google.com/store/apps/details?id=com.mindsera), [Inkward](https://apps.apple.com/app/inkward/id6761705463). Moved down. | COMMON |

## Rules worth stealing

Not features. Small rules that would improve what already exists.

**Reaching out**
- Before sending, check whether they already came back. `SS/push/IdleDeviceNotificationScheduler.java`
  (event check-ins already do this).
- Stop after two or three unanswered messages, spaced over days.
  `SP/docs/best-practices/imessage-deliverability.mdx.vel`
- A late message should know it is late and drop what no longer fits.
  `RK/packages/adapters/src/routines/routine-lateness.prompt.ts`
- After an outage, send one catch-up, not seven. `RK/packages/adapters/src/routines/routine-coalescing.ts`
- Offer a habit once, right after it helped, and never again after a no.
  `RK/packages/adapters/src/routines/first-routine-offer.prompt.ts`
- Finding nothing to say is a correct result, and is tested as one.
  `T3/evals/prompt-suggestions/README.md`

**Honesty**
- Empty is not zero. Missing sleep data may mean no permission. `MO/src/features/health/import.ios.ts`
- "It went through", "it didn't" and "I don't know" are three different answers.
  `BS/src/features/composer/isDefiniteRejection.ts`
- One clear uncertainty beats three hedges. `OD/server/resultCopyGuidelines.ts`
- Never say you did something unless it happened. `PM/utils/tools/handoffReply.ts`
- Every refusal comes with a plain sentence and a next step. `OS/PRODUCT.md`
- Don't write a happy ending onto an unfinished story, as Endlessly's last chapters do.
  `EN/utils/narration-utils.ts`

**Memory**
- The same evidence never counts twice. One bad night retold three times is one bad night.
  `AM/src/functions/lessons.ts`
- Be careful with recall that strengthens memory: it could feed rumination. Let what helped grow, and
  let pain fade. `AM/src/functions/retention.ts`
- Only the person's words are what the person said, not the companion's guesses.
  `OB/src/backend/agent/memory-review-prompt.ts`
- "I should call Mum" is a wish, not a follow-up, until they say yes.
  `OB/marketplace/production-catalog/skills/meeting-actions/SKILL.md`
- After a gap, a thin first week isn't a decline. `AE/logic/src/ledger.rs`

**Asking and answering**
- Silence is a no, and no is the easiest tap. **Except for safety questions**, where silence is no
  answer at all. `OS/PRODUCT.md`
- A soft "stop" must always get through, even over the companion's own voice.
  `FF/src/freefall/live/echo.py`
- Half a second of silence is too short to call an ending. `FF/src/freefall/audio/vad.py`
- Skipped is not failed: it leaves the total. `MM/app/products/playbooks/utils/progress.ts`

**Safety and engineering**
- **The unforgivable mistake must fail on a single run.** Expensify repeats each eval and fails if its
  one harmful error ever appears (`EX/evals/proposalPolice/commentIntent.test.ts`). I checked ours:
  the shared harness runs each case once, "anchor" safety cases included
  (`packages/backend/convex/ai/prompts/__evals__/harness.eval.ts`), so a missed crisis could pass on
  one lucky run. (The mirror eval already rechecks its own misses.) **Worth fixing whatever else happens with this document.**
- Run new safety logic silently beside the old and count mismatches. `SS/experiment/Experiment.java`
- Decide for each limit what happens when the limiter breaks: help stays open, gifts close.
  `SS/limits/RateLimiters.java`
- Locked means unmounted, widget included. `AB/docs/biometric-app-lock.md`
- Judge what is said, never how fluently. `EX/prompts/proposalPolice/commentIntentExamples.ts`

## Don't copy

- Rush timers, jackpots, paid boosts and prestige resets. `AE/logic/src/hype.rs`
- Closing a chat because the person waited too long.
  `RC/apps/meteor/ee/server/lib/omnichannel/QueueInactivityMonitor.ts`
- Counting "stayed on the call" as consent to be recorded. `MM/app/products/calls/alerts.ts`
- Logging streaks and calorie rollover: risky for eating disorders. `MO/src/utils/tracking.ts`
- Announcing that a contact has joined: it would out someone as a Xolace user.
- Fake "looking for anything unusual…" progress messages.
  `EF/src/pages/Insights/ai/InsightsAILoadingIndicator.tsx`
- Switching off the model's dangerous-content filter, as one Flutter example does.
- The chat template's API route, which has no sign-in check. `CT/src/app/api/chat+api.ts`

## What Xolace already has

Checked in the code so this list doesn't propose it again. The searches were by keyword, so "none found"
is not proof.

| Area | Today | So the idea is |
|---|---|---|
| Unanswered requests | Expire at 48 hours, with a push pointing to other Xolacers | acting within minutes and carrying the request over (D1) |
| Xolacer load | One cap of 8 open chats, and a pause switch | limits per person, and cover (D3, D5) |
| Message bursts | Telegram waits 6 seconds | voice pauses and crying (D45) |
| Tools that didn't help | The next step avoids re-offering it and leads to Talk | a stated limit, then a person (D32) |
| Changed events | Events can move, and old cards are replaced | one change reaching kits, questions and outreach (D34) |
| Return greetings | Vary by how long someone was gone | varying by what is waiting (D89) |
| Taking words back | Letters can be withdrawn | pooled peer reflections too (D19) |
| Topic mute, contact exclusion, cautions on tools, drop-aware Talk | None found | D33, D18, D41, D44 |

## Coverage: every app, and how far we read

Eight readers each took a group, and most groups got a second pass over what the first had skipped.
These are large codebases (openbot alone has about 15,600 files), so this was **targeted reading of
product mechanisms, not every line**. Nothing was installed or run. "Zip" means the app exists only as
a zip and was unpacked elsewhere to read. *First look* means it was in no earlier sweep.

| Tag | App (folder) | What it gave | Main gaps |
|---|---|---|---|
| SA | Signal-Android-main (tag root: `app/src/main/java/org/thoughtcrime/securesms/`) · *first look for ideas* | Rich | calls internals, encryption |
| SI | Signal-iOS-main · *first look for ideas* | Rich | read only where it differs from Android |
| SS | Signal-Server-main (tag root: `service/src/main/java/org/whispersystems/textsecuregcm/`) · *first look for ideas* | Rich | key storage; the spam filter is empty in this copy |
| ST | status-app-master · *first look* | Rich | contracts, most services |
| RC | Rocket.Chat-develop · *first look for ideas* | Very rich | access control, PDF transcripts, most call code |
| RN | Rocket.Chat.ReactNative-develop | One strong idea | most call code |
| MM | mattermost-mobile-main · *first look for ideas* | Very rich | burn-on-read, attributes |
| CW | chatwoot-mobile-app-develop · *first look for ideas* | Rich | – |
| CC | convex-chat-main | One key schema idea | client, example app |
| – | flutter_chat_ui-main | One rule | most examples |
| EV | EverOS-main | Rich | search internals; its use-case apps aren't in the repo |
| SM | supermemory-main | Supporting | the engine isn't in the repo |
| AM | agentmemory-main · zip · *first look* | Very rich | website |
| PM | private-mind-main · zip | Good | most screens |
| JO | joplin-dev · zip · *first look* | Good | most of 8,700 files |
| NB | notchling-main · zip · *first look* | Good | native code |
| OA | open-bot-avatar-main · *first look* | One idea | materials, studio |
| OS | opensky-main · *first look* | Good, mostly rules | controls, tests |
| FF | freefall-main · *first look* | Good | server, brain loop |
| OB | openbot-main (0.98.0) · *first look, and again for bots with roles* | Very rich | most plugins, desktop and web code |
| NV | duo-main (Nimvo) | Good | most of its 1.8 MB context file |
| OR | orca-main (1.4.214; a newer copy replaced the first the same day, and we re-read only its bots) · *first look* | Very rich | terminal, editor, relay |
| SP | spectrum-ts-main · zip · *first look* | Good | most package source |
| DN | dev-null.sh-production · zip · *first look* | Good | most actions and pages |
| T3 | t3code-main | Rules only | server and desktop code |
| RK | rakazo-main | Rich | web and mobile source |
| – | argent-e2e-example-main · *first look* | **Nothing** beyond a testing example | README only |
| – | next-enterprise-main · zip · *first look* | **Nothing**: a boilerplate | file list and README only |
| BS | social-app-main (Bluesky) | Rich | lexicons, web services |
| EX | App-main (Expensify 9.5.39) | Rich | accounting, cards, bank setup |
| EF | expensify-app-fork-main (9.5.67) · *first look* | Good. The same app 28 patch versions newer, with 2,528 paths of its own | most of those paths; about 45 more sampled |
| CAL | companion-main (Cal.com) | Rich | its server isn't in the repo |
| MD | Medley-main | One idea, one privacy lesson | collection screens |
| AB | amber-main | Good | camera screens, design docs |
| OD | oddswell-main | One strong rule | prompts, UI. `oddswell-main (1).zip` is a duplicate |
| MO | Mora-main | Good | scan and meal builder |
| PD | padify-main · zip · *first look* | Very rich | most view code |
| AE | arcade-empire-main · zip · *first look* | Very rich | rendering |
| CX | expo-camera-example · zip · *first look* | Two ideas | toolbar, controls |
| IK | Inkigo · zip | Two ideas | most screens |
| EN | endlessly-main | One idea | screens |
| CL | clarity-main | Good | billing |
| OY | oyelo-main | Rules only | most views |
| NC | native-cook-main | Rich | code of about 730 of 749 blocks (descriptions read) |
| XU | expo-ui-examples-main | One idea | nine demos |
| – | expo-animated-streaming-text-main | Rules only | provider services |
| CT | chat-template-main · *first look* | Rules only | settings, web |
| – | xolace-quote screen-redesign (our own) | Rules only | editor, sheets |
| CK | convex-checkpoints-main | One idea | tests |
| CR | convex-credits-main | One idea | internals |
| – | convex-slack-main | Supporting; it keeps far too much message data to use as is | client |
| TG | convex-telegram-main | Supporting | client |
| WA | convex-whatsapp-main | One rule | messages, templates |
| AN | convex-analytics-main · zip · *first look* | One idea. Version 0.0.0 with an unfinished core, so don't depend on it | dashboard |
| – | ignite-master · zip · *first look* | Rules only | generators |

**Corrections to earlier notes**
- native-cook now has **749** blocks, not 799. Six blocks our docs cite are gone: `crayon-rubbing-card`,
  `thermal-reveal-card`, `day-one-medal`, `morse-key-input`, `cloth-flag-mesh` and `marbling-comb`.
  Three moved: `ink-drop-bloom`, `daypart-weather-bands` and `geode-focus-reward`.
- 15 of its files do use motion sensors. None was found that records the microphone.
- WhatsApp's terms restrict general AI assistants, so D9 uses fixed buttons and human words
  there, or Telegram.

## Open questions

1. **Which evening do we cover first?** Too few Xolacers today is a reason to recruit, not to drop an
   idea (see [the plan](#getting-enough-xolacers)). It still helps to know how many requests go
   unanswered now, and at what hours.
2. **Trusted people: decided, planned (Nathan, 2026-12-31).** Users will be able to add their own trusted
   people, such as a sister, friend or partner, who needn't have Xolace. This opens the way for D9, D10,
   D11 and D16. Still open: how someone is invited, what they can see, and how either side leaves.
3. **Huddles:** what can a newcomer see? Needed before the schema ships (D77).
4. **Who is the clinical reviewer** for D41, D135, D150, D191 and the kindness file?
5. **May a helper do what the companion won't?** D191's practice partner needs a yes to offering practice.
   Sleep, money and cooking helpers need a bigger yes, to giving advice.

## Comparing with a later sweep

Keep the D numbers stable. In the next dated file, note which D ideas shipped, which were dropped and
why, and which apps changed version. Worth re-reading first: openbot, Orca, Signal and Rocket.Chat,
which gave the most and still have the most unread.
