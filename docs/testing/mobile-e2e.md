# Mobile E2E

End-to-end tests for `apps/mobile`: YAML files that [Argent](https://argent.swmansion.com)
replays on a simulator, step by step, with no model in the loop. They drive the real app
against a real Convex deployment and a real Clerk dev instance.

- Tests: `apps/mobile/.argent/e2e/*.yaml` (`.argent/flows/` is the pre-0.30 name, still
  read; don't add files there).
- Suite: `apps/mobile/.argent/e2e/suite.config.yaml` lists the standalone tests
  `bun run e2e` runs. The other files are fragments (below).
- Runner: Argent **0.35.0** (pinned in this doc; bump it here when you update).

## Run them

Once per machine:

```bash
bun add -g @swmansion/argent@0.35.0
```

```bash
argent update --global --yes --version 0.35.0
```

The second command syncs the skills and the MCP server. It also writes
`.claude/rules/argent.md` and reformats `.mcp.json`: delete the first, revert the second
(the repo keeps no auto-generated rule blocks). Argent isn't a repo devDependency: its
optional dependencies pull in Electron and node-pty.

Each run needs:

1. **A build with the test sign-in on**: your dev client (`bun run ios:dev`, then Metro
   on your worktree's port), or the `e2e` build (below). Both use the bundle id
   `com.xolaceincorg.xolace.dev`, which the tests launch.
2. **`E2E_ENABLED=1` on the Convex deployment that build talks to**, for `reset=1`. On your
   own dev deployment: `bunx convex env set E2E_ENABLED 1` in `packages/backend`. Never on
   staging or prod.
3. **`PIECES_FAKE_MUSIC=1` on that deployment**, for `make-a-piece`: the fake music
   provider answers in seconds and costs nothing. Without it, Make calls ElevenLabs and
   spends real money. The words check before it still calls the AI provider, so the
   deployment needs `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` too (a person sets them).
4. **`DEV_TOOLS_ENABLED=true` on that deployment**, for `remember-check-forget`,
   `remember-forget-topic` and the `follow-up-*` tests: they seed their memory items or
   follow-up cards from Account's Dev tools, with no model or embedding call. Dev tools
   render only under `__DEV__`, so these tests need your dev client, not the `e2e`
   build. `follow-up-save-failure` also needs its Metro (see "Scripts" below).
5. **Your functions on that deployment**: `bun run dev:server`, or
   `bunx convex dev --once` in `packages/backend`.

Then, from `apps/mobile`:

```bash
bun run e2e -- --device <udid>
```

Or one test: `argent e2e run sign-in --platform ios --device <udid>`. Add
`--output e2e-artifacts` for the JUnit report and failure screenshots (gitignored).
An agent with the Argent MCP server uses `e2e-execute` with the test's `name`.

## Agent sign-in

Xolace signs people in only with Apple and Google, which a test can't drive. Dev and
`e2e` builds add one more way in, a deep link:

```
xolace://e2e-sign-in[?email=<name>+clerk_test@<domain>][&reset=1][&onboarded=1]
```

| Param | Does |
|---|---|
| (none) | Signs in `agent+clerk_test@example.com` (or `EXPO_PUBLIC_E2E_EMAIL`). |
| `email` | Another Clerk test address. Give parallel agents one each if they share a deployment. |
| `reset=1` | Starts that address's Xolace account over, so the run is a brand-new user. Needs `E2E_ENABLED=1`. |
| `onboarded=1` | Finishes intake with canned answers (display name "Agent") through the real `intake.v2.complete`, so the run lands on Today instead of intake. |

Every run drops the "Got a kit link?" prompt a fresh install would land on.

How it works:

- Clerk treats any `+clerk_test` address on a dev instance (`pk_test_`) as a test
  address: it accepts the fixed code `424242` and sends no email. The screen signs in
  with the email code; the first time, it signs the address up (the dev instance wants a
  password, so it makes a random one and throws it away). No password or code for a real
  account is ever in the bundle.
- Then it runs the same `runSignIn` as the seat buttons: the seat hold,
  `users.getOrCreate` (with `authProvider: "email"`), and the root guard moves on by
  itself. If someone is already signed in, they're signed out first.
- `reset=1` calls `testing.reset.resetMe` between signing in and `getOrCreate`. It
  detaches the old account from the sign-in (a token no sign-in can produce) and marks it
  deleted. The account-deletion cron purges its data as for any deletion but leaves the
  Clerk test user alone, so the address signs in again next time.
- The route sits at the root (`src/app/e2e-sign-in.tsx`), outside the gate's groups, so it
  opens from any state. Code: `src/features/first-run/e2e/`.

What stops it reaching users:

- The route is registered only when `__DEV__` or `EXPO_PUBLIC_E2E=1`
  (`TEST_BUILD` in `src/app/_layout.tsx`).
- The screen refuses a key that isn't `pk_test_`, or an address without `+clerk_test`
  (`e2e-access.ts`), and shows `e2e-config-error`. A test treats that as a broken harness,
  not an app bug.
- `release/production-guard.ts` fails a production build that sets `EXPO_PUBLIC_E2E`.
- `resetMe` throws unless the deployment has `E2E_ENABLED=1`.

Clerk dev instances cap their users, so prefer a few stable addresses over a new one per
run.

## Write a test

Start from `sign-in.yaml` (fresh user on intake) or `sign-in-onboarded.yaml` (fresh user
on Today, the "Joined Xolace" badge closed): copy its steps, or begin with
`run: sign-in-onboarded` as the `follow-up-*` tests do, then add yours. A test that
starts with `launch:`, or with a `run:` of one that does, is **standalone** and runs
anywhere. Add it to `suite.config.yaml`.

Record instead of typing: the `argent-create-e2e` skill (Argent MCP:
`e2e-start-recording`, `e2e-add-step`, `e2e-finish-recording`) runs each step live and
writes the YAML. Then polish the recorded `tool: await-ui-element` steps into `await:` /
`assert:` directives and replay with the CLI. The skill's `references/e2e-yaml.md` has
the full syntax.

Rules that keep tests honest:

- **Select by `testID`** (`{ id: ... }`). Add one to the component instead of matching
  text or coordinates; copy changes, ids don't. Ids used so far: `e2e-sign-in-screen`,
  `e2e-sign-in-status`, `e2e-sign-in-error`, `e2e-sign-in-retry`, `e2e-config-error`,
  `intake-founder-letter`, `intake-begin`, `today-screen`, `arrival-close`, the tabs
  (`tab-<name>`, e.g. `tab-make`), `make-pill`, `piece-description`, `make-it`, a
  piece's card (`piece-<state>`), its title (`piece-title`), its status line
  (`piece-status-wait` until it's ready, then `piece-status-ready`) and its button
  (`piece-play` / `piece-pause`). What Xolace remembers: its entries
  (`privacy-remember-row`, `you-remember-row`), the screen (`remember-screen`,
  `remember-loading`), each item (`remember-item-<group>-<n>`, e.g. `remember-item-people-0`; `remember-waiting-dot` on a guess),
  its actions (`remember-confirm`, `remember-decline`, `remember-correct`,
  `remember-forget`), the correction (`remember-correct-field`, `remember-correct-save`,
  `remember-correct-cancel`), Forgotten (`remember-forgotten`, `remember-undo`), the
  dev seed (`dev-seed-memory`), the do-not-record list (`remember-do-not-record`,
  `remember-do-not-record-<n>`, `remember-do-not-record-clear-<n>`) and Forget a topic (its entry
  `remember-forget-topic`, the screen `topic-screen`, `topic-field`, `topic-preview`,
  `topic-loading`, `topic-preview-list`, each item `topic-item-<n>`, `topic-confirm`).
  The app's root view (`app-root`). Follow-ups: the dev seed
  (`dev-seed-follow-up-<tier>`, e.g. `dev-seed-follow-up-standard`), Today's greeting
  sheet (`welcome-back`, its check-in row `welcome-back-check-in`, its other prompt row
  `welcome-back-prompt`, its Later/Done button `welcome-back-close`) and the check-in
  (`check-in-close`; each answer `check-in-answer-<answer>`, the key the server sends,
  e.g. `check-in-answer-lighter`; Let it out `check-in-vent`; the careful link
  `check-in-resources`; the reflective step's `check-in-note`, `check-in-share`,
  `check-in-skip`, `check-in-done`; the places step's `check-in-place-<place>`, e.g.
  `check-in-place-music`, and `check-in-not-now`). A not-good answer's step built from
  their own tools (#1108) adds `check-in-tool`, `check-in-talk` and `check-in-step-vent`;
  the tool's sheet is `check-in-tool-sheet`, with `check-in-tool-start` (I'll do it) and
  `check-in-tool-not-now`. Its dev seed is `dev-seed-follow-up-tool` (`follow-up-tool`).
  What helped? from their own tools (#1109) adds each tool `check-in-helped-tool-<i>`,
  Something else… `check-in-helped-else`, the pick's line `check-in-helped-line` with
  `check-in-helped-undo`, the primary button `check-in-helped-submit` while their words
  are unsent, and the kept line `check-in-helped-kept` with `check-in-helped-kept-undo`.
  Its dev seed, a passed event's check-in, is `dev-seed-follow-up-event`
  (`follow-up-what-helped`).
  A check-in answered on Telegram (#1112) opens on its next step from
  `xolace://check-in?cardId=…&answered=1&from=telegram`; its dev tile,
  `dev-seed-follow-up-answered`, seeds the tool check-in answered Not this time and
  opens that link (`follow-up-answered-elsewhere`).
  The saved follow-up flows still tap the answers by their label ("Feeling lighter").
  Support kits (#1234): Explore's shelf cards (`kits-shelf-<n>`), the kit page
  (`kit-page`), Add (`kit-add`, then `kit-in-your-kits` once added), each item's open
  button (`kit-item-open-<n>`), Your kits (`your-kits-screen`, each installed kit
  `your-kits-installed-<n>`, `your-kits-find`), You's header button (by its label, "Your kits") and Sit with
  this (`sit-screen`). `kits-add-and-open` and `kits-remix-and-scratch`
  need a team kit seeded on your deployment (the second says which at its top).
  One kit item to try (#1251): the next step's row (`check-in-kit-item`), the solo path's
  tile (`reflect-try-kit-item`; today's tiles are `reflect-path-<id>`), and two dev tiles,
  `dev-seed-follow-up-kit-offer` and `dev-bring-back-kit-offer` (`kits-try-one-thing`).
  `dev-seed-follow-up-moment-kit-offer` offers one at a moment check-in (`kits-try-at-a-moment`).
  Sharing by link (#1240): Share (`kit-share`), the name on the sheet before the first
  link (`kit-share-name`) and its button (`kit-share-send`), the saved screen's
  `make-kit-send-link`, and the line on a kit shared by link (`kit-shared-by-link`). `kits-share-by-link` shares, stops and opens a
  link as someone new; its top says how it reads the link and taps iOS's share sheet.
  Blocking a maker (#1253): `kits-block-a-maker` needs a person's kit seeded too (its top
  says how), and taps the native menu, the dialog and the toast's Undo by their words.
  How a kit is going (#1254): the maker's block (`kit-how-its-going`), a kit made from it
  (`kit-remix-<n>`) and Your kits' note (`your-kits-numbers-<n>`); `kits-how-its-going`
  runs on dev states.
- **Read a field or switch whole.** The runner reads a text field as its label then its
  text ("What helped? Optional Music on the way home"), and a switch as its label then
  `0` or `1`: check a field with `contains`, a switch's state with the whole string.
- **The runner sees more than the recorder.** The recorder reads the accessibility
  tree, where a plain `View` or `Text` testID (`today-screen`, `piece-status-*`) can be
  missing; the replay reads the native view tree, where it's there. Write those checks
  as `await:` / `assert:` and prove them with a replay.
- **Prove you moved.** After a navigation, wait for something only the new screen has,
  and when the old screen might still match, wait for the step in between to show and go
  (`sign-in.yaml` waits for `e2e-sign-in-screen` before checking intake). The first
  recording of `sign-in` passed on the intake screen that was already there.
- **Own your data.** Start with `reset=1`. Don't rely on what an earlier test left unless
  it's a suite with an order.
- After `launch:`, wait for `app-root` (`await: { exists: { id: app-root }, timeout: 60000 }`),
  then `await: { idle: true }`, before opening a link. A dev client shows its launcher
  while it loads the bundle from Metro (15 s or more), and a link sent before the JS is
  up is lost; idle alone can settle on the launcher. The root guard then has to mount
  the router.

**Fragments** (`follow-up-open`, `follow-up-back-on-today`, the `lantern-sources*` files
and `remember-correct`) have no `launch:`, and their `executionPrerequisite` says the
state they assume, such as dev tools on or the library ingested. Standalone tests reuse
them with `run:`; on their own they run on an agent's request (`e2e-execute` with
`prerequisiteAcknowledged`), not in `bun run e2e`. "Signed in and onboarded" is
`run: sign-in-onboarded`, so turning one into a standalone test is mostly a matter of
putting that in front and seeding what it needs, as the `follow-up-*` tests do:

- `follow-up-open` seeds a ready standard card from Dev tools (a fresh user gets a
  completed session two days old to attach it to) and opens its check-in from Today's
  greeting. Answering resolves the card, so a test seeds one per answer it tries.
- `follow-up-back-on-today` follows a closed check-in: the greeting is back, and its
  button leaves it for Today.
- `follow-up` runs the five tests in a row (about 6 minutes).
- A simulator with a Xolace widget placed awards "Within reach" to every new account a
  few seconds after sign-in, and its moment covers whatever screen is up.
  `follow-up-tool` closes it with a `when: { visible: { id: arrival-close } }` guard;
  a new test that stays on screens past the first seconds needs the same.

**Scripts.** A `script:` step runs a Node file on the machine running Argent, with
`apps/mobile` as its working directory; keep them in `apps/mobile/.argent/e2e/scripts/` (the rest of `.argent/` is gitignored).
`fail-next-follow-up-save.mjs` makes the app's next `followUpResponses:record` reject
once, through Metro's inspector: it reads Metro's port from the worktree's
`.xolace/ports.json` (else `RCT_METRO_PORT`, else 8081), which a `tool: debugger-connect`
step can't (it assumes 8081). A test with a script step can't run over `argent link`.

## The `e2e` build

`apps/mobile/eas.json` profile `e2e`: a Release build, iOS simulator `.app` and Android
APK, with `APP_VARIANT=development` (bundle id `.dev`, so the tests' `launch:` works) and
`EXPO_PUBLIC_E2E=1`. `app.config.ts` turns expo-updates off for it, so an OTA can't swap
the bundle under test, and production's fingerprint doesn't change.

It uses the EAS `preview` environment (staging Convex, Clerk dev) until the dedicated E2E
Convex deployment exists; then add that deployment's URL to the profile's `env`. On
Android the `.dev` package must be in that environment's `GOOGLE_SERVICES_JSON`, or the
build fails. Agents never start EAS builds.

## What a simulator can't prove

Microphone and voice, audio actually being heard (`make-a-piece` proves playback
started: the button turns to Pause), purchases, push, native auth sheets (the real
Apple/Google sign-in is exactly what the test sign-in skips), haptics, and real-device
performance. Say so in the PR when a change touches them.

## CI (next PR)

Planned, not built:

1. EAS builds the `e2e` profile, and skips the build when its fingerprint already has
   one (`get-build`, then repack the new JS onto the old binary).
2. A `macos-15` GitHub Actions job boots a simulator, installs the `.app` and runs
   `argent e2e run apps/mobile/.argent/e2e --platform ios --output e2e-artifacts`.
3. JUnit and failure screenshots upload as artifacts, with one PR comment.

Needs from a person: the dedicated E2E Convex deployment with `E2E_ENABLED=1`,
`PIECES_FAKE_MUSIC=1` and the AI provider keys, its URL in the profile, and `EXPO_TOKEN`
in GitHub. Android follows once iOS is green.

## Other tools we looked at

| Tool | Why not (for now) |
|---|---|
| Maestro | The closest match (YAML, testIDs). Argent already ships with our agent tooling, records from the same MCP session agents use, and reads React component trees. |
| Detox | Gray-box and fast, but needs native test builds and JS test code per screen. More upkeep than YAML for what we test. |
| TesterArmy `e2e` (with `e2e explore`) | Agentic runs from a goal, used by amber with EAS Simulators. Good for the planned exploratory tier, which reports and never blocks; not for blocking checks. |
| Argent Cloud (`--platform ios-remote`) | Hosted simulators for the same YAML. Worth trying if macOS runners get slow or expensive. |
| EAS Workflows only | Fine for the build and repack. The run itself is simpler on a GitHub runner we control. |

## Trimming unit tests

E2E covers what users do across screens; vitest covers rules. Once a journey has a
passing E2E test, delete unit tests that only re-check that journey's wiring: a component
rendered with mocked hooks, or navigation glue. Keep model tests (`*-model.test.ts`),
Convex tests, the security suite and the import-graph tests: they're faster, and they
test rules E2E can't reach. Delete in the PR that adds the E2E test, and list what went.

## Troubleshooting

- **"This page isn't here"** on the deep link: the app is on an old bundle. Point the dev
  client at your Metro (`xcrun simctl openurl <udid>
  "exp+xolace://expo-development-client/?url=http%3A%2F%2Flocalhost%3A<port>"`).
- **Metro with `CI=1`** doesn't watch files, so edits never reach the app.
- **`Test sign-in failed: …`** (`e2e-sign-in-error`) prints Clerk's or Convex's message.
  `E2E reset is disabled` means `E2E_ENABLED` is missing on the deployment.
- **A red `user_not_found` overlay** during a reset means a query ran between `resetMe`
  and `getOrCreate`, with the seat hold not held. The hook holds the seat across the
  sign-out for this reason; if it shows again, look there first.
