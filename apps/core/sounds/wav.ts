// The success cue plays on its own, at 48,000 Hz, the rate smart speakers
// such as the Voice PE play at. Converting the rate as the speaker stops
// listening can make the chime stutter. The error cue goes before words in
// the same sound, so it has the rate Piper speaks at.
export const chimeRates = { success: 48_000, error: 22_050 };

// Piper's replies measure -14 to -16 dBFS over their loudest 0.3 s.
const loudestDb = -15;

export function renderChimeWav(
  cue: keyof typeof chimeRates,
  sound: Float32Array,
) {
  const rate = chimeRates[cue];
  // The ring ends where it falls 60 dB below its peak.
  const peak = sound.reduce(
    (most, value) => Math.max(most, Math.abs(value)),
    0,
  );
  let end = sound.length;
  while (end > 0 && Math.abs(sound[end - 1]!) < peak / 1000) end--;

  // The loudest 0.3 s, its root mean square, sets the gain.
  const width = Math.round(rate * 0.3);
  if (end < width) throw new Error(`${cue} rings for less than 0.3 s`);
  let sum = 0;
  for (let i = 0; i < width; i++) sum += sound[i]! ** 2;
  let loudest = sum;
  for (let i = width; i < end; i++) {
    sum += sound[i]! ** 2 - sound[i - width]! ** 2;
    loudest = Math.max(loudest, sum);
  }
  const gain = 10 ** (loudestDb / 20) / Math.sqrt(loudest / width);
  if (peak * gain >= 1)
    throw new Error(`${cue} would clip at ${loudestDb} dBFS`);

  const samples = Buffer.alloc(end * 2);
  for (let i = 0; i < end; i++) {
    const value = Math.max(-1, Math.min(1, sound[i]! * gain));
    samples.writeInt16LE(Math.round(value * 32_767), i * 2);
  }
  return {
    wav: encodeWav(samples, rate),
    seconds: end / rate,
    peakDb: 20 * Math.log10(peak * gain),
  };
}

function encodeWav(samples: Buffer, rate: number) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + samples.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}
