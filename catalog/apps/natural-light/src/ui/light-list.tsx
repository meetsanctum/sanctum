import { Button, PageSection, Switch, useWords } from "@meetsanctum/ui-sdk";
import { useState } from "react";

import { naturalLightWords } from "../words";
import {
  kelvin,
  percent,
  type LightRow,
  type NaturalLightView,
  type RoomLights,
} from "./use-natural-light";

// The lights that take a colour temperature, by room once the page may read
// the home's rooms, each room in a section of its own with a switch for all
// its lights. Each light has where it stands and a switch to have it follow
// the curve or leave it out, and Resume for one a mood or a person paused.
// A light someone dimmed keeps following the curve's colour, and Resume
// brings its brightness back too. Every light follows unless it is left
// out. A refusal leaves the switch as
// it was and says so on its row, or beside its room's name.

const muted = "text-[13px] leading-[18px] font-medium text-muted-foreground";

type Said = ReturnType<typeof useWords<typeof naturalLightWords.en>>;

function status({ language, words }: Said, light: LightRow): string {
  const { target } = light;
  if (!target) {
    return words.notFollowing;
  }
  if (target.status === "off") {
    return words.isOff;
  }
  if (target.status === "waiting" || target.colorTemperature === null) {
    return words.waitingForLocation;
  }
  const colour = kelvin(language, target.colorTemperature);
  if (target.status === "dimmed") {
    return words.followingDimmed(colour);
  }
  if (target.status === "paused") {
    return words.paused;
  }
  return target.brightness === null
    ? words.following(colour)
    : words.followingAt(colour, percent(language, target.brightness));
}

/** How many of a room's lights follow, in words. */
export function roomWords(words: Said["words"], lights: readonly LightRow[]) {
  const following = lights.filter((light) => light.target !== null).length;
  if (following === 0) return words.noneFollow;
  if (following === lights.length) {
    return lights.length === 1
      ? words.itsLightFollows
      : words.allFollow(lights.length);
  }
  return words.someFollow(following, lights.length);
}

export function LightList(props: { view: NaturalLightView }) {
  const { view } = props;
  const { language, words } = useWords(naturalLightWords);
  if (!view.loaded) {
    return null;
  }
  if (view.lights.length === 0) {
    return (
      <div lang={language} className="flex min-w-0 shrink-0 flex-col">
        <PageSection id="natural-light-lights" title={words.lights}>
          <p className={`m-0 px-2.5 py-2 ${muted}`}>{words.noLights}</p>
        </PageSection>
      </div>
    );
  }
  if (!view.rooms) {
    return (
      <div lang={language} className="flex max-w-md shrink-0 flex-col">
        <PageSection id="natural-light-lights" title={words.lights}>
          <Rows lights={view.lights} view={view} />
        </PageSection>
      </div>
    );
  }
  return (
    <div lang={language} className="flex max-w-md shrink-0 flex-col gap-5">
      {view.rooms.map((room) => (
        <Room key={room.id ?? ""} room={room} view={view} />
      ))}
    </div>
  );
}

// A room's lights, under its name with how many follow and a switch for
// them all: on while any of them follows. Switching it has every light in
// the room follow, or leaves them all out.
function Room(props: { room: RoomLights; view: NaturalLightView }) {
  const { room, view } = props;
  const { words } = useWords(naturalLightWords);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const following = room.lights.some((light) => light.target !== null);

  async function change(follow: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      setFailed((await view.followRoom(room, follow)) > 0);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const id = `natural-light-room-${room.id ?? "none"}`;
  return (
    <PageSection
      id={id}
      title={room.name}
      hint={failed ? words.notEveryChanged : roomWords(words, room.lights)}
      action={
        <Switch
          aria-label={
            room.id === null
              ? words.noRoomFollows
              : words.roomFollows(room.name)
          }
          checked={following}
          disabled={busy}
          onCheckedChange={(checked) => void change(checked)}
        />
      }
    >
      <Rows lights={room.lights} view={view} />
    </PageSection>
  );
}

function Rows(props: { lights: readonly LightRow[]; view: NaturalLightView }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {props.lights.map((light) => (
        <Row
          key={`${light.device}/${light.capability}`}
          light={light}
          view={props.view}
        />
      ))}
    </ul>
  );
}

function Row(props: { light: LightRow; view: NaturalLightView }) {
  const { light, view } = props;
  const said = useWords(naturalLightWords);
  const { words } = said;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const following = light.target !== null;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex min-h-14 items-center gap-3 rounded-sm px-2.5 py-2">
      <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
        <span className="truncate text-sm font-medium">{light.name}</span>
        <span className={`truncate ${muted}`}>
          {failed ? words.notChanged : status(said, light)}
        </span>
      </span>
      {(light.target?.status === "paused" ||
        light.target?.status === "dimmed") && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => view.resume(light))}
        >
          {words.resume}
        </Button>
      )}
      <Switch
        aria-label={words.lightFollows(light.name)}
        checked={following}
        disabled={busy}
        onCheckedChange={(checked) =>
          void run(() => view.follow(light, checked))
        }
      />
    </li>
  );
}
