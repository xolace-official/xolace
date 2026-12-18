# Dev states

The rule every screen follows (its provider, `<screen>-data.tsx`) is in
`apps/mobile/AGENTS.md`, "Dev states". This is how the registry around it works.

- **Discovery:** `discovered.ts` finds every feature's `dev/states.tsx` with
  `require.context`, so a new state changes nothing here. Each entry is a `DevState`
  (`dev-state.ts`: `id`, `title`, `Screen`, optional header `options`) with a literal
  string id.
- **Big features:** a big feature's `dev/` per screen folder all register under the
  feature, may share each other's fixtures, and keep ids unique across the feature.
- **Opening one:** argent `open-url` or `xcrun simctl openurl <udid>
  xolace://dev/<feature>/<state>`, or Account › Dev tools › Dev states for the list. Dev
  builds only, signed in and past intake (the routes sit in `(protected)`). A state with
  `headerShown: false` has no back button: swipe back on iOS, system back on Android.
- **Release builds** have none of it: route shims reach `src/dev` only through
  `__DEV__ ? require(...) : null`, which Expo's transform removes, and a feature's `dev/`
  is imported only from its own `dev/` folders and `src/dev`.
  `src/features/import-cycles.test.ts` fails on anything else.
