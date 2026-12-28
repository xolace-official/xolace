# Carrying chats over from Stream

Before Chat v1 goes on, every Xolacer chat that was accepted on Stream needs its
conversation in the new chat's tables. `migrations:carryOverChats` makes it
(`packages/backend/convex/chat/backfill.ts`; why: `docs/plan/chat-v1.md` §9.1).

**A person runs this, never an agent.** You need access to the prod deployment
(`energetic-guineapig-283`). Run every command from `packages/backend`. For staging, leave
out `--prod` and run the same functions from the staging deployment's dashboard
(**Functions** → the function → **Run**).

Nobody using Xolace notices a run: it sends no push, adds nothing to a chat and changes no
unread count. It is safe beside people accepting, resting and blocking, safe to stop, and
safe to run again.

## When

1. Once the backend with `chat/backfill.ts` is on prod, while `CHAT_V1_LIVE` is off.
2. Again just before `CHAT_V1_LIVE` goes on. People go on talking and archiving on Stream
   after the first run, and only this second one brings that over.

A run after the switch is safe too. It makes what is missing, and leaves alone what people
have archived in the new chat.

## 1. Look first

```sh
bunx convex run --prod chat/backfill:check
```

It writes nothing and prints only counts:

| Count | What it is |
|---|---|
| `leftToDo` | Accepted chats without a conversation: what a run will make |
| `behind` | Of those that have one: changed on Stream or on an old build since the last run, so a run would still bring something over |
| `carriedOver` | Chats that have one. Above 0 before the first run: each accept since the deploy makes its own |
| `skippedNeverAccepted` | Requests nobody has said yes to. The accept makes it |
| `skippedPersonGone` | One of the two has no account left |
| `chatLive` | Whether `CHAT_V1_LIVE` is on. `false` for both planned runs |

Don't use the migration's own `dryRun`: it prints whole rows, with people's ids, to the logs.

## 2. Run it

The first time:

```sh
bunx convex run --prod migrations:carryOverChats
```

The second time it has to start over, or it answers `Migration already done.` and does
nothing:

```sh
bunx convex run --prod migrations:carryOverChats '{"reset": true}'
```

It answers `Migration started.` and goes on by itself, 50 chats at a time. With few chats it
is over at once: `Migration was started and finished in one batch.` To see how far it is:

```sh
bunx convex run --prod --component migrations lib:getStatus '{"names": ["migrations:carryOverChats"]}'
```

`state` is `inProgress`, `success`, `failed` or `canceled`, and `latestStart` is when this run
started, in milliseconds (`date -r $((<latestStart> / 1000))` says it as a time). To stop it, run the command it
gave under `toCancel`, with `--prod`.

## 3. Check it

First the run itself, with `lib:getStatus` from step 2: `state` must be `success`, and
`latestStart` must be when you started **this** run. An older time means that it never ran:
most often `{"reset": true}` was left out.

Then what it did:

```sh
bunx convex run --prod chat/backfill:check
```

- `leftToDo` must be **0**: every accepted chat has its conversation. `carriedOver` has grown
  by what `leftToDo` was, give or take what people did meanwhile.
- `behind` must be **0** too: nothing has changed since that the run didn't bring over. After
  the first run it grows again as people talk, which the second run is for.

**Before `CHAT_V1_LIVE` goes on, all of these must hold for the second run**: `success`, its
own `latestStart`, `leftToDo` 0 and `behind` 0. A run after the switch no longer brings over
who archived or deleted a chat, so what is missed here stays missed. If someone talked or
archived in the minutes between, `behind` is a small number again: run it once more with
`{"reset": true}`, check, and turn the switch on right away.

## If it stops halfway

What is done stays done, one chat whole at a time, and the rest go on working on Stream.

- **Stopped or cancelled:** run the command from step 2 again without `reset`. It goes on
  from where it was.
- **`state` is `failed`:** one chat couldn't be carried over, and its batch of up to 50 was
  undone. `error` says why, and the logs (dashboard → **Logs**) say `Document failed:` with
  the row's id. Running it again stops at the same row, so give the error to whoever fixes the
  code, and run it again without `reset` once the fix is deployed. Don't change the row by
  hand.

## What isn't carried over

Messages (people read "Earlier messages aren't available"), who muted a chat, unread
counts, and when a chat ended. Stream alone knew the first three; nothing recorded the last.

Keep `streamChannelId` on the rows after Stream is gone: it is how a chat is known to have
older messages.
