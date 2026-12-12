---
title: When something isn't right
description: What to do when the installer stops, the Mac app finds no home or Zigbee does not start.
sidebar:
  order: 3
---

## The installer stops

It says why in one sentence. The ones that take a step from you:

- **"Sanctum needs a 64-bit system."** On a Raspberry Pi, write the card
  again with Raspberry Pi OS (64-bit).
- **"Install Docker Engine with its Compose plugin"**, on a system other
  than Raspberry Pi OS, Debian and Ubuntu: follow
  [Docker's instructions](https://docs.docker.com/engine/install/) for it,
  then run the installer again.
- **"Could not download…"**: check the machine's internet connection, then
  run it again.
- **"Sanctum did not start within 15 minutes."** See what it was doing, and
  run the installer again once the cause is gone:

  ```sh
  sudo docker logs sanctum-manager
  ```

## The Mac app finds no home

It says "No home found on this network." and keeps looking, so a home that
appears later is listed by itself.

- Give the machine a few minutes after installing or restarting.
- Check that the Mac is on the same network as the machine, not a guest
  network, and that the router lets devices find each other.
- In System Settings → Privacy & Security → Local Network, check that
  Sanctum is allowed.
- On the machine, check that Sanctum runs. This lists `sanctum-manager` and
  `sanctum-core` among others:

  ```sh
  sudo docker ps
  ```

- A firewall on the machine has to let in UDP port 5353, which is how the
  app finds your home, and TCP port 4100, which is how it talks to it.
  Smart speakers fetch what Sanctum says on TCP port 4180, over plain HTTP
  from your home's network only.

## Nobody can sign in

If you forget your password and no one else at home can sign in, see
[If you forget your password](/people/forgotten-password/): a code made on
Sanctum itself is the last way back in.

## Zigbee does not start

Open **Apps → Zigbee → Zigbee adapter**. If the adapter is missing,
plug it back in and choose **Scan again**. If several are plugged in,
choose the one you want. Check the serial port to tell identical adapters
apart. If the type is unknown, look up your model in the
[Zigbee2MQTT adapter list](https://www.zigbee2mqtt.io/guide/adapters/).
Leave the baud rate and hardware flow control on Automatic unless your
adapter needs different settings. Saving interrupts Zigbee briefly.

To change adapters, select the new one and choose **Replace adapter**.
**Back up and replace** stops the bridge and copies its data before
switching. Keep the old adapter. The copy alone cannot transfer every
radio setting. Check [adapter migration support](https://www.zigbee2mqtt.io/guide/faq/#how-do-i-migrate-from-one-adapter-to-another)
before switching. You may need to pair devices again.

For initial setup from the command line, list the adapters on the machine:

```sh
sudo docker exec sanctum-manager node dist/cli.js coordinator
```

Then choose yours by its path, with the adapter type Zigbee2MQTT names for
it (`zstack`, `ember`, `deconz`, `zigate` or `zboss`):

```sh
sudo docker exec sanctum-manager node dist/cli.js coordinator choose /dev/serial/by-id/usb-… zstack
```
