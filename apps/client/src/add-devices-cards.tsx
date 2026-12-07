import type {
  DeviceInfo,
  DeviceType,
  JoinedDevice,
  Language,
  Room,
} from "@meetsanctum/app-sdk";
import { Button, Input, Problem, useWords } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import { Check, ChevronDown, CircleAlert } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  type Ref,
} from "react";

import { addDevicesWords } from "./add-devices-words";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { coreJson } from "./core-fetch";
import {
  DeviceIcon,
  problemReason,
  roomName,
  RoomPicker,
  showAsOf,
} from "./device-parts";
import { KnotLoader } from "./knot-loader";
import { ShowAsDialog, showsAsInDialog } from "./show-as-dialog";
import { shellWords } from "./shell-words";

// The cards of Add devices, one for each device found, joining or added:
// what it is, and once it is ready its name, what it is shown as and its
// room, set right on the card. A card says how a device got on by its look:
// neutral while it waits or joins, green with a check once it is added or
// ready, red where it did not finish joining. Cards in a row grow with their
// content and match the tallest. The Show as button shortens its label with
// an ellipsis when space runs out. A device added or ready for the first time
// while someone watches is greeted once: a warm light sweeps across its
// card, and a light's round glows as a bulb switching on.

// Add devices' grid of cards: two a row, three from 640 px and four from
// 768 px, so that no card is much narrower than a phone's two.
export const deviceCardGrid =
  "m-0 grid w-full list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 sm:gap-4 md:grid-cols-4";

/** What a card saves of its device. */
export type DeviceChanges = {
  name?: string | null;
  roomId?: string | null;
  shownAs?: DeviceType | null;
};

/** What the cards of a page can do, from Add devices. */
export type CardWork = {
  rooms: readonly Room[];
  // Answers whether it was saved.
  onSave: (device: DeviceInfo, changes: DeviceChanges) => Promise<boolean>;
  // Makes a room of this name, answering its id.
  onAddRoom: (name: string) => Promise<string>;
  // Asks whether to remove a device, first.
  onRemove: (device: DeviceInfo) => void;
  // Whether a device is yet to be greeted, and that it was.
  isFresh: (id: string) => boolean;
  onGreeted: (id: string) => void;
};

/**
 * How far a device that joined has come, in words. One that is ready and
 * has nothing Sanctum can use says so: it is the household's to name and
 * place all the same.
 */
export function stageText(
  language: Language,
  joined: JoinedDevice,
  device?: DeviceInfo,
) {
  const { stage } = addDevicesWords[language];
  switch (joined.stage) {
    case "joined":
      return stage.joining;
    case "interviewing":
      return stage.settingUp;
    case "ready":
      if (device && device.capabilities.length === 0) {
        return stage.cantUse;
      }
      return joined.known ? stage.joinedAgain : stage.ready;
    case "unsupported":
      return stage.cantUse;
    case "failed":
      return stage.failed;
  }
}

type Tone = "neutral" | "success" | "error";

// A card's tint runs out before its foot, so a problem there, such as
// Blink's, stands on the glass alone.
const tones: Record<Tone, string> = {
  neutral:
    "from-white/12 to-white/0 to-85% inset-shadow-[0_1px_0_rgb(255_255_255/0.1),0_0_0_1px_rgb(255_255_255/0.12)]",
  success:
    "from-(--leaf)/20 to-(--leaf)/0 to-85% inset-shadow-[0_1px_0_rgb(255_255_255/0.08),0_0_0_1px_rgb(52_199_89/0.42)]",
  error:
    "from-(--ruby)/20 to-(--ruby)/0 to-85% inset-shadow-[0_1px_0_rgb(255_255_255/0.08),0_0_0_1px_rgb(255_59_48/0.45)]",
};

const rounds: Record<Tone, string> = {
  neutral: "bg-white/14",
  success: "bg-(--leaf)/24 shadow-[inset_0_0_0_1px_rgb(52_199_89/0.5)]",
  error:
    "bg-(--ruby)/24 text-(--ruby-on-carbon) shadow-[inset_0_0_0_1px_rgb(255_59_48/0.5)]",
};

/** A card in Add devices' grid, in the look of how its device got on. */
export function DeviceCard(props: {
  ref?: Ref<HTMLLIElement>;
  tabIndex?: number;
  tone?: Tone;
  index?: number;
  waitMs?: number;
  label?: string;
  children: ReactNode;
}) {
  return (
    <li
      ref={props.ref}
      tabIndex={props.tabIndex}
      aria-label={props.label}
      style={
        {
          "--card-stagger": `${(props.index ?? 0) * 80}ms`,
          "--card-wait": `${props.waitMs ?? 0}ms`,
        } as CSSProperties
      }
      className={cn(
        "relative flex min-h-55 flex-col items-center rounded-lg bg-linear-to-b px-4 pt-4.5 pb-4 text-center shadow-[0_16px_40px_rgb(0_0_0/0.24)] reduce-effects:shadow-none",
        "animate-in fill-mode-both fade-in-0 motion-safe:slide-in-from-bottom-4 motion-safe:animation-duration-500 motion-safe:[animation-delay:calc(var(--card-stagger)+var(--card-wait))] motion-reduce:[animation-delay:var(--card-stagger)]",
        tones[props.tone ?? "neutral"],
      )}
    >
      {props.children}
    </li>
  );
}

