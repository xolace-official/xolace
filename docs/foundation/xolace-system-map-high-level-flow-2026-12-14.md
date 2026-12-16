# Xolace system map, high-level flow: 2026-12-14

> **What this is.** A plain-language overview of how Xolace works and how its features flow into each other, as of **2026-12-14**. It is written for someone who needs to understand the product (a researcher, a new teammate) without reading code.
>
> **What it leaves out.** Technical detail, file names and known issues. For those, see the full map: [`xolace-system-map-2026-12-14.md`](./xolace-system-map-2026-12-14.md).
>
> **Versioning.** Each revision is a new dated file; this one stays as a record of how the system looked on this day.

---

## 1. Xolace in one paragraph

Xolace is a mobile app (iPhone and Android) for working through what you're feeling. The heart of it is a short loop:

1. You put what's on your mind into words, by typing or speaking.
2. Xolace reflects it back to you in a few sentences, so you can check it understood. This reflection is called the **mirror**.
3. You choose what to do with it:
   - sit with it through a short guided exercise;
   - see that other people have felt something similar;
   - or simply stop there, having been heard.

Everything else in the app does one of three things:
- **Makes that loop better over time.** It remembers what matters to you.
- **Brings you back to it.** It checks in on how things went.
- **Sits alongside it.** For example, talking out loud, reading, music, or encouragement from others.

---

## 2. The big picture

```mermaid
flowchart TD
    A["Arrive<br/>download the app or follow a gift link"] --> B["Sign in"]
    B --> C["First conversation<br/>one question: what's been sitting with you?"]
    C --> D["Today<br/>the home screen"]

    D --> E["Reflect<br/>put it into words"]
    D --> T["Talk<br/>speak with Xolace out loud"]
    D --> V["Vent<br/>say it and let it go"]
    D --> X["Explore<br/>reading and audio"]
    D --> MK["Make<br/>music made for you"]

    E --> F["Xolace reflects it back"]
    T --> F
    F --> G{"What now?"}
    G --> G1["Sit with it<br/>a short exercise"]
    G --> G2["You're not alone<br/>others' anonymous words"]
    G --> G3["Just be heard"]
    G1 --> H["Wrap-up<br/>how do you feel now?"]
    G2 --> H
    G3 --> H

    H -. "quietly, in the background" .-> M["Xolace remembers<br/>what matters"]
    H -. "if things felt unresolved" .-> FU["A check-in later"]
    M --> FU
    FU --> R["A gentle message<br/>brings you back"]
    R --> D
    H --> D
    M -. "makes the next reflection more personal" .-> F
```

---

## 3. The journey, stage by stage

### Stage 1: Arriving and signing in

People find Xolace through:
- the app stores;
- a gift someone bought them;
- a shared article from Xolace's reading library.

They sign in with Apple or Google. Xolace doesn't keep an email address of its own.

If the app can't reach Xolace's servers (no signal, for example), it shows a calm holding screen. That screen still has crisis helplines, so help is never blocked by a bad connection.

### Stage 2: The first conversation

New users get a short welcome instead of a long sign-up form:
1. A note from the founders.
2. One open question: *"What's been sitting with you lately?"* They can answer by typing or speaking.
3. Xolace reads the answer, offers a few words that might fit how they feel, and checks for any sign of crisis.
4. They choose a name for their space.
5. A short look at Xolace+, the paid tier, including a brief sample of talking with Xolace out loud.

Only a light sense of how someone tends to express themselves is kept, and it shapes only their first proper reflection.

### Stage 3: Today, the home screen

Today is where every visit starts and ends. It shows:
- a large card inviting them to reflect, or to pick up where they left off;
- doors to **Talk**, **Vent** and a quick breathing exercise;
- the **quote of the day**;
- a sense of company, such as how many others have been here and how many felt lighter afterwards;
- personal follow-on suggestions (see "Kindling" below);
- recent moments and newly added audio;
- a quiet way back in when they've been away.

The other four tabs are:

| Tab | What it's for |
|---|---|
| **Explore** | Articles and audio |
| **Connect** | Letters and people |
| **You** | Their progress, what Xolace remembers, check-ins |
| **Make** | Music |

### Stage 4: Reflecting

The user writes (or dictates) what's here. They can add feeling words to help.

Behind the scenes, Xolace does four things:
1. Checks the words for safety.
2. Works out the emotion, how intense it is and what kind of support might help.
3. Recalls anything relevant from their past sessions.
4. Writes the **mirror**: a few sentences that reflect it back, in the user's own terms where possible. It can also be read aloud.

### Stage 5: Getting it right

The user can respond to the mirror in three ways:
- **"That's it."** It landed.
- **"Not quite."** It missed something, and they can say what.
- **"Say more."** They have more to add.

Xolace tries again with everything said so far. How often mirrors land, or miss, teaches Xolace what works for this person.

### Stage 6: Choosing what's next

