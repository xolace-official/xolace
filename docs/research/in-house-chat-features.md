# In-house chat: features and thread UI from the sample apps

Researched 2026-12-19. Ideas to choose from, not a plan or decisions. Findings come from
reading each app's code; nothing was run on a device.

Peer chat is moving off Stream and being built in the app on Convex.
[in-house-chat.md](in-house-chat.md) covers how to build it: data model, send path,
offline, push, moderation, cutover. This doc covers **what to put in it**: the chat
features the sample apps ship, which ones Xolace lacks, and which files to read when
rebuilding the thread UI. The Stream-era polish ideas in
[ui-polish/polish.md §C](ui-polish/polish.md#c-peer-chat-stream-talk-and-vent) and
[§D4](ui-polish/polish.md#d4-safety-tips-in-peer-chat) still apply. Without Stream they
become ordinary product work, not overrides of Stream's components.

## Sources

Paths below are relative to these roots in `sample apps/`:

| Tag | Root | Read for |
|---|---|---|
| BS | `social-app-main/src/` (Bluesky DMs) | The closest model: one app, its own backend, no chat SDK |
| SG-i / SG-a | `Signal-iOS-main/Signal/`, `Signal-Android-main/app/src/main/java/org/thoughtcrime/securesms/` | The message list, voice notes, safety and privacy UX |
| MM | `mattermost-mobile-main/app/` | Composer, drafts, scheduled send, the new-messages pill |
| RC | `Rocket.Chat.ReactNative-develop/app/` | Voice messages, drafts, delivery feedback |
| CW | `chatwoot-mobile-app-develop/src/` | Message entrance and jump-to-message motion, rewrite help |

Xolace paths are relative to `apps/mobile/src/`.

## Top picks for a peer-support chat

1. **Per-chat drafts** (BS, SG, MM, RC).
2. **Safety tips inside a request, and block-or-leave after a report** (SG, BS).
3. **Mute a conversation** (SG, BS).
4. **Tap a quote to jump to the original, with a highlight** (BS, CW).
5. **The "N new messages" pill** (BS, MM).
6. **Voice notes done the Signal way** (SG, RC).
7. **"Help me say this gently"**, a rewrite in the composer (MM, CW).

Polls, payments, scheduled send and wallpapers matter less in one-to-one support chats.

## Building the thread: what Stream draws today

Stream's components draw the whole thread today, heavily overridden. The in-house thread
has to draw all of it. The effort for each is in
[in-house-chat.md › What Stream gives that we'd build](in-house-chat.md#what-stream-gives-that-wed-build).
The table lists what to read for the UI of each part.

| Part | Xolace today | Read |
|---|---|---|
| Optimistic send, failed row, retry | Stream's list; actions cut down in `features/connect/thread/messages/channel-config.tsx` | BS `state/messages/convo/agent.ts` (pending messages retried in batches), BS `components/dms/MessageItem.tsx` ("Tap to retry"), MM `components/post_list/post/body/failed/` |
| Grouping and date dividers | Stream's `<MessageList/>` | BS `components/dms/util.ts` (5-minute clusters, a reply starts a new one, 1-hour divider), BS `components/dms/DateDivider.tsx`, SG-i `ConversationView/Components/CVComponentUnreadIndicator.swift` |
| Keyboard, sticky composer, drag to dismiss | Stream, with a measured header offset | BS `screens/Messages/components/MessagesList.tsx`, BS `screens/Messages/components/vendor/KeyboardStickyView.tsx` |
| Auto-scroll only at the bottom, plus a pill | Stream's plain scroll-to-bottom button | BS `components/dms/NewMessagesPill.tsx`, MM `components/post_list/more_messages/more_messages.tsx` |
| Swipe-to-reply | Stream; quote skinned in `features/connect/thread/messages/quoted-reply.tsx` | BS `components/dms/SwipeToReply.tsx` (follows the finger 1:1, resists past the threshold, fires only on a clean release) |
| Long-press menu | Stream, cut to Copy, Edit, Delete, Flag, Retry | BS `components/dms/MessageContextMenu.tsx` (shows the exact "Sent at" time) |
| Reactions and "who reacted" | Stream, re-skinned: `features/connect/reactions.ts`, `thread/messages/reaction-sheet.tsx` | SG-a `conversation/ReactionScrubber.kt`, BS `components/dms/ReactionsDialog.tsx` |
| Typing and presence | Ours on Stream events: `thread/messages/typing-indicator.tsx`, `thread/use-counterpart-activity.ts` | Keep ours; the backend side is in in-house-chat.md |
| Unread counts and badges | `lib/stream-chat/use-unread-badge.ts` | Backend side in in-house-chat.md; BS `screens/Messages/components/ChatListItem.tsx` for list previews of deleted messages, reactions and system rows |
| Clear notifications on open | `thread/use-dismiss-thread-notifications.ts` | Keep ours |
| Report and block | Convex and Stream both: `thread/use-flag-message.ts`, `thread/header/thread-chrome.tsx` | BS `components/dms/ReportConversationDialog.tsx`, `AfterReportDialog.tsx` |

## Features by area

**New** marks what Xolace's peer chat doesn't have.

### Composing

- **New: Per-chat drafts.** A half-written message survives leaving the chat. Signal keeps an
  interrupted voice note as a draft too. BS `state/messages/message-drafts.tsx`, RC
  `containers/MessageComposer/hooks/useAutoSaveDraft.ts`, SG-a `conversation/drafts/DraftRepository.kt`,
  SG-i `ConversationView/VoiceMessage/VoiceMessageInterruptedDraft.swift`.
- **New: Rewrite help.** Improve, Shorten, Fix grammar, or a tone picker. MM
  `products/agents/screens/rewrite_options/`, CW
  `screens/chat-screen/components/copilot/ToneSelectionSheet.tsx`. For Xolace: "help me say
  this gently", running on the AI Xolace already has.
- **New: Formatting, including spoilers.** Bold, italic and spoiler text. SG-i
  `ConversationView/ConversationInputToolbar.swift`, SG-a `conversation/MessageStyler.kt`. A
  spoiler could hide a hard detail until the other person chooses to see it.
- **New: Voice notes you review before sending.** Record, play back, then send, with a
  waveform and playback speed. RC `containers/AudioPlayer/PlaybackSpeed.tsx`, RC
  `containers/Waveform/`. Signal also lets you slide up to lock a recording hands-free:
  SG-i `ConversationView/ConversationInputToolbar+VoiceMemo.swift`.
- **New: Scheduled send.** Long-press Send to pick a time, reschedule from a list. MM
  `components/post_draft/send_button/scheduled_post_tooltip.tsx`, `screens/reschedule_draft/`;
  SG-a `conversation/ScheduledMessagesBottomSheet.kt`.
- **New: A length limit that says so.** Counts graphemes and shows "too long" rather than
  cutting text. Also fixes iOS autocorrect at send. BS
  `screens/Messages/components/MessageComposer.tsx`.

### Reading and navigating

- **New: Tap a quote to jump to the original.** The original flashes (BS) or zoom-pulses
  (CW) so the eye finds it. Deleted originals have their own state. BS
  `components/dms/MessageReplies.tsx`, CW
  `screens/chat-screen/components/message-item/useTargetMessageAnimation.ts`.
- **New: "N new messages" pill.** See the table above.
- **New: A "Replies" sheet** listing every message that quotes one message. SG-a
  `conversation/quotes/MessageQuotesBottomSheet.kt`.
- **New: Big, bubble-less emoji** when a message is only emoji. BS `components/dms/MessageItem.tsx`,
  SG-i `util/DisplayableText.swift`, MM `components/jumbo_emoji/`.
- **New: Pinned messages banner**, animating between pins. SG-i
  `ConversationView/ConversationViewController+Banners.swift`, SG-a
  `conversation/PinnedMessagesBottomSheet.kt`.
- **New: Translate a message**, with a show-original toggle. CW
  `screens/chat-screen/components/message-components/TextBubble.tsx`; MM shows a shimmer while
  it translates: `components/post_list/post/use_shimmer_animation.tsx`.
- **New: Collapsed system messages.** A run of updates folds into one "Show updates" row.
  SG-i `ConversationView/Components/CVComponentCollapseSet.swift`, MM
  `components/post_list/combined_user_activity/`. Relevant once the timeline carries system
  rows (in-house-chat.md, cross-cutting pattern 3).

### Reactions

- **New: Slide-to-pick.** Long-press, slide along the emoji bar, lift to react. SG-a
  `conversation/ReactionScrubber.kt`.
- **Optional: a custom default set** (SG-a `reactions/edit/EditReactionsFragment.kt`). Xolace's
  fixed set (🫂 ❤️ 🙏 🌱 🔥 😊 😂) fits its tone, so keep it unless people ask.

### Message types

- **New: Voice notes done well.** Play the next one automatically, change speed, keep playing
  after leaving the chat, switch to the earpiece when the phone is lifted, and an animated
  "played" dot. SG-a `components/voice/VoiceNotePlayer.kt`,
  `components/voice/VoiceNoteProximityWakeLockManager.kt`; SG-i
  `ConversationView/CellViews/AudioMessagePlaybackRateView.swift`. Storage is in
  in-house-chat.md › Attachments.
- **New: View-once and burn-on-read.** Hidden until tapped, then gone; the sender sees "Read
  by X of Y". MM `components/post_list/post/burn_on_read/`, SG-i
  `ConversationView/Components/CVComponentViewOnce.swift`. Weigh it against moderation:
  reviewers need evidence, so the server keeps what the reader no longer sees.
- **New: Link previews** while typing. SG-a `linkpreview/LinkPreviewViewModelV2.kt`. Needs a
  safe unfurl action (in-house-chat.md lists the SSRF risk), or leave it out.
- **Polls** (SG-i `ConversationView/Components/CVComponentPoll.swift`): low value one-to-one.

### Safety (the most relevant area for Xolace)

- **New: Safety tips inside a request from a stranger**, about scams and impersonation. SG-i
  `src/ViewControllers/SafetyTipsViewController.swift`, SG-a
  `conversation/v2/SafetyTipsBottomSheetDialog.kt`. Xolace shows a primer before the ask
  (`features/connect/xolacer/primer-sheet.tsx`), not tips inside the request itself.
- **New: After a report, offer block or leave.** BS `components/dms/AfterReportDialog.tsx`,
  `AfterReportConversationDialog.tsx`.
- **New: Mute**, for a set time or until turned back on. SG-i
  `src/ViewControllers/ThreadSettings/MuteUntilSheet.swift`, BS `components/dms/ConvoMenu.tsx`.
- **New: Who can message me, and export my chats.** BS `screens/Messages/Settings.tsx`.
- **New: A locked, read-only state with an explanation.** The chat is closed but its history
  stays readable. BS `screens/Messages/components/ChatLocked.tsx`. Xolace has the closed
  state in `features/connect/thread/bar/status-bar.tsx`; this is about the wording and what
  stays readable.
- **New: Hide an ignored person's messages** behind tap-to-show. RC
  `containers/message/components/Content/IgnoredContent.tsx`.
- **New: Private notes about a person**, only you see them. SG-i
  `src/ViewControllers/ThreadSettings/ContactNoteSheet.swift`. Could help someone remember
  context with a regular peer.

### Small delights

- **New: Messages fade in once.** A message already seen appears instantly when it
  re-renders. CW `screens/chat-screen/components/message-item/useMessageEntrance.ts`. Also
  [polish.md C9](ui-polish/polish.md#c9-incoming-messages-fade-in-once-per-message).
- **New: A haptic tick when your message is delivered**, with a setting to turn it off. RC
  `views/RoomView/hooks/useInAppFeedback.ts`. Use `@/lib/haptics`.
- **New: Double-tap your own message to edit it**, with a one-time tip. SG-i
  `ConversationView/DoubleTapToEdit/`, SG-a `conversation/v2/DoubleTapEditEducationSheet.kt`.
- **New: Reply from the notification.** SG-a `notifications/RemoteReplyReceiver.java`; MM and
  RC do it on Android too.
- **Chat wallpapers and bubble colours** (SG-i `src/ViewControllers/Wallpapers/`): low priority.

## Keep on the rebuild: what Xolace already has

Several of these are ahead of every sample app. None of them has a crisis card or a request
lifecycle. The rebuild must keep:

- the crisis card and "Get help now": `thread/messages/crisis-card.tsx`, `thread/header/thread-chrome.tsx`
- the request lifecycle (requested, accept or "Not right now", open, resting, closed, decline
  cooldown, conversation limits): `thread/bar/status-bar.tsx`, `features/connect/chat-rules.ts`
- the intro primer: `features/connect/xolacer/primer-sheet.tsx`
- rating a chat: `features/connect/rate/`
- the reaction set and its sheet, the typing indicator, the "here now / last active" subtitle
- the connection strip and its VoiceOver announcements: `thread/messages/connection-strip.tsx`
- report, block and flag a message
- swipe to archive and the archived screen: `list/swipe-archive.tsx`, `features/connect/archived/`
- the broadcast channel: `features/connect/channel/`

`thread/` and `list/` sit under `features/connect/`.

## Open question

**Stickers.** No sticker code was found on `dev`, and attachments, GIFs and voice are turned
off (`TEXT_ONLY_CAPABILITIES` in `channel-config.tsx`). If stickers exist on another branch,
they belong on the "keep" list.
