# iPhone Duo, foldables and large screens

Part of [UI polish from the sample apps](README.md). Paths without a repo tag are in
`apps/mobile`. Sources: NV (`duo-main`, Nimvo), T3 (`t3code-main/apps/mobile`, plus
`docs/internals/11_mobile-layout.md`), CL (`clarity-main`), SG (Signal Android), BS
(Bluesky).

Nothing here was tried on a Duo simulator. Each point comes from reading code and the
samples' notes. Confirm on a device before building.

## What the samples know about the Duo

| Posture | Size and signal |
|---|---|
| **Folded (cover screen)** | Compact, about 466×680 pt (NV `Tests/NimvoDisplayFit`) |
| **Open (inner screen)** | About 669×951 portrait, regular width. In landscape a vertical system rail takes side safe area. iOS 27.1 exposes it as `UITraitCollection.verticalBarEdge` (CL `modules/vertical-bar`) |
| **Half-open ("seated")** | A horizontal division around 455–495 pt. Signals: `reservedRegions(kind: .division)` and `UIHingeInteraction` (T3 `T3LayoutMetricsView.swift`, NV `AdaptiveWorkspace.horizontalFold`) |

Sheets and bars behave differently there:

- iOS moves the status bar above a sheet only at its largest detent.
- Navigation bars minimize on scroll by default.
- The tab bar floats as a pill that the app has to measure (T3 `bottomBarInset`).

## Where Xolace stands

| Setting | Today | Effect |
|---|---|---|
| `app.config.ts` | `requireFullScreen: true`, `orientation: "portrait"` | On the Duo's open screen, UIRequiresFullScreen is the likely cause of black bars. The config's own comment notes that iPadOS 26 resizable windows already ignore it |
| `AndroidManifest.xml` | `screenOrientation="portrait"`; target SDK 36 (React Native 0.88 default) | Android 16 ignores the orientation and resizability locks on displays 600 dp and wider. **Unfolded Galaxy and Pixel Folds and tablets already run Xolace in landscape and in resized windows** |
| Activity `configChanges` | includes `screenSize\|smallestScreenSize` | Good: folding doesn't restart the activity |
| `lib/wide-layout.ts` | `isWide` (shortest side ≥ 600), `columnPad`, `READING_WIDTH` 640 | Used by about 13 files (Explore, Lantern reader, Moments, Today rail, first-run). Talk, Vent, Reflect, Letters, intake, Connect and the settings kit stretch edge to edge |
| First-run | Board drawn at a fixed 390×844, never scaled down on phones | Overflows the folded cover screen (and the iPhone SE): [onboarding.md › 1](onboarding.md#1-first-run-fits-short-screens) |
| Window sizes | About 72 `useWindowDimensions` calls, no `Dimensions.get` | Good: they update when the window changes |

## Minimum to be "Duo-ready"

In order:

1. **First-run fits short windows.** Scale the board when `height < BOARD.h`; test at
   466×680 and 375×667. S, high.
2. **Drop `requireFullScreen`** together with step 1.
   - To stay portrait on phones, copy T3's
     `modules/t3-native-controls/ios/T3WorkspaceOrientationSubscriber.swift`: portrait
     everywhere, all but upside-down on windows with a hinge.
   - T3 only turns the key on for screenshot-capture builds.
   - S, high.
3. **Test Android landscape now.** It's live today, whatever the config says.
   - Run Today, Talk, Vent, intake and first-run on Pixel Fold and Pixel Tablet emulators
     (argent `fold`), in landscape and in split screen.
   - Android 16's opt-out manifest property is a stopgap that ends with target SDK 37;
     don't rely on it.
   - M, high.
4. **A reading column in the shared containers.**
   - A kit `<ReadingColumn>` on `columnPad`, at the root of Talk (transcript and
     composer), Reflect, Letters, intake, Connect thread and the settings-kit page.
   - BS centres in its `Layout.Content` above a breakpoint, and T3's layout doc keeps width
     branching in the shell, not in feature screens.
   - Base the column on window **width**, not the shortest side, which misreads split
     screen.
   - Cap `DetachedSheet` at about 480 pt, centred, on wide windows (today it's about
     1000 pt on an iPad).
   - M, medium; high once step 2 lands.
5. **Folding mid-flow keeps everything.** Fold during Talk, a Vent burn and the first-run
   story. Check there's no remount, drafts survive, and width-driven animations snap rather
   than slide.
   - NV `AdaptiveWorkspace.layoutChanged(snap:)` snaps on folds and rotations.
   - T3 `WelcomeIntro.tsx` measures only the vertical offset, because the rail changes the
     safe area mid-animation.
   - S, medium.
6. **Sheets and the tab bar.** On the Duo simulator, check that the status bar doesn't
   overlap `fitSheet` sheets.
   - T3 `src/native/sheet-surface.ts` always adds a full detent on iOS for this reason.
   - Replace the hard-coded `TAB_BAR_ROOM` (110 or 140, in `pieces-screen.tsx`,
     `insights-tab.tsx` and `follow-ups-tab.tsx`) with the measured tab-bar height.
   - S, low–medium.
7. **The side rail on custom bottom chrome.** Native tabs handle the rail themselves.
   - Custom chrome only knows the plain safe area: `MiniPlayerOverlay`, pinned CTAs,
     composers, `BandBlur` bars.
   - If the simulator shows overlap, port CL's `vertical-bar` module and
     `hooks/use-screen-insets.ts` as `lib/use-screen-insets.ts`.
   - M, low–medium.

Steps 1–4 and the [capture matrix](polish.md#f1-a-preview-capture-matrix) are the floor.
Steps 5–7 are checks that may cost nothing.

## Nice to have

### A posture signal

- A small Expo module plus `lib/device-posture`, exposing `{ hasHinge, sizeClass, fold }`.
- Keep the geometry in a pure, tested model, as T3 does in `src/lib/reserved-regions.ts`
  and `src/lib/device-type.ts` (`phone | duo-folded | duo-unfolded | pad`).
- On Android, wrap Jetpack WindowManager's `WindowInfoTracker` (T3 `T3FoldPostureModule.kt`,
  SG `WebRtcCallActivity.kt`).
- M. Needed by the two items below.

### Half-open "tabletop" Talk

- **Samples:** when seated, NV keeps the picture on the upright half and controls on the
  flat half. The fold sets the split, and bars keep clear of the hinge
  (`WorkspaceDeckMetrics.seatedReserve`). SG moves call controls below the hinge.
- **For Xolace:** Flux's face and live captions above the fold, the transcript, mute, end
  and composer below. The phone stands on a table like a small companion.
- **Second candidate:** Sit-with-this breathing, the face up top and the breath guide
  below.
- M. A signature moment for a small audience.

### Two panes on wide windows

- **Samples:** RC `useMasterDetail.tsx` decides by live window width, so it adapts to Split
  View. SG Android has `ListDetailNavDisplay`. T3's shell treats the router stack as layout
  state.
- **Candidates:**
  - the Connect chats list beside the open thread (most useful)
  - Letters shelf beside a letter
  - Moments list beside a moment
  - Settings home beside a page
- **With it:** Enter-to-send for hardware keyboards (MM `useHardwareKeyboardEvents`).
- L.

### Duo-only details

- NV draws the Duo glyph in its device symbol on a Duo and has a Duo-only "Origami" medal.
- A Duo-aware badge or Kindling note would fit Xolace's arrivals. Do it only after the
  floor is in.
