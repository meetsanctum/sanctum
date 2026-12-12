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
| Environment | `environment` | Sensor and thermostat parts | Ranges for temperature and humidity, and how many thermostats heat        |
| Security    | `security`    | Contact and motion parts    | A summary of what is open, then the last 24 hours of motion, room by room |
| Switches    | `switches`    | Switch parts                | How many plugs and other switches are on                                  |
| Media       | `media`       | Media parts                 | How many TVs, speakers and others are playing                             |
| Buttons     | `buttons`     | Button parts                | No page: remotes are on their rooms' pages and in **Settings → Devices**  |

A power part, what a plug that measures draws, is in no category: it shows
on its device's page (see [What each part does](/devices/parts/#power)).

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
readings together on one tile. A thermostat that also measures shows only
its thermostat tile, with its readings on its device page.

Environment's page has a card for each reading, such as "Temperature
16.8–20.1°", and a **Thermostats** card while the home has any that
answer, such as "2 heating · 1 off". The temperature ranges over sensors
only: a thermostat's own temperature is where it sits, such as beside a
radiator, not the room's. In each room a thermostat comes before the
sensors. Home's Environment tile and the sidebar show the readings alone,
such as "16.8–20.1°".

A sensor that doesn't measure a room's air, such as one on a heating pipe
or in a fridge, can stay out of those summaries. Turn off **Include in room
summaries** on its **Settings** tab: its readings then count neither for its
room's temperature nor for Environment's ranges, and AI agents don't give
them as the room's. It keeps its tile, its readings and its history, and
its Readings tab says "Not counting for" its room, with **Change in
Settings**, which opens its Settings tab.

Home also shows the parts of any device you add to it. The status at the
top of Home summarises temperature or humidity, contacts, lights,
switches and how many media players are playing across the home, including
devices you haven't added to Home.

## Settings → Devices lists each device once

**Settings → Devices** lists categories with added devices or devices found
on your network, in the same order, with **Unknown Devices** last. Each row
counts its devices, after how many need attention, how many have an update
and how many were found that can be added. Choosing one opens a page with
only its devices, each with **Update** beside it when one is ready.
Choosing a device opens its detail on its **Settings** tab, over the list.
**Add devices** is on both pages.

## A device's Settings

Every device's detail ends with a **Settings** tab, whether it is opened
from its tile or from its row in **Settings → Devices**. Its cards are:

- **General:** its name, its room, and **Show as** where it can be shown as
  another type. The detail's **Add to Home** button, at the top, puts it on
  Home or takes it off.
- **Readings**, **Motion** or **Running and Finished**, for a device with
  settings of that kind.
- **Firmware and Connection:** its firmware's version and how an update or
  a check goes, **Update** when one is ready, **Check for update**,
  **Check connection**, and **Repair** where the device needs it. A check
  the device can't have is dimmed, with why.
- **History:** **Keep history**. Turning it off deletes what was kept, so
  Sanctum asks first.

**Remove device** is last, and asks first.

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
room's readings sits under the room name on Home, and at the top right of
the room's own page. On Home it opens with the room's temperature, from its
sensors; where the room has a thermostat, pressing the temperature opens
it. On the room's page, motion, open doors and windows and the humidity
show as symbols before the temperature; press them to see what they say in
words. While the thermostat heats
the temperature is orange with a flame, and while it cools blue with a
snowflake. A room with more than one thermostat takes the first by name
that heats or cools, and leaves out one that is offline. A room whose
sensors read no temperature shows its thermostat's instead.

| Type                         | Its tile says                                                                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Light                        | Its brightness, such as "80%", "On" for a light that doesn't dim, or "Off"                                                                                                                |
| Plug and switch              | "On" or "Off"                                                                                                                                                                             |
| Button                       | "Idle", or the press for a moment after one                                                                                                                                               |
| Motion sensor                | "Motion now", or "Quiet for 5 min"                                                                                                                                                        |
| Contact sensor, door, window | "Closed", or "Open for 12 min"                                                                                                                                                            |
| Media player, TV, speaker    | "Playing · The News", "Paused", "On · TV", "Off" or "Not playing"                                                                                                                         |
| Sensor                       | Its readings                                                                                                                                                                              |
| Thermostat                   | Its temperature, orange while it heats and blue while it cools; a screen reader hears what it does, such as "Heating to 21°", "Cooling to 24°", "Set to 20°", "Keeping 20 – 24°" or "Off" |
| Unknown device               | The name its driver gives it                                                                                                                                                              |

A tile says "Offline" when the device is marked offline, or "Not paired"
if the device has left its network. Some battery-powered devices that have
gone quiet say "Not heard from". A light or switch that doesn't confirm a
change says "Not responding". A sensor or thermostat that reports a reading
it can't have, such as a humidity of −2 % or a temperature below absolute
zero, says "Sensor error" where that reading would be, as in "Sensor error
· 5 lx", and its page on **Readings** says it under a dash. Such a reading
is never shown, charted or counted in a room's readings, and the next good
one clears the error. A reading counts as one it can't have outside
0–100 % for humidity, 0–200,000 lx for a light level and −50 to 100 °C for
a temperature.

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
   A thermostat has **Thermostat**: a dial with its temperature in the
   middle and its target on the ring, orange for heating and blue for
   cooling. Drag the dial, use the arrow keys on it, or press − and + to
   set a new target in the thermostat's steps; it is sent half a second
   after the last press, or when you let go of the dial. The power button
   under it turns the thermostat off and on again at the same target,
   where it can be turned off. A thermostat that can cool has a mode
   control there instead, with the modes it has: **Off**, **Heat**,
   **Cool** and **Auto**. In Auto it keeps the room between two targets,
   a knob on the ring for each, and the two under the temperature: press
   one to move it with − and +, and press it again to move both together.
   A target moved closer to the other than the thermostat allows pushes
   the other along.
2. **Playing**, what a media player plays, with its playback controls,
   its position, or **Live** under the bar for a live stream such as a
   radio station, and its volume. The controls sit at the foot of the
   page, and its picture takes the room above them: behind the title bar
   on an upright screen, as a card on a squarer one, and small beside the
   title where there's little room, so the volume shows without
   scrolling. While other players play the same stream, the line under
   its name says which. Press Space on this tab to play or pause. A player
   with power controls also has **Remote**, with its power.
3. **Motion**.
4. **Contact**, **Door** or **Window**, depending on how the device is shown.
5. **Readings**, with all the device's sensor readings. Every chart on it
   has its gridlines at the same heights, and each part lines up across
   the readings. A thermostat's heating shows behind the device's
   temperature in orange and its cooling in blue, each target as a dashed
   line in its colour, with how long it heated and cooled over the last 24
   hours. A radiator valve with no sensor charts
   the temperature it goes by.
6. Content from apps, such as a remote's **Presses**. Multiple app pages
   share a **From apps** tab.
7. **History** for the light or switch whose controls are shown, then,
   for a plug that counts its energy, **Energy**: what it used today and
   each of the last 7 days.
8. **Activity**, with what the device did and what was done to it.

A room tile opens the first tab. A category tile opens the tab for its
part. For example, a sensor tile under Environment opens **Readings**. If you
open an extra light or switch, the controls and **History** are for that
part. When there are more tabs than fit, they scroll sideways.
