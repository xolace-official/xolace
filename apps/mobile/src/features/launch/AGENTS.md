# The launch cover

This folder draws the native splash again on the first JS frame, sets its dots adrift, and
keeps it up while anything at launch is loading. Then the dots land as Today's sun or moon,
or hand over to the first run's.

- A step that loads at launch never draws a loader: it calls `useLaunchHold(active,
  reason)`, or renders `<LaunchHold reason />` in place of its content, which holds the
  cover at launch and after it shows a quiet spinner.
- **Where the dots land** is what the route in view says with `useLaunchLanding(landing)`. A
  route that says nothing gets a plain fade, and so does Reduce Motion.
- **The same dots are in three places**: the native picture, the cover and the first run's
  opening, all from `src/lib/loose-dots/`. After changing them, run `bun run launch-art` and
  make a new native build: an update can't change the native picture.
- A screen with its own status bar mounts it only once the cover has left
  (`useLaunchRevealed`), or its icons show on the cover's ground.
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
