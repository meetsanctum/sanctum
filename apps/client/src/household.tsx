import type { TemperatureUnit } from "@meetsanctum/app-sdk";
import type { HourCycle } from "@meetsanctum/app-sdk/clock";
import {
  HomeTimeZoneProvider,
  TemperatureUnitProvider,
} from "@meetsanctum/ui-sdk";
import type { ReactNode } from "react";

// The unit the household shows temperatures in, and the home clock, in
// which the shell and widgets' cards work out and write days and times.
export function Household(props: {
  temperatureUnit: TemperatureUnit | undefined;
  timeZone: string | undefined;
  hourCycle: HourCycle | undefined;
  children: ReactNode;
}) {
  return (
    <TemperatureUnitProvider unit={props.temperatureUnit}>
      <HomeTimeZoneProvider
        timeZone={props.timeZone}
        hourCycle={props.hourCycle}
      >
        {props.children}
      </HomeTimeZoneProvider>
    </TemperatureUnitProvider>
  );
}
