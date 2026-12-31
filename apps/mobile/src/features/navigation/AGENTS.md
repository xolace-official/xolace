# Navigation: the root guard, the tabs and the root seams

## The root guard

`src/app/_layout.tsx` shows one of five groups, decided by `rootGate` (`root-gate.ts`, a
pure function with its tests): `(first-run)` (promise, story, sign-in) while signed out
(never for someone Clerk has signed in only because Xolace can't be reached),
`(intake)` until onboarding is complete, then `(protected)`, with `(cant-reach)` in place
of the gate's spinner once Xolace can't be reached, or nobody has said for 10 seconds who is
signed in (Clerk down alone) (crisis resources and the chats saved on this phone open from it,
nothing else), and `(update-required)` over all of
them while the app is below its store's minimum supported version. Change who sees what
there and in its tests, never with a `<Redirect>` in a screen
(`protected-navigation.test.ts`). `seatHeld` (the store) keeps `(first-run)` up for the
seated moment after a sign-in; the sign-in hook releases it, and an onboarded account
goes straight to `(protected)`.

## Tabs and the root seams

The tabs are Today · Explore · Connect · You, plus Make, a search-role tab (iOS draws it
as a glass button beside the bar, Android as a fifth tab) (`TABS`, `tabs.ts`, drawn by
`components/app-tabs.tsx`). Today is the landing: "/" (where sign-in, intake and old links
arrive) hands over to `/today` at once (`(protected)/index.tsx`, `ReturnTo`), so the tabs
are the bottom of the stack. Home is `dismissTo("/today")` (`LANDING`,
`src/lib/landing.ts`); Reflect is `/reflect`, pushed over the tabs. What greets someone
coming back is `features/coming-back/`, composed on Today's route; nothing opens the
check-in on its own. Where a screen PR adds to the shell:

- **A tab's content:** its route shim, `src/app/(protected)/(tabs)/<tab>/index.tsx`,
  renders the tab's screen. The tab's label and icon are its `TABS` entry.
- **A root screen:** an entry in the feature's `screens.ts` (`apps/mobile/AGENTS.md`,
  "Feature shape").
- **A host:** an entry in `ROOT_HOSTS` (`hosts.ts`). A host is a component the
  `(protected)` layout keeps mounted above the stack while someone is signed in: it
  listens and renders nothing, or draws over every screen (the arrivals moment). It is not
  a route and has no options; a host that opens a screen navigates to that screen's route.
  Hosts are siblings after the native stack, so they can't draw over a natively presented
  screen (the player, a form sheet) and position themselves absolutely. The layout maps
  the list; don't edit its lines. `OpeningQuestionsHost` is the exception, in the root
  layout: it has to be listening before onboarding ends.
- **A path that moved:** an entry in `MOVED` (`moved-paths.ts`), its `MovedRoute` shim at
  the old path (plus `[...rest]` for subpaths) and an entry in `screens.ts`;
  `moved-paths.test.ts` checks all three.
- **Notification taps** follow the stack rule in `apps/mobile/AGENTS.md`
  (`notificationTapPlan`: home is `dismissTo("/today")`, except on a held screen in
  `src/lib/held-routes.ts`, where a tap tears nothing down but a sheet that may close).
  The chat list is a tab, with no way back to what is under it, so over what stays a tap
  that leads there goes nowhere, until the tabs are open again over it; a chat doesn't stay, so it goes back down past it. A tap closes the sheets on the way first. **A new sheet
  needs its line in `SHEETS_ON_TAP`** (`src/lib/sheets-on-tap.ts`): `keeps words` if it can hold words, `stays` if it runs something or shows crisis help.
  **Crisis help drawn inside a page** calls `useHoldsForHelp`
  (`src/lib/use-holds-for-help.ts`), or a tap can take the page away or strand them above it, and
  late lines are read out over it.
