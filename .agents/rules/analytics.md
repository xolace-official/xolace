# Analytics (PostHog)

Product events go to PostHog from the server (`@posthog/convex`, `convex/posthog.ts`),
from mobile (`posthog-react-native`) and, on a kit's public page only, from web
(`posthog-js`, with no person or cookie). They tell us whether a feature works; they
are never a record of what someone said or felt.

## Never sent

- Anything a person wrote or was sent: a description, lyrics, a title, a plan's text,
  a message, a letter, a vent, even hashed or truncated.
- Anything from a session or its Understanding, and a `sessionId`.
- A crisis, in any form: words that read as a crisis send no event at all, not
  even a refusal. `capturePiece` also drops any event carrying the value
  `"crisis"`, as a backstop; do the same in a new server module.
- Contact details, channel handles, tokens, raw errors, provider ids.

Properties are decided enums, booleans, numbers (coarse buckets where an exact value
would single someone out: `short_by`, `wait_bucket`, `age_bucket`) and opaque Convex
ids (`pieceId`, `pathId`).

## One typed module per feature

Each feature that sends events has one module that lists them, the only place that
calls `capture` for that feature:

| Side | Example |
|---|---|
| server | `convex/pieces/analytics.ts`, `convex/outreach/analytics.ts` |
| mobile | `src/lib/piece-analytics.ts`, `src/lib/library-analytics.ts` |
| web | `src/features/kit-page/kit-page-analytics.ts` |

- A type per event and an `*_EVENT_KEYS` allowlist that `satisfies` it, so a key
  added to the type and not the list fails to compile.
- Every capture drops keys not on the list, and values that aren't a string, number
  or boolean, before sending.
- A failed capture is caught and logged; it never fails the mutation or the tap.
- An event is sent from one side only: the server for what it decides (started,
  refused, ready, failed, a push), the app for taps, screens and playback.
- Server `distinctId` is the user's profile id. The app is identified by
  `use-posthog-identity.ts`; don't pass ids by hand.
- Mobile: the module lives in `src/lib` when more than one feature sends its events
  (features can't import each other). Only the feature's data hook (`use-*.ts`)
  calls it; parts tell the data hook through an action.
- `plan` is `free` or `plus` from `usePlusEntitlement().status`. Never send an event
  that needs the plan while it is `loading`. Kindling events call it `tier` and go
  without it instead (`docs/analytics/kindling.md`).

## Old clients

Server events must not depend on new client args: an old app build calls the same
function without them (store-gap rule). Make a client-supplied flag optional and
send `false`/absent when it's missing, never guess.

## Tests

Server: convex-test with `vi.mock("../posthog")` (see `convex/pieces/analytics.test.ts`)
asserting the event, that an unknown key is dropped, that a crisis sends nothing, and
that a throwing capture leaves the write in place. Mobile: vitest on the module with a
`{ capture: vi.fn() }` fake.

## Dashboards

Dashboards are built in PostHog from these events. A feature's dashboard definition
(funnels, headline numbers, guardrails) lives in `docs/analytics/<feature>.md`, so a
renamed event updates both in one PR.
