# Flux with volume: the build

Decisions from prototyping Flux as a 3D-looking body (the open-bot-avatar engine drawn with
Skia) on the branch `proto/flux-volume`, and what the real build has to do. The prototype is
the reference for how each body, state and face looked; rebuild it properly into the face
kit, don't ship the prototype code as it is.

See the prototype in a dev build on that branch: `xolace://proto-flux` (chips for body,
face, state, mood, colour, depth; drag on Flux to make it look at your finger; the footer
shows fps and ms a frame).

## What was decided

- **The volume engine replaces every flat Flux.** It is the default; the flat bodies in
  `src/components/xolace-face/bodies.ts` (`cloud`, `drop`, `flame`, `orb`, `square`) and
  their drawing go once nothing uses them. Every placement in
  `docs/plan/xolace-face-placements.md` moves over; its ground rules still hold (one fixed
  face outside Talk, never on crisis screens, heavy is warm concern, steadiness changes
  restlessness, not expression).
- **Five companions.** The user picks one from **flame, sprout, cloud, teacup, lantern**,
  the way they pick a look today: Talk's look carousel at the top of Talk's start screen
  (`features/talk/hero/look-carousel.tsx`, `features/talk/companion-look.ts`). Keep that
  approach; this is not a new feature or a new screen.
- **Owl and snail are built in full, just not shown.** They are companions like the five:
  body definitions, eye placement, the owl's beak, the full-face variants and a colour per
  body, in the tests, with their design unchanged from the prototype. They render anywhere
  a companion can (the Talk carousel, the face kit, a dev screen where they can be seen);
  the only difference is that no user-facing path shows them yet. One switch decides that:
  `HIDDEN_BODIES` beside `LINEUP` in `volume/companions.ts`. A later achievement unlock or
  Xolace Plus turns them on by changing that one list (a separate decision and PR).
- **A colour per body.** Each companion has its own palette; the user picks the body, not a
  colour. (Proposed mapping below.)
- **Eyes only almost everywhere.** Talk and every other placement draw the engine's body
  with eyes only. **The full face** (the face kit's eyes and mouth on the body's face
  plane) is only for the **mood check-in**, the post-mirror "How do you feel now?" slider
  (`features/session-end/face/`, placement 1). The Coming-back check-in
  (`features/coming-back/check-in/check-in-head.tsx`) stays eyes only unless the user says
  otherwise.
- **Our own "thinking" and "blocked".** The engine's marks for these two states don't fit
  Xolace. Design our own looks for them, the way the prototype did listening and speaking
  (`volume/talk-states.ts`): motion and eyes, no marks floating around the body.
- **Lantern in the Lantern reader: only if it's cheap.** If one small, mostly still lantern
  can sit in the reader without costing frame time while reading, add it; otherwise skip it
  and say so in the PR. Don't grow the scope for it.
- **Performance first, Android included.** Android can't be tested on a device right now,
  so build the most performant version from the start rather than fixing it after reports.
  If running the engine on the UI thread is the better design, do it now (see below).