| Choice | What happens |
|---|---|
| **Sit with this** | A short exercise suited to what they shared. Examples: breathing, grounding, naming the feeling. It is personalised with their own words. |
| **You're not alone** | A few short, anonymous lines from other people who felt something similar. These lines are never linked to who wrote them. |
| **I just needed to say it** | The session ends there: they've been heard. |

### Stage 7: Wrapping up

After a session, the user is asked how they feel now. Then they may be offered:
- **to share one line**, anonymously, so it can comfort someone else in the "You're not alone" step;
- **a next step**: a personal follow-on, a letter, a volunteer to talk to, or a new insight about themselves.

At this point the app also quietly:
- counts the visit toward their streak and milestones;
- updates their picture of how they've been doing;
- decides whether a check-in is needed later.

### Stage 8: Coming back

If a session ended with things unresolved, Xolace schedules a **check-in**. That is a short card asking how it went. A gentle reminder follows if they don't come back on their own. Answering it can lead to:
- a suggestion drawn from what has helped them before;
- an offer to talk it through;
- or simply noting what helped.

The user returns to Today and the loop starts again.

---

## 4. What happens in the background: memory

Xolace gets more personal over time by remembering what matters, in a careful, limited way.

```mermaid
flowchart LR
    S["A session"] --> U["A short summary of how it felt<br/>(emotion, intensity, themes)"]
    S --> I["Small remembered facts<br/>people, plans, what helps,<br/>upcoming events"]
    I --> P["A brief profile<br/>of what matters to them"]
    U --> P
    P --> N["The next mirror, talk,<br/>check-in and daily quote"]
```

**What it remembers:**
- **How each session felt:** the emotion, intensity and themes.
- **Small facts:** who matters to them, what they prefer, what has helped before, and things coming up, like an exam or an appointment.
- **A short profile** built from those facts, which guides future conversations.

**What the user controls:**
- On **What Xolace remembers**, they can see these facts and confirm, correct or remove each one.
- Removing a fact has a 7-day undo.
- They can turn memory off altogether.
- They can ask Xolace never to record certain things.

**What it never does:**
- Words shared during a crisis are never brought back up.
- Nothing from memory is shown in public places like widgets or the lock screen.

Memory also powers three other things:
- **Upcoming-event check-ins**, such as "How did the interview go?";
- a **personal quote** each day, for Xolace+ members;
- a picture over time of how steady each part of life has felt.

---

## 5. How Xolace reaches out

Xolace reaches out on its own only for a few reasons:
- check-ins;
- gentle "it's been a while" messages;
- reminders at the time someone usually visits;
- event check-ins;
- the daily quote;
- milestones and achievements;
- a personal follow-on being ready;
- a welcome message.

```mermaid
flowchart LR
    W["Something worth saying"] --> RULES{"Is now a good time?"}
    RULES -->|"recent crisis, quiet hours,<br/>too many messages, turned off"| HOLD["Wait or skip"]
    RULES -->|"yes"| SEND["Send a notification on their phone"]
    SEND --> BACK["Tapping it opens the right place in the app"]
```

Every message passes through the same set of checks first:
- **Too soon?** It respects how often messages may be sent.
- **Quiet hours?** It respects the user's quiet hours.
- **Turned off?** It respects what the user has switched off.
- **Recent crisis?** It holds back for a few days after one.
- **Long gone?** It stops after long absences.

**Channels:**
- Today, messages arrive as phone notifications.
- Telegram and email are built but not yet switched on.

Separately, the app also notifies people when something happens that involves another person, such as a letter arriving, a gift being claimed or a message from a volunteer, and when Xolace posts an announcement in its channel. It does the same when a piece of music is ready.

---

## 6. The other ways to use Xolace

| Feature | What it is | How it connects |
|---|---|---|
| **Talk** | Up to 15 minutes of speaking out loud with Xolace, like a phone call. | Afterwards it becomes a regular session: the user gets a mirror, choices and check-ins like any reflection. Uses **credits** (minutes of talk time). |
| **Vent** | Say what's on your mind and watch the words burn away. Xolace gives a short spoken acknowledgement. | Deliberately leaves nothing behind. Only counts toward the streak. |
| **Explore and the library (Lantern)** | Articles, advice and real stories, plus guided audio and music, with suggestions based on recent sessions. | "Reflect on this" starts a session. Reading and listening count toward the streak. |
| **Kindling** | After a session, a small set of personal next steps. Examples: a breathing exercise, an article, a track, a volunteer to talk to, or help drafting a message to someone you trust. | Draws on the session and the library. Xolace+ only. |
| **Make** | Describe a feeling or moment and Xolace composes a short piece of music for you. | Uses credits. Can be suggested from a Kindling step. |
| **Letters** | Write a short anonymous note of encouragement. Xolace delivers it to a stranger who might need it right now. The recipient can say thanks, but can't reply. | Matching uses how recipients have recently been feeling. Adults only. |
| **Xolacers** | Trained peer volunteers you can message one-to-one. | Suggested after some sessions. Adults only. |
| **Daily quote** | A quote each day, personalised for Xolace+ members. | Replies feed memory. Also shown on the home-screen widget. |
| **Streaks and achievements** | Counting days you showed up, with "freezes" to protect a streak and badges for milestones. | Fed by almost every activity. |
| **Widgets** | Home-screen widgets showing the quote, streak or a waiting check-in. | Never show anything private. |

