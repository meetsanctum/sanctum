import { picked, type Language } from "@meetsanctum/app-sdk";

import type { Auth } from "../auth/auth.js";
import type { Dashboards } from "../dashboards/dashboards.js";
import type { Devices } from "../devices/devices.js";
import type { createLiveUpdates } from "../live-updates.js";
import type { People } from "../people/people.js";
import type { PlacesModule } from "../places/places.js";
import type { Workflows } from "../workflows/workflows.js";
import type { Activity } from "./activity.js";
import type { KeptAppWords } from "./app-words.js";
import { createActivityViews, type ActivityLookups } from "./views.js";

// The activity log as clients read it, each entry named by what the home has
// now, and live clients hearing of each committed entry and the entries it
// adds to. AI agents read it with apps' names in the same language and what
// apps' actions did and drivers' problems in English, as they read apps'
// titles.
export function assembleActivityViews(
  activity: Activity,
  options: {
    people: Pick<People, "get">;
    auth: Pick<Auth, "clients">;
    appWords: Omit<KeptAppWords, "keep">;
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
  const { appWords, places, live, log, language } = options;
  const lookups: ActivityLookups = {
    person: (id) => options.people.get(id) ?? null,
    client: options.auth.clients.name,
    // An app whose words the core never kept, removed before it kept them,
    // by the name its entries kept.
    app: (id) => appWords.name(id, language()) ?? activity.nameThen(id),
    action: (app, id) => appWords.action(app, id, language()),
    offer: (app, id, kind) => appWords.offer(app, id, language(), kind),
    offeredName: (name) => picked(name, language()),
    problem: (app, id) => appWords.problem(app, id, language()),
    workflow: (id) => options.workflows.brief(id),
    device: (id) => options.devices.get(id)?.name ?? null,
    room: (id) =>
      places.list().rooms.find((room) => room.id === id)?.name ?? null,
    floor: (id) =>
      places.list().floors.find((floor) => floor.id === id)?.name ?? null,
    dashboard: (id) =>
      options.dashboards.list().find((dashboard) => dashboard.id === id)
        ?.name ?? null,
  };
  const views = createActivityViews(activity, lookups);
  const forAgents = createActivityViews(activity, {
    ...lookups,
    action: (app, id) => appWords.action(app, id, "en"),
    offer: (app, id, kind) => appWords.offer(app, id, "en", kind),
    problem: (app, id) => appWords.problem(app, id, "en"),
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
  return { ...views, forAgents };
}

export type AssembledActivityViews = ReturnType<typeof assembleActivityViews>;
