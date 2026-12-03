---
title: Apple TV
description: Adding an Apple TV with the two codes it shows, what Sanctum can do with it, and taking Sanctum off it again.
sidebar:
  order: 6
---

The Apple Home Devices app brings Apple TVs into Sanctum as media players.
Sanctum shows what one plays, plays and pauses it, skips and moves within
what plays, and turns it on and off. An Apple TV is added shown as a TV,
under TVs in the Media category; **Show as** in its settings shows it as a
media player instead.

Any Apple TV from the Apple TV HD on works, on the same network as Sanctum.
The same app brings in [HomePods](/devices/homepod/).

## What Sanctum shows

While the Apple TV plays something, Sanctum shows what it is, the app it
plays in, how far along it is, and its picture where the app gives one. How
much each app tells differs:

- The TV app tells the title and gives a picture.
- YouTube tells the title and the channel, without a picture.
- Netflix tells only that it plays.

An app doesn't take every control at every moment, and the buttons it doesn't
take are dimmed while it is open: Netflix, for one, doesn't skip to the next or
the previous. A press that still doesn't go through turns red for a moment, and
shakes when **Reduce motion** is off. Netflix doesn't say how far along it is
either, so there's no point in it to move to.

The volume buttons work where the Apple TV passes the volume on to the TV or
its speakers over HDMI. Where the TV's remote sets the volume by infrared,
the Apple TV can't, and the buttons are dimmed.

An Apple TV with tvOS 27 tells Sanctum when it's turned on with its own
remote. One with tvOS 26 shows as off in Sanctum until something plays on
it.

## Adding an Apple TV

1. Open **Settings → Devices**, then **Media**. The Apple TV is listed
   under **Found on Your Network**, with the name it has in its own
   settings, such as "Living Room", and its model. It's in **Add devices**
   too.
2. Press **Add**. The TV shows a four-digit code. Type it in and press
   **Continue**.
3. The TV then shows a second code. Type that in too. It lasts about 35
   seconds; if it runs out, press **Show a new code**.

Once both codes match, the Apple TV is added. Name it, choose its room and
press **Done**.

If adding says the TV didn't let Sanctum pair, open **Settings** on the TV,
then **AirPlay and HomeKit**, and allow access to everyone on the same
network.

## When it's no longer paired

If Sanctum's pairing is removed on the TV, or the TV is reset, Sanctum says
the TV is no longer paired with it, under **Needs Attention** in Settings.
Press **Repair**: the TV shows the same two codes as when it was added.
Sanctum keeps trying the TV in the meantime, so if the TV takes the pairing
again, the problem clears by itself.

## Removing it

Removing the Apple TV in Sanctum forgets its pairing, but the TV still lists
Sanctum. To take Sanctum off the TV too, open **Settings** on the TV, then
**Remotes and Devices**, then **Remote App and Devices**, and remove
Sanctum.
