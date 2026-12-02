<p align="center">
  <img src="assets/brand/readme-hero.jpg" alt="Sanctum" width="100%">
</p>

<h3>A smart home for everyone</h3>

Sanctum's goal is to make it super easy and intuitive to make your home
smart. It runs your lights, sensors and automations on a small computer in
your home, such as a Raspberry Pi, and everyone in the household uses it from
the Mac app.

- **No internet needed.** It works without the internet and needs no cloud
  account.
- **Data stays local.** Your devices, automations and data stay at home,
  under your control.
- **Free & open source.** All of the code is in this repository;
  [Licences](#licences) has the details.

Sanctum is in pre-alpha. [Join the waitlist](https://meetsanctum.com) or
[follow on X](https://x.com/meetsanctum) for updates on the project.

![The Sanctum Mac app in dark mode: the Home dashboard with each room's moods and lights](assets/brand/readme-home.jpg)

## What it does today

**Lights and moods**

- Switch and dim lights from their tiles, and set colour, white and
  brightness from a light's page.
- Moods for every room, ready-made smart moods among them, previewed live as
  you edit them.
- Schedules that bring on a room's moods at the times you choose.
- Natural Light: lights that follow the sun's colour and brightness through
  the day, and step aside when someone sets them by hand.
- A room's lights come back the way they were when it turns on again.

![A light's page in the Sanctum Mac app, with its colours around the current one](assets/brand/readme-light.jpg)

**Devices**

- Pair Zigbee lights, plugs, switches, remotes and sensors for doors and
  windows, motion, temperature, humidity and light level from Settings.
- Add the ESPHome devices on your network, encrypted with their own keys:
  lights, plugs, buttons and their sensors.
- Choose what each button on a remote does; a new remote works from its
  first press.
- Firmware updates, a connection check and battery levels, gathered in
  Maintenance.
- Needs attention lists devices that dropped off, went offline or have no
  room, each with its fix.

**Automations**

- Automations that read as sentences: When, And, Then, with motion, doors
  and windows, light level, buttons, readings, times and days.
- Each automation's runs, step by step.

**Your home at a glance**

- A Home dashboard with your rooms, and pages for every room and for Lights,
  Switches, Environment, Presence, Security and Buttons.
- What the sensors read, where there's motion, whether a door or window is
  open and how many lights are on, at the top of every dashboard.
- A day and a week of history for every light, switch and sensor.
- The weather and sun times for where your home is.
- An activity log of what changed, and who or what changed it.

**Looks after itself**

- Updates from Settings, backed up first and rolled back when a new version
  isn't healthy.
- A status page for storage, memory, temperature and the network, with
  Restart, Shut down and Free up space.
- HTTPS on your home network, with your home's own certificate authority.
- The Mac app finds your home on the network and pairs with a code, for one
  person or as a device the household shares.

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
- **A Zigbee USB stick.** We currently recommend: Nabu Casa ZBT-2 or
  ConBee III.
- **A Mac.** The Sanctum app runs on Macs with Apple silicon.

### Set it up with your AI agent

The easiest way for now. An AI agent that can run commands on your computer
can guide you through the setup and do most of the typing. A few steps stay
with you, like writing the memory card and plugging things in. Give it this:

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

4. **Plug in the Zigbee stick.** Plug one stick into the Pi. It starts
   working by itself within a minute.
5. **Build the Mac app.** The app has no download for now, so your Mac builds
   it. It needs Git, Node.js 24 and pnpm 10. In a new Terminal window on the
   Mac:

   ```sh
   git clone https://github.com/meetsanctum/sanctum.git
   cd sanctum
   git checkout "$(git describe --tags --abbrev=0 origin/main)"
   pnpm install
   pnpm --filter @meetsanctum/desktop package
   open apps/desktop/release
   ```

   A folder opens with a disk image in it. Open the image and drag Sanctum
   into Applications.

6. **Set up your home.** Open Sanctum and let it find devices on your network
   when your Mac asks. It lists your new home: choose Set up, enter your
   name, a username and a password, and add your first light.

[The full guide](https://docs.meetsanctum.com/install/) has each step in more
detail, and what to do when one goes wrong.

### Easier ways are on the way

Getting Sanctum running is still a little complicated. A simpler setup is
being worked on. [Join the waitlist](https://meetsanctum.com) and you'll hear
when it is ready.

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

For speech Speech-to-Phrase doesn't know, the manager runs the Open Home
Foundation's [Wyoming Whisper](https://github.com/rhasspy/wyoming-faster-whisper)
image, under the MIT licence, with NVIDIA's
[Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3)
model under CC BY 4.0, which downloads the first time it starts.

The chimes a smart speaker plays when a request worked or failed are the
success and error cues of [Cuelume](apps/core/sounds/README.md)'s `press`
theme, under the MIT licence, rendered into files.
