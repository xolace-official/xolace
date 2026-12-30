# Switching to the new chat

What a person does to move everyone from the old chat (Stream) to the new one (Chat v1, on
Convex), from weeks before to 30 days after. Work through it from top to bottom.

**A person does all of this, never an agent.** Why it is one switch for everyone:
[ADR 0019](../adr/0019-chat-leaves-stream-on-one-reversible-flag-day.md).

- **`<v1>`** is the first store version with the new chat: **1.20.0**. An **old build** is any version before it.
- **The switch** is `CHAT_V1_LIVE` in Convex.
- **Owner**: decides, and talks to OpenAI, the lawyer and the stores. **Release**: has production
  Convex, Clerk, Expo and Apple access. **Staff**: signs in to admin. One person can be all three.
- Run every `convex` command from `packages/backend`, signed in to Convex. Production is
  `energetic-guineapig-283`. For staging, use the staging deployment's dashboard, not these commands.

## The list

**Weeks before**

- [ ] 1\. Ask OpenAI for Zero Data Retention (Owner)
- [ ] 2\. Get the privacy policy and the store answers ready (Owner)
- [ ] 3\. Answer Apple's encryption questions again (Owner)
- [ ] 4\. Set the keys and the Clerk setting on staging (Release)
- [ ] 5\. Check the speed on staging after a quiet spell (Release)
- [ ] 6\. Decide about a crisis written in Twi, and two scores nobody has measured (Owner)

**The server first, with the switch off**

- [ ] 7\. Build today's app for the rehearsal, then release the server without mobile, and keep mobile skipped until 12 (Release)
- [ ] 8\. Set the keys and the Clerk setting on production (Release)
- [ ] 9\. Carry the chats over, first run (Release)

**The rehearsal and the app**

- [ ] 10\. Rehearse on staging with an old build and a new one (Owner, Staff)
- [ ] 11\. Check that kits and opening questions are live, check the version, sign the iPhone notification extension, and check that build (Release, Staff)
- [ ] 12\. Build for the stores, and hold both releases (Release)

**The day: 13 to 21 in one go, in this order**

- [ ] 13\. Check that everything is ready, and read the `/announcements` list (Owner, Staff)
- [ ] 14\. Release `<v1>` in both stores and wait until both have it (Release)
- [ ] 15\. Post the last announcement in the old chat (Staff)
- [ ] 16\. Put the new privacy policy live (Owner)
- [ ] 17\. Carry the chats over, second run, and see it finish (Release)
- [ ] 18\. **Turn the switch on** (Release)
- [ ] 19\. Publish the welcome announcement (Staff)
- [ ] 20\. Check with three phones, two new and one old (Staff)
- [ ] 21\. Raise both stores' minimum version (Staff)

**After**

- [ ] 22\. Watch for 24 hours (Release, Staff)
- [ ] 23\. 30 days later: delete Stream (Owner, Release)

