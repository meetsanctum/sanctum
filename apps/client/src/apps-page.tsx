import type {
  AppIcon as AppIconInfo,
  AppInfo,
  Language,
} from "@meetsanctum/app-sdk";
import {
  Button,
  Input,
  mainPage,
  PageBar,
  PageBarButton,
  useWords,
} from "@meetsanctum/ui-sdk";
import { Minus, Pin, Plus, Search } from "lucide-react";
import { useState } from "react";
import { compare } from "@meetsanctum/app-sdk/words";

import { AppIcon, plainIcon } from "./app-icon";
import type { Route } from "./apps";
import { appsWords } from "./apps-words";
import { shellWords } from "./shell-words";
import { sidebarWords } from "./sidebar-words";
import { appSettingsPage, settingsApp } from "./system-apps";

/** Where Apps is on show, as a route's app. */
export const appsPage = "sanctum.apps";

/** Apps' page that opens already pinning, as the sidebar's placeholder does. */
export const pinningPage = "pin";

/** An app as Apps lists it. */
export type ListedApp = {
  id: string;
  name: string;
  icon: AppIconInfo;
  onOpen: () => void;
};

/**
 * What Apps lists, and what may be pinned: the shell's own apps and every
 * installed one, by name, each opening its main page in Apps' place: its
 * own, or the shell's default one for an app that brings none, such as a
 * driver. An app without an icon of its own shows the plain one, as in
 * Settings.
 */
export function listedApps(
  language: Language,
  shells: ListedApp[],
  installed: readonly AppInfo[],
  show: (routes: Route[]) => void,
): ListedApp[] {
  return [
    ...shells,
    ...installed.map((info) => ({
      id: info.id,
      name: info.name,
      icon: info.icon ?? plainIcon,
      onOpen: () => show([{ app: info.id, page: mainPage, params: {} }]),
    })),
  ].sort((a, b) => compare(language)(a.name, b.name));
}

/**
 * The app on show: the one whose page it is, or whose settings, which are a
 * view of the same place.
 */
export function appOnShow(routes: readonly Route[]) {
  const route = routes.at(-1);
  return route?.app === settingsApp.id && route.page === appSettingsPage
    ? route.params.id
    : route?.app;
}

