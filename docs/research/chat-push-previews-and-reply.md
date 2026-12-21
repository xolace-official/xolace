# Chat push previews and reply on Expo 58

Researched 2026-12-21 for [#1288](https://github.com/xolace-official/xolace/issues/1288), which blocks the v1 chat push work ([#1286](https://github.com/xolace-official/xolace/issues/1286), [#1287](https://github.com/xolace-official/xolace/issues/1287)). The question: how a Xolacer chat push can show the message and take a reply from the notification on iOS and Android, on Expo SDK 58, React Native 0.88 and prebuild, sending through `@convex-dev/expo-push-notifications`, **without plain message text passing through Expo, APNs or FCM**. This is research to inform a decision, not a plan. Package versions and platform limits go stale; re-check them before you build.

Tags: **[V]** checked on a primary source this session (Apple, Android, Firebase or Expo docs, or the code itself), **[S]** secondary source or inferred from code that only shows one side, **[U]** unverified.

Sample-app findings come from reading their source this session. Paths under "sample apps" are relative to `/Users/nathan/Developer/XolaceInc/sample apps/`. Package source paths are the installed copies under the main checkout's `node_modules/.bun/`.

Constraints this builds on: plain chat text stays on our server, with no end-to-end or app-layer encryption ([ADR 0016](../adr/0016-chat-text-is-kept-for-safety-and-read-only-through-reports.md)); a push fires only when a message is released after its check ([ADR 0017](../adr/0017-chat-messages-are-checked-before-delivery-and-fail-open.md)); v1 pushes go only to tokens registered with an app version ([ADR 0019](../adr/0019-chat-leaves-stream-on-one-reversible-flag-day.md)); the durable outbox and its `clientId` dedupe come from the offline-bar resolution ([#1268](https://github.com/xolace-official/xolace/issues/1268)).

## TL;DR

| # | Question | Recommendation |
|---|---|---|
| 1 | Getting the preview onto the device | **Id-only push, resolved on the device** by a Convex HTTP action that takes a per-device credential. The push carries today's content-free title and body as the fallback. Per-device encryption works too, but bakes the text in at send time, so a message hidden afterwards still shows. |
| 2 | iOS | A **Notification Service Extension** added by our own config plugin (Bluesky's pattern), in the App Group the widget already uses, reading the credential from the keychain through that group. It sets `threadIdentifier` per chat and makes it a communication notification. |
| 3 | Android | **Not possible with Expo push plus `expo-notifications` alone.** Send Android a data-only push and handle it in a small Kotlin `ExpoFirebaseMessagingService` subclass that fetches the preview and posts `MessagingStyle` with a `RemoteInput` reply. |
| 4 | Reply | **Native reply handlers on both platforms** (an iOS delegate that wraps `expo-notifications`, an Android `BroadcastReceiver` plus WorkManager) post to a Convex HTTP action that uses the normal send path and dedupes on a `clientId` made natively. A failed reply hands its `clientId` to the JS outbox at next launch. The person learns of the failure from the notification itself. The JS-only route through `expo-notifications` is **not reliable on iOS when the app is backgrounded or killed**. |
| 5 | Send side | Expo's push API takes everything needed, so **nothing forces direct APNs or FCM**. Our component pin (`0.3.1`) drops `collapseId`, `tag` and `threadId`. `0.4.4` (2026-12-14) adds `collapseId`, `tag` and `EXPO_ACCESS_TOKEN`, but still not `threadId`. iOS and Android need different payloads, so `push_devices` must learn the platform. |
| 6 | Taking a preview back | Mostly **solved by fetching at display time**: a hidden message resolves to the content-free fallback. After display: iOS replaces by `apns-collapse-id` (Expo `collapseId`, component ≥0.4.4), and Android cancels or rebuilds by tag on a data-only "removed" push. Neither is guaranteed. The premise "Expo exposes no collapse id" is out of date. |

**What this means for shipping previews and reply in v1:** both are buildable on Expo 58 without leaving Expo push, but **neither is a JS feature.** They need an NSE target, an iOS reply delegate in Swift, an Android FCM service and reply receiver in Kotlin, a config plugin, a new authenticated HTTP surface, and a platform field on `push_devices`. "Unreliable when killed" flags are in [Killed-app reliability](#killed-app-reliability).

---

## 1. Getting the preview onto the device

### What the platforms allow

- **iOS** runs a Notification Service Extension (NSE) on a push before showing it, if the push has `mutable-content: 1` and an alert. The NSE has "a limited amount of time (about 30 seconds)" to change the content. If it doesn't call the handler in time, the system shows the original content [V, Apple "Modifying content in newly delivered notifications"]. The NSE doesn't run if the app may not show alerts [V, same]. Apple's own example in that article decrypts an encrypted payload in the NSE, so both options below are the intended use [V].
- **Memory:** Apple's docs give no NSE memory limit. The commonly quoted figure is about 24 MB [U]. Signal's NSE notes that the system terminates an NSE that runs past 30 seconds and may run several at once (`Signal-iOS-main/SignalNSE/NotificationService.swift`) [V].
- **Android** runs our code only for data messages, or for any message while the app is in the foreground. A notification message is put in the tray by the system when the app is in the background [V, Firebase "Receive messages"]. `onMessageReceived` has "a short execution window": the sample code says to use WorkManager for anything that takes 10 seconds or more, and the priority page says "several seconds", slightly more for high priority [V, Firebase receive-messages and message-priority].
- **Payload:** APNs allows 4 KB (4096 bytes) [V, Apple "Generating a remote notification"]. Expo rejects a message whose total payload exceeds 4096 bytes (`MessageTooBig`) [V, Expo "Sending notifications"].

### Option (a): id-only push, fetched by the device

The push carries `conversationId`, `messageId` and `type`, plus the title and body the server sends today: the sender's pseudonym as title and a content-free body (`chatNotificationContent`, `packages/backend/convex/lib/chatNotifications.ts`) [V]. On the device, the NSE (iOS) or our FCM service (Android) calls a Convex HTTP action with a device-scoped credential and `messageId`. It gets back the sender, the text cut to a preview length, an avatar URL and a `hidden` flag, and rebuilds the notification. On any failure or timeout it keeps the content-free content.

- **Time:** one HTTPS round trip to a Convex HTTP action that runs one query. Well inside 30 s on iOS. On Android, keep it to a few seconds and post the fallback first if it runs long.
- **Poor network:** the person gets exactly today's notification. Mattermost retries the fetch with Fibonacci back-off (1, 2, 3, 5, 8 s) when `id_loaded` is set, cancels on `serviceExtensionTimeWillExpire`, and shows its best attempt (`mattermost-mobile-main/ios/Gekidou/Sources/Gekidou/PushNotification/PushNotification.swift`, `ios/NotificationService/NotificationService.swift`) [V].
- **Payload size:** irrelevant. Ids only.
- **Revocation:** server-side and immediate. The credential lives on the `push_devices` row. Sign-out deletes the row (`deletePushDevice`, `packages/backend/convex/lib/pushNotifications.ts`). A different person registering the same token deletes the other profile's row (`reconcilePushDevice` in `notifications.ts` `registerToken`) [V]. Either way, the old credential stops resolving.
- **Moderation:** the fetch runs at display time, so it can re-read whether the message is still released and visible. That is most of question 6.
- **What passes through Expo, APNs and FCM:** ids, a pseudonym and fixed copy. That is the same as v1 today, and `@convex-dev/expo-push-notifications` keeps every payload's title, body and data in its `notifications` table (`src/component/schema.ts`, `metadata: v.object(notificationFields)`) [V], so this stays content-free there too.

Precedents:
- Mattermost: `id_loaded` pushes. The NSE posts `/api/v4/notifications/ack` and swaps in the returned `message` and `channel_name`. It verifies the push's signature first, and shows "We could not verify this notification with the server" when that fails (`ios/Gekidou/.../PushNotification.swift`, `NotificationService.swift`). Android merges the ack response in `ReceiptDelivery` (`android/.../CustomPushNotification.kt`) [V].
- Rocket.Chat: `messageIdOnly` pushes. The NSE calls `/api/v1/push.get?id=` (`Rocket.Chat.ReactNative-develop/ios/NotificationService/NotificationService.swift`), and Android does the same in `LoadNotification` [V].
- Signal: the push is content-free. The NSE opens the message socket, pulls queued messages and posts its own notifications. Its server sends iOS a `mutable-content` alert reading "APN_Message" and sends FCM data-only (`Signal-Server-main/.../APNSender.java`, `FcmSender.java`) [V].

### Option (b): text encrypted to a per-device key

The device makes a key pair, uploads the public key with its token, and the server encrypts the preview for each device (it already fans out per `push_devices` row). The NSE or FCM service decrypts and shows the text.

- Works offline and needs no new endpoint. Rocket.Chat decrypts E2E payloads in its NSE (`NotificationService.swift`, `Encryption` on Android) [V].
- **Text is fixed at send time.** A message hidden between send and display still shows, and the only remedy is the after-the-fact take-back in question 6.
- **The 4 KB budget** shrinks: base64 ciphertext plus the Expo envelope plus our data. A cut-down preview fits. Avatars still need a fetch.
- **Revocation is device-side:** the server stops encrypting for a deleted row, but a push already queued (Expo retries, APNs store-and-forward) still decrypts on that device until the key is wiped. Option (a) re-checks at display.
- Ciphertext of every previewed message sits in the component's `notifications` table, and the key handling (rotation on reinstall, on Clerk user change, a second device) is new work on both platforms and on Convex. ADR 0016 rules out app-layer encryption of stored text. This would be transport only, but it is a second crypto surface to own.

### Recommendation

**Use (a), the id-only push with a device-scoped credential.** It re-applies ADR 0017's decision at display time, revokes on the server, keeps the push identical to v1's content-free push (so failure means "no worse than today"), and matches what Mattermost and Rocket.Chat ship. Keep (b) as a later option only if fetch failures turn out to be common.

The credential:
- Have `registerToken` mint a random secret per `push_devices` row (additive return value) and store only its hash. The HTTP action looks the hash up, finds the profile, and returns a preview only for a message whose recipient is that profile and which is released and not hidden.
- Don't use the Clerk session in the extension. Clerk session tokens are short-lived and refreshing one needs the Clerk SDK, which the NSE doesn't have [S]. Mattermost keeps a long-lived server token in a shared keychain group for the same reason (`ios/Gekidou/Sources/Gekidou/Keychain.swift`) [V].
- Clear the device copy in `resetChatLocalData` on any Clerk user change, alongside the rest of #1268's wipe.

---

## 2. iOS

### Adding an NSE to this prebuild app

- **No first-party Expo plugin adds an NSE** [U: none found in the Expo 58 SDK docs or `node_modules`]. Bluesky's `social-app` (Expo 58.0.23, `expo-notifications` 58.1.8) does it with its own plugin. `plugins/notificationsExtension/withNotificationsExtension.js` composes `withAppEntitlements`, `withExtensionEntitlements`, `withExtensionInfoPlist`, `withExtensionViewController`, `withSounds` and `withXcodeTarget`, and the Swift lives in `modules/BlueskyNSE/` [V]. It's the closest model for us.
- **Credentials:** declare the target under `extra.eas.build.experimental.ios.appExtensions` (`targetName`, `bundleIdentifier`, `entitlements`) so EAS creates and validates its profile before prebuild [V, Expo "iOS app extensions"; Bluesky `app.config.js` does this]. Use `${id}.NotificationService` for each variant (`.dev`, `.preview`, base).
- **App Group:** `expo-widgets` already puts the app and its widget target in `group.${id}` (`apps/mobile/app.config.ts`) [V]. Add the NSE to the same group. Bluesky's NSE entitlements hold only the app group (`modules/BlueskyNSE/BlueskyNSE.entitlements`) [V].
- **Info.plist:** `NSExtensionPointIdentifier` `com.apple.usernotifications.service`, plus `IntentsSupported: [INSendMessageIntent]` for communication notifications (Bluesky `modules/BlueskyNSE/Info.plist`) [V].
- **Runtime version:** the fingerprint policy will see the new native target, so this ships only in a store build. ADR 0019 already gates v1 pushes on the token's app version. Send `mutableContent` pushes only to versions that carry the NSE. Older versions get today's content-free push.

### Sharing the credential

- Apple: an app in an App Group "can use app group names as keychain access group names, without adding them to the Keychain access groups entitlement" [V, Apple "Sharing access to keychain items among a collection of apps"]. So the app writes the credential with `kSecAttrAccessGroup = "group.${id}"` and the NSE reads it.
- `expo-secure-store` 58.0.4 takes `accessGroup` and `keychainAccessible` [V, `ios/SecureStoreModule.swift`]. Use `AFTER_FIRST_UNLOCK`: pushes arrive on a locked phone, and an item marked "when unlocked" can't be read then. Mattermost's keychain uses `kSecAttrAccessibleAfterFirstUnlock` for the same reason (`Keychain.swift`) [V]. The NSE must query with SecureStore's service and account names (service `keychainService ?? "app"`, account = key) [V, source]. Simpler and less brittle: write it from a ten-line native module we own, which the Android side needs anyway.

### Threads and communication notifications

- **Thread:** Expo's API has `threadId` (maps to `aps.thread-id`) [V, Expo "Sending notifications"], but the component doesn't pass it (question 5). The NSE sets `content.threadIdentifier = conversationId` itself, since `threadIdentifier` is what groups notifications [V, Apple `threadIdentifier`].
- **Communication notification:** the main app needs the Communication Notifications capability (`com.apple.developer.usernotifications.communication`) and `NSUserActivityTypes: [INSendMessageIntent]`. The NSE builds an `INPerson` (handle type `.unknown` is fine), an `INSendMessageIntent` with `conversationIdentifier`, donates an `INInteraction`, then returns `content.updating(from: intent)` [V, Apple "Implementing communication notifications"]. Bluesky's NSE does exactly this (`NotificationService.swift`, ~lines 100–165), with both keys in `app.config.js` [V]. The sender's avatar comes from the fetch; download it in the NSE and fall back to no image on timeout.
- **Product call:** a communication notification can break through Focus and notification summaries when the person allows it [V, Apple]. For a wellbeing app, that's a decision, not a default.

### Optional: the filtering entitlement

`com.apple.developer.usernotifications.filtering` lets the NSE suppress a push by returning empty content. It needs Apple's approval, and the push must be `apns-push-type: alert` [V, Apple entitlement page]. Signal's App Store NSE has it [V, `SignalNSE/SignalNSE-AppStore.entitlements`]. Without it, the NSE must always show something, so a message hidden before display shows the content-free fallback rather than nothing. That's acceptable for v1. Apply later if a silent drop matters.

---

## 3. Android

### Why Expo push plus `expo-notifications` isn't enough

- A push with a title or body reaches FCM as a notification message. The system shows it while the app is in the background, and our code never runs [V, Expo "Sending notifications": a message with title, subtitle, body, icon or channelId is a notification message; Firebase table].
- A data-only push does reach `expo-notifications`. `FirebaseMessagingDelegate.onMessageReceived` hands it to `NotificationsService.receive` and runs any registered `remote-notification` TaskManager task (`android/.../service/delegates/FirebaseMessagingDelegate.kt`, `notifications/background/BackgroundRemoteNotificationTaskConsumer.kt`) [V]. So JS could fetch in a headless task and present a local notification.
- But `expo-notifications` builds notifications with `BigTextStyle` only: no `MessagingStyle`, no `Person`, no shortcut (`notifications/presentation/builders/ExpoNotificationBuilder.kt`) [V]. Android shows a notification in the conversation section only if it uses `MessagingStyle` and, for apps targeting Android 11+, is tied to a long-lived sharing shortcut [V, Android "Conversations"]. `MessagingStyle` with `Person` is also Android's stated best practice for messaging apps [V, Android "Create a notification"].
- And a headless JS task means booting React Native inside FCM's few-second window. That is fragile on a cold start [S].

### The native piece

- **FCM service:** `ExpoFirebaseMessagingService` is `open`, and so is its delegate (`android/.../service/ExpoFirebaseMessagingService.kt`) [V]. Subclass it, register the subclass for `com.google.firebase.MESSAGING_EVENT` at a priority above Expo's `-1` (`expo-notifications`' `AndroidManifest.xml`) [V], handle `type == "chat_message"` data messages, and pass everything else to `super`. Every other push (nudges, quotes, reach) keeps working unchanged. Rocket.Chat replaces the service outright at priority 100 (`android/.../RCFirebaseMessagingService`) [V]. Subclassing keeps Expo's handling for the rest.
- **What it does:** fetch the preview with the credential (question 1). Build `MessagingStyle` with a `Person`, push a long-lived shortcut per conversation (`ShortcutManagerCompat.pushDynamicShortcut`), add a reply action with `RemoteInput`, and post under a tag of `conversationId`. If the fetch misses its budget, post the content-free fallback with the same tag. Mattermost's `CustomPushNotificationHelper.java` is a worked `MessagingStyle` plus `RemoteInput` builder [V].
- **The data Expo sends to FCM:** the client reads `title`, `message`, `body` (a JSON string of our `data`), `channelId`, `categoryId` and `threadIdentifier` from the FCM data map (`notifications/model/RemoteNotificationContent.kt`, `NotificationData`) [V on the client side]. The server-side mapping isn't documented [U]. Read the same keys, and test against a real push.
- **The credential store** has to be readable from native code with no JS running. Keep it in the small native module from question 2, backed by Keystore-encrypted storage, rather than in `expo-secure-store`'s private format.

### Delivery

- Send chat data pushes with `priority: "high"`. FCM "attempts to deliver high priority messages immediately", waking a sleeping device. In Doze, normal priority waits until the device leaves Doze [V, Firebase message priority].
- "If FCM detects a pattern in which messages don't result in user-facing notifications, your messages may be deprioritized" [V, same]. Every chat data push must post a notification, even if only the fallback.
- **Swiped-away app:** data messages still start the process [S]. **Force-stopped app:** Expo's docs say notifications stop until the app is opened again [V, Expo "What you need to know"]. Some OEM battery managers behave like force-stop [U].

---

## 4. Reply

### Declaring the action

- **iOS:** a `UNTextInputNotificationAction` in a category registered at launch. The payload carries that category in `aps.category` (Expo `categoryId`) [V, Apple "Declaring your actionable notification types": actions must be declared at launch]. `expo-notifications` can register it from JS (`setNotificationCategoryAsync` with `textInput`). Registering natively at launch avoids a race on a cold background launch [S]. Ask for unlock before sending from the lock screen (`UNNotificationActionOptions.authenticationRequired`) [U: option not opened this session]. Don't set `.foreground`: that option brings the app forward [V, Apple].
- **Android:** the reply action is ours, built by the FCM service with `RemoteInput`. Give each conversation a distinct `PendingIntent`, or replies can land in the wrong chat [V, Android "Create a notification", Caution]. The `PendingIntent` must be `FLAG_MUTABLE` for `RemoteInput` to fill it [V, same].

### How the response reaches code, by platform and state

**iOS:**
- The system "launches your app in the background" and calls the notification centre delegate's `didReceive`. The app must call the completion handler "to let the system know that you are done" [V, Apple].
- `expo-notifications` 58.1.11 emits the JS event and then calls `completionHandler()` immediately (`ios/.../Emitter/EmitterModule.swift` ~line 39) [V].
- Its `NotificationCenterManager` also forwards to any earlier ("chained") delegate and then calls `completionHandler()` unconditionally (`NotificationCenterManager.swift` lines 224–238) [V].
- When the app was killed, the response is held as "pending" until the JS module registers, and is then replayed with an empty completion handler (lines ~163–170) [V].
- **Result:** the system is told the work is done before a JS mutation can start. On a background launch the JS runtime may still be booting. **JS-only reply on iOS is unreliable when backgrounded and when killed.**

**Android, on `expo-notifications`' own notifications:**
- Non-foreground actions go to a broadcast receiver (`goAsync`, `NotificationsService.kt` ~line 663) [V], which hands them to the JS TaskManager task when the app isn't in the foreground (`ExpoHandlingDelegate.kt`) [V].
- "Action buttons do not dismiss", so the reply spinner stays until code updates the notification (`NotificationsService.kt` ~778) [V].
- This doesn't apply to the `MessagingStyle` notification we build natively.

### The native handlers

**iOS:** Rocket.Chat's `ReplyNotification.swift` is the pattern [V]:
- `configure()` runs in `AppDelegate` *after* `expo-notifications` installs, keeps Expo's delegate as `originalDelegate`, and sets itself as delegate.
- It handles only its reply action, inside `beginBackgroundTask`. It sends over the network, calls the completion handler when done, and posts a local "Failed to send reply" notification on error.
- It forwards everything else to Expo.
- Install after Expo, not before: Expo would chain an earlier delegate and still call the completion handler itself.
- Mattermost does the same by swizzling (`ios/Mattermost/Extensions/RNNotificationEventHandler+HandleReplyAction.m`) [V].

**Android:** Signal's `RemoteReplyReceiver.java` and Mattermost's `NotificationReplyBroadcastReceiver.java` are both `BroadcastReceiver`s [V]:
- Signal calls `goAsync()`, queues the send on its durable job queue and marks the thread read.
- Mattermost posts natively, then appends the reply to the `MessagingStyle` on success, or rebuilds the notification as "Message failed to send." on failure.
- Android's guide asks for exactly that update after processing a reply, and says not to cancel a `MessagingStyle` notification after a reply, so the person can send more than one [V].
- Queue the send as an expedited WorkManager job so it survives the receiver's short window and retries [S].

### Sending: the outbox and the normal send path

- Make the reply's `clientId` natively, before the first attempt, and store it with the pending reply. POST it with the text and `conversationId` to a Convex HTTP action that authenticates with the device credential and calls **the same internal send mutation the app uses**. That gives the same pending → check → release flow (ADR 0017) and the same `clientId` dedupe (#1268), so a retry after a lost response can't double-send.
- The **JS outbox** from #1268 is a SQLCipher `expo-sqlite` database keyed from SecureStore. Native code could open it, but that ties Swift and Kotlin to the JS outbox schema and key handling. Use a hand-off instead:
  - the native handler writes `{clientId, conversationId, text, clerkUserId, createdAt}` into a small store (an App Group file on iOS, Keystore-backed prefs on Android);
  - at launch, the JS outbox imports any rows the server hasn't confirmed, under the same `clientId`.
  - From there the bubble states (Waiting to send, Sending, Sent, Not sent) and the 24 h silent resend apply as for any outbox row. Drop rows whose `clerkUserId` isn't the signed-in user, matching #1268's wipe.
- Mark the conversation read on a successful reply, as Signal does [V].

### Telling the person a reply failed

- **iOS:** post a local notification in the same thread ("Couldn't send your reply. Open the chat to try again."), as Rocket.Chat and Mattermost do [V]. Then the outbox row shows "Not sent" in the thread.
- **Android:** rebuild the same tagged notification with the failure line and keep the reply action, as Mattermost does [V]. The outbox row then follows the same path.
- **Signed out, or a different person signed in:** the credential no longer resolves, so the handler refuses ("Sign in to reply") rather than queue a reply for someone else.

---

## 5. Send side

**Expo's push API** (docs for SDK 58) takes everything this design needs [V, Expo "Sending notifications"]:

| Field | What it does |
|---|---|
| `mutableContent` | iOS: lets the NSE run |
| `categoryId` | Selects the action category |
| `contentAvailable` (replaces `_contentAvailable`) | Background or headless push |
| `priority` | `default`, `normal` or `high` |
| `channelId` | Android notification channel |
| `collapseId` | iOS: `apns-collapse-id`, which replaces a displayed notification. Android: FCM `collapse_key`, in transit only |
| `tag` | Android: replaces a displayed notification (FCM `notification.tag`) |
| `threadId` | iOS: `aps.thread-id`. Android: sent as `threadIdentifier` in the data, and used for grouping by `expo-notifications` ≥58.1.1 on notifications it presents |
| `richContent` | Not needed here |

**`@convex-dev/expo-push-notifications`:**
- **`0.3.1` (our pin, `packages/backend/package.json` `^0.3.1`)** validates `notificationFields` as `v.object(...)`, with only `_contentAvailable`, `data`, `title`, `body`, `ttl`, `expiration`, `priority`, `subtitle`, `sound`, `badge`, `interruptionLevel`, `channelId`, `categoryId` and `mutableContent`. `collapseId`, `tag` and `threadId` are rejected by the validator. Its type also requires `title`, which is why `chatNotifications.ts` casts the badge-only push. It sends with no `Authorization` header (`src/component/internal.ts`) [V].
- **`0.4.4` (latest, published 2026-12-14)** adds `collapseId` and `tag`, makes `title` optional, and sends `Authorization: Bearer ${EXPO_ACCESS_TOKEN}` when that env var is set (`src/component/shared.ts`, `src/component/expo.ts`) [V, tarball read this session]. It still has no `threadId` or `contentAvailable`, but the NSE and FCM service set the thread themselves. It ships a `resetLegacyInProgressNotifications` migration (`src/component/migrations.ts`) [V]. Read its changes before upgrading.

**Nothing forces direct APNs or FCM.** `mutable-content` alerts on iOS and data-only high-priority messages on Android are both plain Expo messages.

**What the chat push needs:**
- **Different payloads per platform:**
  - **iOS:** title and body (the content-free fallback), `mutableContent: true`, `categoryId: "chat_message"`, `collapseId: messageId`, `sound`, `badge`, and `data`.
  - **Android:** no title, body or `channelId` (any of those makes it a notification message), only `data`, plus `priority: "high"`. The FCM service picks the channel and sound.

  `push_devices` doesn't record the platform today (`packages/backend/convex/notifications/tables.ts`) [V], and an Expo token doesn't show it. Add an optional `platform` arg to `registerToken`, in the same additive change ADR 0019 makes for app version. A row without a platform gets today's content-free push.
- **Upgrade to `0.4.4`** for `collapseId` (iOS take-back) and the access token. Turn on Expo's enhanced push security (`Authorization: Bearer`) [V, Expo docs], so a leaked token can't be pushed to by anyone else.
- Keep the payload content-free, even under (a), because the component stores it (question 1).

One comment is now out of date: `packages/backend/convex/lib/chatNotifications.ts` says "Expo's push API exposes no collapse key, Android tag, or iOS thread-id". The API has all three, and the component has two of them since `0.4.4`. (No code was changed in this research.)

---

## 6. Taking a preview back

1. **Before it's shown (the main defence).** Under (a), the preview exists only if the device fetches it after the message was released. The HTTP action re-reads the message and returns `hidden: true` for anything deleted, hidden by moderation, or from a sender the recipient has since blocked. The device then shows the content-free fallback. ADR 0017 already holds the push until release, so the remaining window is display time against removal time.
2. **After it's shown, on iOS:**
   - **Replace it:** APNs replaces a displayed notification that has the same `apns-collapse-id` (at most 64 bytes) [V, Apple "Sending notification requests to APNs"]. Send a follow-up with `collapseId: messageId` (component ≥0.4.4). The NSE runs again, fetches `hidden`, and shows the fallback. Send it with `sound: null` and `interruptionLevel: "passive"` so it doesn't buzz again. Whether `passive` fully silences a replacement is [U]. Without the filtering entitlement the replacement must still be a visible alert.
   - **Remove it:** `removeDeliveredNotifications(withIdentifiers:)` [V, Apple] needs app code to run, which means a background push. Those are "low priority", "the system doesn't guarantee their delivery", "don't try to send more than two or three per hour", and a held one is discarded if the app was force-quit [V, Apple "Pushing background updates"]. Use it as best effort at most.
3. **After it's shown, on Android:**
   - The FCM service posts under a tag (`conversationId`) or id it controls. A data-only `chat_message_removed` push lets it rebuild the conversation's `MessagingStyle` without that message, or cancel the notification. That's Mattermost's `PUSH_TYPE_CLEAR` → `clearChannelOrThreadNotifications` (`CustomPushNotification.kt`) [V].
   - Expo's `tag` field (component ≥0.4.4) does the same only for notification messages the system displays, which this design doesn't use on Android.
   - A retraction shows nothing, so sending many at high priority risks deprioritization [V]. Send it at `normal`: in Doze it waits until the device leaves Doze [V], which is about when the person looks at the screen [S].
4. **Neither platform guarantees removal** once a preview is on screen. The person may already have read it. That residual risk is the cost of previews, and why the display-time check matters most.

---

## Killed-app reliability

Things that make reply-from-notification (or the preview) unreliable when the app is killed:

| Platform | State | What happens | With the recommended design |
|---|---|---|---|
| iOS | Backgrounded or killed, JS-only reply through `expo-notifications` | Completion handler is called before JS runs (`EmitterModule.swift`, `NotificationCenterManager.swift`). A killed app's response waits for the JS runtime | **Unreliable.** Use the native delegate with `beginBackgroundTask` |
| iOS | Swiped away | Actions still launch the app in the background [V, Apple]. Background (`content-available`) pushes held for it are discarded [V] | Reply works natively. Background take-back is unreliable |
| iOS | Notifications or alerts turned off | The NSE doesn't run [V] | Nothing shows. That's the person's choice |
| iOS | NSE over time or memory | Original content shown [V]. The memory limit isn't documented [U] | The fallback is content-free, so this is safe |
| Android | Swiped away | FCM data messages start the process [S]. Reply `PendingIntent` broadcasts start it [S] | Works natively |
| Android | Force-stopped (Settings, or some OEM battery managers) | No pushes until the app is opened [V Expo docs; OEM behaviour U] | **No preview and no reply.** Nothing in-app can fix this |
| Android | Doze | High priority is delivered. Normal priority waits [V] | Use `high` for messages and `normal` for retractions |
| Android | Many high-priority pushes with no notification | May be deprioritized [V] | Always post at least the fallback |
| Android | JS headless reply through `expo-notifications` | Works through TaskManager when killed [V], but only for Expo-built notifications, which have no `MessagingStyle` | Not used. Replies go through the native receiver |
| Both | Clerk user changed or signed out since the push | The credential no longer resolves | Refuse, don't queue. Say so in the notification |

---

## Findings that cut against shipping both in v1

1. **Both features are native work.** Replies need Swift (a delegate wrapper and an NSE) and Kotlin (an FCM service subclass, a reply receiver and a WorkManager job), plus a config plugin, a new EAS extension target, and a shared credential store. The JS-only path is unreliable on iOS and can't draw conversations on Android. Budget it as a native module, with device tests on both platforms in the killed state.
2. **A new authenticated surface.** The preview and reply HTTP actions take a long-lived device credential outside Clerk. That surface needs rate limits, rotation on every `registerToken`, and a test that a credential can read only its own profile's released messages.
3. **Android needs a different payload.** `push_devices` must learn the platform (additive). Rows registered by older builds stay content-free. Force-stopped apps get nothing, and data delivery is best effort.
4. **The component is behind.** Our `0.3.1` pin can't send `collapseId`, so iOS take-back needs the `0.4.4` upgrade, which is its own change with a migration to read.
5. **The outbox doesn't stretch to native code.** A failed reply goes through a hand-off store into the JS outbox at next launch. A reply made while the app can't run stays "pending" on the device until the app next opens.
6. **Previews on a wellbeing app's lock screen.** The OS's own "show previews" setting still applies. A communication notification can break through Focus. Whether previews default on, and whether a reply needs unlock, are product calls this research doesn't make. The safe default is reply with `authenticationRequired`.

None of these blocks the decision. Together they make previews and reply a larger slice of v1 than the content-free push it replaces.

---

## Sources

Apple (read as the developer-site JSON this session):
- [Modifying content in newly delivered notifications](https://developer.apple.com/documentation/usernotifications/modifying-content-in-newly-delivered-notifications), [`UNNotificationServiceExtension`](https://developer.apple.com/documentation/usernotifications/unnotificationserviceextension), [`didReceive(_:withContentHandler:)`](https://developer.apple.com/documentation/usernotifications/unnotificationserviceextension/didreceive(_:withcontenthandler:))
- [Generating a remote notification](https://developer.apple.com/documentation/usernotifications/generating-a-remote-notification), [Sending notification requests to APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns), [Pushing background updates to your app](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app)
- [Declaring your actionable notification types](https://developer.apple.com/documentation/usernotifications/declaring-your-actionable-notification-types), [Handling notifications and notification-related actions](https://developer.apple.com/documentation/usernotifications/handling-notifications-and-notification-related-actions), [`userNotificationCenter(_:didReceive:withCompletionHandler:)`](https://developer.apple.com/documentation/usernotifications/unusernotificationcenterdelegate/usernotificationcenter(_:didreceive:withcompletionhandler:)), [`UNNotificationActionOptions.foreground`](https://developer.apple.com/documentation/usernotifications/unnotificationactionoptions/foreground)
- [`removeDeliveredNotifications(withIdentifiers:)`](https://developer.apple.com/documentation/usernotifications/unusernotificationcenter/removedeliverednotifications(withidentifiers:)), [`threadIdentifier`](https://developer.apple.com/documentation/usernotifications/unnotificationcontent/threadidentifier)
- [Implementing communication notifications](https://developer.apple.com/documentation/usernotifications/implementing-communication-notifications), [Filtering entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.usernotifications.filtering)
- [Sharing access to keychain items among a collection of apps](https://developer.apple.com/documentation/security/sharing-access-to-keychain-items-among-a-collection-of-apps)

Android and Firebase:
- [Receive messages in an Android app](https://firebase.google.com/docs/cloud-messaging/android/receive-messages), [Setting the priority of a message](https://firebase.google.com/docs/cloud-messaging/android-message-priority)
- [Create a notification](https://developer.android.com/develop/ui/views/notifications/build-notification) (direct reply, `MessagingStyle`, messaging best practices), [People and conversations](https://developer.android.com/develop/ui/views/notifications/conversations)

Expo:
- [Sending notifications with Expo's push service](https://docs.expo.dev/push-notifications/sending-notifications/) (also read from `docs/pages/push-notifications/sending-notifications.mdx` in the Expo repo), [What you need to know about notifications](https://docs.expo.dev/push-notifications/what-you-need-to-know/), [Notifications SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/), [Sending notifications with APNs and FCM](https://docs.expo.dev/push-notifications/sending-notifications-custom/), [iOS app extensions](https://docs.expo.dev/build-reference/app-extensions/)

Package source (installed copies unless noted):
- `expo-notifications@58.1.11`:
  - Android: `service/ExpoFirebaseMessagingService.kt`, `service/delegates/FirebaseMessagingDelegate.kt`, `service/delegates/ExpoHandlingDelegate.kt`, `service/NotificationsService.kt`, `notifications/model/RemoteNotificationContent.kt`, `notifications/presentation/builders/ExpoNotificationBuilder.kt`, `notifications/background/BackgroundRemoteNotificationTaskConsumer.kt`, `AndroidManifest.xml`
  - iOS: `Notifications/NotificationCenterManager.swift`, `Notifications/Emitter/EmitterModule.swift`
- `expo-secure-store@58.0.4`: `ios/SecureStoreModule.swift`
- `@convex-dev/expo-push-notifications@0.3.1`: `src/component/schema.ts`, `src/component/internal.ts`. `@0.4.4` (npm tarball): `src/component/shared.ts`, `src/component/expo.ts`, `src/component/migrations.ts`, and the registry's publish times

Sample apps:
- Mattermost: `mattermost-mobile-main/ios/NotificationService/NotificationService.swift`, `ios/Gekidou/Sources/Gekidou/PushNotification/PushNotification.swift` and `AckNotification.swift`, `ios/Gekidou/Sources/Gekidou/Keychain.swift`, `ios/Mattermost/Extensions/RNNotificationEventHandler+HandleReplyAction.m`, `android/.../CustomPushNotification.kt`, `CustomPushNotificationHelper.java`, `NotificationReplyBroadcastReceiver.java`
- Rocket.Chat: `Rocket.Chat.ReactNative-develop/ios/NotificationService/NotificationService.swift`, `ios/ReplyNotification.swift`, `android/.../RCFirebaseMessagingService`, `LoadNotification`, `ReplyBroadcast`, `Encryption`
- Signal: `Signal-iOS-main/SignalNSE/NotificationService.swift`, `Signal/Notifications/NotificationActionHandler.swift`, `Signal-Android-main/.../notifications/RemoteReplyReceiver.java`, `Signal-Server-main/.../APNSender.java` and `FcmSender.java`
- Bluesky: `social-app-main/app.config.js`, `plugins/notificationsExtension/*`, `modules/BlueskyNSE/{NotificationService.swift,Info.plist,BlueskyNSE.entitlements}`

Repo:
- Backend: `packages/backend/convex/lib/pushNotifications.ts`, `chatNotifications.ts`, `lib/chatNotifications.ts`, `notifications.ts` (`registerToken`), `notifications/tables.ts`
- Mobile: `apps/mobile/app.config.ts`, `apps/mobile/src/lib/use-notifications.ts`
- Decisions and research: ADRs 0016, 0017 and 0019, issues #1268 (resolution comment) and #1286, and [in-house-chat.md](in-house-chat.md) § Push
