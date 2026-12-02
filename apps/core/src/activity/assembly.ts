import type { Language } from "@meetsanctum/app-sdk";

import type { Auth } from "../auth/auth.js";
import type { Dashboards } from "../dashboards/dashboards.js";
import type { Devices } from "../devices/devices.js";
import type { createLiveUpdates } from "../live-updates.js";
import type { People } from "../people/people.js";
import type { PlacesModule } from "../places/places.js";
import type { Workflows } from "../workflows/workflows.js";
import type { Activity, ActivityEntry } from "./activity.js";
import type { KeptAppWords } from "./app-words.js";
import {
  createActivityViews,
  type ActivityLookups,
  type ActivityViews,
} from "./views.js";

// The activity log as clients read it, each entry named by what the home has
// now, in each client's language, and live clients hearing of each committed
// entry and the entries it adds to. AI agents read it with apps' names in
// the home's language and what apps' actions did and drivers' problems in
// English, as they read apps' titles.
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
    // The language of the home's screens, which AI agents read apps' names
    // in, as do entries read where no client asked.
    language: () => Language;
    log: (message: string) => void;
  },
) {
  const { appWords, places, live, log, language } = options;
  // What the home has now, and apps' words in one language.
  const lookupsIn = (shownIn: Language): ActivityLookups => ({
    person: (id) => options.people.get(id) ?? null,
    client: options.auth.clients.name,
    // An app whose words the core never kept, removed before it kept them,
    // by the name its entries kept.
    app: (id) => appWords.name(id, shownIn) ?? activity.nameThen(id),
    action: (app, id) => appWords.action(app, id, shownIn),
    offer: (app, id, kind) => appWords.offer(app, id, shownIn, kind),
    problem: (app, id) => appWords.problem(app, id, shownIn),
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
  // One set of views per language clients read, and per language of names
  // AI agents read, each made as it is first read.
  const made = new Map<string, ActivityViews>();
  const memo = (key: string, make: () => ActivityViews) => {
    let views = made.get(key);
    if (!views) {
      views = make();
      made.set(key, views);
    }
    return views;
  };
  const viewsIn = (shownIn: Language) =>
    memo(shownIn, () => createActivityViews(activity, lookupsIn(shownIn)));
  const agentViews = () => {
    const names = language();
    return memo(`agents ${names}`, () =>
      createActivityViews(activity, {
        ...lookupsIn(names),
        action: (app, id) => appWords.action(app, id, "en"),
        offer: (app, id, kind) => appWords.offer(app, id, "en", kind),
        problem: (app, id) => appWords.problem(app, id, "en"),
      }),
    );
  };
  const forAgents: ActivityViews = {
    info: (entry) => agentViews().info(entry),
    causesOf: (entry) => agentViews().causesOf(entry),
  };
  activity.follow((entry) => {
    if (entry.action === "sanctum.stop") return;
    try {
      for (const each of [entry, ...viewsIn("en").causesOf(entry)]) {
        live.activity((shownIn) => viewsIn(shownIn).info(each));
      }
    } catch (error) {
      log(
        `activity: an entry did not reach live clients (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  });
  return {
    /** An entry as a client reading `shownIn` sees it, by default one reading the home's screens' language. */
    info: (entry: ActivityEntry, shownIn: Language = language()) =>
      viewsIn(shownIn).info(entry),
    causesOf: (entry: ActivityEntry) => viewsIn("en").causesOf(entry),
    forAgents,
  };
}

export type AssembledActivityViews = ReturnType<typeof assembleActivityViews>;
