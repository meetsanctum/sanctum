---
title: Device types
description: Every type of device Sanctum knows, what each needs, what it is called and where it shows.
sidebar:
  order: 2
---

A device's type is what the whole device is. Sanctum knows the types below
and no others. A device that fits none of them is an unknown device.

## Every type

| Type             | Id                | What it is                                              | Needs       | Example name in the Office | On a room's page |
| ---------------- | ----------------- | ------------------------------------------------------- | ----------- | -------------------------- | ---------------- |
| Light            | `light`           | A bulb, a strip, a lamp                                 | Light       | Office Light               | Lights           |
| Thermostat       | `thermostat`      | A wall thermostat or a radiator valve                   | Thermostat  | Office Thermostat          | Environment      |
| Smart speaker    | `smart-speaker`   | A speaker that listens for its wake word                | Microphones | Office Speaker             | Media            |
| Media player     | `media-player`    | A TV box, or anything else that plays                   | Media       | Office Media Player        | Media            |
| TV               | `tv`              | A media player on a TV                                  | Media       | Office TV                  | Media            |
| Speaker          | `speaker`         | A speaker that only plays, shown as one                 | Media       | Office Speaker             | Media            |
| Plug             | `plug`            | A plug that switches what is plugged into it            | Switch      | Office Plug                | Switches         |
| Switch           | `switch`          | A relay or wall switch                                  | Switch      | Office Switch              | Switches         |
| Air purifier     | `air-purifier`    | An air purifier                                         | Switch      | Office Air Purifier        | Switches         |
| Coffee machine   | `coffee-machine`  | A coffee machine                                        | Switch      | Office Coffee Machine      | Switches         |
| Dehumidifier     | `dehumidifier`    | A dehumidifier                                          | Switch      | Office Dehumidifier        | Switches         |
| Fan              | `fan`             | A fan                                                   | Switch      | Office Fan                 | Switches         |
| Heater           | `heater`          | A heater                                                | Switch      | Office Heater              | Switches         |
| Dishwasher       | `dishwasher`      | A dishwasher                                            | Switch      | Office Dishwasher          | Switches         |
| Dryer            | `dryer`           | A tumble dryer                                          | Switch      | Office Dryer               | Switches         |
| Washing machine  | `washing-machine` | A washing machine                                       | Switch      | Office Washing Machine     | Switches         |
| Freezer          | `freezer`         | A freezer                                               | Switch      | Office Freezer             | Switches         |
| Fridge           | `fridge`          | A fridge                                                | Switch      | Office Fridge              | Switches         |
| Router           | `router`          | A router                                                | Switch      | Office Router              | Switches         |
| Appliance        | `other-appliance` | Any other appliance, named by the household             | Switch      | Office Aquarium            | Switches         |
| Always-on device | `other-stays-on`  | Anything else that is always on, named by the household | Switch      | Office NAS                 | Switches         |
| Button           | `button`          | A remote or wall button                                 | Button      | Office Button              | Buttons          |
| Motion sensor    | `motion`          | A sensor that sees movement                             | Motion      | Office Motion Sensor       | Security         |
| Contact sensor   | `contact`         | A sensor that says whether something is open            | Contact     | Office Contact Sensor      | Security         |
| Door             | `door`            | A contact sensor on a door                              | Contact     | Office Door                | Security         |
| Window           | `window`          | A contact sensor on a window                            | Contact     | Office Window              | Security         |
| Sensor           | `sensor`          | A sensor that measures                                  | Sensor      | Office Temperature Sensor  | Environment      |
| Unknown device   | `unknown`         | A device with no part Sanctum can use                   | Nothing     | Unknown Device             | Unknown devices  |

**Needs** is the part a device must have to be of that type. A driver can
declare a device with a light part as a light even if it also has a button
or a temperature sensor.

## How a device gets its type

The driver that brings the device in says what it is. When the driver
knows no more than the device's parts, the type is the first of these that
the device has a part for: light, thermostat, smart speaker, media player, switch,
button, motion sensor, contact sensor, sensor. A device with no parts is
unknown. For example:

- a light that also plays media is a **light**;
- a thermostat that also measures the room or has a relay is a
  **thermostat**;
- a media player with microphones is a **smart speaker**;
- a media player that also has a button or a switch is a **media player**;
- a relay that also has a button is a **switch**;
- a motion sensor that also measures is a **motion sensor**;
- a contact sensor that also measures is a **contact sensor**.

Only the driver can identify a plug or an appliance. The household
chooses whether to show a device as a door, window, TV, speaker, light or
appliance.

## Plug or switch

A plug and a switch have the same part: they turn on and off. Only the
driver can tell them apart, from what the device says of itself, such as a
model called "Smart plug". When it can't tell, the device is a switch.

## A plug or switch shown as a light

A plug or switch that powers a lamp can be shown as the light it is. In
**Settings → Devices**, open **Switches**, then the device's menu, and
choose **Show as**. The options are **Plug** (or **Switch**) and **Light**.
Shown as a light, it is an on/off light everywhere: it is named "Office
Light", shows under Lights, and turns on and off with the room's lights,
its moods and the apps that use lights. Commands that set a brightness or a
colour don't reach it, as they don't reach any on/off light; a brightness
of 0 turns it off.

Its driver still sees the switch it registered and switches it as before,
and its history carries on through the change. The choice can be changed
back at any time, from its menu under **Lights**.

## A plug or switch shown as an appliance

A plug or switch can also be shown as the appliance it powers. Its **Show
as** opens a dialog of every choice: **Plug** (or **Switch**) first, then
**Light**, the **Appliances** and **Always on**. A choice is saved as it
is picked. A plug shown as a fan in the Office is the "Office Fan", with a
fan's icon, under **Switches**.

An appliance is a type like any other: a driver may say a device is a fan,
a washing machine or a fridge, and that device looks and acts as a plug
shown as one does. What each does on its tile:

- **Fan, heater, coffee machine, air purifier, dehumidifier, appliance:**
  the tile's round switches it, and it turns White while on.
