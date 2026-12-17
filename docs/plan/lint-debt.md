# Lint debt from the xolace_app move

Code moved in from `xolace_app` (Phase 2) predates Ultracite, so some Biome rules
are switched off where that code breaks them. Each later PR that fixes a rule
deletes its switch-off and updates its count here.

## How the switch-offs work

Each debt rule has its own override, listing only the places that break it today:

- a rule that breaks 15 files or fewer lists those files;
- a bigger rule lists the folders that hold them (`src/features/<name>/**` in
  mobile, `packages/backend/convex/<name>/**` in backend; a file directly under
  `src/lib/` or `convex/` is listed as the file).

Any other file, including every new file outside a listed folder, gets the full
rules. Until December 2026 the switch-offs covered all of `src/**` and
`convex/**`, so new code took on the old debt: from October to December mobile
went from 1,422 to 2,188 and backend from 882 to 2,309.

Mobile's overrides live in `apps/mobile/biome.json` (the root override list does
not reach files under a nested config); backend's live in the root `biome.json`.

## Paying a rule off

1. Count what is left, from the package folder. `--only` runs a rule even where it
   is switched off:

   ```sh
   bunx biome lint --only=style/useTemplate src            # apps/mobile
   bunx biome lint --only=style/useTemplate convex scripts # packages/backend
   ```

2. Fix a folder or the whole rule, then delete that folder's line, or the rule's
   whole override, from the config.
3. Update the rule's row below; delete the row when it reaches zero.

Never add a path to an override: fix the new code instead.

## Order

Cheapest first, one PR per batch and package:

