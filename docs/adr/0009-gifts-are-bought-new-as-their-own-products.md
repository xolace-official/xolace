---
status: accepted
---

# Gifts are bought new, as their own store products, and claimed by code

A **gift** is credits (in a credit pack's size) or one month of Plus that a giver buys for someone else. It is always bought new, never moved out of what the giver already holds, and it is sold as its own store products (one credit gift per pack size and one Plus-month gift, priced like the pack or like a month of Plus in the giver's country). The pack webhook gives a pack's credits to whoever paid as soon as the purchase lands, so a gift needs products that webhook never grants. Gift products are never attached to the Plus entitlement. Buying a gift makes a single-use code, sent as a link that falls back to the code. Whoever claims it gets the credits as purchased credits, or the month of Plus. If they already have Plus, the month waits and starts when their Plus ends, and further gifted months queue behind it. Buying is in-app purchase on mobile only, which meets Apple's rule that gifts are refunded only to the buyer.

## Considered options

- **Transferring credits or sparks between users.** Cheaper to build, but it contradicts "purchased credits never move to another account" and "sparks are never bought". It also turns "buy a pack, give it away, ask for a refund" into free talk at our cost.
- **Reusing the credit pack products with a gift flag.** The pack webhook would grant the credits to the giver before any flag could be read.
- **Granting a gifted Plus month at once, even to a subscriber.** RevenueCat's server-side grants start when they're made, so the month would run alongside paid Plus and be wasted. The giver can't know the recipient already pays, so the recipient shouldn't lose the gift for it.

## Consequences

- A refund before the gift is claimed cancels it. A refund after takes the gifted credits back from the recipient, from purchased credits only and never below zero, or ends a gifted Plus month early. It counts toward the refunded-pack admin flag on the giver.
- The giver learns only whether the gift was claimed. If the giver deletes their account, their unclaimed gifts stay claimable and only the typed name and note are erased.
- Without a deferred deep-link service, the link lands on a page on the marketing site (outside this repo). Someone without the app installs it, signs up, then enters the code or reopens the link.
- The gift offer shares the Plus offer's rules and budget, stays in-app (never outreach) and never shows to anyone under 18.
