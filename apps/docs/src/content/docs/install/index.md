---
title: Installing Sanctum
description: Take a Raspberry Pi, or another Linux machine, from nothing to a home with its first light in it.
sidebar:
  order: 1
---

Sanctum runs on a small computer in your home, and you use it from the Mac
app. This guide takes a Raspberry Pi, or another Linux machine, from nothing
to a home with its first light in it.

It asks for a terminal twice: the installer on the machine, and a few commands
to build the Mac app, which has no download.

## What you need

- **A machine that stays on.** A Raspberry Pi with at least 2 GB of memory,
  or another 64-bit machine (ARM, Intel or AMD) running Raspberry Pi OS
  (64-bit), Debian or Ubuntu. An old laptop with Debian or Ubuntu Server on
  it works too.
- **A Zigbee USB stick** that
  [Zigbee2MQTT supports](https://www.zigbee2mqtt.io/guide/adapters/). The
  Nabu Casa ZBT-2 and the Dresden Elektronik ConBee III are recognised by
  themselves; so are other Nabu Casa and Silicon Labs sticks and other
  ConBee ones.
  [Any other](/install/troubleshooting/#zigbee-does-not-start) takes one command.
- **A Mac with Apple silicon**, for the Mac app, with Git, Node.js 24 or
  newer and pnpm 10 to build it.
- **One home network** for the machine and the Mac: the same Wi-Fi or the
  cable behind it, not a guest network.

## 1. Prepare the machine

A machine that already runs Debian or Ubuntu can skip this step: open a
terminal on it, or one over SSH, and go on to step 2. If it has no `curl`,
as a fresh Debian may not, install it first:

```sh
sudo apt-get update
sudo apt-get install -y curl ca-certificates
```

On a Debian set up without `sudo`, become root with `su -` and leave `sudo`
out of the commands in this guide.

### A Raspberry Pi with a blank card

1. On your Mac, open [Raspberry Pi Imager](https://www.raspberrypi.com/software/)
   and choose **Raspberry Pi OS Lite (64-bit)**, listed under the other
   Raspberry Pi OS versions.
2. In Imager's settings for the system, set a hostname (say `sanctum`), a
   username and a password, your Wi-Fi if the Pi has no network cable, and
   turn on SSH.
3. Write the card, put it in the Pi and plug the Pi in. Its first start
   takes a few minutes.
4. From the Mac's Terminal, connect with the username and hostname you set:

   ```sh
   ssh you@sanctum.local
   ```

### An old laptop

Install Debian or Ubuntu Server on it from a USB stick, with the laptop on a
network cable or its Wi-Fi set up in the installer. Sanctum's installer then
keeps it awake with its lid closed.

## 2. Install Sanctum

On the machine, run:

```sh
curl -fsSL https://raw.githubusercontent.com/meetsanctum/sanctum/main/deploy/install.sh | sudo bash
```

It takes a few minutes, most of them downloading, and ends with:

```
==> Sanctum is running
Open the Sanctum app on your Mac: it finds your home on this network.
```

A Raspberry Pi may then say it restarts in 10 seconds, once, to turn on a
setting its system leaves off. Sanctum comes back by itself.

Running the command again is safe: it leaves a running Sanctum alone and
finishes an install that was cut short.
[What the installer changes](/install/what-the-installer-changes/) lists everything
it touches.

## 3. Plug in the Zigbee stick

Plug the stick into the machine. You can also do this after setting up
your home. Plug in one stick only. With several, Sanctum waits for you to
unplug the ones it shouldn't use.

## 4. Build the Mac app

On the host, read the Git commit the running core was built from:

```sh
sudo docker inspect sanctum-core --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'
```

On the Mac, replace `CORE_REVISION` with that commit:

```sh
git clone https://github.com/meetsanctum/sanctum.git &&
cd sanctum &&
git checkout --detach CORE_REVISION &&
pnpm install &&
pnpm --filter @meetsanctum/desktop package &&
open apps/desktop/release
```

The last line opens the folder with the disk image,
`Sanctum-<version>-arm64.dmg`: open it and drag Sanctum into Applications.

Built on your own Mac, the app opens without a warning. On a Mac it was
copied to, macOS holds it back the first time: System Settings → Privacy &
Security → Open Anyway lets it start.

When macOS asks whether Sanctum may find devices on your local network,
allow it. That is how the app finds your home.

## 5. Set up your home

1. Open Sanctum. Under **Choose your home** it lists **New home**, ready to
   set up. Choose it.
2. Enter your username and password, and your name and colour. If the app
   asks for the username and password first, choose **Continue** to enter
   your name and colour. Then choose **Set up**. You are the first person in
   the home.
3. If Sanctum shows a recovery code, copy it into a password manager or
   choose **Print** and keep the page with your important papers. If you
   forget your password, it lets you choose a new one. Then choose **Continue**.
4. The dashboard opens on **Set up your home**, three steps in any order:
   - **Set where the home is**, for the weather and for lights that follow
     daylight.
   - **Add your rooms**, so each device is named after the room it is in.
   - **Add lights, switches and remotes**. If the **Add Zigbee?** dialog
     appears, choose **Add**, then return to Home. Zigbee comes installed
     in Sanctum 0.1.0. If Zigbee isn't installed and you don't see the offer,
     [add Zigbee from Settings](/apps/adding-and-removing/#adding-an-app).
     Once Zigbee is running, choose **Add devices** from Home. If there is a
     **Zigbee** card, choose **Start**. Switch on or reset a new device as its
     instructions say.
     New devices can join for about four minutes. Each shows up as it joins,
     ready to name and put in a room.
     If the card says **Not set up**, see
     [Zigbee does not start](/install/troubleshooting/#zigbee-does-not-start).

Set your home up soon after installing. Until someone has, anyone on your
network who opens the app can.

On another Mac, the app lists your home by its name. Choose it, and Sanctum
asks **Who uses this device?** A person's own Mac chooses **Just me** and
signs in with their username and password. A Mac the household shares
chooses **Everyone at home**: it shows a code, and someone approves it from
a device that is already in, under Settings → Linked Devices → **Add a shared
device**.
