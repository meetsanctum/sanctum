---
title: What each part does
description: The ten parts a device can have, what each one says and what it can be asked to do.
sidebar:
  order: 4
---

Each part of a device does one thing, and works the same whichever app
brings the device in: a Zigbee light and an ESPHome light are asked the
same things and say the same things.

Every part says what it can do when its device joins, such as whether a
light dims. Sanctum offers only what the part can do, so a light that can't
change colour has no colours to choose.

| Part        | Id           | It says                                                | It can be asked to                 |
| ----------- | ------------ | ------------------------------------------------------ | ---------------------------------- |
| Light       | `light`      | On or off, brightness, colour                          | Turn on or off, dim, change colour |
| Switch      | `switch`     | On or off                                              | Turn on or off                     |
| Sensor      | `sensor`     | One reading                                            | Nothing                            |
| Motion      | `motion`     | Motion or none                                         | Change its settings                |
| Contact     | `contact`    | Open or closed                                         | Nothing                            |
| Media       | `media`      | What it plays, and how loud                            | Play, pause, skip, set its volume  |
| Thermostat  | `thermostat` | Its mode, its targets, its temperature, what it does   | Change its mode, set a target      |
| Microphones | `audio`      | Whether they're muted, and when it heard its wake word | Mute or unmute them; announce      |
| Button      | `button`     | That it was pressed, and how                           | Nothing                            |
| Power       | `power`      | What it draws, and the energy it counted               | Nothing                            |

## Light

A light turns on and off. Depending on the light, it can also:

- **dim**, from 1% to 100%;
- **change its white**, from warm to cool, within the range the light has;
- **show a colour**.

A light can fade to a new state over a few seconds instead of jumping,
where its driver supports it.

Sanctum waits for the light to confirm each change. If the light never
does, its tile says "Not responding". A light that is off can be given the
brightness or colour it comes back on at: its tile then says, for example,
"Off · 40% when on".

## Switch

A switch turns something on and off: a relay, a plug, a wall switch. It
has nothing else.

## Sensor

A sensor part measures one thing:

| It measures | In              |
| ----------- | --------------- |
| Temperature | Degrees Celsius |
| Humidity    | Percent         |
| Light level | Lux             |

A device that measures two things has two sensor parts. Sanctum keeps every
reading in these units, whatever the device sends, so a rule such as "below
18 °C" means the same in every home. The app shows temperatures in the unit
the household chooses.

## Motion

A motion part says whether it sees movement now. When it doesn't, its
tile says "Quiet", or for how long: "Quiet for 5 min". Quiet means nothing
moved for a while, not that nobody is there: someone sitting still at a
desk makes no motion.

Some motion sensors have settings, each only where the sensor has it:

- **sensitivity**, how readily it sees movement, in the levels it has;
- **how long it waits** after the last movement before it says no motion;
- **whether its light blinks** when it sees movement.

## Contact

A contact part says whether what it sits on is open or closed, and Sanctum
remembers since when: "Open for 12 min". It is asked nothing. The household
can [show it as a door or a window](/devices/types/#door-and-window).

## Media

A media part plays sound or video. The core accepts commands for the
features the part declares when it joins.

- **Power:** whether it turns on and off.
- **Playback:** which of play, pause, stop, next, previous and seek it
  takes.
- **Volume:** a level it can be set to, only up and down, or neither. A TV
  box that sends its sound to the TV over HDMI can only pass up and down on
  to the TV, which never says how loud it is.
- **Mute:** whether it can be muted.

It says whether it is playing, paused, loading or idle, and whatever it
knows of what is playing: its title, artist, album, series, season and
episode, how long it is and where it is, the app playing it, and a picture
of it, which its driver hands over and the Playing page shows, its colour
on the glass behind. Where it
has them, it also says whether it is on, its volume and whether it is muted.

Turning it on or off, playing or pausing, a volume and mute wait for the
player to say it did them, as a light's on does. A step of the volume,
stop, next, previous and a place in what is playing ask for nothing the
player can confirm, so each is done once its driver takes it.

History keeps when a media player played and when it was on, never what it
played or how loud.

## Thermostat

A thermostat part heats, cools or both: it holds a target and turns the
heat or the cold on and off to reach it, as a wall thermostat, a radiator
valve or a heat pump does. It says:

- **its mode**: off; heat, holding its heating target; cool, holding its
  cooling target; or auto, keeping between the two, heating below the
  first and cooling above the second;
- **its heating target and its cooling target**, where it has that side,
  each kept while its mode doesn't use it;
- **the temperature it goes by**, where it measures one;
- **what it does now**: heating, cooling or neither. Where it can't tell,
  Sanctum works it out: one that is off does nothing, one that heats starts
  once its temperature is 0.3 °C below its heating target and goes on until
  it reaches it, and one that cools starts 0.3 °C above its cooling target,
  as a thermostat does.

Auto is always that range, never a device following its own schedule: such
a device says the mode it is in.

When it joins it says the modes it has, since some can't be turned off and
many only heat, and the targets each side takes: a range and a step, such
as 5 °C to 30 °C in half degrees. One with auto also says how far apart its
two targets stay at least. Sanctum sends only a target within its side's
range and on one of its steps, two targets at once only that far apart, and
waits for the thermostat to confirm its mode and targets. Sanctum's
screens show a thermostat's heating side.

Temperatures are in degrees Celsius whatever the device uses, as a
sensor's are. A target is always a temperature, never "two degrees
warmer", so a command sent twice lands in the same place.

The temperature a thermostat goes by is its own, not the room's: a radiator
valve measures beside the radiator. A device that also measures the room
has a sensor part for it, which is the room's reading.

History keeps whether a thermostat was on, heating or cooling, each target
while its mode used it, and the temperature it went by.

In Automations, a thermostat can start an automation as it **Starts
heating**, **Stops heating**, **Starts cooling** or **Stops cooling**, or
as it turns off or switches to heat, cool or auto. An automation can check
that it **Is heating**, **Is cooling**, **Is idle** (on, holding its
target), **Is off** or is set to a mode. Its steps **Turn heating on**, **Turn cooling on** and **Turn
off** keep the targets it holds; **Heat to a temperature** and **Cool to a
temperature** turn it on in that mode at a target, and **Keep between two
temperatures** turns it on in auto with both. Each is offered only for a
thermostat that does it: cooling's for one that cools, and a mode for one
that has it. A temperature shows in the home's unit and moves in the
thermostat's own steps for its side, and a range's two stay at least the
device's gap apart, one moved closer pushing the other along, so an
automation never asks for a target it doesn't take. A thermostat's
Activity says what was sent to it, such as "Set to 21°", "Turned on,
heating to 21.5°" (one that only heats), "Set to heat at 21°" (one that
also cools), "Set to cool at 24°" or "Set to keep 20 – 24°".

