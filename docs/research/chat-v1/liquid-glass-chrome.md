# Liquid glass chat chrome on iOS 26 in Expo

Researched 2026-12-20 for [#1260](https://github.com/xolace-official/xolace/issues/1260), on the
[Chat v1 map](https://github.com/xolace-official/xolace/issues/1256). Findings and a
recommendation, not a decision. The list library and keyboard plumbing in depth belong to
[#1259](https://github.com/xolace-official/xolace/issues/1259); the feel prototype to
[#1271](https://github.com/xolace-official/xolace/issues/1271).

**The question.** How do we build the thread's composer and header with iOS 26 Liquid Glass in
this Expo app (`expo-glass-effect`, `@expo/ui`, Expo Router's native header and toolbar), how
does a glass composer sit over a scrolling message list with the keyboard up, and what is the
fallback on iOS < 26 and Android?

**Versions read** (from `apps/mobile/package.json` and the installed sources):
Expo SDK 58 (`expo` ~58.1.3), `expo-glass-effect` 58.0.6, `@expo/ui` 58.1.2, `expo-router`
58.0.35, `react-native-screens` 4.31.0, `react-native-keyboard-controller` 1.22.7,
`expo-blur` ~58.0.6, React Native 0.88.2.

Source tags: **[R]** this repo, **[L]** library source in `node_modules`, **[A]** Apple
documentation or WWDC, **[BS]** Bluesky (`sample apps/social-app-main`), **[SG]** Signal iOS
(`sample apps/Signal-iOS-main`), **[EX]** `sample apps/expo-ui-examples-main`, **[O]** observed
on device, not documented anywhere (verify before relying on it).

## Recommendation

1. **Header: keep the native Expo Router stack header.** It is already Liquid Glass on iOS 26:
   `headerTransparent`, `scrollEdgeEffects: { top: "soft" }`, a glass back button and
   `Stack.Toolbar` items (`lib/header-options.ts`, `thread/header/thread-chrome.tsx`) [R]. Two
   changes: let the message list run *under* the header (today `BodyFrame` pads it below, so
   nothing ever scrolls beneath the glass and the soft edge never shows), and consider putting
   the identity on a glass capsule the way Signal does instead of `hidesSharedBackground`.
2. **Composer: a React Native view built from `expo-glass-effect`**, not SwiftUI. A
   `GlassContainer` holding a `GlassView` capsule (the field) and a round glass button (attach or
   send), absolutely positioned over the list, moved by `react-native-keyboard-controller`
   (`KeyboardStickyView` + `KeyboardChatScrollView` with `extraContentPadding`, inside a
   `KeyboardGestureArea`). This is exactly Bluesky's shipped DM screen [BS] and the shape of
   Signal's native one [SG].
3. **Blur under the composer: the system scroll edge effect**, registered with
   `UIScrollEdgeElementContainerInteraction` (`edge = .bottom`). Nothing in our stack exposes it
   today; it needs a small native module, either Bluesky's MIT
   `@bsky.app/expo-scroll-edge-effect` or ~100 lines of Swift in `apps/mobile/modules/`. Until
   then a masked gradient like the repo's `BandBlur` is a fair stand-in.
4. **`@expo/ui` stays where the repo already uses it**: the attach menu, sheets, pickers. A
   SwiftUI `Host` composer can't share the keyboard timeline with an RN list, and `@expo/ui` has
   no keyboard-accessory API [EX].
5. **Fallbacks.** iOS < 26 and Reduce Transparency: the same layout on a system blur
   (`expo-blur`, a "chrome"/"material" tint) or an opaque surface, the way Signal does it [SG].
   Android: opaque Material surfaces, no blur, native header already opaque [R].
6. **No glass on message bubbles, the crisis card or the connection strip.** Apple: "Don't use
   Liquid Glass in the content layer" [A].

The rest of this file is the evidence.

## What the repo already has

Glass is well established in `apps/mobile`; the thread just doesn't use it yet.

| Piece | File | What it does |
|---|---|---|
| `GlassSurface` | `src/components/shared/glass-surface.tsx` | `GlassView` (`regular`, app colour scheme, optional tint and `isInteractive`); fallback is an 80 % opaque `surface` fill, no blur. Adds a 25 % `surface` background under the glass |
| `GlassButton` | `src/components/shared/glass-button.tsx` | Tinted interactive capsule on iOS 26; solid `PressScale` elsewhere. Glass "answers a press itself", so it skips the scale |
| `GlassGroup` | `src/components/shared/glass-group.tsx` | Interactive glass pill grouping icon buttons; `bg-glass` fallback |
| `BandBlur` | `src/components/shared/band-blur.tsx` | Masked `BlurView` plus a page-colour gradient: a hand-made soft edge (Talk's top fade). iOS blur only; Android gets the gradient |
| Header options | `src/lib/header-options.ts` (`useHeaderOptions`) | iOS: `headerTransparent`, `headerBlurEffect` only when glass is missing, `scrollEdgeEffects: { top: "soft" }` on iOS 26. Android: opaque `background` header |
| Thread header | `src/features/connect/thread/header/thread-chrome.tsx`, `parts/header-identity.tsx` | `Stack.Toolbar placement="left"` with a `Stack.Toolbar.View hidesSharedBackground` holding avatar, name, activity; `placement="right"` with a `separateBackground` help button and a `Stack.Toolbar.Menu` |
| Thread body | `src/features/connect/parts/chat-frame.tsx` (`BodyFrame`) | On iOS 26 pads the body by `useHeaderHeight()`, so the Stream list starts **below** the glass header |
| Thread list + composer | `src/features/connect/thread/messages/thread-messages.tsx` | Stream's `Channel` / `MessageList` / `MessageComposer` with a measured `keyboardVerticalOffset` workaround. No glass composer |
| Pieces composer | `src/features/pieces/composer/composer-bar.tsx` | A `GlassSurface` composer in a `KeyboardStickyView`, absolutely positioned at the bottom: the closest existing template |
| Talk | `src/features/talk/thread/talk-thread.tsx`, `composer/start-composer.tsx`, `lib/keyboard/use-keyboard-lift.ts` | `KeyboardChatScrollView` (`keyboardDismissMode="interactive"`, `keyboardLiftBehavior="whenAtEnd"`), a `GlassView` composer morph driven by a keyboard-lift shared value, and a `BandBlur` top fade |
| Reduce Transparency | `src/lib/os-reduce-transparency.ts` (`useOSReduceTransparency`) | Live OS flag, already used by the mini player |
| `@expo/ui` | menus (`*-menu.ios.tsx`), `segmented.ios.tsx`, sheets, date picker, widgets | SwiftUI for menus and controls only; no glass surfaces are drawn with it |

`docs/adr/0003-mobile-design-system-and-ease-for-loops.md` makes `src/components/shared/` the one
kit: the composer should be built from `GlassSurface` / `GlassButton` (or extend them), not a new
glass wrapper. `docs/research/ui-polish/polish.md` §C3 already flagged that the thread's
keyboard should move to `KeyboardGestureArea` + `useKeyboardLift`, as Talk does [R].

## Apple's guidance

**Glass is for the control layer, never the content.** From the HIG *Materials* page [A]:

- Liquid Glass "forms a distinct functional layer for controls and navigation elements" that
  "floats above the content layer", and lets "content … scroll and peek through from beneath".
- "Don't use Liquid Glass in the content layer." Use standard materials there. So: bubbles,
  date dividers, the crisis card and the connection strip get no glass.
- "Use Liquid Glass effects sparingly … Limit these effects to the most important functional
  elements." For a thread that means the header items and the composer, nothing else.
- Use the **regular** variant where legibility matters and over text-heavy content; **clear**
  only "over visually rich backgrounds" such as photos, with a 35 % dimming layer if the content
  is bright. A chat composer over text bubbles is the regular variant.
- Glass appearance changes with the user's preferred look and with Reduce Transparency /
  Increase Contrast; system components adapt by themselves, custom ones must be tested.

From *Adopting Liquid Glass* [A]:

- "Optimize for legibility when content scrolls beneath controls. … System bars like toolbars
  adopt this behavior by default. If you use a custom bar … you can register those views to use
  a scroll edge effect" with `UIScrollEdgeElementContainerInteraction` (UIKit) or
  `safeAreaBar` / `scrollEdgeEffectStyle` (SwiftUI). **This is the API a custom composer needs.**
- "Reduce your use of custom backgrounds in controls and navigation elements" — they "might
  overlay or interfere with Liquid Glass or … the scroll edge effect".
- "Avoid overcrowding or layering Liquid Glass elements on top of each other."
- "Combine custom Liquid Glass effects to improve rendering performance" with a glass container.
- iOS search fields slide up with the keyboard: Apple expects bottom controls to ride the
  keyboard.

From WWDC25 session 284, *Build a UIKit app with the new design* [A]:

- "All scroll views underneath navigation or toolbars automatically apply … an edge effect. …
  You can also use it with custom containers of views that overlay an edge of a scroll view":
  create the interaction, set `scrollView` and `edge = .bottom`, add it to the container.
- Use the `.hard` edge style "for denser UIs with a lot of floating elements".
- `UIGlassContainerEffect` merges nearby glass shapes "like small droplets of water" and
  "enforces a uniform adaptation" so neighbouring glass looks consistent.
- `isInteractive = true` gives custom glass the system's press "scales and bounces".

`UIScrollEdgeElementContainerInteraction`'s own reference: add it "to a container view of views
that overlay the edge of a scroll view. Any descendants … such as labels, images, glass views,
and controls" shape the effect [A].

**iOS 27 note.** Apps built with the iOS 27 SDK can no longer opt out with
`UIDesignRequiresCompatibility`; `expo-glass-effect` 58.0.0 reports `isLiquidGlassAvailable`
as `true` for them [L]. Xolace doesn't set the key (`app.config.ts`) [R], so nothing changes.

## How iMessage, Signal and Bluesky lay it out

### iMessage on iOS 26 [O]

Observed on device; Apple documents none of this layout, so re-check against a current build:

- **Header**: a glass back button on the left, the contact's avatar centred with the name on a
  small glass capsule beneath it, a glass FaceTime button on the right. Messages scroll under it
  behind a soft top edge blur. (Third-party reviews confirm the old solid grey bar became
  "frosted glass" with "a Liquid Glass bubble around the title", and MacStories names Messages as
  an app showing the new scroll edge effect.)
- **Composer**: a separate round glass `+` button at the leading edge and a glass capsule field
  ("iMessage") with the mic glyph inside its trailing end; the send arrow replaces the mic once
  text is typed. Both float over the conversation with a soft bottom edge blur, no bar
  background.
- **Keyboard**: the composer rides the top of the keyboard, the list keeps its newest message in
  view, and dragging the list down dismisses the keyboard interactively with the composer
  tracking the finger.
- iOS 26 adds custom conversation backgrounds [A, Apple Newsroom], which is why the chrome can
  carry no opaque bar: the glass has to read over a photo as well as over bubbles.

### Signal iOS [SG], native UIKit

- **Composer**: a `UIVisualEffectView(effect: UIGlassContainerEffect())` holding glass pieces
  with `UIGlassEffect(style: .regular)`, a background tint, and `isInteractive` on the field
  (`Signal/ConversationView/ConversationInputToolbar.swift` ~L199-205, L518-547, L780).
- **Bottom edge**: `UIScrollEdgeElementContainerInteraction` with `edge = .bottom` on the
  collection view, attached to the input toolbar ("Obscures content underneath bottom bar to
  improve legibility": `ConversationViewController+BottomBar.swift` L365-371).
- **Header**: the title view is a 44 pt interactive glass capsule (40 pt avatar, name, subtitle)
  in the navigation bar, plus a tiny hidden glass view used to track whether the glass went
  light or dark so the labels follow it (`ConversationHeaderView.swift` L64-65, L109-127,
  L146-155).
- **Fallbacks**: before iOS 26 the toolbar sits on a blur (`UIBlurEffect(.systemMaterial)` for
  panels), or an opaque background when Reduce Transparency is on (L548-560, L2299-2303). On
  iOS 26 with Reduce Transparency on a phone without a bottom safe area, the edge effect "ends up
  too tall and cuts off content", so Signal adds its own opaque background (L227-235).
- iOS 26 regressions worked around: `keyboardLayoutGuide` reporting 34 pt on first access
  (L166-171); glass that can't be "dematerialised" by setting `effect = nil` on 26.0, fixed in
  26.1 (L2299-2302).

### Bluesky [BS], React Native + Expo (the structural model)

The DM screen is the pattern to copy: an RN composer of `expo-glass-effect` views over an RN
list, with the keyboard owned by `react-native-keyboard-controller`.

- `src/components/GlassView.tsx`: one wrapper, `IS_GLASS_AVAILABLE = isLiquidGlassAvailable()
  && isGlassEffectAPIAvailable()`, a `fallbackStyle` prop, and `colorScheme` from the app theme.
  Its comment: setting opacity to 0 on a GlassView "or any of its parent views causes the glass
  effect to not render at all", so fades start from 0.05 (`MessagesList.tsx` L189-195).
- `src/screens/Messages/Conversation.tsx` L93, L272-304: a custom JS header wrapped in
  `<ScrollEdgeEffect edge="top">`, and `transparentHeaderHeight` passed to the list, which
  applies it as `contentInset.top` / `scrollIndicatorInsets.top` (`MessagesList.tsx` L863-864).
- `MessagesList.tsx` L796-897: `KeyboardGestureArea interpolator="ios"` wraps a **non-inverted**
  list and an absolutely positioned `KeyboardStickyView` (vendored to clamp at the bottom inset)
  holding the composer. `keyboardDismissMode="interactive"`,
  `maintainVisibleContentPosition={{ minIndexForVisible: 0 }}`.
- `ChatScrollComponent` (L959-993): the list's scroll component is a `KeyboardChatScrollView`
  with `keyboardLiftBehavior="always"`, `extraContentPadding = composer height + offset` (a
  shared value from the composer's `onLayout`), and the scroll-edge ref merged in.
- `MessageComposer.tsx` L249-348: `GlassContainer` (spacing 8) with an interactive glass field
  capsule (`tintColor` contrast_50) and a round glass send button tinted primary (contrast_100
  when disabled). `ComposerContainer` (L365-425) wraps it in `<ScrollEdgeEffect edge="bottom"
  effect="soft">` on Liquid Glass, interpolates horizontal padding with keyboard progress, and
  otherwise draws a page-colour `LinearGradient` plus a strip covering the gap between composer
  and keyboard during the animation (L426-465).
- `messageComposerLayout.ts`: the closed offset is `min(bottomInset, space.lg)` and the list's
  keyboard offset is the remainder, so the composer keeps a gap above the home indicator and the
  list lifts by exactly the right amount.

`@bsky.app/expo-scroll-edge-effect` (MIT, v0.1.11 on npm, `bluesky-social/expo-scroll-edge-effect`)
wraps `UIScrollEdgeElementContainerInteraction` as `ScrollEdgeEffectProvider`,
`useScrollEdgeEffectRef()` and `<ScrollEdgeEffect edge effect>`; a plain `View` on iOS < 26
and Android. Its Swift view resolves the scroll view by React tag, retries up to 30 layouts, and
keeps a clear `UIImageView` as the last subview so the interaction has an element to shape the
effect around.

## The three Expo tools

### `expo-glass-effect` — use it for the composer

- `GlassView` wraps `UIVisualEffectView` + `UIGlassEffect`. Props: `glassEffectStyle`
  (`regular` | `clear` | `none`, or `{ style, animate, animationDuration }` to animate between
  them), `tintColor` (any `ColorValue`), `isInteractive`, `colorScheme` (`auto` | `light` |
  `dark`), plus non-uniform border radii. `GlassContainer` takes `spacing` and merges children
  within it [L: `build/GlassView.types.d.ts`, `GlassContainer.types.d.ts`].
- On Android, web and iOS < 26 `GlassView` is a plain `View` [L: `build/GlassView.js`; Expo docs].
- `isLiquidGlassAvailable()` is a constant: true on iOS 26+ unless the app opts out with
  `UIDesignRequiresCompatibility`; it does **not** reflect Reduce Transparency, so check
  `AccessibilityInfo.isReduceTransparencyEnabled()` separately [L: `isLiquidGlassAvailable.ios.js`].
  `isGlassEffectAPIAvailable()` guards early iOS 26 betas that crash in `UIGlassEffect`'s
  initialiser; Bluesky checks both [L, BS]. The repo checks only the first [R].
- Low-opacity gotcha: "UIKit silently skips the glass effect when the view's opacity is low, and
  never installs it again" (`ios/GlassView.swift`). 58.0.2 and 58.0.5 added a `CADisplayLink`
  that waits until the summed opacity is above 0.02 before installing [L]. A fade-in from 0
  should now work on 58.0.6, but Bluesky still starts at 0.05; do the same and test it.
- Apple asks for one container per group of neighbouring glass shapes; `GlassContainer` is that.

### `@expo/ui` (SwiftUI) — not for the composer

- It has what a SwiftUI composer would need: `glassEffect({ glass: { variant, interactive,
  tint }, shape, cornerRadius })`, `glassEffectId` + `Namespace` for morphing inside
  `GlassEffectContainer`, `scrollEdgeEffectStyle(style, edges)`, and a `TextField` with
  `axis="vertical"`, `lineLimit`, focus and selection refs
  [L: `build/swift-ui/modifiers/index.d.ts`, `GlassEffectContainer`, `TextField`].
- What it lacks: the keyboard. A SwiftUI `Host` avoids the keyboard through SwiftUI's own safe
  area, so the composer would move on SwiftUI's timeline while the RN list moves on
  keyboard-controller's; interactive dismiss (finger-tracked) could not drive both. The
  `expo-ui-examples` rich-text editor states it directly: nothing tracks the keyboard in JS, and
  "`@expo/ui` has no keyboard-toolbar API anyway" [EX: `src/examples/rich-text-editor/index.tsx`].
  There is no `safeAreaBar` modifier to register a SwiftUI bar over an RN scroll view either.
- Keep it for what it does well here: the `+` attachment menu (`Menu` / `ContextMenu`, as the
  repo's `*-menu.ios.tsx` files do), the reaction and report sheets, pickers.
- `expo-ui-examples` is useful for a morphing glass demo (`liquid-glass/glass-playground.tsx`:
  `GlassEffectContainer` + `glassEffectId` orbs that merge as they approach) if v2 wants the `+`
  button to bloom into an attachment tray.

### Expo Router native header and toolbar — use it for the header, not the composer

- `Stack.Toolbar placement="left" | "right"` puts `Button`, `Menu`, `MenuAction`, `View`,
  `Spacer`, `Label` into the native `UINavigationBar`. Buttons take SF Symbols on iOS and
  Material Symbols on Android, `separateBackground` (own glass circle) and
  `hidesSharedBackground` [L: `build/layouts/stack-utils/toolbar/`]. The thread already uses all
  of this [R].
- `scrollEdgeEffects` (react-native-screens) sets `UIScrollView.top/bottom/left/rightEdgeEffect`
  style (`automatic` | `hard` | `soft` | `hidden`) on "the ScrollView that is present in first
  descendants chain of the Screen" [L: `react-native-screens/src/types.tsx`,
  `RNSScrollEdgeEffectApplicator.mm`]. It styles the effect; it does not register custom views,
  so it gives the header its soft top edge but nothing under a custom composer. Its docs warn
  that `blurEffect` and `scrollEdgeEffects` together can double up (the repo already sets only
  one) [L, R].
- `Stack.Toolbar placement="bottom"` is the navigation controller's `UIToolbar`
  (`setToolbarHidden` in `ios/Toolbar/RouterToolbarHostView.swift`) [L]. Keyboard padding is
  documented only for Android (`disableImePadding`, "Only applies to `placement="bottom"` on
  Android") [L], so on iOS nothing lifts it with the keyboard. Unusable for a composer.

## The composer over the list, keyboard up

### Layers (back to front)

1. **Screen background**: `background` token (or a future conversation background).
2. **Message list** filling the whole screen, under both header and composer.
3. **Header**: native `UINavigationBar` with glass items; its top scroll edge effect blurs the
   list beneath.
4. **Composer**: absolutely positioned at the bottom, glass capsule + glass button in a
   `GlassContainer`, wrapped in a bottom `ScrollEdgeEffect` container so the list softens under
   it.
5. **Keyboard** (iOS 26's keyboard is translucent with rounded top corners; keyboard-controller's
   `KeyboardEffects` can paint behind it if wanted [L]).

### Insets

The list must scroll under the chrome yet rest with its first and last messages clear of it.

- **Top**: `contentInset.top = headerHeight` and the same `scrollIndicatorInsets.top`
  (Bluesky's `transparentHeaderHeight`) [BS]. On iOS 26 drop `BodyFrame`'s `paddingTop`
  (`parts/chat-frame.tsx`) for the thread, or the list never meets the glass [R].
- **Bottom**: the composer's measured height plus its gap, fed to `KeyboardChatScrollView` as
  `extraContentPadding` (a shared value, so a growing multiline field extends the scroll range
  without a re-render) [L, BS].
- **Keyboard**: `KeyboardChatScrollView` adds the keyboard height on top, minus `offset` (the
  distance between list bottom and screen bottom that the keyboard swallows: the home-indicator
  gap) [L]. Bluesky's `getMessageComposerKeyboardOffsets` splits the bottom inset between the
  sticky view's closed offset and the list offset so the two agree [BS]. The repo's
  `restFor` / `liftBottom` in `lib/keyboard/keyboard-lift-math.ts` already encode the same idea
  (`KEYBOARD_GAP = 12`) [R].

### Keyboard-controller pieces

| Piece | Role | Notes [L] |
|---|---|---|
| `KeyboardChatScrollView` | the list's scroll component (`ScrollViewComponent` / `renderScrollComponent`) | `inverted`, `offset`, `keyboardLiftBehavior` (`always` = Telegram/iMessage, `whenAtEnd`, `persistent`, `never`), `extraContentPadding`, `freeze` (hold layout while a sheet opens), `blankSpace`, `onEndVisible` (drives a "new messages" pill), `onContentInsetChange` (Android scroll-to-end) |
| `KeyboardStickyView` | moves the absolutely positioned composer with the keyboard | `offset: { closed, opened }`; Bluesky vendors it to add `minimumOffset` |
| `KeyboardGestureArea` | interactive dismiss that drags the keyboard with the finger | `interpolator: "ios"` (follows the finger only once it touches the keyboard), `offset`, `textInputNativeID` |
| `useReanimatedKeyboardAnimation` | `height` / `progress` shared values | already wrapped by `useKeyboardLift` [R] |

iMessage behaviour maps to `keyboardLiftBehavior="always"` plus
`keyboardDismissMode="interactive"` on the list. Talk uses `whenAtEnd` [R]; the thread should
match iMessage instead (decide in #1271).

`applyWorkaroundForContentInsetHitTestBug` exists because on RN 0.81+ the `contentInset` area of
a ScrollView doesn't take touches (facebook/react-native#54123) [L]. A list that scrolls under a
glass header via `contentInset.top` is exposed to that; whether 0.88 still has it is for #1259 to
check.

### Blur over messages

- **iOS 26, recommended**: the system scroll edge effect under both bars. Top comes free with the
  native header plus `scrollEdgeEffects: { top: "soft" }` [R, L]. Bottom needs
  `UIScrollEdgeElementContainerInteraction` on the composer's container [A], via
  `@bsky.app/expo-scroll-edge-effect` or a local module in `apps/mobile/modules/` (the repo
  already keeps three there). Either is a dependency decision for the build ticket, not this one.
- **Stand-in**: a masked blur + page gradient like `BandBlur`, flipped for the bottom (Talk uses
  it at the top) [R]. It doesn't adapt to the glass and is a second blur on top of the glass's
  own, so treat it as temporary.
- **Not** a full-width `BlurView` bar behind the composer: that is the iOS 18 look and fights the
  glass ("Reduce your use of custom backgrounds") [A].

### Gotchas collected

- Don't put an opaque or semi-opaque `backgroundColor` under the composer's glass.
  `GlassSurface` adds `surface` at 25 % beneath its glass [R]; for the composer prefer
  `tintColor` only, as Bluesky and Signal do [BS, SG], and judge on device.
- `GlassSurface` sets `overflow: "hidden"` except when interactive, because the interactive swell
  draws outside the bounds [R]. Keep the composer's parent unclipped.
- The scroll-edge interaction and react-native-screens' `scrollEdgeEffects` both look for "the"
  content scroll view. If the list is inverted (`scaleY: -1`), its native top and bottom swap;
  Bluesky avoided inversion (`maintainVisibleContentPosition`) [BS]. Unverified here; a point for
  #1259's list choice.
- The repo pins `colorScheme` on glass to the app theme, not `auto` [R]. That keeps text
  readable when app and OS disagree, but the glass won't flip light/dark over a dark custom
  background the way Signal's header does [SG]. Fine for v1 (no conversation backgrounds).
- Signal saw the edge effect grow too tall with Reduce Transparency on home-button phones and
  substitutes an opaque background there [SG]. Test an iPhone SE on iOS 26 with Reduce
  Transparency.

## The header

- Keep `useHeaderOptions` (iOS glass, Android opaque) and the existing `Stack.Toolbar` items.
- **Identity**: today it sits bare (`hidesSharedBackground`) at the left [R]. Over a list that
  now scrolls beneath, the soft edge keeps it legible, but Signal's answer, a 44 pt interactive
  glass capsule with avatar and two text rows, is more robust and is one prop away (drop
  `hidesSharedBackground` so the item takes the bar's shared glass) [SG, L]. Test both in #1271.
- **iMessage's centred avatar-over-name** needs a taller bar than `UINavigationBar` gives a
  title view (Signal settled for a 40 pt avatar in a 44 pt capsule for that reason) [SG]. Not
  worth a custom JS header: we'd lose the native back button, swipe-back and the free top edge
  effect, which Bluesky has to rebuild by hand with `ScrollEdgeEffect edge="top"` [BS].
- Right side: one `separateBackground` help button (danger tint) and the overflow menu, as
  today. Apple: don't mix text and icons in a shared group; hide whole items, not their views [A].

## Fallbacks

| Platform | Header | Composer | Blur under chrome |
|---|---|---|---|
| iOS 26+ | native glass header, `scrollEdgeEffects.top: "soft"` | `GlassContainer` + `GlassView` (regular, tinted, interactive) | system scroll edge effect (top native, bottom via the interaction) |
| iOS 26+, Reduce Transparency | system makes the bars more opaque itself | glass adapts, but test; Signal goes opaque on home-button phones | edge effect, or opaque on the Signal case |
| iOS < 26 | `headerBlurEffect` system blur, as `useHeaderOptions` already does | same shapes, filled with an `expo-blur` material (or `surface` at ~80 %, as `GlassSurface` does) | `BandBlur`-style masked blur + gradient at the bottom; Signal uses `systemMaterial` |
| iOS < 26, Reduce Transparency | opaque `background` | opaque `surface` | none; opaque strip |
| Android | opaque `background` header, `Stack.Toolbar` with Material Symbols (already) | opaque Material surfaces (`surface-secondary` capsule, `accent` send), same geometry | page-colour gradient only (Bluesky's fallback) |

Android blur is possible (`expo-blur` `blurMethod: "dimezisBlurViewSdk31Plus"` with a
`BlurTargetView` around the list) [L], but it blurs a whole target view each frame while the list
scrolls and isn't Material's idiom. Not recommended for the thread.

Keep one switch: `GlassButton` / `GlassSurface` already branch on `isLiquidGlassAvailable()`
[R]; extend them (a `useOSReduceTransparency()` branch, and `isGlassEffectAPIAvailable()` as
Bluesky does) instead of branching inside the composer.

## Open points for the next tickets

- **#1259**: inverted vs non-inverted list with `KeyboardChatScrollView`; whether the
  `contentInset` hit-test bug still exists on RN 0.88; FlashList/Legend List as
  `ScrollViewComponent`.
- **#1271**: identity on glass capsule vs bare; `keyboardLiftBehavior` `always` vs `whenAtEnd`;
  whether the `+` button ships in v1 (no media in v1, per the map) or the composer is a single
  capsule with send inside, as Talk's is.
- **Build**: adopt `@bsky.app/expo-scroll-edge-effect` or write the local module (it is
  ~100 lines; the risk is one more third-party native module that must keep up with Expo SDKs).

## Sources

Repo [R] (paths under `apps/mobile/` unless noted):
`src/components/shared/glass-surface.tsx`, `glass-button.tsx`, `glass-group.tsx`, `band-blur.tsx`;
`src/lib/header-options.ts`; `src/lib/navigation-options.tsx`; `src/lib/os-reduce-transparency.ts`;
`src/lib/keyboard/use-keyboard-lift.ts`, `keyboard-lift-math.ts`;
`src/features/connect/thread/thread-screen.tsx`, `header/thread-chrome.tsx`,
`messages/thread-messages.tsx`; `src/features/connect/parts/chat-frame.tsx`, `header-identity.tsx`;
`src/features/pieces/composer/composer-bar.tsx`; `src/features/talk/thread/talk-thread.tsx`,
`thread-layer.tsx`; `src/features/talk/composer/start-composer.tsx`, `use-composer-morph.ts`;
`src/providers/root-provider.tsx`; `app.config.ts`; `package.json`;
`docs/adr/0003-mobile-design-system-and-ease-for-loops.md`; `docs/research/ui-polish/polish.md` (§C3).

Library source [L] (installed versions above):
`expo-glass-effect`: `build/*.d.ts`, `build/GlassView.js`, `build/isLiquidGlassAvailable.ios.js`,
`build/isGlassEffectAPIAvailable.ios.js`, `ios/GlassView.swift`, `ios/GlassEffectModule.swift`,
`CHANGELOG.md`, `README.md`;
`@expo/ui`: `build/swift-ui/modifiers/index.d.ts`, `build/swift-ui/GlassEffectContainer/index.d.ts`,
`build/swift-ui/TextField/index.d.ts`;
`expo-router`: `build/layouts/stack-utils/toolbar/StackToolbarClient.d.ts`,
`StackToolbarView/index.d.ts`, `StackToolbarButton/types.d.ts`, `ios/Toolbar/RouterToolbarHostView.swift`;
`react-native-screens`: `src/types.tsx` (`scrollEdgeEffects`),
`ios/helpers/scroll-view/RNSScrollEdgeEffectApplicator.mm`;
`react-native-keyboard-controller`: `lib/typescript/components/KeyboardChatScrollView/types.d.ts`,
`KeyboardStickyView/index.d.ts`, `KeyboardEffects/index.d.ts`, `lib/typescript/types/views.d.ts`;
`expo-blur`: `build/BlurView.types.d.ts`;
`@bsky.app/expo-scroll-edge-effect` 0.1.10 tarball from npm: `README.md`,
`ios/ExpoScrollEdgeEffectView.swift`.

Apple [A]:
- HIG, Materials: https://developer.apple.com/design/human-interface-guidelines/materials
- Adopting Liquid Glass: https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass
- `UIScrollEdgeElementContainerInteraction`: https://developer.apple.com/documentation/uikit/uiscrolledgeelementcontainerinteraction
- `UIScrollEdgeEffect`: https://developer.apple.com/documentation/uikit/uiscrolledgeeffect
- WWDC25 284, Build a UIKit app with the new design: https://developer.apple.com/videos/play/wwdc2025/284/
- Apple Newsroom, iOS 26 (custom conversation backgrounds): https://www.apple.com/newsroom/2025/06/apple-elevates-the-iphone-experience-with-ios-26/

Expo docs: https://docs.expo.dev/versions/latest/sdk/glass-effect/

Reference apps: Bluesky `sample apps/social-app-main` [BS]:
`src/components/GlassView.tsx`, `src/env/index.ts` (L66-67),
`src/screens/Messages/Conversation.tsx`, `components/MessagesList.tsx`,
`components/MessageComposer.tsx`, `components/messageComposerLayout.ts`,
`components/vendor/KeyboardStickyView.tsx`.
Signal iOS `sample apps/Signal-iOS-main` [SG]:
`Signal/ConversationView/ConversationInputToolbar.swift`,
`ConversationViewController+BottomBar.swift`, `ConversationViewController.swift`,
`ConversationHeaderView.swift`.
`sample apps/expo-ui-examples-main` [EX]: `src/examples/rich-text-editor/index.tsx`,
`src/examples/liquid-glass/glass-playground.tsx`.

Secondary, for the iMessage layout only [O]: MacStories iOS 26 review, toolbars page
(https://www.macstories.net/stories/ios-and-ipados-26-the-macstories-review/3); AppleInsider
"Messages iOS 26 vs iOS 18" (quoted via search; the page refused direct fetch).
