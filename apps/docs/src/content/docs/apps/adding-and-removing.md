---
title: Adding and removing apps
description: Add an app, turn one off for a while, remove one, and what happens to its data.
sidebar:
  order: 2
---

## Adding an app

1. Open **Settings → Apps**. Under **Add Apps**, choose **Add** beside the
   app you want.
2. The sheet shows what the app adds to your home, how much memory it can
   use and the permissions it needs or asks to start with, together with
   the reason for each.
3. Choose **Add** followed by the app's name, such as **Add Weather**. The
   app opens, as it does from **Apps**: its own page, where it gets going,
   or for an app without one, such as a driver, a page that says what it
   does. Its settings stay in **Settings → Apps**.

**Add Apps** doesn't show when your home already has every app.

### When an app can't be added

The sheet's title says what's wrong, and its button, in place of **Add**,
takes you to where you can fix it:

- **Not enough storage**, as in "Not enough storage for Weather". The sheet
  says how much to free up. That can be more than the app needs, because
  Sanctum keeps some storage free for updates and for the data your other
  apps may still add. **Free up space** opens **Settings → System** at its
  **Storage** card, which shows what takes the storage and can remove old
  versions.
- **Not enough memory.** Turn off an app you don't use to make room.
  **Show apps** opens **Settings → Apps**, where each app's settings end
  with **Turn off**.
- **The app needs a newer Sanctum**, or **the app is out of date**, when a
  newer version of it comes with an update of Sanctum. **Update Sanctum**
  opens **Settings → System** at its **Updates** card. Once Sanctum is
  updated, add the app.

### Zigbee, ESPHome and Shelly

You don't have to look for these:

- **Zigbee.** If the Zigbee app isn't installed, plugging a supported stick
  into Sanctum's computer brings up an offer on connected devices in your
  home. Choose **Add** or **Cancel**. If someone cancels the offer,
  it closes on every device and stays closed while the stick stays plugged
  in. You can still add Zigbee from **Settings → Apps** under **Add Apps**.
- **ESPHome.** If the ESPHome app isn't installed, Sanctum can offer it
  when it finds ESPHome devices on your network. In **Add devices**, the
  **ESPHome** card says how many it found, such as "2 ESPHome devices found".
  Choose **Add ESPHome** on the card, then **Add ESPHome** in the sheet.
  Sanctum takes you to **Devices found**, where you can add the devices as
  the app finds them. If ESPHome is already running, choose **Devices found**
  directly in **Add devices**.
- **Shelly.** Sanctum offers Shelly the same way when it finds Shelly
  devices on your network. [Shelly](/devices/shelly/) says what each
  device becomes.

## Turning an app off

Turning an app off stops it for a while, without removing it. Open its
settings and, at the end of the page, choose **Turn off** with the app's
name, such as **Turn off Weather**. Sanctum first says what will go, for
example that the app's card leaves Home or that its devices go offline.

While it's off, the app uses no memory. Everything it had stays, so
choosing **Turn on** brings it all back.

## Removing an app

Open the app's settings and choose **Remove** followed by its name, such
as **Remove Zigbee**, at the end of the page. Before you confirm, Sanctum
says what goes with the app:

- The devices it brought in, such as every Zigbee light for the Zigbee app.
- Its cards on Home, and what it shows in rooms.
- Any active automations that use it, which turn off and say the app is
  missing.

Moods is part of Sanctum, so it can't be removed or turned off.

### Its data is kept for 30 days

After you remove an app, Sanctum keeps its data for 30 days. If you add the
app back within that time, it gets back its settings and the permissions
you chose. For Zigbee or ESPHome, its devices come back with their rooms
and history. Automations that removal turned off can turn back on by
themselves if they still have everything they need and nobody changed them.

Under **Add Apps**, a removed app shows the date until which its data is
kept. To delete it sooner, choose the button under the app, such as
**Delete Zigbee's data now**. This can't be undone, so Sanctum asks first.
Adding the app back afterwards starts it from scratch.

Deleting an app's data also removes the devices it brought in, so if you
add the app back, add its devices again. When Zigbee's data
is deleted, now or once its 30 days are over, the Zigbee network is erased
too, unless another app still uses it. If the network is erased, you also
have to pair every Zigbee device again.
