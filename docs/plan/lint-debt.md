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

1. **Small rules** (10 or fewer): mobile and backend tables, bottom up.
2. **Likely bugs**: `noLeakedRender` (a bare `0` outside `<Text>` crashes React
   Native), `useExhaustiveDependencies`, `noUnnecessaryConditions`,
   `noEmptyBlockStatements`, `useAwait`, `noShadow`, `noEvolvingTypes`,
   `noUnusedImports`.
3. **Big and mechanical**, folder by folder: `useConsistentTypeDefinitions` (has
   an unsafe fix), `useTopLevelRegex`, `useDestructuring`, `noNamespaceImport`,
   `noVoid`, `noNonNullAssertion`.
4. **Decide before fixing**: these may be better switched off for good, as a
   written policy, than paid off:
   - `noAwaitInLoops` in Convex: awaiting writes in order inside a mutation is
     often intended, and `Promise.all` changes the behaviour.
   - `noBitwiseOperators`: hashing, seeded random numbers and colour maths.
   - `noIncrementDecrement`: style only (`i++` in `for` loops).
   - `noExcessiveCognitiveComplexity`: each one is a refactor; raising the limit
     is an option.

`style/noNestedTernary` is not debt here: it is a warning repo-wide (100 in
mobile, 18 in backend).

## `apps/mobile` (2188 errors, 38 rules)

Paths: `src/**`, `vitest.setup.ts`, `metro.config.js`. Counts include tests.

| Rule | Count | Files | Most in |
|---|---:|---:|---|
| `style/useConsistentTypeDefinitions` | 1039 | 718 | `src/features/reflect` 54, `src/features/today` 54 |
| `suspicious/noUnnecessaryConditions` | 144 | 78 | `src/features/reflect` 23, `src/lib/widgets` 18 |
| `correctness/useExhaustiveDependencies` | 120 | 45 | `src/features/today` 24, `src/features/reflect` 23 |
| `style/noIncrementDecrement` | 109 | 59 | `src/components/xolace-face` 19, `src/features/first-run` 16 |
| `style/useDestructuring` | 84 | 73 | `src/features/first-run` 9, `src/features/coming-back` 8 |
| `suspicious/noBitwiseOperators` | 83 | 11 | `src/features/first-run` 44, `src/features/vent` 12 |
| `performance/useTopLevelRegex` | 75 | 52 | `src/features/reflect` 7, `src/features/connect` 6 |
| `performance/noNamespaceImport` | 62 | 58 | `src/features/letters` 8, `src/features/connect` 7 |
| `complexity/noVoid` | 59 | 28 | `src/features/reflect` 19, `src/features/plus` 9 |
| `complexity/noExcessiveCognitiveComplexity` | 57 | 51 | `src/features/first-run` 8, `src/features/today` 5 |
| `suspicious/noArrayIndexKey` | 54 | 46 | `src/features/today` 7, `src/components/shared` 6 |
| `suspicious/noEmptyBlockStatements` | 42 | 31 | `src/features/reflect` 5, `src/lib/stream-chat` 5 |
| `correctness/noUnusedImports` | 37 | 23 | `src/features/today` 11, `src/features/quotes` 10 |
| `suspicious/noShadow` | 37 | 24 | `src/features/pieces` 7, `src/features/today` 5 |
| `suspicious/noLeakedRender` | 33 | 24 | `src/features/quotes` 16, `src/components/shared` 3 |
| `style/noNonNullAssertion` | 21 | 11 | `src/components/ui` 10, `src/lib/notification-tap.ts` 3 |
| `suspicious/noEqualsToNull` | 21 | 16 | `src/features/you` 4, `src/components/shared` 2 |
| `style/noExportedImports` | 20 | 16 | `src/app/(protected)` 11, `src/features/pieces` 5 |
| `suspicious/useAwait` | 15 | 7 | `src/features/app-lock` 6, `src/features/purchases` 3 |
| `performance/noAwaitInLoops` | 12 | 12 | `src/features/gifts` 2, `src/features/quotes` 2 |
| `style/useTemplate` | 9 | 2 | `src/components/shared` 9 |
| `performance/noBarrelFile` | 6 | 6 | `src/app/_layout.tsx` 1, `src/components/ui` 1 |
| `suspicious/noExplicitAny` | 6 | 4 | `src/lib/notification-tap.ts` 2, `src/lib/test` 2 |
| `suspicious/noNestedPromises` | 6 | 6 | `src/features/connect` 2, `src/features/achievements` 1 |
| `suspicious/useIterableCallbackReturn` | 5 | 5 | `src/features/connect` 1, `src/features/first-run` 1 |
| `complexity/noForEach` | 4 | 4 | `src/features/connect` 1, `src/features/reflect` 1 |
| `style/useAtIndex` | 4 | 4 | `src/components/xolace-face` 1, `src/features/reflect` 1 |
| `style/useDefaultSwitchClause` | 4 | 4 | `src/lib/haptics` 2, `src/features/intake` 1 |
| `suspicious/noConfusingVoidType` | 4 | 4 | `src/features/gifts` 1, `src/features/plus` 1 |
| `suspicious/noShadowRestrictedNames` | 4 | 3 | `src/components/ui` 2, `src/features/reflect` 2 |
| `correctness/noUnusedVariables` | 3 | 3 | `src/features/connect` 1, `src/features/peer-reflection` 1 |
| `suspicious/noAssignInExpressions` | 2 | 2 | `src/features/talk` 1, `src/lib/native-appearance.ts` 1 |
| `suspicious/noReturnAssign` | 2 | 2 | `src/features/talk` 2 |
| `complexity/useOptionalChain` | 1 | 1 | `src/features/achievements` 1 |
| `correctness/noVoidTypeReturn` | 1 | 1 | `src/lib/haptics` 1 |
| `style/useConsistentMethodSignatures` | 1 | 1 | `src/features/lantern` 1 |
| `style/useNodejsImportProtocol` | 1 | 1 | `metro.config.js` 1 |
| `style/useShorthandAssign` | 1 | 1 | `src/features/vent` 1 |

