# Backlog

Ideas that aren't scheduled yet. Each has a purpose and a one-line done criterion.
Ordered safest and smallest first. Scheduled work lives in [ROADMAP.md](./ROADMAP.md).

| # | Idea | Purpose | Done when |
|---|---|---|---|
| B1 | Reject invalid chord names from Claude (e.g. "Tm") | Charts never show chords that don't exist | A chart containing "Tm" is cleaned before display; unit test covers it |
| B2 | Sessions list: music-note icon looks like a play button but isn't | Avoid a misleading control | The icon is clearly decorative, or it opens playback |
| B3 | Setlist PDF export on web | Export currently relies on phone file storage | Clicking export in the browser downloads the PDF |
| B4 | Triad shapes and CAGED positions on the fretboard | Learn chord shapes all over the neck | Picking a chord shows its triad shapes by string set |
| B5 | Fretboard color schemes | Personal preference | A setting switches between at least two schemes |
| B7 | Settings page: microphone, lyrics language, listening focus, keyboard shortcuts | Choose options once instead of guessing each time | A Settings screen saves these choices and the recorder uses them |
| B9 | Tighten the invented-phrase filter (review findings on PR #41) | Fewer junk lines and no real lyric lost next to junk | "Don't forget to subscribe" is dropped; "ご視聴ありがとうございました Let it be" keeps "Let it be"; unit tests cover both |
| B6 | Open dependency update PRs (Dependabot #3–#34) and stale PR #6 | Keep dependencies current | Each is merged or closed with a reason |
