---
title: Updates and problems
description: How apps update with Sanctum, when an update waits, going back, and what to do when an app isn't running.
sidebar:
  order: 4
---

## How apps update

App updates come with Sanctum. After you [update Sanctum](/install/updating/),
apps that have a new version and are ready to update do so one at a time,
the apps that run your devices first. An app whose version stays the same
but whose code changed restarts in the same way. Apps you turned off wait
until you turn them on.

While apps update, Home shows an Apps tile that says how far they've got,
such as "Updating 2 of 7". It opens System, where Updates lists each app.
Settings → Apps says what each app is doing, such as "Restarting" or
"Waiting", and why where it isn't running. Devices whose app is restarting
or updating say so instead of Offline, and so do the app's own tiles, such as
moods.

If a new version doesn't start and the previous version can still run on
this Sanctum, the app goes back and restores its saved data. Its settings
say so, for example "Version 0.4.0 didn't start, so it's back on 0.3.0".
It stays on the previous version until another update arrives. If the
notice says the new version "wasn't ready", Sanctum tries that same
version again later. If the previous version can't run here, the app stays
on the new one and follows the usual
[restart behaviour](#when-an-app-isnt-running).

## When an update waits

When an update waits, the app's settings say what the new version needs.

- **The new version needs a permission you haven't granted.** Choose
  **Review** in the app's settings to see what it needs. If the app is
  still on its old version, choose **Update** to grant the permission.
  The update can then start when there is enough memory. If the old
  version can't run on this Sanctum, choose **Allow** so the new version
  can run. If you turned the app off, turn it on when you're ready.
  **Not now** leaves the update waiting.
- **The new version needs more memory than is left.** The settings say how
  much more, such as "It needs 64 MB more memory". Turning off an app you
  don't use can make room. Sanctum checks for room every minute.

Settings → Needs Attention lists every app with an update waiting.

## Going back after an update

If an app's last update doesn't suit you, open its settings and choose
**Go back to** and the version before, such as **Go back to 0.3.0**, at
the end of the page. Sanctum asks first because the app's data goes back to
how it was before the update, and anything else it saved since is lost.
Settings you've chosen stay where the previous version can use them.
Automations that use the app may need changing. The app stays on the
previous version until an update newer than the one you went back from
arrives.

Sanctum offers **Go back** while it has a copy of the previous version that
can still run here. The button is hidden while the app is off, paused,
starting or changing versions.

## When an app isn't running

An app's settings show why it isn't running. When an app stops unexpectedly,
its pages and cards dim if it stays down. Turning it off also takes its
cards off Home. In its settings, **How It's Running** shows memory use and
restarts. A notice near the top says what went wrong when Sanctum knows.

| What it says                                        | What to do                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| Starting, or Restarting                             | Give the app time. Sanctum starts it or tries again by itself.                 |
| Waiting for Zigbee2MQTT, or for Sanctum             | Nothing. It starts once what it waits for is ready.                            |
| Paused                                              | Turn the [needed permission](/apps/permissions/#changing-your-answer) back on. |
| Off                                                 | Choose **Turn on** if you want it back.                                        |
| Stopped after 5 failures in 10 minutes              | Choose **Restart**. If it keeps stopping, the reason under it says why.        |
| Not running · it starts again when Sanctum restarts | It didn't stop cleanly. Go to Settings → System and choose **Restart**.        |

Each app has a limit on the memory it uses. One that goes over it restarts,
and its settings say "It ran out of memory". Only that app restarts, never
the rest of your home.
