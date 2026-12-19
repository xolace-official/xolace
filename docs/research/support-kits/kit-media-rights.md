# Rights to put library tracks, pieces and Make sounds in a kit others install

Research for [#1185](https://github.com/xolace-official/xolace/issues/1185), on the map
[Support Kits v1](https://github.com/xolace-official/xolace/issues/1181). Read on
2026-12-19. This is a reading of licence pages and provider terms, not legal advice.

**Question:** may a **support kit** carry a library track, a user's **piece**, or a sound
made in Make, and serve it to everyone who installs the kit, or on a public web page?

Each claim is marked **[verified]** (read in the cited source) or **[inference]** (my
reading of what the sources mean for kits).

## What Xolace has today (from the repo)

- **[verified]** The music library is the `audio_tracks` table, two families: `music` and
  `support`. A `music` row must carry a `licence` (source, licence name and URL, artist,
  attribution text, `attributionRequired`, `acquiredAt`) and keeps the source's raw tags in
  `sourceTags` ([`schema.ts`](../../../packages/backend/convex/schema.ts),
  [`lib/validators.ts` `licenceValidator`](../../../packages/backend/convex/lib/validators.ts)).
  A track is retired with `active: false` "(licence lapse) without deleting".
- **[verified]** Every licensed track in the production manifest is from Pixabay: 432
  music tracks, all `licenceName: "Pixabay Content License"`, `licenceUrl:
  https://pixabay.com/service/license-summary/`, `attributionRequired: false`, with an
  attribution line like "Music by Databend from Pixabay"
  ([`scripts/kindling/prod/manifest.json`](../../../packages/backend/scripts/kindling/prod/manifest.json)).
  The source string is spelled two ways ("Pixabay Music" ×140, "pixabay" ×292).
- **[verified]** The 10 `support` tracks (narrated, e.g. "The Noise That Doesn't Turn Off")
  carry no `licence` record. Whether they are Xolace originals, and how the narration was
  made, is **not recorded in the repo** (see Unverified).
- **[verified]** Make, the feature that makes a **piece**, calls the ElevenLabs Music API
  (`https://api.elevenlabs.io/v1/music`, model `music_v2_5`)
  ([`ai/pieces/provider.ts`](../../../packages/backend/convex/ai/pieces/provider.ts),
  [`pieces/prompt.ts`](../../../packages/backend/convex/pieces/prompt.ts)). Make produces
  only music; there is no sound-effect generation in the backend, so "Make sounds" and
  pieces are the same thing under the same terms.
- **[verified]** A piece belongs to its maker; "no one else hears it unless the maker
  chooses to share it" ([`GLOSSARY.md`](../../../GLOSSARY.md) "piece"). Pieces live in
  their own table, are deleted with the piece, a data wipe or the account, and join the
  library only by copy ([ADR 0008](../../adr/0008-pieces-live-apart-from-the-library.md)).
  ADR 0008 already flags that "ElevenLabs' Music Terms §4.2 (no 'Music Library' of
  generations) needs written clearance" before pieces become library tracks.
- **[verified]** Xolace's own terms (in-app legal copy) give Xolace only "a limited license
  to process it to operate the service" over what users write, and say entries are
  "private by default"
  ([`legal-content.ts`](../../../apps/mobile/src/components/shared/legal-content.ts)).
  Nothing there covers showing a user's piece to other users.

## Library tracks: the Pixabay Content License

Sources: [Pixabay Terms of Service](https://pixabay.com/service/terms/) (last updated
20 October 2026; the binding text), [Content License summary](https://pixabay.com/service/license-summary/)
(which says "only the full Content License is legally binding"), [Pixabay FAQ](https://pixabay.com/service/faq/).

- **[verified]** The grant is "irrevocable, worldwide, perpetual … non-exclusive and
  royalty-free", for commercial or non-commercial use, "conditional on you not engaging in
  any of the Prohibited Uses" ([Terms §5](https://pixabay.com/service/terms/)).
- **[verified]** Attribution is not required: "You do not need to credit Pixabay or the
  contributor", though credit is "appreciated" ([Terms §6](https://pixabay.com/service/terms/)).
- **[verified]** The main prohibited use: "You cannot sell or distribute the Content
  (either in digital or physical form) on a Standalone basis", including "as an image,
  audio, video … or other digital file (including through a stock media platform)".
  Standalone means "no creative effort has been applied to the Content and it remains in
  substantially the same form as it exists on the Service". Combining it with other
  media, text and "background features" is not Standalone "so long as the combined effect
  is to make a 'new' creative work" ([Terms §5](https://pixabay.com/service/terms/)).
- **[verified]** You may not "use or compile any Content to replicate a similar or
  competing service", and "bulk, large-scale or systematic copying of Content is strictly
  prohibited" without permission ([Terms §8](https://pixabay.com/service/terms/)).
- **[verified]** The FAQ lists "incorporation into a greater work (e.g. adding it to a
  book, app, game)" as significant alteration, allows music in podcasts only if it is
  "not offered on its own or in a way that mimics a music distribution service", and in
  OTT content if "not distributed separately"
  ([FAQ](https://pixabay.com/service/faq/)).
- **[verified]** Some tracks are registered with YouTube Content ID by their contributors;
  a claim can follow lawful use ([FAQ](https://pixabay.com/service/faq/)).
- **[verified]** Neither the Terms nor the FAQ address an app that streams Pixabay tracks
  to its users from a catalogue, which is what Xolace's library already does.

**[inference]** A kit that *points to* a catalogue track (by slug) changes nothing about
how the track reaches a listener: it plays in the same Xolace player, inside the same app,
as part of a larger work (a kit of tools, steps and words). That is the posture the
library already relies on. Copying a track's file into a kit, letting installers download
it, or exposing it as a file on a page anyone can fetch moves toward "distribute … on a
Standalone basis" and "mimics a music distribution service". The licence is irrevocable,
so a track Pixabay later removes stays usable; a track Xolace retires (`active: false`)
needs a kit to degrade gracefully.

## Pieces and Make: the ElevenLabs Music Terms

Sources: [ElevenLabs Music Terms](https://elevenlabs.io/music-terms) (last updated
9 October 2026), [ElevenLabs Terms of Service](https://elevenlabs.io/terms-of-use) (last
updated 9 October 2026; the "Underlying ElevenLabs Agreement").

- **[verified]** Ownership: "as between you and ElevenLabs, you retain all rights in and to
  your Output" ([ToS §4(c)(ii)](https://elevenlabs.io/terms-of-use); Music Terms §2.2).
  "You" is the ElevenLabs account holder, which for Make is Xolace (the API key is
  Xolace's), not the maker. ElevenLabs keeps a perpetual, sub-licensable licence to Input
  and Output to run and improve its services (ToS §4(d)).
- **[verified]** Output is not exclusive: "Two different parties may receive the same or
  similar Output" (ToS §10).
- **[verified]** Commercial use by plan: Free through Business allow "all online and
  offline commercial use … except film, TV, radio, and Studio Games"; Free needs
  attribution, paid plans do not. Free, Starter, Creator and Pro are "For Individual Use
  Only"; Scale is for fewer than 10 employees, Business fewer than 50
  ([Music Terms, Exhibit A](https://elevenlabs.io/music-terms)).
- **[verified]** §4.2: "You must not, directly or indirectly, use Output to compile,
  create, or contribute to a Music Library", unless ElevenLabs authorises it in writing.
  A "Music Library" is "any collection of Output, in whole or in part, made available to
  third parties for those third parties to use, license, download, or incorporate into
  their content, whether or not for payment" (§4.8(f)). Exceptions: streaming
  distribution allowed by the plan, and storing Output "for your own internal use" not
  made available to third parties. Exhibit A: "Music Library Creation and Distribution"
  is **Prohibited** on every self-serve plan (Free to Business) and "Custom" on the two
  Enterprise tiers ([Music Terms](https://elevenlabs.io/music-terms)).
- **[verified]** "Music Streaming Distribution" means making Output available "on a music
  streaming platform" (or letting a distributor do so); allowed on Creator and up, and
  the distributor must follow each platform's AI-content disclosure rules (§4.4, §4.8(g)).
- **[verified]** An entity "does not become a Reseller solely by generating and
  distributing Output through its own product", as long as it gives no third party access
  to the models or API (§4.8(i)). That is about Model Resale (§4.3), not §4.2.
- **[verified]** ElevenLabs "may mark Output as AI-generated" but that does not meet your
  own disclosure duties (§3.4). C2PA is not mentioned; Xolace has `SIGN_WITH_C2PA = false`
  today (`ai/pieces/provider.ts`).
- **[verified]** Copyright in the piece itself is thin: the US Copyright Office concludes
  AI outputs can be copyrightable "where a human has been able to determine the expressive
  elements they contain", but "prompts alone … are unlikely to satisfy those
  requirements" ([Copyright and AI, Part 2: Copyrightability, Jan 2025, §V](https://www.copyright.gov/ai/Copyright-and-Artificial-Intelligence-Part-2-Copyrightability-Report.pdf)).
  Lyrics a maker wrote themselves are their own human authorship.

**[inference]** A maker sending their piece to one person is plainly "distributing Output
through its own product". A shelf of kits that anyone can browse and install, where kits
carry pieces, is a "collection of Output … made available to third parties … to use",
which is the §4.2 definition almost word for word. "Use" is broad enough to cover
listening in an app; whether ElevenLabs reads it that way is exactly what written
clearance would settle. A link-shared kit sits between the two: closer to sharing, but
still Output made available to people the maker may not know. A public web page that
plays a piece to anyone, signed in or not, is the strongest Music Library reading and also
looks like a streaming surface that needs AI-content labelling.

**[inference]** Because Xolace is the ElevenLabs customer, the maker cannot give Xolace
rights that ElevenLabs' terms withhold from Xolace. The maker's grant covers the maker's
own interests (their lyrics, their description, their consent to be heard and named);
§4.2 is a separate gate only ElevenLabs can open.

## What this means for kits

**In-app playback (installed kit, signed-in user):**

- **Library tracks: yes.** A kit may reference a catalogue track by slug and play it in
  the existing player. Do not copy the file into the kit, offer a download, or let a kit
  bundle many tracks as a playlist product of its own. Show the track's stored
  `attributionText` (not required, but costs nothing and is already stored). If the track
  is retired, the kit item shows it is gone rather than failing.
- **Pieces: not on the shelf without written ElevenLabs clearance under §4.2.** Until then,
  safe options are: a piece only in the maker's own kit, or in a kit the maker shares by
  link to people they choose, treated like sharing a piece today. Listing a kit with a
  piece on the in-app shelf, or turning a self-made kit that holds a piece into a shelf
  kit, should wait for that clearance (the same clearance ADR 0008 already needs for the
  contest; ask once for both).
- **Support tracks:** treat as library tracks once their origin is confirmed (see below).

**Public web page (the kit page opened from a shared link):**

- **No playable audio of either kind in v1.** Show the kit's titles, steps, the track's
  title and credit line, and "Add to Xolace". For Pixabay this keeps the page away from
  Standalone distribution and a music-service look; for pieces it avoids the clearest
  §4.2 case and AI-disclosure duties on a public surface.
- **Never expose an R2 key or a long-lived URL** to a track or piece on the page; playback
  links stay signed, short-lived and for signed-in users, as they are today.

**What a maker must grant for their own piece in a kit** (a new, explicit consent,
because Xolace's terms today cover only private processing):

1. **A non-exclusive, royalty-free, worldwide licence** to Xolace to store, stream and
   display the piece (audio, title, cover, description, lyrics) to people who install the
   kit, in the app, for as long as the kit holds it; and, if a later version allows it, on
   the kit's public page.
2. **A promise that any lyrics they supplied are theirs or they have the right to use
   them** (ElevenLabs Music Terms §2.2 puts the same promise on Xolace for every Input).
3. **Consent to be shown as the kit's maker** under the kit's credit rules (first name plus
   campus, per the map).
4. **An understanding of what deletion does:** under ADR 0008 a deleted piece or account
   deletes the piece, so installers lose it (a pointer, not a copy) unless the map decides
   kits copy pieces the way promotion does. That is the map's call; the grant should name
   whichever it picks, and say whether the maker can pull the piece from a kit at any time.
5. **A label that it was made with AI** wherever it plays outside the maker's own view
   (§3.4 and §4.4 put disclosure on Xolace).

## Unverified

- **Which ElevenLabs plan Xolace is on.** The repo does not say. If it is Pro or below, the
  plan is "For Individual Use Only", which a company app may already breach regardless of
  kits; Scale or Business fit a small company. §4.2 applies on every self-serve plan.
- **Whether Xolace has any written authorisation from ElevenLabs** under §4.2. ADR 0008
  says none existed when it was written.
- **The origin of the 10 `support` tracks** and their narration (recorded voices, or
  ElevenLabs TTS). No licence record exists for them in the manifest.
- **Whether each Pixabay track still has the same terms it was acquired under.** The
  licence is irrevocable per §5, but the production manifest records no licence proof
  (`licenceProofStorageId`, `licenceRef`) and no Content ID status for any track; the
  admin may hold proof the manifest does not.
- **How ElevenLabs reads "use" in the Music Library definition** for in-app listening.
  Only ElevenLabs can answer that.
