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

**React Compiler is on** (web, admin, mobile): write plain components and let it
memoize. Add `useMemo`, `useCallback` or `memo()` only for:

- a Context Provider `value` object;
- functions in `useEffect` dependency arrays (removing them loops the effect);
- a `useSyncExternalStore` `subscribe` function;
- bodies containing `try/finally` (the compiler skips them);
- `memo()` on a component that opts out with `"use no memo"`.

The `vercel-react-best-practices` skill is advice; this file wins where they differ.
Skip its `rerender-memo`, `rerender-simple-expression-in-memo` and other
`memo`/`useMemo`/`useCallback` advice (React Compiler handles it), and
`client-swr-dedup` (client data comes from Convex hooks, which already dedupe).

Next.js: fetch server data in Server Components.

## Organization

- **Colocate by feature.** New code goes in a folder named for its feature, on both
  backend (`convex/<feature>/`) and client (`src/features/<feature>/`), with its tests
  beside it. Horizontal dirs (`hooks/`, `services/`, `types/`, `helpers/`,
  `interfaces/`) take no new files; the exceptions are design-system primitives,
  cross-cutting infra (`providers/`, `store/`, `lib/`) and themes.
- Import from the module that defines a thing: no barrel files (index re-exports).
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
- What to test and which tier to run: `.agents/rules/testing.md`.

## Where Biome can't help

Business-logic correctness, naming, architecture, edge cases, UX and accessibility
behaviour, and comments that explain *why*: those are on you.
