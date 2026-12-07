import type {
  TemperatureUnit,
  ThermostatCommand,
  ThermostatMode,
  ThermostatState,
} from "@meetsanctum/app-sdk";
import { sameThermostatTarget, targetOf } from "@meetsanctum/app-sdk";
import { SegmentedControl, useWords } from "@meetsanctum/ui-sdk";
import { Power, PowerOff } from "lucide-react";

import {
  FailedPressAnnouncement,
  FailingButton,
  useFailedPresses,
  type SendCommand,
} from "./media-presses";
import {
  degreesText,
  hasModeControl,
  modeOrder,
  onModeOf,
  rangeOf,
  rangeText,
  type Thermostat,
} from "./thermostat";
import { ThermostatDial } from "./thermostat-dial";
import { thermostatWords } from "./thermostat-words";

// A thermostat's own page in its detail: its dial, and under it its power,
// a round glass button as a media player's Remote has, which turns it off
// and on again at the target it held. One whose modes have no off has no
// power. One with more modes than off and heat has a segmented control for
// them in their place, Off among them, listing only the modes it has. A
// target or a power press that doesn't work shakes the control pressed;
// a mode that doesn't work goes back to the mode reported. Each is said
// to a screen reader, as a player's presses are.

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
    "power" | "target" | "mode",
    { observed: ThermostatState | null },
    ThermostatCommand
  >(capability, props.onCommand);
  const { state, features } = capability;
  const on = state !== null && state.mode !== "off";
  const powerMode = on ? "off" : onModeOf(features);
  const canTurnOff = features.modes.includes("off");
  const modes = hasModeControl(features)
    ? modeOrder.filter((mode) => features.modes.includes(mode))
    : null;
  const setMode = (mode: ThermostatMode, unsaid: string) =>
    failed.press(
      "mode",
      { mode },
      unsaid,
      (observed) => observed?.mode === mode,
    );
  return (
    <div lang={language} className="flex flex-col items-center gap-8">
      <ThermostatDial
        features={features}
        state={state}
        readingError={capability.readingError}
        offline={props.disabled}
        unit={unit}
        failures={failed.counts.target}
        onTargets={(targets) => {
          const { heatTarget, coolTarget } = targets;
          failed.press(
            "target",
            targets,
            words.didntSet(
              props.name,
              heatTarget !== undefined && coolTarget !== undefined
                ? rangeText(language, unit, heatTarget, coolTarget)
                : degreesText(language, unit, (heatTarget ?? coolTarget)!),
            ),
            (observed) =>
              (["heat", "cool"] as const).every((side) => {
                const target = targets[targetOf[side]];
                const reported = observed?.[targetOf[side]] ?? null;
                return (
                  target === undefined ||
                  (reported !== null &&
                    sameThermostatTarget(
                      rangeOf(features, side).step,
                      reported,
                      target,
                    ))
                );
              }),
          );
        }}
      />
      {modes ? (
        <SegmentedControl
          label={words.mode}
          options={modes.map((mode) => ({
            value: mode,
            label: words.modes[mode],
          }))}
          value={state?.mode}
          onValueChange={(mode) =>
            setMode(mode, words.didntSwitch(props.name, words.modes[mode]))
          }
          disabled={props.disabled || state === null}
          fill
          className="max-w-[300px]"
        />
      ) : (
        canTurnOff && (
          <FailingButton
            variant="glass"
            size="round"
            aria-label={
              on ? words.turnOff(props.name) : words.turnOn(props.name)
            }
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
            {on ? (
              <Power aria-hidden="true" />
            ) : (
              <PowerOff aria-hidden="true" />
            )}
          </FailingButton>
        )
      )}
      <FailedPressAnnouncement said={failed.said} />
    </div>
  );
}
