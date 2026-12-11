import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { Button, usePhone, useWords } from "@meetsanctum/ui-sdk";
import { House } from "lucide-react";
import { useId } from "react";

import type { OnHome } from "./dashboards";
import { devicePageWords } from "./device-page-words";
import { problemReason } from "./device-parts";

export type HomeFailure = { device: string; title: string; reason: string };

// Puts the device on Home or takes it off: Add to Home, White with a filled
// house as On Home while it is. On a phone only its house shows, so the
// title keeps its room; its words stay for screen readers, with what
// pressing it then does.
export function OnHomeButton(props: {
  device: DeviceInfo;
  home: OnHome;
  on: boolean;
  onFailure: (failure: HomeFailure | undefined) => void;
}) {
  const { device, home, on } = props;
  const isPhone = usePhone();
  const { language, words } = useWords(devicePageWords);
  return (
    <Button
      lang={language}
      variant="outline"
      size={isPhone ? "bar" : "default"}
      data-on={on ? "" : undefined}
      onClick={() => {
        props.onFailure(undefined);
        void (on ? home.remove(device.id) : home.add(device.id)).catch(
          (error: unknown) =>
            props.onFailure({
              device: device.id,
              title: on
                ? words.notTakenOff(device.name, home.name)
                : words.notAddedTo(device.name, home.name),
              reason: problemReason(language, error),
            }),
        );
      }}
      className="min-w-0"
    >
      {on ? <FilledHouse /> : <House aria-hidden="true" />}
      <span className={isPhone ? "sr-only" : "truncate"}>
        {on ? words.onHome(home.name) : words.addTo(home.name)}
      </span>
      {on && <span className="sr-only">{words.removeFrom(home.name)}</span>}
    </Button>
  );
}

// Lucide's house filled, with its door cut out, as On Home shows it.
function FilledHouse() {
  const door = useId();
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <mask id={door}>
        <rect width="24" height="24" fill="white" />
        <rect x="9.75" y="12.5" width="4.5" height="10" rx="1" fill="black" />
      </mask>
      <path
        d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        mask={`url(#${door})`}
      />
    </svg>
  );
}
