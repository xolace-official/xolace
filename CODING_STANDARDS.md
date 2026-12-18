# Coding standards

How code is written in this repo, on every surface. Code review checks changes
against this file. Backend code also follows `.agents/rules/convex.md`; each app's
`AGENTS.md` adds its own conventions.

## Tooling

**Ultracite**, a zero-config Biome preset, formats and lints from one root
`biome.json`. Biome enforces the mechanical rules (modern syntax, React hook and JSX
rules, accessibility, unsafe DOM APIs, Next.js elements), so this file holds only what
it can't check.

- Fix: `bun run fix` (`ultracite fix`) · Check: `bun run check` · Diagnose:
  `bunx ultracite doctor`. While iterating, `bun run check:changed` runs Biome on the
  changed files for you.
- The husky pre-commit hook runs `ultracite fix` on staged files; fix what it reports.
- Repo-specific checks are Biome Grit plugins in `tools/biome/`, wired up in
  `biome.json`'s `overrides`.
- Three preset rules are relaxed on purpose (December 2026; why: `docs/plan/lint-debt.md`):
  bitwise operators are allowed (`noBitwiseOperators` off), `i++` only in a `for` header
  (`noIncrementDecrement` with `allowForLoopAfterthoughts`; elsewhere `+= 1`), and
  `packages/backend` may `await` inside a loop (`noAwaitInLoops` off there).

Write code that is accessible, performant, type-safe and maintainable. Prefer clarity
and explicit intent over brevity.

## Types

- Type parameters and return values where it helps a reader.
- `unknown` over `any` (Biome checks it everywhere but `packages/backend/convex`).
  Take `unknown` at a boundary and narrow it with a guard or a validator; keep `as`
  for the rare check TypeScript can't follow.
