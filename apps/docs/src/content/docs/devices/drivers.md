---
title: For driver apps
description: What a driver app tells Sanctum about each device, how it picks the device's type, and what Sanctum checks.
sidebar:
  order: 6
---

A driver is an app that brings devices in, such as Zigbee or ESPHome. It
talks to the devices in their own language and tells Sanctum about each one
in Sanctum's: its parts and its type. This page is for whoever writes or
changes a driver.

## What a driver says about a device

A driver registers each device with `ctx.devices.register` and registers it
again when its registration details change. Use `ctx.devices.report`
for changes in availability, part state or battery level.

- **`key`** is the driver's stable id for the device.
- **`name`** is the device's own name or a description such as its model.
  Sanctum keeps it alongside the [household's device name](/devices/types/#names).
- **`type`** is one of the [device types a driver can declare](/devices/types/#how-a-device-gets-its-type).
- **`capabilities`** lists the device's parts. Each has a unique `id`, a
  [`kind`](/devices/parts/) and any `features` it needs, such as whether a
  light dims.

The driver can also include `manufacturer`, `model` and `firmware`, and say
whether it can check the device's state (`probe`) or make it identify itself
(`identify`).

Registering again with the same driver and key updates the device. It keeps
its room and any name the household gave it. Its automatic name can change
with its type or what it measures. Sanctum keeps the household's
**Show as** choice and uses it whenever the registered type supports it.

## Picking the type

The driver picks the type, since it knows what the device says of itself.
When the protocol only tells you what parts the device has, pass their kinds
to `deviceTypeOf`. It uses the
[matching order](/devices/types/#how-a-device-gets-its-type) to pick a type.

A driver can declare `plug` for a device with a switch. The Zigbee driver
does this for a device with a switch and no light when its registered name
or model contains a word such as plug, outlet or socket. ESPHome also
requires a switch and no light. It uses `plug` if all its switches are
classed as outlets, or if none has a class and the name or model matches
the same words.

A plug or a switch stays what its driver declared, with its switch, even
where the household
[shows it as a light](/devices/types/#a-plug-or-switch-shown-as-a-light):
Sanctum serves it to everyone else as an on/off light and hands the driver
its commands as the switch's.

A device that is an appliance, such as a smart fan, a washing machine or a
fridge with a switch, can be declared as that appliance's type: `fan`,
`washing-machine`, `fridge` and the others in the
[list of types](/devices/types/#every-type), all but the two Others, which
only the household picks. It then looks and acts as a plug shown as one
does, with no **Show as**. Each needs a switch.

For a contact sensor, declare `contact`. The household can
[choose to show it as a door or window](/devices/types/#door-and-window).

Declare `smart-speaker` for a device with a microphones part (`audio`),
which is what makes it one, or `media-player` for another playback
device. The household can
[show a media player as a TV or a speaker](/devices/types/#tv-and-speaker).

Where the driver knows more than the type says, it can give a new device's
first **Show as** with `shownAs`, one its type lists: the Apple Home Devices
app registers an Apple TV box as a `media-player` shown as a `tv`. Sanctum
takes it only when the device first comes in; after that the choice is the
household's, and later registrations leave it. A found device can say the
same `shownAs`, so **Add devices** shows it as it will be.

## What Sanctum checks

Sanctum takes the driver's word for the type, as long as the device has the
part that type needs. A light must have a light part; a motion sensor a
motion part. An unknown device must have no parts at all: a device with
parts Sanctum can use is never unknown.

A registration that doesn't fit is refused, and the device isn't brought
in or updated. The driver gets an error saying that it registered a device
Sanctum can't take.

## Parts, the way Sanctum wants them

- **One thing per part.** A sensor that measures temperature and humidity
  is two sensor parts. A module with two relays is two switch parts.
- **IDs that read well after the device's name.** When a device has
  multiple light or switch parts, their tiles show the part ID after the
  name, for example "Hallway Switch left" and "Hallway Switch right".
  IDs use up to 32 lowercase letters, digits, hyphens or underscores and
  start with a letter or digit.
- **Standard units.** Report temperature in degrees Celsius, relative
  humidity in percent and light levels in lux. Convert the device's
  readings before reporting them if it uses other units.
- **Presses as they happen.** A button's presses go to `ctx.devices.press`,
  one call for each press, never as state. A hold ends with
  `ctx.devices.release` when the button is let go.
- **Pictures by their hash.** A media player's picture of what it plays goes
  to `ctx.blobs.put`, a still JPEG, PNG or WebP of up to 700 KB and 4096 px
  on each side. The call returns a hash the player reports as
  `media.artwork`. Resize oversized pictures and use a still frame from an
  animation. If there is no suitable picture, report what plays without
  `media.artwork` so the shell shows its own placeholder. The core keeps a
  picture in memory while any of that driver's device states name it and
  for a minute after the last one stops. Report the state that names a new
  picture within a minute of putting it. The core keeps at most 16 MB and
  128 pictures per driver and can drop the oldest unnamed pictures sooner to
  make room. Put a picture again when the driver starts or when it names a
  picture its devices stopped naming.
- **A picture's address.** Where the source gives the picture of what plays
  an `https` address, such as a music service's cover, report it as
  `media.artworkKey`, with or without `media.artwork`. Players that report
  the same address share one picture: when one of them reports the address
  with its picture, the core fills that picture in for the others that
  report the address alone, whichever driver brings them. The driver's own
  picture comes first; another driver's counts against its 16 MB and 128
  pictures, and none is filled in once it would have to let its own go.
  Report the address exactly as the source gives it. Leave it out where the
  source gives no `https` address, or one with a name, password, query or
  fragment: the address is kept and shown with the player's state.

## Devices that are always on

A fridge, a freezer, a router or another always-on device is shown as one so that nothing turns it
off by accident ([always on](/devices/types/#a-plug-or-switch-shown-as-an-appliance)),
and a power cut shouldn't either. A driver whose devices have a setting for
how they start after a power cut can have `driver.staysOn`. Sanctum hands it
every one of its devices that is always on, each by its key with the switches or
lights it is switched by. It does this as the driver starts, each time a
device joins or leaves them, and again 30 seconds after a call that failed.

Set each of those to start on, and put every other device you set back as
it was before. The driver hears the whole list each time, so it keeps what
each device had before it set it, and sets only what differs. A device
without such a setting is left as it is.

## In the code

The types, categories and parts are defined in `@meetsanctum/app-sdk`
(`packages/app-sdk/src`), which every driver builds on:

| File                     | Holds                                                   |
| ------------------------ | ------------------------------------------------------- |
| `device-types.ts`        | The types, what each needs, their names, `deviceTypeOf` |
| `device-categories.ts`   | The categories and the kind of part each holds          |
| `devices.ts`             | The parts: what each can do, says and is asked          |
| `device-registration.ts` | What a driver registers, and the check of its type      |
| `device-shown-as.ts`     | What a device starts shown as, and those that stay on   |
| `media.ts`               | The media part: what a player can do, says and is asked |
| `audio.ts`               | The microphones part: muting, and the wake word heard   |
| `listening.ts`           | A smart speaker's request: its sound and its steps      |
| `blobs.ts`               | Pictures a driver hands over, and their limits          |

The Zigbee and ESPHome drivers, in `catalog/apps/zigbee` and
`catalog/apps/esphome`, show both ways of picking a type: by the parts, and
by what the device says of itself for a plug.
