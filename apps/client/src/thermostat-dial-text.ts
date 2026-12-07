import type {
  Language,
  TemperatureUnit,
  ThermostatState,
} from "@meetsanctum/app-sdk";

import {
  degreesText,
  doingOf,
  doingWords,
  keepsRange,
  targetText,
} from "./thermostat";
import { thermostatWords } from "./thermostat-words";

/** The dial's announcement, using its reported state with any draft targets. */
export function thermostatDialText(props: {
  state: ThermostatState | null;
  language: Language;
  unit: TemperatureUnit;
  label: string;
  sensorError: boolean;
  hasCooling: boolean;
}) {
  const { state, language, unit, label, sensorError, hasCooling } = props;
  if (state === null) return label;
  const words = thermostatWords[language];
  const doing = doingOf(state);
  const keeping = keepsRange(state);
  const aim = targetText(language, unit, state);
  if (sensorError) {
    if (doing === "off") {
      return hasCooling ? words.dialErrorOffAll : words.dialErrorOff;
    }
    if (doing === "heating") return words.dialErrorHeating(aim);
    if (doing === "cooling") return words.dialErrorCooling(aim);
    return keeping ? words.dialErrorKeeping(aim) : words.dialErrorIdle(aim);
  }
  if (state.temperature === null) {
    return words.dialTargetOnly(doingWords(language, doing, aim, keeping));
  }
  const now = degreesText(language, unit, state.temperature);
  if (doing === "off") {
    return hasCooling ? words.dialOffAll(now) : words.dialOff(now);
  }
  if (doing === "heating") return words.dialHeating(now, aim);
  if (doing === "cooling") return words.dialCooling(now, aim);
  return keeping ? words.dialKeeping(now, aim) : words.dialIdle(now, aim);
}