- **Washing machine, dryer, dishwasher:** the tile opens the device's page,
  where it is switched, so that a tap never cuts a programme short. It
  turns White while on, or, on a plug that measures, while it runs a
  programme (see [Running and finished](#running-and-finished)).
- **Fridge, freezer, router, always-on device:** the tile opens the
  device's page too, and never turns White: being on is what it is for.
  The page has no round to press, but **Turn off…**, which asks first and
  says what turning it off does. While it is off, its tile is faded and
  **Settings → Needs Attention** lists it, with **Turn on**. It is never
  counted in "2 on", and an AI agent turns it off only once you say yes.
  Where its plug has a setting for how it starts after a power cut, as many
  Zigbee plugs do, Sanctum sets it to start on while it is shown as one,
  and puts back what it was once it isn't.

**Other**, at the end of the **Appliances** and of **Always on**, is for what
the list has no type for. Picking it asks "What is it?", and the answer
names the device after its room: "Aquarium" in the Living Room is the
"Living Room Aquarium". A driver never says Other.

## Running and finished

A washing machine, a dryer or a dishwasher on a plug that measures says
whether it runs a programme, from what the plug draws. Each type has its own
rule, so nobody sets a threshold:

| Type            | Running once it draws | Finished once it stays under | for    |
| --------------- | --------------------- | ---------------------------- | ------ |
| Washing machine | over 10 W for 1 min   | 5 W                          | 5 min  |
| Dryer           | over 50 W for 1 min   | 5 W                          | 3 min  |
| Dishwasher      | over 10 W for 1 min   | 5 W                          | 20 min |

The wait before Finished outlasts a machine's pauses: a washing machine's
soaks, a dryer's tumbles against creases, a dishwasher's quiet drying.

- **The tile** turns White while it runs and says how long, "Running · 42
  min". Then it says "Finished" for 12 hours, or until the next programme
  starts, then "Not running". It says "Off" while the plug is off.
- **The notification bar** on Home and on the machine's room's page says
  how long it has run, "Bathroom Washing Machine · 42 min". Once it
  finishes it says "Finished" behind a green check for 5 minutes, so
  someone who steps up to a screen soon after still sees it. Pressing it
  opens the machine's page, and the Finished then leaves every screen.
- **Its page** says when it finished: "Finished at 14:32".
- **Automations** can start as it starts or as it finishes, such as "When
  Bathroom Washing Machine finishes, announce 'The washing is done' in the
  kitchen". A programme cut short, with the plug turned off, hasn't
  finished.
- **Activity** has an entry for each programme that finishes, with how
  long it ran.

A machine that draws a few watts while idle, as with its display on,
finishes a little above that: its finished line is 3 W over what it drew
while idle over the last hour, where that is above its type's 5 W, and
always under its running line.

Where the type's rule doesn't fit a machine, open **Settings → Devices**,
then the device's menu, and choose **Running and finished…**. It says what
the plug draws now, and offers **Running above**, **Finished below** and
**Finished after**, each a short list: 2 to 100 W, and 1 to 60 minutes. A
change applies at once, and **Use defaults** puts back the type's values.
A finished line of your own takes the place of the learnt one. The item is
dimmed, with why, for a plug that doesn't measure power. Activity says who
changed them.

Turning the plug off while a programme runs ends it, with no Finished. A
reading the plug doesn't give, as while it is offline, changes nothing. A
plug that doesn't measure has none of this: its tile says On or Off.

## Door and window

A contact sensor can be shown as a door or window. In **Settings → Devices**,
open **Security**, then the device's menu, and choose **Show as**. The options are **Contact
sensor**, **Door** and **Window**. A door in the Office is automatically
named "Office Door" and shows as open or closed like any contact sensor.

Only the household chooses Door or Window; a driver never says them. The
choice can be changed back at any time, and the device stays a contact
sensor underneath.

## TV and speaker

A media player can be shown as a TV or a speaker, as a contact sensor can
be shown as a door: in **Settings → Devices**, open **Media**, then the
device's menu, and choose **Show as**. A TV box in the Living Room shown as a TV is the
"Living Room TV"; a speaker shown as a speaker is the "Living Room
Speaker".

Its driver may start a new one shown as either, where it knows which it is:
an Apple TV comes in shown as a TV. **Show as** changes it like any other.

A speaker with microphones is a smart speaker, whatever its driver. Its
name ends in "Speaker" too, as in "Office Speaker".

## Sensors are named by what they measure

A sensor's automatic name says what it measures.

| It measures            | It is called       |
| ---------------------- | ------------------ |
| Temperature            | Temperature sensor |
| Humidity               | Humidity sensor    |
| Light level            | Light sensor       |
| More than one of these | Environment sensor |

So a sensor in the Office that measures temperature and humidity is the
"Office Environment Sensor".

A motion sensor or contact sensor that also measures still takes its name
from its type. For example, a motion sensor that measures the light level
is still "Office Motion Sensor".

## Unknown devices

A device with none of the parts Sanctum knows is an unknown device. It
still belongs to the household: it can be named, put in a room and removed.
Its automatic name starts from "Unknown Device" in any room and uses the
same numbering as other devices. On a room's page it sits under **Unknown
devices**, after the category sections, with the name its driver gives it
underneath.

## Names

Sanctum names a device after its room and its type, with each word starting
with a capital: "Office Light". A device in no room goes by its type alone:
"Light". When another device already has the name, Sanctum adds a number
from 2: "Office Light 2".

The name follows the device. Moved to the Kitchen, the Office Light becomes
the "Kitchen Light", and shown as a door, the Office Contact Sensor becomes
the "Office Door". A device keeps its number while it is free, so removing
the Office Light doesn't rename the Office Light 2.

A name the household gives a device stays as it is: Sanctum no longer
renames it. Clearing that name hands the device back to Sanctum's naming.
