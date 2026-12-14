import type { DeviceInfo } from "@meetsanctum/app-sdk";
import {
  formatLightLevel,
  icons,
  NativeSelect,
  NativeSelectOption,
  PageSection,
  Switch,
  useWords,
  type LucideIcon,
} from "@meetsanctum/ui-sdk";
import type { ReactNode } from "react";

import {
  darkerThanChoices,
  defaultTurnOffAfter,
  turnOffAfterChoices,
  type DarkerThan,
  type TurnOffAfter,
} from "../motion/room-motion.js";
import { moodsWords } from "../words";
import type { MotionChange, RoomMotion } from "./motion";
import { motionWords } from "./motion-words";
import { Squircle } from "./schedule-sections";
import { controlWidth } from "./mood-editing";

// A schedule slot can start on motion and optionally turn off after quiet.
// Existing whole-room automations keep their separate on and off switches
// until the household replaces them with a scheduled trigger.

// What motion needs: seeing it, and keeping the automations it runs.
const motionPermissions = ["devices.read:motion", "workflows.manage"];
const lightPermissions = ["devices.read:sensor"];

const lineLook = "text-[13px] leading-[18px] text-muted-foreground";

function Words(props: {
  id: string;
  name: string;
  line?: string;
  dimmed?: boolean;
}) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span
        id={`${props.id}-name`}
        className={`text-[15px] leading-5 font-medium ${props.dimmed ? "opacity-50" : ""}`}
      >
        {props.name}
      </span>
      {props.line && (
        <span id={`${props.id}-line`} className={lineLook}>
          {props.line}
        </span>
      )}
    </span>
  );
}

function SwitchRow(props: {
  id: string;
  icon: LucideIcon;
  name: string;
  line: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex min-h-14 items-center gap-3 rounded-sm px-2.5 py-2">
      <span className={props.disabled ? "opacity-50" : undefined}>
        <Squircle>
          <props.icon aria-hidden="true" />
        </Squircle>
      </span>
      <Words
        id={props.id}
        name={props.name}
        line={props.line}
        dimmed={props.disabled}
      />
      <Switch
        checked={props.checked}
        disabled={props.disabled}
        aria-labelledby={`${props.id}-name`}
        aria-describedby={`${props.id}-line`}
        onCheckedChange={props.onChange}
      />
    </div>
  );
}

// A choice under a switch, its words aligned with the switch's.
function SubRow(props: {
  id: string;
  name: string;
  line?: string;
  dimmed?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center gap-3 rounded-sm py-2 ps-[50px] pe-2.5">
      <Words
        id={props.id}
        name={props.name}
        line={props.line}
        dimmed={props.dimmed}
      />
      {props.children}
    </div>
  );
}

/** What motion does to a room's lights, and changing it. */
export function MotionSection(props: {
  room: { id: string; name: string };
  devices: readonly DeviceInfo[];
  motion: RoomMotion;
  scheduled?: boolean;
  /** What Moods may not see yet, which a choice that needs it asks for. */
  unseen: { motion: boolean; light: boolean };
  ask: (permissions: readonly string[]) => Promise<boolean>;
  onChange: (change: MotionChange) => void;
}) {
  const { room, motion, unseen } = props;
  const said = useWords(moodsWords);
  const { words } = said;
  const lines = motionWords(said, { room, devices: props.devices, motion });
  const turningOff = motion.turnOffAfter !== null;
  // Keep a saved slot's threshold visible and removable if its sensor goes.
  const darkerThan =
    props.scheduled || lines.readsLight ? motion.darkerThan : null;
  const noLevel = !unseen.light && !lines.readsLight;
  // A change that needs what Moods may not see asks for it first.
  const change = (needs: readonly string[], next: MotionChange) => {
    if (needs.length === 0) {
      props.onChange(next);
      return;
    }
    void props.ask(needs).then(
      (allowed) => allowed && props.onChange(next),
      () => undefined,
    );
  };
  const foot = unseen.motion
    ? { text: words.seesSensorsOnceOn, bad: false }
    : lines.foot;
  const showFoot =
    !props.scheduled ||
    (!unseen.motion && (lines.sensorless || lines.foot.bad || lines.multiple));
  return (
    <div className={`flex flex-col gap-2 ${controlWidth}`}>
      <PageSection
        id="motion-heading"
        title={props.scheduled ? words.motion : words.legacyMotion}
        hint={lines.hint}
      >
        <SwitchRow
          id="motion-on"
          icon={icons.Footprints}
          name={words.turnOnWithMotion}
          line={
            unseen.motion
              ? words.asksMotion
              : props.scheduled && !lines.sensorless
                ? words.slotOnly
                : lines.turnOnLine
          }
          checked={motion.turnOn}
          disabled={!unseen.motion && lines.sensorless && !motion.turnOn}
          onChange={(turnOn) =>
            change(turnOn ? motionPermissions : [], {
              turnOn,
            })
          }
        />
        {motion.turnOn && (
          <SubRow
            id="motion-darker"
            name={words.onlyDarkerThan}
            line={unseen.light ? words.asksLightLevel : lines.levelLine}
            dimmed={noLevel && darkerThan === null}
          >
            <NativeSelect
              aria-labelledby="motion-darker-name"
              aria-describedby="motion-darker-line"
              disabled={noLevel && darkerThan === null}
              value={darkerThan === null ? "any" : String(darkerThan)}
              onChange={(event) => {
                const level =
                  event.target.value === "any"
                    ? null
                    : (Number(event.target.value) as DarkerThan);
                change(level !== null && unseen.light ? lightPermissions : [], {
                  darkerThan: level,
                });
              }}
            >
              <NativeSelectOption value="any">
                {words.anyLightLevel}
              </NativeSelectOption>
              {darkerThanChoices.map((lux) => (
                <NativeSelectOption
                  key={lux}
                  value={String(lux)}
                  disabled={noLevel && darkerThan !== lux}
                >
                  {formatLightLevel(lux, said.language)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </SubRow>
        )}
        {(!props.scheduled || motion.turnOn) && (
          <SwitchRow
            id="motion-off"
            icon={icons.LightbulbOff}
            name={words.turnOffWithNoMotion}
            line={
              unseen.motion
                ? words.asksMotion
                : props.scheduled
                  ? words.slotOff
                  : lines.turnOffLine
            }
            checked={turningOff}
            disabled={!unseen.motion && lines.sensorless && !turningOff}
            onChange={(on) =>
              change(on ? motionPermissions : [], {
                turnOffAfter: on ? defaultTurnOffAfter : null,
              })
            }
          />
        )}
        {turningOff && (
          <SubRow id="motion-after" name={words.afterNoMotionFor}>
            <NativeSelect
              aria-labelledby="motion-after-name"
              value={String(motion.turnOffAfter)}
              onChange={(event) =>
                props.onChange({
                  turnOffAfter: Number(event.target.value) as TurnOffAfter,
                })
              }
            >
              {turnOffAfterChoices.map((minutes) => (
                <NativeSelectOption key={minutes} value={String(minutes)}>
                  {words.minutes(minutes)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </SubRow>
        )}
      </PageSection>
      {showFoot && (
        <p
          role={foot.bad ? "status" : undefined}
          className={`m-0 flex gap-1.5 text-[13px] leading-[18px] font-medium ${
            foot.bad ? "text-destructive" : "text-muted-foreground"
          }`}
        >
          {foot.bad && (
            <icons.CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0"
            />
          )}
          <span>{foot.text}</span>
        </p>
      )}
    </div>
  );
}
