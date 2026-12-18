# Onboarding: pre-sign-in and intake

Part of [UI polish from the sample apps](README.md). Paths without a repo tag are in
`apps/mobile/src`.

## Where it stands

The pre-sign-in flow (`features/first-run`) is already well past every sample app:

- **The flow.** A promise screen, a Skia story in six beats, and the seat sheet with
  Apple and Google sign-in.
- **Skipping.** "Pull up a seat" is reachable during every beat.
- **Reduced motion.** It has its own dev states (`first-run/dev/states.tsx`).
- **Screen readers.** The story is an `adjustable` element with polite live updates.
- **Large text.** Controls stack by `fontScale` (`controlStack`).
- **iPad.** The board scales up on wide screens.
- **Permissions.** Nothing is asked before it's needed.

None of the samples' welcome carousels would be an upgrade. The changes below are small
fixes and finishing, not a redesign. The one exception is intake's step shell (4), which
belongs in intake's port.

## 1. First-run fits short screens

- **Problem:** `stageFor` (`first-run/first-run-layout.ts`) leaves the board at scale 1
  on any window whose shortest side is under 600 pt. The board is 390×844. Controls sit at
  fixed board positions plus `dy`. `CTA.top` is 702 and the "I already have an account"
  link is at 766 (`promise/promise-button.tsx`).
- **Effect:**
  - On an iPhone SE (375×667, top inset 20), `dy` is −34. The CTA's top lands at 668 pt,
    below the 667 pt screen, and the link at 732.
  - The iPhone Duo's folded cover screen (~466×680, NV `Tests/NimvoDisplayFit`) has the
    same problem.
  - The story chrome and seat sheet share the same coordinates.
- **Fix:** when `height < BOARD.h`, take the scaled branch with
  `s = clamp(height / BOARD.h, 0.8, 1)`. `StageFrame` already handles `s ≠ 1`. Add
  `stageFor` tests at 375×667, 466×680, 669×951 and 951×669.
- **Check first:** this was worked out from the code, not seen on a device. Run the
  `promise-*`, `story-*` and `seat-*` dev states on an SE simulator before changing
  anything.
- **Same pattern elsewhere:** `features/reflect/layout.ts` uses absolute tops (`slow.top`
  590, `stageLine` 528). `features/talk/motion/talk-geometry.ts` already spreads spare
  height and is the model to copy.

S, high.

## 2. Hold image entrances until the images have loaded

- **CL:** `components/onboarding/welcome-hero.tsx` keeps its artwork at opacity 0 until
  every `Image` has fired `onLoadEnd` and the app is ready, then plays the entrance once.
  On short screens the art shrinks first, so the copy and buttons stay visible.
- **Xolace:** first-run is all Skia, so it isn't affected. Image-led entrances are: the
  Lantern covers and the Xolace+ first look (`features/plus/first-look`). They gate on
  `useLaunchRevealed()` only.
- **Fix:** add the image's `onLoad` to the gate, so nothing pops in half-drawn.

S, low–med.

## 3. The seat and the step into intake

The sign-in seat is already strong. The step from it into intake is the visible seam: the
fire and Flux are on screen, then intake begins with no transition between them.

- **Carry Flux across.** End the seat on Flux's `happy` pose. Start intake's `ask` from the
  same pose and position, cross-fading the ground, rather than mounting a fresh Flux.
  Onboarding v2's mood table already plans `happy` → `talking` → `idle`
  ([docs/plan/onboarding-v2](../../plan/onboarding-v2/README.md)).
- **One haptic at the moment of being seated.** `use-sign-in.ts` plays a haptic. Check it
  is a single `success`-type beat when sign-in resolves and that it doesn't double up
  with intake's first one.

S, med. A first-impression detail, not a fix.

## 4. An intake step shell

Intake (`features/intake/v2`) is the onboarding people spend the most time in. Both CL and
BS agree on what its container should do. Build it when intake is ported (it's on
`REPLACED_FEATURES`), not as a patch to the old one.

| What | Sample | Xolace today |
|---|---|---|
| **Go back** | BS `src/screens/Onboarding/state.ts` (`prev`, `stepTransitionDirection`); CL `components/onboarding/onboarding-flow.tsx`, where a header back button and Android back share one `back()` | `machine.ts` has no BACK. `app/(intake)/flux.tsx` swallows Android back |
| **Direction-aware transition** | BS `ScreenTransition` (forward from the right, back from the left, `Easing.out(Easing.exp)`, 90 ms fade-out); CL slides pages with a Reanimated CSS transition | Step bodies swap with no transition. Only `ask-step` animates, and it ignores `useEffectiveReducedMotion` |
| **Guard against a double tap** | CL drops touches during the slide (`onStartShouldSetResponderCapture`), so a double tap can't answer the next step | Nothing |
| **Accessible, animated progress** | CL: `accessibilityRole="progressbar"`, `accessibilityValue` "Step n of N", fill slides by transform | `intake/v2/progress.tsx` and `connect/setup/setup-progress.tsx` are separate copies: plain labels, segments jump colour |
| **Focus follows the step** | BS keys the header per step and scrolls to the top | No header role on `ask-step`; `useScreenReaderFocus` isn't used |
| **A CTA that rides the keyboard** | CL `onboarding-screen.tsx`: pinned CTA over a progressive blur, lifted with the keyboard but clamped for floating keyboards; on centred steps the question stays centred above the keyboard | `keyboard-step.tsx` uses `KeyboardAvoidingView` with a heroui `Button`. The kit's `useLiftStyle` and `CtaButton` aren't used |
| **Large-text fallback** | CL: at `fontScale ≥ 1.6` the CTA moves into the scroll view and titles step down | `name-step.tsx` hard-codes Poppins sizes |
| **Column width on wide screens** | BS caps onboarding at 420 pt; CL at 560 | `IntakeScreen` stretches full width |

**Suggestion:**

- **`StepPager`** in `components/shared`. Pages slide with `src/design` springs, take
  `reduced`, guard touches during a slide, and hide inactive pages from screen readers
  (`importantForAccessibility="no-hide-descendants"`).
- **`StepProgress`** with the progressbar role, used by intake and Connect setup.
- **`OnboardingStep`** that combines `useLiftStyle`, `BandBlur` behind a `CtaButton`, the
  large-text fallback and the reading column.
- **A `BACK` event** that skips transient steps (`listen`, `interpret`) and can redo
  `type` → `ask` and `name` → `heard`.

M, high.

## 5. Permission asks

Xolace already asks at the moment of need: the microphone in Talk and Vent, notifications
from the daily-quote offer and Settings. Keep that. Don't add the "allow notifications"
screen some samples show during onboarding.

What's missing is the way back once someone has said no. See
[polish.md › D3](polish.md#d3-one-turn-it-back-on-sheet).

## Dropped (already as good or better)

- **Splash → staggered reveal** (CL `splash/`): the launch cover and `riseIn`.
- **Welcome carousels** (CL, SG): the Skia story is stronger.
- **Interest pickers and avatar creation** (BS `StepInterests`, avatar creator): intake v2's
  one-answer read replaces pick lists. Camper names and the Xolace face cover identity.
- **"Allow notifications" during onboarding** (SG registration): Xolace's contextual ask
  is better for this audience.
