# Support kits: events and dashboard

What the "Support kits" PostHog dashboard reads (#1223, spec #1230). Rules for every
event: `.agents/rules/analytics.md`. Change an event and this file in the same PR.

**Never sent:** a kit id, a need, an item name, a maker or a note. Per-kit numbers come
from Convex, never PostHog.

## Events

App (`apps/mobile/src/lib/kit-analytics.ts`, called only from data hooks):

| Event | When | Properties |
|---|---|---|
| `kit_page_opened` | a kit's page shows a kit on the shelf, once per kit per visit | `from` (shelf, link, installed), `kit_source` (shelf, link_only), `maker_type` (team, xolacer, partner, user) |

The server events #1223 settles (`kit_installed`, `stress_experiment_offered` …) are added
here by the tickets that send them.

## Dashboard

- **Page opens by way in:** `kit_page_opened` broken down by `from`.
- **Who makes what gets opened:** `kit_page_opened` broken down by `maker_type`.
