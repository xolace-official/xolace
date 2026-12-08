# @xolace/mobile

Expo SDK 58 app (iOS + Android) on Expo Router, Clerk (`@clerk/expo`) and Convex.
Moved in from `xolace_app` in Phase 2 (`src/`, `assets/`, `modules/`,
`app.config.ts`, `eas.json`).

## Commands

- Dev server: `bun run dev:mobile` from the root (`expo start --clear`); in a worktree
  add `-- --port <metro from .xolace/ports.json>`.
- Native dev build: `bun run ios` / `bun run android` (needed after adding a native module).
- Add an Expo package: `bunx expo install <pkg>` (picks the SDK-compatible version).
- Check: `bun run check:changed` from the root; `bun run check-types` here (incremental:
  a no-change rerun takes seconds; `rm -rf node_modules/.cache/tsc` forces a cold one).
- Tests: `bun run test` here (vitest, node + RN stubs in `vitest.setup.ts`).
- E2E: `bun run e2e -- --device <udid>` here (Argent 0.35, `.argent/e2e`). Guide:
  `docs/testing/mobile-e2e.md`.

## Boundaries

- May import: `@xolace/backend/api`, `@xolace/backend/dataModel`,
  `@xolace/backend/shared`, and the client-safe backend modules listed in
  `src/features/backend-imports.ts` (enforced by `import-cycles.test.ts`). Nothing
  else from the backend. Read refusals with `convexErrorCode()`, never by message.
- Must not import: `@xolace/ui` (web-only), other apps, `api.admin.*`.
- One React / React Native / expo-modules-core copy: see `.agents/rules/expo-monorepo.md`.

## Conventions

- **Text:** never `Text` from `react-native`; use `AppText` (`src/components/shared/app-text`).
  New code always passes a `variant` (`type-<variant>`: `display`, `title`, `headline`,
  `body`, `callout`, `footnote`, `caption` … in `src/design/type.ts`); `weight` and
  `italic` pick the theme's role. Without a `variant` AppText is the old one (body face,
  size from classes), kept for the screens the redesign hasn't replaced.
- **Fonts:** each theme picks a font pair (`fonts` in `src/design/themes.ts`, pairs in
  `src/design/font-pairs.ts`: Bricolage/Figtree, Space Grotesk/DM Sans, Nunito). Outside
  AppText use the role classes (`font-normal`, `font-semibold`, `font-display-bold`,
  `font-italic` …), the fixed faces (`font-mirror`, `font-letter`, `font-reader`,
  `font-poster` …) or `useThemeFaces()` for style-only props. Never a numeric
  `fontWeight` or `fontStyle: "italic"` with them: each weight is its own family.
  `src/design/fonts.ts` loads them: the pairs at launch (`useLaunchFonts`), a fixed face
  on the screen that draws it (`useFixedFaces`). Switch themes only through
  `setThemeWithFonts`. A new face goes in `font-sources.ts`. `cn` (`src/lib/cn.ts`)
  treats every `font-*` face as one group, so a later face class replaces an earlier one.
- **Images:** `expo-image` only.
- **Styling:** Uniwind `className`; `cn()` to merge, `tv()` for variants.
  `StyleSheet.create()` only when unavoidable. Inline dynamic styles are fine.
  Shape and space tokens (`global.css`): `rounded-row` 12, `rounded-tile` 20,
  `rounded-card` 24, `rounded-hero` 36 (all continuous corners), `p-gutter` 16,
  `gap-module` 14, `mt-section` 22, `shadow-card`.
