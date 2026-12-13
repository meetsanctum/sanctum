import { registerPermission, type DeviceInfo } from "@meetsanctum/app-sdk";
import { deviceKindsOf } from "@meetsanctum/ui-sdk";
import { useEffect, useRef, type ComponentProps } from "react";

import { AppNotice, isShown, WhileNotRunning } from "./app-state";
import type { HostedApp } from "./apps";
import { DeviceFrame } from "./frames/device-frame";

// The pages apps add to the detail of a device of these kinds, in the
// order of the apps, each with the device as its app may see it, and a
// driver's pages on its own devices, with all of each.
export function devicePages(apps: readonly HostedApp[], device: DeviceInfo) {
  const kinds = new Set(device.capabilities.map((each) => each.kind));
  return apps.flatMap((app) => {
    if (!isShown(app.info)) return [];
    const isDriver = device.driver === app.info.id;
    const reads = deviceKindsOf(app.info.permissions).reads;
    const seen =
      isDriver && app.info.permissions.includes(registerPermission)
        ? device
        : {
            ...device,
            capabilities: device.capabilities.filter((each) =>
              reads.has(each.kind),
            ),
          };
    return app.info.provides.devicePages
      .filter((page) =>
        page.devices === "own"
          ? isDriver
          : page.kinds.some((kind) => kinds.has(kind)),
      )
      .map((page) => ({ ...page, app, device: seen }));
  });
}

// Apps' pages for the device, one after the other in a column 520 px wide
// at most, each under the shell's notice while its app isn't running.
export function AppPages(props: {
  pages: ReturnType<typeof devicePages>;
  initialPage?: ReturnType<typeof devicePages>[number];
  openSettings: (app: string) => void;
  openStatus: () => void;
  household: ComponentProps<typeof DeviceFrame>["household"];
  isAway: boolean;
  onEscape: () => void;
}) {
  const initial = useRef<HTMLDivElement>(null);
  const initialId = props.initialPage?.id;
  const initialApp = props.initialPage?.app.info.id;
  useEffect(() => {
    const target = initial.current;
    const column = target?.parentElement;
    const scrollArea = target?.closest("[data-slot=scroll-area]");
    if (!target || !column || !scrollArea) return;

    // Earlier frames can grow as they load. Keep the opening page in view
    // until someone starts navigating the app pages themselves.
    const show = () => {
      if (!target.closest("[inert]")) {
        target.scrollIntoView({ block: "start", inline: "nearest" });
      }
    };
    const observer = new ResizeObserver(show);
    observer.observe(column);
    show();
    const stop = () => observer.disconnect();
    const events = ["pointerdown", "wheel", "keydown"];
    for (const event of events) scrollArea.addEventListener(event, stop, true);
    return () => {
      stop();
      for (const event of events)
        scrollArea.removeEventListener(event, stop, true);
    };
  }, [initialApp, initialId]);

  return (
    <div className="flex w-[520px] max-w-full flex-col gap-8">
      {props.pages.map(({ app, id, title, device }) => (
        <div
          key={`${app.info.id}/${id}/${device.id}`}
          ref={
            id === initialId && app.info.id === initialApp ? initial : undefined
          }
          className="flex flex-col gap-3"
        >
          <AppNotice
            app={app.info}
            permissionsAre="settings"
            openSettings={() => props.openSettings(app.info.id)}
            openStatus={props.openStatus}
          />
          <WhileNotRunning app={app.info} className="flex flex-col">
            <DeviceFrame
              app={app}
              page={id}
              title={title}
              device={device}
              household={props.household}
              isAway={props.isAway}
              onEscape={props.onEscape}
            />
          </WhileNotRunning>
        </div>
      ))}
    </div>
  );
}
