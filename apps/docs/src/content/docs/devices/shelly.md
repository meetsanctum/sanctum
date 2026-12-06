---
title: Shelly
description: What the Shelly app brings in from each Shelly device, adding one with or without a password, and devices on another network.
sidebar:
  order: 8
---

The Shelly app brings Shelly's devices into Sanctum: those of the Plus, Pro
and Mini ranges and later, and the Wall Display. Sanctum talks to each over
the device's own connection on your home network, without Shelly's cloud.
Shelly's first-generation devices aren't supported.

## What each device becomes

| Device                             | In Sanctum                                                          |
| ---------------------------------- | ------------------------------------------------------------------- |
| Wall Display                       | A thermostat, with the room's temperature, humidity and light level |
| A relay, such as Plus 1 or Pro 2PM | A switch, one for each relay                                        |
| A plug, such as Plus Plug S        | A plug                                                              |
| Any other, such as Pro 3EM         | A device Sanctum can't use yet                                      |

- **The Wall Display's thermostat** heats to its target, from 5 °C to 35 °C
  in half degrees, and can be turned off. Sanctum shows whether it's
  heating. A thermostat set to cool isn't brought in.
- **Its relay** is part of the thermostat while the thermostat drives it, so
  it isn't a switch of its own. Once no thermostat drives it, it's a switch.
- **A device's own temperature** isn't the room's. A relay or an energy meter
  measures how warm it is inside its case, so Sanctum leaves that reading
  out. Only the Wall Display measures the room.

The device's name is the one set in the Shelly app, or its model, such as
"Shelly Wall Display", until it has one.

## Adding one

If the Shelly app isn't installed, Sanctum offers it in **Add devices** once
it finds Shelly devices on your network, as it
[does for ESPHome](/apps/adding-and-removing/#zigbee-esphome-and-shelly). Then
choose **Devices found** and add each one.

A device without a password is added as it is. One with a password asks for
it: the password set for it in the Shelly app or on the device's own web
page. Sanctum keeps it, and forgets it when the device is removed. If the
password changes later, the device says "Its password is missing or no
longer works", and **Repair** asks for the new one.

## When it's out of reach

A device on weak Wi-Fi can drop its connection now and then. Sanctum
connects again by itself and shows the device as offline only once it has
been out of reach for a minute.

When your router gives a device a new address, Sanctum follows it there, by
what the device announces on the network.

## On another network

Sanctum finds Shelly devices by what they announce on your network (mDNS),
which stays within one network. If yours are on a network of their own,
such as one for smart home devices, set your router to pass mDNS between
that network and Sanctum's. On UniFi, that's **Multicast DNS** for both
networks.

Where a firewall stands between the two networks, it must also let Sanctum
connect to the devices on port 80. A rule that names each device's address
stops working when the router gives a device a new one, so give the devices
fixed addresses in your router, or let the rule cover the whole network
they're on.