/**
 * A card's round: the device's icon, or what stands for it while it joins,
 * with a check on its edge once it is ready.
 */
export function CardRound(props: {
  tone?: Tone;
  // Read out where the check stands for words, such as "Ready".
  done?: string;
  // Glows once, as a bulb switching on.
  glows?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="relative shrink-0">
      <span
        aria-hidden="true"
        className={cn(
          "relative flex size-12 items-center justify-center overflow-hidden rounded-full [&_svg:not(.knot-loader)]:relative [&_svg:not(.knot-loader)]:size-5.5",
          rounds[props.tone ?? "neutral"],
        )}
      >
        {props.glows && <span className="add-devices-glow" />}
        {props.children}
      </span>
      {props.done && (
        <span
          role="img"
          aria-label={props.done}
          // Dark green under the White check, about 5 : 1.
          className="absolute -top-0.75 -right-1.25 flex size-5 items-center justify-center rounded-full bg-[#1f8039] text-white shadow-[0_0_0_2.5px_rgb(41_48_43)]"
        >
          <Check aria-hidden="true" strokeWidth={3} className="size-3" />
        </span>
      )}
    </span>
  );
}

/** The device's own icon, in a card's round. */
export const TypeIcon = (props: {
  device?: DeviceInfo;
  type?: string | null;
}) => <DeviceIcon device={props.device} type={props.type} bare />;

/** What it is, or what is going on with it, under its name. */
export function CardLine(props: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "mt-1.5 text-[13px] leading-[18px] font-medium text-(--silver)",
        props.className,
      )}
    >
      {props.children}
    </span>
  );
}

/** What a card does, at its foot. */
export function CardFoot(props: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "mt-auto flex w-full flex-wrap justify-center gap-1.5 pt-3",
        props.className,
      )}
    >
      {props.children}
    </div>
  );
}

// A device added or ready, named and placed right here: green with a check.
export function ReadyCardContent(props: {
  device: DeviceInfo;
  // What it is, or that it joined again.
  line: string | null;
  done: string;
  // Whether it is new to the home, to be greeted as it appears.
  isNew: boolean;
  work: CardWork;
}) {
  const { device, work } = props;
  // Decided as it appears, so that the greeting runs once and to its end.
  const [greets] = useState(() => props.isNew && work.isFresh(device.id));
  useEffect(() => {
    if (greets) work.onGreeted(device.id);
  }, [greets, work, device.id]);
  const isLight = device.capabilities.some((each) => each.kind === "light");
  return (
    <>
      {greets && <span aria-hidden="true" className="add-devices-sweep" />}
      <CardRound tone="success" done={props.done} glows={greets && isLight}>
        <TypeIcon device={device} />
      </CardRound>
      <NameField
        device={device}
        onSave={(name) => void work.onSave(device, { name })}
      />
      {props.line && <CardLine className="mt-2">{props.line}</CardLine>}
      <CardFoot className="flex-col flex-nowrap items-stretch gap-2">
        <ShowAsChoice device={device} work={work} />
        <RoomChoice
          device={device}
          work={work}
          beside={device.identify && <BlinkButton device={device} />}
        />
      </CardFoot>
    </>
  );
}

// Blink: has the device show itself, as a light blinks, so a person sees
// which one it is. It says so while the device blinks, and under it why
// where it couldn't, with Blink as the way to try again.
export function BlinkButton(props: { device: DeviceInfo }) {
  const { language, words } = useWords(addDevicesWords);
  const [blinking, setBlinking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const blink = async () => {
    setProblem(undefined);
    setBlinking(true);
    try {
      await coreJson("/api/devices/identify", {
        method: "POST",
        json: { id: props.device.id },
      });
      // About as long as a device takes to blink and settle.
      timer.current = window.setTimeout(() => setBlinking(false), 2_500);
    } catch (error) {
      setBlinking(false);
      setProblem(problemReason(language, error));
    }
  };
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={blinking}
        aria-label={words.blinkNamed(props.device.name)}
        onClick={() => void blink()}
      >
        {blinking ? words.blinking : words.blink}
      </Button>
      {problem && (
        <Problem
          title={words.didntBlink(props.device.name)}
          className="mt-1 basis-full"
        >
          {problem}
        </Problem>
      )}
    </>
  );
}

