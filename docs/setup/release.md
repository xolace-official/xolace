# Release setup (Convex, Vercel, EAS)

One-time setup for releasing the backend, web, admin and mobile, written for someone
new to monorepos. An agent can't do any of it for you. Previews and the shared staging
backend (deployed on every merge into `dev`) have their own guide:
[staging.md](./staging.md).

## How it fits together

One GitHub repo. The **backend releases on its own**, from a GitHub Actions workflow;
web, admin and mobile are clients that release *after* it.

```
merge dev → main
      │
      ▼
.github/workflows/release.yml
  1. backend: convex deploy → prod (energetic-guineapig-283)   ← the ONLY Convex deploy
  2. then, in parallel:
     ├─ mobile: EAS release workflow (OTA or store build), if mobile files changed
     ├─ web:    Vercel deploy hook  → project "xolace-web"   (Root Directory apps/web)
     └─ admin:  Vercel deploy hook  → project "xolace-admin" (Root Directory apps/admin)
```

- **Two Vercel projects, one repo.** Each project points at a different folder (its
  *Root Directory*), and each folder has its own `vercel.json` saying how to build it.
  Each build installs the whole repo (bun workspaces need it) and builds only its app.
- **Web and admin never deploy Convex.** They're plain Next.js builds that read
  `NEXT_PUBLIC_CONVEX_URL` from their Vercel settings. Both builds fail if a Convex
  deploy key is ever added to them.
- **Vercel doesn't deploy `main` by itself.** Each `vercel.json` turns off Git deploys
  of `main` (`git.deploymentEnabled`), so Production only updates when the release
  workflow calls its deploy hook, after the backend is live.
- If the Convex deploy fails, nothing else ships. If web's build fails, the backend
  and mobile are unaffected.

What triggers what:

| You do | Convex | Web / admin (Vercel) | Mobile |
|---|---|---|---|
| Open or push a PR | nothing | Preview deploy (against staging) | `native-change` label only |
| Add the `preview-backend` label to a PR | its own Convex preview `pr-<n>` ([pr-previews.md](./pr-previews.md)) | extra CLI previews against it | nothing |
| Merge into `dev` | **staging** deployed ([staging.md](./staging.md)) | Preview deploy (against staging) | preview OTA, if opted in |
| Merge `dev` into `main` (a release) | **prod deployed** | **Production** deploy | release, if mobile files changed (or per `RELEASE_MOBILE_DEFAULT`) |

Merging `dev` into `main` **is** the release. The first one also replaces whatever the
old repo deployed to prod Convex; after that, never deploy Convex from the old
`xolace_mobile_app` repo again.

## Before you start

- Admin access to the GitHub repo, Vercel team access (with the Vercel GitHub app able
  to see `xolace-official/xolace`), and expo.dev access to the `xolace` project.
- Convex dashboard access to the `xolace-app` project (team `xolace-inc`). Prod:
  `energetic-guineapig-283`. Previews use the staging deployment in the separate
  `xolace-staging` project ([staging.md](./staging.md)), not anyone's dev deployment.
- Clerk: the production instance (domain `clerk.xolaceinc.com`, keys `pk_live_…` /
  `sk_live_…`) and the dev instance (`curious-kingfish-86`, keys `pk_test_…` /
  `sk_test_…`).
- Domain names for the two apps. This guide uses `app.xolaceinc.com` and
  `admin.xolaceinc.com`. Clerk's production keys only work on your own domain, not on
  `*.vercel.app`.

- Telegram: prod's bot is set up by hand once (`TELEGRAM_BOT_TOKEN`, then
  `configureBot`), never by the release. See [telegram.md](./telegram.md).

- Chat v1: everything a person does before, on and after the day `CHAT_V1_LIVE` goes on,
  its keys and the Clerk setting included, is in [chat-switch-day.md](./chat-switch-day.md).

## Step 1: Convex deploy key → GitHub

1. Convex dashboard → project `xolace-app` → switch to the **Production** deployment →
   **Settings** → **URL & Deploy Key** → **Generate Production Deploy Key**. It starts
   with `prod:`.
2. GitHub repo → **Settings → Environments → New environment** → name it
   **`production`**.
   - Optional but recommended: **Required reviewers** (you), so each release waits
     for a click before touching prod. **Deployment branches**: "Selected branches"
     → `main`.
