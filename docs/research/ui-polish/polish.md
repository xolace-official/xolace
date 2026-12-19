# UI polish across the app

Part of [UI polish from the sample apps](README.md). Paths without a repo tag are in
`apps/mobile/src`. Each finding lists the sample (tag and path in that repo), what Xolace
has today, the suggestion, then effort and impact.

## A. Accessibility

### A1. `CtaButton` and one large-text threshold

- **Samples:**
  - CL `components/ui/primary-button.tsx` uses `minHeight`. With `multiline`, the label
    wraps and the corners move from a capsule to a continuous rounded rectangle.
  - CL `constants/typography.ts` defines one threshold for reflowing layouts
    (`accessibility: 1.6`) and one cap for labels in fixed shapes (`fixedLabel: 1.3`).
  - SG `SignalUI/SwiftUIExtensions/AccessibleLayoutMetric.swift` shrinks spacing to 67% at
    accessibility sizes, so the text gets the room.
- **Xolace:**
  - `components/shared/cta-button.tsx` has a fixed `height` and `numberOfLines={1}`.
  - Thresholds are picked file by file: `lantern/lantern-style.ts` 1.6,
    `settings-kit/open-row.tsx` 1.35, `DISPLAY_MAX_SCALE` in `AppText`.
  - About 10 files set `maxFontSizeMultiplier` by hand.
- **Suggestion:**
  - Add `useLargeText()` and `LARGE_TEXT_SCALE` to `design/type.ts`, plus a default cap per
    variant (display and hero around 1.3, body uncapped).
  - Change `CtaButton` to `minHeight` and 2–3 lines at large sizes, with `rounded-tile`
    when it wraps.
  - In the settings kit (`switch-row`, `open-row`, `tile-row`), stack the label above the
    control at large sizes.
- S for the button, M for the rest. High.

### A2. Long-press menus must also be screen-reader actions

- **Samples:**
  - BS `ChatListItem.tsx`, `dms/ActionsWrapper.tsx` and SG
    `ConversationViewController+CVC.swift` expose every long-press action as
    `accessibilityActions`.
  - RC `useMessageAccessibilityActions.ts` returns focus to the row after the action sheet
    closes.
- **Xolace:**
  - Mostly done already: chat-list rows (`rowA11yActions`), `post-card.tsx`,
    `peer-reflection/card/quote.tsx`.
  - Gaps: `explore/home/parts/home-menu.tsx` is `accessible={false}` and long-press only,
    so "Remove" in `continue-shelf.tsx` and "stop using sessions" have no other path.
  - Peer-chat message bubbles have no actions (see C1).
- **Suggestion:** merge `HomeMenu` and `peer-reflection/card/card-menu.tsx` into one
  `HoldMenu` that adds `accessibilityActions` to its child automatically, so a new menu
  can't forget them.
- S, med.

### A3. One choice-chip component

- **Sample:** BS `components/forms/Toggle`: `Toggle.Group` with radio or checkbox type and
  `maxSelections`. Role and `accessibilityState` are set automatically.
- **Xolace:** chips are built by hand, with mixed screen-reader meaning:
  - button + `selected`: `intake/v2/heard-step.tsx`, `reflect/write/texture-picker.tsx`,
    `felt-chip.tsx`
  - radio: `care/bridge/recipient/chips.tsx`, `reach-pills.tsx`
  - checkbox: `connect/setup/specialty-chips.tsx`
  - Haptics differ from one to the next.
- **Suggestion:** `ChoiceChips` in `components/shared`, taking `type` and `max`, with a
  built-in `selection` haptic. Move the screens above onto it.
- M, med.

## B. Interaction, motion and haptics

### B1. A haptics off switch

- **Sample:** BS `src/lib/haptics` turns into no-ops when `useHapticsDisabled()` is on. A
  Storybook page plays every haptic, for tuning on a device.
