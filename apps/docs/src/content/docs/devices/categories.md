---
title: Categories
description: The six categories that gather devices' parts, and how a room's page groups tiles by device.
sidebar:
  order: 3
---

Categories gather what's alike across the home: every light, every
sensor's reading, every door. Sanctum has six, and each holds one or two
kinds of part:

| Category    | Id            | Holds                       | Its page also has                                                         |
| ----------- | ------------- | --------------------------- | ------------------------------------------------------------------------- |
| Lights      | `lights`      | Light parts                 | How many are on, with **Turn all off**                                    |
| Environment | `environment` | Sensor and thermostat parts | Ranges for temperature and humidity                                       |
| Security    | `security`    | Contact and motion parts    | A summary of what is open, then the last 24 hours of motion, room by room |
| Switches    | `switches`    | Switch parts                | How many plugs and other switches are on                                  |
| Media       | `media`       | Media parts                 | How many TVs, speakers and others are playing                             |
| Buttons     | `buttons`     | Button parts                | No page: remotes are on their rooms' pages and in **Settings → Devices**  |

The sidebar lists the categories in this order under Categories, all but
Buttons, while they have at least one part. Beside the name it shows the
category's status, such as "2 on" or "19.5–21.5°", or a problem, such as
"Offline" or "No readings". A category at rest shows only its name: Home's
status tiles say "All off", "All closed" or "Not playing", but the sidebar
leaves them out. Security says only whether anything is open, never where
there is motion: motion shows room by room, on Security's page and under
each room's name. A home whose Security has motion sensors but no door or
window sensors has no Security tile on Home.

A category's page groups its parts by room. Parts from unassigned devices
in the category appear under **No room**.

## A device shows in every category it fits

A device with parts of two kinds shows in two categories. A motion sensor
that measures the light level is under Security for its motion and under
Environment for its light level. Environment shows a device's sensor
readings together on one tile.

Home also shows the parts of any device you add to it. The status at the
top of Home summarises temperature or humidity, contacts, lights,
switches and how many media players are playing across the home, including
devices you haven't added to Home.

## Settings → Devices lists each device once

**Settings → Devices** lists categories with added devices or devices found
on your network, in the same order, with **Unknown Devices** last. Each row
counts its devices, after how many need attention, how many have an update
and how many were found that can be added. Choosing one opens a page with only its devices,
where you rename them, move them to another room, update and remove them.
**Add devices** is on both pages.

Under a category's devices, **Found on Your Network** lists the devices of
that kind your apps found and you haven't added. Press **Add** beside one:
a dialog asks what its app needs, such as a key or the codes a TV shows,
adds it, then lets you name it and choose its room. If its app isn't
running, or stops or restarts while the dialog is open, the dialog says so
at once. **Open** with the app's name takes you to that app's page in
Settings, which says why, and **Add again** starts over once the app is
back. A device its app can't add, such as a HomePod, shows **Not
supported** in place of **Add**. A device whose app doesn't say what it is
waits under **Unknown Devices** until you add it.

There a device is in one category, the one for its
[type](/devices/types/). A motion sensor that measures the light level
is under Security.

## A room's page groups tiles by device

A room's page lists the categories in the same order, with **Unknown
devices** last if the room has any. Each device has a main tile in the
section for its [type](/devices/types/). Extra lights or switches on the
same device get their own tiles.

| Device                                                          | Main tile         |
| --------------------------------------------------------------- | ----------------- |
| A light with a button and a temperature sensor                  | Under Lights      |
| A motion sensor that measures the light level                   | Under Security    |
| A contact sensor shown as a door that also measures temperature | Under Security    |
| A device registered as a sensor that also switches a relay      | Under Environment |

The main tile shows the state for the device's type. A summary of the
room's readings sits under the room name.

| Type                         | Its tile says                                                              |
| ---------------------------- | -------------------------------------------------------------------------- |
| Light                        | Its brightness, such as "80%", "On" for a light that doesn't dim, or "Off" |
| Plug and switch              | "On" or "Off"                                                              |
| Button                       | "Idle", or the press for a moment after one                                |
| Motion sensor                | "Motion now", or "Quiet for 5 min"                                         |
| Contact sensor, door, window | "Closed", or "Open for 12 min"                                             |
| Media player, TV, speaker    | "Playing · The News", "Paused", "On · TV", "Off" or "Not playing"          |
| Sensor                       | Its readings                                                               |
| Unknown device               | The name its driver gives it                                               |

A tile says "Offline" when the device is marked offline, or "Not paired"
if the device has left its network. Some battery-powered devices that have
gone quiet say "Not heard from". A light or switch that doesn't confirm a
change says "Not responding".

On a tile that can switch something on or off, press the round icon to
toggle it. On a media player's tile, the icon plays or pauses where the
player supports it. Press the rest of the tile to open the device. Each
extra light or switch has a tile named after its part, so a module with two
relays has two tiles.

Only a button's tile lights up when it is pressed. A light that has a
button goes on showing whether the light is on.

## Opening a device

Opening a device shows the tabs that apply to it, in this order.

1. Light or switch controls. A light can have **Colour** or **White**
   followed by **Brightness**, depending on its features. **Power** appears
   when neither control applies.
2. **Playing**, what a media player plays, with its playback controls and
   position, or **Live** under the bar for a live stream such as a radio
   station. Press Space on this tab to play or pause. A player with power
   controls also has **Remote**, with power above any volume steps. Other
   players with volume or mute controls have them under **Volume**.
3. **Motion**.
4. **Contact**, **Door** or **Window**, depending on how the device is shown.
5. **Readings**, with all the device's sensor readings.
6. Content from apps, such as a remote's **Presses**. Multiple app pages
   share a **From apps** tab.
7. **History** for the light or switch whose controls are shown.
8. **Activity**, with what the device did and what was done to it.

A room tile opens the first tab. A category tile opens the tab for its
part. For example, a sensor tile under Environment opens **Readings**. If you
open an extra light or switch, the controls and **History** are for that
part. When there are more tabs than fit, they scroll sideways.
