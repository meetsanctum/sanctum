import { Button, icons, useWords } from "@meetsanctum/ui-sdk";
import type { Entry, Setup, Snapshot } from "../model";
import { energyWords } from "../words";
import { addable, type Part } from "./parts";
import { HeatingSheet } from "./heating";
import { TankSheet } from "./tank-setup";
import { BatterySheet } from "./battery-setup";

/** Saves a setup, and a first reading after it; true once both are saved. */
export type Apply = (settings: Setup, first?: Entry) => Promise<boolean>;

export type Opened = { part: Part; editing: boolean };

export function SetupSheet(props: {
  opened: Opened;
  data: Snapshot;
  busy: boolean;
  problem?: string;
  apply: Apply;
  close: () => void;
}) {
  const { opened, ...rest } = props;
  const sheet = { ...rest, editing: opened.editing };
  if (opened.part === "heating") return <HeatingSheet {...sheet} />;
  if (opened.part === "tank") return <TankSheet {...sheet} />;
  return <BatterySheet {...sheet} />;
}

// What can be tracked, in three groups: the heating, storage (an oil tank and
// a battery) and electricity, whose parts are coming soon and dimmed. On an
// empty Energy it asks what to track; under the overview it offers what is
// not tracked yet, in place.

const glyphs = {
  heating: icons.Heater,
  tank: icons.Cylinder,
  battery: icons.BatteryMedium,
} as const;

function Row(props: {
  icon: icons.LucideIcon;
  title: string;
  children: React.ReactNode;
  soon?: boolean;
}) {
  const Icon = props.icon;
  return (
    <div
      aria-disabled={props.soon || undefined}
      className="flex min-h-12 items-center gap-3 px-2.5 py-1.5"
    >
      <Icon
        aria-hidden
        className={"size-6 shrink-0" + (props.soon ? " opacity-45" : "")}
      />
      <span
        className={
          "min-w-0 grow text-[15px]" +
          (props.soon ? " text-muted-foreground" : "")
        }
      >
        {props.title}
      </span>
      {props.children}
    </div>
  );
}

export function PartList(props: {
  settings: Setup;
  start: boolean;
  open: (part: Part) => void;
}) {
  const { words: w } = useWords(energyWords);
  const free = addable(props.settings);
  const names = { heating: w.heating, tank: w.tank, battery: w.battery };
  const add = (part: Part) => (
    <Row key={part} icon={glyphs[part]} title={names[part]}>
      <Button
        type="button"
        variant={props.start ? "link" : "outline"}
        size={props.start ? "label" : "sm"}
        aria-label={(props.start ? w.setUp : w.add) + " " + names[part]}
        onClick={() => props.open(part)}
      >
        {props.start ? w.setUp : w.add}
      </Button>
    </Row>
  );
  const groups: [string, string, React.ReactNode[]][] = [
    [
      "energy-heating",
      w.heating,
      free.includes("heating") ? [add("heating")] : [],
    ],
    [
      "energy-storage",
      w.storage,
      free.filter((part) => part !== "heating").map(add),
    ],
    [
      "energy-electricity",
      w.electricity,
      (
        [
          [icons.Zap, w.homeUse],
          [icons.Sun, w.solar],
          [icons.EvCharger, w.ev],
        ] as const
      ).map(([icon, title]) => (
        <Row key={title} icon={icon} title={title} soon>
          <span className="shrink-0 text-sm text-muted-foreground">
            {w.soon}
          </span>
        </Row>
      )),
    ],
  ];
  return (
    <div className="flex flex-col gap-6">
      {props.start ? (
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-2xl font-medium">{w.track}</h2>
          <p className="m-0 text-[15px] text-muted-foreground">{w.trackHint}</p>
        </div>
      ) : (
        <h2 className="m-0 text-lg font-medium">{w.alsoTrack}</h2>
      )}
      {groups.map(([id, title, rows]) =>
        rows.length ? (
          <section
            key={id}
            aria-labelledby={id}
            className="flex flex-col gap-2"
          >
            <h3 id={id} className="m-0 text-[15px] leading-[22px] font-medium">
              {title}
            </h3>
            <div className="flex flex-col gap-0.5 rounded-lg bg-card p-1.5">
              {rows}
            </div>
          </section>
        ) : null,
      )}
    </div>
  );
}
