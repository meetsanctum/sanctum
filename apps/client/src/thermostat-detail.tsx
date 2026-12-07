import type {
  TemperatureUnit,
  ThermostatCommand,
  ThermostatState,
} from "@meetsanctum/app-sdk";
import { sameThermostatTarget, targetOf } from "@meetsanctum/app-sdk";
import { useWords } from "@meetsanctum/ui-sdk";
import { Power, PowerOff } from "lucide-react";

import {
  FailedPressAnnouncement,
  FailingButton,
  useFailedPresses,
  type SendCommand,
} from "./media-presses";
import {
  degreesText,
  dialSideOf,
  onModeOf,
  rangeOf,
  type Thermostat,
} from "./thermostat";
import { ThermostatDial } from "./thermostat-dial";
import { thermostatWords } from "./thermostat-words";

// A thermostat's own page in its detail: its dial, and under it its power,
// a round glass button as a media player's Remote has, which turns it off
// and on again at the target it held. One whose modes have no off has no
// power. A target or a power press that doesn't work shakes the control
// pressed and is said to a screen reader, as a player's presses are.

export function ThermostatPage(props: {
  name: string;
  capability: Thermostat;
  disabled: boolean;
  unit: TemperatureUnit;
  onCommand: SendCommand<ThermostatCommand>;
}) {
  const { capability, unit } = props;
  const { language, words } = useWords(thermostatWords);
  const failed = useFailedPresses<
    "power" | "target",
    { observed: ThermostatState | null },
    ThermostatCommand
  >(capability, props.onCommand);
  const { state, features } = capability;
  const on = state !== null && state.mode !== "off";
  // The dial sets one side's target (dialSideOf).
  const side = dialSideOf(features, state);
  const field = targetOf[side];
  const step = rangeOf(features, side).step;
  const powerMode = on ? "off" : onModeOf(features);
  const canTurnOff = features.modes.includes("off");
  return (
    <div lang={language} className="flex flex-col items-center gap-8">
      <ThermostatDial
        features={features}
        state={state}
        readingError={capability.readingError}
        offline={props.disabled}
        unit={unit}
        failures={failed.counts.target}
        onTarget={(target) =>
          failed.press(
            "target",
            { [field]: target },
            words.didntSet(props.name, degreesText(language, unit, target)),
            (observed) => {
              const reported = observed?.[field] ?? null;
              return (
                reported !== null &&
                sameThermostatTarget(step, reported, target)
              );
            },
          )
        }
      />
      {canTurnOff && (
        <FailingButton
          variant="glass"
          size="round"
          aria-label={on ? words.turnOff(props.name) : words.turnOn(props.name)}
          disabled={props.disabled || state === null}
          failures={failed.counts.power}
          onClick={() =>
            failed.press(
              "power",
              { mode: powerMode },
              on
                ? words.didntTurnOff(props.name)
                : words.didntTurnOn(props.name),
              (observed) => observed?.mode === powerMode,
            )
          }
        >
          {on ? <Power aria-hidden="true" /> : <PowerOff aria-hidden="true" />}
        </FailingButton>
      )}
      <FailedPressAnnouncement said={failed.said} />
    </div>
  );
}