- **Xolace:** no preference. `react-native-pulsar` already has `Settings.enableHaptics`.
- **Suggestion:**
  - Add a "Haptics" switch in Settings › Appearance next to Motion, applied at boot.
  - Calm motion's copy mentions "a steady haptic" (`appearance/copy.ts`), so decide what
    calm motion does when haptics are off.
  - Add a dev-tools page that plays all named haptics, plus breath and burn.
- S, high. Some people this app serves are sensory-sensitive.

### B2. A threshold tick on drags

- **Sample:** BS `GestureActionView.tsx` plays `threshold` each time a drag crosses its
  activation point, in either direction.
- **Xolace:** `letters/read/letter-open.ts` does this. `DetachedSheet`'s dismiss drag,
  `player/chrome/use-swipe-close.ts` and `connect/list/swipe-archive.tsx` don't.
- **Suggestion:** add a `threshold` name to `@/lib/haptics`, pointing to an existing
  preset. Play it when a drag crosses the dismiss or archive point, and again if it
  crosses back.
- S, med.

### B3. A bounce on toggles, only when the user taps them

- **Sample:** BS `lib/custom-animations/LikeIcon.tsx` plays scale 1 → 0.7 → 1.2 → 1 only
  when the user toggled it (`hasBeenToggled`), never on mount or list recycling, and not
  under reduced motion.
- **Xolace:** the Lantern bookmark just swaps `bookmark` for `bookmark.fill`
  (`lantern/reader/reader-bar.tsx`).
- **Suggestion:** an opt-in `bounce` on the `Icon` kit: expo-symbols `animationSpec` on
  iOS, a Reanimated keyframe on Android. Use it for Lantern save, keeping a quote, and felt
  chips.
- S, med.

### B4. Run a dialog's confirm action after the dialog has closed

- **Sample:** BS `control.close(() => action())`, a rule listed in its AGENTS.md "Footguns".
- **Xolace:** `components/shared/confirmation-dialog.tsx` calls `onConfirm` while the
  dialog is still exiting. `settings/appearance/choices/replay-card.tsx` switches the root
  gate mid-exit. `DetachedSheet` already gets this right (`onClosed`).
- **Suggestion:** have `ConfirmationDialog` hold the action and run it after the exit.
  heroui-native has no exit callback, so use its duration or an unmount effect.
- S, med.

### B5. Use transitions for "move to the new state"

- **Sample:** CL puts Reanimated 4 CSS `transitionProperty` / `transitionDuration` on the
  style that holds the destination (page slides, progress fills).
- **Xolace:** written by hand with an effect plus `withTiming`. For example,
  `plus/first-look/footer/plan-cards.tsx` needs a first-layout hack.
- **Suggestion:** `transitionTo(reduced, ms, ease)` in `src/design`, returning nothing when
  `reduced`. Use it for indicators, selection pills and fills.
- S, low–med.

## C. Peer chat (Stream), Talk and Vent

Peer chat is moving off Stream. The chat ideas below still apply to the in-house version;
the full feature list is [in-house-chat-features.md](../in-house-chat-features.md).

### C1. Turn on Stream's accessibility layer

- **Xolace:** `lib/stream-chat/stream-chat-provider.tsx` renders
  `<OverlayProvider value={{ style }}>` with nothing else. Stream's accessibility layer is
  off by default, so thread messages have no labels, no new-message announcements and no
  actions button for screen readers.
- **Suggestion:**
  - Pass `accessibility={{ enabled: true, announceNewMessages: true, announceTypingIndicator: false, messageActionsTrigger: "auto" }}`.
  - Make sure announcements don't double up with `ConnectionStrip`'s speech.
  - Add Reply, Hug, Copy and Flag as row actions through `COMPONENT_OVERRIDES`
    (`connect/thread/messages/channel-config.tsx`), with focus returning to the row
    (RC `useMessageAccessibilityActions.ts`, SG `updateAccessibilityCustomActionsForCell`).
- S, high.

### C2. Peer-chat drafts that survive leaving

- **Sample:** MM `post_draft/post_input/post_input.tsx` saves the draft per channel on
  background and on unmount. The channel row says there's a draft (`channel_item.tsx`).
