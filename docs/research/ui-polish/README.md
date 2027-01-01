# UI polish from the sample apps

Researched 2026-12-18. Ideas, not decisions or port plans.

**The question.** Where can the mobile app feel more premium: interaction feel, detail,
native-feeling controls, accessibility, onboarding? And what does it take to be ready for
the iPhone Duo and other foldables?

This pass is about **UI and interaction only**. The earlier sweeps
([sample-apps-claude.md](../sample-apps-claude.md),
[sample-apps-claude-code.md](../sample-apps-claude-code.md),
[sample-apps/ui.md](../sample-apps/ui.md)) cover features. Nothing here repeats them.

## Sources

| Tag | Repo (in `sample apps/`) | Why it was read |
|---|---|---|
| CL | `clarity-main` | Expo 57, strict design system, onboarding, iPhone Duo rail module |
| BS | `social-app-main` (Bluesky) | RN/Expo at scale: ALF, dialogs, haptics, onboarding, tablet layout |
| MM / RC / CW | `mattermost-mobile-main`, `Rocket.Chat.ReactNative-develop`, `chatwoot-mobile-app-develop` | Chat composer, message list, connection states |
| SG | `Signal-iOS-main`, `Signal-Android-main` | Privacy-forward UI, permissions, foldables |
| NV / T3 | `duo-main` (Nimvo), `t3code-main` (`apps/mobile`) | iPhone Duo, adaptive layout, What's New, previews QA |

Every finding was checked against the app's code (`apps/mobile`). A finding was left out
when Xolace already does the same thing as well or better. Each reader's dropped list is
in the area docs.

## The docs

| Doc | Covers |
|---|---|
| [onboarding.md](onboarding.md) | Pre-sign-in story and sign-in seat (`features/first-run`), then intake (`features/intake`) |
| [polish.md](polish.md) | Everything else: accessibility, interaction and haptics, chat, privacy UI, components, QA |
| [iphone-duo.md](iphone-duo.md) | iPhone Duo, Android foldables, iPad and resizable windows |

## What Xolace already does well

Most surveyed apps are behind Xolace on these, so they are not on the list:

- Liquid Glass buttons
- the haptics vocabulary
- reduced motion everywhere
- the launch cover and staggered reveal
- `RollDigits`
- `Loading` with spoken can't-reach copy
- contextual permission asks
- screen-capture blocking and app-switcher blur under the app lock
- toasts that are announced
- the dev-state registry

Polish should come from the gaps below, not from copying these apps' basics.

## Top ten, in order

Effort S/M/L. "Checked" means the claim was confirmed in Xolace's code, not on a device.

| # | What | Why | Effort | Doc |
|---|---|---|---|---|
| 1 | **First-run fits short screens (done).** Scale the 390×844 board down when the window is shorter than it | The board was never scaled on phones. On an iPhone SE (667 pt) the "I'd like that" button's top lands at 668 pt (checked), so it fell off screen. The folded Duo's cover screen (~680 pt) had the same problem | S | [onboarding](onboarding.md#1-first-run-fits-short-screens) |
| 2 | **`CtaButton` survives large text.** `minHeight`, allow 2–3 lines, plus one shared large-text threshold | Today it has a fixed 56 pt height and `numberOfLines={1}` (checked), so labels are cut off at accessibility sizes on every screen that uses it | S | [polish](polish.md#a1-ctabutton-and-one-large-text-threshold) |
| 3 | **Turn on Stream's accessibility layer** | `OverlayProvider` gets only `style` (checked), so peer-chat messages are silent to VoiceOver and TalkBack | S | [polish](polish.md#c1-turn-on-streams-accessibility-layer) |
| 4 | **Haptics off switch** | No preference exists (checked). Pulsar has `Settings.enableHaptics`. Matters for sensory-sensitive people | S | [polish](polish.md#b1-a-haptics-off-switch) |
| 5 | **Large-screen baseline:** drop `requireFullScreen`, add a reading column, test landscape on a Fold | Android 16 already ignores the portrait lock on large screens (target SDK 36, checked). On the Duo, UIRequiresFullScreen is the likely cause of black bars | M | [iphone-duo](iphone-duo.md) |
| 6 | **Screen security without app lock**, auto-on when an AI assistant reads the screen, plus an incognito keyboard (Android) | "With the lock off, nothing is ever blocked" (`lib/root-screen.ts`). The biggest gap in the privacy promise | M | [polish](polish.md#d1-screen-security-without-the-app-lock) |
| 7 | **Peer chat feels native:** local drafts, interactive keyboard dismissal, opening at the first unread | Leaving a half-written message to look at something else loses it. Dragging the list doesn't take the keyboard down | M | [polish](polish.md#c2-peer-chat-drafts-that-survive-leaving) |
| 8 | **Intake step shell:** back, direction-aware transitions, animated accessible progress, focus moved to each step's heading, a CTA that rides the keyboard | Intake can't go back, steps swap with no transition, and screen-reader focus doesn't move | M | [onboarding](onboarding.md#4-an-intake-step-shell) |
| 9 | **One arbiter for things that show themselves:** arrivals, What's New, the rating ask, offers, nudges | Each decides on its own today, so two can land in the same return or right after typing | M | [polish](polish.md#e1-one-arbiter-for-things-that-show-themselves) |
| 10 | **A preview capture matrix** for PR evidence: SE, Pro Max, iPad, Duo closed/open, Pixel Fold; light and night; largest text | Most of the defects above are only visible at sizes nobody routinely looks at | M | [polish](polish.md#f1-a-preview-capture-matrix) |