1. **Small rules** (10 or fewer), then **likely bugs** (`noLeakedRender`,
   `useExhaustiveDependencies`, `noUnnecessaryConditions`, `noEmptyBlockStatements`,
   `useAwait`, `noShadow`, `noEvolvingTypes`, `noUnusedImports`), then **big and
   mechanical** (`useConsistentTypeDefinitions`, `useTopLevelRegex`,
   `useDestructuring`, `noNamespaceImport`, `noVoid`, `noNonNullAssertion`), then the
   rest (`noArrayIndexKey`, `noEqualsToNull`, `noExportedImports`, `useOptionalChain`,
   mobile's `noAwaitInLoops`): done, December 2026.
2. **Decided as policy** (December 2026), in the root `biome.json`, so these are not debt:
   - `noAwaitInLoops` is off in `packages/backend`: awaiting writes in order inside a
     mutation is usually intended, and `Promise.all` changes the behaviour. Mobile keeps
     the rule; a loop whose order matters there says why in a `biome-ignore`.
   - `noBitwiseOperators` is off everywhere: the uses are hashing, seeded random
     numbers, colour maths and a timing-safe compare, all on purpose.
   - `noIncrementDecrement` allows `i++` only as a `for` loop's update
     (`allowForLoopAfterthoughts`); everywhere else it is `+= 1`.
3. **`noExcessiveCognitiveComplexity`** stays at the preset's limit of 20 and is the one
   debt left. Each fix is a refactor, so an old function is split when a PR changes it,
   and its file or folder leaves the override once nothing in it is over the limit.

`style/noNestedTernary` is not debt here: it is a warning repo-wide (48 in
mobile, 5 in backend).

## `apps/mobile` (54 errors, 1 rule)

Paths: `src/**`, `vitest.setup.ts`, `metro.config.js`. Counts include tests.

| Rule | Count | Files | Most in |
|---|---:|---:|---|
| `complexity/noExcessiveCognitiveComplexity` | 54 | 48 | `src/features/first-run` 8, `src/features/today` 5 |

## Effects in `apps/mobile` (705 effects, 417 files, 72 entries)

The `no-unreasoned-effect` Grit plugin (`CODING_STANDARDS.md`, "Effects") is on
for all of web, admin and `packages/ui`. In mobile it is one override in
`apps/mobile/biome.json` whose `includes` start with `src/**` and then exclude, with
`!`, each folder or file that had an effect when the rule landed (December 2026).
A plugin can't be switched off per path the way a rule can, so the debt is those
`!` lines.

To pay a folder off, delete its `!` line and lint it, from `apps/mobile`:

```sh
bunx biome lint src/features/reflect
```

Remove each effect it reports that a derivation, handler or `key` can replace, and
give each one that stays its reasoned `biome-ignore`.

Never add a `!` line: new code takes the rule.

## Manual memoization in `apps/mobile` (111 calls, 43 files, 23 entries)

The `no-manual-memo` Grit plugin (`CODING_STANDARDS.md`, "React") is on for all of
web and admin, which had no `useMemo`, `useCallback` or `memo()`. In mobile it is
one override in `apps/mobile/biome.json`, built like the effects one above: `src/**`
minus a `!` line for each folder or file that had a call when the rule landed
(December 2026).

To pay a folder off, delete its `!` line and lint it, from `apps/mobile`:

```sh
bunx biome lint src/features/app-lock
```

Drop each call it reports, unless it is one of the five cases `CODING_STANDARDS.md`
allows; then name that case in a reasoned `biome-ignore`. Most of mobile's calls are
in `features/reflect/session` (29), so start with the small folders.

Never add a `!` line: new code takes the rule.

## Manual memoization in `packages/ui` (48 calls, 4 files, 4 entries)

`packages/ui` took the `no-manual-memo` rule once admin's coverage test showed web and
admin's builds compile it. Four vendored components had calls, each a `!` line in the
rule's override in the root `biome.json`: `file-upload.tsx` (18), `stepper.tsx` (17),
`sortable.tsx` (11) and `sidebar.tsx` (2). The compiler skips the first three
(`apps/admin/src/react-compiler-coverage.test.ts` lists why), so fix what it names
before dropping their memos; in `stepper.tsx` and `sortable.tsx` the memos themselves
are part of why it skips. Pay one off as for mobile: delete its `!` line, then
`bunx biome lint packages/ui`.

## Real clocks and real waits in tests (141 hits, 46 files)

Two Grit plugins (`.agents/rules/testing.md`, "Writing tests") cover every
`*.test.*` and `*.spec.*` file, from two overrides at the end of the root
`biome.json`, each followed by a `!` line per place that broke it when they landed
(December 2026):

- `no-wall-clock-in-tests` (138 reads in 44 files): 11 backend folders, one backend
  file and `apps/cli/src/auth/file-lock.test.ts`. Most are seed values
  (`createdAt: Date.now()`) in backend tests that never turn on fake timers.
- `no-real-time-wait-in-tests` (3 waits): the two CLI lock tests and the memory
  eval's deployment test.

Mobile has no line, and must keep it that way: the root's test globs reach files
under `apps/mobile/biome.json`, but a path the root lists does not. Pay a folder
off by turning on fake timers in its tests (`vi.useFakeTimers()`, then
`vi.setSystemTime(...)`) or passing a fixed `now`; then delete its line and run
`bunx biome lint packages/backend/convex/<folder>`.

## `packages/backend` (55 errors, 1 rule)

Paths: `convex/**`, `scripts/**`.

| Rule | Count | Files | Most in |
|---|---:|---:|---|
| `complexity/noExcessiveCognitiveComplexity` | 55 | 48 | `convex/ai` 13, `convex/memory` 7 |

### ESLint

`@convex-dev/eslint-plugin` v5 (`packages/backend/eslint.config.js`), all warnings:

| Rule | Count |
|---|---:|
| `@convex-dev/no-duplicate-indexes` | 8 (`schema.ts`; dropping an index is a schema change, so it gets its own PR) |
| `@convex-dev/no-top-of-hour-crons` | 3 (left as is) |
| `@convex-dev/explicit-table-ids` | 2 (downgraded to `warn`) |
| `@convex-dev/no-filter-in-query` | 1 |
