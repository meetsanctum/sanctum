import { picked, type Language } from "@meetsanctum/app-sdk";

import type { AppHost } from "../app-host/host.js";
import type { Auth } from "../auth/auth.js";
import type { Dashboards } from "../dashboards/dashboards.js";
import type { Devices } from "../devices/devices.js";
import type { createLiveUpdates } from "../live-updates.js";
import type { People } from "../people/people.js";
import type { PlacesModule } from "../places/places.js";
import type { Workflows } from "../workflows/workflows.js";
import type { Activity } from "./activity.js";
import { createActivityViews } from "./views.js";

// The activity log as clients read it, each entry named by what the home has
// now, and live clients hearing of each committed entry and the entries it
// adds to.
export function assembleActivityViews(
  activity: Activity,
  options: {
    people: Pick<People, "get">;
    auth: Pick<Auth, "clients">;
    apps: Pick<AppHost, "list" | "actionTitle">;
    workflows: Pick<Workflows, "brief">;
    devices: Pick<Devices, "get">;
    places: Pick<PlacesModule, "list">;
    dashboards: Pick<Dashboards, "list">;
    live: Pick<ReturnType<typeof createLiveUpdates>, "activity">;
    // The language clients get apps' words in.
    language: () => Language;
    log: (message: string) => void;
  },
) {
  const { apps, places, live, log } = options;
  const views = createActivityViews(activity, {
    person: (id) => options.people.get(id) ?? null,
    client: options.auth.clients.name,
    // An app that's gone by the name its entries kept.
    app: (id) =>
      apps.list().find((app) => app.id === id)?.name ?? activity.nameThen(id),
    action: (app, id) => {
      const title = apps.actionTitle(app, id);
      return title === null ? null : picked(title, options.language());
    },
    workflow: (id) => options.workflows.brief(id),
    device: (id) => options.devices.get(id)?.name ?? null,
    room: (id) =>
      places.list().rooms.find((room) => room.id === id)?.name ?? null,
    floor: (id) =>
      places.list().floors.find((floor) => floor.id === id)?.name ?? null,
    dashboard: (id) =>
      options.dashboards.list().find((dashboard) => dashboard.id === id)
        ?.name ?? null,
  });
  activity.follow((entry) => {
    if (entry.action === "sanctum.stop") return;
    try {
      for (const each of [entry, ...views.causesOf(entry)]) {
        live.activity(views.info(each));
      }
    } catch (error) {
      log(
        `activity: an entry did not reach live clients (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  });
  return views;
}
