# Agent and team tooling from the sample apps

Researched 2026-12-17 by Claude Code. These are recommendations, not decisions.

**The question.** What can Xolace take from t3code, clarity, amber and duo so that
many people and agents can work in the repo at once, with mistakes caught early and
cheaply? In particular, how do we keep `useEffect` in check?

**Baseline.** Xolace is already ahead of three of the four samples. It has Ultracite,
Grit plugins in `tools/biome/`, a lint-debt ratchet (`docs/plan/lint-debt.md`),
`check:changed` with Convex codegen drift, a format-on-edit Claude hook,
`setup:worktree`, a single `ci-ok` check, PR-title and fingerprint workflows, eval
gates, and a PR template with surfaces and merge danger. Only t3code, a large
open-source repo where most PRs are written by agents, goes clearly further. Most of
what follows comes from it.

Paths are relative to `sample apps/<repo>-main/`.

## Shortlist

In order. The first four are about React hygiene and reinforce one another.

| # | What | From | Effort |
|---|---|---|---|
| 1 | Every `useEffect` states what it syncs with, or it fails lint | t3code | S rule, M rollout |
| 2 | No `useMemo`/`useCallback` outside the cases `CODING_STANDARDS.md` allows | t3code | S rule, S rollout |
| 3 | React Compiler coverage test: a file that silently bails out fails | t3code | M |
| 4 | Close the suppression loopholes | t3code | S |
| 5 | Merge driver for `convex/_generated/api.d.ts` | duo | S |
| 6 | Review bot told which doc each path follows, and never auto-approving new suppressions | t3code | S |
| 7 | A "keep bar" for tests, plus test-hygiene rules | t3code | S |
| 8 | PR size label and test-delta comment | t3code | S |
| 9 | Import boundaries as lint, not prose | t3code | S |
| 10 | Two-tier mobile e2e on PRs: blocking script plus a reporting explorer | amber | L |

## 1. Keeping `useEffect` in check

### What t3code does

`oxlint-plugin-t3code/rules/no-unreasoned-state-sync.ts` reports **every** effect
hook (`useEffect`, `useLayoutEffect`, `useInsertionEffect`) in web, mobile and
packages, tests excepted. An effect may stay only with a suppression that names what
it keeps in step:

```tsx
// oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for the reopen shortcut
useEffect(() => { ... }, []);
```

A second rule, `require-suppression-reason`, rejects a suppression with no reason.
t3code has about 960 effects in product code and about 780 carry a reason. That is
the evidence it works at scale: not a ban, but a toll that makes each effect a
decision.

The lint message is written for agents. It walks the alternatives before it shows
the way out, and that is most of why it works:

> Is it computable from props or state? Compute it during render. Does it respond to
> a user action? Do it in that handler. Does it reset state when a prop changes? Key
> the component on that prop. ... An effect is right only when it keeps something
> outside React in step with this component while mounted. ... Moving the same logic
> into a ref or store to dodge this rule is not a fix.

### Why not a total ban

Some effects are correct: listeners, timers, native modules, `AppState`, keyboard and
other subscriptions. A blanket ban pushes agents to hide effects in custom hooks or
refs, which is worse. A required reason keeps them visible and searchable
(`grep no-unreasoned-effect`).

### Xolace today

| Package | Effect calls | Files |
|---|---:|---:|
| `apps/mobile/src` | 705 | 417 |
| `apps/admin` | 7 | 7 |
| `packages/ui` | 5 | 4 |
| `apps/web/src` | 1 | 1 |
| `apps/cli`, `packages/backend` | 0 | 0 |

A rough classification of 532 mobile effects with simple bodies: 123
listeners or timers (keep), 131 driving an animation (many could be
`useDerivedValue` or `useAnimatedReaction`), 41 analytics on mount (a candidate for
one shared screen-view hook, which doesn't exist yet), about 60 that set state (often
a derivation or a `key`), and 171 others. The two middle groups are where the payoff
is.

### Proposal

A Grit plugin, `tools/biome/no-unreasoned-effect.grit`. It was prototyped against
Biome 2.5.15 in this repo's `node_modules`:

```grit
language js

or {
	`useEffect($...)`,
	`useLayoutEffect($...)`,
	`useInsertionEffect($...)`,
	`$_.useEffect($...)`,
	`$_.useLayoutEffect($...)`
} as $call where {
	register_diagnostic(span=$call, message="<the message below>")
}
```

Checked in the prototype:

