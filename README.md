<p align="center">
  <img src="assets/brand/readme-hero.jpg" alt="Sanctum" width="100%">
</p>

<h3>A smart home for everyone</h3>

Sanctum runs your lights, sensors and automations on a small computer in your
own home.

- **No internet needed.** It works without the internet or a cloud account.
- **Data stays local.** Your devices, automations and data stay at home.
  Weather sends only your home's location out, for the forecast. If you add
  an AI model online, what you ask the Assistant, with what it needs to know
  about your home to answer, goes to it.
- **Free & open source.** All of the code is here; [Licences](#licences) has
  the details.

Sanctum is in pre-alpha. [Join the waitlist](https://meetsanctum.com) or
[follow on X](https://x.com/meetsanctum) for updates.

![The Sanctum Mac app in dark mode: the Home dashboard with each room's moods and lights](assets/brand/readme-home.jpg)

## What it does today

**Lights and moods**

- Switch, dim and colour lights, one at a time or a whole room or floor at
  once.
- Moods for every room, and schedules that start them through the day.
- Natural Light: lights follow the colour of daylight.

![A light's page in the Sanctum Mac app, with its colours around the current one](assets/brand/readme-light.jpg)

**The Assistant**

- Ask it on a smart speaker to set a room's lights, their colour or a mood,
  in English or German.
- Or chat with it in the app. Add an AI model, on Sanctum or online, and it
  takes requests in your own words.

**Devices**

- Zigbee lights, plugs, switches, remotes and sensors.
- ESPHome devices and smart speakers.
- Shelly relays and plugs, and Shelly's Wall Display as a thermostat.
- Apple TVs and HomePods, with what's playing.
- Firmware updates, battery levels and fixes for devices that drop off.

**Automations**

- Automations that read as sentences, started by motion, doors, buttons,
  times and more.
- Each automation's runs, step by step.

**Your home at a glance**

- A Home dashboard, a page for every room, and pages for Lights,
  Environment, Security, Switches and Media.
- A day and a week of history for your devices.
- The weather where you live, and a log of what changed and who changed it.

**Everyone at home**

- Invite people with a one-time code; each has their own password.
- English or German, for the whole home or for each person.
- A Mac the household shares, and wall displays, work for everyone.

**Looks after itself**

- Updates from Settings, backed up first and undone if they fail.
- A System page for storage, memory, temperature and the network.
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

4. **Plug in the Zigbee stick.** Plug one stick into the Pi. Once your home
   is set up, Sanctum offers to add Zigbee for it. To choose or configure
   an adapter, open **Apps → Zigbee → Zigbee adapter**.
5. **Build the Mac app.** There's no download of the app, so your Mac builds
   it. It needs Git, Node.js 24 and pnpm 10. In a new Terminal window on the
   Mac:

   ```sh
   git clone https://github.com/meetsanctum/sanctum.git
   cd sanctum
   git checkout "$(git describe --tags --abbrev=0 --match 'v*' origin/main)"
   pnpm install
   pnpm --filter @meetsanctum/desktop package
   open apps/desktop/release
   ```

   A folder opens with a disk image in it. Open the image and drag Sanctum
   into Applications.

6. **Set up your home.** Open Sanctum and let it find devices on your network
   when your Mac asks. Choose New home, and enter your name, a colour, a
   username and a password. Save the recovery code it shows. Then add your
   rooms. When Sanctum offers to add Zigbee, choose Add, go back to Home and
   add your first light.

[The full guide](https://docs.meetsanctum.com/install/) has each step in more
detail, and what to do when one goes wrong.

### Easier ways are on the way

A simpler setup is being worked on. [Join the waitlist](https://meetsanctum.com)
to hear when it's ready.

## Licences

Copyright © 2026 Sanctum. Sanctum's code is open source under two
licences:

- **The product** is under the
  [GNU Affero General Public License, version 3 only](LICENSE)
  (`AGPL-3.0-only`): the core, the manager, the client, the desktop app, the
  website, the docs, `deploy/`, the Rust crates in `crates/`, and anything
  else not in a package with a licence of its own.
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

For speech Speech-to-Phrase doesn't know, the manager runs the Open Home
Foundation's [Wyoming Whisper](https://github.com/rhasspy/wyoming-faster-whisper)
image, under the MIT licence, with NVIDIA's
[Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3)
model under CC BY 4.0, which downloads the first time it starts.

The box program in `crates/box` runs apps in
[QuickJS-ng](crates/platform/engine/README.md), under the MIT licence, with
[SQLite](https://sqlite.org/copyright.html), in the public domain, compiled into
a WebAssembly file kept beside its licences.

The chimes a smart speaker plays when a request worked or failed are the
success and error cues of [Cuelume](apps/core/sounds/README.md)'s `press`
theme, under the MIT licence, rendered into files.

The wave that shows a voice draws the curves of
[siriwave](packages/ui-sdk/src/wave/README.md)'s classic style, under the
MIT licence.

The [footprints](apps/client/src/README.md#footprints-and-appliances) in a
room's line and the moving icons of appliances use Lucide's artwork, under
the ISC licence.

The website's [Reddit mark](apps/website/src/app/README.md) is by the
Simple Icons contributors, under CC0 1.0 Universal.

The [code of conduct](CODE_OF_CONDUCT.md) is the Contributor Covenant 3.0,
by the Organization for Ethical Source under CC BY-SA 4.0.
