# @xolace/mobile

Expo SDK 58 app (iOS + Android) on Expo Router, Clerk (`@clerk/expo`) and Convex.

## Commands

- Dev server: `bun run dev:mobile` from the root (`expo start --clear`); in a worktree
  add `-- --port <metro from .xolace/ports.json>`.
- Native dev build (needed after adding a native module): `bun run ios:dev` /
  `bun run android:dev`. `APP_VARIANT` (development/preview/production) picks the
  bundle id (`com.xolaceincorg.xolace.dev` / `.preview` / base); plain `ios` /
  `android` build the production id.
- Typecheck: `bun run check-types` here (incremental: a no-change rerun takes seconds;
  `rm -rf node_modules/.cache/tsc` forces a cold one).
- Tests: `bun run test` here (vitest, node + RN stubs in `vitest.setup.ts`).
- E2E: `bun run e2e -- --device <udid>` here (Argent 0.35, `.argent/e2e`). Guide:
  `docs/testing/mobile-e2e.md`.

## Boundaries

- May import: `@xolace/backend/api`, `@xolace/backend/dataModel`,
  `@xolace/backend/shared`, and the client-safe backend modules listed in
  `src/features/backend-imports.ts` (enforced by `import-cycles.test.ts`). Nothing
  else from the backend. Read refusals with `convexErrorCode()`, never by message.

## Conventions

- **Text:** `AppText` (`src/components/shared/app-text`), never `Text` from `react-native`
  (Biome `noRestrictedImports`, `biome.json`). New code always passes a `variant` (`type-<variant>`, in `src/design/type.ts`);
  `weight` and `italic` pick the theme's role. Without a `variant` AppText is the old
  one, kept for the screens the redesign hasn't replaced.
- **Fonts:** each theme picks a font pair (`fonts` in `src/design/themes.ts`). Outside
  AppText use the role classes (`font-normal`, `font-semibold`, `font-display-bold`,
  `font-italic` …), the fixed faces (`font-mirror`, `font-letter`, `font-reader`,
  `font-poster` …) or `useThemeFaces()` for style-only props. Each weight is its own
  family: no bold or numeric `fontWeight`, no italic `fontStyle` (`tools/biome/no-faked-font-style.grit`).
  `src/design/fonts.ts` loads them: the pairs at launch (`useLaunchFonts`), a fixed face
  on the screen that draws it (`useFixedFaces`). Switch themes only through
  `setThemeWithFonts`. A new face goes in `font-sources.ts`. `cn` (`src/lib/cn.ts`)
  treats every `font-*` face as one group, so a later face class replaces an earlier one.
- **Images:** `expo-image` only (same Biome rule).
- **Styling:** Uniwind `className`; `cn()` to merge, `tv()` for variants.
  `StyleSheet.create()` only when unavoidable. Inline dynamic styles are fine. Use the
  shape and space tokens in `global.css` (`rounded-row`, `rounded-tile`, `rounded-card`,
  `rounded-hero`, `p-gutter`, `gap-module`, `mt-section`, `shadow-card`).
- **Colors:** CSS variables (`--background`, `--foreground`, `--accent`, ...), never
  hex, even inline; `useThemeColor` from `heroui-native` for JS values. Every theme
  defines the same variables. A Biome plugin (`tools/biome/no-hex-color.grit`) flags hex
  string literals outside the files `apps/mobile/biome.json` exempts. A fixed palette is
  only for a "printed object" surface that looks the same in every theme (the poster,
  Today's sky, the check-in's paper …), still as tokens in `global.css`; its file goes on
  that exempt list, which is the list of such surfaces.
