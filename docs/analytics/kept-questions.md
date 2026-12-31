# The kept question: events and dashboard

What the "Kept question" PostHog dashboard reads (#1392, spec #1382): whether people keep
the question offered at the end of a reflection, and whether they come back to it. Rules
for every event: `.agents/rules/analytics.md`. Change an event and this file in the same PR.

## Events

Backend (`packages/backend/convex/keptQuestions/analytics.ts`):

| Event | When | Properties |
|---|---|---|
| `kept_question_offered` | they saw the offer; once a session | none |
| `kept_question_kept` | they kept it | `replaced`: it took the place of another |
| `kept_question_let_go` | they let it go on Today | none |
| `kept_question_lapsed` | 14 days passed | none |
| `kept_question_answered` | a reflection that answered it closed, finished or left, with a mirror | none |

The app's `opening_answered` with `source: "kept"`
(`apps/mobile/src/features/reflect/analytics.ts`) counts the same answers, but only while
Reflect stays open until the mirror arrives. Read `kept_question_answered` here.

Its reminder (#1393) has no event of its own. It is outreach with `intent: "kept_question"`,
counted by `outreach_routed` and `outreach_delivery` (`docs/plan/outreach-layer.md`).

**Never sent:** which question, its words, a session id, or an onboarding topic. An
elevated or crisis session is never offered one, and an answer in one isn't counted, even if
a later reading was calmer or the last words went unread, so it sends none of the backend's
five. `opening_answered` is not sent for a crisis session.

**Not counted as answered:** a question let go, replaced or lapsed before the send, and one
whose reflection was left while a "Say more" or "Not quite" was still waiting for its mirror,
or after it failed.

## Dashboard

- **Taken up:** `kept_question_kept` over `kept_question_offered`.
- **Came back:** of those kept, the share answered, let go, replaced and lapsed.