- **Xolace:** Stream drafts are off and nothing replaces them. The chats list shows only
  `lastMessageText` (`connect/list/chats-model.ts`). Leaving a half-written message to look
  at something else loses it.
- **Suggestion:**
  - Keep a draft per `conversationId` in `unified-storage`, on the device only, which
    suits a mental-health app better than Stream's server drafts.
  - Restore it on mount and show "Draft:" in the row.
  - Clear it on send, sign-out (beside `useDropDraftsWhileSignedOut`) and account delete.
- M, high.

### C3. Swipe the keyboard down and the composer follows

- **Sample:** MM `keyboard_aware_post_draft_container.tsx` uses keyboard-controller's
  `KeyboardGestureArea` and moves the composer frame by frame.
- **Xolace:** thread and channel use Stream's `KeyboardCompatibleView`, plus a measured
  header-offset workaround. No `keyboardDismissMode`, so dragging the list does nothing.
  Talk already does this properly (`KeyboardChatScrollView` and `useKeyboardLift`).
- **Suggestion:** `disableKeyboardCompatibleView` on `<Channel>`,
  `keyboardDismissMode: "interactive"` via `additionalFlatListProps`, a
  `KeyboardGestureArea`, and the kit's `useKeyboardLift`. The header workaround goes.
- M, high. On iOS this is most of what makes a chat feel native.

### C4. Open at the first unread, with a "new messages" line

- **Sample:** MM `post_list/more_messages/more_messages.tsx` scrolls to the new-messages
  line on first view, with a sprung "N new messages" pill.
- **Xolace:** `initialScrollToFirstUnreadMessage` isn't set, so long volunteer replies that
  arrived while away open part-way down.
- **Suggestion:** set it, and restyle `InlineUnreadIndicator` and
  `UnreadMessagesNotification` in Xolace's voice and with `AppText`.
- S, med.

### C5. An intro card at the top of a conversation

- **Sample:** MM `channel_post_list/intro/direct_channel/`: avatar, name, role and how the
  conversation works.
- **Xolace:** an empty thread falls back to Stream's generic "No chats here yet…".
- **Suggestion:** a card at the top of history with the Xolacer's face, what they're good
  at listening to, a one-line chat agreement and the help link. Pair it with C8's safety
  tips.
- S–M, med.

### C6. A send button that appears with text

- **Sample:** CW `reply-box/buttons/ReplySendOrMicButton.tsx` cross-fades send in over
  160 ms (opacity plus scale 0.6 → 1).
- **Xolace:** `thread-theme.ts` shows a solid send circle at all times, with no motion and
  no haptic of Xolace's own.
- **Suggestion:** override `SendButton` through `WithComponents`: scale and fade in on
  text, wrapped in `PressScale` with a soft haptic, honouring `reduced`.
- S, med.

### C7. Talk: "Back to now" while live captions run

- **Sample:** RC `RoomView/List/components/NavBottomFAB.tsx` shows a jump-to-latest
  button once you've scrolled away.
- **Xolace:** `talk/thread/use-follow-bottom.ts` stops following on drag and nothing
  brings you back.
- **Suggestion:** a small `GlassButton` pill, "Back to now", when `!following && live`.
- S, med.

### C8. Say when the connection is back

- **Sample:** MM `connection_banner/use_connection_banner.ts` shows "Connection restored"
  for 2 s after an outage.
- **Xolace:** `connection-strip.tsx` explains offline, can't-reach and reconnecting well,
  then just disappears, and VoiceOver hears nothing.
- **Suggestion:** a fourth strip state, about 2 s, announced once, in the voice of
  "Back. Your messages are on their way." It reassures someone who wrote something hard
  while offline.
- S, low–med.

### C9. Incoming messages fade in once per message

- **Sample:** CW `message-item/useMessageEntrance.ts` fades a message in only the first
  time its id is seen, so recycled rows never replay.
- **Xolace:** replies just appear.
- **Suggestion:** a once-per-id rise and fade for the volunteer's new messages only. Skip
  it for history and when `reduced`.