3. In that environment → **Environment secrets → Add secret**: `CONVEX_DEPLOY_KEY`,
   paste the key. Don't save it anywhere else.

The release refuses any key that doesn't name `energetic-guineapig-283`, so the
staging key (also a `prod:` key, of `xolace-staging`) can't deploy here by mistake.

## Step 2: Create the web project in Vercel

1. Vercel → **Add New… → Project** → import `xolace-official/xolace`.
2. **Project Name:** `xolace-web`. **Root Directory:** click **Edit**, pick `apps/web`.
3. **Framework Preset:** Next.js (detected). **Build and Output Settings:** leave
   every override off; `apps/web/vercel.json` sets the install and build commands.
4. Add the environment variables (Step 3) before the first deploy if Vercel lets you.
   If it deploys anyway and fails, that's harmless.
5. After it's created, go to **Settings**:
   - **Build and Deployment → Root Directory:** make sure "Include files outside the
     root directory in the Build Step" is **on** (the build needs `packages/` and the
     root `bun.lock`).
   - **Environments → Production → Branch Tracking:** set the branch to **`main`**.
     GitHub's default branch is `dev`, and Vercel uses the default branch for
     Production unless you change this.
   - **Git → Deploy Hooks:** create a hook named `release`, branch `main`. Copy the
     URL (Step 6). Anyone with it can deploy, so treat it like a password.

## Step 3: Web environment variables

Settings → **Environment Variables**. Each variable is added per environment; untick
the ones a row doesn't belong to.

| Name | Production | Preview |
|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | `https://energetic-guineapig-283.convex.cloud` | the staging URL ([staging.md](./staging.md) Step 1) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `pk_live_…` | `pk_test_…` |
| `CLERK_SECRET_KEY` | `sk_live_…` (Sensitive) | `sk_test_…` (Sensitive) |
| `KIT_REPORT_SECRET` (web only) | same value as prod Convex (Sensitive) | same value as staging Convex (Sensitive) |
| `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` | the project token the mobile app uses | leave out |
| `NEXT_PUBLIC_POSTHOG_HOST` | the same host as mobile's `POSTHOG_HOST` | leave out |

The PostHog pair is optional and read only by a kit's public page; without both, it
sends nothing. Without `KIT_REPORT_SECRET`, that page's report form says it couldn't
send.

Never add `CONVEX_DEPLOY_KEY` here; the build refuses it. Leave Development empty;
local dev uses your `.env` files.

## Step 4: Web domain

Settings → **Domains** → add `app.xolaceinc.com` and follow the DNS instructions
(a CNAME to Vercel). In the **Clerk production** dashboard, check the domain is allowed
so sign-in works there.