- **Colors:** CSS variables (`--background`, `--foreground`, `--accent`, ...), never
  hex, even inline. A Biome plugin (`tools/biome/no-hex-color.grit`) flags hex
  string literals outside the files `apps/mobile/biome.json` exempts; a new fixed
  palette's file goes on that list. Every theme defines the same variables. `useThemeColor` from
  `heroui-native` for JS values. A fixed palette is allowed only for the listed
  "printed object" surfaces (quotes poster, vent, first run, Lantern reader pages, Talk's
  voice orbs, look glows, aurora and leave scrim, Today's sky and light, Today's
  Reflect-card doors and light, Today's kindling and campfire firelight, the kindling
  screen's road, stop tints and the tend's light, Connect's avatar art and Xolace flame,
  Reflect's sky and light, Letters' paper and ember, the launch cover's splash colours,
  Coming back's month-prompt rose and banner, the check-in's paper and answer cards,
  the rating screen's ember scene, a piece's default cover),
  still as tokens in `global.css`. Today's sky is the hour's,
  not the theme's, and its gradient stops stay strings in `features/today/sky/` because
  worklets interpolate them. A piece's cover is tinted by a hue from its id, so its stops
  are computed `hsl()` strings (`coverColors` in `src/lib/piece-cover.ts`, drawn by the kit's `PieceArt` for the cards and the player); only
  its ink is a token. Connect's art is content a person or the brand wears, the
  same in every theme. First run's colours are `first-run-*` tokens too; only the
  colours a worklet mixes per frame stay RGB triplets, in `features/first-run/first-run-palette.ts`.
  The home-screen widget's frosted look (colour fields, glass, ink) is a fixed palette
  too, the same in every theme, and stays hex in its two layouts and
  `scripts/gen-widget-art.ts`: a layout runs in the widget's own runtime, which can't
  read variables or import anything, and Android's fields are baked images. Only the
  themed colours it shares with the app travel in `WidgetPayload.palette`.
- **Themes:** one registry, `src/design/themes.ts`; never hand-write a theme name
  list or `${id}-${mode}`. To add a theme: add an entry to `THEMES` with only the
  values it changes (production-style palettes go in `src/design/theme-values.ts`),
  run `bun run themes` here, restart Metro with `--clear` (`extraThemes` is read at
  start; it rewrites `src/uniwind-types.d.ts`), commit the regenerated
  `src/themes/themes.generated.css`, `src/design/theme-names.generated.json` and the
  type files (`src/themes/type.generated.css`, `src/design/type-classes.generated.ts`).
  The generator (`scripts/themes/build.ts`) fills shared values, derives the
  redesign's extras (`subtle`, `*-ink`, `*-wash`, `heavy-*`, `glass` …) and stops if
  a variable is missing or undeclared; its test fails if the committed files drift.
  A new variable: add it to `REQUIRED` there and map a class name in `global.css`.
  Never rename a theme id or drop a variant: users have them saved
  (`preferences.colorTheme`, the store's `previousTheme`). Switch themes through
  `themeVariant(id, mode)`, `oppositeVariant`, `NIGHT_VARIANT`, `findVariant`.
- **Platform code:** `.ios.tsx` / `.android.tsx` / `.web.tsx`; Uniwind `ios:`/`android:`.
- **UI kit:** the shared kit ("Shared kit" below) first, then HeroUI Native; bottom
  sheets via `@gorhom/bottom-sheet`, sheets that are routes via `fitSheet`.
- **State:** see "Feature shape". Backend calls live in the feature's `use-*.ts` data
  hook, never in components.
- **Connection:** `useOffline()`, `useCantReachXolace()` and `useReach()` from
  `src/lib/connection/use-connection.ts` (one model, 3 s grace, root glossary's words).
  Copy says "offline" only when the device is (`useReach()`). New code never reads NetInfo
  or Convex's connection state itself. The root "You're offline." banner is a host
  (`features/offline-banner/`); a screen with its own connection message calls
  `useClaimOfflineMessage()` (`src/lib/connection/use-offline-claim.ts`) and the banner
  hides while that screen is focused. A screen whose data hasn't arrived wraps its spinner or
  skeleton in `<Loading>` (`src/components/shared/loading.tsx`): the placeholder while Xolace
  can be reached, "Can't load this right now." once it can't, never a timeout of its own.
- **Convex reads with user-driven args** (paging, filters, tabs): `useStableQuery` /
  `useStablePaginatedQuery`, so the UI doesn't blank while new args load.
- **Reanimated:** `.get()` / `.set()` on shared values, never `.value`.
- **Feature layering:** feature folders never import each other in a loop.
  Hubs (`settings`, `reflect`) import the features they compose; those features
  never import back. A piece two features share moves down: to the feature that owns
  the concept, or to `src/lib` / `src/components/shared`. `purchases` is the
  entitlements module (`usePlusEntitlement`, `usePaywall`) and imports no other
  feature; a paywall that needs feature data gets it as a prop from its route.
  `src/features/import-cycles.test.ts` enforces all three, and its failure lists
  the imports to move.
- **Xolace+ status:** `usePlusEntitlement().status` is `"loading" | "plus" | "free"`
  (`PlusStatus`, `features/purchases/plus-status.ts`). While `"loading"`, never lock,
  upsell, track as free or revoke; draw a neutral state. `isPlus` is only for
  Plus-only queries and rendering.
- **Unused code:** `bun run knip` from the root (config in `knip.jsonc`). An
  export kept on purpose before anything uses it gets a `/** @public <why> */` tag.
- **Files** under ~200 lines; imports via the `@/` alias (`@/*` → `./src/*`; `@/assets/*` and `@/modules/*` keep their top-level folders).
- **Variants:** `APP_VARIANT` (development/preview/production) picks the bundle id
  (`com.xolaceincorg.xolace.dev` / `.preview` / base). Plain `ios`/`android` builds the
  production id; use the variant scripts.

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
- **Composition.** Features meet in routes, not screens: a ported feature imports only
  itself, lower layers (`src/lib`, `src/components/shared`, kits in
  `src/components/<kit>`) and `SHARED_FEATURES` (`purchases`). A piece two features
  need moves down a layer. A shared module is neither old nor ported: it holds no
  screens (Xolace+'s first look and paywall are `plus`), so the screen rules don't
  apply to it, and it imports no other feature.
- **Root screens.** A feature's stack entries and options go in its `screens.ts`;
  `src/features/navigation/root-screens.ts` spreads them.
- **Enforced** by `src/features/import-cycles.test.ts` for every folder not on
  `LEGACY_FEATURES` in `feature-shape.ts` (the old folders: `REPLACED_FEATURES`, which
  screen PRs replace; it only shrinks) or `SHARED_FEATURES`;
  `bun run check:changed` warns on changed `.ts` and `.tsx` files over 200 lines. Porting a prototype screen:
  the `port-screen` skill.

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
  `dev/states.tsx` with `require.context`, so nothing central changes and parallel
  PRs don't touch the same lines. Fixtures sit beside it in `dev/`; the tests import
  them too (test files are outside the import graph). A big feature's `dev/` per screen
  folder all register under the feature, may share each other's fixtures, and keep ids
  unique across the feature.
- **Open one:** argent `open-url` or `xcrun simctl openurl <udid>
  xolace://dev/<feature>/<state>`. A state with `headerShown: false` has no back
  button: swipe back on iOS, system back on Android.
- **Mistakes** fail in CI: `src/dev/states-files.test.ts` reads every `dev/states.tsx`
  and runs the registry's rules (path, kebab-case ids, one id per feature). At run time
  a bad file is left out and listed on the index; the rest still open.
- **Release builds** have none of it: the `(protected)` layout routes `dev` only under
  `Stack.Protected guard={__DEV__}`, and the route shims reach `src/dev` only through
  `__DEV__ ? require(...) : null`, which Expo's transform (babel-preset-expo, then
  `@expo/metro-config`'s constant folding) removes before Metro collects
  dependencies. `import-cycles.test.ts` is the static guard: it fails when anything
  else imports dev code (`devCodeInReleaseGraph`) or a feature's `dev/` is imported
  from outside that feature's `dev/` folders and `src/dev` (`devImportsFromOutside`).
- **One exception:** a fixture adapter may seed itself from `src/dev` the same way,
  `__DEV__ ? require("@/dev/…") : null` with the require typed
  (`typeof import("@/dev/…")`), until its contract lands. None does today (Letters'
  stand-in went when S21 put it on the contract).

## The root guard

`src/app/_layout.tsx` shows one of four groups, decided by `rootGate`
(`src/features/navigation/root-gate.ts`, a pure function with its tests): `(first-run)`
(promise, story, sign-in) while signed out, `(intake)` until onboarding is complete, then
`(protected)`. Change who sees what there and in its tests, never with a `<Redirect>` in a
screen. `seatHeld` (the store) keeps `(first-run)` up for the seated moment after a sign-in;
the sign-in hook releases it, and an onboarded account goes straight to `(protected)`.
The launch cover and native splash sit before the guard and aren't first run's.
`(cant-reach)` replaces the gate's spinner once Xolace can't be reached (an offline cold
start): "Can't load this right now." with "Need help now?", which opens the bundled crisis
resources at `/need-help` inside the group, so they work without passing the gate. The gate
moves on by itself when Xolace is back, but not while those crisis resources are open. Clerk's
launch load fails offline and its React wrapper never retries, so `ConvexClientProvider`
remounts `ClerkProvider` (`ClerkLoadRetry`, `clerkRetryDelay`) once Xolace can be reached
again; `ConnectionProvider` sits above it so the connection model survives the remount.

## Signing in as an agent

Dev and `e2e` builds open `xolace://e2e-sign-in[?reset=1][&onboarded=1]` from any state: it
signs a Clerk `+clerk_test` address in with the fixed code, through the same `runSignIn` as
the seat buttons. `reset=1` makes it a brand-new account (needs `E2E_ENABLED=1` on the
deployment), `onboarded=1` finishes intake so it lands on Today. The route is at the root,
outside the gate's groups, behind `TEST_BUILD`. Use it whenever a task needs a signed-in
app; never sign in with a real Apple or Google account. Details and limits:
`docs/testing/mobile-e2e.md`.

## The launch cover

`src/features/launch/` draws the native splash again on the first JS frame and stays up while
anything at launch is loading, then fades over the first screen (`launch.md` in the prototype's
handoff). A step that loads at launch never draws a loader: it calls `useLaunchHold(active,
reason)`, or renders `<LaunchHold reason />` in place of its content, which holds the cover at
launch and after it shows a quiet spinner (only past 400 ms). The cover leaves after
`maxCoverMs` (8 s) whatever still holds it. Native appearance stays on the phone's setting until
the cover leaves. `src/lib/native-appearance.ts` is the only writer of the theme and native
appearance (`applyTheme`, behind `setThemeWithFonts`; `setNativeAppearance`): it holds every
write back, Uniwind's own included, and applies the last one when the cover leaves.
`theme-switch.test.ts` fails if another file calls `Uniwind.setTheme` or
`Appearance.setColorScheme`. The splash's options live
in `native-splash.ts` (which `app.config.ts` passes to `expo-splash-screen`) and its colours in `--color-launch-*`; `launch-model.test.ts` keeps them equal to the Default
theme's backgrounds. Replay each launch path in a dev build: `xolace://dev/launch/<state>`.

## Tabs and the root seams

The tabs are Today · Explore · Connect · You (`TABS`, `src/features/navigation/tabs.ts`,
drawn by `components/app-tabs.tsx`). Today is the landing: "/" (where sign-in, intake and
old links arrive) hands over to `/today` at once (`(protected)/index.tsx`, `ReturnTo`), so
the tabs are the bottom of the stack. Home is `dismissTo("/today")` (`LANDING`,
`src/lib/landing.ts`); Reflect is `/reflect`, pushed over the tabs (Today's card and pill zoom into it with `Link.AppleZoom`). What greets someone
coming back is `features/coming-back/`, composed on Today's route: the greeting
(`/welcome-back`, once per return: a freeze that held the streak, a waiting check-in, this
month's prompt), the check-in it opens (`/check-in`, also opened from You's Follow-ups), the
pill under Today's greeting for what was left, and the in-app banner. Nothing opens the
check-in on its own. There is no
flag: a screen PR replaces the old screen outright. Where a screen PR adds to the shell:

- **A tab's content:** its route shim, `src/app/(protected)/(tabs)/<tab>/index.tsx`,
  renders the tab's screen. All four are swapped (Explore's home is S7,
  `features/explore/home/`). The tab's label and icon are its `TABS` entry.
- **A root screen:** an entry in the feature's `screens.ts` (see "Root screens").
- **A host:** an entry in `ROOT_HOSTS` (`src/features/navigation/hosts.ts`). A host is a
  component the `(protected)` layout keeps mounted above the stack while someone is
  signed in, whatever screen is up: it listens and renders nothing, or draws over every
  screen (the arrivals moment). It is not a route: nothing navigates to it and it has no
  options, which is what a root screen is. A host that opens a screen navigates to that
  screen's route. Hosts are siblings after the native stack, so they can't draw over a
  natively presented screen (the player, a form sheet) and position themselves
  absolutely. The layout maps the list; don't edit its lines.
- **A path that moved** (`/discovery`, `/browse/**`, `/browse-player`, `/profile`,
  `/profile/insights`, `/kindling-announcement`, `/timeline/**`, `/follow-up`, `/streak-held`;
  "/" itself, Reflect before Today landed, is the landing hand-off above, not a `MOVED` entry): `MOVED` in
  `src/features/navigation/moved-paths.ts` says where each lives now, a tab or a root
  screen, and whether its subpaths moved too (`subtree`) or one subpath moved somewhere of
  its own (`paths`: `/profile/insights` → `/you/steadiness`). Its
  `MovedRoute` shim at the old path (plus `[...rest]` for subpaths, and an entry in
  `navigation/screens.ts`) sends links and old payloads there; `moved-paths.test.ts`
  checks all three.
- **Navigating to a route that may already be in the stack** (a tab, Reflect): use
  `<ReturnTo href />` (`src/lib/return-to.tsx`) or `router.dismissTo`, never `<Redirect>`,
  `router.replace` or `router.navigate` from a pushed screen: those stack a second copy.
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

- **Pieces:** `Card` + `SectionHeader`, `MediaRow` + `Kicker`, `CareRow`, `Avatar`,
  `BackButton`, `GlassGroup`, `DetachedSheet` (its route takes `DETACHED_SHEET`), `RollDigits`,
  `CountryMenu`, `Flux`, `Aura`, `CareSheet` (the "I hear you." sheet a crisis opens;
  each feature passes its copy and `from`) and the `SheetFade` it rises on.
- **Filled buttons** are `GlassButton` (`fill`: `foreground`, `accent`, or the solid
  `secondary`), never a `PressScale` with `bg-foreground`/`bg-accent`: tinted Liquid Glass
  on iOS 26+, a solid fill elsewhere. Same `className`, minus the `bg-*`; it moves padding,
  alignment and corners onto the glass. Not inside another `GlassView` (nested glass
  doesn't render). `CtaButton` is the full-width one.
- **Settings kit:** every settings-like page builds from it, never its own rows:
  `SettingsHeader`, `SectionTitle`, `SettingsCard`, `Footnote`, `Rows`, `SwitchRow`,
  `OpenRow`, `TileRow`, `SheetButton`, `SettingsDialog`, `NameDialog`. Row measures live in
  `settings-layout.ts` (`S`, `ROW`); change them there.
- **The Xolace face** is a kit: `src/components/xolace-face/` (`XolaceFace`, `useFace`, the
  poses). Where it may appear: `docs/plan/xolace-face-placements.md`.
- **Colours for native views and SVG:** `useTokenColor("danger-ink")`. Native views go in
  `ThemedHost`, which passes the theme's light or dark (`useScheme()`, `src/design/scheme.ts`).
- **Icons:** `Icon` takes an SF Symbol name, or `{ ios, android }` to draw on Android too.
  Give the kit's callers both.
- **Third-party components with `className`** come from `styled.ts` (`LinearGradient`,
  `Image`, `BlurView`), wrapped once.
- **Keyboard:** `useKeyboardLift` / `useLiftStyle` or `KeyboardSpacer` keep a bar 12 pt over
  the keyboard (`keyboard-lift-math.ts`); `useKeyboardShown` for layout that switches.
- **Toast rule:** `toast()` counts as a backend side effect (`feature-shape.ts`), so in a ported
  folder only `use-*.ts` calls it. `ToastBridge` in `root-provider.tsx` hands it HeroUI's
  manager.
- **Before first use:** a kit file nothing imports yet is a knip `entry` (`knip.jsonc`) and
  its exports carry `@public`. The first screen that imports it deletes its line there.

## Motion and haptics

The redesign's motion lives in `src/design/`: `springs.ts` (the named springs, press and
breath on Reanimated), `ease.ts` (their react-native-ease twins), `ease-loops.ts`,
`ease-breath.ts`, `entering.ts` (`riseIn`, `fadeUp`) and `motion.ts` (loop timing for the
hour). Why it is split this way: `docs/adr/0003-mobile-design-system-and-ease-for-loops.md`
(it covers themes, type and the kit too). Night timing follows `useSessionMode().isNight`, which is re-read when the app comes to
the foreground, not by the minute like the prototype's clock.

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
  or a Pulsar `Presets.*` call where production uses one; never `expo-haptics` or a second
  vocabulary. `haptics.test.ts` pins each name's feel per platform. The prototype already
  calls these names; its old-to-new table is the prototype's
  `design/review/haptics-match-prod/NOTES.md`.
  A preset played straight from a tap belongs in the `preloadPresets` list in
  `src/app/_layout.tsx`.

## Home-screen widget

Two widget kinds: `"Xolace"` (`XOLACE_WIDGET_KIND`, `src/lib/widgets/widget-kind.ts`) and
the iOS-only quick action (below), on
`expo-widgets` (pinned exact) through `app.config.ts`. Never rename the kind: placed
widgets are keyed by it. The extension (`<bundle id>.ExpoWidgetsTarget`) and App Group
(`group.<bundle id>`) come from each variant's bundle id there and nowhere else; EAS
provisions both on the next build. Spec: #950, rules for what it may show: ADR 0005.

- **Layouts** (`src/lib/widgets/xolace-widget.{ios,android}.tsx`) are `'widget'`
  functions: babel turns them into strings that run in the widget's own runtime, so
  they use only their props, the environment and `@expo/ui`, and start with
  `'use no memo'` (React Compiler). Anything they import is evaluated only to build
  the gallery's first layout, by a Metro config that resolves **relative imports
  only** (an `@/` import becomes an empty module), hence `payload.ts`'s relative
  import. `xolace-widget.tsx` is the web/type stub. iOS text stops growing at
  `accessibility1` (`dynamicTypeSize`): past that a small widget can't fit its headline,
  so at AX5 it looks the same as at AX1. Links start with `APP_SCHEME`
  (`src/lib/app-scheme.ts`), the same constant `app.config.ts` registers.
- **What leaves the app** is `WidgetPayload` (`src/lib/widgets/payload.ts`): display-ready
  strings and colours only. `widget-model.test.ts` pins the keys; a new key goes in both.
- **The look** (home screen, both platforms): frosted glass. Each headline kind has its own colour
  field (three radial glows, `tones` in the layout), a small eyebrow naming the kind
  (`WIDGET_COPY.eyebrow`, never words from the headline) and, where there's room, a pose
  of Flux in the empty corner (`looks`; on small widgets only the badge and the fact).
  The glass is faked (white fill and hairline over the field): a widget can't blur the
  wallpaper. iOS's tinted and clear home screens drop the field and draw Flux desaturated
  (`accentedDesaturated`). The layout is one
  `'widget'` function, so it stays one long file: it can't call helpers from elsewhere.
- **Art:** a widget can't load the app's bundled images. `src/lib/widgets/widget-art.ts`
  copies the trimmed poses in `assets/images/widget/` to the App Group folder
  (`widgetsDirectory`) once a run, and the store puts that folder in every payload as
  `artDirectory`. A write waits up to `ART_WAIT_MS` for the copy; if it's slower the
  widget draws without Flux ("") and redraws once it lands. A new
  pose goes in both `ART` there and `looks` in both layouts (Android also needs the
  file's aspect). On iOS Flux sits in a zero-minimum frame and its glow in a zero-size
  one, so neither grows the widget or pulls Flux off its corner. Glance can't draw
  gradients, so Android also copies `ANDROID_ART`: a colour field per tone and scheme
  and Flux's glow, drawn by `bun run widget-art` (`scripts/gen-widget-art.ts`, which
  repeats the iOS `tones`: change both, then regenerate).
- **Writing:** `features/widgets/` (a root host, `use-widget-sync.ts`) turns
  `api.widgets.snapshot.get` into a dated timeline (`widget-model.ts`) and hands it to
  `src/lib/widgets/widget-store.ts`, which imports `expo-widgets` lazily (dev clients
  without the module just skip), drops stale writes (generation counter) and skips
  unchanged ones. Every Clerk sign-out goes through `clearingWidget(signOut)`, which
  draws the neutral "Open Xolace" first; a new sign-out site must too. The root layout
  clears once Clerk loads with no session (`useClearWidgetWhileSignedOut`), which
  covers a session Clerk ends by itself (revoked, expired), whether the app was open
  or closed; it is a safety net, not the path. Never clear on the host's unmount:
  Android unmounts the tree when it recreates the activity (font size, back out of
  the app) while the user is still signed in.
- **Headlines, in priority order** (`payloadFor` in `widget-headline.ts`), each with one
  quick action whose link carries `from=widget`: a waiting follow-up (Check in), an
  unopened letter (Read it, `/letters/read/<id>`, never its words), a streak not kept
  yet after 18:00 local (Sit for a minute, the standalone `/sit-with-this`), a new
  badge (See it opens `/achievements`, where the unlock moment plays it and marks it
  seen; the badge's sheet would leave it unseen), then the showing-up fact (Vent).
  The fact's quiet line says only "You showed up today."; nothing before then.
- **Dated entries** (`widgetTimeline`; wall-clock helpers in `widget-clock.ts`): the
  local midnight (today stops counting; a streak today didn't keep lapses unless
  `freezeCoversToday`), 18:00 when a streak is going and today doesn't count, and a
  follow-up's `waitingFrom` and `waitingUntil` however far off (a card never outlives
  its wait). The timeline always runs to the second midnight, so iOS never ends on a
  streak or a day that's over. A freeze is known only for today: past a second
  midnight the widget shows days showed up, never a lost streak. With Plus it runs to
  the eighth: the large widget's week moves on a day at each of seven midnights, then
  starts over naming no day today. The UTC midnight that ends today's quote's day
  takes a pinned quote down ("on its way") until the next snapshot.
- **A waiting follow-up** (#953): the server decides whether its card text may show
  (`followUps/publicSurface.ts`, the same check as the push nudge). Check in opens
  `/check-in?cardId=…&from=widget`, which marks the return and loads whatever card is
  waiting from the server (`coming-back/use-linked-card.ts`), never from the link.
- **Lock screen** (iOS, #955): the same kind in `accessoryCircular` (the streak, or days
  showed up while it is 0, never a 0, under its symbol, in a ring that closes once
  `todayCounts`; before a first day, Flux waving), `accessoryRectangular` (a frosted
  card: the fact as its title, "🔥 Day 6" from `lockTitle`, `lockHeadline` under it,
  and Flux beside them in the headline's pose; the whole widget opens the quick action)
  and `accessoryInline` ("Day 6 · Xolace" with the count's symbol). Each count names
  its kind (`lockCountKind`: streak, days, sparks) for the symbol: flame, sun, sparkle.
  The circle, title and inline line carry the showing-up fact whichever headline leads
  (`lockFactsFor`). The rectangle never shows a follow-up's words or a badge's title:
  both can run past two lines. iOS draws these in one tint (vibrant, tinted, clear) and
  dims them on the always-on display, so they use no palette colours, only the primary
  and secondary styles (Flux in that tint), and their text stops at `xxLarge`. The
  widget runtime drops a `Gauge`'s value label, so the count is stacked over a
  label-less ring; iOS draws the rectangle's `AccessoryWidgetBackground`
  square-cornered, so it is clipped round.
- **Pinned** (iOS 17+, #956): each placed widget has two settings, `show` (Xolace
  chooses, streak, days showed up, sparks and latest badge, today's quote) and
  `quickAction` (Vent, Talk, Sit, Check in), in `src/lib/widgets/widget-configuration.ts`,
  which `app.config.ts` hands `expo-widgets` as `ios.configuration`. Their names and
  values are permanent (placed widgets store them; only append, the test pins them).
  WidgetKit keeps one timeline per kind, so every payload carries every pinned view
  (`pinned`) and every quick action (`quickActions`, from `widget-pinned.ts`); the
  layout picks the ones its settings name. A pinned view never takes Xolace's headline.
  Today's quote is the personal one when the snapshot has it (Plus only, decided by the
  server), else the curated one. Check in opens the waiting check-in, else Reflect.
  A configured kind is iOS 17+ only: iOS 16 has no Xolace widget. Android has no
  pinning in v1.
- **Quick action** (iOS 17+): a second kind, `"XolaceQuickAction"`
  (`QUICK_ACTION_WIDGET_KIND`; never rename it either), in `systemSmall`,
  `accessoryCircular` and `accessoryRectangular`. One setting, `action` (Talk, Vent,
  Sit, Check in; Talk by default; `QUICK_ACTION_WIDGET_CONFIGURATION`, only append),
  and the whole widget opens it. It says nothing about the user, only the action's
  name and line (`QUICK_ACTION_WORDS`, which the Xolace widget's pinned quick action
  shares). Its layout is `quick-action-widget.ios.tsx`; the store draws it from the
  same timeline as the Xolace widget (`quickActionPayloadFrom` each entry's
  `quickActions`, so Check in follows a waiting check-in) and clears it with it.
  Its `app.config.ts` entry sets `android: null`, so Android builds no provider (leaving
  the key out still registers one, with no layout);
  `quick-action-widget.tsx` is the null stub there. `quick-action-widget.test.ts`
  pins its keys and setting. Adding the kind needs a native build.
- **Testing widget settings:** the iOS 26.5 simulator ignores every widget setting
  (each AppEnum resolves to nil, so the layout gets the default), for both kinds. Our
  code is not the cause. Test settings on an iOS 27.1 simulator or a device.
- **Large, "your week"** (Plus, #957): the medium's headline and quick action over the
  last 7 local days (`week` in the snapshot, the server's days in the user's timezone;
  `widget-week.ts` names them and moves them on a day at each midnight). A pinned large
  widget keeps its pin in the headline's place, with the week under it. On iOS a free
  user's large widget is only the locked state, whatever its pin: a tap anywhere opens
  `/upgrade?surface=widget&from=widget` (the `widget` paywall surface). On Android,
  where large is only a stretched widget, a free user keeps the headline and its quick
  action, with a locked line under it that opens the same screen. Signed out it
  draws as the medium. Plus status is in the snapshot, so subscribing, cancelling or
  restoring redraws it through the normal sync.
- **Opened from a widget** (#958): `+native-intent` sees every incoming link, cold or
  warm, and notes a `from=widget` one (`widget-opens.ts`); the sync host reports it with
  `api.widgets.usage.record({ event: "opened" })` once signed in, which awards the
  one-off "One tap in" badge (the unlock moment plays it like any live award). It stays
  pending until a report succeeds. A new widget link needs only `widgetLink`.
- **Placed a widget** (#959): the local module `modules/widget-info` says whether any
  Xolace widget is placed (iOS: WidgetKit's current configurations; Android: widget ids
  for every provider in the app's package, which covers the generated `XolaceProvider`
  in every variant). The sync host asks on mount and on each return to the foreground,
  and reports the first yes with `record({ event: "placed" })` ("Within reach"); once a
  report lands it stops asking while that account stays signed in (the host's mount),
  so the next account to sign in asks afresh. A build without the module
  answers no (`requireOptionalNativeModule`).
- **Adding one from the app:** Settings › Widget (`features/settings/widget/`, also
  opened by the locked "Within reach" badge) previews the widget and says how to add
  it. On Android it offers the launcher's own "Add to home screen" sheet
  (`canRequestPin` / `requestPinWidget` in `modules/widget-info`); iOS has no such
  API, so it lists the steps. A build without those methods falls back to the steps.
- **Android:** iOS draws the dated entries itself; Android only shows the first, so the
  18:00 and midnight flips wait for the next write there. One widget the user resizes:
  our patch passes the size Glance renders at (`environment.widgetSize`, dp), and the
  layout picks compact (under 150 dp tall: one-line short headline and the action, no
  eyebrow, quiet line or Flux), small (narrower than 250 dp: as the iOS small), medium,
  or large (the week, from 280 dp tall and 220 dp wide; Flux in the top corner). Its dark
  mode follows the system theme only when it redraws. Only a `Button` is tappable; its
  `url` comes from our patch. Glance here has no borders, weights or gradients: no
  hairline on the glass, the field is an image, a day not showed up is a faint dot, and
  each day's column gets its width from the size. No weights means no growing spacer,
  so each layout stacks full-size layers in a Box (field, Flux, words from the top,
  action from the bottom).
- **Patch:** `patches/expo-widgets@<version>.patch` (root `patchedDependencies`) adds
  the Android Button `url` (expo/expo#51766), passes Android's widget size to the
  layout as `widgetSize` (#957), and resolves the project root through `realpath` for
  the layout registry (bun's isolated linker symlinks). Bumping
  `expo-widgets`: `bun patch expo-widgets`, re-apply, `bun patch --commit`, and drop
  whatever upstream has merged.
- **Verify:** native change, so a fresh dev build (`APP_VARIANT=development expo prebuild
  -p ios` / `-p android`, then `expo run:*`). iOS: long-press the home screen › Edit ›
  Add Widget › Xolace; Android: long-press › Widgets › Xolace. Sign in with the agent
  link, check small, medium and large in light, dark and the largest text size, tap the widget
  and Vent (`?from=widget` in the opened URL), sign out (neutral). Simulators can't
  prove real-device refresh timing or link-on-tap on a real launcher.

## Release

- `.eas/workflows/release.yml` (manual/CLI only, no push trigger): fingerprint →
  `get-build` per platform → OTA to channel `production` if a compatible store build
  exists, else build + submit (TestFlight, Play internal). Started by
  `.github/workflows/release.yml` after the prod Convex deploy; by hand: `bunx eas-cli workflow:run release.yml`
  here (`-F force_native=true` for new binaries; on a merge, the repo variable
  `RELEASE_MOBILE_DEFAULT=native` does the same). Agents never run it.
- `.eas/workflows/preview-update.yml` (manual/CLI only): OTA to channel `preview`
  with the EAS `preview` environment (staging backend). Started by
  `.github/workflows/staging.yml` after the staging Convex deploy, only when the repo
  variable `STAGING_MOBILE_OTA` is `true`. Agents never run it. Setup:
  `docs/setup/staging.md`.
- Production `runtimeVersion` is `{ policy: "fingerprint" }`; development and preview
  keep `appVersion`. Store builds from before the switch (shipped `1.14.0`) get no
  fingerprint-runtime OTAs.
- `fingerprint.config.js` drops JS-only `extra` keys (Google client ids, PostHog,
  RevenueCat) so per-environment values don't fake a native change, and adds the
  root `patches/`. Adding an `extra` key a config plugin reads? Keep it hashed. The
  `native-change` PR label comes from `.github/workflows/mobile-fingerprint.yml`.
- `release/production-guard.ts` runs from `app.config.ts` for production EAS builds
  and `eas update` exports (`APP_VARIANT=production` plus `EAS_BUILD` or
  `NODE_ENV=production`). It fails on E2E/seed/mock flags, a non-`pk_live_` Clerk key,
  a non-prod Convex URL, or a secret-looking `EXPO_PUBLIC_*` value. Fix the EAS
  `production` environment, never the guard, unless the rule itself is wrong.

## Gotchas

- Secrets (`google-services.json`, `GoogleService-Info.plist`, service-account JSON)
  are gitignored; prefer EAS file env vars. `app.config.ts` reads
  `GOOGLE_SERVICES_JSON` (an EAS file env var) before the local copy; workflow builds
  have only the env var. Client env is `EXPO_PUBLIC_*` only and is public: never put
  a secret there.
- `ios/` and `android/` are generated by prebuild and ignored.
- After bumping a package Metro resolves specially (uniwind, react-native), restart
  Metro with `--clear`. `expo run:ios` keeps the old cache, which can keep serving the
  previous version's files (seen as a `get NativeModules` stack overflow on uniwind 1.12).
- Simulators can't prove: microphone/voice, purchases, push, native auth sheets.
  Say so in the PR. Use argent: `describe` before tapping. When done, stop the
  simulator sessions you started, naming your devices (`devices: [...]`); this repo
  wants them stopped, over argent's default of leaving them running for reuse.
