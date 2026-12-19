# Song memory: every listen makes the song better

Status: vision agreed 2026-12-18; not started. Needs a design check with the
human before any code. Depends on items 0.9–0.13 in PLAN.md working first.

## The goal (in the human's words, condensed)

The first recording of a song is raw: everything from scratch. By the end of
it the patterns (verse, chorus, bridge, intro, outro) start to show. The second
time you play it, most lyrics and chords are already known and shown up front.
The third time, the key is settled and words heard the same way twice win over
a word heard once. Each listen, the effort goes into the parts still unsure,
like rewinding to catch one sentence you missed. You can go back to any
earlier revision, or to the raw take, at any time.

## Building blocks

- **Take**: one recording of a song. Raw, saved forever, never overwritten.
- **Song**: a named entry in your library ("Plaster of Blisters") that owns all its takes.
- **Best version**: lyrics, chords, key and sections worked out from *all* takes.
- **Revision**: a saved copy of the best version each time it is rebuilt.

## How it improves with each take

- Lyrics: line up the takes; a word heard the same way in 2 of 3 takes wins.
- Chords: same idea, per line; settles D vs Dm flips.
- Key: worked out from all takes together.
- Sections: repeating chord + lyric patterns become verse/chorus/bridge.
- Words and chords that still disagree are marked "unsure".

## What you'd see

- Before recording: pick the song from your library, or "new song". (Guessing
  the song automatically comes later; picking it is simple and never wrong.)
- While playing a known song: the best version is on screen from the first
  second, marked "from memory". Live lines still come in underneath. If what's
  heard clearly doesn't match, the screen switches to the raw take.
- After Stop: name the song (if new). The best version is rebuilt and saved as
  a new revision.
- At the bottom: revision picker: 1 · 2 · 3 … · raw takes. Choosing one shows
  it and can make it the current version.

## Phases (each its own small item)

1. **M1 Name a song after Stop**; a take belongs to a library song.
2. **M2 Best version + revisions** built after Stop from all takes; revision picker.
3. **M3 From memory**: pick a known song before recording, see it up front,
   with mismatch fallback to raw.
4. **M4 Focus on the unsure parts**: replay just the unsure line and fix it.

## Guard rails

- Raw takes are never changed or deleted by the improving step.
- "From memory" is always labelled, never shown as if just heard.
- A revision never replaces another; going back is always possible.
