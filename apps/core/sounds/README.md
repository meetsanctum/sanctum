# Smart speakers' chimes

The sounds the core plays on a smart speaker in place of words, kept ready
as 16-bit mono WAV, the sound a speaker's announcements are made from:

- **`success.wav`** plays when a request only confirms what worked, such as
  "Turn off the Office lights". It plays on its own, at 48,000 Hz, the rate
  smart speakers such as the Voice PE play at, so the speaker has nothing to
  convert as it plays it.
- **`error.wav`** plays when a request's listening run ends in an error
  with no spoken reply, after the driver ends the run on the speaker, and
  before the words of a reply that reports a problem, such as "I didn't
  understand that." It goes before those words in the same sound, so it
  has the rate Piper speaks at, 22,050 Hz.

They are the success and error cues of [Cuelume](https://cuelume.dev/)'s
`press` theme, as its `play()` sounds them at normal
emphasis and full volume. Cuelume synthesizes its cues with Web Audio in a
browser, so [`render.mjs`](render.mjs) renders them once offline with
[node-web-audio-api](https://github.com/ircam-ismm/node-web-audio-api),
louder than Cuelume's own level, since a smart speaker is heard from across
a room: each as loud as Piper's words over their loudest 0.3 s, -15 dBFS,
as [`wav.ts`](wav.ts) sets them. Each ends where its ring falls 60 dB below
its peak. To render them again with Node 24, in an empty folder:

```sh
npm install cuelume@0.2.10 node-web-audio-api@2.3.0
node <path to this folder>/render.mjs
```

It writes the same files each time.

## Licences

- **`success.wav` and `error.wav`** are rendered from Cuelume 0.2.10, under
  the MIT licence:
  [`LICENSE-cuelume`](LICENSE-cuelume).
- **`render.mjs`**, **`wav.ts`** and this README are Sanctum's, under the repository's
  AGPL-3.0-only like the rest of the core.