// A device Sanctum can't use: named and placed all the same, or removed.
function UnusableCardContent(props: { device: DeviceInfo; work: CardWork }) {
  const { device, work } = props;
  const { words } = useWords(addDevicesWords);
  return (
    <>
      <CardRound>
        <TypeIcon device={device} />
      </CardRound>
      <NameField
        device={device}
        onSave={(name) => void work.onSave(device, { name })}
      />
      <CardLine className="mt-2">{words.cantUseKeep}</CardLine>
      <CardFoot className="flex-col flex-nowrap items-stretch gap-2">
        <ShowAsChoice device={device} work={work} />
        <RoomChoice
          device={device}
          work={work}
          beside={
            <Button
              variant="outline"
              size="sm"
              aria-label={words.removeNamed(device.name)}
              onClick={() => work.onRemove(device)}
            >
              {words.remove}
            </Button>
          }
        />
      </CardFoot>
    </>
  );
}

// What a device is shown as, where its type may be shown as another: a
// button with the one in effect under its label, which opens the choices as
// a menu, as the room's button under it does. Side by side the choices
// would not fit a card, such as "Media player", "TV" and "Speaker".
function ShowAsChoice(props: { device: DeviceInfo; work: CardWork }) {
  const { language, words } = useWords(addDevicesWords);
  // The dialog of a plug's or a switch's choices, while it is open.
  const [choosing, setChoosing] = useState(false);
  // The choice last picked while its save waits. The card shows the saved
  // one until then, so picking that again is a change of mind to save, and
  // picking what is already asked for, or shown with nothing waiting, isn't.
  const asked = useRef<string | null>(null);
  const showAs = showAsOf(language, props.device);
  if (!showAs) return null;
  const current =
    showAs.options.find((option) => option.id === showAs.current) ??
    showAs.options[0]!;
  return (
    // The button may take 6 px of the card's padding at each side, so that
    // "Lautsprecher" fits a card in a phone's two columns from 360 px up.
    <div className="-mx-1.5 flex flex-col items-center gap-1">
      <span aria-hidden="true" className="text-xs font-medium text-(--silver)">
        {words.showAs}
      </span>
      {showsAsInDialog(props.device) ? (
        <>
          <Button
            variant="outline"
            size="sm"
            lang={language}
            aria-label={words.showAsChosen(props.device.name, current.title)}
            aria-haspopup="dialog"
            className="max-w-full"
            onClick={() => setChoosing(true)}
          >
            <span className="truncate">{current.title}</span>
            <ChevronDown data-icon="inline-end" />
          </Button>
          <ShowAsDialog
            device={choosing ? props.device : undefined}
            roomName={roomName(props.work.rooms, props.device.roomId)}
            onShowAs={(device, shownAs) =>
              void props.work.onSave(device, { shownAs })
            }
            onName={(device, name) => void props.work.onSave(device, { name })}
            onClose={() => setChoosing(false)}
          />
        </>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              lang={language}
              aria-label={words.showAsChosen(props.device.name, current.title)}
              className="max-w-full"
            >
              <span className="truncate">{current.title}</span>
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent lang={language} align="center" className="w-44">
            <DropdownMenuRadioGroup
              value={current.id}
              onValueChange={(value) => {
                if (value === (asked.current ?? current.id)) return;
                asked.current = value;
                void props.work
                  .onSave(props.device, { shownAs: showAs.choice(value) })
                  .finally(() => {
                    if (asked.current === value) asked.current = null;
                  });
              }}
            >
              {showAs.options.map((option) => (
                <DropdownMenuRadioItem key={option.id} value={option.id}>
                  {option.title}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

// Which room a device is in, with New room… at the end of the menu, which
// makes one right here: its name in a labelled field, and Add room puts the
// device in it. Cancel or Escape goes back to the menu.
function RoomChoice(props: {
  device: DeviceInfo;
  work: CardWork;
  // Beside the menu, such as Remove.
  beside?: ReactNode;
}) {
  const { device, work } = props;
  const { language, words } = useWords(addDevicesWords);
  const shell = useWords(shellWords).words;
  const id = useId();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<{ room: string; reason: string }>();
  const field = useRef<HTMLInputElement>(null);
  const roomTrigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  // Which naming this is, so that one given up with Escape moves nothing;
  // and the room it made, so that trying again moves the device there
  // rather than making another.
  const attempt = useRef(0);
  const made = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (naming) field.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      roomTrigger.current?.focus();
    }
  }, [naming]);

  const leave = () => {
    attempt.current += 1;
    made.current = undefined;
    restoreFocus.current =
      field.current?.form?.contains(document.activeElement) ?? false;
    setNaming(false);
    setName("");
    setProblem(undefined);
    setWorking(false);
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const wanted = name.trim();
    if (!wanted || working) return;
    const mine = ++attempt.current;
    setWorking(true);
    setProblem(undefined);
    try {
      const roomId = made.current ?? (await work.onAddRoom(wanted));
      // A room made after Escape is left alone, not kept for the next try.
      if (mine !== attempt.current) return;
      made.current = roomId;
      const moved = await work.onSave(device, { roomId });
      if (mine !== attempt.current) return;
      // The overlay says why it couldn't; the form stays to try again.
      if (moved) leave();
    } catch (error) {
      if (mine === attempt.current)
        setProblem({ room: wanted, reason: problemReason(language, error) });
    } finally {
      if (mine === attempt.current) setWorking(false);
    }
  };

  if (naming) {
    return (
      <form
        data-slot="add-devices-new-room"
        onSubmit={add}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            leave();
          }
        }}
        className="flex flex-col gap-1 text-start"
      >
        <label htmlFor={id} className="text-xs font-medium text-(--silver)">
          {words.newRoom}
        </label>
        <Input
          id={id}
          ref={field}
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          className="h-8 bg-black/14 pointer-coarse:h-11"
        />
        <div className="mt-1 flex flex-wrap justify-end gap-1.5">
          <Button type="button" variant="ghost" size="sm" onClick={leave}>
            {shell.cancel}
          </Button>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={working || !name.trim()}
          >
            {working ? words.adding : words.addRoom}
          </Button>
        </div>
        {problem && (
          <Problem title={words.couldntAdd(problem.room)} className="mt-1">
            {problem.reason}
          </Problem>
        )}
      </form>
    );
  }
  return (
    <div className="flex flex-wrap justify-center gap-1.5">
      <RoomPicker
        triggerRef={roomTrigger}
        device={device}
        rooms={work.rooms}
        onChange={(roomId) => void work.onSave(device, { roomId })}
        onNewRoom={() => setNaming(true)}
      />
      {props.beside}
    </div>
  );
}

// A device that joined: how far it has come while it joins, then the card
// of a ready device; red where it did not finish joining. One Sanctum
// cannot use is named and placed all the same, in the neutral look.
export function JoinedCard(props: {
  joined: JoinedDevice;
  device?: DeviceInfo;
  work: CardWork;
  index?: number;
  waitMs?: number;
}) {
  const { joined, device, index, waitMs } = props;
  const { language, words } = useWords(addDevicesWords);
  const isReady = joined.stage === "ready" && device !== undefined;
  const isUsable = isReady && device.capabilities.length > 0;
  const stage = stageText(language, joined, device);
  const hasFailed = joined.stage === "failed";
  const isWorking =
    joined.stage === "joined" || joined.stage === "interviewing";
  // Keep the same list item as the device progresses, so its entrance runs once.
  return (
    <DeviceCard
      index={index}
      waitMs={waitMs}
      tone={isUsable ? "success" : hasFailed ? "error" : "neutral"}
    >
      {isUsable ? (
        <ReadyCardContent
          device={device}
          line={joined.known ? words.stage.joinedAgain : joined.description}
          done={stage}
          isNew={!joined.known}
          work={props.work}
        />
      ) : isReady ? (
        <UnusableCardContent device={device} work={props.work} />
      ) : hasFailed ? (
        <>
          <CardRound tone="error">
            <CircleAlert />
          </CardRound>
          <span className="mt-3.5 text-[15.5px] font-semibold">{stage}</span>
          <CardLine>{words.resetAndStartAgain}</CardLine>
        </>
      ) : (
        <>
          <CardRound>
            {isWorking ? (
              <KnotLoader className="size-7" />
            ) : (
              <TypeIcon device={device} />
            )}
          </CardRound>
          {/* A device the home has goes by its name while it joins again. */}
          <span className="mt-3.5 text-[15.5px] font-semibold">
            {device?.name ?? joined.description ?? words.newDevice}
          </span>
          <CardLine>{isWorking ? stage : `${stage}.`}</CardLine>
        </>
      )}
    </DeviceCard>
  );
}

// A device's name, saved when the field is left. Left empty, the device is
// named after its room again, and the field follows the name the core
// gives it while nobody is typing.
function NameField(props: {
  device: DeviceInfo;
  onSave: (name: string | null) => void;
}) {
  const { device } = props;
  const { words } = useWords(addDevicesWords);
  const [draft, setDraft] = useState(device.name);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!typing) setDraft(device.name);
  }, [device.name, typing]);

  return (
    <Input
      aria-label={words.nameFor(device.driverName)}
      value={draft}
      maxLength={120}
      onFocus={() => setTyping(true)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        setTyping(false);
        const name = draft.trim();
        if (name !== device.name) props.onSave(name || null);
        if (!name) setDraft(device.name);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className="mt-3 h-8 w-full bg-black/14 text-center text-sm font-semibold pointer-coarse:h-11"
    />
  );
}
