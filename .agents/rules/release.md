# Releases

Pipelines release; agents never do. No `convex deploy`, no EAS build or update, no
`vercel deploy`, no `desktop-v*` tag, and no run of the workflows below. Each
workflow's header comment says what it does; one-time setup is in
`docs/setup/release.md`, `docs/setup/staging.md` and `docs/setup/pr-previews.md`.

| Trigger | Workflow | Ships |
|---|---|---|
| Push to `dev` (a merged PR) | `.github/workflows/staging.yml` | staging Convex deploy, then a preview OTA if `STAGING_MOBILE_OTA` is on. Vercel Previews of web/admin use staging |
| Push to `main` (merging `dev` into `main` **is** the release) | `.github/workflows/release.yml` | prod Convex first, then the EAS release (`apps/mobile/.eas/workflows/release.yml`) and the web/admin deploy hooks |
| PR labelled `preview-backend` | `.github/workflows/pr-preview.yml` | a Convex preview `pr-<n>`, plus web/admin previews against it |
| PR changing mobile's native layer | `.github/workflows/mobile-fingerprint.yml` | the `native-change` label: that PR ships as store builds, not an OTA |
| Tag `desktop-v<version>` | `.github/workflows/desktop-release.yml` | Tauri installers on a draft GitHub release |

- **Backend first, then clients.** Only `release.yml` deploys prod Convex; web and
  admin never deploy Convex, and the backend never waits on a client build. Binaries
  already in users' hands still call the old API: the store-gap rule
  (`packages/backend/AGENTS.md`). Topology and keys: `packages/backend/AGENTS.md`,
  "Deploy topology".
- **Minimum supported version.** Staff raise it per store in admin (`/app-version`),
  usually every fifth minor (1.20, 1.25…) and only once that release is live in that
  store; apps below it show "Update to continue" (`convex/appVersion/minimum.ts`).
  It reaches only apps that carry the check (1.18.0 on, by OTA), and it lets an app in
  while it can't read the minimum, so raising it alone never proves old callers are
  gone: retire a `packages/backend/DEPRECATIONS.md` entry only on that entry's own
  condition.
- **Evals:** changes under `convex/ai/**` and the paths each gate lists run the live
  eval gates (`intensity-gate.yml`, `mirror-gate.yml`, `letters-gate.yml`); the talk and memory gates
  (`talk-gate.yml`, `memory-gate.yml`) run only on their PR label or by hand.
