import {
  ActionError,
  capabilityOf,
  deviceRegistration,
  deviceReport,
  withActionWorkedOut,
  thermostatStateProblem,
  withoutImpossibleReadings,
  type Availability,
  type CoreCalls,
  type ThermostatFeatures,
  type ThermostatState,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

export type Reported = {
  key: string;
  availability?: string;
  states: Record<string, Record<string, unknown>>;
  /**
   * The parts whose reading the core takes out as impossible, as a humidity
   * of −2 %: a sensor's is left out of states, a thermostat's temperature
   * it goes by is null in its state.
   */
  readingErrors?: string[];
  battery?: number;
  batteryLow?: boolean;
};

// Validates a driver's reports and keeps the last readings and battery details.
export function createDriverReports(
  registered: ReadonlyMap<string, z.output<typeof deviceRegistration>>,
  availability: Map<string, Availability>,
  refuse: (error: Error) => never,
  beforeReport?: (report: Reported) => void,
) {
  const reports: Reported[] = [];
  const report: CoreCalls["report"] = async (input) => {
    const parsed = deviceReport.safeParse(input);
    if (!parsed.success) {
      refuse(new Error(`Report refused: ${z.prettifyError(parsed.error)}`));
    }
    const {
      key,
      availability: said,
      states = {},
      battery,
      batteryLow,
    } = parsed.data;
    const device = registered.get(key);
    if (!device) {
      refuse(new ActionError("not_found", `No device ${key}`));
    }
    const checked: Reported["states"] = {};
    const readingErrors: string[] = [];
    for (const [id, reportedState] of Object.entries(states)) {
      const capability = device.capabilities.find((each) => each.id === id);
      if (!capability) {
        refuse(new ActionError("not_found", `${key} has no capability ${id}`));
      }
      // As the core does, an impossible reading is taken out first.
      const { state, readingError } = withoutImpossibleReadings(
        capability.kind,
        capability.features,
        reportedState,
      );
      if (readingError) readingErrors.push(id);
      if (readingError && state === null) continue;
      const observed = capabilityOf(capability.kind).state.safeParse(state);
      if (!observed.success) {
        refuse(
          new Error(
            `${capability.kind} state refused: ${z.prettifyError(observed.error)}`,
          ),
        );
      }
      // As the core does, a state its features rule out is refused too.
      const ruledOut =
        capability.kind === "thermostat"
          ? thermostatStateProblem(
              capability.features as ThermostatFeatures,
              observed.data as ThermostatState,
            )
          : null;
      if (ruledOut) {
        refuse(new Error(`thermostat state refused: ${ruledOut}`));
      }
      // As the core does, a thermostat that can't tell whether it heats
      // or cools is taken to by its temperature against its targets.
      checked[id] = (
        capability.kind === "thermostat"
          ? withActionWorkedOut(
              observed.data as ThermostatState,
              latestOf(key, id),
              readingError,
            )
          : observed.data
      ) as Record<string, unknown>;
    }
    const report = {
      key,
      ...(said ? { availability: said } : {}),
      states: checked,
      ...(readingErrors.length > 0 ? { readingErrors } : {}),
      ...(battery === undefined ? {} : { battery }),
      ...(batteryLow === undefined ? {} : { batteryLow }),
    };
    beforeReport?.(report);
    reports.push(report);
    if (said) availability.set(key, said);
  };

  // The last a driver said of a device's battery, whatever came after.
  function latestReport<Field extends "battery" | "batteryLow">(
    key: string,
    field: Field,
  ): Reported[Field] | undefined {
    for (const report of [...reports].reverse()) {
      if (report.key === key && report[field] !== undefined) {
        return report[field];
      }
    }
    return undefined;
  }

  // Whether a part's last report held a reading it can't have.
  function latestError(key: string, capability: string) {
    for (const report of [...reports].reverse()) {
      if (report.key !== key) continue;
      if (report.readingErrors?.includes(capability)) return true;
      if (report.states[capability]) return false;
    }
    return false;
  }

  function latestOf(key: string, capability: string) {
    for (const report of [...reports].reverse()) {
      if (report.key !== key) continue;
      if (report.states[capability]) return report.states[capability];
      // A sensor whose reading was impossible reads nothing now.
      if (report.readingErrors?.includes(capability)) return undefined;
    }
    return undefined;
  }

  return { reports, report, latestOf, latestError, latestReport };
}
