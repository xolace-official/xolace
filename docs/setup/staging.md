# Staging setup (Convex, Vercel, EAS)

One-time setup for the **shared staging backend**, written for someone new to
monorepos. An agent can't do any of it for you. Read [release.md](./release.md) first:
staging is the same machinery pointed at a different Convex project.

## Why staging exists

Before this, web and admin Vercel **Preview** deploys and the EAS **`preview`** builds
all talked to one person's own Convex dev deployment (`groovy-mandrill-892`). Every
collaborator's preview wrote to it, and `convex dev` from that laptop could replace
the code under them. Staging is a deployment nobody develops against: only CI deploys
it, from `dev`.

## How it fits together

```
merge a PR into dev
      │
      ├─ .github/workflows/staging.yml
      │    1. backend: convex deploy → staging (project xolace-staging, Production deployment)
      │    2. mobile (opt-in): EAS preview-update workflow → OTA on channel "preview",
      │                        if mobile files changed
      │
      └─ Vercel (by itself): Preview deploy of xolace-web and xolace-admin,
                             reading NEXT_PUBLIC_CONVEX_URL = staging
```

| You do | Convex | Web / admin (Vercel) | Mobile |
|---|---|---|---|
| Open or push a PR | nothing | Preview deploy (against staging) | `native-change` label only |
| Merge into `dev` | **staging deployed** | Preview deploy (against staging) | preview OTA, if opted in and mobile files changed |
| Merge `dev` into `main` (a release) | **prod deployed** | Production deploy | release, if mobile files changed |

- **Staging is its own Convex project**, `xolace-staging`, and staging is that
  project's *Production* deployment. Prod stays `energetic-guineapig-283` in
  `xolace-app`. A separate project means a separate deploy key, separate data and
  separate env vars, and staging behaves like prod (no server errors sent to clients,
  only admins can edit it).
- **Same Clerk as dev.** Staging accepts the Clerk *development* instance
  (`curious-kingfish-86`, `pk_test_…`), so previews sign in with test accounts.
- **PR previews use staging too.** A PR's Vercel preview runs the PR's web code
  against the staging backend built from `dev`. If the PR adds a Convex function, the
  preview can't call it until the PR is merged; test those against your own dev
  deployment, or add the `preview-backend` label for a per-PR backend
  ([pr-previews.md](./pr-previews.md)).
- **Vercel may finish first.** Vercel builds the `dev` push at the same time as the
  workflow deploys Convex, so a preview can be live for a minute before the backend
  catches up. Acceptable for staging. Production avoids this with deploy hooks.
- The workflow refuses to deploy if its key is the prod key, and `release.yml` refuses
  to deploy if its key is anything but prod's.

## Before you start

- Convex dashboard access to team `xolace-inc` (admin, to create a project).
- Admin on the GitHub repo, access to both Vercel projects (`xolace-web`,
  `xolace-admin`) and the expo.dev project `xolace`.
- The values for the backend's env vars (Step 4). Most can be copied from the dev
  deployment `groovy-mandrill-892` (Dashboard → Settings → Environment Variables).

## Step 1: Create the `xolace-staging` project

