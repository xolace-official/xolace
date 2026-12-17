# App lock: events and dashboard

What the "App lock" PostHog dashboard reads (#1138, spec #1135): how many people turn the
lock on and off, and which timeouts they pick, so we can judge whether the defaults are
right. Rules for every event: `.agents/rules/analytics.md`. Change an event and this file
in the same PR.

## Events

App only (`apps/mobile/src/features/app-lock/analytics.ts`), each sent once the change is
saved on the phone:

| Event | When | Properties |
|---|---|---|
| `app_lock_enabled` | the App lock switch turned on | `timeout` (immediately, 1_minute, 5_minutes, 15_minutes, 1_hour): the one it starts on |
| `app_lock_disabled` | the switch turned off, after Face ID or the passcode confirmed it (or at once on a phone with neither) | none |
| `app_lock_timeout_changed` | a new timeout picked in Settings › Privacy & Data | `timeout` |

**Never sent:** an unlock, a cancelled or failed prompt, the lock showing, or anything
else about how someone uses their phone. All three answer a change made in Settings, which
is only reachable unlocked, so none carries anything from behind the lock. Autocapture
(`captureTouches`) skips the lock screen, help opened from it, and the timeout picker
(`NO_AUTOCAPTURE`, `apps/mobile/src/lib/no-autocapture.ts`).

Opening crisis help from the lock screen is `crisis_resources_opened` with
`entry_point: "app_lock"`, sent by crisis help, not here.

## Dashboard

- **Adoption:** people with `app_lock_enabled` in the period, over weekly active users.
- **Kept on:** of those who turned it on, the share with no later `app_lock_disabled`
  after 7 and 30 days.
- **Timeout mix:** the `timeout` of each person's latest `app_lock_enabled` or
  `app_lock_timeout_changed`. If most move off 1 minute, the default is wrong.
