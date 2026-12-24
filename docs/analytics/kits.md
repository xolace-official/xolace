# Support kits: events, dashboard and how v1 is judged

What the "Support kits" PostHog dashboard reads (#1223, spec #1230). Rules for every
event: `.agents/rules/analytics.md`. Change an event and this file in the same PR.

**Never sent:** a kit id, a share link or its id, a need, an item name, a maker or a note.
Reporting or hiding a kit sends nothing at all, its sheet and web form included. Per-kit
numbers come from Convex, never PostHog.

## Events

App (`apps/mobile/src/lib/kit-analytics.ts`, called only from data hooks):

| Event | When | Properties |
|---|---|---|
| `kit_page_opened` | a kit's page shows a kit, on the shelf or shared by link, once per kit per visit; not to its own maker | `from` (shelf, link, installed), `kit_source` (shelf, link_only), `maker_type` (team, xolacer, partner, user) |
| `kit_suggestions_switched` | they turned Xolace's own offers from kits on or off (#1251); not while their plan is still loading | `scope` (all: Settings; one_kit: a kit's menu), `on`, `plan` (free, plus) |
| `kit_link_shared` | the phone's share sheet passed a kit's link on (closing the sheet sends nothing; Android can't tell the two apart) | `kit_source` (shelf, link_only), `own_kit` (they made it) |

Server (`packages/backend/convex/kits/analytics.ts`, `convex/memory/analytics.ts`):

| Event | When | Properties |
|---|---|---|
| `kit_installed` | `kits.install.add` makes a new installed copy (not a re-add, not the maker's own) | `install_source` (shelf, link_in_app, link_after_install_referrer, link_after_install_paste; left out when the app didn't say, or said a link where there was none or the other way round), `item_count`, `kit_source`, `maker_type` |
| `kit_made` | `kits.make.save` saves a kit someone made | `from` (own_tools, scratch, remix), `prompted` (Xolace offered it) |
| `kit_submitted` | `kits.review.submit` sends a kit for review (#1244); refused, taken back or decided sends nothing | none |
| `kit_uninstalled` | `kits.install.uninstall` takes an installed copy (not the maker's own) | `days_installed` (under_1, 1_to_6, 7_to_29, 30_to_89, 90_plus), `kit_source`, `maker_type` |
| `tool_used` | `memory.tools.markUsed` marks a tool used on finishing its content, for every tool; nothing with memory off | `origin` (own, kit), `item_kind` (exercise, track, read, xolacer, piece, vent, reflection, plain), `signal`, `plan` (free, plus), `from_stress_experiment`, plus `kit_source` and `maker_type` on kit tools |
| `stress_experiment_offered` | `kits.experimentCard.shown`: an unasked kit item is on screen, once per offer (#1251) | `moment` (next_step, solo_path, event_check_in, moment_check_in; the last two #1252), `item_kind`, `maker_type`, `kit_source`, `plan` |
| `stress_experiment_ended` | that offer's one end | `how` (answered: its check-in; dismissed: passed on, or its check-in closed; lapsed: not answered in time, the item gone, or memory off), `tried` (they finished it since), `answer` when answered (helped, a_little, not_this_time, heavier, didnt_get_to_it) |
| `follow_up_resolved` | as for any follow-up (`docs/plan/outreach-layer.md`) | on a check-in about a tool, also `tool_origin` (own, kit), and for a kit's `item_kind`, `maker_type`, `kit_source` |

Web, a kit's public page only (`apps/web/src/features/kit-page/kit-page-analytics.ts`):

| Event | When | Properties |
|---|---|---|
| `kit_page_viewed` | the page showed a kit in a browser (a closed link sends nothing) | `kit_source` (shelf, link_only), `platform` (ios, android, desktop; an iPad is ios) |
| `kit_add_tapped` | "Add to Xolace", or a store link on a computer, tapped | the same |

These two have no person: no cookie or storage, a new random id on each page load, so
they count views, never visitors. `onlyAllowed` drops everything else PostHog adds,
the page's address (it holds the share id) and the referrer included.

`signal` is the finish that marked it: `exercise_finished`, `read_finished` (a read
finished, or Lantern's "helped"), `track_listened` (past the listen threshold), `xolacer_requested`,
`vent_finished` (heard), `reflection_mirrored`, and later `timer_done`, `reached_out`,
`did_it`. Opening an item never sends it. `from_stress_experiment` is worked out
on the server: the tool is the item of their open **stress experiment**. Account and
data deletion end an open one without an event.

**Plus:** no new event. A free user's track from a kit item opens the paywall on the
`kit_item` surface (its line: the kit's steps are theirs either way), with
`plus_upsell_tapped`/`_shown` with `surface: kit_item`; `library_paywall_shown`/`_tapped`
carry `origin: kit_item` when the reader was opened from a kit item.

## Dashboard

- **Page opens by way in:** `kit_page_opened` broken down by `from`.
- **Who makes what gets opened:** `kit_page_opened` broken down by `maker_type`.
- **The web page:** `kit_page_viewed` against `kit_add_tapped`, broken down by `platform`.
- **Shares:** `kit_link_shared` broken down by `kit_source`, against `kit_installed` where
  `install_source` is a link.
- **Sent for review:** `kit_submitted` against `kit_made`.
- **Adds:** `kit_installed` broken down by `install_source` and `maker_type`.
- **Removals:** `kit_uninstalled` broken down by `days_installed`, against `kit_installed`
  over the same weeks.
- **Kit use:** people with a `tool_used` where `origin = kit` ÷ weekly active users; the
  own-tools baseline is the same with `origin = own`.
- **Offers taken:** `stress_experiment_ended` where `tried` ÷ `stress_experiment_offered`,
  broken down by `how`; by `moment` or `item_kind` on the offered side only.
- **Did it help:** `stress_experiment_ended` where `how = answered`, broken down by `answer`.
  Watch `heavier`.
- **Offers turned off:** `kit_suggestions_switched` where `on = false`, broken down by `scope`.

## How v1 is judged

Settled in [#1198](https://github.com/xolace-official/xolace/issues/1198). **Every bar here
is a draft**, to be re-set from the concierge test
([#1188](https://github.com/xolace-official/xolace/issues/1188)) before launch. With about
40 weekly users a bar is a count of people and a share, never a significance test: show
both ("9 of 31"), and count people, not events, unless it says otherwise.

**No bar ever acts on its own.** Nothing is turned off, paused or hidden by a number: the
team reads them and decides.

### Headline numbers

| Number | How | Draft bar |
|---|---|---|
| **Kit use** | people with a `tool_used` where `origin = kit` that week ÷ weekly active users (any app activity that week) | at least 20% and at least 8 people, in each of the two weeks before the review |
| **Take-up** of stress experiments | people with a `stress_experiment_ended` where `tried` ÷ people with a `stress_experiment_offered` | at least 30% |
| **Helped** | of people whose `stress_experiment_ended` has an `answer` other than `didnt_get_to_it`: `helped` and `a_little`, shown apart and counted together | at least half, with at least 15 people answering |

Read beside them, with no bar:

- **Kit items against people's own tools:** `follow_up_resolved` where `tool_origin = kit`
  against `own`, for people who answered about both: the share of `anchor_answer` that is
  `helped` or `a_little`. Kit items more than 15 points lower is a signal to change who
  fills the shelf.
- **Acquisition:** `kit_page_viewed`, `kit_add_tapped` (views, never people) and
  `kit_installed` where `install_source` is a link.
- **Steadiness** against each person's 90-day usual: read in Convex, never a claim. It's
  noise at this scale.

### Counter-metrics

| Number | How | Draft bar |
|---|---|---|
| **Heavier** | `follow_up_resolved` where `tool_origin = kit` and `anchor_answer = heavier` ÷ those with any `anchor_answer` but `didnt_get_to_it`; check-ins, not people | at most 10% |
| **"Suggest from my kits" turned off** | people with `kit_suggestions_switched` where `on = false` and `scope = all` ÷ people ever in `stress_experiment_offered` | at most 25% |

Reported with no bar: `not_this_time` answers; offers `dismissed` or `lapsed`; reports per
kit on the shelf (admin's Reports: reporting sends no event); `kit_uninstalled` where
`days_installed` is `under_1` or `1_to_6`.

### Splits

By `maker_type` (team, xolacer, partner, user) and by `kit_source` (shelf, link_only), to
read only, with no bars of their own: kit use, take-up, helped, heavier, installs from a
link and uninstalls.

- `stress_experiment_ended` carries neither. Break its funnel down by the property on
  `stress_experiment_offered`.
- `kit_suggestions_switched` carries neither, and the web page's events only `kit_source`.
- "Made themselves", the third source #1198 names, can't be told apart yet: a person's own
  kit reads as `link_only` or `shelf`, and an item drafted from their own tool as
  `origin = own`.

### Tripwires

Never built in PostHog, where nothing about a crisis belongs
(`.agents/rules/analytics.md`). Admin's **Watch** (`/kits/watch`,
`packages/backend/convex/kits/watch.ts`) flags them from Convex: banned content found on
the shelf, a crisis in the same session as a stress experiment or within 24 hours of one,
an upheld report of a shelf kit, and an item 3 or more people felt worse after.

Crises are shown weekly: a week's appear once it has ended (UTC), so nobody can tell which
day one was. That's on purpose later than the "same day" of #1198. Escalations handle the
person at the time; Watch looks for an item that keeps showing up.

### Reviews

- **4 weeks** after the shelf goes live: safety and wiring, no verdict.
- **8 weeks:** the team decides, and records it on
  [the map](https://github.com/xolace-official/xolace/issues/1181). A missed bar decides
  nothing by itself.
  - **Continue:** both headline bars met (kit use; stress experiments, take-up and
    helped), no counter-metric over its bar.
  - **Change course:** kit use met but not stress experiments: keep the shelf, rethink the
    moments. The other way round: lean on kits people make themselves, rethink the shelf's
    place in Explore. Kit items far below people's own tools: change who fills the shelf.
  - **Stop:** hide the shelf and make no new offers. Kits people have stay theirs.
