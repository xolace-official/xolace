# Support kits: installing a kit after sign-up (deferred deep links)

Researched 2026-12-19 for [#1187](https://github.com/xolace-official/xolace/issues/1187), a
child of the Support Kits v1 map (#1181). Prices and vendor terms change; re-check them before
building. Tags: **[V]** checked on a primary source this session, **[S]** secondary source
only, **[U]** unverified. "Repo" means read in this repo at `origin/dev` (6f9af38d6).

## The question

A shared kit link opens a small public web page with "Add to Xolace". With the app installed, the
link should open the kit in the app. Without it, the person goes to the store, installs, signs up
(Clerk), and the kit should install itself on first open. What carries the kit across the store
install, on iOS and Android, without fingerprinting?

## TL;DR

- **Gift links already solve most of this.** #1027 built the exact pattern for gift codes:
  Universal Links / App Links, a code kept on the device through sign-in and onboarding, Play's
  install referrer on Android, and a typed-code fallback on iOS. A kit link is the same problem
  with a different id. Generalise that code; don't add a vendor.
- **Android is solved deterministically** by the Play install referrer
  (`referrer=kit_<id>` on the store link, read once with `expo-application`). No fingerprinting.
- **iOS has no platform channel across an App Store install.** Every vendor's iOS deferred link
  is either probabilistic matching on device signals (which Apple's rules call fingerprinting and
  forbid) or a clipboard read. Smart App Banner arguments and App Store custom product page deep
  links only reach an app that is already installed.
- **Recommendation:** no third-party link service. iOS gets two first-party, consent-shaped paths:
  the page copies the kit link when the visitor taps "Get Xolace", and after onboarding the app
  offers a system **Paste** button (`UIPasteControl` via `expo-clipboard`'s
  `ClipboardPasteButton`: no prompt, never a silent clipboard read); and the page tells people to
  tap the link again once Xolace is installed. This keeps Xolace's privacy manifest
  (`NSPrivacyTracking` false, no IDFA, Android `AD_ID` blocked) untouched and needs no ATT prompt.
- **Effort is small** (mostly mobile, a few days), but **associating a new path or host needs a
  store build**, and the AASA must not claim `/kit/*` before installed builds can handle it.

## What the repo already has

| Piece | Where | What it does |
|---|---|---|
| App scheme | `apps/mobile/src/lib/app-scheme.ts` | `xolace://` [repo] |
| iOS associated domains | `apps/mobile/app.config.ts` (`ios.associatedDomains`) | `applinks:www.xolaceinc.com`, `applinks:xolaceinc.com` [repo] |
| Android App Links | `apps/mobile/app.config.ts` (`android.intentFilters`) | `autoVerify`, both hosts, path prefixes `/lantern` and `/gift/` only [repo] |
| `.well-known` files | **not in this repo** | `apps/web/public` has none. The AASA and `assetlinks.json` live on `xolaceinc.com`, the marketing site, which is outside this repo (`docs/foundation/xolace-system-map-2026-12-14.md`, "SITE … outside this repo"). `apps/web` is `app.xolaceinc.com` (`docs/setup/release.md`). [repo] |
| Link rewrite | `apps/mobile/src/app/+native-intent.tsx` | Every incoming link passes `redirectSystemPath`, cold or warm, before the router; the app lock holds links until unlock [repo] |
| Gift link model | `apps/mobile/src/features/gifts/link/gift-link-model.ts` | Parses `https://(www.)xolaceinc.com/gift/<code>` or `xolace://gift/<code>`; parses Play's referrer for `gift_<code>` [repo] |
| Pending gift store | `…/gifts/link/pending-gift.ts` | Zustand persisted on the device (not the account): keeps the code while no one can claim, reads synchronously so `+native-intent` can keep it before render; newest intent wins (link or typed code beats referrer) [repo] |
| Claim watcher | `…/gifts/link/gift-link-host.tsx` | Mounted once someone is signed in and onboarded. Reads Play's install referrer **once per install** (Android), then opens the claim sheet for a kept code, or "Have a gift code?" once after onboarding [repo] |
| iOS fallback | `apps/mobile/src/app/(first-run)/gift-code.tsx`, `features/gifts/copy.ts` | "Have a gift code?" on sign-in and once after onboarding; **"The app never reads the clipboard by itself"** was an acceptance criterion of #1027 [repo] |
| Public lookup for the site | `packages/backend/convex/http.ts`, `gifts/lookup.ts`, `library/preview.ts` | The site reads server-side with no one signed in; a secret id goes in a POST body, never a URL; per-visitor rate limit keyed on an HMAC of the address [repo] |
| Minimum-version gate | `apps/mobile/src/app/(update-required)/` | The app can require an update, useful for timing AASA changes (below) [repo] |

**So gift links already solve:** installed-app opens, keeping the id through sign-in, signup and
onboarding, the app lock, the Android install case, and the "newest intent wins" rules. They do
**not** solve the iOS install case, which #1027 deliberately left to a typed code.

## How each platform behaves

### Installed app: Universal Links and App Links

- **Both open the app straight from an `https` link, and fall back to the website when the app
  isn't installed** [V: Expo, [Linking overview](https://docs.expo.dev/linking/overview/)].
- **iOS:** the AASA must be served over `https` "with a valid certificate and with no redirects".
  Since iOS 14, devices fetch it from Apple's CDN, which "requests the apple-app-site-association
  file for your domain within 24 hours". Devices "check for updates approximately once per week
  after app installation" [V: Apple,
  [Supporting associated domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains)].
  **The entitlement names the host; the AASA names the paths.** Adding `/kit/*` to the AASA on a
  host the app already claims reaches existing builds with no new build.
- **iOS same-domain rule:** "When a user browses your website in Safari and taps a universal link
  in the same domain, the system opens that link in Safari". A different domain opens the app [V:
  Apple, [Allowing apps and websites to link to your content](https://developer.apple.com/documentation/xcode/allowing-apps-and-websites-to-link-to-your-content);
  TN3155 says to use a different subdomain if a link on your site should open the app,
  [TN3155](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links)].
  So an "Add to Xolace" button on the kit page cannot rely on a same-host universal link. It should
  link to `xolace://kit/<id>`, or to the other host.
- **Right after install, the AASA may not be registered yet.** An Apple DTS engineer said: "Upon
  initial application installation, there is a brief delay during the download of the AASA file
  and its registration" [V: Apple Developer Forums,
  [thread 776156](https://developer.apple.com/forums/thread/776156)]. This matters for the
  "tap the link again" fallback; the custom scheme has no such delay.
- **Universal links "may not be enabled in every web browser"**; Safari implements all of it [V:
  TN3155]. In-app browsers (Instagram, some WhatsApp versions) may keep the page instead of
  opening the app [U: needs device checks].
- **Android:** `autoVerify` intent filters are verified at install against
  `https://<host>/.well-known/assetlinks.json`. On Android 11 and lower, **all** hosts in the
  manifest must verify. Android 15+ re-verifies in the background (up to seven days); Android 14
  and lower pick up file changes only at install or update [V: Android,
  [Verify App Links](https://developer.android.com/training/app-links/verify-android-applinks)].
  Unlike iOS, **a new path prefix is in the manifest, so it needs a build.**

### Not installed, Android: Play install referrer

- Play keeps a referrer for the install: "The install referrer information is available for 90
  days and doesn't change unless the app is reinstalled". Google advises invoking the API "only
  once the first time your app runs after install" [V: Android,
  [Play Install Referrer Library](https://developer.android.com/google/play/installreferrer/library)].
  It needs Play Store 8.3.73+ [V: Android,
  [Install Referrer](https://developer.android.com/google/play/installreferrer)].
- `expo-application`'s `getInstallReferrerAsync()` is Android-only and returns the referrer
  string. "The referrer URL may not be a complete, absolute URL". It throws
  `ERR_APPLICATION_INSTALL_REFERRER_UNAVAILABLE` where Play is missing (emulators) [V: Expo,
  [Application](https://docs.expo.dev/versions/latest/sdk/application/)].
- The repo already ships this: the site's store button passes `referrer=gift_<code>`
  (`gift-link-model.ts`). The `referrer=` parameter on a `play.google.com/store/apps/details`
  link is what the gift button uses [repo]. I did not re-find a current Google page that documents
  that URL parameter's format [U].
- This match is deterministic: one click, one install, no device signals.

### Not installed, iOS: no platform channel

- **Smart App Banner `app-argument`** reaches the app only "if the user has your app installed".
  A banner tap otherwise goes to the App Store with no context. Banners don't appear in the
  simulator [V: Apple,
  [Promoting apps with Smart App Banners](https://developer.apple.com/documentation/webkit/promoting-apps-with-smart-app-banners)].
- **App Store custom product page deep links** (iOS 18+) change the URL of the App Store's
  **Open** button for people who already have the app. An Apple engineer said on the forums that
  this is all they do [S: Apple Developer Forums search results,
  [thread 757367](https://developer.apple.com/forums/thread/757367)]. They are not a deferred
  link.
- **Clipboard.** In iOS 16+, "programmatic pasting raises a user alert that prompts the user for
  approval"; `UIPasteControl` is "a button that a person taps" and pastes "without a user prompt"
  [V: Apple, [UIPasteControl](https://developer.apple.com/documentation/uikit/uipastecontrol)].
  Expo's `ClipboardPasteButton` renders `UIPasteControl` on iOS 16+ and "allows pasting from the
  clipboard without requesting permission from the user". `getStringAsync` returns an empty string
  if the user denies the prompt [V: Expo,
  [Clipboard](https://docs.expo.dev/versions/latest/sdk/clipboard/)].
- **Fingerprinting** is banned outright, ATT or not: "you may not derive data from a device for
  the purpose of uniquely identifying it". The examples include "properties of a user's web
  browser and its configuration, the user's device and its configuration, … location, or … network
  connection". Apps "that reference SDKs (including … Attribution services …) that are, may be
  rejected" [V: Apple,
  [User privacy and data use](https://developer.apple.com/app-store/user-privacy-and-data-use/)].
- **ATT** covers "linking user or device data collected from your app with … other companies'
  apps, websites, or offline properties for targeted advertising or advertising measurement", or
  sharing with data brokers [V: same page]. Matching our own site's click to our own app's open,
  for app function, is not tracking under that definition. It needs no ATT prompt as long as no
  third party joins it with other data. Apple doesn't spell out the first-party case; this is a
  reading of the definition.
- Apple offers no supported deferred deep link; its forum answer pointed to Smart Banners and
  AASA fixes [V: forum thread 776156].

## Options compared

| Option | iOS reliability | Android reliability | Privacy | Cost | Effort here |
|---|---|---|---|---|---|
| **A. Extend gift links** (UL/App Links, device-kept id, Play referrer, iOS paste button and "tap again") | Installed: high. Fresh install: only if the person taps **Paste** or re-taps the link | Installed: high. Fresh install: high via referrer (Play installs only) | No device signals, no third party, no ATT, privacy manifest unchanged | $0 | Small: generalise `gifts/link`, a kit route, page work |
| **B. Account-held pending kit** (sign in on the web page, kit waits on the account) | High once signed in with the same account | High | First-party; but "which kits someone installed is private" means a web session now holds it | $0 | Large: web Clerk isn't ready (`apps/web` is a placeholder; static export breaks on `ClerkProvider`, per the 2026-12-14 system map). Adds a sign-up step before the install |
| **C. Branch** | IP and device-data "snapshot" matching, "attribute the user probabilistically"; NativeLink (clipboard) is opt-in [V: [Branch attribution methods](https://help.branch.io/developer-hub/docs/implement-attribution-methods), [NativeLink](https://help.branch.io/developers-hub/docs/nativelink-deferred-deep-linking)] | Referrer plus matching | Default matching collects "IP Address …, OS, OS version, device model, user agent": Apple's fingerprinting examples. A breakup-kit click goes to a third party | No public price, no free tier; "free trial on the Basics plan" [V: [Branch pricing](https://www.branch.io/pricing/)] | Medium: native SDK, config plugin, privacy manifest and Data Safety changes |
| **D. AppsFlyer OneLink** | Unified Deep Linking test logs show `"match_type":"probabilistic"`; requests carry IDFA/IDFV [V: [AppsFlyer UDL iOS](https://dev.appsflyer.com/hc/docs/dl_ios_unified_deep_linking)] | Referrer plus matching | Same concern; its SDK expects the `AD_ID` permission Xolace blocks [U] | Free "Zero" plan **excludes** deferred deep linking; Standard and up are custom-priced [V: [AppsFlyer deep-linking pricing](https://www.appsflyer.com/pricing/deep-linking/)] | Medium-large |
| **E. Adjust** | Attribution-first MMP, same model as C and D [U] | — | Same concern | Pricing page returned HTTP 429 this session [U] | Medium-large |
| **F. Detour (Software Mansion)**, the lightest vendor, Expo-friendly | "Probabilistic matching is the only option": user agent, screen size, system version, locale, timezone and IP; clipboard is one signal, only with paste permission [V: [Detour intro](https://detour.swmansion.com/docs/Fundamentals/introduction)]. "best-effort … some installs won't match" [V: [detour.swmansion.com](https://detour.swmansion.com/)] | Deterministic `click_id` through the referrer, else probabilistic | iOS method matches Apple's fingerprinting description; self-hosting only on Enterprise | Free 1,500 clicks/mo; $19/mo 70k; $79/mo 350k [V: detour.swmansion.com] | Small-medium; Expo blog post shows `+native-intent` integration [V: [Expo blog, 2026-07-22](https://expo.dev/blog/deferred-deep-linking-the-right-way)] |
| **G. Firebase Dynamic Links** | — | — | — | Shuts down "January 11th, 2027"; Google points to App Links / Universal Links or to other vendors [V: [FDL FAQ](https://firebase.google.com/support/dynamic-links-faq)] | Not an option |

Why not a vendor: on Android every vendor relies on the same install referrer we already read.
On iOS, the only thing a vendor adds is probabilistic matching. That conflicts with Apple's
fingerprinting rule and with Xolace's stance (privacy manifest declares no tracking; `AD_ID`
blocked in `app.config.ts`; `.agents/rules/analytics.md` sends no identifiers of that kind). It
would also hand a third party which kit link a person clicked: the map says which kits someone
installed is private, and a "breakup" kit click is exactly that.

## Recommendation: option A, gift links generalised to kit links

### The flow

1. **Link:** `https://<kit host>/kit/<shareId>`. What `shareId` reveals and whether unlisted kits
   can be shared is #1194's call; treat it like a gift code if it is a capability.
2. **App installed:** Universal Link / App Link → `+native-intent` → if someone can install
   (signed in, onboarded, not held by the app lock or the safeguard), open the kit's install
   sheet; otherwise keep `shareId` on the device and open the sheet after sign-in and onboarding
   (exactly `routeKeepingGiftCode`). The install is always a tap on that sheet, never silent: the
   kit adds tools to memory.
3. **Not installed, Android:** the page's "Get Xolace" goes to Play with `referrer=kit_<shareId>`;
   the one per-install referrer read parses `gift_` and `kit_`.
4. **Not installed, iOS:**
   - On "Get Xolace" the page writes the kit link to the clipboard (a user gesture on the web,
     `navigator.clipboard.writeText`) and says so: "We copied your kit link. After you sign up,
     tap Paste."
   - After onboarding (and on the sign-in screen, beside "Have a gift code?") the app offers
     "Got a kit link?" with a `ClipboardPasteButton`. The app still never reads the clipboard by
     itself, so #1027's rule holds.
   - The page also says "Already installed? Tap the link again", which opens the app through the
     universal link once the AASA is registered.
5. **Never** a typed kit code unless #1194 makes share ids short; links are the unit here.

Expected iOS loss: people who don't tap Paste or re-tap the link install Xolace without the kit.
That's acceptable for v1, whose job lists acquisition only as a side effect (#1181). Measure it
before buying anything.

### Where the kit page lives (decide with #1194)

- **On `xolaceinc.com` (the external site, like gift pages):** iOS needs only an AASA path, no
  build. **But that AASA change reaches every installed build within days, including builds with
  no kit route**, which would open the app onto `+not-found`. Add `/kit/*` to the AASA only once
  the kit build is the minimum version (the `(update-required)` gate), or accept the not-found
  screen for stragglers. Android needs `/kit/` in `intentFilters` (a build).
- **On `app.xolaceinc.com` (`apps/web`, as the map says):** add `applinks:app.xolaceinc.com` and an
  intent-filter host (one build). Serve `apps/web/public/.well-known/apple-app-site-association`
  and `assetlinks.json`. The AASA has no extension, so it needs an `application/json` header
  (`next.config.ts` `headers()` on the server build only; under `TAURI_BUILD` the files ship
  harmlessly in `out/`). Old builds don't claim this host, so they get the web page, which is a
  clean store-gap fallback. On Android 11 and lower all hosts must verify, so `assetlinks.json`
  must be live **before** that build ships. The same-domain rule means the page's own button uses
  `xolace://kit/<id>`.

The second is cleaner for the store-gap and keeps every file in this repo. Either way the button
falls back from the scheme to the store.

### What it needs

**Mobile (`apps/mobile`)**
- `app.config.ts`: `/kit/` path prefix (and the new host, if `app.xolaceinc.com`) in
  `android.intentFilters`; the host in `ios.associatedDomains` if new. **Native change → store
  build** (fingerprint runtime, so no OTA).
- Move the shared parts of `features/gifts/link` down to `src/lib` (features can't import each
  other): a generic pending-link store, one per-install referrer read that keeps `gift_` and
  `kit_`, and the "newest intent wins" rules. Gifts keep their sheet; kits add theirs.
- `features/kits/link/` (feature shape): `kit-link-model.ts` (parse `/kit/<id>` on either host
  and `xolace://kit/<id>`, and `kit_<id>` from the referrer) with tests, and a host that opens the
  install sheet when nothing covers the app.
- `+native-intent.tsx`: chain the kit rewrite beside `routeKeepingGiftCode`.
- The "Got a kit link?" paste entry (`ClipboardPasteButton`, iOS 16+; on Android the referrer
  covers installs, so a plain paste field is enough).
- Respect the map's rules: never offered while the safeguard is engaged. A kept link waits, as
  Plus and gift offers already defer to `lib/offerSafeguard.ts`.

**Web (`apps/web`, or the external site)**
- `/kit/[shareId]` page (Vercel server build; must not break `TAURI_BUILD=1`).
- "Add to Xolace": `xolace://kit/<id>`, then the store (Play with `referrer=kit_<id>`, App Store
  plain), plus a copy-to-clipboard on iOS.
- `.well-known` files and headers as above.

**Convex contract (additive, store-gap safe)**
- A public, read-only kit preview for the page: an internal function whose `returns` validator is
  the allow-list, like `library/preview.ts`. If `shareId` is a capability, use a POST body and a
  per-visitor limit, like `gifts/lookup.ts`. If the page lives in `apps/web`, a plain public query
  through `@xolace/backend/api` also works.
- `kits.byShareId` (the install sheet) and `kits.install({ shareId })`, idempotent per user and
  kit version, writing `tool` items with the existing `kit` source (`memory/itemValidators.ts`).
  Shapes belong to the "Convex contract and data model for kits" spec on the map.
- Analytics (`.agents/rules/analytics.md`): an install event with an enum
  `source: link | referrer | paste | shelf`, never the sharer or the kit's need. That enum is also
  how we measure the iOS loss.

**Checks:** simctl/adb link opens for installed and kept-link paths; a real Play install for the
referrer, and a real iOS install for paste and re-tap, on a device only (as #1027 noted).

## Unverified, worth checking before building

- How WhatsApp's and Instagram's in-app browsers treat a universal link and the Play store link
  on current iOS and Android [U].
- The Google page documenting the `referrer=` parameter on Play listing URLs (the repo's gift
  button relies on it) [U].
- Adjust's pricing (HTTP 429 this session) and whether AppsFlyer's SDK requires `AD_ID` [U].
- Whether `navigator.clipboard.writeText` works inside WhatsApp's and Instagram's in-app browsers
  on iOS [U].
