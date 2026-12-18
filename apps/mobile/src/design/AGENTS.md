# Design: motion, fonts and themes

The rules for using motion, haptics and fonts anywhere in the app are in
`apps/mobile/AGENTS.md` ("Conventions", "Motion and haptics"). This is how this folder
implements them.

## Motion

`springs.ts` (the named springs, press and breath on Reanimated), `ease.ts` (their
react-native-ease twins), `ease-loops.ts`, `ease-breath.ts`, `entering.ts` (`riseIn`,
`fadeUp`) and `motion.ts` (loop timing for the hour). Why it is split this way:
`docs/adr/0003-mobile-design-system-and-ease-for-loops.md`. Night timing follows
`useSessionMode().isNight`, which is re-read when the app comes to the foreground.

- **Why Ease for loops:** a Reanimated loop writes props every frame, an Ease loop costs
  nothing at rest. Loops use `loopProps` and `loopOrSettle` (`ease-loops.ts`),
  `breathProps` and `usePhasedBreath` (`ease-breath.ts`). `fadeUpProps` and
  `stateTransition` exist only for the prototype pieces already on Ease; don't move
  another state-driven animation over.
- **Legacy Ease imports:** the legacy feature folders and two listed files predate
  `ease.ts` (`EASE_LEGACY_FILES` in `src/features/motion-imports.ts`, which only shrinks);
  move them over when their screens are redone.
- **Reduced motion:** `useEffectiveReducedMotion()` puts the in-app setting first and
  follows the OS when that is "system", while signed out and while preferences load. The
  OS value comes from one app-wide store (`src/lib/motion/os-reduced-motion.ts`), right
  from the first render. Reanimated's `useReducedMotion` is the OS value at launch only.
  Ease ignores Reduce Motion, so every Ease helper takes `reduced`: enters become the
  200 ms fade, loops rest at `from`. Reduced, `press()` applies its value at once.
- **Play as chosen:** Reanimated decides again for itself (`ReducedMotionConfig` in the
  protected layout, the OS elsewhere), which would snap a fade the helpers chose, or snap
  everything for someone who chose "full". So every animation the helpers start carries
  `reduceMotion: ReduceMotion.Never` (`PLAY_AS_CHOSEN` in `springs.ts`).
- **Ease 0.9 gotchas:** a loop restarts only on remount (key it with `useLoopRun(running,
  periodMs)`); a view mounted `paused` never starts its loop, so stop by settling, not
  `paused`; no `borderColor` (the border turns black: wrap a plain bordered `View`) and no
  `skewX`. argent's recorder misses Ease-only motion; record with
  `xcrun simctl io recordVideo`.

## Fonts and themes

- `fonts.ts` loads the faces: the theme pairs at launch (`useLaunchFonts`), a fixed face on
  the screen that draws it (`useFixedFaces`). A new face goes in `font-sources.ts`.
- `themes.ts` is the one theme registry. Adding a theme or a theme variable: the header of
  `scripts/themes/build.ts`.