## `packages/backend` (2309 errors, 35 rules)

Paths: `convex/**`, `scripts/**`.

| Rule | Count | Files | Most in |
|---|---:|---:|---|
| `performance/noAwaitInLoops` | 788 | 272 | `convex/memory` 156, `convex/outreach` 69 |
| `performance/useTopLevelRegex` | 294 | 114 | `convex/admin` 59, `convex/memory` 32 |
| `style/useConsistentTypeDefinitions` | 279 | 159 | `convex/ai` 56, `convex/memory` 30 |
| `style/noIncrementDecrement` | 228 | 123 | `convex/memory` 39, `convex/outreach` 23 |
| `style/noNonNullAssertion` | 153 | 61 | `convex/test` 51, `convex/compounding` 30 |
| `suspicious/useAwait` | 136 | 81 | `convex/test` 31, `convex/pieces` 30 |
| `style/useDestructuring` | 63 | 47 | `convex/ai` 10, `convex/compounding` 8 |
| `suspicious/noEmptyBlockStatements` | 61 | 42 | `convex/test` 16, `convex/outreach` 9 |
| `complexity/noExcessiveCognitiveComplexity` | 54 | 47 | `convex/ai` 13, `convex/memory` 7 |
| `suspicious/noShadow` | 43 | 27 | `convex/memory` 13, `convex/pieces` 5 |
| `suspicious/noBitwiseOperators` | 33 | 10 | `convex/memoryEval` 12, `convex/ai` 9 |
| `suspicious/noEvolvingTypes` | 32 | 24 | `convex/memory` 6, `convex/compounding` 5 |
| `complexity/useOptionalChain` | 22 | 17 | `convex/xolacerChat.ts` 3, `convex/exercises.ts` 2 |
| `suspicious/noUnnecessaryConditions` | 20 | 13 | `convex/ai` 15, `convex/memoryEval` 2 |
| `style/noExportedImports` | 12 | 7 | `convex/ai` 3, `convex/letters` 3 |
| `style/useConsistentBuiltinInstantiation` | 10 | 6 | `convex/outreach` 5, `convex/audio` 4 |
| `style/useAtIndex` | 9 | 7 | `convex/compounding` 2, `convex/exercises.ts` 2 |
| `style/useErrorCause` | 8 | 7 | `convex/memoryEval` 2, `convex/ai` 1 |
| `style/useTemplate` | 8 | 7 | `scripts/kindling` 3, `convex/ai` 2 |
| `suspicious/noEqualsToNull` | 8 | 7 | `convex/lib` 3, `convex/ai` 2 |
| `suspicious/useStaticResponseMethods` | 8 | 6 | `convex/pieces` 5, `convex/outreach` 3 |
| `suspicious/noExplicitAny` | 6 | 3 | `convex/jobs` 3, `convex/lib` 2 |
| `style/useCollapsedIf` | 5 | 4 | `convex/ai` 2, `convex/imports` 1 |
| `suspicious/noAssignInExpressions` | 5 | 5 | `convex/ai` 2, `scripts/kindling` 2 |
| `style/useDefaultSwitchClause` | 4 | 3 | `convex/lib` 3, `convex/ai` 1 |
| `correctness/noUnusedFunctionParameters` | 3 | 3 | `convex/imports` 1, `convex/jobs` 1 |
| `correctness/noUnusedVariables` | 3 | 3 | `convex/compounding` 1, `convex/gifts` 1 |
| `suspicious/noImplicitAnyLet` | 3 | 2 | `convex/lib` 2, `convex/ai` 1 |
| `suspicious/noReturnAssign` | 3 | 3 | `convex/ai` 3 |
| `complexity/noVoid` | 2 | 2 | `convex/ai` 1, `convex/test` 1 |
| `complexity/useLiteralKeys` | 2 | 1 | `convex/test` 2 |
| `complexity/noCommaOperator` | 1 | 1 | `convex/ai` 1 |
| `complexity/noUselessSwitchCase` | 1 | 1 | `convex/ai` 1 |
| `correctness/noUnusedInstantiation` | 1 | 1 | `convex/streaks` 1 |
| `style/noParameterAssign` | 1 | 1 | `convex/library` 1 |

### ESLint

`@convex-dev/eslint-plugin` v5 (`packages/backend/eslint.config.js`), all warnings:

| Rule | Count |
|---|---:|
| `@convex-dev/no-duplicate-indexes` | 8 (`schema.ts`; dropping an index is a schema change, so it gets its own PR) |
| `@convex-dev/no-top-of-hour-crons` | 3 (left as is) |
| `@convex-dev/explicit-table-ids` | 2 (downgraded to `warn`) |
| `@convex-dev/no-filter-in-query` | 1 |
