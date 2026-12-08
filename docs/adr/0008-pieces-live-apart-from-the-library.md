---
status: accepted
---

# Pieces live apart from the library and join it only by copy

A **piece** is music a user had Xolace make for them; it belongs to its maker and no one else hears it. The music library (`audio_tracks`) is the opposite: shared by every user, read whole by browse, Explore, search, the meaning index and the Kindling binder, and kept when accounts are deleted. So pieces get their own maker-owned table, `pieces`, with their audio in R2 under `piece/…`, and are deleted with the piece, a data wipe or the account. The roadmap's weekly contest will let a winning piece join the library. When it does, promotion **copies** the piece's audio into the catalogue and writes a new `audio_tracks` row (with optional `origin: "community"` and `pieceId`), and the piece gains an optional `libraryTrackId`. Every change is additive. No piece is ever rewritten, so promotion needs no migration as long as each piece keeps, from the day it is made, everything a library track is built from: the original MP3 (never re-encoded), its sha256 and duration, title, description, lyrics, composition plan, genres, maker and provenance (`model_id`, request id, `generatedAt`).

Decided in [What a piece keeps and what its maker can do with it](https://github.com/xolace-official/xolace/issues/985), on the map [let users make their own music (v1)](https://github.com/xolace-official/xolace/issues/978).

## Considered options

- **A private flag on `audio_tracks`.** One table and one player path, but every catalogue reader, now and later, must filter the flag, and one missed filter offers a person's piece to strangers. Its required fields (a bought-track `licence`, a thumbnail) and its survival past account deletion are also wrong for a piece.
- **Promotion by pointer** (the library track plays the piece's own audio). No copy, but the library track would vanish when its maker deletes the piece or the account, which the catalogue has never had to handle.

## Consequences

- Pieces need their own playback path, signed only for the maker and open to free and Plus makers. The library player stays keyed by slug and Plus-only.
- Account deletion and the data wipe each need a step for `pieces` that also removes the R2 audio. Unlike the session cascade, no test catches a missing profile-scoped table, so `pieces` comes with one.
- A promoted track outlives its piece. What a promoted track keeps of its maker, and what happens to it when they delete their account, is the contest's decision. ElevenLabs' Music Terms §4.2 (no "Music Library" of generations) needs written clearance before that effort starts.