---

## 7. Safety runs through everything

Safety isn't a separate feature: it's checked everywhere a person's words come in. That includes:
- reflections and Talk;
- the first conversation;
- letters, messages and music descriptions;
- searches.

```mermaid
flowchart LR
    W["Someone's words"] --> CHECK["Safety check"]
    CHECK -->|"fine"| GO["Carry on as normal"]
    CHECK -->|"concerning"| CARE["A gentle care card<br/>with helplines"]
    CHECK -->|"crisis"| CARE
    CARE --> AFTER["Afterwards: a closer check-in,<br/>a pause on other messages,<br/>and those words kept out of memory"]
```

**Where help can always be found:**
- Crisis helplines (by country) are one tap away from the home screen.
- They are built into the app, so they work even offline.

**What changes after a crisis:**
- Xolace checks in sooner.
- It holds back marketing and other messages.
- It never reuses those words.

---

## 8. Free, Xolace+ and credits

| | Free | Xolace+ (subscription) |
|---|---|---|
| Reflect, mirror, exercises, "You're not alone" | ✓ | ✓, with more personal touches |
| Check-ins, memory, streaks, letters | ✓ | ✓ |
| Talk and Make | With credits (a small monthly amount) | With credits (a larger monthly amount) |
| Audio library playback, full narration | — | ✓ |
| Kindling, personal daily quote, deeper insights | — | ✓ |

**How credits work:**
- **Credits** are counted in seconds of talk time.
- Everyone gets a monthly amount.
- More can be bought, and bought credits never expire.
- They pay for Talk and for making music.

**Gifts:** people can buy someone credits or a month of Xolace+ as a **gift**, sent as a code or link.

---

## 9. How the pieces fit together

A few central parts connect almost everything:

```mermaid
flowchart TD
    SES(("Sessions<br/>reflect + talk"))
    MEM(("Memory"))
    SAFE(("Safety"))
    OUT(("Outreach"))
    SHOW(("Showing up<br/>streaks + badges"))

    SES --> MEM
    SES --> SHOW
    SES --> CHECK["Check-ins"]
    MEM --> SES
    MEM --> CHECK
    MEM --> QUOTE["Daily quote"]
    CHECK --> OUT
    QUOTE --> OUT
    OUT --> SES
    SAFE --> SES
    SAFE --> OUT
    SAFE --> MEM
    SES --> KIN["Kindling"]
    KIN --> LIB["Library + audio"]
    KIN --> MUSIC["Make"]
    SES --> POOL["Anonymous shared lines"]
    POOL --> SES
    SES --> LET["Letters matching"]
    LIB --> SHOW
    LET --> SHOW
```

| Feature | How connected it is |
|---|---|
| **The session** | The centre. Almost everything either feeds into it or is triggered by it. |
| **Memory** | The second hub. It makes sessions, check-ins and quotes personal. |
| **Safety** | Watches over all of them. |
| **Vent** | Deliberately stands apart. |
| **The Telegram and email channels** | Built and ready, but not yet switched on. |

---

## 10. Who uses which part of the system

| Part | Who it's for | What it does today |
|---|---|---|
| **Mobile app** | Everyone | The whole product. Every feature above lives here. |
| **Admin console** | Xolace staff | Manages the library, audio, monthly prompts and feedback, and reviews memory, credits and gifts. |
| **Website** (outside this system) | The public | Marketing pages, gift pages and shared articles. |
| **Web, desktop and command-line apps** | Future | Early shells: sign-in only, no features yet. |
| **One shared backend** | All of the above | Stores everything and runs the AI behind every feature. |

---

## 11. Privacy, briefly

- **Delete a session.** Removes it and everything derived from it.
- **Turn memory off.** Xolace stops remembering personal details.
- **Choose how long to keep data.** Six months or a year.
- **Wipe all content.** Keeps the account itself.
- **Delete the account entirely.** Removes everything, in stages, including copies held by outside services.

Anonymous shared lines and letters are never linked back to the person who wrote them.

---

## 12. A few words used above

| Word | Meaning |
|---|---|
| **Session** | One sitting: from putting something into words through to wrapping up |
| **Mirror** | Xolace's short reflection of what you shared |
| **Check-in** | A card, later on, asking how something went |
| **Kindling** | Personal next steps suggested after a session (Xolace+) |
| **Lantern** | The reading library |
| **Credits** | Talk time, counted in seconds, also used to make music |
| **Xolace+** | The paid subscription |
| **Xolacer** | A trained peer volunteer |
| **Streak** | Days in a row you showed up |
