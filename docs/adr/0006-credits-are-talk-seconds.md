---
status: accepted
---

# Credits are talk seconds

Xolace Plus gated talk entirely, which shut out users who can't pay for a subscription but would pay for a little talk. We added **credits**: one currency, priced per feature, that both free and Plus users spend on features that cost us per use (talk now, music generation later). Everything else stays behind Plus. Credits live on the `convex-credits` ledger that already metered Plus talk time, and we kept its unit: **one credit is one talk second at today's price**, so talk costs 60 credits a minute and a three-minute song about 300. Allotment sizes are server-side config. The talk rate is not: charging, holds and the apps all count one credit as one second, so repricing talk (say, to 70 a minute) means changing the charge and the hold, the minutes every client shows, and what old app builds assume. It still needs no migration of balances.

Each user has two buckets behind one balance: **allotted credits**, refilled each local calendar month to the free or Plus allotment with nothing carried over, and **purchased credits**, from a credit pack or a staff goodwill grant, which never expire. Allotted credits are spent first.

## Considered options

- **Small units (1 credit ≈ $0.01, talk 10 a minute).** Easier to read, but per-second talk charges become fractions, so we'd need hidden sub-units and rounding, plus a conversion of the existing ledger.
- **Per-feature allowances ("5 talk minutes + 1 song").** Clearer numbers, but every new feature needs its own counter and its own store products, and one top-up can't cover everything.
- **Merging with sparks.** Sparks are earned by showing up and never bought; selling them would tie a purchase to the showing-up reward. The two currencies never convert.

## Consequences

- Credit counts are baked into the store's credit pack products. Changing the unit later means converting every balance and replacing those products.
- Large numbers can feel like casino chips. Every place that shows a balance also shows "≈ N talk minutes".
- Old app builds that read `talk.time.left` in seconds keep showing a correct number.
