# The wave

`Wave` draws a voice as a few thin lines in the ink, each fringed in Iris up
and to the left and Sky down and to the right, so its edges split like a
lens's. It eases towards the level it is given, 0 to 1, and swings lower
while listening than while speaking.

Its curves are those of [siriwave](https://github.com/kopiro/siriwave)'s
classic style, version 2.4.0: five sine curves under one envelope that
flattens them at both ends, each with its own height and strength. The
maths is written again in [`curves.ts`](curves.ts) so that each line's shape
is worked out once a frame, with half siriwave's points, and stroked three
times on one canvas. On a Shelly Wall Display XL that draws a frame in about
1.7 ms, as cheaply as siriwave draws its lines once without fringes.

## Licences

- **`curves.ts`**'s curves follow siriwave 2.4.0, under the MIT licence,
  whose notice heads the file and is in [`LICENSE-siriwave`](LICENSE-siriwave).
- **`curves.ts`**, **`wave.tsx`** and this README are Sanctum's, under the
  package's Apache-2.0 licence.
