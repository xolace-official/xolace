# Xolace system map: 2026-12-14

> **Snapshot.** Read from `dev` at commit `308507ae9` on **2026-12-14** (mobile `app.config.ts` 1.18.0).
> It is a point-in-time map, not a spec: when code and this file disagree, the code wins.
> To update it, write a new dated file (`xolace-system-map-YYYY-MM-DD.md`) next to this one rather than editing this one, so the history of how the system looked stays readable.

**How it was made.** It is a read-only survey of the whole monorepo:
- every Convex module, the schema, `crons.ts` and `http.ts`;
- every mobile route and feature folder;
- admin, web, desktop, CLI and docs;
- the CI workflows, ADRs, plans and research notes.

Terms follow [`GLOSSARY.md`](../../GLOSSARY.md). Where the code uses a word the glossary doesn't define (Lantern, Kindling, twig, steadiness…), the code's own word is used and listed in [§11 Glossary gaps](#11-glossary-gaps).

**Path shorthand.** `BE/` = `packages/backend/convex/`, `M/` = `apps/mobile/src/`, `A/` = `apps/admin/src/`.

---

## Contents

1. [At a glance](#1-at-a-glance)
2. [System context](#2-system-context)
3. [Surfaces and their status](#3-surfaces-and-their-status)
4. [Feature inventory](#4-feature-inventory)
5. [The master flow: a user's journey through the system](#5-the-master-flow)
6. [Feature deep dives](#6-feature-deep-dives)
   - 6.1 [Identity, root gate and intake](#61-identity-root-gate-and-intake)
   - 6.2 [Today: the hub](#62-today-the-hub)
   - 6.3 [Reflect and the mirror pipeline](#63-reflect-and-the-mirror-pipeline)
   - 6.4 [Safety and escalation](#64-safety-and-escalation)
   - 6.5 [Paths after the mirror: Sit with this, peer reflections, exit](#65-paths-after-the-mirror)
   - 6.6 [Completion tail and session end](#66-completion-tail-and-session-end)
   - 6.7 [Voice vent and dictation](#67-voice-vent-and-dictation)
   - 6.8 [Talk (live voice)](#68-talk-live-voice)
   - 6.9 [Memory](#69-memory)
   - 6.10 [Reflection Agent, compounding, steadiness and insights](#610-reflection-agent-compounding-steadiness-and-insights)
   - 6.11 [Follow-ups and check-ins](#611-follow-ups-and-check-ins)
   - 6.12 [Daily quotes](#612-daily-quotes)
   - 6.13 [Outreach, channels and notifications](#613-outreach-channels-and-notifications)
   - 6.14 [Letters](#614-letters)
   - 6.15 [Xolacers, chat and the Xolace channel](#615-xolacers-chat-and-the-xolace-channel)
   - 6.16 [Content: Lantern, Explore, audio, Kindling](#616-content-lantern-explore-audio-kindling)
   - 6.17 [Pieces (the Make tab)](#617-pieces-the-make-tab)
   - 6.18 [Money: credits, Plus, RevenueCat, gifts](#618-money-credits-plus-revenuecat-gifts)
   - 6.19 [Showing up: streaks, achievements, sparks, widgets](#619-showing-up-streaks-achievements-sparks-widgets)
   - 6.20 [Coming back and monthly events](#620-coming-back-and-monthly-events)
   - 6.21 [Product feedback and ratings](#621-product-feedback-and-ratings)
   - 6.22 [Privacy and the data lifecycle](#622-privacy-and-the-data-lifecycle)
   - 6.23 [Admin console](#623-admin-console)
   - 6.24 [Web, desktop, CLI, docs](#624-web-desktop-cli-docs)
7. [Cross-cutting maps](#7-cross-cutting-maps)
8. [Build, test and release pipeline](#8-build-test-and-release-pipeline)
9. [Isolated and loosely connected features](#9-isolated-and-loosely-connected-features)
10. [Deprecated, dormant and dev-only](#10-deprecated-dormant-and-dev-only)
11. [Glossary gaps](#11-glossary-gaps)
12. [Doc/code drift and things worth a look](#12-doccode-drift-and-things-worth-a-look)
13. [Key file index](#13-key-file-index)

---

## 1. At a glance

Xolace is an emotional-processing app built around one loop:
1. The user says what's here (writing, feeling words, or voice).
2. The AI **mirrors** it back in a few sentences.
3. The user chooses what's next: sit with it (an exercise), see that strangers felt something similar (**peer reflections**), or just leave, having been heard.

Everything else in the codebase does one of three things:
- **feeds that loop**: memory, Understanding, intake signals;
- **brings the user back to it**: follow-ups, outreach, daily quotes, widgets, streaks;
- **sits beside it**: Talk, content, pieces, letters, Xolacer chat, gifts.

| Measure | Count |
|---|---|
| Convex tables (`BE/schema.ts`) | **117** |
| Non-test backend `.ts` files | ~524 |
| Convex components mounted (`BE/convex.config.ts`) | 15 kinds (19 mounts incl. 5 named workpools) |
| Cron jobs (`BE/crons.ts`) | **26** |
| HTTP routes (`BE/http.ts`) | 12 (no Clerk webhook) |
| Mobile route files (`M/app`) | 126 |
| Mobile feature folders (`M/features`) | 34 |
| GitHub workflows | 12 |
| ADRs (`docs/adr`) | 13 (0001–0013) |

**AI providers:**
- **Anthropic:** Haiku 5.5 for classifiers, readers, distillers and most short writers; Sonnet 5.5 for the articulator, consolidation, the bridge and Talk's optional brain.
- **OpenAI:** moderation and `text-embedding-3-small` embeddings.
- **ElevenLabs:**
  - the Talk agent;
  - `eleven_v3` TTS;
  - Scribe v2 STT;
  - Music `music_v2_5`.

**The five mobile tabs** are Today, Explore, Connect, You and **Make** (iOS draws Make as a separate glass "search-role" button; Android as a fifth tab).

---

## 2. System context

```mermaid
flowchart LR
    subgraph Clients
        MOB["Mobile (Expo)<br/>iOS + Android<br/>the real product"]
        ADM["Admin (Next.js)<br/>internal console"]
        CLI["CLI (OpenTUI/Bun)<br/>login + whoami"]
        WEB["Web (Next.js)<br/>placeholder"]
        DSK["Desktop (Tauri)<br/>shell around web"]
        DOCS["Docs (fumadocs)<br/>2 real pages"]
        SITE["xolaceinc.com<br/>(outside this repo)"]
    end

    subgraph Convex["Convex backend (packages/backend)"]
        API["Public queries / mutations / actions"]
        INT["Internal functions,<br/>scheduler, workflows,<br/>workpools, batch worker"]
        CRON["26 crons"]
        HTTP["HTTP routes"]
        DB[("117 tables +<br/>component tables")]
        RAG[("RAG vectors<br/>@convex-dev/rag")]
    end

    CLERK["Clerk<br/>auth (JWT in)<br/>REST out"]
    ANT["Anthropic<br/>Haiku / Sonnet 5.5"]
    OAI["OpenAI<br/>moderation + embeddings"]
    EL["ElevenLabs<br/>Talk agent, TTS,<br/>Scribe, Music"]
    RC["RevenueCat<br/>Plus, packs, gifts"]
    STREAM["Stream Chat<br/>Xolacer chat +<br/>Xolace channel"]
    TG["Telegram Bot API"]
    RS["Resend (email)"]
    R2["Cloudflare R2<br/>audio, covers, pieces"]
    PH["PostHog<br/>analytics + flags"]
    EXPO["Expo Push"]

    MOB -->|"@xolace/backend/api"| API
    ADM -->|"api.admin.*"| API
    CLI -->|"users.getMe"| API
    WEB -.->|"no calls yet"| API
    DSK -.-> WEB
    SITE -->|"gift lookup,<br/>Lantern preview"| HTTP

    MOB --> CLERK
    ADM --> CLERK
    CLI --> CLERK
    CLERK -->|"JWT validated by<br/>auth.config.ts"| API
    INT -->|"delete user,<br/>email lookup"| CLERK

    INT --> ANT
    INT --> OAI
    INT --> EL
    EL -->|"Custom LLM<br/>/v1/chat/completions<br/>+ post-call webhook"| HTTP
    RC -->|"webhooks"| HTTP
    INT -->|"REST v2 verify,<br/>promo grants"| RC
    MOB --> RC
    STREAM -->|"message.new webhook"| HTTP
    INT --> STREAM
    MOB --> STREAM
    TG -->|"bot webhook"| HTTP
    INT --> TG
    INT --> RS
    RS -->|"bounce / complaint"| HTTP
    INT --> R2
    INT --> EXPO
    INT --> PH
    MOB --> PH
    MOB -->|"live WebRTC"| EL
```

**Boundaries that hold everywhere:**
- **Imports:**
  - Clients reach Convex only through `@xolace/backend/api`, `dataModel`, `shared` and a small allowlist of client-safe modules. Mobile enforces it in `M/features/backend-imports.ts`.
  - No app imports another app.
  - `api.admin.*` is lint-banned outside admin (`tools/biome/no-admin-api.grit`).
- **Who may call what:**
  - Every `BE/admin/*` function is built with `adminQuery` / `adminMutation` / `adminAction`, which check the Clerk `role: "admin"` claim in Convex itself.
  - All model calls live under `BE/ai/`.
- **The memory gate:** every read of a user's memory goes through `BE/memory/gate.ts` (enforced by `memory/boundary.test.ts`).

---

## 3. Surfaces and their status

| Surface | Path | What it is today | Status |
|---|---|---|---|
| **mobile** | `apps/mobile` | Expo Router app, HeroUI Native + Uniwind, ~34 feature folders. Every product feature lives here. | **Live** (stores, EAS builds and OTA) |
| **backend** | `packages/backend` | Convex functions, schema, auth config, crons, HTTP routes. The contract every client calls. | **Live** (prod, staging, PR previews, per-worktree dev) |
| **admin** | `apps/admin` | Next.js 16 console: library, audio, hubs, sources, events, imports, product feedback, memory view and backfill, credits, gifts, Make settings, outreach channels, search index. | **Live** (`admin.xolaceinc.com`) |
| **cli** | `apps/cli` | OpenTUI on Bun. OAuth with PKCE and the device grant, keyring token store. `login`, `logout`, `whoami`; the TUI shows one Home view. | **Minimal** (Phase 4d done) |
| **web** | `apps/web` | `<h1>Xolace</h1>` plus a Clerk demo page. No Convex calls, no tests. | **Placeholder** (Phase 4c deferred) |
| **desktop** | `apps/desktop` | Tauri 2 shell loading `apps/web/out`. | **Blocked**: updater pubkey is a placeholder; web static export fails (Clerk server actions) |
| **docs** | `apps/docs` | fumadocs. `credits.mdx` and `gifts.mdx` are real; `index.mdx` and `test.mdx` are template leftovers. | **Scaffold** |
| **ui** | `packages/ui` | About 38 shadcn (Base UI) components for web and admin. Mobile never imports it. | Live (admin) |
| **config** | `packages/config` | `tsconfig.base.json` only. | Live |

The workspace migration plan (`docs/plan/workspace-migration-plan.md`) tracks the phases.
- **Done:** 1–3, 4a, 4b, 4d and 4f.
- **Deferred:** 4c (web) and 4e (desktop).
- **In review:** 5 (deeper refactors).

---

## 4. Feature inventory

Legend for **Gate**:
- **Free:** open to everyone.
- **Plus:** needs the `xolace-plus` entitlement.
- **Credits:** spends **credits**.
- **Adult:** needs a declared age of 18 or over.
- **Env / Flag:** an environment switch or a PostHog flag.

| # | Feature | Area | Gate | Status | Backend core | Mobile entry |
|---|---|---|---|---|---|---|
| 1 | Sign in and account bootstrap | Platform | — | Live | `users.ts`, `lib/auth.ts`, `auth.config.ts` | `(first-run)`, `features/first-run` |
| 2 | Root gate (first-run / intake / protected / can't-reach) | Platform | — | Live | `users.getFullContext` | `features/navigation/root-gate.ts` |
| 3 | Intake v2 ("What's been sitting with you lately?") | Core loop | Free | Live | `ai/intake/read.ts`, `intake/v2.ts` | `(intake)/flux.tsx`, `features/intake/v2` |
| 4 | Deferred intake (acquisition source) | Core loop | Free | Partly wired | `intake/deferred.ts` | `features/today/finding` |
| 5 | Today (home hub) | Core loop | Free | Live | many reads | `(tabs)/today`, `features/today` |
| 6 | Reflect session and mirror | Core loop | Free (Plus tone, voice, limits) | Live | `sessions.ts`, `ai/process.ts`, `ai/clarify.ts` | `reflect.tsx`, `features/reflect` |
| 7 | Safeguard and escalation | Safety | Always on | Live | `ai/safeguard.ts`, `escalation/*` | `features/reflect/care`, `features/care/help` |
| 8 | Crisis resources | Safety | Always on | Live | `lib/crisisResources.ts` (static) | `crisis-resources/`, `(cant-reach)/need-help` |
| 9 | Trusted bridge (draft a message to someone you trust) | Safety | Free / Plus quota | Live, reached only from Kindling | `ai/bridge.ts` | `trusted-bridge.tsx`, `features/care/bridge` |
| 10 | Sit with this (exercises) | Core loop | Free | Live | `exercises.ts`, `exercises/*`, `ai/slotFill.ts` | `sit-with-this.tsx`, `features/sit-with-this` |
| 11 | Peer reflections (anonymous pool) | Core loop | Free (Plus semantic match) | Live | `reflections.ts`, `reflectionsRag.ts`, `jobs/reflection*` | `peer-reflections.tsx`, `features/peer-reflection` |
| 12 | Weekly cohort card | Core loop | Free | Live | `cohort.ts`, `jobs/cohortCounts.ts` | Today campfire module |
| 13 | Session end (mood, share, next cards) | Core loop | Free | Live | `sessions.recordPostSessionFeedback` | `session-end.tsx`, `features/session-end` |
| 14 | Voice vent ("say it and let it burn") | Side loop | Free (cap 2 min) / Plus (8) | Live | `vent.ts`, `ai/ventAcknowledge.ts` | `voice-vent.tsx`, `features/vent` |
| 15 | Plus dictation | Core loop | Plus | Live | `dictation/plus.ts` | `features/reflect/write/dictation` |
| 16 | Talk (live voice with the companion) | Voice | Credits (120 to start) | Live | `talk/*`, `ai/talk/*` | `talk.tsx`, `features/talk` |
| 17 | Talk demo (intake taste of Talk) | Monetization | Once per person | Live, isolated | `talkDemo/demo.ts`, `ai/talkDemo` | `features/plus/first-look/talk-demo` |
| 18 | Memory: episodes, memory items, memory profile | Memory | Free (signatures Plus) | Live | `memory/*`, `episodicMemory.ts` | — (feeds AI) |
| 19 | What Xolace remembers (confirm, correct, forget) | Memory | Free | Live ("provisional") | `memory/remember.ts`, `memory/forget.ts` | `remember.tsx`, `features/remember` |
| 20 | Personal memory toggle and purge | Memory / privacy | Free | Live | `memory/purge.ts` | `settings/data.tsx` |
| 21 | Reflection Agent (light pass and consolidation) | Memory | Free light / Plus insights | Live | `ai/reflectionAgent/*` | — |
| 22 | Compounding, steadiness, stretches | Insights | Free view / Plus detail | Live | `compounding/*` | `you/steadiness.tsx` |
| 23 | Steadiness insights and emotional signatures | Insights | Plus | Live | `compounding/insight*`, `memory/signatures.ts` | `features/you/steadiness` |
| 24 | Follow-ups (check-in cards, anchors, nudges) | Return loop | Free | Live | `followUps.ts`, `followUps/*` | `check-in.tsx`, `features/coming-back` |
| 25 | Next step and What helped? (tools, outcome events) | Return loop | Free | Live | `followUps/nextStep.ts`, `whatHelped.ts`, `memory/tools.ts` | `features/coming-back` |
| 26 | Event check-ins (upcoming events, anticipated moments) | Return loop | Free (names Plus) | Live | `memory/checkIns.ts` | push and Telegram only |
| 27 | Gentle return and pattern nudge | Return loop | Free | Live | `jobs/notificationTriggers.ts`, `ai/generateNotification.ts` | push tap → home banner |
| 28 | Daily quotes (curated; personal with Plus) | Return loop | Free / Plus | Live | `dailyQuotes*`, `jobs/quotesGenerator.ts`, `ai/quotes*` | `quotes/`, Today, widget |
| 29 | Outreach layer (router, channels, deliveries) | Platform | — | Live (push) | `outreach/*` | — |
| 30 | Telegram channel | Outreach | Admin kill switch (off by default) | Dark | `outreach/telegram/*`, `ai/telegram/*` | `features/reach-me-on` |
| 31 | Email channel (welcome only) | Outreach | Admin kill switch (off), test mode | Dark | `outreach/email/*` | — |
| 32 | "Reach me on…" settings | Outreach | PostHog flag `reach-me-on` | Flagged | `outreach/reachMe.ts` | `settings/reach.tsx` |
| 33 | Push notifications and settings | Platform | — | Live | `notifications.ts`, `lib/pushNotifications.ts` | `settings/notifications.tsx` |
| 34 | Letters (anonymous encouragement to strangers) | Between users | Adult, at least one session | Live | `letters/*` | `letters/`, Connect card, session-end tile |
| 35 | Xolacer directory and 1:1 chat | Between users | Env `XOLACER_CHAT_ENABLED`, Adult | Live | `xolacerChat.ts`, `integrations/stream.ts` | `(tabs)/connect`, `chat/[id]` |
| 36 | Xolace channel (staff broadcast) | Between users | In practice the same switch as #35 | Live | `xolaceChannelNotifications.ts`, `streamSetup.ts` | `xolace-channel.tsx` |
| 37 | Lantern (Library reading) | Content | Free (narration full and transcript: Plus) | Live | `library/*` | `(tabs)/explore/library`, `library/[slug]` |
| 38 | Explore and Browse (audio catalogue, shelves, search) | Content | Browse free; **playback Plus** | Live | `browse/*`, `library/search.ts` | `(tabs)/explore` |
| 39 | Player and mini-player | Content | Plus (tracks) | Live | `paths.getBoundAudioTrack`, `audio/*` | `player.tsx`, `features/player` |
| 40 | Kindling (post-session twigs) | Content | Plus | Live | `paths.ts`, `paths/settingUp.ts`, `ai/paths/*` | `kindling/`, Today card |
| 41 | Pieces (AI music, the Make tab) | Create | Credits | Live | `pieces/*`, `ai/pieces/*` | `(tabs)/make`, `pieces/*` |
| 42 | Credits (allotment, packs, activity) | Money | — | Live | `credits/*` | `settings/plus-credits.tsx`, `more-talk-time.tsx` |
| 43 | Plus subscription and paywall | Money | — | Live | `premium.ts`, `revenuecat.ts`, `lib/premium.ts` | `upgrade.tsx`, `features/plus`, `features/purchases` |
| 44 | Proactive Plus offer and compounding upsell | Money | Free users only | Live | `plusOffers.ts`, `compounding/upsell.ts` | session-end, steadiness |
| 45 | Gifts (credits or a Plus month, bought for someone) | Money | Gift offer: Adult only | Live | `gifts/*` | `settings/gifts.tsx`, `gift/[code].tsx` |
| 46 | Streaks, freezes, savers, revive | Showing up | Free | Live | `streaks/*` | You, Today rekindle |
| 47 | Achievements, badges, sparks | Showing up | Free | Live | `achievements/*` | `achievements/`, arrivals host |
| 48 | Widgets (headline and quick action) | Showing up | Free (personal quote Plus) | Live | `widgets/snapshot.ts` | `features/widgets`, native `widget-info` |
| 49 | Coming back (return pill, welcome back) | Return loop | Free | Live | `followUps/waiting.ts`, `streaks/state.ts` | `features/coming-back`, `welcome-back.tsx` |
| 50 | Monthly events (awareness prompts) | Content | Free | Live | `monthlyEvents/*` | coming-back greeting, Today |
| 51 | Moments (session history) | You | Free (30-day window) / Plus | Live | `sessions.listForTimeline` | `moments/`, `features/you/moments` |
| 52 | You tab (insights, follow-ups, profile) | You | Free | Live | `profile.ts`, `profile/*` | `(tabs)/you`, `features/you` |
| 53 | Avatars | You | Free | Live | `avatars.ts` | `avatar.tsx` |
| 54 | Product feedback (problem, idea, concern) | Support | Rate-limited | Live | `productFeedback*.ts` | `feedback.tsx`, shake to report |
| 55 | App rating prompt | Support | — | Live | (only Tell us calls Convex) | `ratings/*` |
| 56 | Age gate (date of birth) | Platform | Letters and chat | Live | `age/*` | `age-gate.tsx` |
| 57 | Consent records | Platform | — | Live | `consent.ts` | `lib/consent` |
| 58 | Data retention, wipe, account deletion | Privacy | — | Live | `jobs/*`, `privacy/*` | `settings/data.tsx`, `settings/delete.tsx` |
| 59 | Offline banner and can't-reach hold | Platform | — | Live | — | `features/offline-banner`, `(cant-reach)` |
| 60 | OTA and store update prompt | Platform | — | Live | — | `features/app-update`, `update.tsx` |
| 61 | Presence | Platform | — | Live | `presence.ts` | `providers/app-presence.tsx` |
| 62 | Admin console | Internal | Admin role | Live | `admin/*` | `apps/admin` |

---

## 5. The master flow

### 5.1 The lifecycle in stages

```mermaid
flowchart TD
    A["0 · Acquire<br/>store install, gift link,<br/>Lantern share link"] --> B
    B["1 · Sign in<br/>Apple / Google via Clerk<br/>users.getOrCreate"] --> C
    C{"Root gate"}
    C -->|"no Xolace,<br/>still loading"| CR["Can't-reach hold<br/>+ bundled crisis lines"]
    C -->|"not onboarded"| D
    C -->|"onboarded"| E
    D["2 · Intake v2<br/>one answer → AI reader<br/>→ chips / safety → name<br/>→ Xolace+ first look"] --> E

    E["3 · Today (hub)"]
    E -->|"reflect card"| F
    E -->|"Talk door"| T["Talk<br/>(credits)"]
    E -->|"Vent door"| V["Voice vent<br/>(nothing stored)"]
    E -->|"Sit door"| S0["Three breaths<br/>(standalone)"]
    E -->|"help"| H["Crisis resources"]
    E -->|"modules"| MOD["Quote · Kindling · rail ·<br/>moments · campfire · cohort"]

    F["4 · Reflect<br/>write / feeling words / dictate"] --> G
    T -->|"talk ends:<br/>person's lines"| G
    G["5 · Mirror pipeline<br/>moderation + classifier + recall<br/>→ safeguard → articulator"] --> G2
    G2{"Safeguard level"}
    G2 -->|"elevated / crisis"| ESC["Inline care card<br/>+ escalation event"]
    G2 --> MI
    ESC --> MI
    MI["6 · Mirror<br/>Not quite / Say more ↺<br/>That's it ✓"] --> P
    P{"7 · Where to from here?"}
    P -->|"solo"| SIT["Sit with this"]
    P -->|"peers"| PEER["Peer reflections"]
    P -->|"exit"| HEARD["Heard."]
    SIT --> FIN
    PEER --> FIN
    HEARD --> FIN
    FIN["8 · Completion tail (server)<br/>streak · achievements · compounding ·<br/>profile stats · Reflection Agent ·<br/>Kindling · follow-up"] --> END
    END["9 · Session end<br/>mood · share line · next cards"]

    END -->|"next cards"| NX["Kindling · Xolacer · letters ·<br/>steadiness unlock · Plus offer"]
    END --> E

    G -. "async" .-> MEM["10 · Memory<br/>Understanding → episode →<br/>memory items → memory profile"]
    FIN -. "async" .-> FU["11 · Follow-up card<br/>durable nudge workflow"]
    MEM -. "events, tools" .-> FU
    MEM -. "upcoming events" .-> EVC["Event check-ins"]
    FU --> OUT["12 · Outreach<br/>push · Telegram · email"]
    EVC --> OUT
    QT["Daily quote<br/>(nightly, Plus personal)"] --> OUT
    OUT -->|"tap / answer"| RET["13 · Return<br/>check-in · welcome back ·<br/>return pill · widget"]
    RET --> E
    MEM -. "memory profile in every<br/>mirror, Talk, Telegram turn" .-> G
```

### 5.2 The stages in words

| Stage | What happens | Hands off to |
|---|---|---|
| **0 Acquire** | Store install, a gift link (`xolaceinc.com/gift/<code>`) or a Lantern share link (`/lantern/<slug>`). The website is outside this repo and calls the gift lookup and Lantern preview HTTP routes. | Sign in |
| **1 Sign in** | Clerk SSO, then `users.getOrCreate` creates the user, emotional profile, preferences and 3 consent records. It also awards the `joined` achievement, schedules joining the Stream Xolace channel and schedules the **welcome** outreach (+30 min). | Root gate |
| **2 Intake** | A one-time founder letter, then a single free-text or voice answer. `ai/intake/read.firstAnswer` (Haiku) turns it into chips or routes to the safety step; **nothing it reads is stored**. Then the name, then the Xolace+ first look (with the Talk demo). `intake/v2.complete` flips `onboardingComplete`. | Today; intake signals (`disclosureStyle`, `emotionAwareness`) feed **session one only** |
| **3 Today** | The hub. A hero reflect card mirrors the live session state. Doors to Talk, Vent and Sit. Modules: quote, Kindling, the new-audio rail, moments, the campfire (camper count, % lighter), the weekly cohort card, the deferred-intake card, rekindle (revive), late-night care. | Reflect, Talk, Vent, Sit, Kindling, quotes, Explore |
| **4–7 Reflect** | `sessions.initiate` → `submitInput` → `ai/process.generateMirror`. The user refines (up to the refinement cap), confirms, then picks solo, peers or exit. | Sit with this, peer reflections, Heard |
| **8 Completion** | `finalizeCompletion` is the single "reflective work is done" point and schedules everything downstream (§6.6). | Memory, compounding, follow-up, Kindling, achievements |
| **9 Session end** | Mood slider, then (if the session has a **distilled** line) the share card, which makes the user a **contributor**. Next cards. | Peer reflection pool, Kindling, Xolacer, letters, Plus offer |
| **10 Memory** | Runs in the background from the mirror onward (§6.9). | Every later mirror, Talk, Telegram reply, follow-up, quote, check-in |
| **11 Follow-up** | Sessions that end unresolved get a **follow-up** card with a durable nudge and expiry workflow (§6.11). | Outreach nudges; the check-in screen |
| **12 Outreach** | Everything Xolace sends on its own goes through one router (`outreach/enqueue.ts`): nudges, gentle returns, pattern nudges, event check-ins, daily quotes, achievements, domain unlocks, Kindling ready, milestones, the welcome. | Push (live); Telegram and email (dark) |
| **13 Return** | A push tap, Telegram button, widget or return pill brings the user to a check-in or back to Today. | Today (the loop restarts) |

---

## 6. Feature deep dives

### 6.1 Identity, root gate and intake

**Auth.**
- `BE/auth.config.ts` accepts two token kinds from the Clerk issuer:
  - Clerk session JWTs (`aud: convex`, carrying a `role` claim), used by mobile, web and admin;
  - OAuth ID tokens, used by the CLI and desktop. These carry **no role**, so admin functions reject them.
- Both resolve to the same `tokenIdentifier`.
- **There is no Clerk webhook.**
  - Users are created when the client calls `users.getOrCreate` after sign-in.
  - Clerk is only called *outbound*, from `BE/integrations/clerk.ts`, to delete a user and to read the primary email at send time (ADR 0004: email addresses stay in Clerk).

**Mobile provider stack** (`M/providers/root-provider.tsx`, outer to inner):
1. Gesture handler, keyboard, theme, session mode
2. PostHog
3. `ConvexClientProvider`, which nests Clerk, then `ConvexProviderWithClerk`, then the auth-sync guard, then the account bootstrap boundary
4. HeroUI
5. RevenueCat

Resilience pieces:
- Clerk remounts after an offline launch (`clerk-load-retry.tsx`).
- A Clerk/Convex auth desync forces re-auths, then signs out (`auth-sync-guard.tsx`).
- Bootstrap errors retry with backoff (`account-bootstrap-boundary.tsx`).

**Root gate** (`M/features/navigation/root-gate.ts`, a pure tested function) opens exactly one route group, checked in this order:

```mermaid
flowchart TD
    S([App opens]) --> R1{"Reading crisis help<br/>from can't-reach?"}
    R1 -->|yes| CR["(cant-reach)"]
    R1 -->|no| R2{"Seat held during<br/>sign-in?"}
    R2 -->|yes, not yet onboarded| FR["(first-run)"]
    R2 -->|no| R3{"Auth loading?"}
    R3 -->|yes| L1{"Can reach Xolace?"}
    L1 -->|no| CR
    L1 -->|yes| LD["loading (launch cover)"]
    R3 -->|no| R4{"Signed in?"}
    R4 -->|no| FR
    R4 -->|yes| R5{"onboardingComplete?"}
    R5 -->|unknown| L1
    R5 -->|false| IN["(intake)"]
    R5 -->|true| PR["(protected) → /today"]
```

**Intake v2.**

| | |
|---|---|
| Mobile | `M/app/(intake)/index.tsx` (founder letter) → `flux.tsx` → `IntakeV2Flow` |
| State machine | `ask → listen \| type → interpret → followUp? → heard → name → safety? → plus → done` |
| Reading the answer | `BE/ai/intake/read.ts`. A phrase floor, then OpenAI moderation and the Haiku classifier race with an 8 s deadline; then the Haiku reader. The client times out at 12 s and falls back to a pick-list. |
| Finishing | `BE/intake/v2.ts` `complete` writes `intake_responses`, `preferences.displayName` and `onboardingComplete = true` in one transaction (`intake/save.ts` `finishOnboarding`) |
| What reaches a prompt | Only `disclosureStyle` and `emotionAwareness` (`ai/intakeSignals.ts`), and only for the **first session** (`ai/context.ts`, `talk/remember.ts`) |
| What doesn't | `intent` and `weighingOn` are stored and sent to analytics, but reach no prompt |
| Deferred intake | `intake/deferred.ts` serves `acquisitionSource`, `copingStyle` and `supportFrequency`. Only `acquisitionSource` is asked (Today's day-3 "finding" card); the other two have no screen. |
| Age | Not part of intake any more. It is declared on demand by the age gate (§6.22) when letters or chat need it. |
| Legacy | `BE/intake.ts` `complete` (v1) shrinks until no supported build calls it |

**Sign-in flow** (`M/features/first-run/sign-in-flow.ts`):
1. Sign out any stale session.
2. Apple or Google SSO.
3. Hold the "seat" for 8 s, so the gate doesn't flash.
4. `setActive`.
5. `getOrCreate`.
6. Settled.

E2E builds have `M/app/e2e-sign-in.tsx` (Clerk test email with code `424242`, plus an optional `testing.reset.resetMe`).

---

### 6.2 Today: the hub

Today (`M/features/today`) is where every loop starts and ends. Most of the app's features have a visible foothold here:

| Today element | Calls | Leads to |
|---|---|---|
| Hero reflect card | `sessions.getActive` → `cardMode` (waiting, ready, next, failed, idle) | `/reflect` (resumes the active session) |
| Doors | — | `/talk`, `/voice-vent`, `/sit-with-this?from=today` |
| Month prompt | `monthlyEvents.prompt.getCarried` | Seeds the reflect prompt |
| Campfire | `intake.campfireStats` (campers = `reflectionRank` count; % lighter of the last 250 sessions) | — |
| Cohort card | `cohort.getWeeklyCohortCard` (materialized weekly) | — |
| Kindling card | `paths.getActive`, `getLatest`, `settingUp.get` | `/kindling` |
| Daily quote | `dailyQuotes.getToday` | `/quotes` |
| New-audio rail | `browse.hub.getNewShelf` | Player (Plus) |
| Moments | `sessions.listForTimeline` | `/moments/session/[id]` |
| Finding card | `intake.deferred.missing` / `record` | — |
| Rekindle | `streaks.revive.revive` | — |
| Late-night care | — | `/crisis-resources` |
| Return pill and coming-back host | `followUps.waiting.*`, `streaks.state.settle` | `/check-in`, `/welcome-back` |

---

### 6.3 Reflect and the mirror pipeline

**Session state machine** (`sessions.state`):

```mermaid
stateDiagram-v2
    [*] --> initiated: sessions.initiate
    initiated --> processing: submitInput
    processing --> mirror_delivered: deliverMirror
    processing --> error: failSession
    error --> processing: retrySession
    mirror_delivered --> processing: sessionTurns.submitFeedback<br/>(Not quite / Say more)
    mirror_delivered --> confirmed: confirmMirror
    confirmed --> path_selected: selectPath(solo|peers)
    confirmed --> completed: completeSession (exit)
    path_selected --> path_in_progress: startPath
    path_in_progress --> completed: completePath
    initiated --> abandoned: abandon / cron 30 min
    processing --> abandoned: cron
    mirror_delivered --> abandoned: cron
    confirmed --> abandoned: cron
    path_selected --> completed: cron (stranded)
    path_in_progress --> completed: cron (stranded)
    completed --> [*]
    abandoned --> [*]
```

Notes on the state machine:
- `input_received` is in the schema but nothing writes it.
- A Talk session (`entryType: "talk"`) is created by `talk.live.start`, never by `initiate`.

**Mirror generation** (`BE/ai/process.ts` `generateMirror`, scheduled by `submitInput`):

```mermaid
sequenceDiagram
    autonumber
    participant App as Mobile (reflect)
    participant S as sessions.ts
    participant P as ai/process.generateMirror
    participant Ctx as ai/context (memory gate)
    participant M as OpenAI moderation
    participant C as Haiku classifier
    participant R as Recall (RAG)
    participant SG as safeguard.ts (rules)
    participant A as Sonnet articulator
    participant Down as Scheduled downstream

    App->>S: initiate(entryType)
    App->>S: submitInput(rawInput, textures)
    S->>P: scheduler.runAfter(0)
    P->>Ctx: buildSessionContext(reader "mirror")
    Note over Ctx: memory profile (≤800 tok), 5 Understandings,<br/>recent mirrors, intake signals (session 1)
    P->>P: rate limit aiMirrorRequest · resolve tone
    par in parallel
        P->>M: moderate (cached 48 h)
        P->>C: classify (cached 7 d)
        P->>R: embed → recall episodes/items/tools<br/>+ search exercises
    end
    P->>SG: evaluateSafeguard → none/gentle/elevated/crisis
    alt shouldReject
        P->>S: failSession(rejected)
    end
    P->>P: keep corrections · decideMirrorOutcome<br/>(claim strength, exercise, follow-up flag)
    P->>A: articulate (≤300 tokens)
    P->>S: deliverMirror (state mirror_delivered)
    App-->>S: polls getActive → shows mirror
    P->>Down: TTS (eleven_v3) · Understanding store ·<br/>exercise match + slot fill · distiller ·<br/>episode ingest (+30 s) · memory item extraction ·<br/>escalation event · letters pool refresh
```

| Step | Detail |
|---|---|
| Context | One transaction through the **memory gate**: memory profile (corrected facts first; "coming up" and "around now" blocks), 5 recent Understandings, mirrors only if recitable, intake signals on session one |
| Classifier | Haiku 5.5. Gives emotion, granular label, intensity, themes, the user's words, support need |
| Recall | Three lanes (episodes, memory items, tools) fused by rank, scored, variety kept. Never returns a crisis session's words. Nothing when personal memory is off. |
| Safeguard | Pure rules over moderation, the classifier and recent Understandings (§6.4) |
| Claim strength | Deterministic (`ai/routing.ts`): `reaching / holding / measured / confident`. "Reaching" when specificity is low and memory didn't connect. |
| Articulator | Sonnet 5.5, ≤300 tokens. Inputs: tone (`witnessed` is Plus), claim strength, corrections, recall, memory profile, space name, Plus audio tags. Falls back to a fixed line on failure. |
| Refinement | `sessionTurns.submitFeedback` → `ai/clarify.handleClarification` re-runs moderation, classifier, safeguard and recall on the *accumulated* input, then re-articulates |
| Confirm feedback ("Loop #3") | `confirmMirror` → `episodicMemory.applyMemoryFeedback` moves the importance of the episodes that informed the mirror (+0.1 confirmed, −0.15 gave up) and re-embeds them |
| Mirror audio | ElevenLabs `eleven_v3`, stored in Convex `_storage`. The Plus custom voice, else the tone voice. |

The **Understanding** (the `emotional_metadata` row; `BE/understanding.ts` is the front door) is written once per session. `understanding.ts` states the "constitution rule": no feature may call an LLM again to re-derive what the Understanding already holds. Readers:
- the episode metadata line;
- compounding readings;
- follow-up start;
- the quote distiller;
- the letters pool;
- the Xolacer suggestion;
- Lantern and Explore "For you";
- profile stats;
- the Reflection Agent.

---

### 6.4 Safety and escalation

Safety runs at every place the user's words enter the system. The pieces are shared, but they are **not** one engine:

```mermaid
flowchart LR
    subgraph Inputs
        I1[Reflect / Say more]
        I2[Talk turns]
        I3[Intake answer]
        I4[Letter text]
        I5[Telegram free text]
        I6[Piece words]
        I7[Voice vent]
        I8[Xolacer chat msg]
        I9[Explore search query]
    end
    PF["Phrase floor<br/>talk/safety.phrasePeak"]
    MOD["OpenAI moderation"]
    CLS["Haiku classifier"]
    SG["safeguard.ts<br/>evaluateSafeguard (rules)"]
    CWS["intake checkWordsSafety"]
    VK["vent CRISIS_KEYWORDS<br/>+ self-harm score ≥ .35"]
    CHM["ai/chat/moderate<br/>(Haiku)"]
    CT["library/crisisTerms<br/>whole-word list"]
    ESC[("escalation_events<br/>(outlives session)")]
    CARE["Care card<br/>(safeguard.ts resourcesFor, per country)"]
    HELP["/crisis-resources<br/>lib/crisisResources.ts per country"]
    HOLD["Outreach 72 h hold"]
    FU["Acute / elevated<br/>follow-up"]

    I1 --> MOD & CLS --> SG
    I2 --> PF --> SG
    I2 --> MOD
    I3 --> CWS
    I4 --> CWS
    I5 --> CWS
    I6 --> MOD & CLS
    CWS --> PF & MOD & CLS
    I7 --> VK
    I8 --> CHM
    I9 --> CT --> HELP
    SG -->|elevated/crisis| ESC
    I4 -->|risk| ESC
    I5 -->|crisis| ESC
    I6 -->|crisis, 1/day| ESC
    SG --> CARE
    ESC --> HOLD
    ESC --> FU
    CARE --> HELP
    CHM -->|elevated/crisis:<br/>system card in channel| HELP
```

| Piece | File | Notes |
|---|---|---|
| Safeguard engine | `BE/ai/safeguard.ts` | Pure rules. Levels: `none / gentle / elevated / crisis`. Has a survivor-narrative carve-out on rejection. `keepsWordsPrivate` (crisis, or a Talk at elevated) drives memory and distiller privacy. |
| Escalation events | `BE/escalation/events.ts`, `response.ts` | One per session. Evidence is categories only, never words. Exempt from the session cascade (a safety-audit tombstone). Sources: session, talk, letter, telegram, piece. |
| Care card | `M/features/reflect/care/*` | Inline in the mirror. Engage or dismiss is recorded (`recordUserResponse`). |
| Crisis resources | `BE/lib/crisisResources.ts` (static, per country; `LAST_UPDATED 2026-05-19`) | Imported straight into mobile, so it works offline. It is a "held route", so a push tap never pulls the user out. |
| Talk safety | `BE/talk/safety.ts`, `safetyScript.ts` | A live phrase floor plus a moderation race. At crisis it speaks the fixed `CRISIS_LINE` verbatim (marked `REVIEW(#581)`: a draft awaiting human review). |
| Downstream effects | — | Escalation forces a follow-up (acute tier), holds all outreach for 72 h, keeps Xolacer suggestions and letters matching away, biases exercises to grounding, suppresses Plus and gift offers (`lib/offerSafeguard.ts`), and keeps crisis words out of memory forever. |
| Trusted bridge | `BE/ai/bridge.ts` (Sonnet) | Drafts a message to someone you trust. **Reachable only from a Kindling twig**, not from the care card. |

---

### 6.5 Paths after the mirror

| Path | Mobile | Backend | Notes |
|---|---|---|---|
| **solo: Sit with this** | `sit-with-this.tsx`, swap sheet | `exercises.getForSession` (latest swap, else `matchedExerciseId`, forced to grounding if flagged), `recordSwap`, `completeStandalone` | 10 exercise titles, 4 of them grounding. Slots (`{{user_phrase}}` etc.) are filled from the user's own words by `ai/slotFill.ts` (Haiku, kept only if verbatim). Also runs standalone ("Three breaths") from Today, widgets, letters, pieces, gifts and Kindling. |
| **peers: You're not alone** | `peer-reflections.tsx`, `report-reflection.tsx` | `reflections.matchForSession` (Plus: semantic matches precomputed at `selectPath`; then a tag cascade, intensity ±3, never your own), `toggleResonance`, `reportReflection` (auto-flag at 3 reports) | Up to 4 cards. The pool is the `reflections` table plus the RAG `reflection-pool`. |
| **exit: I just needed to say it** | reflect "heard" stage | `completeSession` | "Heard." plus the streak |

**How a line gets into the peer reflection pool:**

```mermaid
flowchart LR
    MIR["Mirror delivered"] -->|"not crisis,<br/>not elevated Talk"| DIS["reflectionDistiller<br/>(Haiku) → sessions.distilledText<br/>(may be NULL = not poolable)"]
    DIS --> SE["Session end shows share card<br/>only if distilledText exists"]
    SE -->|"user opts in"| AN["reflectionAnonymizer<br/>isPoolable check"]
    AN --> CON["reflections.contribute<br/>authorTag = HMAC (ADR 0002)<br/>addedAt day-rounded + jitter"]
    CON --> RAGP[("reflection-pool")]
    FUA["Follow-up What helped?<br/>(with consent)"] --> FS["jobs/followUpShare<br/>moderate → distil"] --> CON
    RAGP --> MATCH["Other users'<br/>peers path"]
```

---

### 6.6 Completion tail and session end

`finalizeCompletion` (`BE/sessions.ts`) is the single "reflective work is done" point. It is called by `completePath`, `completeSession`, Talk's "Just end" and the abandonment cron's stranded reconciliation.

```mermaid
flowchart TD
    FC["finalizeCompletion"] --> ST["recordActivity('reflect')<br/>→ streak, showed up, rungs"]
    FC --> AW["awardAchievement<br/>first-talk · sat-with-it · first-exercise"]
    FC --> CE["compounding.stretches.evaluate<br/>(may start a follow-up, Plus)"]
    FC --> PS["jobs.profileStats.updateAfterSession<br/>(+ outreach attribution)"]
    FC --> RA["reflectionAgent.trigger.onSessionComplete<br/>light pass / consolidation"]
    FC --> KQ["paths/settingUp.queueKindling<br/>(Plus, supportNeed light|active)"]
    FC --> FF["finalizeFollowUp<br/>computeRequiresFollowUp →<br/>followUps.startFollowUpWorkflow"]
```

**Session end** (`M/features/session-end`):
- **Moment one**: the mood slider → `recordPostSessionFeedback({postSessionMood, moodPosition})`. A mood is a **reading** and re-runs compounding.
- **Moment two**: the share card (only with a distilled line) and the next cards.
  - `use-next-step.ts` chooses among Kindling, a Xolacer suggestion (`ai/xolacers/suggest`), a letters tile (while the global `invite` flag is on), a steadiness unlock, the compounding upsell and the proactive Plus or gift offer.
  - Offers are safeguard-aware: none after a flagged session.
- "Mood heavier" opens `/session-follow-up`. This is **feedback on a reflection** (the `feedback` table), *not* a follow-up card, despite the name.

---

### 6.7 Voice vent and dictation

- **Voice vent** (`BE/vent.ts` `processVentAudio`, `M/features/vent`). Record, then the words burn as particles, then a short spoken acknowledgement.
  - Pipeline: Scribe v2 STT → crisis keyword list (confirmed by a self-harm moderation score ≥ 0.35; it fails safe) → a Haiku acknowledgement with the memory profile (reader `ventAcknowledge`) → `eleven_v3` TTS. The audio is deleted after 1 h.
  - **No session row, no transcript kept, no escalation row, no follow-up.** The only writes are the daily cap and a `vent` streak activity.
  - It is a deliberate **side loop**: nothing enters the mirror, memory items or the pool.
- **Plus dictation** (`BE/dictation/plus.ts`): ElevenLabs Scribe for Plus users, with a daily cap (default 30 min). Free users and capped Plus users fall back to on-device speech. The text lands in the reflect box. Uploads are gated on voice-processing consent.

---

### 6.8 Talk (live voice)

A talk is up to 15 minutes of spoken conversation with the companion, which is named after the user's space name (fallback "Flux"). **A talk is a session** (`entryType: "talk"`). When it ends, the person's lines run through the same mirror pipeline.

```mermaid
sequenceDiagram
    autonumber
    participant App as Mobile (features/talk)
    participant L as talk/live.start (action)
    participant Cr as credits (hold)
    participant EL as ElevenLabs agent
    participant LLM as /v1/chat/completions<br/>(Convex Custom LLM)
    participant Mem as talk/remember (memory gate)
    participant An as Anthropic (Haiku / Sonnet)
    participant WH as /webhooks/elevenlabs
    participant Mir as ai/process.generateMirror

    App->>L: start (or reopen = "Say more")
    L->>Cr: reserveTalk: hold min(15 min, balance)<br/>(< 120 credits → talk_time_used)
    L->>L: create session · preload memory · check-in carry
    L->>EL: get single-use WebRTC token
    L-->>App: token, talkKey, voice, firstMessage
    App->>EL: startSession (live audio)
    loop each turn
        EL->>LLM: chat.completions (Bearer TALK_LLM_SECRET)
        LLM->>LLM: phrase floor · moderation race (250 ms)
        LLM->>Mem: syncLines → recall for turn
        LLM->>An: stream reply (companion-v2 prompt)
        LLM-->>EL: OpenAI-style SSE (+ end_call at close)
    end
    EL->>WH: post-call webhook (HMAC)
    WH->>Cr: settle connected seconds, release the rest
    WH->>EL: DELETE their copy of the conversation
    App->>Mir: session.end → finalizeTalk → generateMirror
```

| Topic | Detail |
|---|---|
| Gate | **Credits**, not Plus, since #967: at least 120 credits to start. Plus affects only the fallback voice and the rate-limit bucket. Old builds check Plus on the device and hide Talk from free users, which is why `talk.time.left` still returns null off Plus. |
| The clock | Belongs to the server. The `talkKey` encodes the start time and ceiling. Cues: wrap-up, ends soon, silence check-in, goodbye. |
| Companion tools | `rename`, `set_person_name` and `slow_down`, all answered locally |
| Voices | `sage / wren / vesper / ash` (`lib/voices.ts`). The custom mirror voice is a Plus-only fallback. |
| Privacy | Nothing from ElevenLabs' transcript or analysis is stored; their copy is DELETEd. Crons sweep missed deletions and unsettled holds. |
| Feeds | The mirror pipeline, memory items (extracted from `talk_turns` in parts), corrections (via extraction), follow-ups (`checkInForTalk` carries a check-in in), achievements (`first-talk`) |
| After-talk checks | `talk/check.ts` flags a companion line that names a provider, or a crisis without the crisis line. For review only; `flagged` is a dashboard query with no UI. |
| Evals | `talk-gate.yml` (labelled PRs): about 36 scripted talks judged by Sonnet |

**Talk demo** (`BE/talkDemo`, `M/features/plus/first-look/talk-demo`) is **isolated**:
- Once per person, during intake's Xolace+ step.
- A Haiku reply plus `eleven_v3` TTS.
- No session, credits or memory.

---

### 6.9 Memory

Memory v2 (#1073) is owned in Convex (ADR 0011). Its pieces:
- **Understanding**: one per session.
- **Episode**: one per session, searchable.
- **Memory item**: one sentence each, with evidence.
- **Memory profile**: built only from items (ADR 0013).
- **Insights** and **emotional signatures**: cite the sessions they rest on.

```mermaid
flowchart TD
    SES["Session / Talk mirror<br/>(ai/process)"] --> UND[("emotional_metadata<br/>= Understanding")]
    SES -->|"+30 s"| EPI[("Episode in RAG<br/>namespace = profile<br/>key = sessionId")]
    SES --> Q["memory_item_queue"]
    Q -->|"Batch Worker 60 s debounce<br/>memoryWork pool"| EX["ai/memoryItems (Haiku)<br/>≤8 sessions per call"]
    EX --> POL["itemPolicy.admitItems<br/>no identifiers, addresses, full names,<br/>sensitive dates, do-not-record"]
    POL --> ITM[("memory_items<br/>fact · preference · person · tool ·<br/>upcoming_event · anticipated_moment<br/>stated|inferred · version chain")]
    ITM --> IRAG[("RAG item:{id}")]
    ITM --> PQ["memory_profile_queue"] -->|"cron 10 min"| MP["ai/memoryProfile (Haiku)"] --> PRO[("memory_profiles<br/>lines cite itemIds")]
    ITM --> CHK["planCheckIn → event_check_ins"]
    ITM --> RW["followUps/rewrite<br/>anchor a card on an item"]
    QR["Daily quote reply"] --> RREP[("RAG reply:{quoteId}")]
    COR["Correction in reflect<br/>(Haiku, 3 s cap)"] --> ITM
    REM["What Xolace remembers<br/>confirm · decline · correct · forget"] --> ITM
    FORG["forget → hide → 7-day undo →<br/>purge + rebuild episodes"] --> ITM
    FORG --> DNR[("memory_do_not_record")]

    subgraph GATE["memory/gate.ts — the only reader"]
        direction LR
        OPEN["openMemory / readForTurn<br/>(profile ≤ 800 tok)"]
        REC["recall<br/>episodes + items + tools, RRF"]
        DAY["readQuoteDay → day-shape"]
    end
    PRO --> OPEN
    EPI --> REC
    IRAG --> REC
    RREP -.->|"memoryProfileWriter only"| REC
    ITM --> DAY

    OPEN --> R1["mirror · clarify · talk ·<br/>telegram · ventAcknowledge"]
    OPEN --> R2["followUp (told-only)"]
    OPEN --> R3["dailyQuote · notification ·<br/>kindling · eventCheckIn"]
    OPEN --> R4["insights · memoryProfileWriter ·<br/>rememberScreen · admin (audited)"]
```

**Rules the gate enforces for every reader:**
- **Personal memory off:** no words come back; how sessions felt stays.
- **Crisis sessions** (and a Talk at elevated) never return their words.
- Nothing from before memory was last turned back on is recited.
- Writes are fenced by `personalMemoryGeneration`, so a writer that read before an off/on toggle is dropped.
- The `followUp` reader is **told-only**: no inferences, tools or anticipated moments.

| Capability | Files | Notes |
|---|---|---|
| Corrections | `memory/corrections.ts`, `ai/memoryCorrections.ts` | Facts, people and preferences only, never feelings. In Talk, corrections are kept by extraction, not a live call. Free users run it only on correction cues. |
| Tools and outcome events | `memory/tools.ts`, `memory/toolOutcomes.ts` | Follow-up answers move a tool's weight ("It helped" = lighter, "A little" = half). The "I'll do it" window is 7 days. |
| Event check-ins | `memory/checkIns.ts`, `eventAsked.ts` | Sent at 09:00 local on the day, plus a day-after for one-off events. Stand down if the user came back, or if a nudge already covers it. The event is named only for Plus, and never for loss, breakup, health or care. |
| Forget and do-not-record | `memory/forget.ts`, `doNotRecord.ts`, ADR 0012 | Durable `forgetWorkflow`. The do-not-record list survives memory-off; a wipe or deletion clears it. |
| Personal memory off | `memory/purge.ts` (from `preferences.ts`) | Drops derived memory, strips Understanding words, clears follow-up anchors, rebuilds episodes as metadata only |
| Cost ledger | `memory/costLedger.ts` | Integer nanodollars per feature. It only measures and never blocks. Admin page: `/credits/memory`. |
| Backfill | `memory/backfill.ts`, admin `/memory/backfill` | Ops only; never on deploy. |
| Eval | `memoryEval/*`, `memory-gate.yml` | Synthetic personas. Gated by `MEMORY_EVAL_ENABLED`. About $20 per gate run. |
| Legacy | `semanticProfiles.ts` | The prose profile from before v2. A user reads the new memory profile once `readsMemoryProfile` is true. |

---

### 6.10 Reflection Agent, compounding, steadiness and insights

**Reflection Agent** (`BE/ai/reflectionAgent`), triggered at completion:
1. **Light pass** (Haiku): updates the legacy `semantic_profiles.trajectory`. Skipped once the user has a memory profile.
2. **Consolidation** (a durable workflow): runs after at least 5 sessions since the last one, or after 7 days with at least 1 session. It is a Sonnet tool loop (≤12 iterations).
   - For memory-profile users it writes only **Plus** steadiness insights (`write_insight`) and **emotional signatures** (`write_signature`).
   - Free users get no model call.
3. **Calibration** (no model): the confirmation rate, mirror length and tones become the "what lands" text, which feeds the adaptive mirror tone.
4. `runOnUpgrade` fires when Plus activates.

Write tools `queue_follow_up` and `propose_notification` are designed but **not built**.

**Compounding** (`BE/compounding`). Every **reading** recomputes **steadiness** per life **domain**. A reading comes from:
- an Understanding's intensity;
- a post-session mood;
- a follow-up answer.

```mermaid
flowchart LR
    RD["Readings<br/>Understanding · mood · follow-up answer"] --> STD["steadiness<br/>decay-weighted mean, 90-day half-life"]
    STD --> DET{"Clearly below<br/>your usual?"}
    DET -->|yes| STR[("compounding_stretches")]
    STR -->|"Plus"| FUP["start follow-up (#522)"]
    STR -->|"free"| UPS["compounding upsell<br/>(app only, never pushed)"]
    STD -->|"domain leaves warming"| UNL["unlock beat at session end<br/>+ next-day missed push"]
    UNL --> ACH["understanding achievement rungs"]
    STD --> VIEW["You → Steadiness<br/>freeView / plusView"]
    INS["Steadiness insights (Plus)<br/>insightGate quality gate"] --> VIEW
```

**Profile and the You tab.**
- `profile.getSummary`: dominant tags, frequent words (through the gate), usage pattern, streak.
- `getMoodDelta`, `getReflectionRank` (percentile), `getWeekIntensity`, `profile/intensity.getUsualBand`.
- The You tab has two tabs:
  - **Insights**: steadiness, days, chips, patterns, rank, week, remember row, Plus row.
  - **Follow-ups**: the user's cards.

---

### 6.11 Follow-ups and check-ins

A **follow-up** is the check-in card for a session that ended unresolved. It lives from creation until it is answered, dismissed or expires.

**Where follow-ups start:**
- `finalizeFollowUp`, when `requiresFollowUp` (escalation, or the classifier flag);
- a compounding stretch (Plus);
- an abandoned escalated session (the "IRON rule").

```mermaid
stateDiagram-v2
    [*] --> pending: createAndStart<br/>(one active card per profile,<br/>weight-aware supersede)
    pending --> pending: sleep → nudge 1 → sleep → nudge 2
    pending --> ready: markReturn (user came back)
    ready --> shown: markShown
    shown --> answered: resolveCard (app / Telegram)
    shown --> expired: 3 days after first shown
    pending --> expired: expiry
    answered --> [*]
    expired --> [*]
    note right of pending
      Tier cadence (lib/followUpCadence.ts)
      acute: 45 min / 4 h / exp 48 h
      elevated: 12 h / 1 d / exp 7 d
      standard: 24 h / 3 d / exp 14 d
    end note
```

| Concept | How it works |
|---|---|
| Card text | Haiku (`ai/followUpCard.ts`), with the memory profile read as `followUp` (told-only). Acute cards read **no** memory. |
| Anchor | `followUps/rewrite.ts` re-anchors the card once memory items exist. Rungs: an upcoming **event** (asked *before* or *after* it, by the user's local day), then a **tool** they said helped, then a **told item**, else the **mirror**. A question is never anchored on Xolace's guesses. |
| Event-anchored nudge | One nudge at 10:00 the morning after, outside the quiet window. "It got moved" re-dates the event (`eventMove.ts`). |
| Answer | `followUps/resolve.resolveCardCore` (shared by app and Telegram) re-runs compounding, credits the tool (outcome event), marks the event asked, upserts `follow_up_responses`, and optionally shares the answer to the peer pool. |
| Next step | After a not-good answer: offer one of the user's own told tools (`nextStep.ts`), or "Talk it through", which carries the check-in into Talk. |
| What helped? | After a lighter answer: pick a tool or tell it in your own words (`whatHelped.ts` → `memory/checkInNote.ts`). |
| Public surfaces | `followUps/publicSurface.ts` (ADR 0005): no card text for acute, escalation-derived or compounding cards on widgets, the lock screen or Telegram |

**Mobile:** `/check-in` (`features/coming-back`) handles answer chips, the next step, What helped?, the move-day sheet and the Telegram offer card. The You → Follow-ups tab lists the cards.

---

### 6.12 Daily quotes

```mermaid
flowchart LR
    CR0["cron 00:00 UTC<br/>(prod only)"] --> GEN["jobs/quotesGenerator<br/>processUser"]
    CS["dailyQuotes.coldStart<br/>(app; how dev gets quotes)"] --> GEN
    GEN -->|"Plus"| DIS["ai/quotesDistiller (Haiku)<br/>3 Understandings · memory profile ·<br/>3 replies · day-shape"]
    GEN -->|"everyone"| CUR["curated pick<br/>quotes + quote_themes"]
    DIS --> DQ[("daily_quotes")]
    CUR --> DQ
    DQ --> TODAY["Today · /quotes · widget"]
    DQ --> PUSH["cron 15 min<br/>dailyQuotes/push.sweep<br/>backs off after 5 / pauses after 10 ignored"]
    PUSH --> OUT["outreach 'daily_quote'"]
    TODAY -->|"reply (moderated)"| REP["episodicMemory.ingestReply<br/>reply:{quoteId}"]
    REP -->|"memory profile writer only"| MEMP["memory profile"]
```

**Day-shape** (`memory/gate.readQuoteDay`) replaces the day's random angle in the prompt. It is built from upcoming events, anticipated moments and yesterday's follow-up answer, without ever naming why ("a day they've been building up to").

---

### 6.13 Outreach, channels and notifications

**Outreach vs notification** (glossary):
- **Outreach** is Xolace initiating a message outside the app. It goes through **one router** and has channels and deliveries.
- A **notification** relays something another person did (chat, letters, gifts) or a system event (a piece is ready).

```mermaid
flowchart TD
    subgraph Callers["Callers (intent)"]
        C1["followUps/nudge → nudge"]
        C2["generateNotification → gentle_return, pattern_nudge"]
        C3["memory/checkIns → event_check_in"]
        C4["achievements/push → achievement"]
        C5["compounding/unlocks → domain_unlock"]
        C6["ai/paths/notify → kindling_ready"]
        C7["dailyQuotes/push → daily_quote"]
        C8["profileStats → milestone"]
        C9["outreach/welcome → welcome"]
    end
    Callers --> ENQ["outreach/enqueue.ts — the only way in"]
    ENQ --> G1{"dedupe · account deleted ·<br/>escalation 72 h hold · dormancy 30 d ·<br/>per-intent toggle · rate bucket"}
    G1 -->|"suppressed"| SUP[("outreach row<br/>suppressedReason")]
    G1 --> PICK["pickChannel<br/>user's channelOrder ×<br/>admin channel config ×<br/>CHANNEL_INTENTS"]
    PICK --> QW["quiet window → sendAt"]
    QW --> DEL["deliver.ts → workpool per channel"]
    DEL --> PUSH["push adapter<br/>Expo · writes notification_log (ADR 0001)"]
    DEL --> TGM["Telegram adapter<br/>(off by default)"]
    DEL --> EML["email adapter, welcome only<br/>address read from Clerk at send<br/>(off by default, test mode)"]
    DEL -->|"failed / unreachable"| FB["fall back to next channel once"]
    PUSH --> ATT["attribution:<br/>session within 24 h"]
```

**Which push path honours what:**

| Path | Quiet window | Rate bucket | Escalation hold | `notification_log` |
|---|---|---|---|---|
| Outreach push | Yes (an acute nudge ignores it) | Yes | Yes | Yes |
| Chat and Xolace channel (`chatNotifications.send`) | No | No (2-min per-recipient suppression) | No | No |
| Letters and gifts (`featurePushGate`) | Yes (they reschedule) | No | No | No |
| Pieces | No | No | No | No |

**Telegram** (`BE/outreach/telegram`, `BE/ai/telegram`):
- **Linking:** a 15-minute deep-link token, with `telegram_outreach` consent.
- **What it delivers:** check-in messages with answer buttons, and the "What was this about?" reveal.
- **AI replies:** single-turn, on Talk's model and memory preload. Read-only; nothing is written back. Capped at 5/day free and 50/day Plus.
- **Crisis path:** country helplines plus the 72 h hold.
- **Bot setup:** `configureBot` is run by hand per deployment.

**Telegram adds a third intent** (`daily_quote` and `event_check_in`, beyond the spec's three). The channel table has drifted from the plan doc.

**Mobile:**
- `M/lib/use-notifications.ts` registers tokens. `notification-tap.ts` routes taps. `notification-suppression.ts` hides a foreground chat push.
- Settings → Notifications: gentle reminders, reach style (Warm / Direct / Quiet), quiet hours, daily quote, chat, letters, gifts, pieces, and Check-ins → "Reach me on…" (flagged).

---

### 6.14 Letters

A **letter** is a short anonymous note of encouragement from a **sender** to a stranger Xolace picks: the **recipient**, who opted in. The recipient can **acknowledge** it once, never reply. Spec: `docs/plan/letters.md`.

```mermaid
flowchart LR
    W["Write (40–500 chars)<br/>adult, ≥1 session"] --> CHK["letters/decide<br/>contact patterns · Haiku check ·<br/>soft crisis floor · checkWordsSafety"]
    CHK -->|"fixable"| W
    CHK -->|"risk"| ESC["escalation (source letter)<br/>+ late-risk crisis care"]
    CHK -->|"pass"| STORE[("letters")]
    UND["Understanding stored"] -->|"letters.pool.refresh"| POOL[("letter_profiles<br/>aim + band, fresh 14 d,<br/>no elevated/crisis/suppressed themes")]
    STORE --> SW["cron hourly sweep<br/>refresh · place · recheck · invite"]
    POOL --> SW
    SW -->|"skip quiet window,<br/>open acute cards"| PLACE["placed = received"]
    PLACE -->|"push 15 min–2 h later"| RCP["Recipient reads ·<br/>acknowledge · hide · report"]
    PLACE -->|"push now"| SND["Sender: received"]
    RCP -->|"acknowledged"| SND
    RCP -->|"report"| STRK["strikes: 2 in 90 d →<br/>silent 30-day pause"]
```

| Topic | Detail |
|---|---|
| Entry points | Connect tab card, session-end tile (while `letter_stats.invite` is on), Settings → Data, letters hub |
| Connects to | Understanding (the pool), safety, quiet window (from outreach), follow-ups (skips recipients with open acute cards), achievements (`first-letter`), widgets (an unopened letter is a headline), gift offer (`letter_sent` moment), age gate, consent (`letters_receive`) |
| Gap | `admin/letters.ts` (review queue, pause or lift a sender) has **no admin UI** |
| CI | `letters-gate.yml` runs the live eval on letter-path changes |

---

### 6.15 Xolacers, chat and the Xolace channel

**Xolacers** are **trained peer volunteers** ("ambassadors"), promoted by staff by hand (`admin/xolacers:promoteXolacer`, run with a deploy key). They are not therapists and not AI. "Xolacer", "seeker" and "Camper" are not glossary terms.

| Piece | Detail |
|---|---|
| Kill switch | `XOLACER_CHAT_ENABLED === "true"` (`BE/xolacerChat.ts:219`). Chat is **on** in production. The switch's value is a deployment setting, not code; a deployment without it set has chat off (`getStreamToken` throws and the mobile Stream provider reports unavailable). The code comment still says the feature "ships dark until the ambassador-consent + DPA review clears". |
| Directory | `xolacer_profiles`: display name, bio, photo, ≤3 non-clinical specialties, a rating shown only from 5 ratings, live presence |
| Chat | Stream Chat 1:1. Lifecycle `requested → open ⇄ resting → closed`. Requests expire in 48 h; an open chat with no message for 14 days rests. Seekers appear as a per-pair `Camper####`. Caps: a seeker holds 3 open and 2 pending; a Xolacer holds 8 open. |
| Suggestion | At session end: intensity ≥ 6, not elevated or crisis, theme → specialty, re-ranked by embedding (`ai/xolacers/suggest.ts`). **Stored nowhere.** |
| Moderation | Before delivery, Stream's contact-leak blocklist (flag only). After delivery, the `message.new` webhook runs a Haiku check: crisis posts a resources card in the channel; harassment, spam or contact details are flagged. `chat_moderation_events` is write-only (review happens in Stream's dashboard). |
| Xolace channel | One staff broadcast channel (`xolace-announcements`). Every user is added at signup. Its push fans out to **every profile**, through the chat path (no quiet window, no hold). Rides the same switch as chat. |
| Vision tension | Invariant 2 in `VISION.md` ("no public profiles… others appear only as anonymous echoes") conflicts with public Xolacer profiles and chat bubbles. Mitigations: pseudonymous seekers, staff-only profiles, no feed, the adult gate. **`VISION.md` is still a DRAFT; this needs a founders' decision.** |

---

### 6.16 Content: Lantern, Explore, audio, Kindling

```mermaid
flowchart LR
    subgraph Catalogue["Shared catalogue (never cascaded)"]
        LE[("library_entries<br/>explainer · advice · story")]
        HUB[("library_hubs<br/>entries + tracks")]
        AT[("audio_tracks<br/>support · music")]
        TOP[("topics")]
    end
    ADMIN["Admin console /<br/>imports workflows /<br/>ingest scripts"] -->|"library/write.ts<br/>ai/paths/audioTracks.ts"| Catalogue
    Catalogue -->|"embed"| IDX[("RAG: library ·<br/>track:{topic}")]
    LE --> LAN["Lantern<br/>home · hubs · reader"]
    AT --> EXP["Explore<br/>Continue · For you · For the hour ·<br/>Five minutes · New · search"]
    UND["Understanding<br/>(last 2–5, never risky)"] --> LAN
    UND --> EXP
    EXP -->|"play (Plus)"| PLY["Player<br/>paths.getBoundAudioTrack"]
    LAN -->|"Reflect on this"| REF["/reflect"]
    SESS["Completed session<br/>(Plus, supportNeed)"] --> KIN["Kindling generate<br/>(Haiku, 2–4 twigs)"]
    IDX -->|"bind read / track twigs"| KIN
    KIN --> TW["twigs: breathing · bridge · xolacer ·<br/>audio · music · read · try"]
    TW --> PLY
    TW --> LAN
    TW --> SIT["Sit with this"]
    TW --> BR["Trusted bridge"]
    TW --> XO["Xolacer profile"]
    TW -->|"loose music match"| MK["Make one for this → piece"]
    PLY --> STK["recordActivity('listen')<br/>streak + first-listen"]
    LAN --> STK2["finished → recordActivity('library')<br/>+ read ladder"]
```

| Feature | Key points |
|---|---|
| **Lantern** (Library) | Three kinds of entry, editorial hubs, credited sources. Reading is free. Narration is a 30-second preview free, full and with transcript for Plus. "For you" is a deterministic facet match on audiences plus recent Understandings (**no model call**). Publish gates: a story needs consent, an explainer needs a safety review. Unauthenticated `/lantern/preview` serves the external website. The `library` namespace keeps its name for shipped builds. |
| **Explore and Browse** | Browsing is open to all; **playback is Plus** (`trackIsPlus = () => true`). Everything is deterministic: tags, facets and Convex full-text search. "Don't use my sessions here" (`exploreUsesSessions = false`) is a privacy promise pinned by a test. Crisis-term searches show "Need someone now?" and are never stored. |
| **Player** | `paths.getBoundAudioTrack` is "the one read every player goes through" (requires Plus; signed R2 URLs). Listens count after 60 s; progress is kept for support tracks; waveforms come from server-measured peaks. The piece player shares the shell. |
| **Kindling** (`paths` table) | Plus-only. Generated in the background after a qualifying session, at most one a day. The AI bridge from a session to content and people. A free user's request waits for purchase (`pendingKindlingSessionId`). **The meaning index is only read by Kindling.** |
| **Imports and admin** | Staff edit in the admin or drop files. Comparing, then per-item durable workflows. Narration imports always reject (they need ffmpeg; script only). The search-index page must run per deployment, or Kindling binds on nothing. |

---

### 6.17 Pieces (the Make tab)

A **piece** is music Xolace makes for its **maker** (ElevenLabs Music `music_v2_5`). It is private, kept in its own table, with audio in R2 (ADR 0008: pieces live apart from the library).

| Topic | Detail |
|---|---|
| Price | 100 credits a minute (30, 60, 120 or 180 s), the same for free and Plus |
| Limits | 10 a day; one waiting or making per maker; 5 shared making slots (FIFO); a monthly ceiling of 1000 minutes; a staff Make switch (`admin/makeSettings`) |
| Flow | `pieces.make.generate`: cheap gates → words check (moderation plus the safeguard classifier; a crisis raises one `piece` escalation a day) → credit hold → queue → `making.make` (plan → fit → compose → R2) → settle (charge, short pieces pro-rata) or release |
| Drafting | Haiku drafts descriptions, lyrics and sections for free; nothing is stored |
| Notice | A ready or failed push is a **notification** (never shows the words). The Make tab badge dot. |
| Kindling link | "Make one for this" on a loosely matched music twig; hidden after any safeguard flag |
| Short of credits | `/more-talk-time?for=piece` offers packs or Plus |
| Dev | `PIECES_FAKE_MUSIC=1` (never in prod); the e2e `make-a-piece.yaml` |

---

### 6.18 Money: credits, Plus, RevenueCat, gifts

```mermaid
flowchart TD
    subgraph Store["RevenueCat"]
        SUB["Plus subscription<br/>entitlement xolace-plus"]
        PK["Credit packs<br/>240 · 1200 · 3600"]
        GF["Gift products<br/>credits 240/1200/3600 · Plus month"]
    end
    SUB -->|"/webhooks/revenuecat<br/>(component)"| PREM["premium.ts hooks"]
    PK -->|"/webhooks/revenuecat-packs<br/>+ app claim, REST v2 verified"| PACKS["credits/packs.ts"]
    GF --> PACKS
    PACKS -->|"gift family"| GIVE["gifts/give → code K7QX-29PM"]
    PREM -->|"activated"| APC["applyPlusChange: top up to 1800"]
    PREM -->|"activated"| RUP["reflectionAgent.runOnUpgrade ·<br/>pending Kindling"]
    PREM -->|"deactivated"| DROP["clamp to 300 ·<br/>start waiting gifted month"]
    PACKS --> LED[("Credits ledger<br/>@clipin/convex-credits<br/>allotted (monthly, spent first) +<br/>purchased (never expire)")]
    APC --> LED
    GIVE -->|"claim credit gift"| LED
    GIVE -->|"claim Plus month"| PROMO["RevenueCat promotional grant<br/>(queued if already Plus)"]
    PROMO --> PREM
    ADMG["Admin goodwill"] --> LED
    LED -->|"hold / settle"| TALK["Talk · 60/min"]
    LED -->|"holdFixed / complete"| PIECE["Pieces · 100/min"]
    HP["lib/premium.hasPremium"] -.->|"gates"| PLUSF["witnessed tone, custom voice, audio playback,<br/>narration, Kindling, insights, signatures,<br/>personal quote, semantic peers, dictation,<br/>higher limits, Telegram tier"]
```

| Topic | Detail |
|---|---|
| Credits (ADR 0006, 0007) | 1 credit = 1 talk second. Allotment: 300 a month free, 1800 Plus, refilled lazily in the user's local month with no carry-over. Packs are priced at cost everywhere; regional discounts go on Plus only. |
| Plus truth | Server: `hasPremium` reads the RevenueCat component's mirror. Client: Plus if the server **or** the store says so. `PREMIUM_DEV_OVERRIDE` forces Plus (dev). |
| Offers | The proactive **Plus offer** (`plusOffers.offerContext` + mobile `choosePlusOffer`): 7-day cooldown, a 30-day stop after 3 dismissals, one per session, never two sessions in a row. The **gift offer** shares the budget and is never shown under 18 or to an unknown age. Neither shows after a flagged session. |
| Gifts (ADR 0009) | Bought new, never transferred. Single-use code and link; the giver learns only whether it was claimed. A refund before the claim cancels it. A Plus month claimed while already on Plus waits (a cron starts it). Optional giver name and note, passed through the letters safety check. |
| Refunds | Take purchased credits back (never below zero). Two or more refunds flag the account for admin. |

---

### 6.19 Showing up: streaks, achievements, sparks, widgets

`BE/streaks/activityLog.ts` `recordActivity` is the **single write path** for anything that counts as **showing up**.

| Activity | Written by |
|---|---|
| `reflect` | session completion |
| `vent` | vent cap check |
| `library` | finished read |
| `listen` | listen after 60 s |
| `sit_with_this` | standalone exercise, breathing twig |
| `daily_mood` | — |
| `quotes` | weight 0, never extends a streak |

**Streaks.**
- A freeze is earned every 7 days, with a cap of 2.
- Freezes can also be bought with 50 **sparks**.
- Milestones give **savers** (cap 1), which **revive** a broken streak.

**Achievements** live in a catalogue in code (`achievements/catalog.ts`). `award.ts` is the only write path: it is idempotent and credits sparks. Categories:
- getting started
- streak
- showing up
- exploring
- understanding

They are awarded from users, sessions, paths, quotes, letters, chat, compounding, library reads, activity and widgets. The missed-badge push goes through outreach and waits while the user is **present**.

**Widgets:**
- **Backend:** `widgets/snapshot.ts` is one cheap read of what a widget may show under ADR 0005: achievement, follow-up (public-safe text only), letter (presence only), quote, sparks, streak, week.
- **Mobile:** `features/widgets/widget-sync-host.tsx` writes the timeline.
- **Native:** the `widget-info` module reports placement and Android pin. The Xolace widget is on iOS 17+ and Android; the Quick action widget is iOS only.

---

### 6.20 Coming back and monthly events

- **Coming back** (`M/features/coming-back`): the return pill on Today and the `/welcome-back` sheet. Greeting rows: `fz` (frozen days covered), `ck` (the waiting follow-up), `pm` (the monthly event prompt). It settles the streak, acknowledges freezes and marks the follow-up's return.
- **Gentle return** (cron every 6 h): users with no session for 48 h or more get a Haiku-written (or template) push. It may instead ask how a passed event went (`jobs/gentleReturnEvent.ts`). Never on a day an event check-in speaks.
- **Pattern nudge** (cron hourly): matches the user's typical usage day and hour, **in UTC** (a known open issue).
- **Monthly events**: admin-authored awareness prompts (`monthlyEvents`). The user reads, passes or writes; "write" seeds the reflect prompt and carries onto Today's card. There is no AI. The `ctaRoute`/`ctaLabel` fields are validated in admin but unread by current mobile.

---

### 6.21 Product feedback and ratings

- **Product feedback** (ADR 0010) is a `bug` (the glossary says "problem"), `idea` or `concern` about the app or another user.
  - Entry points: shake to report, the help menu, Settings and chat.
  - Rate-limited per kind.
  - A concern flags the Stream message.
  - Each submission sends a metadata-only email alert via Resend.
  - Admin triage at `/feedback`. The contact email is fetched from Clerk only if the user said yes.
  - Retained past deletion with the owner link stripped.
- **Reflection feedback** (`feedback` table: mirror miss, gave up, mood heavier) stays with emotional data and is not product feedback.
- **Ratings** (`M/features/ratings`): the app-store ask (open-ask host), "Tell us" and "What's new". Only "Tell us" calls Convex, and it still uses the **deprecated** `feedback.submit({type:"general"})`, which lands as route "settings" (§12).

---

### 6.22 Privacy and the data lifecycle

```mermaid
flowchart TD
    subgraph User actions
        DS["Delete a session"]
        FG["Forget item / topic"]
        MO["Personal memory off"]
        RT["Retention tier<br/>6 months / 1 year"]
        WP["Data wipe<br/>(once / 7 days)"]
        AD["Delete account"]
    end
    DS --> CAS["lib/sessionCascade.purgeSessions<br/>session · turns · Understanding · follow-ups ·<br/>paths · talk turns · memory items · check-ins ·<br/>mirror audio · RAG episode"]
    RT -->|"cron daily"| CAS
    FG -->|"hide → 7-day undo → purge,<br/>rebuild episodes, keep do-not-record"| MEMX["memory rows"]
    MO --> PURGE["memory/purge.purgeMemoryOff<br/>items · profile · insights · anchors ·<br/>episodes → metadata-only"]
    WP --> WIPE["jobs/dataWipe<br/>content gone; keeps account, preferences,<br/>consent, achievements, sparks, gifts,<br/>channels, age declarations"]
    WIPE --> CAS
    AD -->|"soft delete → cron 2 h"| PURGEU["jobs/accountDeletion.purgeUser<br/>bounded batches across every module"]
    PURGEU --> CAS
    PURGEU --> CLK["clerk_user_deletions queue<br/>cron 1 h, never gives up"]
    PURGEU --> EXT["Stream user · ElevenLabs copies ·<br/>R2 pieces · queued emails · Telegram chats"]
```

**What outlives deletion, by design:**
- `escalation_events` (anonymized)
- product feedback (owner stripped)
- peer reflections (never linked to the user)
- `library_entry_totals`
- the credit ledger (ids and amounts only)
- pack grants (so a transaction is never granted twice)
- `memory_cost_totals`

**What enforces it:**
- `jobs/accountDeletion.coverage.test.ts` checks that every table is covered by deletion.
- `sessionCascade.test.ts` checks the cascade against the schema.

**Other platform pieces:**
- **Age gate:** `age/declarations.ts` takes a date of birth that is set once and never changed. `age/gate.ts` `requireAdult` guards Xolacer chat and letters.
- **Consent:** `consent_records` is append-only. Types include reflection pool contribution, nudge delivery, pattern analysis, letters receive, Telegram outreach and voice processing.

---

### 6.23 Admin console

`apps/admin` (Next.js, `@xolace/ui`). The real boundary is Convex `adminQuery` / `adminMutation`; the UI guard only redirects. A coral "Production" badge shows when pointed at prod.

| Route | Backend | Purpose |
|---|---|---|
| `/` | `makeSettings`, list providers | Overview; "Needs attention" |
| `/library`, `/library/hubs`, `/library/sources` | `admin/library`, `hubs`, `sources` | Content editing, publish gates, consent and safety review |
| `/audio`, `/audio/topics` | `admin/audio`, `uploads` (R2) | Track management, waveform, covers |
| `/events` | `admin/monthlyEvents` | Monthly events |
| `/imports` | `admin/imports` | Compare, review and apply file drops |
| `/search-index` | `admin/searchIndex` | Build the RAG namespaces per deployment |
| `/feedback` | `admin/productFeedback` | Triage product feedback |
| `/memory`, `/memory/backfill` | `admin/memoryView` (audited), `memoryBackfill` | Inspect a user's memory; run backfills |
| `/credits`, `/flagged`, `/usage`, `/memory`, `/pieces` | `admin/credits`, `memoryCost`, `pieces` | Goodwill grants, refund flags, talk usage, memory cost, piece usage |
| `/gifts` | `admin/gifts` | Look up and cancel gifts |
| `/make` | `admin/makeSettings` | Make switch and ceiling |
| `/outreach-channels` | `admin/outreachChannels` | Channel kill switches and plan tiers |
| `/design` | — | Style board |

**Backend with no admin screen:**
- `admin/letters.ts` (letters review queue)
- `admin/outreachView.viewUserOutreach`
- `admin/memoryCost.userMemoryCost`

Xolacer promotion is a CLI-only internal mutation.

---

### 6.24 Web, desktop, CLI, docs

- **Web** is a placeholder. Its static export (`TAURI_BUILD=1`) fails because `ClerkProvider` imports server actions. The marketing site, gift pages and Lantern pages live **outside this repo**.
- **Desktop** wraps the web export. It cannot release yet: the updater pubkey is a placeholder and the export fails. CI only runs `cargo check` on a stub.
- **CLI** has working OAuth (PKCE and the device grant, keyring storage) and calls only `users.getMe`.
- **Docs** has two real user pages (credits, gifts).

None of web, desktop or CLI calls any memory, session, content or money API today. **Every product feature is mobile-only.**

---

## 7. Cross-cutting maps

### 7.1 The shared hubs everything plugs into

These modules connect the most features. Changing one touches many.

| Hub | File | Who depends on it |
|---|---|---|
| **sessions** | `BE/sessions.ts` | Reflect, Talk, Sit, peers, session end, moments, Today, the abandonment cron, the cascade |
| **Understanding** | `BE/understanding.ts`, `emotionalMetadata.ts` | Memory, episodes, compounding, follow-ups, quotes, letters pool, Xolacer suggestion, Lantern and Explore "For you", profile stats, the Reflection Agent |
| **memory gate** | `BE/memory/gate.ts` | 14 readers: mirror, clarify, talk, telegram, followUp, ventAcknowledge, dailyQuote, notification, kindling, memoryProfileWriter, insights, rememberScreen, eventCheckIn, admin |
| **safeguard** | `BE/ai/safeguard.ts` | Mirror, clarify, intake, Talk, letters, Telegram, pieces, offers |
| **finalizeCompletion** | `BE/sessions.ts` | Streak, achievements, compounding, profile stats, Reflection Agent, Kindling, follow-ups |
| **outreach enqueue** | `BE/outreach/enqueue.ts` | Follow-ups, gentle return, pattern nudge, event check-ins, achievements, domain unlocks, Kindling ready, daily quotes, milestones, welcome |
| **recordActivity** | `BE/streaks/activityLog.ts` | Sessions, vent, library, listens, exercises, quotes |
| **awardAchievement** | `BE/achievements/award.ts` | About 11 features |
| **credits** | `BE/credits/credits.ts` | Talk, pieces, packs, gifts, Plus changes, admin goodwill, refunds |
| **hasPremium** | `BE/lib/premium.ts` | About 30 modules |
| **resolveCardCore** | `BE/followUps/resolve.ts` | App check-in, Telegram, compounding, tools, events, peer share |
| **sessionCascade** | `BE/lib/sessionCascade.ts` | Retention, wipe, deletion, abandonment |
| **quietWindow** | `BE/outreach/quietWindow.ts` | Outreach, letters push and matching, gifts push |

### 7.2 Feature connection matrix

`→` = feeds or triggers, `⇢` = reads from, `·` = no direct link. Rows are the source.

| from \ to | Memory | Follow-ups | Outreach | Compounding | Peer pool | Letters | Xolacer | Kindling | Credits | Achievements/Streak |
|---|---|---|---|---|---|---|---|---|---|---|
| **Reflect session** | → | → | · | → | → | → (pool) | → (suggest) | → | · | → |
| **Talk** | → | → | · | → | · | · | · | → | ⇢ | → |
| **Voice vent** | ⇢ (ack) | · | · | · | · | · | · | · | · | → |
| **Memory** | — | → (anchors) | → (event check-ins) | · | · | · | · | ⇢ | · | · |
| **Follow-ups** | → (tools, events) | — | → (nudges) | → (readings) | → (What helped? share) | ⇢ (skip acute) | · | · | · | · |
| **Daily quotes** | ⇢ → (replies) | ⇢ (day-shape) | → | · | · | · | · | · | · | → (first-quote) |
| **Lantern / Explore** | · | · | · | · | · | · | · | ⇢ (index) | · | → |
| **Kindling** | ⇢ | · | → (ready) | · | · | · | → (twig) | — | · | → |
| **Pieces** | · | · | · (notification) | · | · | · | · | ⇢ (twig) | ⇢ | · |
| **Plus / RevenueCat** | → (upgrade run) | · | · | · | · | · | · | → (pending) | → (allotment) | · |
| **Gifts** | · | · | · (notification) | · | · | ⇢ (letter_sent) | · | · | → | · |
| **Letters** | · | ⇢ | ⇢ (quiet window) | · | · | — | · | · | · | → |
| **Escalation** | → (words never return) | → (acute) | → (72 h hold) | · | → (excluded) | → (excluded) | → (excluded) | · | · | · |

### 7.3 AI models by job

| Job | Model | File |
|---|---|---|
| Mirror articulator, clarify, trusted bridge, Reflection Agent consolidation | Sonnet 5.5 | `ai/process.ts`, `ai/clarify.ts`, `ai/bridge.ts`, `ai/reflectionAgent/consolidation.ts` |
| Classifier, intake reader, distiller, slot fill, vent acknowledgement, memory items, memory profile, corrections, follow-up card and anchor question, quotes, notifications, Kindling, letters check, chat moderation, Talk demo, piece drafting, light pass | Haiku 5.5 | `ai/*` |
| Talk brain | Haiku 5.5 (default) or Sonnet 5.5 | `ai/talk/turn.ts` |
| Telegram reply | Talk's model | `ai/telegram/reply.ts` |
| Moderation | OpenAI `omni-moderation-latest` | `ai/providers/moderation.ts` |
| Embeddings | OpenAI `text-embedding-3-small` (1536) | `rag.ts` |
| TTS | ElevenLabs `eleven_v3` | `ai/tts.ts`, vent, Talk demo |
| STT | ElevenLabs Scribe v2 | `ai/transcribe.ts` |
| Live voice | ElevenLabs Conversational AI, with a Convex Custom LLM | `talk/live.ts`, `ai/talk/chatCompletions.ts` |
| Music | ElevenLabs Music `music_v2_5` | `ai/pieces/provider.ts` |

**RAG namespaces** (`BE/rag.ts`):
- per-profile: episodes, `item:<id>`, `reply:<quoteId>`
- `reflection-pool`
- `exercises`
- `library`
- `track:<topic>`
- `xolacer`

### 7.4 Convex components

| Component | Used for |
|---|---|
| `rateLimiter` | Every rate bucket (`lib/rateLimits.ts`) |
| `actionCache` | Moderation, classifier and distiller caches |
| `migrations` | `migrations.ts` (run by hand after deploys) |
| `pushNotifications` (Expo) | All push |
| `workflow` | Follow-up nudges, consolidation, forget, imports |
| `rag` | All vector search |
| `revenuecat` | Plus webhook and entitlement mirror |
| `presence` | App presence |
| `aggregate` `reflectionRank` | Camper count, rank |
| `r2` | Audio, covers, pieces |
| `credits` (`@clipin/convex-credits`) | The credits ledger |
| `workpool` ×5 | `outreachPush`, `outreachTelegram`, `outreachEmail`, `telegramInbound`, `memoryWork` |
| `resend` | Email |
| `batchWorker` | Memory item extraction |
| `posthog` | Server analytics and flags |

### 7.5 Crons (all 26)

"A / B" means prod / elsewhere (`CONVEX_ENV`).

| Cron | Schedule | Feature |
|---|---|---|
| start waiting gifted Plus months | 1 h / 12 h | Gifts |
| check abandoned sessions | 6 h / 12 h | Sessions |
| enforce data retention | 24 h / 72 h | Privacy, letters |
| process account deletions | 2 h / 24 h | Deletion |
| retry clerk user deletions | 1 h / 12 h | Deletion |
| sweep letters | 1 h / 12 h | Letters |
| letters retention | 24 h | Letters |
| sweep talk provider copies | 1 h / 12 h | Talk |
| sweep open talk time | 1 h / 12 h | Talk, credits |
| sweep stuck pieces | 5 min / 1 h | Pieces |
| sweep xolacer index | 24 h / 72 h | Xolacers |
| sweep memory cost request log | 24 h / 72 h | Memory |
| build memory profiles | 10 min / 1 h | Memory |
| check gentle return notifications | 6 h / 24 h | Outreach |
| check pattern nudge notifications | 1 h / 12 h | Outreach |
| sweep xolacer conversations | 6 h / 72 h | Xolacers |
| audit reflection rank aggregate | Mon 04:00 UTC | Peer reflections |
| count weekly emotion cohorts | Mon 04:00 UTC | Cohort card |
| nightly daily quotes | 00:00 UTC (no-op off prod) | Quotes |
| send daily quote pushes | 15 min | Quotes, outreach |
| send event check-ins | 15 min / 1 h | Memory, outreach |
| check telegram webhook | 24 h | Telegram |
| purge revoked telegram links | 24 h | Telegram |
| clean up sent emails | 24 h | Email |
| purge old inbound events | 24 h | Telegram |
| requeue stuck inbound events | 5 min | Telegram |

**No cron drives any content feature** (Lantern, Explore, imports, achievements). Those are event- or scheduler-driven.

### 7.6 HTTP routes

| Route | Caller | Handler |
|---|---|---|
| `POST /webhooks/stream` | Stream Chat | `streamWebhook.streamEvents` → push and chat moderation |
| `POST /v1/chat/completions` | ElevenLabs agent | Talk's Custom LLM |
| `POST /webhooks/elevenlabs` | ElevenLabs | Settle the talk and delete their copy |
| `POST /telegram/webhook` | Telegram | Inbound updates (workpool) |
| `GET /telegram/open/*` | Telegram buttons | 302 to `xolace://` |
| `GET /email/open/*` | Email links | 302 to `xolace://` |
| `GET` email logo | Email clients | The welcome email's logo |
| `POST /webhooks/resend` | Resend | Bounce and complaint states |
| `GET /lantern/preview` | xolaceinc.com | Public fields of an entry |
| `POST /gifts/lookup` | xolaceinc.com | Gift page lookup |
| `POST /webhooks/revenuecat-packs` | RevenueCat | Packs, gifts, refunds |
| `POST /webhooks/revenuecat` | RevenueCat | Plus lifecycle (component) |

### 7.7 Gates, switches and flags

| Switch | Kind | Default | Controls |
|---|---|---|---|
| `XOLACER_CHAT_ENABLED` | Convex env | off unless set; **on in prod** | Xolacer chat, and in practice the Xolace channel |
| `outreach_channels` rows | Admin (DB) | push on; Telegram and email **off** | Channel kill switch and plan tier |
| `EMAIL_TEST_MODE` / `EMAIL_ALLOWLIST` | Convex env | test mode | Real email sends |
| `reach-me-on` | PostHog flag | — | "Reach me on…" screen |
| `piece_settings.make` and ceiling | Admin (DB) | on | Make tab |
| `letter_stats.invite` | DB | — | Letters tile at session end |
| `PREMIUM_DEV_OVERRIDE` | Convex env | off | Plus for everyone (dev) |
| `PIECES_FAKE_MUSIC` | Convex env | off (never prod) | Fake music provider |
| `REVENUECAT_ALLOW_TEST_STORE` | Convex env | off | Test Store purchases |
| `DEV_TOOLS_ENABLED` | Convex env | off | `devTools.ts` seeders |
| `E2E_ENABLED` | Convex env | off | `testing.reset.resetMe` |
| `MEMORY_EVAL_ENABLED` | Convex env | off | Memory eval personas |
| `ELEVENLABS_DAILY_CAP_MINUTES_*`, `DICTATION_DAILY_CAP_MINUTES_PLUS` | Convex env | 2 / 8 / 30 | Vent and dictation caps |
| `__DEV__` | Mobile build | — | `(protected)/dev/*`, `proto-flux`, feature `dev/` states |
| `EXPO_PUBLIC_E2E` | Mobile build | — | `e2e-sign-in` |

Apart from `reach-me-on`, **no PostHog feature flag gates a product feature**. Gating is by Plus, credits, age, env switches and admin DB rows.

---

## 8. Build, test and release pipeline

```mermaid
flowchart LR
    DEVW["Agent / dev worktree<br/>own Convex dev deployment<br/>bun run check:changed"] -->|"PR → dev"| CI
    subgraph CI["ci.yml (every PR)"]
        direction TB
        L[lint + Biome] --> T[typecheck --affected]
        T --> U[test --affected]
        U --> B[build web/admin/docs/cli]
        B --> CG[Convex codegen drift]
        CG --> DK[desktop cargo check]
        DK --> OK[ci-ok]
    end
    CI --> GATES["Path-triggered gates<br/>intensity · letters (auto)<br/>talk · memory (label)"]
    CI --> FP["mobile-fingerprint<br/>labels native-change"]
    CI --> PV["pr-preview (label preview-backend)<br/>Convex preview + Vercel previews"]
    OK -->|"merge"| DEVB["dev branch"]
    DEVB --> STG["staging.yml<br/>Convex xolace-staging<br/>(+ optional seed, OTA preview)"]
    DEVB -->|"PR → main"| MAIN["main branch"]
    MAIN --> REL["release.yml"]
    REL --> BE["1 · convex deploy prod"]
    BE --> MOBR["2a · EAS workflow<br/>fingerprint match → OTA<br/>else build + submit"]
    BE --> WEBR["2b · Vercel deploy hooks<br/>web + admin"]
    TAG["tag desktop-v*"] -.-> DREL["desktop-release.yml<br/>(currently fails)"]
```

| Deployment | Deployed by | When |
|---|---|---|
| prod (`energetic-guineapig-283`) | `release.yml` | Push to `main` |
| staging (`xolace-staging`) | `staging.yml` | Push to `dev` |
| preview `pr-<n>` | `pr-preview.yml` | PR labelled `preview-backend` |
| dev (per worktree) | `bun run setup:worktree --convex new` | By hand |
| e2e | *planned, not built* | — |

**Steps that are run by hand, after deploys or per environment:**
- `migrations:runAll`
- `indexExercises`
- `xolacers indexAll`
- the admin search-index build
- Telegram `configureBot`
- `streamSetup`
- `createXolaceChannel`
- quote-background and badge-art uploads
- library and Kindling ingests
- the memory backfill

**Test tiers** (`.agents/rules/testing.md`):
- unit plus convex-test, which runs offline;
- `test:local`, against a local backend;
- mobile E2E with Argent (local only), with YAMLs in `apps/mobile/.argent/e2e/` for sign-in, make-a-piece, remember and 10 follow-up flows;
- live evals: intensity, letters, talk, memory and more under `ai/prompts/__evals__`.

The web and admin Playwright tier in the rules file **does not exist**.

---

## 9. Isolated and loosely connected features

These features have few or one-way connections to the rest of the system.

| Feature | Why it's isolated | Note |
|---|---|---|
| **Voice vent** | No session, no transcript, no escalation row, no memory. Writes only a streak activity and a daily cap. | By design ("say it and let it burn"). A vent crisis leaves no server trace. |
| **Talk demo** | No session, credits, memory or Plus check. Once per person, inside intake. | Marketing taste of Talk |
| **Telegram and email channels** | Built end to end but off by default in `outreach_channels`. Email is welcome-only and in test mode. | Dark |
| **Trusted bridge** | Reachable **only** from a Kindling twig (Plus), not from the care card or session end | Likely under-exposed for a safety feature |
| **Library meaning index** | Only Kindling reads it; readers never get semantic search | One-way |
| **Monthly events** | Admin-authored; touches only the reflect prompt and the greeting. `ctaRoute` is unread. | Thin |
| **Product feedback** | Ends in an admin inbox; no product loop reads it | By design |
| **Ratings** | Device-only, except "Tell us" | — |
| **Widgets** | Read-only projection of the snapshot. Only their "opened" and "placed" achievements write back. | By design (ADR 0005) |
| **Presence** | Read only by Xolacer chat and badge-push deferral | — |
| **Avatars** | A catalogue and one preference; the premium tier is a future seam | — |
| **Web, desktop, CLI, docs** | No product feature reaches them yet | Phase 4c and 4e deferred |
| **Admin letters queue, outreach view, per-user memory cost** | Backend exists; no admin screen | Built but not wired |
| **Deferred intake `copingStyle` / `supportFrequency`** | Server and hook ready; no screen asks them | Built but not wired |
| **Intake `intent` / `weighingOn`** | Stored and sent to analytics, but reach no prompt | By ADR "0014" (missing file) |
| **`memory_items.source = "kit"`, the Remember `goals` group** | Reserved; nothing writes them | Waiting on support kits |
| **Reflection Agent `queue_follow_up` / `propose_notification`** | Designed, not built | — |

---

## 10. Deprecated, dormant and dev-only

**Store-gap deprecations** (ledger: `packages/backend/DEPRECATIONS.md`): kept until no supported build calls them.
- **Flat legacy wrappers:**
  - `browse.ts` (6 queries; its tests are in `browse/deprecated.test.ts`, and **there is no `browse/deprecated.ts`**)
  - `monthlyEvents.ts` `getActive`
  - `escalation.ts`
  - `intake.ts` `complete` (v1)
- **Arguments and fields:**
  - `paths.getActive` without `withRead` / `withTry`
  - `sessions.submitInput` `rawText` / `rawInputLength`
  - `completePath` inline mood and contribution
  - `deferred.record` `ageBracket`
  - `emotional_profiles.talkWeekOf`
  - preference fields `reducedMotion`, `streakMilestone`, `quotes.notification*`
- **Notifications:**
  - `notifications.schedule`, `list`, `lastDelivered`, `recordLandedPublic`
  - the profile-keyed push fallback
  - `notification_log` itself, eventually (ADR 0001)
- **Feedback:** `feedback.submit({type:"general"})`, `canSubmitGeneral`, `canAskUnsureContextual`.
- **Chat:**
  - `xolacerChat.sessionSuggestion`
  - request and resume without `clientVersion`
  - `lastMessageNotifiedAt`
- **Follow-ups and memory:** `followUps.getReadyCard` / `listForProfile`, `memory/remember.list`, `memory/gate.screenRecall`, `emotionalMetadata.getBySession`.
- **Talk:** `talk.time.left`, which returns null off Plus.
- **Profile:** `profile.joinInsightWaitlist` / `listInsightWaitlist`.
- **Paywall:** surfaces `talk_door`, `intake`, `settings_row`.

**Moved mobile routes** (redirect only, `features/navigation/moved-paths.ts`):

| Old route | Redirects to |
|---|---|
| `/browse/*` | `/explore` |
| `/browse-player` | `/player` |
| `/discovery` | `/today` |
| `/follow-up` | `/check-in` |
| `/kindling-announcement` | `/session-end` |
| `/profile` | `/you` |
| `/profile/insights` | `/you/steadiness` |
| `/streak-held` | `/today` |
| `/timeline/*` | `/moments` |
| `/quotes/archive` | `/quotes?view=kept` |

**Schema residue that looks dead:**
- `sessions.customPrompt`, the only remaining home of the original "What's here right now?" copy
- the `input_received` state
- `kept === false` ("burned") sessions, which only a dev seed writes
- `entryType: "body_scan"`

**Dev-only:**
- **Mobile:**
  - `(protected)/dev/*` and every `features/*/dev/states.tsx` (`xolace://dev/<feature>/<state>`)
  - `proto-flux.tsx` (Flux face bench)
  - `e2e-sign-in.tsx`
- **Backend:**
  - `devTools.ts`, `compounding/dev*`, `streaks/manual.ts`, `library/admin.ts`
  - `testing/reset.ts`, `memoryEval/*`
  - `pieces/fakeMusic.ts`, `talkDemo` fixtures
  - `credits/*.probes.ts`, which the double-dot name keeps out of deploys

---

## 11. Glossary gaps

These are words the code relies on but [`GLOSSARY.md`](../../GLOSSARY.md) doesn't define. They are candidates for the domain-modelling pass.

| Area | Undefined terms |
|---|---|
| Core loop | **session**, **mirror**, **vent**, **intake**, **Sit with this**, **path** (solo / peers / exit), **distilled text**, **claim strength**, **safeguard level**, **escalation** |
| Content | **Lantern**, **library entry**, **hub**, **source**, **facet**, **track**, **family**, **topic**, **Explore / Browse**, **monthly event** |
| Kindling | **Kindling**, **twig** |
| Insights | **steadiness**, **domain**, **reading**, **stretch**, **compounding**, **unlock**, **your usual**, **Reflection Agent**, **calibration**, **check-in note** |
| People | **Xolacer**, **seeker**, **Camper**, **Xolace channel** |
| Showing up | **streak freeze**, **saver**, **revive** |
| Other | **avatar**, **presence**, **space name**, **companion** (Talk), **credit hold** |

**Drift from the glossary:**
- The glossary says product feedback is a **problem**; the code says `kind: "bug"`.
- `semanticProfiles.ts` calls the legacy profile "the memory profile", which the glossary reserves for `memory_profiles`.

---

## 12. Doc/code drift and things worth a look

All of these were seen in code on 2026-12-14. Several were re-checked directly while writing this file. They are observations, not filed bugs.

**Dangling references**
1. **ADR numbers collide.** Code cites ADRs 0014–0021 and a `CONTEXT.md`, all of which were deleted in the monorepo move. Several old numbers (0006–0010) now point at *different* decisions. For example, code citing "ADR 0008 Kindling" now lands on "pieces live apart from the library". Affected files include `schema.ts`, `paths.ts`, `compounding/*`, `ai/context.ts` and `xolacerChat.ts`.
2. **`packages/backend/convex/README.md` is the stock Convex template.** The real conventions are in `packages/backend/AGENTS.md`.

**Stale docs and comments**

3. **`apps/mobile/AGENTS.md` says the tabs are four.** There are five; Make was added.
4. **Mobile versions disagree.** `apps/mobile/package.json` says 1.14.0, `app.config.ts` says 1.18.0, and `eas.json` uses `appVersionSource: remote`.
5. **Talk comments are stale.** `talk/live.ts` still says "behind auth and Plus" and "weekly talk time". `convex.config.ts` labels credits "Weekly talk time".
6. **The cron comment for ElevenLabs deletion** sits above the letters crons.
7. **Telegram's intent set** in `outreach/channels.ts` includes `daily_quote` and `event_check_in`, beyond `docs/plan/outreach-layer.md`.
8. **The ElevenLabs agent's setup** (Custom LLM URL, overrides, webhook) is documented only in code comments; `docs/setup/elevenlabs` holds just a pronunciation lexicon.

**Safety and privacy**

9. **Three keyword lists.** Vent, Browse search and Talk's phrase floor each keep their own. (Crisis resources are one list now: every card comes from `lib/crisisResources.ts` through `ai/safeguard.ts`'s `resourcesFor`, by the country the app sends; an unknown country still gets the Ghana-first fallback.)
10. **Talk's `CRISIS_LINE` is still a draft.** It is marked `REVIEW(#581)`: the wording must be human-reviewed before launch.
11. **Pool gap for elevated Talks (defence in depth).** `isPoolable` excludes only crisis, and the anonymizer falls back to `mirrorText`. A Talk at elevated could therefore be pooled if a client sent `contributedReflection: true`. The current client never offers it.
12. **`REFLECTION_AUTHOR_KEY` missing** means peer reflections are pooled with no author tag, so a contributor could see their own line.
13. **The Xolace channel push** is Xolace-initiated but takes the chat notification path: no quiet window, no escalation hold. It fans out to every profile.
14. **Pattern nudges match the usage hour in UTC.**
15. **`VISION.md` vs Xolacers.** Public Xolacer profiles and chat sit against invariant 2 ("not a social network"). Telegram AI replies brush against invariant 1 ("not a chatbot"). `VISION.md` itself is still a DRAFT.

**Built but not wired**

16. **"Tell us"** (ratings) sends through the deprecated `feedback.submit({type:"general"})`, so it is stored as route "settings", context "unknown". This keeps a deprecated branch alive in current builds.
17. **Admin backend without screens:** the letters review queue, the outreach view and per-user memory cost.
18. **Trusted bridge** is reachable only from Kindling twigs.

**Release blockers and gaps**

19. **Desktop release is blocked.** The updater pubkey is a placeholder and the web static export fails.
20. **Migrations are manual.** `release.yml` doesn't run `migrations:runAll`.
21. **Testing tiers that don't exist:** the web and admin E2E tier in `.agents/rules/testing.md`, and the e2e Convex deployment.
22. **`browse-intro.tsx` hard-codes Convex storage URLs** for the dev and prod hero images.

---

## 13. Key file index

**Backend** (`packages/backend/convex/`)

| Area | Files |
|---|---|
| Schema, wiring | `schema.ts`, `convex.config.ts`, `crons.ts`, `http.ts`, `auth.config.ts`, `migrations.ts`, `seed.ts` |
| Identity | `users.ts`, `lib/auth.ts`, `lib/adminAuth.ts`, `integrations/clerk.ts`, `age/*`, `consent.ts` |
| Core loop | `sessions.ts`, `sessionTurns.ts`, `intake.ts`, `intake/*`, `ai/intake/*`, `ai/process.ts`, `ai/clarify.ts`, `ai/context.ts`, `ai/mirrorPlan.ts`, `ai/routing.ts`, `ai/prompts/*` |
| Understanding | `understanding.ts`, `emotionalMetadata.ts`, `episodicImportance.ts` |
| Safety | `ai/safeguard.ts`, `escalation/*`, `lib/crisisResources.ts`, `ai/bridge.ts`, `talk/safety*.ts` |
| Exercises, peers | `exercises.ts`, `exercises/*`, `ai/slotFill.ts`, `reflections.ts`, `reflectionsRag.ts`, `jobs/reflection*.ts`, `lib/poolability.ts`, `cohort.ts` |
| Vent, voice | `vent.ts`, `dictation/plus.ts`, `ai/transcribe.ts`, `ai/tts.ts` |
| Talk | `talk/*`, `ai/talk/*`, `talkDemo/*`, `lib/voices.ts` |
| Memory | `memory/*` (start with `gate.ts`, `items.ts`, `profile.ts`), `episodicMemory.ts`, `rag.ts`, `semanticProfiles.ts`, `ai/memory*.ts`, `memoryEval/*` |
| Insights | `ai/reflectionAgent/*`, `compounding/*`, `profile.ts`, `profile/*`, `jobs/profileStats.ts` |
| Follow-ups | `followUps.ts`, `followUps/*`, `followUpResponses.ts`, `ai/followUpCard.ts`, `lib/followUpCadence.ts` |
| Quotes | `dailyQuotes.ts`, `dailyQuotes/*`, `quotes.ts`, `ai/quotes*.ts`, `jobs/quotesGenerator.ts`, `quoteBackgrounds/*` |
| Outreach | `outreach/*`, `notifications.ts`, `lib/pushNotifications.ts`, `lib/notificationPrefs.ts`, `ai/generateNotification.ts`, `jobs/notificationTriggers.ts`, `jobs/gentleReturnEvent.ts` |
| Between users | `letters/*`, `xolacerChat.ts`, `xolacers/*`, `ai/xolacers/*`, `chatNotifications.ts`, `streamWebhook.ts`, `streamSetup.ts`, `integrations/stream.ts`, `xolaceChannelNotifications.ts` |
| Content | `library/*`, `browse/*`, `audio/*`, `paths.ts`, `paths/*`, `ai/paths/*`, `ai/library/*`, `monthlyEvents/*`, `imports/*` |
| Pieces | `pieces/*`, `ai/pieces/*` |
| Money | `credits/*`, `premium.ts`, `revenuecat.ts`, `lib/premium.ts`, `plusOffers.ts`, `gifts/*` |
| Showing up | `streaks/*`, `achievements/*`, `widgets/*`, `avatars.ts`, `presence.ts`, `preferences.ts` |
| Feedback | `productFeedback.ts`, `productFeedback/*`, `productFeedbackFlags.ts`, `feedback.ts` |
| Lifecycle | `lib/sessionCascade.ts`, `jobs/accountDeletion*.ts`, `jobs/dataWipe.ts`, `jobs/dataRetention.ts`, `privacy/*`, `jobs/clerkUserDeletion.ts` |
| Admin | `admin/*` |

**Mobile** (`apps/mobile/src/`)

| Area | Files |
|---|---|
| Shell | `app/_layout.tsx`, `app/(protected)/_layout.tsx`, `providers/*`, `store/*`, `features/navigation/*` (root gate, tabs, hosts, moved paths), `components/app-tabs.tsx` |
| Rules | `features/feature-shape.ts`, `features/backend-imports.ts`, `features/import-cycles.test.ts`, `apps/mobile/AGENTS.md` |
| Features | `features/<name>/` (34 folders). Each has `use-*.ts` data hooks (the only Convex callers), `*-model.ts`, `*-screen.tsx`, `screens.ts`, `dev/` |
| Shared libraries | `lib/connection/*` (offline), `lib/now-playing/*`, `lib/stream-chat/*`, `lib/talk/*`, `lib/credits/*`, `lib/widgets/*`, `lib/notification-tap.ts` |
| Native | `modules/native-core-haptics`, `modules/quote-video`, `modules/widget-info` |

**Docs worth reading next to this map**
- `VISION.md` (draft invariants)
- `GLOSSARY.md`
- `docs/adr/0001–0013`
- `docs/plan/*`: workspace migration, letters, outreach layer, admin v1, exact age
- `docs/research/memory/*`
- `packages/backend/AGENTS.md`, especially its Gotchas section, the densest runbook for memory, follow-ups, Telegram and email
- `packages/backend/DEPRECATIONS.md`
