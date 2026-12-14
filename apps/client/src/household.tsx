import type { Currency, TemperatureUnit } from "@meetsanctum/app-sdk";
import type { HourCycle } from "@meetsanctum/app-sdk/clock";
import {
  CurrencyProvider,
  HomeTimeZoneProvider,
  TemperatureUnitProvider,
} from "@meetsanctum/ui-sdk";
import type { ReactNode } from "react";

// The unit the household shows temperatures in, the currency it counts
// money in, and the home clock, in
// which the shell and widgets' cards work out and write days and times.
export function Household(props: {
  temperatureUnit: TemperatureUnit | undefined;
  currency: Currency | undefined;
  timeZone: string | undefined;
  hourCycle: HourCycle | undefined;
  children: ReactNode;
}) {
  return (
    <TemperatureUnitProvider unit={props.temperatureUnit}>
      <CurrencyProvider currency={props.currency}>
        <HomeTimeZoneProvider
          timeZone={props.timeZone}
          hourCycle={props.hourCycle}
        >
          {props.children}
        </HomeTimeZoneProvider>
      </CurrencyProvider>
    </TemperatureUnitProvider>
  );
}
