# The peer line: events and dashboard

Whether someone's words on the "You're not alone" card get it opened more than its own
words do (#1396, spec #1382). Rules for every event: `.agents/rules/analytics.md`. Change an
event and this file in the same PR.

## Events

App (`apps/mobile/src/features/reflect/analytics.ts`):

| Event | When | Properties |
|---|---|---|
| `peer_line_shown` | the card was drawn with a line; once each time the tiles are | none |
| `peer_line_opened` | they tapped the card while it showed one | none |

**Never sent:** the line, its id, a session id, or why there was none. The server shows no
line in an elevated or crisis session, so neither event is sent in one.

A line hidden or reported on the screen it opens is counted there with every other
(`peer_reflection_hidden`).

## Dashboard

- **Opened:** `peer_line_opened` over `peer_line_shown`.
