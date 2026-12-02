<p align="center">
  <img src="assets/brand/readme-hero.jpg" alt="Sanctum" width="100%">
</p>

<h3>A smart home for everyone</h3>

Sanctum runs your lights, sensors and automations on a small computer in your
home, such as a Raspberry Pi. Everyone in the household uses it from the Mac
app.

- **No cloud account needed.** After installation, you can control devices
  and run automations without the internet.
- **Local storage.** Sanctum stores device and automation data at home.
  Weather sends your home's coordinates and time zone to Open-Meteo. If you
  use a cloud AI model, Sanctum sends the conversation, including any tool
  results in it, to the provider.
- **Free & open source.** All of the code is here; [Licences](#licences) has
  the details.

Sanctum is in pre-alpha. [Join the waitlist](https://meetsanctum.com) or
[follow on X](https://x.com/meetsanctum) for updates.

![The Sanctum Mac app in dark mode: the Home dashboard with each room's moods and lights](assets/brand/readme-home.jpg)

## What it does today

These features describe the current source. The installer uses the stable
release.

**Lights and moods**

- Switch, dim and colour lights one at a time, or a whole room at once.
- Moods for every room, with ready-made ones, previewed live as you edit.
- Schedules that start a room's moods at the times you choose.
- Natural Light: lights follow the colour of daylight, and step aside when
  you set them by hand.
- A room's lights come back as they were when you turn them on again.

![A light's page in the Sanctum Mac app, with its colours around the current one](assets/brand/readme-light.jpg)

**Voice and AI**

- Ask the Assistant to set a room's lights or run a mood, by voice on a smart
  speaker or typed in the app.
- The Assistant recognises speech on Sanctum, and smart speakers use the
  household's choice of English or German.
- AI models run on Sanctum itself with Ollama, or come from Anthropic,
  OpenAI or OpenRouter.
- AI agents such as Claude Code or Codex can control your home, with only
  what you allow.

**Devices**

- Zigbee lights, plugs, switches, remotes and sensors for doors and windows,
  motion, temperature, humidity and light level.
- ESPHome lights, plugs, buttons, sensors and smart speakers can use
  individual encryption keys. Speaker microphones require an encrypted
  connection to stream audio to Sanctum.
- Apple TVs, with what's playing and a remote.
- Choose what each button on a remote does; a new remote works from its
  first press.
- Firmware updates, connection checks and battery levels, in Maintenance.
- Needs Attention lists devices that dropped off, went offline or have no
  room, each with its fix.

**Automations**

- Automations that read as sentences: When, And, Then. They start from
  motion, doors and windows, light level, buttons, readings, media players,
  times and days.
- Each automation's runs, step by step.

**Your home at a glance**

- A Home dashboard, a page for every room, and pages for Lights, Switches,
  Media, Environment, Presence, Security and Buttons.
- Sensor readings, motion, open doors and windows, and lights that are on,
  at the top of every dashboard.
- A day and a week of history for every light, switch, sensor and media
  player.
- The weather and sun times where your home is.
- An activity log of what changed, and who or what changed it.

**Everyone at home**

- Invite people with a one-time code; each chooses their own password.
- A recovery code lets you choose a new password if you forget yours.
- A Mac the household shares is set up once for everyone.

**Looks after itself**

- Updates from Settings, backed up first and rolled back if the new version
  isn't healthy.
- A System page for storage, memory, temperature and the network, with
  Restart, Shut down and Free up space.
- HTTPS on your home network, with your home's own certificate authority.
- The Mac app finds your home on the network by itself.

## Coming soon

- More kinds of Zigbee devices, such as covers
- Choosing your Zigbee stick in Settings
- Day and Evening themes
- Dashboards you can arrange yourself
- A signed Mac app
- The app for iOS and Android, and for Windows

## How to install

Setting up Sanctum still takes a few technical steps. Here is what you need,
and two ways to get it running.

- **A small computer that stays on.** Sanctum runs on a Raspberry Pi with at
  least 2 GB of memory, or another machine with Raspberry Pi OS, Debian or
  Ubuntu.
- **A Zigbee USB stick.** The Nabu Casa ZBT-2 and ConBee III work right
  away.
- **A Mac.** The Sanctum app runs on Macs with Apple silicon.

### Set it up with your AI agent

The easiest way. An AI agent that can run commands on your computer can guide
you through the setup and do most of the typing. A few steps stay with you,
like writing the memory card and plugging things in. Give it this:

```text
Read https://meetsanctum.com/install.md and guide me through setting up Sanctum.
```

That page tells the agent each step, what to check first and what to ask you.
Open [install.md](apps/website/public/install.md) to read it yourself first.

### Or do it yourself, step by step

1. **Get the Raspberry Pi ready.** On your Mac, open the free Raspberry Pi
   Imager and choose Raspberry Pi OS Lite (64-bit). In its settings, name the
   Pi sanctum, set a username and a password, add your Wi-Fi if the Pi has no
   network cable, and turn on SSH. Write the card, put it in the Pi and plug
   the Pi in. Its first start takes a few minutes.
2. **Connect to the Pi.** Open Terminal on your Mac and type this, with the
   username you chose in place of "you":

   ```sh
   ssh you@sanctum.local
   ```

3. **Install Sanctum.** Paste this line and press Return. It downloads
   Sanctum and starts it, which takes a few minutes, and ends with "Sanctum
   is running".

   ```sh
   curl -fsSL https://raw.githubusercontent.com/meetsanctum/sanctum/main/deploy/install.sh | sudo bash
   ```

4. **Plug in the Zigbee stick.** Plug one stick into the Pi.
5. **Build the Mac app.** There's no download of the app, so your Mac builds
   it. It needs Git, Node.js 24 and pnpm 10. On the Pi, run this to find the
   Git commit your install uses:

   ```sh
   sudo docker inspect sanctum-core --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'
   ```

   In a new Terminal window on the Mac, replace `CORE_REVISION` with the
   commit printed on the Pi:

   ```sh
   git clone https://github.com/meetsanctum/sanctum.git &&
   cd sanctum &&
   git checkout --detach CORE_REVISION &&
   pnpm install &&
   pnpm --filter @meetsanctum/desktop package &&
   open apps/desktop/release
   ```

   A folder opens with a disk image in it. Open the image and drag Sanctum
   into Applications.

6. **Set up your home.** Open Sanctum and let it find devices on your network
   when your Mac asks. Choose **New home** and follow the prompts for your
   username, password, name and colour. Choose **Set up**. If a recovery code
   appears, save it and choose **Continue**. Add your rooms. If the
   **Add Zigbee?** dialog appears, choose **Add**, then return to Home.
   Once Zigbee is running, choose **Add devices**. If there is a **Zigbee**
   card, choose **Start**. Switch on or reset your first light so it can join.

[The full guide](https://docs.meetsanctum.com/install/) has each step in more
detail, and what to do when one goes wrong.

[Join the waitlist](https://meetsanctum.com) for updates.

## Licences

Copyright © 2026 Sanctum. Sanctum's code is open source under two
licences:

- **The product** is under the
  [GNU Affero General Public License, version 3 only](LICENSE)
  (`AGPL-3.0-only`): the core, the manager, the client, the desktop app, the
  website, the docs, `deploy/`, and anything else not in a package with a
  licence of its own.
- **What apps build on** is under the
  [Apache License 2.0](packages/app-sdk/LICENSE) (`Apache-2.0`): every
  package in `packages/` and every app in `catalog/apps/`, each with its own
  `LICENSE`. Apps for Sanctum can use the SDKs whatever their own licence,
  without taking on the AGPL.

The brand is not open source:

- **The name Sanctum and its logo** are trademarks
  ([TRADEMARKS.md](TRADEMARKS.md)), so a fork needs a name and logo of its
  own. The knot is drawn in code too (`apps/client/src/knot.ts`,
  `apps/desktop/scripts/artwork.ts`); that code is under the AGPL, but the
  knot stays a trademark however it is drawn.
- **The brand's files** live only in [`assets/brand`](assets/brand/README.md),
  the `@meetsanctum/brand` package, under
  [a licence of their own](assets/brand/LICENSE): the logo, the app icons,
  the desktop app's icon and the brand's photos. You may use them unmodified
  to build and run Sanctum, and for little else without asking.

The services the manager runs on the host, such as Zigbee2MQTT, Mosquitto,
Ollama and Piper, are their makers' images under their own licences, which
Sanctum runs as they are; Piper is under the GPL 3.0. The
[Piper voice models](https://huggingface.co/rhasspy/piper-voices) are under
the MIT licence and download when first needed. The training data for
[Norman](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/norman/medium/MODEL_CARD)
(English) is public-domain LibriVox recordings. The training data for
[Thorsten](https://huggingface.co/rhasspy/piper-voices/blob/main/de/de_DE/thorsten/medium/MODEL_CARD)
(German) is under CC0 1.0.

Sanctum publishes a standalone speech-to-text image of
[Speech-to-Phrase](deploy/speech-to-phrase/README.md), by the Open Home
Foundation under the Apache License 2.0. Its English and German models, by
NVIDIA under CC BY 4.0, download the first time a language is used.

The chimes a smart speaker plays when a request worked or failed are the
success and error cues of [Cuelume](apps/core/sounds/README.md)'s `press`
theme, under the MIT licence, rendered into files.