- **Themes:** one registry, `src/design/themes.ts`; never hand-write a theme name
  list or `${id}-${mode}`. Adding a theme or a theme variable: the header of
  `scripts/themes/build.ts`. Never rename a theme id or drop a variant: users have them
  saved (`preferences.colorTheme`, the store's `previousTheme`). Switch themes through
  `themeVariant(id, mode)`, `oppositeVariant`, `NIGHT_VARIANT`, `findVariant`.
- **UI kit:** the shared kit ("Shared kit" below) first, then HeroUI Native; bottom
  sheets via `@gorhom/bottom-sheet`, sheets that are routes via `fitSheet`.
- **Connection:** `useOffline()`, `useCantReachXolace()` and `useReach()` from
  `src/lib/connection/use-connection.ts` (one model, 3 s grace, root glossary's words).
  Copy says "offline" only when the device is (`useReach()`). Nothing outside
  `src/lib/connection` reads NetInfo (Biome `noRestrictedImports`) or Convex's connection state. The root "You're offline." banner is a host
  (`features/offline-banner/`); a screen with its own connection message calls
  `useClaimOfflineMessage()` (`src/lib/connection/use-offline-claim.ts`) and the banner
  hides while that screen is focused. A screen whose data hasn't arrived wraps its spinner or
  skeleton in `<Loading>` (`src/components/shared/loading.tsx`): the placeholder while Xolace
  can be reached, "Can't load this right now." once it can't, never a timeout of its own.
- **Convex reads with user-driven args** (paging, filters, tabs): `useStableQuery` /
  `useStablePaginatedQuery`, so the UI doesn't blank while new args load.
- **Reanimated:** `.get()` / `.set()` on shared values, never `.value`
  (`tools/biome/no-shared-value-dot-value.grit`: catches a value the same file creates).
- **Xolace+ status:** `usePlusEntitlement().status` is `"loading" | "plus" | "free"`
  (`PlusStatus`, `features/purchases/plus-status.ts`). While `"loading"`, never lock,
  upsell, track as free or revoke; draw a neutral state. `isPlus` is only for
  Plus-only queries and rendering.
- **Unused code:** an export kept on purpose before anything uses it gets a
  `/** @public <why> */` tag (knip, `knip.jsonc`).
- **Files** under ~200 lines; imports via the `@/` alias (`@/*` → `./src/*`; `@/assets/*` and `@/modules/*` keep their top-level folders).

## Feature shape

Every feature folder created from now on (each redesigned screen's folder and any new
feature) has this shape, and so does every old one a screen PR or a sweep reworks. The closest
example today is `src/features/reach-me-on/`'s model, data hooks and tests; its
`components/` folder is the legacy layout.

```
src/features/<feature>/
  copy.ts                  every user-facing string, as one object
  <feature>-model.ts       pure: data in, what to show out. No React, no Convex
  <feature>-model.test.ts
  use-<feature>.ts         the data hook: the one file that calls Convex, PostHog, the toast
  <screen>-data.tsx        the screen's provider: its { state, actions } type, the context,
                           use<Screen>(), and <Screen>Data, which fills it from the data hook
  <feature>-screen.tsx     composes the parts, which read the provider (~100 lines)
  screens.ts               its entries in the (protected) stack
  <area>/                  parts, named for the screen area they draw (hero/, link-steps/)
  dev/                     fixtures, and states.tsx: the screen's dev states
  AGENTS.md                only for rules the code can't show
```

- **Data hook.** Returns `{ state, actions }`; errors, retries, analytics and toasts
  live there, so parts only draw. A big feature has one per screen. Its second
  adapter is the fixtures in `dev/`, which feed tests and dev states (see "Dev states").
- **Model.** Whatever turns data into what to show is a pure function in the model,
  tested with vitest: the fastest feedback in the app.
- **State.** Server truth: Convex, through the data hook. Device-only for one feature:
  that feature, via `src/lib/storage/unified-storage.ts`. App-wide (theme, account
  flags): `src/store`. One screen's UI: `useState`, or the feature's provider when
  parts share it.
- **Folders by area.** Sub-folders name a part of the screen; a part and its hook sit
  together. A big feature splits by screen (`letters/{write,read,shelf}/`), with the
  pieces they share at its root.
- **Names.** The root glossary's words in file, function and type names. A new folder
  takes its final name directly (`today`, `you`, `letters`); where an old folder holds
  the name (`reflect`, `settings`, `session-end`…), the screen PR replaces it in place.
  No `<name>-v2` folders.
- **Replacing old code.** There is no flag: a screen PR points the route shim at the new
  screen and deletes the old screen code it replaces, plus anything only that code used.
  New code never imports an old folder (one still on `LEGACY_FEATURES`), and old code
  never imports a ported one; the PR that replaces or deletes a folder takes it off the
  list. When a folder is replaced in place while other old screens still use parts of
  it, the same PR first moves those parts down a layer (`src/lib`,
  `src/components/shared`), so nothing imports a half-replaced folder.
- **Composition.** Features meet in routes, not screens, and never import each other in
  a loop: hubs (`settings`, `reflect`) import the features they compose, never the
  reverse. A ported feature imports only itself, lower layers (`src/lib`,
  `src/components/shared`, kits in `src/components/<kit>`) and `SHARED_FEATURES`. A piece
  two features need moves down a layer, to the feature that owns the concept or to
  `src/lib` / `src/components/shared`. A shared module holds no screens and imports no
  other feature: `purchases` is the entitlements module (`usePlusEntitlement`,
  `usePaywall`), and a paywall that needs feature data gets it as a prop from its route
  (Xolace+'s first look and paywall are `plus`).
- **Root screens.** A feature's stack entries and options go in its `screens.ts`;
  `src/features/navigation/root-screens.ts` spreads them.
- **Enforced** by `src/features/import-cycles.test.ts` (its failure lists the imports to
  move) for every folder not on `LEGACY_FEATURES` in `feature-shape.ts` or
  `SHARED_FEATURES`; `bun run check:changed` warns on changed `.ts` and `.tsx` files over
  200 lines. Porting a prototype screen: the `port-screen` skill.

## Dev states

A dev build opens any registered screen state on fixtures, with no backend and no data set
up by hand: `xolace://dev/<feature>/<state>`, or Account › Dev tools › Dev states for the
list. Dev builds only, signed in and past intake (the routes sit in `(protected)`). The
worked example is `reach-me-on`: `reach-sheet-data.tsx` and `dev/`.

- **Provider.** A screen and its parts read data and act only through the feature's
  provider (`<screen>-data.tsx`, `use(Context)`): no part calls a data hook, Convex,
  PostHog, the toast or a store that acts (the paywall) itself. Hooks that only draw
  (theme colours, layout, a part's own `useState`) stay in the part. The route wraps
  the screen in `<Screen>Data`, which fills the provider from the data hook; a dev
  state fills it from fixtures. Same `{ state, actions }` type, so the screen can't
  tell, and a tap in a dev state never reaches the backend. A fixture's actions do
  nothing unless the state needs a tap.
- **Add a state:** one entry in `devStates` in the feature's `dev/states.tsx`
  (`DevState`, `src/dev/dev-state.ts`: `id`, `title`, `Screen`, optional header
  `options`), with literal string ids. `src/dev/discovered.ts` finds every
  `dev/states.tsx` with `require.context`, so nothing central changes. Fixtures sit
  beside it in `dev/`; the tests import them too. A big feature's `dev/` per screen
  folder all register under the feature, may share each other's fixtures, and keep ids
  unique across the feature.
- **Open one:** argent `open-url` or `xcrun simctl openurl <udid>
  xolace://dev/<feature>/<state>`. A state with `headerShown: false` has no back
  button: swipe back on iOS, system back on Android.
- **Release builds** have none of it: route shims reach `src/dev` only through
  `__DEV__ ? require(...) : null`, which Expo's transform removes, and a feature's `dev/`
  is imported only from its own `dev/` folders and `src/dev`. `import-cycles.test.ts`
  fails on anything else.

## The root guard

`src/app/_layout.tsx` shows one of five groups, decided by `rootGate`
(`src/features/navigation/root-gate.ts`, a pure function with its tests): `(first-run)`
(promise, story, sign-in) while signed out, `(intake)` until onboarding is complete, then
`(protected)`, with `(cant-reach)` in place of the gate's spinner once Xolace can't be
reached, and `(update-required)` over all of them while the app is below its store's
minimum supported version. Change who sees what there and in its tests, never with a `<Redirect>` in a
screen (`navigation/protected-navigation.test.ts`). `seatHeld` (the store) keeps `(first-run)` up for the seated moment after a sign-in;
the sign-in hook releases it, and an onboarded account goes straight to `(protected)`.
The launch cover and native splash sit before the guard and aren't first run's.

## Signing in as an agent

Dev and `e2e` builds open `xolace://e2e-sign-in[?reset=1][&onboarded=1]` from any state: it
signs a Clerk `+clerk_test` address in with the fixed code, through the same `runSignIn` as
the seat buttons. `reset=1` makes it a brand-new account (needs `E2E_ENABLED=1` on the
deployment), `onboarded=1` finishes intake so it lands on Today. Use it whenever a task
needs a signed-in app; never sign in with a real Apple or Google account. Details and
limits: `docs/testing/mobile-e2e.md`.

## The launch cover

`src/features/launch/` draws the native splash again on the first JS frame and stays up while
anything at launch is loading, then fades over the first screen. A step that loads at launch
never draws a loader: it calls `useLaunchHold(active, reason)`, or renders
`<LaunchHold reason />` in place of its content, which holds the cover at launch and after it
shows a quiet spinner. Native appearance stays on the phone's setting until the cover leaves:
`src/lib/native-appearance.ts` is the only writer of the theme and native appearance
(`applyTheme`, behind `setThemeWithFonts`; `setNativeAppearance`), and
`theme-switch.test.ts` fails if another file calls `Uniwind.setTheme` or
`Appearance.setColorScheme`. Replay each launch path in a dev build:
`xolace://dev/launch/<state>`.

## Tabs and the root seams

The tabs are Today · Explore · Connect · You (`TABS`, `src/features/navigation/tabs.ts`,
drawn by `components/app-tabs.tsx`). Today is the landing: "/" (where sign-in, intake and
old links arrive) hands over to `/today` at once (`(protected)/index.tsx`, `ReturnTo`), so
the tabs are the bottom of the stack. Home is `dismissTo("/today")` (`LANDING`,
`src/lib/landing.ts`); Reflect is `/reflect`, pushed over the tabs. What greets someone
coming back is `features/coming-back/`, composed on Today's route; nothing opens the
check-in on its own. Where a screen PR adds to the shell:

- **A tab's content:** its route shim, `src/app/(protected)/(tabs)/<tab>/index.tsx`,
  renders the tab's screen. The tab's label and icon are its `TABS` entry.
- **A root screen:** an entry in the feature's `screens.ts` (see "Root screens").
- **A host:** an entry in `ROOT_HOSTS` (`src/features/navigation/hosts.ts`). A host is a
  component the `(protected)` layout keeps mounted above the stack while someone is
  signed in: it listens and renders nothing, or draws over every screen (the arrivals
  moment). It is not a route and has no options; a host that opens a screen navigates to
  that screen's route. Hosts are siblings after the native stack, so they can't draw over
  a natively presented screen (the player, a form sheet) and position themselves
  absolutely. The layout maps the list; don't edit its lines.
- **A path that moved:** an entry in `MOVED` (`src/features/navigation/moved-paths.ts`),
  its `MovedRoute` shim at the old path (plus `[...rest]` for subpaths) and an entry in
  `navigation/screens.ts`; `moved-paths.test.ts` checks all three.
- **Navigating to a route that may already be in the stack** (a tab, Reflect): use
  `<ReturnTo href />` (`src/lib/return-to.tsx`) or `router.dismissTo`, never `<Redirect>`,
  `router.replace` or `router.navigate`: those stack a second copy. Routes in
  `(protected)` fail `navigation/protected-navigation.test.ts`; feature code isn't checked.
  Notification taps follow the same rule (`notificationTapPlan`: home is `dismissTo("/today")`,
  except on a held screen in `src/lib/held-routes.ts`, where a tap tears nothing down).

## Shared kit

The redesign's shared pieces live in `src/components/shared/`, the settings kit in
`src/components/settings-kit/`, the keyboard helpers in `src/lib/keyboard/`. Where
production had its own version, new code uses the kit's; the old one stays only for the
screens that already use it, which move over in cleanup (C1). `src/features/kit-imports.ts`
(run by `import-cycles.test.ts`) fails when ported folders, `src/design` or the kit import an
older piece.

| Need | New code | Old screens only |
|---|---|---|
| Press feedback | `PressScale` (.96, cards .98, Press curve, optional `haptic`) | heroui `PressableFeedback` |
| Toast | `toast(message, opts)`, called from the data hook | heroui `useToast` |
| Segments | `Segmented` (SwiftUI on iOS, Material 3 on Android) | `SegmentedControl` |
| Form sheet | `fitSheet` (`src/lib/root-screen.ts`: fits its content, grabber, 40 pt, surface) | — |
| Native header | `useHeaderOptions()` (`src/lib/header-options.ts`, theme faces) | `useLargeHeaderOptions` |

- **Filled buttons** are `GlassButton` (`fill`: `foreground`, `accent`, or the solid
  `secondary`), never a `PressScale` with `bg-foreground`/`bg-accent`: tinted Liquid Glass
  on iOS 26+, a solid fill elsewhere. Same `className`, minus the `bg-*`; it moves padding,
  alignment and corners onto the glass. Not inside another `GlassView` (nested glass
  doesn't render). `CtaButton` is the full-width one.
- **Settings kit:** every settings-like page builds from it, never its own rows. Row
  measures live in `settings-layout.ts` (`S`, `ROW`); change them there.
- **The Xolace face** is a kit: `src/components/xolace-face/`. Where it may appear:
  `docs/plan/xolace-face-placements.md`.
- **Colours for native views and SVG:** `useTokenColor("danger-ink")`. Native views go in
  `ThemedHost`, which passes the theme's light or dark (`useScheme()`, `src/design/scheme.ts`).
- **Icons:** `Icon` takes an SF Symbol name, or `{ ios, android }` to draw on Android too.
  Give the kit's callers both.
- **Third-party components with `className`** come from `styled.ts` (`LinearGradient`,
  `Image`, `BlurView`), wrapped once.
- **Keyboard:** `useKeyboardLift` / `useLiftStyle` or `KeyboardSpacer` keep a bar 12 pt over
  the keyboard; `useKeyboardShown` for layout that switches.
- **Toast rule:** `toast()` counts as a backend side effect (`feature-shape.ts`), so in a ported
  folder only `use-*.ts` calls it.
- **Before first use:** a kit file nothing imports yet is a knip `entry` (`knip.jsonc`) and
  its exports carry `@public`. The first screen that imports it deletes its line there.

## Motion and haptics

The redesign's motion lives in `src/design/`: `springs.ts` (the named springs, press and
breath on Reanimated), `ease.ts` (their react-native-ease twins), `ease-loops.ts`,
`ease-breath.ts`, `entering.ts` (`riseIn`, `fadeUp`) and `motion.ts` (loop timing for the
hour). Why it is split this way: `docs/adr/0003-mobile-design-system-and-ease-for-loops.md`.
Night timing follows `useSessionMode().isNight`, which is re-read when the app comes to
the foreground.

- **Ease for loops only.** An infinite loop goes on Ease (`loopProps`, `loopOrSettle` in
  `ease-loops.ts`; `breathProps`, `usePhasedBreath` in `ease-breath.ts`): a Reanimated loop
  writes props every frame, an Ease loop costs nothing at rest. Enters, fades, presses,
  colour toggles, chips and swaps stay on Reanimated. `fadeUpProps` and `stateTransition` exist only for the prototype pieces
  already on Ease; don't move another state-driven animation over.
- **`src/design/ease.ts` is the only import of `react-native-ease`**, types included. The
  legacy feature folders and two listed files predate it (`EASE_LEGACY_FILES` in
  `src/features/motion-imports.ts`, which only shrinks); move them over when their screens
  are redone.
- **Reduced motion:** read `useEffectiveReducedMotion()` and pass it as `reduced`. It puts
  the in-app setting first and follows the OS when that is "system", while signed out and
  while preferences load. Never use Reanimated's `useReducedMotion` (the OS value at launch).
  The OS value comes from one app-wide store (`src/lib/motion/os-reduced-motion.ts`), right
  from the first render. Ease ignores Reduce Motion, so every Ease helper takes `reduced`:
  enters become the 200 ms fade, loops rest at `from`. Reduced, `press()` applies its value
  at once.
- **Play as chosen.** Reanimated decides again for itself (`ReducedMotionConfig` in the
  protected layout, the OS elsewhere), which would snap a fade the helpers chose, or snap
  everything for someone who chose "full". So every animation the helpers start carries
  `reduceMotion: ReduceMotion.Never` (`PLAY_AS_CHOSEN` in `springs.ts`). Do the same in any
  animation you write that already took `reduced` into account.
- **Ease 0.9 gotchas:** a loop restarts only on remount (key it with `useLoopRun(running,
  periodMs)`); a view mounted `paused` never starts its loop, so stop by settling, not `paused`;
  no `borderColor` (the border turns black: wrap a plain bordered `View`) and no `skewX`.
  argent's recorder misses Ease-only motion; record with `xcrun simctl io recordVideo`.
- `src/features/import-cycles.test.ts` enforces the import and reduced-motion rules for
  `src/design`, `src/components/shared` and every non-legacy feature.
- **Haptics:** `@/lib/haptics` only (iOS CoreHaptics patterns, Pulsar presets on Android),
  or a Pulsar `Presets.*` call where production uses one; never a second vocabulary
  (`expo-haptics` fails Biome `noRestrictedImports`). A preset played straight from a tap belongs in the `preloadPresets` list in
  `src/app/_layout.tsx`.

## Home-screen widget

Two kinds on `expo-widgets` (pinned exact) through `app.config.ts`: `"Xolace"`
(`src/lib/widgets/widget-kind.ts`) and the iOS-only `"XolaceQuickAction"`. Spec: #950;
what it may show: ADR 0005. How each part works is in its file's header
(`src/lib/widgets/`, `src/features/widgets/`, `modules/widget-info/`).

- **Layouts** (`src/lib/widgets/*-widget.{ios,android}.tsx`) are `'widget'` functions
  that run in the widget's own runtime and start with `'use no memo'`. Anything they
  import is bundled by a Metro config that resolves **relative imports only** (an `@/`
  import becomes an empty module). `xolace-widget.tsx` is the web/type stub.
- **What leaves the app** is `WidgetPayload` (`src/lib/widgets/payload.ts`): display-ready
  strings and colours only. `widget-model.test.ts` pins the keys; a new key goes in both.
- **Sign-out:** every Clerk sign-out goes through `clearingWidget(signOut)`, which draws
  the neutral "Open Xolace" first (`widget-sign-out.test.ts`).
- **Testing widget settings:** the iOS 26.5 simulator ignores every widget setting
  (each AppEnum resolves to nil, so the layout gets the default), for both kinds. Our
  code is not the cause. Test settings on an iOS 27.1 simulator or a device.
- **Patch:** `patches/expo-widgets@<version>.patch` (root `patchedDependencies`) passes
  Android's widget size to the layout as `widgetSize` (#957), keeps an `openURL` tap in
  this app (`setPackage`: every variant shares the `xolace` scheme), and resolves the
  project root through `realpath` for the layout registry (bun's isolated linker symlinks). Bumping
  `expo-widgets`: `bun patch expo-widgets`, re-apply, `bun patch --commit`, and drop
  whatever upstream has merged.
- **Verify:** native change, so a fresh dev build (`APP_VARIANT=development expo prebuild
  -p ios` / `-p android`, then `expo run:*`). Add the widget from the home screen, sign in
  with the agent link, check small, medium and large in light, dark and the largest text
  size, tap the widget and Vent (`?from=widget` in the opened URL), sign out (neutral).
  Simulators can't prove real-device refresh timing or link-on-tap on a real launcher.

## Release

What ships where: `.agents/rules/release.md`.

- Every variant's `runtimeVersion` is `{ policy: "fingerprint" }`; store builds from
  before the switch (shipped `1.14.0`) get no fingerprint-runtime OTAs, and nor do
  `preview` builds made before preview switched (1.18.0).
- `release/production-guard.ts` fails a production build or export on test config: fix
  the EAS `production` environment, never the guard, unless the rule itself is wrong.

## Gotchas

- After bumping a package Metro resolves specially (uniwind, react-native), restart
  Metro with `--clear`. `expo run:ios` keeps the old cache, which can keep serving the
  previous version's files (seen as a `get NativeModules` stack overflow on uniwind 1.12).
- When done on a simulator, stop the argent sessions you started, naming your devices
  (`devices: [...]`); this repo wants them stopped, over argent's default of leaving
  them running for reuse.
