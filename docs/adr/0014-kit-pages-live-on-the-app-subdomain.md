---
status: accepted
---

# Support kit pages live on app.xolaceinc.com, not the marketing site

A shared support kit link is `https://app.xolaceinc.com/kit/<id>`, served by `apps/web` in its Vercel server build, though gift pages live on the marketing site `xolaceinc.com`, outside this repo. Three reasons:

- **Old builds.** Every installed build re-reads `xolaceinc.com`'s Apple app-site-association file (AASA) within about a week, without an app update, so adding `/kit/*` there would open kit links in builds that have no kit screen, onto not-found. Old builds never claim the new host, so for them a kit link stays a working web page.
- **The backend.** The page reads Convex (the kit preview, closed links, the report form), which `apps/web` does through `@xolace/backend/api` under this repo's checks.
- **The safety wording.** It stays in one repo with the app and the review rules.

Decided in [Sharing a support kit: the link, privacy and the web page](https://github.com/xolace-official/xolace/issues/1194).

## Considered options

- **`/kit/*` on `xolaceinc.com`, beside gifts.** Needs no new host, and iOS needs no build. Gifts avoided the old-build problem only because their build shipped before the path went live. Kits would have to wait until the kit build is the minimum version, or send stragglers to not-found. Each change to the preview would ship in two repos.

## Consequences

- `app.xolaceinc.com` must serve `/.well-known/apple-app-site-association` (as `application/json`) and `assetlinks.json` **before** the store build that claims the host ships. On Android 11 and lower, one host that fails to verify turns off every app link, gift links included.
- Opening links from this host in the app needs that one store build: `applinks:app.xolaceinc.com` on iOS, a new intent-filter host on Android. The claim lands in its own PR once the host is live (`docs/setup/release.md`, Step 4); until then a kit link opens the web page, with or without the app.
- The page's server reads the kit from a public GET, `/kits/page` (`packages/backend/convex/kits/webPage.ts`), not `@xolace/backend/api`: the web server keeps each answer until the clock minute ends, so a kit that's stopped or taken down can show for up to 60 seconds more. Its `returns` is the list of what the web may show.
- The `/kit/[id]` route exists only in the server build. The desktop static export (`TAURI_BUILD=1`) leaves it out.
- The page's own "Add to Xolace" button links to `xolace://kit/<id>`, because iOS opens a link to the same domain in Safari, not in the app.
- Gifts and kits sit on different hosts until someone has a reason to move gifts.