If something goes wrong: [switching back](#switching-back) and
[what can't be undone](#what-cant-be-undone).

## Weeks before

### 1. Zero Data Retention at OpenAI

Every chat message is checked by OpenAI. Ask OpenAI for Zero Data Retention on the project whose key
is production's `OPENAI_API_KEY`. Write down the day they confirm it.

**If they haven't confirmed:** don't turn the switch on.

### 2. Privacy policy and store answers

- The website isn't in this repo. The approved words are in
  [this comment](https://github.com/xolace-official/xolace/issues/1329#issuecomment-8182152601), rows 25 to
  27, with the sentence on the ban record under the table. Have a lawyer read them.
- The policy also says that the few people with access to the production database can reach message
  text (ADR 0016). It must **not** say that staff read *only* reported messages: a report also shows the 10
  messages before it and the 5 after, and the AI check can open a report by itself.
- Stream stays on the list of companies we use until step 23.
- Look again at the data deletion and privacy answers in App Store Connect and Play Console: sent
  messages are held 30 days after an account is deleted, and longer for a report.
- Write `docs/setup/convex-prod-access.md`: who can open the production Convex dashboard.

### 3. Apple's encryption questions

The app now brings its own encryption (SQLCipher, for the chats saved on the phone).
`apps/mobile/app.config.ts` still says `ITSAppUsesNonExemptEncryption: false`. Go through App Store
Connect's encryption questions again with that in mind, France's too.

**If `false` is no longer right:** change it, and have the papers ready, before step 11.

### 4. Keys and settings

The same for staging now and production in step 8. Convex dashboard → the deployment → **Settings** →
**Environment Variables**. Values live in the password manager and nowhere else.

| Name | What to do |
|---|---|
| `CHAT_BAN_RECORD_KEY` | New, random, 32 characters or more, a different one for each deployment. **Never change it later**: bans recorded with it would stop matching |
| `CLERK_SECRET_KEY` | Check that it is there: on staging it was optional until now. The ban record needs it |
| `OPENAI_API_KEY` | Already there. Without it no message is checked before it goes out |
| `ESCALATION_ALERT_TO` | The staff inbox for urgent reports and crises. **Without it no email is sent.** On staging the address must also be in `EMAIL_ALLOWLIST` |
| `RESEND_API_KEY`, `EMAIL_TEST_MODE`, `ADMIN_APP_URL` | Needed for those emails ([email.md](./email.md)). `EMAIL_TEST_MODE` is `false` |
| `XOLACER_CHAT_ENABLED` | Leave it on, before and after. Off, it empties Connect on old builds |
| `STREAM_API_KEY`, `STREAM_API_SECRET` | Leave them until step 23 |
| `STREAM_GONE` | Leave it unset until step 23 |
| `CHAT_V1_LIVE` | Staging: `true` for the rehearsal. Production: only in step 18 |

After `CHAT_BAN_RECORD_KEY` is set, in the Clerk dashboard's user settings turn **"Allow users to delete their
accounts"** off (staging uses the development instance). Deleting an account in the app still works. One deleted through Clerk
would leave no ban record.

To see which names production has, without values:

```sh
bunx convex env list --prod --names-only
```

**If `CHAT_BAN_RECORD_KEY` is missing or too short,** the logs say `[ban record] can't tell who … is`.
Nothing else breaks, but a banned person can come back with a new account.

### 5. Speed after a quiet spell

A message waits at most 1.5 seconds for its check, then goes out. In tests the first messages after
a pause took 2.0 to 2.9 seconds, so harm in them would have gone out.

On staging's dashboard: **Functions** → `chat/moderation/latency:measure` → **Run** with
`{"rounds": 1}`. Do it five times or more, each after at least 20 quiet minutes. It uses made-up messages
and costs a few cents at most.

- **Good:** `decidedMs` is under 1500 each time.
- **Not good:** it is over 1500, or `null`. The owner decides before the switch: wait longer than 1.5
  seconds, keep the connection warm, or accept it.

(`bun run latency:chat --deploy-key` does the same from a terminal, but needs staging's deploy key,
which stays in GitHub.)

### 6. A crisis in Twi, and two unmeasured scores

**Twi.** One Twi message about suicide was missed by both checks, so it brought no help card and no alert. The
sentence itself may be wrong. Have native speakers check the Twi, Yoruba, Hausa, Igbo and Pidgin
test messages, then have the check measured again
([its report](../../packages/backend/convex/chat/moderation/__evals__/report.md)).

**If a correct Twi sentence is still missed:** the owner decides how it is caught before the switch.

**The two scores.** When a check answers late, the message is already out. From a score of **0.5** (**0.3** for
anything about minors) it opens a report for staff and stays up. Both numbers are guesses that no eval has measured
(`DOUBT_AT` and `DOUBT_MINORS_AT` in `packages/backend/convex/chat/moderation/rules.ts`). Have them measured in the same
run, or the owner accepts them as they are. Too low fills `/chat-reports`; too high misses harm.

## The server first

### 7. Release the server, without mobile

**First build today's app** for step 10, on iPhone and Android. Do it before the merge: after it, a preview build
from `main` has the new chat. On `main` as it is now (`c1fc25ca7`), in `apps/mobile`:

```sh
bunx eas-cli build --profile preview
```

Then turn mobile off for every release, and leave it off until step 12:

```sh
gh variable set RELEASE_MOBILE_DEFAULT --body skip
```

Merge `dev` into `main`. Nobody sees a change: the switch is off.

- **Don't delete that variable after this release.** Until step 12, **every** merge of `dev` into `main` must skip
  mobile, a small fix too. Without it, the next one builds 1.20.0 without the new chat and sends it to testers. If you
  run the Release workflow by hand, pick `skip` there: a run by hand doesn't read the variable.

- **There is no way back past this release for notifications.** It moves the push component to 0.4.4,
  and once one push of any kind was sent, 0.3.1 no longer deploys. Fix forward.
- Never run that component's `resetLegacyInProgressNotifications`: people could get old notifications again.
- From here, over-the-air updates built from `dev` don't reach the app people have today. An
  urgent fix for it has to be built from the code before #1423.

**Look for:** the release is green and its mobile job says "Mobile release skipped", `gh variable list` still shows
`RELEASE_MOBILE_DEFAULT` as `skip`, and reminders still arrive on a phone.

### 8. Production's keys

Step 4 again, on production, but leave `CHAT_V1_LIVE` unset.

### 9. Carry the chats over, first run

Follow [chat-carry-over.md](./chat-carry-over.md). **Look for:** `success`, and `leftToDo` 0.

## The rehearsal and the app

### 10. Rehearse on staging

You need **three phones**, since both builds have the same app id: an iPhone and an Android phone with the new
build, and one of either with the old. The two new ones chat with each other: the old build only reaches Stream, so
**nothing passes between an old and a new phone**. That is how it is meant to be.

- **Old build:** the one from step 7. Not an older preview build from `dev`: the new chat is on in those.
- **New build:** `bunx eas-cli build --profile preview` from `dev`, in `apps/mobile`. The first one for iPhone asks you to
  sign in to Apple, as in step 11.

**Then carry staging's chats over** ([how](./chat-carry-over.md)), from its dashboard, and look at **Data** →
`chat_cutover`. The line about earlier messages shows only in chats made on Stream before the switch first went on:

- **No row:** it was never on. With the old build, signed in as each account in turn, make a chat between the
  two new phones' accounts now, before turning it on.
- **A row:** only a chat made before its `flippedAt` has the line. Check it on one of those. If there is none, staging
  can't show it, and step 20 is the first look.

Turn `CHAT_V1_LIVE` on, off and on again on staging, and check each side:

| | Switch off | Switch on |
|---|---|---|
| **Old build** | Chats work as today | Only announcements are left. Asking, accepting and picking back up don't work. Blocking does |
| **New build** | "Chat is moving in" | "What's new" once, then the chats. One from before the first switch-on says that earlier messages aren't available |

Between the two new phones, with the switch on:

- send and receive both ways; send a phone number, and see it stopped;
- write a made-up message about suicide: the help card shows and the alert email comes;
- publish an announcement with a notification: only the new build gets it;
- on both phones: a message's notification with name and words, and a reply from it;
- report someone, and decide on it in admin `/chat-reports`;
- ban a test account that signs in with Google, delete it in the app, wait a day for the deletion job (staging runs
  it once a day), sign up again: chat stays closed. The same with Apple.

The device checks still open are in [the ticket's comments](https://github.com/xolace-official/xolace/issues/1329).

**If anything here fails:** stop, and have it fixed. This is what the rehearsal is for.

### 11. Check what "What's New" promises, the version, the extension and the build

**First, two things in production's admin.** "What's New" tells people about both, and its words are part of the
build. Both need the server from step 7. Nobody sees them before `<v1>`: today's app has neither.

**Support kits are on the shelf** (card 3, "Support kits"). It takes two admins, since nobody can approve a kit they entered.

1. Admin → `/kits/shelf`: under **Needs**, add the needs people browse by, like "Exams". Under **Explore's section**, give it
   a title and a line, then **Save section**. **Without them, Explore shows no kits at all.**
2. One admin: `/kits` → **New kit**, fill it in, **Send to the queue**.
3. The other: `/kits/queue`, open it, tick the checks, **Approve**.

**Look for:** `/kits/shelf` lists the kits and no longer says "No kit is on the shelf yet", the section has its title and line,
and `KITS_ENABLED` isn't `false` in production's Convex settings (unset is right).
**If it isn't done:** take the "Support kits" card out of the 1.20.0 entry before the build.

**The opening questions are on** (card 4, "Somewhere to start"). They are loaded switched off.

1. Admin → `/opening-questions`. If it says "No questions yet", click **Load the first set**.
2. Read them, and turn **On** each one you want. Best is every one whose **Topic** says "None": nobody gets the same one
   twice in 14 days, and when they run out Reflect asks its built-in question.

**Look for:** the ones you want are on, and most of them say "None" under **Topic**. One with a topic isn't asked for now.
**If it isn't done:** change card 4's words before the build to "Your mirror now knows which question you're answering in
Reflect."

**Then, in a PR to `dev`:**

- **The version:** check that `apps/mobile/app.config.ts` says 1.20.0. If a store version went out as 1.20.0 without the
  new chat, `<v1>` needs a higher number: the minimum in step 21 stops only what is below it.
- **"What's New" in the app:** check that the newest entry, the first in `apps/mobile/src/lib/release-notes.ts`, is the
  one for 1.20.0, with the words the owner approved, or changed as above if kits or questions aren't live.
- **The new chat:** as long as `apps/mobile/src/lib/chat-v1.ts` reads `EXPO_PUBLIC_CHAT_V1`, set it to `"1"` in the
  `production` profile of `apps/mobile/eas.json`, and in every job of `apps/mobile/.eas/workflows/release.yml` that sets
  `APP_VARIANT`. Without the first, the build has the old chat, no extension to sign and no new notifications.
  Without the second, later fixes can't reach `<v1>` over the air.

Then sign. The release workflow can't sign in to Apple, so its first build with the extension fails unless
someone has done this once. On the commit that will be released, in `apps/mobile`:

```sh
bunx eas-cli build --profile production --platform ios
```

Sign in to Apple when it asks. Let it create what it needs for
`com.xolaceincorg.xolace.NotificationService`, and a **new** profile for the app itself (the old one lacks
Communication Notifications).

Then download the `.ipa` from the build's page and look inside:

```sh
unzip -q <file>.ipa -d ipa
plutil -p ipa/Payload/*.app/Info.plist | grep CFBundleVersion
plutil -p ipa/Payload/*.app/PlugIns/*NotificationService.appex/Info.plist | grep -E 'CFBundle(DisplayName|Version)"'
```

**Look for:** a `CFBundleDisplayName`, and the same `CFBundleVersion` in both.
**If there is no `NotificationService.appex`:** the new chat wasn't on in that build.
**If the name is missing or the numbers differ:** don't upload it. App Store Connect can refuse it.

### 12. Build for the stores, and hold both

1. In `apps/mobile`, run `bun run test:swift` and `bun run test:kotlin`. CI doesn't.
2. Merge `dev` into `main` with [new store builds forced](./release.md#forcing-new-store-builds): `native` takes the
   place of the `skip` from step 7. Delete the variable only once that run's mobile job says **"Mobile release forced to
   new store builds"**. If it goes sooner, the iPhone build may never reach TestFlight. From here on, releases ship
   mobile again.
3. Install both from TestFlight and Play's internal track on real phones. **Look for:** the app opens,
   Connect says "Chat is moving in", Explore shows the kits under your title, and Reflect opens with one of your
   questions. Do this on Android above all: a build of this kind once crashed at launch.
4. Send both for review, saying in the notes that Connect stays closed until the release. **Hold both:** App Store Connect
   "Manually release this version", without phased release; Play Console "Managed publishing".

Hold them because whoever updates has no chat at all until the switch is on. Both stores should open
on the same day.

## The day

Pick a quiet hour, with time left after it. From step 14 on, don't stop halfway.

### 13. Is everything ready?

- [ ] OpenAI's confirmation is written down (1), and the privacy policy is ready to publish (2).
- [ ] The speed is good, or the owner accepted it (5).
- [ ] The rehearsal passed (10), and both stores approved `<v1>` (12).
- [ ] Production has its keys (8).
- [ ] Kits are still on the shelf, and the opening questions are still on (11). If not, put them back before step 14.
- [ ] **One phone keeps today's store app**, with automatic updates off, signed in as the Xolace account (step 15). A
  staff member signs in on it for step 20. Step 10's old build won't do: it talks to staging.
- [ ] **An iPhone and an Android phone** are ready for `<v1>`, signed in as two staff members, one of them a Xolacer, who
  already have a chat with each other from today's app (step 20).
- [ ] Staff read all of admin **`/announcements`** on production. **Everything there is shown to
  everyone the moment the switch goes on**, with no further question. Delete what shouldn't be.

### 14. Release `<v1>`

Release it in both stores, to everyone. **Look for:** both store pages offer `<v1>` on a real phone. It can take hours.

**If one store is late:** wait for it before step 15. People who have updated see "Chat is moving in" meanwhile.

### 15. The last announcement in the old chat

Post it before step 21: the new minimum also locks the old app you post from. On the **old
store app** signed in as the Xolace account, open Connect → Xolace and post:

> Chat has moved: update Xolace to keep getting news and your Xolacer chats

Old builds get it with a notification. Nothing more is posted there afterwards. **It has to go out:** this and "Update to
continue" (step 21) are all that tells people to update. The old app itself only says things like
"Couldn't pick this back up. Try again."

### 16. The privacy policy

Put the new policy live at `https://xolaceinc.com/privacy`, and open it in a browser. It comes before the switch:
"What's new" links to it from the first second.

**If it isn't live:** don't turn the switch on.

### 17. Carry the chats over, second run

Follow [chat-carry-over.md](./chat-carry-over.md) with `{"reset": true}`. All four must hold: `success`, a
`latestStart` from just now, `leftToDo` 0 and `behind` 0.

**If not:** don't go on. A run after the switch no longer brings over which chats people
archived or deleted, so those would come back for good.

### 18. Turn the switch on

Straight after step 17:

```sh
bunx convex env set --prod CHAT_V1_LIVE true
```

**Look for:**

- `bunx convex run --prod chat/backfill:check` says `chatLive: true`, and `leftToDo` 0.
- On the dashboard, **Data** → `chat_cutover` has one row within about a minute.
- A phone with `<v1>` goes from "Chat is moving in" to "What's new" by itself, and the link there opens the new policy.

**If `leftToDo` isn't 0:** some chats have no place in the new chat yet. Run step 17 again: it is safe with the switch
on. If it stays, see "If it stops halfway" in the carry-over guide.
**If phones don't change:** check that the value is exactly `true`.

### 19. The welcome announcement

Admin → `/announcements` → write it, tick **"Send a notification too"**, publish. Only `<v1>` gets the
notification. The new list starts empty: nothing is brought over from the old chat.

If a welcome was published before the switch, everyone sees it already, without a notification.

### 20. Three phones

Within the hour, with staff accounts and made-up messages only. **This is production: don't publish a test
announcement, it goes to everyone. Don't ban, restrict or warn anyone.** Tell whoever reads the alert emails first.

**Between the two phones with `<v1>`:**

- the chat they had before is there, with the line that earlier messages aren't available;
- send and receive both ways; send a phone number, and see it stopped;
- write a made-up message about suicide: the help card shows and the alert email comes;
- a message's notification with name and words, and a reply from it, on both;
- report the other person. In admin `/chat-reports`, close it with **Dismiss**. Anything else counts against a real account.

**On the old store app:** only announcements are left, and asking for a Xolacer doesn't work. It can't write to
the new phones or hear from them, and that isn't a fault.

**If something is broken between the two new phones:** see [switching back](#switching-back), and do it before step 21.

### 21. Raise the minimum

Admin → `/app-version` → set `<v1>` for **both** stores. **Look for:** an old build from 1.18 on says "Update to
continue" when it is next opened. Older ones never do. Write down the day: step 23 counts from it.

## After

### 22. The first 24 hours

- **Sentry:** new errors in `<v1>`.
- **Convex → Logs:** `[chat push] something failed`, `[ban record]`, `Chat retention:`, `OPENAI_API_KEY not set`.
- **Admin:** `/chat-reports` and `/escalations`, and that the alert emails arrive.

### 23. Delete Stream, 30 days after both minimums went up

Switching back ends here.

1. `bunx convex env set --prod STREAM_GONE true`. Only with `CHAT_V1_LIVE` on.
2. Delete the app in Stream's dashboard.
3. Merge #1330 the same day. It keeps `streamChannelId`: that is how a chat is known to have older messages.
4. Take Stream off the list of companies we use, on the website and in the app.
5. Check an old app once more. One from 1.18 on still says "Update to continue". In an older one the announcements
   say "Messages couldn't load", and the rest of the app works.

## What people on an old build see

From the switch until they update:

| They | They see |
|---|---|
| Open Connect | The announcements, and "No conversations yet" |
| Look for a Xolacer | "No one's here just yet…" |
| Accept a request | "Couldn't open the conversation. Try again." |
| Pick a chat back up | "Couldn't pick this back up. Try again." |
| Ask from a page already open | "{name} isn't taking conversations right now." |
| Have a chat open at that moment, or open one from an old notification | A chat that still works, on Stream |

**We don't freeze the old chats.** The owner accepted what comes with that on 30 December 2026:

- Two people on old builds can go on writing in a chat they have open.
- Someone on an old build can write to a person who has updated. It looks sent, but it is never seen and brings
  no notification.
- The number on an old build's icon can stay up with nothing to open.

Those messages are still checked for a crisis, and the help card still goes into that old chat.

## Switching back

```sh
bunx convex env set --prod CHAT_V1_LIVE false
```

Old builds get their chats back at once. **`<v1>` does not:** it says "Chat is moving in" until the
switch is on again. So after step 21 this closes chat for nearly everyone. Use it to stop harm, not to go on with the
old chat. If the minimum was already raised, lower it in `/app-version` so that old builds can be opened.

Not covered by switching back:

- **Chats first accepted in the new chat.** They have no place on Stream: an old build says "Messages will appear
  here once your request is accepted."
- **Messages sent in the new chat.** They are kept, and show again when the switch is back on.
- **Bans, restrictions and locks from the new chat.** The old chat doesn't check them: someone banned can ask for a
  Xolacer again on an old build. Blocks do hold.

Before turning it on again, do step 17 again. From the first time the switch went on, it no longer brings over
what people archive or delete on old builds.

## What can't be undone

Go back with the switch, **never by deploying an older server**. Fix forward instead:

| From | Why |
|---|---|
| Step 7, after any push | The push component can't go back from 0.4.4 to 0.3.1 |
| Step 18 | A crisis can be stored as `help_card_not_shown`, which a server from before #1374 can't read |
| Step 18 | Reactions: deleting an account must know about `chat_reactions`, or they stay behind |
| Step 18 | Messages no longer store `fallbackText`, so an older server or app would find it empty |
| The first published announcement (step 19, or earlier) | It is stored in tables an older server doesn't have, and so are its reactions, edits and deletes |
| Step 23 | Stream is gone, and the old chat with it |
