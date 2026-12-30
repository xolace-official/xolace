---
status: accepted
---

# Chat push previews are built on the device, and plain text never goes through a push service

A Xolacer chat push shows who wrote and a preview of what they wrote, and the person can reply from the notification. The preview is built on the phone. The push that Expo, Apple and Google carry never holds the message's plain text. Today's pushes are content-free ("Sent you a message"), and the research doc treated previews as optional. We chose previews because a reply from a notification is in v1, and nobody can reply to a message they can't see. The bar for chat is iMessage, and iMessage shows the message. We kept the text off push services because of what these chats hold. People describe abuse, self-harm or a crisis in them, and a push provider stores and logs what it delivers.

Decided in [Chat pushes in v1](https://github.com/xolace-official/xolace/issues/1286). How the device gets the text is left to [Chat push previews and reply on Expo 58](https://github.com/xolace-official/xolace/issues/1288): it fetches the message by id with a device-scoped credential, or it decrypts text encrypted to that device.

## The rules

- **Fallback.** If the preview can't be built in time (no network, a time limit, a signed-out device), the notification shows the sender's name and "Sent you a message", as today. On Android it shows "Xolace" and "You have a new message": there the push has only ids, since a push with words is drawn by the system and never reaches our code.
- **A setting.** The setting offers **Name and message** (the default), **Name only**, or **No name or message**. It is stored on the account, and the server sends less when the setting asks for less. The phone's own lock-screen setting applies on top.
- **What the preview says.** The preview is the new text only, never a quoted message. An edit never pushes again. A card, or a part this build can't show, reads "Sent you something new".
- **Reply.**
  - Chat messages carry the only action, **Reply**, and only when the composer state allows sending at push time.
  - Replying needs the phone unlocked, so whoever holds a locked phone can't write into someone's chat.
  - A reply goes through the outbox and the send mutation like any message, with the check before delivery (ADR 0017).
  - A refused or blocked reply posts a local "wasn't sent" notification.
  - Replying marks the chat read.
- **Release.** A message pushes only when it is released, never while pending, as ADR 0017 already requires.
- **Announcements.** Announcements are staff text sent to every camper, so their pushes carry the text directly.

## Considered options

- **Keep content-free pushes.** The simplest option, and nothing private leaves Convex. But a reply from the notification would be blind, and chat falls below the iMessage bar.
- **Put the text in the push.** Previews and reply would be easy, but Expo, Apple and Google would then carry, and may log, the text of peer-support chats.

## Consequences

- **Previews can outlive their messages.** If the sender deletes a message, or the late classifier result hides it, the preview may stay in the tray until the app next opens and clears it. The check before delivery is what keeps this rare.
- **Native work, and a second read path.**
  - iOS needs a notification service extension, and Android needs its own handling of chat pushes.
  - Both build the preview on the device, and both are native work that needs a store build.
  - The device's way of reading message text joins the contract that store-gap binds. It changes only additively.
  - It must stop working for a device once that device is signed out, its signed-in user changes, or its push token retires.
- **Old builds.** These pushes use new types and go only to push tokens registered with an app version (ADR 0019), so old builds never receive one.
