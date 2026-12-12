import { appColors, type AppInfo } from "@meetsanctum/app-sdk";
import { Button, useWords, type LiveFeed } from "@meetsanctum/ui-sdk";

import { AppIcon, plainIcon } from "./app-icon";
import { useAppManifest } from "./app-manifest";
import { AppNotice } from "./app-state";
import { appStateWords } from "./app-state-words";
import { appsWords } from "./apps-words";
import { DriverHome } from "./driver-home";
import type { Devices } from "./use-devices";

// A faint shade along the top keeps the top bar's white buttons readable
// over light colours.
const shade =
  "linear-gradient(to bottom, rgb(0 0 0 / 24%), rgb(0 0 0 / 0%) 140px)";
const hex = /^#[0-9a-f]{6}$/i;
const actionBlue = "#3e6ae1";

function isBackdropColor(color: unknown): color is string {
  return (
    typeof color === "string" &&
    hex.test(color) &&
    color.toLowerCase() !== actionBlue
  );
}

function defaultPageIcon(app: AppInfo) {
  return app.icon && appColors.includes(app.icon.color) ? app.icon : plainIcon;
}

/**
 * The page's background: the app's own colours where it names them, darkest
 * at the bottom left under its name, else its icon's colour deepened.
 */
export function appBackdrop(app: AppInfo) {
  const backdrop = app.backdrop;
  if (
    backdrop &&
    isBackdropColor(backdrop.from) &&
    isBackdropColor(backdrop.to)
  ) {
    return `${shade}, linear-gradient(to top right, ${backdrop.from}, ${backdrop.to})`;
  }
  const color = `var(--${defaultPageIcon(app).color})`;
  // Deepened toward Carbon at both ends, never lightened, so even a light
  // icon colour such as sun keeps the top bar's white buttons at 3:1.
  return `${shade}, linear-gradient(to top right, color-mix(in srgb, ${color} 30%, var(--carbon)), color-mix(in srgb, ${color} 70%, var(--carbon)))`;
}

export function DefaultAppPage(props: {
  app: AppInfo;
  live: LiveFeed;
  home: Pick<Devices, "devices" | "places" | "loaded" | "apply">;
  openDevices: (filter?: string) => void;
  openSettings: () => void;
  openStatus: () => void;
}) {
  const { app } = props;
  const { language, words } = useWords(appsWords);
  const version = useWords(appStateWords).words.version;
  const manifest = useAppManifest(app, props.live);
  const summary =
    typeof manifest?.summary === "string" ? manifest.summary.trim() : "";
  if (manifest?.driver || app.adds)
    return (
      <DriverHome
        {...props}
        icon={defaultPageIcon(app)}
        summary={summary}
        bridgeStatus={manifest?.actions?.some(
          (action) => action.id === "zigbee.status" && action.tier === "read",
        )}
        join={
          !!app.adds?.joins || !!manifest?.driver?.hooks.includes("pairing")
        }
        find={!!app.adds?.finds || !!manifest?.driver?.hooks.includes("add")}
      />
    );
  return (
    <div
      lang={language}
      className="flex grow flex-col-reverse justify-between gap-8 sm:flex-row sm:items-end sm:p-10"
    >
      <div className="flex flex-col items-start gap-1">
        <h1 className="m-0 text-[34px] leading-10 font-medium tracking-[-0.01em] sm:text-[44px] sm:leading-[52px]">
          {app.name}
        </h1>
        {/* In the ink, not the secondary grey: the app's first colour is
            dark enough for white at 4.5:1, not for grey. */}
        <p className="m-0 text-[15px] leading-5">{version(app.version)}</p>
        <Button variant="outline" className="mt-3" disabled>
          {words.lookForUpdates}
        </Button>
      </div>
      <div className="flex w-full flex-col gap-3 sm:w-96 sm:self-center">
        <AppNotice
          app={app}
          permissionsAre="settings"
          deviceCount={
            props.home.devices.filter((device) => device.driver === app.id)
              .length
          }
          openSettings={props.openSettings}
          openStatus={props.openStatus}
        />
        {summary && (
          <section className="flex flex-col gap-4 rounded-lg bg-card/80 p-6">
            <div className="flex items-center gap-3">
              <AppIcon
                appId={app.id}
                icon={defaultPageIcon(app)}
                className="size-11 [&_svg]:size-6"
              />
              <h2 className="m-0 text-[15px] leading-5 font-medium">
                {words.whatItDoes}
              </h2>
            </div>
            {summary && <p className="m-0 text-[17px] leading-6">{summary}</p>}
          </section>
        )}
      </div>
    </div>
  );
}