// Apps: the page the sidebar's last tile opens, an app's page like any
// other, full bleed in the device's mode. It lists Settings, Automations and
// every installed app, by name: a search field, then their icons with their
// names under them. Pin apps in the top bar pins them to the top of the
// sidebar for the household: the pinned first, in their order, each with a
// −, then the rest with a +, fainter, as in Edit Home; pressing one pins or
// unpins it, and Done ends it. Each visit starts afresh, pinning where it
// opens on that page, as the sidebar's placeholder for no pins opens it.
export function AppsPage(props: {
  apps: ListedApp[];
  /** Opens pinning, not the list. */
  pinning?: boolean;
  /** The home's own apps are still starting, so only the shell's are listed. */
  starting?: boolean;
  /** The household's pinned apps, in their order; none until read. */
  pins: string[] | undefined;
  onPins: (apps: string[]) => void;
  onDonePinning?: () => void;
}) {
  const { language, words: all } = useWords(appsWords);
  const words = all.page;
  const shell = useWords(shellWords).words;
  const sidebar = useWords(sidebarWords).words;
  const [isPinning, setPinning] = useState(props.pinning ?? false);
  const [query, setQuery] = useState("");
  const pins = props.pins ?? [];
  const search = query.trim().toLowerCase();
  const found = props.apps.filter((app) =>
    app.name.toLowerCase().includes(search),
  );
  const pinned = pins.flatMap((id) => {
    const app = props.apps.find((each) => each.id === id);
    return app ? [app] : [];
  });
  const others = props.apps.filter((app) => !pins.includes(app.id));
  const toggle = (app: ListedApp) =>
    props.onPins(
      pins.includes(app.id)
        ? pins.filter((id) => id !== app.id)
        : [...pins, app.id],
    );

  return (
    <>
      <PageBar
        title={isPinning ? sidebar.pinApps : sidebar.apps}
        titleLang={language}
      >
        {isPinning ? (
          <Button
            variant="outline"
            lang={language}
            onClick={() => {
              setPinning(false);
              props.onDonePinning?.();
            }}
          >
            {shell.done}
          </Button>
        ) : (
          <PageBarButton
            icon={Pin}
            label={sidebar.pinApps}
            lang={language}
            disabled={!props.pins}
            onClick={() => setPinning(true)}
          />
        )}
      </PageBar>
      {isPinning ? (
        <div
          lang={language}
          className="mx-auto flex w-full max-w-3xl flex-col gap-8"
        >
          <p className="m-0 text-[15px] leading-[22px] text-muted-foreground">
            {words.pinHint}
          </p>
          <AppGroup
            title={words.pinned}
            empty={words.nothingPinned}
            apps={pinned}
            label={(app) => words.unpin(app.name)}
            badge="unpin"
            onPress={toggle}
          />
          <AppGroup
            title={words.notPinned}
            empty={words.allPinned}
            apps={others}
            label={(app) => words.pin(app.name)}
            badge="pin"
            onPress={toggle}
          />
        </div>
      ) : (
        <div
          lang={language}
          className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8"
        >
          <div className="relative w-full max-w-[420px]">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label={words.search}
              placeholder={words.search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-10 pl-9 text-[15px] md:text-[15px]"
            />
          </div>
          {found.length > 0 ? (
            <AppGrid
              apps={found}
              label={(app) => app.name}
              onPress={(app) => app.onOpen()}
            />
          ) : (
            <p className="m-0 text-[15px] leading-[22px] text-muted-foreground">
              {words.noMatch(query.trim())}
            </p>
          )}
          {props.starting && !search && (
            <p
              role="status"
              className="m-0 text-[15px] leading-[22px] text-muted-foreground"
            >
              {words.starting}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function AppGroup(props: {
  title: string;
  empty: string;
  apps: ListedApp[];
  label: (app: ListedApp) => string;
  badge: "pin" | "unpin";
  onPress: (app: ListedApp) => void;
}) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="m-0 text-[15px] leading-[22px] font-medium">
        {props.title}
      </h2>
      {props.apps.length > 0 ? (
        <AppGrid
          apps={props.apps}
          label={props.label}
          badge={props.badge}
          onPress={props.onPress}
        />
      ) : (
        <p className="m-0 text-[15px] leading-[22px] text-muted-foreground">
          {props.empty}
        </p>
      )}
    </section>
  );
}

function AppGrid(props: {
  apps: ListedApp[];
  label: (app: ListedApp) => string;
  badge?: "pin" | "unpin";
  onPress: (app: ListedApp) => void;
}) {
  const Badge = props.badge === "unpin" ? Minus : Plus;
  return (
    <ul className="m-0 grid w-full list-none grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-3 gap-y-7 p-0">
      {props.apps.map((app) => (
        <li key={app.id} className="flex min-w-0 justify-center">
          <Button
            variant="ghost"
            size="app"
            aria-label={props.label(app)}
            onClick={() => props.onPress(app)}
          >
            <span className="relative">
              <AppIcon
                appId={app.id}
                icon={app.icon}
                className={
                  props.badge === "pin" ? "size-16 opacity-55" : "size-16"
                }
              />
              {props.badge && (
                <span
                  aria-hidden="true"
                  className="absolute -top-2 -left-2 grid size-6 place-items-center rounded-full bg-foreground text-background"
                >
                  <Badge className="size-3.5" strokeWidth={2.5} />
                </span>
              )}
            </span>
            <span
              className={
                props.badge === "pin"
                  ? "max-w-full truncate opacity-55"
                  : "max-w-full truncate"
              }
            >
              {app.name}
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