1. [dashboard.convex.dev](https://dashboard.convex.dev) → team `xolace-inc` →
   **Create Project** → name it **`xolace-staging`**.
2. Pick a region. Staging is for testing, so the region closest to the team is fine;
   matching prod (US East) makes latency comparable.
3. Open the project and switch to its **Production** deployment (top bar). Note its
   name (two words and a number, like `happy-otter-123`) and its URL
   (`https://<name>.convex.cloud`, possibly with a region part). You need the URL in
   Steps 6 and 7.

## Step 2: Staging deploy key → GitHub

1. In `xolace-staging`, on the **Production** deployment: **Settings → URL & Deploy
   Key → Generate Production Deploy Key**. It looks like `prod:<name>|…`, and `<name>`
   must be the staging deployment from Step 1, **not** `energetic-guineapig-283`.
   **Permissions:** deploy, plus **run internal actions**. The seed functions
   (`seed:seedReflections`, `seed:seedExercises`, `seed:seedQuotes`) are internal
   actions; without that permission the seed step fails with
   `deployment:functions:runInternalActions`.
2. GitHub repo → **Settings → Environments → New environment** → name it
   **`staging`**.
   - **Deployment branches and tags:** "Selected branches and tags" → add `dev`.
   - No required reviewers: staging should deploy on every merge without a click.
3. In that environment → **Environment secrets → Add secret**: `CONVEX_DEPLOY_KEY`,
   paste the key. Don't save it anywhere else (not Vercel, EAS or a `.env` file).

Two environments, two secrets with the same name: `production` holds prod's key,
`staging` holds staging's. Each workflow only reads its own.

## Step 3: Clerk issuer

Staging uses the Clerk **development** instance. Its JWT issuer (the "Frontend API
URL") is `https://curious-kingfish-86.clerk.accounts.dev`; confirm it in the Clerk
dashboard → dev instance → **Configure → API keys** (or the Convex integration page).
You set it as `CLERK_JWT_ISSUER_DOMAIN` in Step 4. The Clerk dev instance already has
the Convex integration: its customized session token sets `aud: "convex"` and a
`role` claim (the dev deployment uses it), so nothing changes in Clerk.

## Step 4: Staging Convex environment variables

`xolace-staging` → Production deployment → **Settings → Environment Variables**. Set
these **before the first deploy**: the deploy fails without the two marked
"required to deploy".

Every name the backend reads (from `packages/backend/convex`, including
`auth.config.ts`, `convex.config.ts` and the components it mounts). "Dev value OK"
means you can copy the value from the dev deployment `groovy-mandrill-892`.

### Core

| Name | Purpose | Value for staging |
|---|---|---|
| `CLERK_JWT_ISSUER_DOMAIN` | Which Clerk instance's tokens are accepted (`auth.config.ts`). **Required to deploy.** | Clerk dev issuer (Step 3) |
| `CLERK_OAUTH_CLIENT_ID` | Accepts the CLI and desktop's OAuth ID tokens (`auth.config.ts`). Optional: unset, they get "Unauthenticated" | Client ID of the dev instance's OAuth app ([oauth-clients.md](./oauth-clients.md)) |
| `CLERK_SECRET_KEY` | Removes a deleted account's Clerk user (`jobs/clerkUserDeletion.ts`). **Prod needs its `sk_live_` key or the delete-account promise isn't kept**; unset, deletions wait in `clerk_user_deletions` and retry | Optional. Clerk dev instance key, which really deletes that test account from the instance dev deployments share too |
| `POSTHOG_PROJECT_TOKEN` | PostHog component project token. **Required to deploy.** | Dev value OK (or a staging PostHog project) |
| `POSTHOG_HOST` | PostHog API host. Optional | Dev value OK |
| `POSTHOG_PERSONAL_API_KEY` | PostHog feature-flag evaluation. Optional | Dev value OK |
| `POSTHOG_FLAGS_POLLING_INTERVAL_SECONDS` | How often flags refresh. Optional | Dev value OK, or leave unset |
| `REFLECTION_AUTHOR_KEY` | Keys the peer-reflection author tag so a contributor is never shown their own ([ADR 0002](../adr/0002-peer-reflection-author-tag.md)). **Never rotate it**: a new key shows every contributor their own again. Unset, sharing and matching still work, with errors logged. After setting it, run `migrations:tagReflectionAuthorsAll` once | New random value (32+ bytes), never prod's |
| `CONVEX_ENV` | `production` or `development`; picks cron intervals and gates the nightly quote job | **`development`** (keeps staging cheap; `production` would run prod schedules) |

### AI and voice

| Name | Purpose | Value for staging |
|---|---|---|
| `ANTHROPIC_API_KEY` | All text model calls (`convex/ai/`) | Dev value OK. Spends Anthropic credits |
| `OPENAI_API_KEY` | Embeddings (RAG) and moderation | Dev value OK. Spends OpenAI credits |
| `ELEVENLABS_VOICE_API_KEY` | Text-to-speech, vent and dictation | Dev value OK |
| `ELEVENLABS_AGENTS_API_KEY` | Companion talks (ElevenLabs agents) | Dev value OK |
| `TALK_AGENT_ID` | ElevenLabs agent used for talks | Dev value OK |
| `TALK_LLM_SECRET` | Bearer secret ElevenLabs sends to the talk LLM endpoint | New random value; the ElevenLabs agent pointed at staging must send the same |
| `ELEVENLABS_WEBHOOK_SECRET` | Verifies ElevenLabs post-call webhooks | Only if you add a webhook for staging's URL in ElevenLabs |
| `ELEVENLABS_DAILY_CAP_MINUTES_FREE` | Daily voice cap, free users. Optional (default 2) | Leave unset |
| `ELEVENLABS_DAILY_CAP_MINUTES_PLUS` | Daily voice cap, Plus users. Optional (default 8) | Leave unset |
| `DICTATION_DAILY_CAP_MINUTES_PLUS` | Daily dictation cap, Plus users. Optional | Leave unset |

The talk agent (`TALK_AGENT_ID`) also needs the pronunciation dictionary
[`elevenlabs/xolace-pronunciation.pls`](./elevenlabs/xolace-pronunciation.pls), so its
voice says "Xolace" like "solace" while the text keeps the real spelling. Upload it in
the agent's **Voice settings** in ElevenLabs. Every agent needs it, prod's included.

### Integrations

| Name | Purpose | Value for staging |
|---|---|---|
| `STREAM_API_KEY` | Stream Chat (Xolacer chat) | Dev Stream app OK |
| `STREAM_API_SECRET` | Stream Chat server secret | Dev Stream app OK |
| `REVENUECAT_WEBHOOK_AUTH` | Authorizes RevenueCat webhooks (32+ chars) | New random value; only matters if RevenueCat sends sandbox events to staging |
| `REVENUECAT_PACKS_WEBHOOK_AUTH` | Authorizes the credit pack webhook (`/webhooks/revenuecat-packs`, #968) | New random value, set as that integration's Authorization header |
| `REVENUECAT_SECRET_KEY` | v2 secret key (`customer_information:purchases:read`, `project_configuration:products:read`, and for gifted Plus months `customer_information:customers:read_write` and `project_configuration:entitlements:read`): verifies a pack purchase before granting it, grants a claimed Plus month (#1028), and revokes a refunded one (#1031) | The project's v2 secret key |
| `REVENUECAT_PROJECT_ID` | The RevenueCat project that key belongs to | The project id |
| `REVENUECAT_ALLOW_TEST_STORE` | `true` grants RevenueCat Test Store purchases of packs and gifts. App Store and Play sandbox purchases are granted everywhere without it, so TestFlight and App Review work against prod. Replaces `REVENUECAT_PACKS_ALLOW_SANDBOX`, which nothing reads | `true` on staging and dev; never set on prod |
| `GIFT_LOOKUP_SECRET` | Bearer secret the website's gift page sends to `POST /gifts/lookup` (#1037). Unset rejects every lookup | New random value; the website deployment pointed at staging must send the same |
| `KIT_REPORT_SECRET` | Bearer secret the website sends to `POST /kits/report` when someone reports a kit (#1247). Unset rejects every report | New random value; the website deployment pointed at staging must send the same |
| `R2_ACCESS_KEY_ID` | Cloudflare R2 (audio tracks) | Dev bucket OK |
| `R2_SECRET_ACCESS_KEY` | Cloudflare R2 | Dev bucket OK |
| `R2_ENDPOINT` | Cloudflare R2 | Dev bucket OK |
| `R2_BUCKET` | Cloudflare R2 bucket name | Dev bucket OK (a separate staging bucket is cleaner) |

### Feature switches (all optional)

| Name | Purpose | Value for staging |
|---|---|---|
| `DEV_TOOLS_ENABLED` | Turns on `convex/devTools.ts` helpers | `true` if testers need them; never on prod |
| `PREMIUM_DEV_OVERRIDE` | Everyone gets Plus | Leave unset (test real gating) or `true` for a demo |
| `KINDLING_DEV_UNLIMITED` | Lifts the one-kindling-per-day limit | Leave unset |
| `KINDLING_FREE_WEEKLY` | `true` gives users not on Plus one kindling a week (#1331); unset means off | Leave unset until it's being tried |
| `RANK_MIN_POPULATION` | Minimum population before percentiles show (default 50) | A small number like `3`, so ranks show with few testers |
| `XOLACER_CHAT_ENABLED` | Xolacer chat kill switch | Match dev |
| `CHAT_V1_LIVE` | Chat v1's switch (ADR 0019): `true` opens `api.chat.*`; unset means off | `true`, set by a person. Until then preview builds show the "Chat is moving in" screen. Prod's: [chat-switch-day.md](./chat-switch-day.md) |
| `CHAT_BAN_RECORD_KEY` | Keys the codes by which a chat ban outlives a deleted account (`convex/chat/moderation/signIns.ts`), with `CLERK_SECRET_KEY` to read the sign-ins. **Set it before `CHAT_V1_LIVE`, and never change it**: a ban recorded with the old key no longer matches anybody. Unset, or shorter than 32 characters, deletion and sign-up still work, no ban outlives its account, and errors are logged | New random value (32 characters or more), never prod's |
| `STREAM_GONE` | `true` once the Stream app has been deleted (ADR 0019): nothing calls Stream any more | Leave unset while old builds are tested here |
| `KITS_ENABLED` | Support kits switch; unset means on, `false` hides kits | Leave unset |
| `KEPT_QUESTIONS_ENABLED` | `true` lets people keep a question to come back to (#1392); unset means off | `true` once its questions are approved and switched on in admin |
| `PEER_LINE_ENABLED` | `true` puts one close peer reflection on the "You're not alone" card ([events and rules](../analytics/peer-line.md)); unset means off. It needs `REFLECTION_AUTHOR_KEY`: without it no line is shown. Before turning it on, run `migrations:allowPeerLines` once, after `migrations:tagReflectionAuthorsAll`; until then only newly shared ones can be a line | `true` once the card is approved |

That's **44 names**. Not in the list on purpose: `CONVEX_SITE_URL` (Convex sets it),
and `EVAL_OUT` / `TALK_EVAL_MODEL` (local eval runs only).

Telegram is outside that count: staging gets its own shared bot, never prod's or a
dev one. Set `TELEGRAM_BOT_TOKEN` and run `configureBot` as in
[telegram.md](./telegram.md).

Never use a `sk_live_`/production secret here. Staging is a test environment.

## Step 5: (Optional) automatic mobile preview OTAs

Off by default, because each OTA spends EAS quota. To turn it on: GitHub repo →
**Settings → Secrets and variables → Actions → Variables → New repository variable**:
`STAGING_MOBILE_OTA` = `true`. It also needs the `EXPO_TOKEN` repo secret, which
[release.md Step 6](./release.md#step-6-github-secrets-for-the-clients) already set up.

With it on, each merge into `dev` that touches `apps/mobile`, `package.json`,
`bun.lock` or `patches/` runs `apps/mobile/.eas/workflows/preview-update.yml`: an
OTA to the `preview` channel, built with the EAS `preview` environment. It reaches
installed `preview` builds with the same native fingerprint, so after a native change
(`native-change` label) only a new `preview` build gets it.

## Step 6: Point Vercel Previews at staging

In **both** `xolace-web` and `xolace-admin`: **Settings → Environment Variables** →
`NEXT_PUBLIC_CONVEX_URL` → edit the **Preview** value to the staging URL from Step 1.
Leave Production alone. The Clerk Preview values (`pk_test_…`, `sk_test_…`) stay as
they are.

Existing preview deployments keep the old URL until they rebuild (env vars are read at
build time). Push to `dev` or **Redeploy** the latest preview.

## Step 7: Point EAS `preview` at staging

expo.dev → project `xolace` → **Environment variables** → `EXPO_PUBLIC_CONVEX_URL` →
set the **preview** environment's value to the staging URL. Leave `development` and
`production` alone.

Already-installed `preview` builds keep the URL they were built or last updated with.
They switch on the next preview OTA (Step 5 or a manual
`bunx eas-cli workflow:run preview-update.yml`) or a new preview build.

## Step 8: First run

1. GitHub → **Actions → Staging → Run workflow**, branch `dev`, tick **seed**, mobile
   `skip` (or `auto`).
2. `Deploy Convex (staging)` deploys the code, then **Seed curated content** runs
   `seed:seedReflections`, `seed:seedExercises` and `seed:seedQuotes`. All three are
   safe to re-run: reflections skip existing text, exercises update by title, quotes
   skip when the library has any rows.
3. Badge art, quote backgrounds, Kindling tracks and the Browse library stay empty:
   the seed step doesn't fill them. Fill them from your machine, below in
   [Seeding staging with test content](#seeding-staging-with-test-content).

After that, every merge into `dev` deploys staging by itself. Seed again only after
wiping staging.

## Step 9: Verify

- **Actions → Staging**: the latest run on `dev` is green; the log shows
  `Deploying to staging deployment <your staging name>`.
- Convex dashboard → `xolace-staging` → **Deployments/History** shows a push with the
  message `staging <commit sha>`. `xolace-app` prod shows nothing new.
- Open the newest Vercel **Preview** of web, sign in with a Clerk test account, and
  check `xolace-staging` → **Data** → `users` gets a row. Same for admin.
- With Step 5 on: expo.dev shows the `preview-update` workflow run and an update on
  the `preview` channel; a `preview` build picks it up after a restart or two.

## Seeding staging with test content

The seed workflow fills only the text catalogues. Everything with media comes from
the release owner's machine: each script uploads to whichever deployment
`CONVEX_DEPLOY_KEY` names when you pass `--deploy-key`. Agents never run these
against staging.

**Before you start**

- A staging deploy key (Step 2) that may run internal functions. Generate a second
  one for your machine rather than copying the GitHub secret, and revoke it when
  you're done.
- The gitignored media on disk: `scripts/badges/media/`,
  `scripts/quote-backgrounds/media/` (made by `quote-backgrounds:process`),
  `scripts/kindling/dev/media/` and `scripts/library/dev/media/`.
- `ffmpeg` and `ffprobe` on `PATH` (Library narration previews).
- On the staging deployment (Step 4): `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
  `R2_ENDPOINT`, `R2_BUCKET` (Kindling audio and thumbs, Library covers and
  narration go to R2) and `OPENAI_API_KEY` (both ingests embed what they add, which
  spends OpenAI credits). Badge art and quote backgrounds go to Convex file
  storage and need no extra variable.

With `--deploy-key`, Kindling and Library read the small `dev/` trees, not the real
`prod/` catalogue: staging is for testing. Pass `--manifest` (and `--media` for
Kindling) to send a different tree. Without `--deploy-key`, a run with
`CONVEX_DEPLOY_KEY` set refuses, because the Convex CLI would follow the key.

**In order**, from `packages/backend`, in one shell with the key exported (type it
or read it from your password manager; don't save it to a file):

1. GitHub → **Actions → Staging → Run workflow** on `dev` with **seed** ticked
   (Step 8): reflections, exercises and quotes.
2. `bun run badges:upload --deploy-key`: badge art.
3. `bun run quote-backgrounds:upload --deploy-key`: quote backgrounds.
4. `bun run kindling:ingest:key`: Kindling topics and tracks. Run it before the
   Library, whose hubs can point at Kindling audio.
5. `bun run library:ingest:key`: Library sources, entries, hubs and narration.
6. Example partner kits, no key needed: Convex dashboard → `xolace-staging` →
   **Functions** → `kits/seedPartnerKits:run` → **Run function** with `{}`. It adds
   the needs and exercises it uses, so it works without the steps above.

Add `--dry-run` to steps 4 and 5 first: it prints the target, the tree and any
missing media, and calls nothing. Every step is idempotent, so re-run one that
failed. Afterwards run `unset CONVEX_DEPLOY_KEY`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `staging environment's CONVEX_DEPLOY_KEY secret is missing or not a production deploy key` | Step 2: the secret must be in the `staging` environment and start with `prod:`. A `dev:` or `preview:` key is refused. |
| `You do not have permission to perform this operation (deployment:functions:runInternalActions)` | The seed step: the key lacks "run internal actions". Generate a new staging key with it (Step 2) and replace the GitHub secret. |
| `CONVEX_DEPLOY_KEY is the PROD key` | You pasted prod's key into `staging`. Replace it with the `xolace-staging` key, and check prod's key didn't leak anywhere else. |
| Release fails with `not the prod deployment … (a staging key?)` | The `production` environment holds the staging key. Put prod's key back (release.md Step 1). |
| Deploy fails on `CLERK_JWT_ISSUER_DOMAIN is not set` or a missing `POSTHOG_PROJECT_TOKEN` | Step 4: set them on the staging deployment, then re-run the workflow. |
| Job waits forever on "Waiting for review" | The `staging` environment has required reviewers. Remove them (Step 2). |
| `Deployment branch not allowed` | Add `dev` to the `staging` environment's deployment branches (Step 2). |
| Preview signs in but every call is "Unauthenticated" | `CLERK_JWT_ISSUER_DOMAIN` on staging isn't the dev Clerk issuer, or the preview uses a different Clerk key. |
| Preview still talks to `groovy-mandrill-892` | Step 6 not saved for **Preview**, or the preview was built before the change. Redeploy. |
| Preview briefly errors with "Could not find public function" after a merge | Vercel finished before the backend. Wait for the Staging run, then reload. |
| Mobile job is skipped | `STAGING_MOBILE_OTA` isn't `true` (Step 5), or no mobile files changed (use Run workflow with mobile `always`). |
| `The EXPO_TOKEN secret is not set` | release.md Step 6. |
