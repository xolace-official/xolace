# Home-screen widget

Two kinds on `expo-widgets` (pinned exact) through `app.config.ts`: `"Xolace"`
(`widget-kind.ts`) and the iOS-only `"XolaceQuickAction"`. Spec: #950; what it may show:
ADR 0005. How each part works is in its file's header (this folder,
`src/features/widgets/`, `modules/widget-info/`).

- **Layouts** (`*-widget.{ios,android}.tsx`) are `'widget'` functions that run in the
  widget's own runtime and start with `'use no memo'`. Anything they import is bundled by
  a Metro config that resolves **relative imports only** (an `@/` import becomes an empty
  module). `xolace-widget.tsx` is the web/type stub.
- **What leaves the app** is `WidgetPayload` (`payload.ts`): display-ready strings and
  colours only. `widget-model.test.ts` pins the keys; a new key goes in both.
- **Sign-out:** every Clerk sign-out goes through `clearingWidget(signOut)`, which draws
  the neutral "Open Xolace" first (`widget-sign-out.test.ts`).
- **Testing widget settings:** the iOS 26.5 simulator ignores every widget setting (each
  AppEnum resolves to nil, so the layout gets the default), for both kinds. Our code is
  not the cause. Test settings on an iOS 27.1 simulator or a device.
- **Patch:** `patches/expo-widgets@<version>.patch` (root `patchedDependencies`) passes
  Android's widget size to the layout as `widgetSize` (#957), keeps an `openURL` tap in
  this app (`setPackage`: every variant shares the `xolace` scheme), and resolves the
  project root through `realpath` for the layout registry (bun's isolated linker
  symlinks). Bumping `expo-widgets`: `bun patch expo-widgets`, re-apply,
  `bun patch --commit`, and drop whatever upstream has merged.
- **Verify:** native change, so a fresh dev build (`APP_VARIANT=development expo prebuild
  -p ios` / `-p android`, then `expo run:*`). Add the widget from the home screen, sign in
  with the agent link, check small, medium and large in light, dark and the largest text
  size, tap the widget and Vent (`?from=widget` in the opened URL), sign out (neutral).
  Simulators can't prove real-device refresh timing or link-on-tap on a real launcher.
