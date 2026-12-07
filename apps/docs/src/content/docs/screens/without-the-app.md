---
title: Devices without the app
description: Show Sanctum in a web browser on a wall display or another device that can't run the app.
sidebar:
  order: 3
---

A device that can't run the Sanctum app, such as a wall display, can show
Sanctum in its web browser. Once it's added, it's a shared device: it shows
and does what any device of the household's does, without anyone signing in
on it.

These devices connect without encryption, because their browsers can't
trust your home's own certificate. Other devices on your home's network
could see what they show. So they're off until someone allows them, and
only devices on your home's network can connect.

## Allowing them

1. Open **Settings → Linked Devices → Devices without the app**, on a
   device that is already in.
2. Turn on **Allow devices without the app**. Sanctum restarts to apply it,
   which takes a few seconds.

The page then lists the address to open, such as
`http://192.168.1.152:4140`. Give Sanctum a fixed address in your router,
so devices keep finding it there.

## Adding a device

1. On the device, open the address in its web browser.
2. The device shows a code.
3. On a device that is already in, choose **Enter a code** on the Devices
   without the app page, or **Add a shared device** under Linked Devices,
   then **Without the app**, and enter the code.

The device is listed under **Linked Devices** as a web browser, with where
it connects from. After Sanctum updates, it loads the new version by
itself.

## Displays that ask for Home Assistant

Some wall displays, such as Shelly's, connect only to Home Assistant. For
them, turn on **Connect as Home Assistant** on the same page. Sanctum
restarts again, and the page lists a second address, such as
`http://192.168.1.152:8123`. Enter it where the display asks for Home
Assistant, and it shows Sanctum's code as any other device does.

If another app, such as Home Assistant itself, already uses port 8123 on
Sanctum's computer, the switch says so: stop that app, then try again.

A wall display is often slow. [Reduce effects](/screens/effects-and-motion/)
makes Sanctum faster there.

## Stopping them

Turn off **Allow devices without the app**. If some are added, Sanctum asks
first and names them. They stay added, and show Sanctum again when you
allow these devices again. **Connect as Home Assistant** goes off too, so
turn it on again for displays that ask for Home Assistant. To remove one
for good, choose it in **Settings → Linked Devices**, then **Sign out** in
its details.