AI agents can set a thermostat while **Control your thermostats** is on,
as it is from the start: set its mode and its targets, always within each
side's range, on its steps and at least its gap apart.

## Microphones

A microphones part belongs to a device that listens for its wake word, such
as a smart speaker: it makes the device a smart speaker. It says whether its
microphones are muted, where they can be, and when it last heard its wake
word. It never carries what the microphones hear.

- **Mutes:** whether Sanctum can mute and unmute them.
- **Mute switch:** whether the device has a mute switch of its own, as the
  Home Assistant Voice PE has on its side. That switch mutes them too, and
  while it's on, only it turns them back on: an unmute is refused within
  2 seconds, and the button shakes red and stays muted.
- **Announces:** whether the device plays an announcement: something
  Sanctum says out loud, in its own voice, over whatever the device is
  playing, which goes quieter meanwhile. Only Sanctum sends one, when an AI
  agent asks it to speak (see [What AI agents can
  use](/ai-agents/what-they-can-use/)); no app or person sends one as a
  command.
- **Listens:** whether its wake word or button starts a request whose sound
  its driver can hand Sanctum. Sanctum hears its requests while the
  [Assistant](/assistant/) is on, and declines them when it can't. The
  speaker's Activity can show why, such as "The Assistant is off" or
  "Speech recognition isn't ready".

Muting and unmuting wait for the device to say it did them. History keeps
nothing of its microphones. Where Sanctum can mute its microphones, a smart
speaker has a button for them beside its mute on Volume, or beside its power
on Remote.

## Button

A button part has no state: a press is a moment, not a setting. It says
which presses it makes, by the names its driver uses, such as single,
double or hold, and on a remote with several buttons, which button:
"up_hold" is the up button held.

A hold lasts until the button is let go, so holding a remote's button can
brighten or dim lights until it is released.

## Power

A power part measures what its device draws from the mains, such as a
plug that measures: its power now, in watts, and, where it counts it, the
energy it has used, in kWh, as a running total. It is the device's own
meter, not a reading of the room, so it is no sensor part: a heater's
1,800 W doesn't belong beside the room's 21°.

It is a part of its device, never a device of its own: no category holds
it and it has no tile. While a plug that measures is on, its page says what
it draws after **On**, such as "On · Using 42 W", or "On · Not using power"
under a watt, as a coffee machine kept warm or a finished dishwasher draws.
A plug shown as a fridge says it too: "On · Using 85 W". A device with more
than one switch measures them together, so none of them says it. A device
that only measures, with no switch, such as a meter in a fuse box, is
unknown: its page says what it draws as its status, and its **History** is
its **Energy**.

History keeps what it draws as a mean every 5 minutes and every hour, and
what its count rose by. A count that drops, as a plug that restarts counts
again from zero, counts on from its new value, so a day's use is never
less than nothing. Where it counts, a plug's **History** has an **Energy**
part after its own: what it used today, such as "0.8 kWh today", and the
last 7 days as a column a day of its kWh.

The Zigbee driver gives a plug a power part when Zigbee2MQTT lists its
`power` in W or kW, with its `energy` in kWh or Wh where it counts; its
voltage and current stay out, since nothing reads them. Many plugs say
what they draw only when it changes by a few watts, and some only when
asked, so while a plug is on and has said no new reading for 30 seconds,
the driver asks it. Zigbee2MQTT repeats a plug's last reading with every
message it sends, so a repeat isn't new. A meter with no switch measures
all the time, so it is asked whenever it is quiet.

AI agents see what devices draw only while **See how much power your
devices use** is on. It starts off, and asks before it turns on, since a
TV or a kettle drawing power can show when someone is home.

## What isn't a part

A battery report describes the whole device. It has no effect on the
device's type or category. You can find reported battery information in
**Settings → Devices** and on the device's **Motion**, **Contact**,
**Door**, **Window** or **Readings** tab when it has one.
