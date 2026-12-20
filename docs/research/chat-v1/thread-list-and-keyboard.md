# Chat v1: the thread's message list and keyboard

Researched 2026-12-20 for [#1259](https://github.com/xolace-official/xolace/issues/1259)
(map [#1256](https://github.com/xolace-official/xolace/issues/1256)). This is research to
inform a decision, not the decision. Versions go stale fast: re-check them before building.
Nothing here was run on a device. The prototype ticket
([#1271](https://github.com/xolace-official/xolace/issues/1271)) is where the checks below
get done by hand.

Tags: **[V]** checked on a primary source this session (library source, docs in the
library's repo, release notes, issue tracker, Bluesky's code, our lockfile). **[U]**
inferred or not verified.

Bluesky paths are relative to `sample apps/social-app-main/src/`. Xolace paths are
relative to `apps/mobile/src/`.

## Recommendation

1. **List: Legend List, not inverted.** Use `KeyboardAwareLegendList` from
   `@legendapp/list/keyboard`. It is Legend List's own wrapper around keyboard-controller's
   `KeyboardChatScrollView`. Legend List is already installed and drives the Connect chats
   list (`features/connect/list/chats-list.tsx`). It is the only one of the three with
   chat-specific props for every requirement. Bluesky ships a non-inverted FlatList on the
   same React Native and Reanimated we use; keep that as the fallback.
2. **Keyboard: `react-native-keyboard-controller`, the pattern Bluesky ships.**
   - Wrap the thread in `KeyboardGestureArea interpolator="ios"`.
   - Use a `KeyboardChatScrollView`-backed list with `keyboardDismissMode="interactive"`.
   - Put the composer absolutely positioned at the bottom, moved by the keyboard
     (`KeyboardStickyView`-style) and clamped at the bottom safe area.
   - Feed the composer's height back to the list as `extraContentPadding`.

   Upgrade the library from **1.22.7 to 1.25.1** first (see
   [Keyboard](#keyboard-react-native-keyboard-controller)).
3. **Gate it in the prototype.** Build #1271 on this stack and run the
   [acceptance checks](#acceptance-checks-for-the-prototype-1271). Legend List fixes and
   regresses chat behaviour from release to release, so **pin an exact version**, and keep
   Bluesky's FlatList shape as the fallback if a check fails that we can't fix.

Why not the others, in one line each:

- **Inverted FlatList.** The screen reader reads it backwards on Android. The open
  keyboard-controller bugs are mostly in its inverted path.
- **FlashList v2.** It isn't installed and releases slowly (last 2026-10-01). Its
  `startRenderingFromBottom` chat mode has open flicker and slowness bugs, and it has
  no keyboard integration of its own.

## Versions

| Package | Xolace (`bun.lock`) | Latest (2026-12-20) | Expo SDK 58 pins | Bluesky |
|---|---|---|---|---|
| `react-native` | 0.88.2 | — | — | 0.88.1 |
| `expo` | 58.1.3 | — | — | 58.0.23 |
| `react` | 19.3.0 | — | — | 19.3.0 |
| `react-native-reanimated` | 4.7.1 | — | 4.7.1 | 4.7.1 |
| `react-native-worklets` | 0.13.0 | — | — | 0.13.0 |
| `react-native-gesture-handler` | ~3.3.0 | — | ~3.3.0 | ~3.3.0 |
| `react-native-keyboard-controller` | **1.22.7** | **1.25.1** (2026-12-12) | 1.22.7 | 1.25.0 |
| `@legendapp/list` | 3.6.0 (range `^3.3.9`) | **3.10.0** (2026-12-18); 4.0.0-next.5 pre-release | not pinned | not used |
| `@shopify/flash-list` | not installed | 2.3.3 (2026-10-01) | ~2.3.2 | not used |

Sources: `apps/mobile/package.json` and `bun.lock` [V]. Latest versions come from each
repo's GitHub releases [V]. The Expo 58 pins are from
`expo@58.1.3/bundledNativeModules.json` [V]. Bluesky's are from its `package.json` [V].

- `@shopify/flash-list` shows up in our lockfile only as an optional peer of
  `stream-chat-react-native-core` and `react-native-collapsible-tab` [V].
- New Architecture is the only architecture on RN 0.88; everything below assumes Fabric.
- React Compiler is on (`experiments.reactCompiler: true`, `apps/mobile/app.config.ts`) [V].
- ProMotion: the generated `ios/XolaceDev/Info.plist` already sets
  `CADisableMinimumFrameDurationOnPhone` to true, so Reanimated can run at 120 Hz [V]. It
  isn't set in `app.config.ts`, so it comes from Expo's template [U]. Bluesky sets it
  explicitly (`app.config.js:92`) [V].

## What Xolace has today

- **Stream thread** (`features/connect/thread/messages/thread-messages.tsx`): Stream's
  `MessageList` inside Stream's `KeyboardCompatibleView`. The header offset is measured by
  hand because Stream's view under-shoots by the header height [V]. All of this goes with
  Stream.
- **Talk thread** (`features/talk/thread/talk-thread.tsx`): a plain
  `KeyboardChatScrollView` with `keyboardLiftBehavior="whenAtEnd"` and interactive dismiss.
  It maps every turn, with no list virtualization [V]. That makes it the team's working
  example of the keyboard half on our exact versions.
- **Keyboard kit** (`lib/keyboard/`): `useKeyboardLift` / `useLiftStyle` move a bar by
  `useReanimatedKeyboardAnimation`'s height and clamp it at a rest value from the bottom
  inset [V]. That clamp is what Bluesky had to vendor `KeyboardStickyView` for (below), so
  the composer can use the kit.
- **`KeyboardProvider`** is already mounted at the root (`providers/root-provider.tsx`) [V].
- **Legend List** is already used on five screens, including the chats list as
  `AnimatedLegendList` from `@legendapp/list/reanimated` [V].

## What Bluesky does (the structural model)

Bluesky's DM thread is a **non-inverted** Reanimated `FlatList` (`Animated.FlatList`,
`view/com/util/Views.tsx:20`). Its scroll component is a `KeyboardChatScrollView`, all
inside a `KeyboardGestureArea`. Code: `screens/Messages/components/MessagesList.tsx` [V].

- **Why not inverted:** "`inverted` messes up the accessibility - the accessibility is
  *also* inverted on android and web" (social-app PR #3832, 2024) [V].
- **Why `KeyboardChatScrollView`:** "we can significantly simplify our code and make it way
  smoother, including interactive keyboard dismissal on both platforms" (PR #10059,
  2026-04) [V].
- **List props** (`MessagesList.tsx:806-865`) [V]:
  - `maintainVisibleContentPosition={{minIndexForVisible: 0}}`, so prepending history
    doesn't jump;
  - `onStartReached` loads older history;
  - `keyboardDismissMode="interactive"`, `contentInset={{top: transparentHeaderHeight}}`
    for the glass header;
  - **`disableVirtualization={true}`** and `removeClippedSubviews={false}`. Every loaded
    message stays mounted, which Bluesky can afford because history loads a page at a
    time, but it doesn't scale to a long loaded history [U].
- **Scroll component** (`ChatScrollComponent`, `MessagesList.tsx:954-993`) [V]:
  - `KeyboardChatScrollView` with `keyboardLiftBehavior="always"`;
  - `extraContentPadding` set to the composer height plus a bottom offset;
  - `automaticallyAdjustContentInsets={false}`.
- **Gesture area** (`MessagesList.tsx:796-802`):
  `KeyboardGestureArea interpolator="ios" offset={Math.round(inputHeightJS)}` [V].
  - The `Math.round` worked around keyboard-controller issue #1419: a fractional offset
    threw the sticky view on overscroll. It was fixed upstream in 1.22.9 [V].
  - `textInputNativeID` is commented out as "slightly too buggy unfortunately" [V]. The
    docs say iOS needs it for `offset` to apply [V].
- **Composer** sits in a vendored `KeyboardStickyView`
  (`screens/Messages/components/vendor/KeyboardStickyView.tsx`) [V]:
  - It adds `minimumOffset` so the composer never drops below the bottom safe area.
    Upstream's `KeyboardStickyView` still has only `enabled` and `offset` [V].
  - On iOS 26 the composer is a `GlassContainer`/`GlassView` with a `ScrollEdgeEffect`;
    older systems get a gradient (`MessageComposer.tsx:404-460`) [V].
  - Android quirk: interactive dismiss "sometimes doesn't blur the input", so a
    `useKeyboardHandler` `onEnd` at progress 0 blurs it (`MessageComposer.tsx:131-143`) [V].
- **Scrolling hacks they carry** [V]:
  - The list is hidden (opacity 0) until the first scroll to the bottom, because a
    non-inverted list starts at the top.
  - It scrolls to a large fixed offset (1e7) instead of `scrollToEnd`, because
    `scrollToEnd` is unaware of the keyboard lift. They use 1e7 rather than
    `MAX_SAFE_INTEGER` because Android's `View.scrollTo` takes an int32.
  - "At bottom" means within 100 px, and auto-scroll happens only there.
  - The new-messages pill appears when a large batch arrives after backgrounding.
  - Open PR #12302 replaces a 200 ms per-frame "send scroll burst" with:
    - stable keys (a confirmed message keeps its pending key, so the row never remounts);
    - one animated scroll after the pending row lays out;
    - "the finger wins" over programmatic scrolls.
- **Jump to quote** (`scrollToMessage`, `MessagesList.tsx:720-737`) [V]:
  - It is `scrollToIndex({viewPosition: 0.3})`, and only for messages already loaded;
    "we don't fetch history to find unloaded messages".
  - The empty `onScrollToIndexFailed` is there only because FlatList requires one.
- **Keyboard-controller version history** [V]:
  - Bluesky carried patches on 1.21.x: an Android crash in the deferred `scrollTo` (PRs
    #10673, #11096) and a Reanimated 4.7 worklet crash. They dropped them on 1.22.7
    (PR #11947).
  - They moved to **1.25.0** (PR #12616) for `onSync` in `useKeyboardHandler`. It fixed
    "the composer footer staying behind the keyboard on Android".
- **React Native patches** that touch a chat screen (`patches/react-native/`) [V]:
  - `text-input-reveal-caret.patch`: on iOS New Arch, a multiline input that grows
    doesn't scroll its caret into view (react/react-native#58517, **still open**).
  - `scrollview-recycle-reset-indicator-insets.patch`: a recycled ScrollView keeps a
    keyboard-sized scroll-indicator inset on iOS (react/react-native#60835).

## The three list options

Requirements from the ticket: start at the bottom, prepend older history without a
jump, keep position when new messages arrive, variable heights, scroll to a message for
jump-to-quote, and 120 fps.

| Need | Legend List 3.x (non-inverted) | FlashList v2 (non-inverted) | FlatList (inverted) |
|---|---|---|---|
| Start at the bottom | `initialScrollAtEnd` + `alignItemsAtEnd` (short chats sit at the bottom) [V] | `maintainVisibleContentPosition.startRenderingFromBottom` [V] | Free: index 0 is the bottom |
| Prepend history without a jump | `maintainVisibleContentPosition={{ data: true }}`, or `{ anchor: "end", data: true }` (3.10.0) [V]; `onStartReached` [V] | MVCP on by default; `onStartReached` [V] | Older history is appended at the far end, so it never shifts what's visible |
| Follow new messages only at the end | `maintainScrollAtEnd` with `on.dataAppend` (follows appends only) and a threshold; `isNearEnd` shared value for a pill [V] | `autoscrollToBottomThreshold` [V] | Native MVCP `autoscrollToTopThreshold` |
| Variable heights | Measured; uses an `estimatedItemSize` average until measured [V] | Measured; no estimates needed [V] | Measured; `scrollToIndex` needs `getItemLayout` or fails for unmeasured rows |
| Jump to quote | `scrollToIndex` / `scrollToKey` (3.7.0) with `viewPosition` and `viewPositionFallback` for tall rows (3.6.0) [V] | `scrollToIndex` ("much more precise" in v2) [V] | `scrollToIndex` + `onScrollToIndexFailed` retry dance |
| Keyboard | First-party `KeyboardAwareLegendList` built on `KeyboardChatScrollView`; needs keyboard-controller ≥ 1.21.7 [V] | `renderScrollComponent={ChatScrollView}` [V] | `renderScrollComponent` + `inverted` on the scroll view [V] |
| Switch conversation without remounting | `dataKey` (3.3.0) [V] | — | — |
| Screen reader order | Natural | Natural | Reversed on Android TalkBack (Bluesky #3832, FlashList #2381) [V] |
| In our app today | Installed, used on five screens | Not installed | RN built-in |

### Legend List

- **For:**
  - The README pitches "Chat UIs without inverted" [V].
  - Its own chat example (`example/screens/examples/ChatExample.tsx`) is our target
    almost line for line [V]:
    - `KeyboardAwareLegendList` inside `KeyboardGestureArea interpolator="ios"`;
    - a `KeyboardStickyView` composer;
    - `alignItemsAtEnd`, `initialScrollAtEnd`, `maintainScrollAtEnd`,
      `maintainVisibleContentPosition`, `recycleItems`;
    - an `isNearEnd` shared value for a scroll-to-end button.
  - It virtualizes and recycles, so a long loaded history stays cheap. That's the "scale
    designed in" point on the map.
  - Frequent releases: 3.6.0 (2026-09-29) to 3.10.0 (2026-12-18), mostly chat fixes (`CHANGELOG.md`) [V].
- **Against (open issues on 2026-12-20)** [V]:
  - #661: a 3.9.2 regression. `alignItemsAtEnd` + `maintainScrollAtEnd` anchors on the last
    row even when scrolled up, so an image loading in view pushes the text being read.
  - #635: 3.6.0 to 3.9.0 made every visible row re-render while dragging a chat list with
    `onStartReached` + `recycleItems`.
  - #566: iOS/Fabric MVCP fails on prepend. Reported on RN 0.73; "does not reproduce" on
    0.81.
  - #565: blank after a fast scroll. Same report: RN 0.73, not 0.81.
  - #656: Android, a chat stays blank when the scroll ref is null at the first
    `initialScrollAtEnd`.
  - `KeyboardAwareLegendList` issues:
    - #622: a keyboard opening during initial placement leaves the list a keyboard
      height short;
    - #599: a short `alignItemsAtEnd` list doubles the lift;
    - #615.
  - #593: a team running a chat timeline on 3.7.1 / RN 0.86 carries **eight patches**. One
    of them proposes a per-item size estimate (`getEstimatedItemSize`), because one
    average misplaces messages that range from one line to several screens.
  - #482: iOS 26 glass inside list rows didn't render. It was traced to an `opacity: 0`
    ancestor and fixed in `expo-glass-effect` 58.0.2 (expo/expo#48994). We're on 58.0.6
    [V], so it should be fixed for us [U]. This matters only if bubbles themselves are
    glass.
  - #570: `refScrollView` typing clashes with RN 0.88's strict API (types only).
- **What to do about it:**
  - Pin an exact version; the range `^3.3.9` floats today.
  - Start with `recycleItems={false}`: bubbles hold gesture state (swipe-to-reply), and
    #635 and #593 both point that way [U].
  - Read the CHANGELOG before every bump.
  - The prototype's checks are the regression test.

### FlashList v2

- **For:**
  - v2 drops size estimates entirely [V].
  - It keeps MVCP on by default and has "Chat apps without inverted" mode
    (`documentation/docs/v2-changes.md`) [V].
  - Expo 58 pins it (`~2.3.2`) [V].
- **Against (open issues)** [V]:
  - #2070: flicker with `startRenderingFromBottom`.
  - #1998: initial render "glitchy and slow" on Android with `startRenderingFromBottom`.
  - #1915: scrolling "WAY slower" with it.
  - #2018: chat MVCP jump.
  - #2052: jitter scrolling up through variable-height rows after a prepend.
  - #2543: appending to a short list jumps.
  - #1903 and #1666: autoscroll-to-bottom loses the bottom when rows change size.
  - #2559: autoscroll undoes `scrollToIndex` near the bottom.
  - #2540: `FlashListProps` imports `ViewabilityConfig`, which RN 0.87+ removed (types).
- **No keyboard integration** beyond `renderScrollComponent`.
- **Slower releases:** four in 2026, the last on 2026-10-01 [V].
- **Not in the app,** so adopting it adds a dependency that the Legend List already
  covers.

### Inverted FlatList

- **For:**
  - It's the classic chat trick: start at the bottom and prepend older messages with no
    extra machinery.
  - The keyboard-controller docs use it in their complete example [V].
- **Against:**
  - Screen-reader order is reversed on Android (Bluesky #3832; the same for FlashList's
    inverted, #2381) [V]. Xolace's chat is a support space; VoiceOver and TalkBack users
    matter.
  - The open Android bugs in `KeyboardChatScrollView` cluster on the inverted path [V]:
    - #1861: closing the keyboard leaves the list scrolled up by the keyboard height;
    - #1863: Android 15+ predictive-back hide jumps;
    - #1815: loses the lift when content resizes;
    - 1.23.0 fixed one more ("inverted `KeyboardChatScrollView` can not be scrolled at the
      beginning").
  - The docs say to raise `drawDistance` for inverted virtualized lists to avoid flashing
    during keyboard animation [V].
  - Rotation-based inversion on Android puts the scrollbar on the left (FlashList docs,
    #2524) [V].
  - Animations run upside down unless counter-flipped. Legend List's README cites this as
    the reason to avoid inversion [V].
  - The old Android slowdown with long text in inverted lists (react-native#30034) was
    closed in 2024, said fixed in 0.72.4 [V]; it's not a reason either way now.
  - iMessage is not inverted: its scroll indicator, screen-reader order and translucent
    keyboard all behave like a normal scroll view [U].

## Keyboard: react-native-keyboard-controller

### Upgrade 1.22.7 → 1.25.1

Expo 58 pins 1.22.7 [V]. Moving past it means adding the package to
`expo.install.exclude` in `apps/mobile/package.json`, as `expo-router` already is. It is
a native change, so it needs a new dev build. What lands between the two (release notes)
[V]:

- **1.22.8:**
  - "animated `extraContentPadding` scrolls only a fraction of the requested distance";
  - `KeyboardGestureArea` registry cleanup on Fabric;
  - the Android keyboard handler kept across renders in `KeyboardChatScrollView`.
- **1.22.9:**
  - fractional `KeyboardGestureArea` `offset` fixed (#1419, the Bluesky hack);
  - `viewPositionInWindow` measurements on Fabric;
  - `KeyboardChatScrollView` shift bookkeeping across `freeze`.
- **1.23.0:** caret and selection geometry fixes on iOS; inverted
  `KeyboardChatScrollView` scroll-at-start fix.
- **1.23.1:** Android chat presses with content insets; zero-height (floating) Android
  keyboards report progress 0.
- **1.24.0:** SwiftPM support; Android view managers created on demand.
- **1.25.0:** `onSync` in `useKeyboardHandler`. Bluesky upgraded for this: the
  "composer footer staying behind the keyboard on Android" (social-app #12616).
- **1.25.1:**
  - "Significantly improved interactive keyboard behavior on iOS";
  - "use dismiss padding for `KeyboardGestureArea` offset on iOS 26+";
  - "animate views when an interactive keyboard dismissal is cancelled";
  - Android: "keep control of the keyboard when reversing a fling".

### The pattern

From the library's guide (`docs/docs/guides/building-chat-app.mdx`, since 1.21.0) and
Bluesky's `MessagesList.tsx` [V]:

```
KeyboardProvider (root, already there)
└─ KeyboardGestureArea interpolator="ios" offset={round(composerHeight)} textInputNativeID="chat-composer"
   ├─ KeyboardAwareLegendList  (KeyboardChatScrollView underneath)
   │    keyboardDismissMode="interactive"
   │    keyboardLiftBehavior="always"
   │    keyboardOffset / offset = bottom inset (minus the composer's own gap)
   │    extraContentPadding = composer height (shared value, from onLayout)
   │    contentInset top = glass header height
   └─ composer: absolute at the bottom, translateY from the keyboard, clamped at the safe area
        (useKeyboardLift / useLiftStyle from lib/keyboard, or Bluesky's vendored minimumOffset)
        TextInput nativeID="chat-composer" multiline
```

- **`keyboardLiftBehavior`.**
  - The values are `always` (Telegram, WhatsApp, Bluesky), `whenAtEnd` (ChatGPT; our Talk
    thread), `persistent` (Claude) and `never` (Perplexity), per the guide's table [V].
  - For iMessage, `always` is the likely match, but check it by hand on an iPhone in
    #1271 [U].
- **Interactive dismiss.** `KeyboardGestureArea` works on iOS and on Android 11+; it
  renders a fragment below Android 11 [V].
  - On iOS, `offset` applies only with `textInputNativeID` matching the composer's
    `nativeID` [V]. Bluesky disabled it as "too buggy" before 1.25.1's interactive fixes
    [V]. Try it again on 1.25.1.
  - On Android, blur the input when a dismiss ends at progress 0, as Bluesky does [V].
- **Content behind the keyboard.** `KeyboardChatScrollView` keeps the scroll view's frame
  fixed and moves content with insets, so messages show through iOS's translucent
  keyboard the way iMessage's do [V]. `KeyboardEffects` can make the keyboard opaque
  instead [V]; iMessage keeps it translucent [U].
- **Growing composer.** Pass the composer height as `extraContentPadding` (a shared
  value) [V].
  - On iOS, also check that the caret stays in view as the input grows past its max
    height: react/react-native#58517 is open, and Bluesky patches React Native for it [V].
- **Custom input views later** (emoji, voice): use `freeze` (boolean or shared value) so
  the list holds still while the keyboard swaps out [V].
- **`scrollToEnd` with the keyboard open.** FlatList's `scrollToEnd` lands short [V].
  - With Legend List, use its `scrollToEnd`; the 3.7.0 notes say "scrolling to the end
    while closing the keyboard moves smoothly in one motion" [V].
  - With FlatList, call it on the `KeyboardChatScrollView` ref, or use Bluesky's 1e7
    offset.

### Known issues on our versions

**Reanimated flags** (Reanimated docs, feature flags) [V]:

- `USE_COMMIT_HOOK_ONLY_FOR_REACT_COMMITS` is needed for `KeyboardChatScrollView` on
  Android/Fabric. It is on by default from Reanimated 4.3.0, and we have 4.7.1, so
  nothing to do.
- **"Missing animations on iOS (new arch only)":** a React state update just before a
  keyboard event (in `onFocus`, or on `keyboardWillShow`) can skip the sticky view's and
  the list's animation [V].
  - The library points at `DISABLE_COMMIT_PAUSING_MECHANISM`. Reanimated says that flag
    is only safe with React Native's `preventShadowTreeCommitExhaustion`, which needs
    React Native built from source [V].
  - So the practical rule is: **don't set React state in the composer's `onFocus` or on
    keyboard-show**. Drive that UI from shared values (`useKeyboardHandler`,
    `useReanimatedKeyboardAnimation`).
- **We set `IOS_SYNCHRONOUSLY_UPDATE_UI_PROPS` and `ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS`**
  (`apps/mobile/package.json`) [V].
  - With them, transforms skip the shadow tree, and "changes are not respected by the
    touch gesture system of Fabric renderer". A `Pressable` inside a moved view may fire
    `onPressIn` but drop `onPress` [V].
  - The composer is moved by `translateY`, and `PressScale` is a React Native `Pressable`
    [V]. Test the send button after the keyboard moves it on both platforms. If it
    misses, use a gesture-handler button [U].

**Open `KeyboardChatScrollView` issues that touch a non-inverted chat** [V]:

- #1866: Android, an animated `extraContentPadding` leaves the list short of the end
  (filed on 1.25.1 and an Expo 58 app). The workaround is to set the padding without
  animating it [U].
- #1876: Android, resizing the open keyboard lifts the list by the whole height again.
- #1760 and #1626: iOS, lands a keyboard height short after background/foreground.
- #1700: an animated reply-preview collapse interrupts `scrollToEnd` after a send. That
  is our quote-reply composer.
- #1701: animating `extraContentPadding` interferes with an active drag on iOS.
- #1833 and #1631: iOS 26 interactive-dismiss edge cases.

**React Compiler.**

- No open React Compiler issues in any of the three libraries [V]. Legend List's React 19
  setState-during-render crash (#502) is closed [V].
- One trap from Bluesky [V]: hand-written `useCallback`/`useMemo` in the list component
  made the compiler skip the whole component (`PreserveManualMemo`), so they went back to
  plain functions (PR #12302). The keyboard-controller docs say to wrap
  `renderScrollComponent` in `useCallback` for a stable identity [V]. Under the compiler,
  write it plainly and let the compiler memoize it. `KeyboardAwareLegendList` takes this
  off our hands, since it owns its scroll component.

## Things the list needs from the send path

These belong to other tickets, but the list depends on them:

- **Stable row keys across optimistic send → server confirmation.** A client-generated
  id the server keeps, so a confirmed message doesn't remount and replay its entrance
  (Bluesky PR #12302) [V].
- **History loaded a page at a time from the newest end.** Legend List's `onStartReached`
  and MVCP then handle the prepend.
- **Jump-to-quote** for a message that isn't loaded: Bluesky does nothing [V]. Either
  page back until it's in, then `scrollToKey`, or show the quote's own "not loaded" state.
  That's a product call for #1271.

## Acceptance checks for the prototype (#1271)

Run each on an iPhone with ProMotion (iOS 26) and a mid-range Android (11+), in a
release build:

1. Opens at the newest message with no visible jump or flash, in a short chat (bubbles
   sit at the bottom) and a long one.
2. Scrolling up loads older history with the visible message held still, including when
   older rows are much taller than the estimate.
3. A new incoming message follows only when you're at the end; otherwise a pill appears.
   Your own send always takes you to it, in one motion.
4. Tap a quote: the list scrolls to the original and it highlights, including a long
   original taller than the screen.
5. The keyboard opens with the list lifted and the last message just above the composer.
   Dragging the list down drags the keyboard (iOS and Android 11+). Cancelling the drag
   springs it back. The composer never drops below the safe area.
6. The composer grows to its max lines and the list keeps the last message clear. The
   caret stays visible on iOS. Sending collapses it with no gap or overlap.
7. Background the app with the keyboard open, come back, and nothing is short by a
   keyboard height (#1760, #1626).
8. The send button works after the keyboard moves the composer (the sync-UI-props flags).
9. Scrolling and keyboard motion hold 120 fps on ProMotion. Check with the
   `argent-react-native-profiler` skill; no row re-renders while dragging (#635).
10. VoiceOver and TalkBack read messages oldest to newest.

If 1–5 can't be made to pass on Legend List, rebuild the list as Bluesky's non-inverted
FlatList: `disableVirtualization`, `maintainVisibleContentPosition={{minIndexForVisible: 0}}`
and `KeyboardChatScrollView` as `renderScrollComponent`. Bluesky ships that today on RN
0.88.1, Reanimated 4.7.1 and keyboard-controller 1.25.0 [V].

## Sources

- Bluesky social-app (local copy):
  - `src/screens/Messages/components/MessagesList.tsx`, `MessageComposer.tsx`,
    `messageComposerLayout.ts`, `vendor/KeyboardStickyView.tsx`;
  - `src/view/com/util/Views.tsx`;
  - `patches/react-native/*.patch.md`;
  - PRs [#3832](https://github.com/bluesky-social/social-app/pull/3832),
    [#10059](https://github.com/bluesky-social/social-app/pull/10059),
    [#10673](https://github.com/bluesky-social/social-app/pull/10673),
    [#11947](https://github.com/bluesky-social/social-app/pull/11947),
    [#12302](https://github.com/bluesky-social/social-app/pull/12302),
    [#12616](https://github.com/bluesky-social/social-app/pull/12616).
- react-native-keyboard-controller:
  - [releases 1.22.8–1.25.1](https://github.com/kirillzyusko/react-native-keyboard-controller/releases);
  - docs in the repo: `docs/docs/guides/building-chat-app.mdx`,
    `docs/docs/api/components/keyboard-chat-scroll-view.mdx` (including Troubleshooting),
    `docs/docs/api/views/keyboard-gesture-area.mdx`,
    `docs/docs/api/components/keyboard-sticky-view/index.mdx`,
    `docs/docs/guides/compatibility.md`;
  - issues #1419, #1760, #1626, #1700, #1701, #1815, #1833, #1861, #1863, #1866, #1876.
- Legend List:
  - [`CHANGELOG.md`](https://github.com/LegendApp/legend-list/blob/main/CHANGELOG.md),
    `README.md`;
  - `src/integrations/keyboard.tsx`;
  - `example/screens/examples/ChatExample.tsx`, `chatShared.tsx`;
  - issues #482, #565, #566, #570, #593, #599, #615, #622, #635, #656, #661.
- FlashList:
  - `documentation/docs/v2-changes.md`, `fundamentals/usage.md`, `known-issues.md`;
  - [releases](https://github.com/Shopify/flash-list/releases);
  - issues #1666, #1903, #1915, #1998, #2018, #2052, #2070, #2381, #2524, #2540, #2543,
    #2559.
- React Native: [#58517](https://github.com/react/react-native/issues/58517),
  [#30034](https://github.com/react/react-native/issues/30034).
- [Reanimated feature flags](https://docs.swmansion.com/react-native-reanimated/docs/guides/feature-flags/).
- Expo:
  - `expo@58.1.3/bundledNativeModules.json`;
  - `expo-glass-effect` CHANGELOG 58.0.2
    ([expo/expo#48994](https://github.com/expo/expo/pull/48994)).
- Xolace:
  - `apps/mobile/package.json`, `bun.lock`, `apps/mobile/app.config.ts`;
  - `features/talk/thread/talk-thread.tsx`;
  - `features/connect/thread/messages/thread-messages.tsx`;
  - `features/connect/list/chats-list.tsx`;
  - `lib/keyboard/use-keyboard-lift.ts`, `providers/root-provider.tsx`.
