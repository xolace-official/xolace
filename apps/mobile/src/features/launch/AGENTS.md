# The launch cover

This folder draws the native splash again on the first JS frame and keeps it up while
anything at launch is loading, then fades it over the first screen.

- A step that loads at launch never draws a loader: it calls `useLaunchHold(active,
  reason)`, or renders `<LaunchHold reason />` in place of its content, which holds the
  cover at launch and after it shows a quiet spinner.
- Every launch reports how long each step took (`src/lib/launch-steps.ts`): as params on Observe's
  time to interactive, and on `launch_cover_timeout`. A new step that holds the cover calls
  `useLaunchStep(step, done)`.
- Native appearance stays on the phone's setting until the cover leaves.
  `src/lib/native-appearance.ts` is the only writer of the theme and native appearance
  (`applyTheme`, behind `setThemeWithFonts`; `setNativeAppearance`), and
  `src/design/theme-switch.test.ts` fails if another file calls `Uniwind.setTheme` or
  `Appearance.setColorScheme`.
- The launch cover and native splash sit before the root guard and aren't first run's.
- Replay each launch path in a dev build: `xolace://dev/launch/<state>`.
