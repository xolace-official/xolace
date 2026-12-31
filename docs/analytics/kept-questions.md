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

Answered is the app's `opening_answered` with `source: "kept"`
(`apps/mobile/src/features/reflect/analytics.ts`), sent when the mirror arrives.

**Never sent:** which question, its words, a session id, or an onboarding topic. An
elevated or crisis session is never offered one, so it sends none of the backend's four, and
`opening_answered` is not sent for a crisis session.

## Dashboard

- **Taken up:** `kept_question_kept` over `kept_question_offered`.
- **Came back:** of those kept, the share answered, let go, replaced and lapsed.