- It catches `useEffect`, `React.useEffect` and `useLayoutEffect`.
- `// biome-ignore lint/plugin/no-unreasoned-effect: <reason>` clears one effect.
- Biome already rejects an empty reason (`suppressions/parse`: "Reason is missing and
  can't be empty"), so t3code's second rule comes free.

The message, adapted from t3code to Xolace's stack:

> Before keeping this effect: Can it be computed during render? Do that; React
> Compiler memoizes it. Does it answer a user action? Do it in the handler. Does it
> reset state when a prop changes? Key the component on that prop. Does it load app
> data? Read it from Convex or the store. Does it push a value into a shared value?
> Use `useDerivedValue` or `useAnimatedReaction`. An effect is right only when it keeps something outside
> React in step while mounted: a listener, timer, native module, subscription or
> imperative API. If so, say what on the line above:
> `// biome-ignore lint/plugin/no-unreasoned-effect: <what it syncs with>`.
> Moving the logic into a ref or a custom hook to dodge this rule is not a fix.

**Scope:** `apps/mobile/src/**`, `apps/web/src/**`, `apps/admin/**`,
`packages/ui/**`, excluding `**/*.test.*`.

**Rollout**, using the lint-debt pattern that already exists:

1. Turn the rule on everywhere. Mobile lists today's offending feature folders in its
   `apps/mobile/biome.json` override, as `docs/plan/lint-debt.md` does, so new
   folders and new files get the full rule from day one.
2. Fix web, admin and `packages/ui` in one PR (13 effects).
3. Pay mobile off folder by folder. For each effect, remove it or annotate it. When a
   folder is clean, delete its line. Track the count in `lint-debt.md`.

Without step 1's folder scoping, an agent editing an old file would still add effects
freely. A stricter option is t3code's: annotate every existing effect in one
mechanical PR (a reason such as "legacy: unreviewed"), so the rule applies to every
file at once and the debt becomes greppable.

## 2. No manual memoization

t3code's `no-manual-memo` flags `useMemo`, `useCallback` and `memo()`, because React
Compiler owns memoization. Its companion, `no-hookless-use-function`, flags a `use*`
function that calls no hooks, because the compiler skips it and its result is rebuilt
on every render.

Xolace's `CODING_STANDARDS.md` already lists the five cases where manual memoization
is allowed, but nothing enforces them, and mobile has 110 `useMemo`/`useCallback`
calls. The same Grit-plus-reason pattern fits: flag every call, and let the five
allowed cases say which one they are in the suppression. `no-hookless-use-function`
is harder in Grit (match `function use$X` whose body contains no `use*` call). Try
it, and drop it if the pattern is too noisy.

## 3. React Compiler coverage test

`apps/mobile/src/reactCompilerCoverage.test.ts` compiles every client file with
Metro's exact Babel config and the compiler's logger on. It fails when a file bails
out, unless that file is in a `KNOWN_BAILOUTS` map with a reason. It also fails on a
stale entry, so the map only shrinks. `check:changed` runs it only for changed files.

This matters here because rules 1 and 2 assume the compiler memoizes. A file that
reads a ref during render or mutates a prop silently loses that, and nothing tells
you. Port it for `apps/mobile` (Babel) first. Next's compiler in web and admin would
need its own harness.

## 4. Close the suppression loopholes

Biome requires a reason on a `biome-ignore`, but the prototype found two ways around
any plugin rule:

- `// biome-ignore lint/plugin: <reason>` silences every plugin on that line;
- `// biome-ignore-all ...` (and `-start`/`-end`) silences a whole file or range.

Add a check to `check:changed` (and the CI lint job) that fails on these in changed
files, except for an allowlist. t3code's `.macroscope/approvability.md` also refuses
to auto-approve any PR that adds or widens a suppression. That pairs well with this.

## 5. Merge driver for generated Convex types

Since October, `packages/backend/convex/_generated/api.d.ts` changed in 95 commits,
nearly every backend branch. Two parallel backend branches always conflict there,
though the file is never edited by hand.

duo (`scripts/setup-git.sh`, `.gitattributes`) handles its generated Xcode project
like this:

- the file gets `merge=regenerate`, a driver that keeps one side's copy;
- `post-merge` and `post-rewrite` hooks regenerate it and say "commit the result";
- `setup-git.sh` writes the attributes into `.git/info/attributes` too, so old
  branches merge the same way.

For Xolace, run `convex codegen` in the hook when this worktree has a dev deployment
(as `check:changed` step 2d already checks). Otherwise print the command. The CI
codegen-drift job still catches a wrong result. Wire it into husky's `prepare`.

## 6. Tell the review bot which doc each path follows

t3code's `.coderabbit.config.ts` maps each internal doc onto path globs (`DOC_RULES`),
so the reviewer holds changed code to its area's rules. `.macroscope/` adds
check-run agents for narrow concerns (`test-signal.md`, `ui-consistency.md`).
clarity's reviewer (`.expo-code-review/`) has three agents (correctness, security,
consistency) and a coordinator that dedupes. It reads its config from the base commit
only, so a PR can't rewrite its own review, and it never fails the PR.