The mobile app doesn't claim this domain yet, so kit links open the web page
everywhere (#1241). Making them open the app goes in this order:

1. The domain is attached here and production serves the files below.
2. The PR that claims it in `apps/mobile/app.config.ts` merges.
3. A store build ships; an OTA update can't carry the claim.

For the first, check that production serves all three with a 200, no redirect and no
sign-in:

- `https://app.xolaceinc.com/.well-known/apple-app-site-association`, as `application/json`
- `https://app.xolaceinc.com/.well-known/assetlinks.json`
- `https://app.xolaceinc.com/kit/anything`: "This kit isn't available anymore"

Phones check the two files when the app is installed or updated. On Android 11 and
lower, one domain that fails turns off every app link, gift links included.

## Step 5: Create the admin project

Same as Steps 2–4, with **Project Name** `xolace-admin`, **Root Directory**
`apps/admin`, the Convex and Clerk variables with the same values, its own `release` deploy
hook on `main`, and the domain `admin.xolaceinc.com`. Consider **Settings → Deployment
Protection** so preview admin URLs need a Vercel login.

## Step 6: GitHub secrets for the clients

Repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `VERCEL_DEPLOY_HOOK_WEB` | web's deploy hook URL (Step 2) |
| `VERCEL_DEPLOY_HOOK_ADMIN` | admin's deploy hook URL (Step 5) |
| `EXPO_TOKEN` | expo.dev → account/organization settings → **Access tokens** → a robot token |

A missing hook only skips that app (with a warning in the run); a missing
`EXPO_TOKEN` fails the mobile job.

The EAS release uploads the GitHub checkout, which has no gitignored files, so the
Android build gets `google-services.json` from an EAS **file** env var named
`GOOGLE_SERVICES_JSON` in the `production` environment. Upload it on expo.dev
(project → **Environment variables** → **Add** → type **File**, visibility
**Sensitive**) or, from `apps/mobile`:

```sh
bunx eas-cli env:create --environment production --name GOOGLE_SERVICES_JSON --type file --visibility sensitive --value ./google-services.json
```

Do the same for `preview` with `./google-services-preview/google-services.json` if
you build preview from a workflow. `app.config.ts` uses the variable when it is set
and the local copy otherwise. The fingerprint hashes the file's contents, not its
path, so both give the same runtime.

## Step 7: First release and checks

1. Push any commit to `dev`. Both Vercel projects make a **Preview** deploy; open them
   (sign-in uses the dev Clerk instance).
2. When ready, merge `dev` into `main`. Open **Actions → Release**:
   - `Deploy Convex (prod)` runs first (after your approval, if you set reviewers).
   - Then `Start EAS mobile release`, `Deploy web`, `Deploy admin` run.
3. Check Vercel shows a new Production deployment for each project, created by a deploy
   hook, and expo.dev shows the EAS workflow run.

To re-run a release by hand: **Actions → Release → Run workflow** on `main`. The
`mobile` input picks `auto` (only if mobile files changed), `always`, `native` or `skip`.

### Releasing without mobile

A merge into `main` has no inputs, so it uses the repository **variable**
`RELEASE_MOBILE_DEFAULT` (Settings → Secrets and variables → Actions → **Variables**),
or `auto` when it isn't set. To ship the backend, web and admin but not mobile:

```sh
gh variable set RELEASE_MOBILE_DEFAULT --body skip
# merge dev into main; the release runs with mobile skipped
gh variable delete RELEASE_MOBILE_DEFAULT
```

Delete it afterwards, or the next release skips mobile too. **One exception, the switch to
the new chat:** from step 7 to step 12 of [its guide](./chat-switch-day.md) it stays `skip`
for every release. `always` works the same way. A manual Run workflow ignores the variable and uses its own `mobile` input.

### Forcing new store builds

`auto` and `always` publish an OTA for a platform whose native fingerprint matches a
finished production store build, for example when only JavaScript changed since the
last build. `native` builds and submits new binaries for both platforms instead
(iOS: TestFlight, Android: Play internal), and never publishes an OTA:

```sh
gh variable set RELEASE_MOBILE_DEFAULT --body native
# merge dev into main, then wait for the run's mobile job to say
# "Mobile release forced to new store builds"; EAS builds and submits both platforms
gh variable delete RELEASE_MOBILE_DEFAULT
```

The mobile job reads the variable when it starts, after the backend deploy. Deleted before that, the
release falls back to `auto`, which can publish an OTA and submit nothing.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `CONVEX_DEPLOY_KEY secret is missing or not a production key` | Step 1: the secret must be in the `production` environment and start with `prod:`. |
| `CONVEX_DEPLOY_KEY is for …, not the prod deployment` | The `production` environment holds another project's key (likely staging's). Put prod's key back (Step 1). |
| `[web] / [admin] CONVEX_DEPLOY_KEY is set` in a Vercel build | Delete the key from that Vercel project. |
| Vercel can't find `packages/…` or `bun.lock` | Turn on "Include files outside the root directory" (Step 2.5). |
| Vercel deployed Production straight from a push | Production branch isn't `main`, or `git.deploymentEnabled` was removed from that app's `vercel.json`. |
| `VERCEL_DEPLOY_HOOK_… is not set` warning | Step 6. |
| Mobile job says "no mobile-relevant changes" | Expected for backend- or web-only releases. Use Run workflow with `mobile: always` to force one. |
| Mobile job says "Mobile release skipped" on a merge | The `RELEASE_MOBILE_DEFAULT` variable is `skip`; delete it once that release is done, but not between steps 7 and 12 of [the switch to the new chat](./chat-switch-day.md). |
| `Mobile mode '…' is not auto, always, native or skip` | Fix or delete the `RELEASE_MOBILE_DEFAULT` variable. |
| Clerk sign-in fails on the production domain | The domain isn't allowed in the Clerk production instance (Step 4). |
| Android EAS build: `"google-services.json" is missing` | The `GOOGLE_SERVICES_JSON` file env var isn't set in that EAS environment (Step 6). |