- **Images where it can't animate.** Wherever a live Skia canvas isn't possible (the
  home-screen and lock-screen widgets, anything rendered outside the app's runtime), ship
  pre-rendered images of the new bodies.
- **Fluffy fur: not in this build.** See "Fluffy" at the end.

## Proposed body ↔ look mapping

Talk looks are saved per user (`talkLookValidator` in
`packages/backend/convex/lib/voices.ts`, `TALK_LOOKS` in `src/lib/talk/talk-looks.ts`), so
the ids are permanent: keep every id valid on the backend (store-gap rule) and change only
what each one draws. Proposal; show the user the carousel before settling it:

| Look id | Body | Palette | Today |
|---|---|---|---|
| `xolace` (default) | flame | `brand` | flame, brand ("Flux") |
| `moss` | sprout | `moss` | orb, moss |
| `dusk` | cloud | `dusk` | cloud, dusk |
| `tide` | teacup | `sea` | drop, sea |
| `ember` | lantern | `ember` | flame, ember ("Marigold") |
| `theme`, `chalk` | out of the carousel; a saved one draws as `xolace` | | orb / square |

The fixed face outside Talk is the flame in `brand`, eyes only (full face on the mood
check-in). Labels in the carousel are a copy decision for the user (body names or the old
look names).

## What the prototype has

All under `apps/mobile/src/components/xolace-face/volume/` (dev route
`src/app/proto-flux.tsx`, registered under `__DEV__` in `src/app/_layout.tsx`;
`apps/mobile/biome.json` ignores `volume/engine/`):

- `engine/`: open-bot-avatar's core, copied as is, with its MIT `LICENSE` (© 2026 Dominik
  Scholz). Keep the licence file and the attribution wherever the engine ends up. Upstream
  source: `/Users/nathan/Developer/XolaceInc/sample apps/open-bot-avatar-main`
  (`packages/core/src/`).