- S–M, low–med.

Peer-chat voice notes (RC `RecordAudio`, SG's recorder) were left out. Chat is text-only
by design (`TEXT_ONLY_CAPABILITIES`). If that changes, use Stream's recorder and require a
review before sending.

## D. Privacy and trust UI

### D1. Screen security without the app lock

- **Sample:**
  - SG Android has screen security as its own setting.
  - `AssistantScreenSecurityObserver.kt` listens for an AI assistant (such as Gemini)
    asking for the screen, then turns on `FLAG_SECURE` and explains why in
    `AssistantScreenSecurityBottomSheet.kt`.
- **Xolace:** `lib/root-screen.ts`: "With the lock off, nothing is ever blocked." Without
  the app lock, a vent or a reflection can be captured.
- **Suggestion:**
  - A "Screen security" switch in Privacy & Data, feeding `followLock()`
    (`lib/screen-privacy/screen-privacy.ts`) as a second input.
  - A small Expo module (beside `modules/native-core-haptics`) for the assist-data
    listener, with an explainer sheet in Xolace's voice.
- M, high. It is the clearest gap in "what you share is private."

### D2. Incognito keyboard (Android)

- **Sample:** SG `EditTextExtensions.kt` and `ProvideIncognitoKeyboard.kt` set
  `IME_FLAG_NO_PERSONALIZED_LEARNING`, so the keyboard doesn't learn what's typed.
- **Xolace:** vent, reflect, letter and chat text all go into the keyboard's learned words.
- **Suggestion:** an Expo module with a focus listener that adds the flag. On by default for
  `blocked` screens. iOS has no equivalent; don't fake one by turning off autocorrect.
- S–M, med.

### D3. One "turn it back on" sheet

- **Sample:** SG `NotificationPermissionReminderMegaphone.swift` and
  `PermissionDeniedBottomSheet.kt` explain why access is needed, show numbered steps
  (Settings › app › Notifications) and have one "Open Settings" button.
- **Xolace:** three separate versions: Talk's toast (`talk/use-talk-screen.ts`), Vent's
  screen (`vent/chrome/mic-off.tsx`) and Settings' banner
  (`settings/notifications/blocked`). None shows the steps.
- **Suggestion:** a shared `PermissionBlockedSheet` with the steps as icon rows. On
  Android, open the app's notification page directly
  (`Linking.sendIntent("android.settings.APP_NOTIFICATION_SETTINGS", …)`).
- S, med.

### D4. Safety tips in peer chat

- **Sample:** SG `SafetyTipsBottomSheetDialog.kt`: a swipeable tips sheet on message
  requests.
- **Xolace:** a crisis card and flagging exist. Nothing teaches what's safe in a volunteer
  chat.
- **Suggestion:** a "Safety tips" pill in `thread/header/thread-chrome.tsx` on the first
  chat. Four tips:
  - keep contact details to yourself
  - volunteers never ask for money or to meet up
  - how to flag or leave
  - the crisis link
- S, med.

## E. Moments that show themselves

### E1. One arbiter for things that show themselves

- **Samples:**
  - NV `Duo/Models/TeachingPrompts.swift`, a pure model with its own tests. Nothing extra
    shows in the first session. After that, one thing per return to the foreground: never
    two in a row, never over a sheet, never while typing. Celebrations come last and wait
    for 3 s of stillness (`AchievementInputPause`).
  - SG's megaphone queue (`ExperienceUpgradeManifest.swift`) adds a priority, a snooze that
    grows with each snooze, a grace period after sign-up, and days before a nudge retires
    itself.
- **Xolace:** each host decides on its own: arrivals, the coming-back greeting, What's New,
  the rating ask (whose `planOpen` rules are good), the Telegram and daily-quote offers,
  intro routes. An arrival and the rating ask can land in the same return, and an arrival
  can fire right after typing.
- **Suggestion:**
  - `lib/moments/moments-model.ts` with a pure `mayShow(kind, ctx)` and a small ledger
    every host asks.
  - Keep the feeling-tier gate on top.
  - Add "quiet after input" for Talk and Reflect.
- M, high. Not overwhelming people matters more here than in any sample app.

### E2. What's New that leads somewhere

- **Sample:** NV `Duo/Models/WhatsNewCatalog.swift`. Items can carry an action or a
  setting switch, and there's a collapsed "Earlier updates" section.
- **Xolace:** `lib/release-notes.ts` is `{title, body, icon, tone}`, and the screen has only
  Continue.
- **Suggestion:** an optional `action: {label, href}` per note, and Earlier updates on the
  Settings entry.
- S, med.

### E3. Hints that answer what the person just did

- **Sample:** NV `Duo/Models/Hint.swift`. No tours. A hint shows after something is done
  the hard way, retires once it's done the easy way, has a maximum number of showings, and
  never runs on a timer.
- **Xolace:** no hint system.
- **Suggestion:** candidates are Reflect's stage gestures, pinning a held badge and Vent's
  pinch, routed through E1.
- M, low–med.

## F. Craft and QA

### F1. A preview capture matrix

- **Sample:** NV `AGENTS.md` step 5. Every new screen and state is captured in light,
  dark, German, the largest text size, iPhone SE and iPad. `PreviewCanvas.swift` fakes
  another size with a stand-in fold. Each changelog entry says what was *not* verified.
- **Xolace:** the dev-state registry and argent e2e exist; no scripted matrix.
- **Suggestion:**
  - `scripts/capture-states` that walks dev states across SE, Pro Max, iPad, Duo (argent
    `fold`: closed, half-open, open) and Pixel Fold, in a day and a night theme and at
    the largest text size, into an ignored folder used as PR evidence.
  - A dev-only screen-size override for `useScreen()` and `useStage()`.
- M, high. A1, onboarding item 1 and the whole of [iphone-duo.md](iphone-duo.md) are
  defects of exactly this kind.

### F2. Promote repeated raw values to tokens

- **Sample:** CL `AGENTS.md` ships grep audits for raw values. A value used twice becomes a
  token; a real one-off stays inline with a comment.
- **Xolace:** Biome blocks hex. There are still about 670 `text-[Npx]`, 195 `rounded-[Npx]`
  and 90 arbitrary spacing classes, including in ported folders (`features/you`, `today`,
  `talk`, `components/shared`, `settings-kit`). The most common radii (22, 16, 18 px) are
  missing tokens. Counts are from the reader's grep.
- **Suggestion:** promote the repeats into `global.css` tokens. Add a grit rule or a
  `check:changed` warning for `-[Npx]` in non-legacy folders, with a comment exemption.
- M, med.

### F3. Time-to-interactive per screen

- **Sample:** CL `hooks/use-mark-interactive.ts` fires EAS Observe's `markInteractive`
  once per route, after data and splash.
- **Xolace:** marks only in `launch-cover.tsx`, `reflect.tsx` and `use-moments.ts`.
- **Suggestion:** a kit `useMarkInteractive(ready)` gated on `useLaunchRevealed()` in each
  tab root and in Talk, Vent and Letters, so slowdowns show in EAS Observe.
- S, low–med.

## Dropped (Xolace already matches or beats it)

- **Tabs:** native tabs with minimize-on-scroll.
- **Feedback and motion:** the haptics vocabulary, Liquid Glass buttons and surfaces,
  splash → staggered reveal, `RollDigits`, reduced motion.
- **Purchases:** the paywall's radiogroup plans and its pending and restore paths.
- **States and messages:** `Loading` with spoken can't-reach copy, toasts (announced, held
  under the lock), contextual permission asks.
- **Privacy:** capture blocking and app-switcher blur under the lock, lock-screen
  notification previews.
- **Peer chat:** reactions, quoted replies and haptics (Stream plus `stream-haptics.ts`),
  undo on chat rows.
- **Other:** labels on icon-only buttons (none missing in a scan of 399 pressables), letter
  drafts, the first-days guide (Kindling).