- `as const` for immutable values and literal types.
- `??` for defaults, so a `0` or `""` survives (Biome only checks `?.`).
- Named constants for numbers that mean something (Biome's magic-number rule is off).

## Async and errors

- Await every promise you start, or return it, and use its result. `async/await` over
  promise chains.
- Catch an error only where you can handle it: recover, add context, or report it.
- Throw `Error` objects whose message says what failed. Handle error cases first,
  with early returns.
- Shipped code writes nothing to the console: remove debug `console.log` calls before
  committing (Biome's console rule is off).

## React

**React Compiler is on** (web, admin, mobile, and `packages/ui` through web and
admin's builds): write plain components and let it memoize. Add `useMemo`, `useCallback` or `memo()` only for:

- a Context Provider `value` object;
- functions in `useEffect` dependency arrays (removing them loops the effect);
- a `useSyncExternalStore` `subscribe` function;
- bodies containing `try/finally` (the compiler skips them);
- `memo()` on a component that opts out with `"use no memo"`.

The `no-manual-memo` Grit plugin reports every `useMemo`, `useCallback` and `memo()`
in web, admin, `packages/ui` and mobile (tests excepted). One that stays names its
case on the line above: `// biome-ignore lint/plugin/no-manual-memo: Provider value
object`. Code from before the rule is listed as debt: mobile's in
`apps/mobile/biome.json`, four `packages/ui` files in the root `biome.json`
(`docs/plan/lint-debt.md`).

The compiler skips a function it can't handle without a word, and that function then
re-renders unmemoized. A `react-compiler-coverage.test.ts` in mobile, web and admin
(admin's also covers `packages/ui`) compiles every source file as a release build
does and fails on a skip it doesn't list.
When it fails, change the code (the usual causes: reading `ref.current` during
render, `try/finally`, a conditional inside `try`); never add to its list. A file on
the list is the one place a manual memo can still pay off.

The `vercel-react-best-practices` skill is advice; this file wins where they differ.
Skip its `rerender-memo`, `rerender-simple-expression-in-memo` and other
`memo`/`useMemo`/`useCallback` advice (React Compiler handles it), and
`client-swr-dedup` (client data comes from Convex hooks, which already dedupe).

Next.js: fetch server data in Server Components.

### Effects

An effect is for keeping something outside React in step with a component while it
is mounted: a listener, timer, subscription, native module, imperative API, or a
resource held until unmount. Anything else has a better home: derive it during
render, do it in the event handler, key the component to reset state, read data
from Convex or the store, or drive a shared value with `useDerivedValue` /
`useAnimatedReaction`.

The `no-unreasoned-effect` Grit plugin reports every `useEffect`,
`useLayoutEffect` and `useInsertionEffect` in web, admin, `packages/ui` and mobile
(tests excepted). An effect that stays says what it keeps in step, on the line
above:

```tsx
// biome-ignore lint/plugin/no-unreasoned-effect: a window keydown listener for Cmd/Ctrl+B
useEffect(() => { … }, [toggleSidebar]);
```

Each suppression names one rule on one line. `scripts/check-suppressions.ts`
(in `check:changed` and CI) rejects `biome-ignore lint:`, `biome-ignore
lint/plugin:` and file-wide or range suppressions of a plugin. Mobile code from
before the rule is listed as debt in `apps/mobile/biome.json`
(`docs/plan/lint-debt.md`).

## Organization

- **Colocate by feature.** New code goes in a folder named for its feature, on both
  backend (`convex/<feature>/`) and client (`src/features/<feature>/`), with its tests
  beside it. Horizontal dirs (`hooks/`, `services/`, `types/`, `helpers/`,
  `interfaces/`) take no new files; the exceptions are design-system primitives,
  cross-cutting infra (`providers/`, `store/`, `lib/`) and themes.
- Import from the module that defines a thing: no barrel files (index re-exports).
- Cross a package line by name (`@xolace/...`), never by a relative path out of the
  package. Biome's `noRestrictedImports` refuses another app, a relative path into
  another package, `@xolace/backend/convex/*` outside mobile and `@xolace/ui` outside
  web, admin and docs: patterns in the root `biome.json`, repeated in each of
  `apps/mobile/biome.json`'s import overrides, since an override there replaces them.
- **Small files.** `.tsx` files anywhere and `.ts` files in `apps/` stay under ~200
  lines; `bun run check:changed` warns past it. Split a component by screen area
  (`apps/mobile/AGENTS.md`, "Feature shape").
- Small focused functions; name complex conditions as booleans; early returns over
  nesting.

## Security

Validate and sanitize user input where it enters: Convex `args` validators on the
backend (`.agents/rules/convex.md`).

## Tests

- Assertions inside `it()` / `test()`; `async/await`, not done callbacks.
- Commit tests without `.only` / `.skip`. Keep `describe` nesting shallow.
- What to test, when a test is worth committing (the keep bar) and which tier to run:
  `.agents/rules/testing.md`.

## Bugs review keeps catching

Review bots caught these again and again on the Memory v2 PRs (#1091 to #1120). Check
every change for them before you ask for review.

- **Copies of memory outlive memory off and forget.** Anything that copies words or
  IDs out of memory (a card's anchor, a cached question, a profile line, a widget
  snapshot, a Talk's opening context, an embedding, undo metadata) must be dropped or
  re-read through the memory gate when personal memory goes off or the item is
  forgotten. Look for a field set from a gated read and later served without the
  gate, and for a cleanup that lists some copies but not the new one.
  (#1116 `followUps/waiting.ts`: stored anchors served after forget; #1093
  `memory/gate.ts`: the legacy profile kept serving a forgotten claim.)
- **Re-check after every await that crosses time.** An action that read state, then
  waited on a model, a fetch or a retry, must re-read what it relied on (memory
  setting, do-not-record list, the session still existing, the item's version) in
  the mutation that writes. On the client, a promise that resolves after the user
  left the screen or changed the setting must not navigate or write to whatever is
  current now. Look for checks done only before the await, and for `.then`/`await`
  followed by `router.*` or a store write with no "still here, still the same
  thing" guard. (#1093 `memory/items.ts`: a pending extraction relearned a fact
  forgotten during the model call; #1119 `use-tool-sheet.ts`: navigation ran after
  the user had left.)
- **Time and days.** A "day" is the user's local day in their stored time zone;
  say which day a value means and use the helper that computes it, never
  `toISOString().slice(0, 10)` unless the value really is a UTC day. Fix the day
  when the thing happened (the turn, the answer), not when a job later runs, since
  time zones change and pushes run late across midnight. A query cannot read the
  clock (the `no-date-now-in-query` Biome plugin; Convex reruns a query only when
  its rows change): pass the day or instant in from the client. Look for day maths
  on `Date.now()` in a worker, and for anything computed once that must flip at
  local midnight. (#1094 `memory/items.ts`: every turn of a Talk took the newest
  turn's date; #1118 `followUps/waiting.ts`: a question that never turned over
  at midnight.)
- **Filter before the limit.** `take(N)` or a page counts rows your JS then
  discards, so a filter after it can drop rows it should have kept and return
  fewer than N, or none. Put the condition in the index range, or read pages until
  N rows survive; test with more than N rows the filter rejects. Also check that
  the index order is the order you mean ("newest answered" is not "newest
  created"). (#1093 `memory/remember.ts`: the newest 100 were taken before
  excluding forgotten rows; #1120 `memory/gate.ts`: expired events filled the
  limit.)
- **Tests that pass for the wrong reason.** Before trusting a green test, break
  the code it guards and watch it fail. Look for: an "other user" made in a fresh
  backend, so the test hits a missing row rather than the ownership check; a
  rejection that fires on an earlier check than the one under test; `undefined`
  reads that pass whether a row was patched or deleted (assert the row exists);
  fake timers or a fixed clock that make two timestamps equal so an ordering or
  "after" check passes by tie. (#1116 `followUps/anchors.test.ts`,
  #1119 `followUps/nextStep.test.ts`.)

## Where Biome can't help

Business-logic correctness, naming, architecture, edge cases, UX and accessibility
behaviour, and comments that explain *why*: those are on you.