- `new-bodies.ts`: our bodies as SVG outlines in a 0..100 box (teacup, lantern, owl,
  snail, and the set-aside envelope, plane) plus their eye placement. `flux-bodies.ts`: the
  whole set (sprout, cloud and flame come from the engine's examples, resized), the lineup
  and the full-face variants.
- `flux-volume.tsx`: one avatar. **v1 runs the engine on the JS thread** in a
  `requestAnimationFrame` loop and hands Skia a recorded `SkPicture` through a shared value.
- `paint-frame.ts`: paints an engine frame (body, shading, eyes, glint) and, for the full
  face, `paint-face.ts` / `face-on-frame.ts` put the face kit's eyes and mouth on the face
  plane. `beak.ts`: the owl's beak.
- `talk-states.ts`: listening and speaking as engine states, and the face kit's pose for
  each state. `proto-*.tsx`: the dev screen and its controls.

How the engine thinks, so body edits keep working:

- Every clockwise subpath is a part; counter-clockwise subpaths are holes (`analyzeBody`).
  A part with mirror symmetry becomes a turned solid (`revolve-y`, depth about its width);
  others are rounded slabs (`inflate`, depth capped at 30). Parts are centred on z = 0, so a
  small part inside the body is hidden by it (that's why the beak is painted on the face
  plane, not drawn as a part). Eyes sit on the highest part under the eye centres.
- Check a new or edited outline with `validateDefinition` and look at the winding of every
  subpath; a mirrored outline comes out wound the wrong way unless it's reversed.

Measured on the iPhone 17 Pro simulator: 60 fps, about 1–2 ms of JS a frame, with eight
avatars live (the lineup plus the stage). Not measured: Android, a real low-end device,
long sessions (memory).

## The build

### 1. Port into the kit

- Move the engine to `src/components/xolace-face/volume/engine/` (or keep it there), with
  `LICENSE`, still Biome-ignored as vendored code. Trim what we don't use (marks for the
  states we replace, examples we don't ship).
- Our bodies, eyes and beak become the kit's body definitions; `BodyName` becomes the new
  set (flame, sprout, cloud, teacup, lantern, plus owl and snail hidden). The palette per
  body lives with the body.
- `XolaceFace` (and `Flux` in `src/components/shared/flux.tsx`, `mood-flux.tsx`) draw the
  volume body. Keep their props and the poses (`pose.ts`) so call sites change as little as
  possible; add `face: "eyes" | "full"` (default eyes).
- Tests (vitest, pure): every body passes `validateDefinition`, part kinds and depths stay
  what we expect, eye centres sit on the host part, the beak sits under the happy arcs, the
  look mapping covers every `TalkLook` id. Files under ~200 lines, no hex (palettes are
  tokens or the listed fixed palettes), the repo's feature/kit rules.

### 2. Make it fast (UI thread)

The prototype's JS-thread loop is fine on a fast phone and the wrong shape for a cheap
Android one: every frame crosses JS, and a busy JS thread (Talk streaming, a list
scrolling) stutters every avatar on screen. Target:

- **Build once, animate on the UI thread.** `buildVolume` (the expensive part, the "first
  frame" in the prototype's footer) runs once per body and size, off the frame loop, and is
  cached by body id + size. The per-frame work (animator step, `liveFrame`, painting) runs
  in a `useFrameCallback` worklet that writes the `SkPicture` shared value, so nothing
  crosses to JS per frame. The engine is plain TypeScript; it needs `'worklet'` on what the
  frame path calls (or react-native-worklets' bundle mode, if it fits this setup) and no
  closures over non-shareable things. Spike this first and measure against the prototype.
- **One clock.** Several avatars on screen share one frame callback, not one loop each.
- **Stop when unseen.** No frames when the screen isn't focused, the app is in the
  background, the avatar is off screen, or reduced motion is on (draw one still frame).
- **Cheap where small.** Small avatars (list rows, pills) may run at a lower rate or draw a
  still frame; decide per placement.
- **Reuse objects.** Paints and path builders made once, not per frame (as `beak.ts`
  does with its paint).
- Measure on the simulator before and after (fps, ms a frame, first frame) and with the
  React profiler / Argent's native profiler; record the numbers in the PR. Say plainly that
  Android wasn't run.

### 3. Every placement

Walk the current call sites (`XolaceFace`, `Flux`, `MoodFlux`) and move each to the new
body, eyes only except the mood check-in. Today they are in: peer reflection chrome, care
bridge draft, achievements' milestone fire, session-end (moment two art, face stage), Reflect
(write, next, mirror label), Coming back (check-in head, prompt page, greeting face), Sit with
this header, You (steadiness face, face sheet, dial gauge, bar title), Plus first look
header, Talk (look carousel, talk pill), `EmptyState`. Grep again when you start: the list
moves.

### 4. Talk's states

Listening and speaking from the prototype carry over. Design thinking and blocked (no
engine marks), check them in the prototype screen's state chips, and get the user's eye on
them before wiring into Talk.

### 5. Static images

Re-render every image of Flux the app ships (`assets/images/widget/flux-*.png` and any other
Flux art) from the new engine, so the widget and the app match. Prefer a script that draws
them with Skia off-device (react-native-skia's web build / CanvasKit in Bun) so they can be
regenerated; capturing them from a dev screen is the fallback. Android's widget also needs
the file's aspect in `ANDROID_ART` (see `apps/mobile/AGENTS.md`, Home-screen widget).

### 6. Remove the flat Flux and the prototype

Delete the flat bodies and anything only they used, the dev route `proto-flux.tsx` and its
line in `_layout.tsx`, and the prototype screen files. Keep the engine's licence. Owl and
snail are not part of the cleanup: don't delete, simplify or stub them.

Split into PRs as it makes sense (for example: kit + perf; placements; Talk states and
looks; images and cleanup). Each PR walks the surfaces list in the root `AGENTS.md` (mobile
only here; the Convex contract is untouched unless the look mapping needs it, and then only
additively).

## Fluffy

open-bot-avatar's fluffy finish is real 3D fur: WebGL2 shaders drawing the solid body, five
shells of pile and instanced strands (`packages/core/src/dom/fluffy/` upstream, about 1,300
lines). The app has Skia, Reanimated and worklets, and no OpenGL or WebGPU view. Routes, if
we want it later:

- `expo-gl` (OpenGL ES 3): the shaders would mostly carry over.
- `react-native-wgpu`: WebGPU; the shaders would be rewritten in WGSL.
- A Skia `RuntimeEffect` that fakes fur on the 2D body: cheaper, less convincing.
- Pre-rendered fluffy images for still places.

Each adds GPU load and a new native dependency (except the Skia one), on the low-end Android
phones we can't test. Not in this build; if it comes back, a Plus finish is a natural fit.
