# App icons

The app icon family uses mostly opaque foreground symbols,
fine edge highlights, gentle gradients and shallow depth. The PNG masters
have transparent corners and a 256 × 256 px canvas, enough for the 72 px
app overview at 3× density.

Lossless WebP exports sit beside them. The shell's `AppIcon`
(`apps/client/src/app-icon.tsx`) selects artwork by the manifest's glyph and
colour. The artwork for Apple Home Devices, Energy, ESPHome, Ollama and
Shelly also requires a matching app ID. When no artwork matches, the
shell uses the standard line icon.

| App                | Glyph                 | Colour   | Master                                                           |
| ------------------ | --------------------- | -------- | ---------------------------------------------------------------- |
| Settings           | `settings`            | Graphite | <img src="settings.png" width="64" height="64" alt="">           |
| Moods              | `swatch-book`         | Ember    | <img src="moods.png" width="64" height="64" alt="">              |
| Automations        | `sparkles`            | Blossom  | <img src="automations.png" width="64" height="64" alt="">        |
| Weather            | `cloud-sun`           | Sky      | <img src="weather.png" width="64" height="64" alt="">            |
| Natural Light      | `sun`                 | Sun      | <img src="natural-light.png" width="64" height="64" alt="">      |
| Energy             | `zap`                 | Sun      | <img src="energy.png" width="64" height="64" alt="">             |
| Zigbee             | `radio-tower`         | Graphite | <img src="zigbee.png" width="64" height="64" alt="">             |
| Assistant          | `message-circle-more` | Iris     | <img src="assistant.png" width="64" height="64" alt="">          |
| Apple Home Devices | `tv`                  | Graphite | <img src="apple-home-devices.png" width="64" height="64" alt=""> |
| ESPHome            | `cpu`                 | Graphite | <img src="esphome.png" width="64" height="64" alt="">            |
| Ollama             | `cpu`                 | Iris     | <img src="ollama.png" width="64" height="64" alt="">             |
| Shelly             | `toggle-right`        | Graphite | <img src="shelly.png" width="64" height="64" alt="">             |

Moods owns the colour swatches, Automations the two sparkles.
Energy uses a white house with a Graphite lightning bolt on a Sun tile.
Apple Home Devices uses a pineapple with a play symbol, ESPHome a chip,
and Ollama an original llama mascot for its local AI models.
Shelly uses a white scallop with a Graphite power symbol on a blue tile.
Zigbee keeps the radio symbol rather than the Zigbee logo, which needs the
Connectivity Standards Alliance's permission.

To regenerate an export from a master, run from the repository root:

```sh
cwebp -lossless -m 6 assets/brand/app-icons/moods.png \
  -o assets/brand/app-icons/moods.webp
```

The WebP pixels, including alpha, match the PNG master. Keep the artwork
itself unchanged when optimizing exports. These are app icons, not launcher
icons for the Sanctum client, which retain the knot.