Xolace has the rules in prose: `.agents/rules/*.md` and "Bugs review keeps catching"
in `CODING_STANDARDS.md`, but no reviewer config in the repo. Whichever bot reviews
PRs, give it a path map like `DOC_RULES`: `packages/backend/convex/**` →
`.agents/rules/convex.md`, memory code → the memory section of `CODING_STANDARDS.md`,
analytics → `.agents/rules/analytics.md`.

## 7. A keep bar for tests, plus test hygiene

t3code `docs/internals/15_testing.md`: commit a test only if it catches a realistic
regression that types, lint and existing tests miss, **and** users would hit it or it
guards a high-stakes area. Extend an existing test before adding a file. A reviewer
asking for a test must name the regression. "Tests kept: none" is a normal PR line.
Agents otherwise write many low-value tests that slow CI and repeat the code.

Its test lint rules map onto Xolace's own review findings ("tests that pass for the
wrong reason": fake timers that tie two timestamps). The cheap ones to port as Grit:
`no-wall-clock-in-tests` (no `Date.now()`/`new Date()` in a test without a fixed
clock), `no-test-in-loop` (use `.each`) and `no-real-time-wait-in-tests` (no
`setTimeout` sleeps).

Add the keep bar as a short section in `.agents/rules/testing.md`.

## 8. PR size and test delta

t3code `pr-size.yml` labels `size:XS` to `XXL` from effective changed lines, and
`.github/scripts/test-delta.cjs` comments when a PR adds more than 8 test cases or 150
test lines. Both are cheap signals that an agent PR grew past "one problem per PR".

## 9. Import boundaries as lint

AGENTS.md says an app imports no other app and clients reach the backend only through
`@xolace/backend/api`. Only the admin API rule (`no-admin-api.grit`) is enforced.
t3code puts every such boundary in `no-restricted-imports` (for example, no root
import of `client-runtime`, subpaths only). Biome's `noRestrictedImports` is already on
in the Ultracite preset with no paths. Give it the paths per app: `apps/*` may not
import `apps/*` or `packages/backend/convex/**` directly.

## 10. Agent e2e on PRs (later)

amber `.eas/workflows/pr-e2e.yml`:

- Fingerprint the build. If a build with that hash exists, repack it with the PR's JS
  (minutes); otherwise do a full simulator build.
- A scripted suite blocks the PR.
- An explorer agent reads the PR title, body and changed screens, hunts for bugs,
  and only reports.

Xolace already has the fingerprint workflow and Argent e2e in `apps/mobile`, so this
is mostly wiring. It costs EAS minutes and model calls, so make it label-gated like
the eval gates.

## Smaller ideas

- **Cache a passing `check:changed`** keyed by a hash of the diff (t3code), so an agent
  re-running it before reporting done gets the answer instantly. Add `--compact`, which
  prints only failing output and the summary, to save agent context.
- **One `GATE: PASS|FAIL` line** (duo `scripts/release.py gate`), and a `--clean` mode
  that runs in a temporary worktree merged with `dev`, so it tests what would land.
  `check:changed` already prints a summary, so this is a small addition.
- **Worktree setup markers** (t3code `scripts/setup-worktree.ts`): write
  `.xolace/setup-running` with a PID, so a second agent waits instead of racing
  `bun install`.
- **`apps/mobile/AGENTS.md` is 363 lines** and changed in 68 commits since October. It
  is the context every mobile agent pays for. Move how-it-works detail into code
  comments or `docs/`, as the root AGENTS.md's "Hit every surface" docs rule already
  says.
- **A subagent limited to one script** (duo `.claude/agents/translator.md`) is a good
  shape for narrow, repeated jobs such as "regenerate and commit Convex codegen".

## Not worth taking

- t3code's PR limits, vouching and auto-close bots (`pr-limits.yml`, `pr-vouch.yml`):
  built for thousands of outside contributors.
- t3code's ~150 Effect rules and its oxlint stack: Xolace is on Biome, and Grit covers
  the rules above.
- duo's CHANGELOG union driver: Xolace squash-merges and has no shared changelog.
- clarity's design-token grep audit: Xolace already enforces it as Grit
  (`no-hex-color`, `no-faked-font-style`).
