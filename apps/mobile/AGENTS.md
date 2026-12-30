# @xolace/mobile

Expo SDK 58 app (iOS + Android) on Expo Router, Clerk (`@clerk/expo`) and Convex.

Some folders have their own `AGENTS.md` for detail only work there needs (Claude Code
loads it when you open a file there; other agents, read it first):
`src/design/` (motion, fonts, themes), `src/dev/` (the dev-state registry),
`src/features/launch/` (the launch cover), `src/features/navigation/` (root guard, tabs,
hosts, moved paths), `src/lib/widgets/` (home-screen widget), and the `talk` and `vent`
features.

## Commands

- Dev server: `bun run dev:mobile` from the root (`expo start --clear`); in a worktree
  add `-- --port <metro from .xolace/ports.json>`.
- Native dev build (needed after adding a native module): `bun run ios:dev` /
  `bun run android:dev`. `APP_VARIANT` (development/preview/production) picks the
  bundle id (`com.xolaceincorg.xolace.dev` / `.preview` / base); plain `ios` /
  `android` build the production id.
- Typecheck: `bun run check-types` here (incremental: a no-change rerun takes seconds;
  `rm -rf node_modules/.cache/tsc` forces a cold one).
- Tests: `bun run test` here (vitest, node + RN stubs in `vitest.setup.ts`). After a change to
  `modules/chat-push`, also `bun run test:swift` on a Mac and `bun run test:kotlin`: no other check or CI runs them.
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
  Switch themes only through `setThemeWithFonts`; loading and adding faces:
  `src/design/AGENTS.md`. `cn` (`src/lib/cn.ts`)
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
  list or `${id}-${mode}`. Never rename a theme id or drop a variant: users have them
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
up by hand: `xolace://dev/<feature>/<state>`, or Account › Dev tools › Dev states. The
worked example is `reach-me-on`: `reach-sheet-data.tsx` and `dev/`. How the registry
finds states and keeps them out of release builds: `src/dev/AGENTS.md`.

- **Provider.** A screen and its parts read data and act only through the feature's
  provider (`<screen>-data.tsx`, `use(Context)`): no part calls a data hook, Convex,
  PostHog, the toast or a store that acts (the paywall) itself. Hooks that only draw
  (theme colours, layout, a part's own `useState`) stay in the part. The route wraps
  the screen in `<Screen>Data`, which fills the provider from the data hook; a dev
  state fills it from fixtures. Same `{ state, actions }` type, so the screen can't
  tell, and a tap in a dev state never reaches the backend. A fixture's actions do
  nothing unless the state needs a tap.
- **Add a state:** one entry in `devStates` in the feature's `dev/states.tsx`
  (`DevState`, `src/dev/dev-state.ts`), with a literal string id. Fixtures sit beside it
  in `dev/`; the tests import them too.

## Navigation

- **Who sees which root group** (first run, intake, protected, can't reach, update
  required) is `rootGate` (`src/features/navigation/root-gate.ts`) and its tests, never a
  `<Redirect>` in a screen (`navigation/protected-navigation.test.ts`).
- **Navigating to a route that may already be in the stack** (a tab, Reflect): use
  `<ReturnTo href />` (`src/lib/return-to.tsx`) or `router.dismissTo`, never `<Redirect>`,
  `router.replace` or `router.navigate`: those stack a second copy. Routes in
  `(protected)` fail `navigation/protected-navigation.test.ts`; feature code isn't checked.
  Home is `dismissTo("/today")` (`LANDING`, `src/lib/landing.ts`), and notification taps
  follow the same rule.
- **Adding to the shell** (a tab, a root screen, a host, a moved path) and how the guard
  and the tabs work: `src/features/navigation/AGENTS.md`.

## Signing in as an agent

Dev and `e2e` builds open `xolace://e2e-sign-in[?reset=1][&onboarded=1]` from any state: it
signs a Clerk `+clerk_test` address in with the fixed code, through the same `runSignIn` as
the seat buttons. `reset=1` makes it a brand-new account (needs `E2E_ENABLED=1` on the
deployment), `onboarded=1` finishes intake so it lands on Today. Use it whenever a task
needs a signed-in app; never sign in with a real Apple or Google account. Details and
limits: `docs/testing/mobile-e2e.md`.

## The launch cover

A step that loads at launch never draws a loader: it calls `useLaunchHold(active, reason)`,
or renders `<LaunchHold reason />` in place of its content. `src/lib/native-appearance.ts`
is the only writer of the theme and native appearance (`theme-switch.test.ts`). How the
cover works: `src/features/launch/AGENTS.md`.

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
  Give the kit's callers both. Where `Icon` doesn't fit, `SymbolView` from
  `components/shared/symbol-view`, never `expo-symbols`' own: Android crops it at large text.
- **Third-party components with `className`** come from `styled.ts` (`LinearGradient`,
  `Image`, `BlurView`), wrapped once.
- **Keyboard:** what sits over the keyboard keeps `KEYBOARD_GAP` (12 pt), from the kit, never a
  local number: `KeyboardForm` for a scrolling form and its footer, `useSheetBottom` in a
  `fitSheet`, `useKeyboardLift` / `useLiftStyle` or `KeyboardSpacer` for any other bar;
  `useKeyboardShown` for layout that switches.
- **Toast rule:** `toast()` counts as a backend side effect (`feature-shape.ts`), so in a ported
  folder only `use-*.ts` calls it.
- **Before first use:** a kit file nothing imports yet is a knip `entry` (`knip.jsonc`) and
  its exports carry `@public`. The first screen that imports it deletes its line there.

## Motion and haptics

Motion lives in `src/design/` (`springs.ts`, `ease.ts`, `ease-loops.ts`, `ease-breath.ts`,
`entering.ts`, `motion.ts`). Why, and Ease 0.9's gotchas: `src/design/AGENTS.md`.

- **Ease for loops only.** An infinite loop goes on Ease (`ease-loops.ts`,
  `ease-breath.ts`). Enters, fades, presses, colour toggles, chips and swaps stay on
  Reanimated.
- **`src/design/ease.ts` is the only import of `react-native-ease`**, types included
  (`EASE_LEGACY_FILES` in `src/features/motion-imports.ts` only shrinks).
- **Reduced motion:** read `useEffectiveReducedMotion()` and pass it as `reduced`; never
  Reanimated's `useReducedMotion`. Any animation you write that already took `reduced`
  into account carries `reduceMotion: ReduceMotion.Never` (`PLAY_AS_CHOSEN` in
  `springs.ts`).
- `src/features/import-cycles.test.ts` enforces the import and reduced-motion rules for
  `src/design`, `src/components/shared` and every non-legacy feature.
- **Haptics:** `@/lib/haptics` only (iOS CoreHaptics patterns, Pulsar presets on Android),
  or a Pulsar `Presets.*` call where production uses one; never a second vocabulary
  (`expo-haptics` fails Biome `noRestrictedImports`). A preset played straight from a tap belongs in the `preloadPresets` list in
  `src/app/_layout.tsx`.

## Home-screen widget

Every Clerk sign-out goes through `clearingWidget(signOut)`, which draws the neutral "Open
Xolace" first (`widget-sign-out.test.ts`). Anything else about the widget (layouts, what
leaves the app, the `expo-widgets` patch, how to verify): `src/lib/widgets/AGENTS.md`.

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
