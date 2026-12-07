import {
  deviceTypeTraits,
  type AppInfo,
  type DeviceInfo,
  type DeviceType,
  type FoundDevice,
  type Room,
} from "@meetsanctum/app-sdk";
import {
  Button,
  Input,
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
  Problem,
  SegmentedControl,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";

import { BlinkButton } from "./add-devices-cards";
import { addDevicesWords } from "./add-devices-words";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { AskingFields, isComplete } from "./device-asking";
import { deviceGroupOf, deviceGroupTitle } from "./device-groups";
import { devicePageWords } from "./device-page-words";
import { problemReason, RoomPicker, showAsOf } from "./device-parts";
import { QuestionField } from "./device-questions";
import { showAsGroups, showsAsInDialog } from "./show-as-dialog";
import { useFoundAdding } from "./found-adding";
import { canAdd } from "./found-devices";
import { shellWords } from "./shell-words";

// Adding a device found on the home's network from Settings → Devices: one
// dialog from Add to Done, opened by the press itself, so nothing opens on
// its own later. It asks what the device's app asks first, adds it, asks
// each step adding asks once started (a TV's codes), then names and places
// the device where it ended up. Short segments at the top fill as it goes;
// how many is planned from what its app declares, and never shrinks. Until
// the device is in, a click beside the dialog does nothing; Cancel and
// Escape close it, and where its app is asking, only once the core says
// adding stopped, so a pairing never ends half done. Once it's in, what is
// shown is saved as it changes, and Done, × and Escape wait for the name
// to save before closing. Where adding ends between presses, as its app
// stopped or restarted, the core says so at once: the step on show goes,
// the problem is announced, and focus moves to the dialog, so a key pressed
// for the step doesn't land on what replaces it.

export type AddFoundWork = {
  rooms: readonly Room[];
  // The home's devices, live, so the one added shows its latest.
  devices: readonly DeviceInfo[];
  found: readonly FoundDevice[];
  app: (driver: string) => AppInfo | undefined;
  onAdded: (device: DeviceInfo) => void;
  // Answers whether it was saved.
  onSave: (
    device: DeviceInfo,
    changes: {
      name?: string | null;
      roomId?: string | null;
      shownAs?: DeviceType | null;
    },
  ) => Promise<boolean>;
  // Makes a room of this name, answering it.
  onAddRoom: (name: string) => Promise<Room>;
  // Opens an app's page in Settings, where it says why it isn't running.
  onOpenApp?: (appId: string) => void;
  // Where the core says adding ended between presses, as its app stopped.
  live?: LiveFeed;
};

export function AddFoundDialog(props: {
  found: FoundDevice | undefined;
  work: AddFoundWork;
  onClose: () => void;
  // Where focus goes once it closes, as the row it opened from is gone.
  onCloseFocus: () => void;
}) {
  const { found } = props;
  return (
    found && (
      <AddFlow
        key={`${found.driver}\u0000${found.key}`}
        found={found}
        work={props.work}
        onClose={props.onClose}
        onCloseFocus={props.onCloseFocus}
      />
    )
  );
}

function AddFlow(props: {
  found: FoundDevice;
  work: AddFoundWork;
  onClose: () => void;
  onCloseFocus: () => void;
}) {
  const ids = useId();
  const { language, words } = useWords(addDevicesWords);
  const shell = useWords(shellWords).words;
  const { found, work } = props;
  const app = work.app(found.driver);
  const appName = app?.name ?? null;
  const [addedId, setAddedId] = useState<string>();
  const [justAdded, setJustAdded] = useState<DeviceInfo>();
  const [namingRoom, setNamingRoom] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const nameSave = useRef<Promise<boolean> | null>(null);
  const adding = useFoundAdding(
    found,
    appName,
    (device) => {
      setAddedId(device.id);
      setJustAdded(device);
      work.onAdded(device);
    },
    work.live,
  );
  const { asking, doing, failure } = adding;
  const device = addedId
    ? (work.devices.find((each) => each.id === addedId) ?? justAdded)
    : undefined;
  const asksFirst = found.asks.length > 0;
  // A core from before these says neither.
  const later: readonly string[] = found.later ?? [];
  const help = found.help ?? null;

  // A device that asks nothing first is added from the press that opened
  // it, once the dialog is really there: a mount React tries out and drops
  // would otherwise start an attempt and cancel it as it goes.
  const add = useRef(adding.add);
  add.current = adding.add;
  useEffect(() => {
    if (asksFirst) return;
    const timer = window.setTimeout(() => add.current(), 0);
    return () => window.clearTimeout(timer);
  }, [asksFirst]);

  // One segment for what it asks first, or for adding where it asks
  // nothing, and one to name it. An app declares what adding may ask once
  // started for all its devices, not each, so those steps are planned once
  // this device's app asks the first of them, as a TV shows its first code.
  // A wrong answer or a new code stays on the same segment.
  const asksLater = useRef(false);
  if (asking?.asks.some((question) => later.includes(question.id)))
    asksLater.current = true;
  const first = asksFirst ? 1 : 0;
  const asksAhead = Math.max(1, first + (asksLater.current ? later.length : 0));
  const reachedNow = device
    ? asksAhead + 1
    : asking
      ? first +
        1 +
        Math.max(
          0,
          ...asking.asks.map((question) => later.indexOf(question.id)),
        )
      : 1;
  // A step its app didn't plan for adds a segment; none ever empties.
  const most = useRef(asksAhead + 1);
  most.current = Math.max(
    most.current,
    reachedNow + (device ? 0 : 1),
    asksAhead + 1,
  );
  const total = most.current;
  const furthest = useRef(1);
  furthest.current = Math.max(furthest.current, reachedNow);
  const reached = device ? total : Math.min(furthest.current, total - 1);

  const groupTitle =
    device && deviceGroupTitle(language, deviceGroupOf(device));
  const title = device
    ? groupTitle
      ? words.addedTo(groupTitle)
      : words.added
    : words.addNamed(found.name);
  // While its app asks, the line says why, in that app's words.
  const description = device
    ? words.nameAndPlace
    : failure
      ? null
      : asking || asksFirst
        ? help
        : words.takesSeconds;
  const stillStopped = failure?.driverStopped && app && app.state !== "running";
  // Its app's run ended: whether it's back says what to do, and the title
  // already says adding didn't happen.
  const stoppedWords =
    failure?.driverStopped && app
      ? stillStopped
        ? words.appStopped(app.name)
        : words.appRestarted(app.name)
      : null;
  const content = useRef<HTMLDivElement>(null);
  const outside = failure?.outside === true;
  useEffect(() => {
    if (outside) content.current?.focus();
  }, [outside]);
  const notRunning = failure?.notRunning || stillStopped;
  const retry = notRunning ? null : failure?.retry;
  const waitingForDiscovery =
    failure?.driverStopped &&
    !work.found.some(
      (each) =>
        each.driver === found.driver && each.key === found.key && canAdd(each),
    );
  const retryDisabled = waitingForDiscovery || (asksFirst && !adding.complete);
  const opensApp =
    !device && notRunning && appName !== null && work.onOpenApp !== undefined;

  const close = async () => {
    if (device) {
      nameInput.current?.blur();
      // Clicking Done can blur the field before it submits the form.
      const saving = nameSave.current;
      if (saving) {
        const saved = await saving;
        if (nameSave.current !== saving) return;
        nameSave.current = null;
        if (!saved || nameInput.current?.matches(":focus")) return;
      }
      props.onClose();
    } else if (await adding.cancel()) {
      props.onClose();
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (device) void close();
    else if (opensApp) {
      // Nothing was added, so nothing waits for the dialog.
      props.onClose();
      work.onOpenApp!(found.driver);
    } else if (!failure || (retry && !retryDisabled)) {
      if (retry && !asksFirst) adding.add();
      else adding.submit();
    }
  };

  const lastsUp = adding.lastsUp;
  const primary = device
    ? { label: shell.done, disabled: false }
    : asking && !failure?.stopping
      ? {
          label:
            doing === "checking"
              ? words.checking
              : doing === "asking"
                ? words.asking
                : lastsUp && adding.lasting?.lasts
                  ? adding.lasting.lasts.again
                  : words.continue,
          disabled:
            doing !== null ||
            (!lastsUp && !isComplete(asking.asks, adding.answers)),
        }
      : failure
        ? retry
          ? {
              label: retry === "add" ? words.addAgain : shell.tryAgain,
              disabled: retryDisabled,
            }
          : opensApp
            ? { label: words.openApp(appName!), disabled: false }
            : null
        : {
            label: doing === "adding" ? words.adding : words.add,
            disabled: asksFirst && !adding.complete,
            busy: doing !== null,
          };

  const dialog = (
    <DialogContent
      ref={content}
      lang={language}
      showCloseButton={!!device}
      aria-describedby={`${ids}-step ${ids}-description`}
      onEscapeKeyDown={(event) => {
        if (namingRoom) {
          event.preventDefault();
          setNamingRoom(false);
        }
      }}
      onInteractOutside={(event) => {
        if (!device) event.preventDefault();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        props.onCloseFocus();
      }}
    >
      <form onSubmit={submit} className="flex flex-col gap-5">
        <StepSegments total={total} reached={reached} id={`${ids}-step`} />
        <DialogHeader>
          <DialogTitle>
            {title}
            {/* What it is, so a device named after a room isn't heard as
                one, unless its app's line under the title says why it asks. */}
            {!device &&
              found.description &&
              (description === null || description !== help) && (
                <span className="sr-only">{`, ${found.description}`}</span>
              )}
          </DialogTitle>
          {description && (
            <DialogDescription id={`${ids}-description`}>
              {description}
            </DialogDescription>
          )}
        </DialogHeader>
        {device ? (
          <Placing
            device={device}
            work={work}
            nameInput={nameInput}
            nameSave={nameSave}
            namingRoom={namingRoom}
            setNamingRoom={setNamingRoom}
          />
        ) : asking ? (
          <AskingFields
            idPrefix={ids}
            asking={asking}
            answers={adding.answers}
            now={adding.now}
            disabled={doing !== null || failure?.stopping}
            onChange={adding.setAnswer}
          />
        ) : (
          asksFirst &&
          found.asks.map((question, index) => (
            <QuestionField
              key={question.id}
              id={`${ids}-${question.id}`}
              question={question}
              value={adding.answerTo(question.id)}
              refused={adding.refused}
              autoFocus={index === 0}
              disabled={doing !== null}
              onChange={(value) => adding.setAnswer(question.id, value)}
            />
          ))
        )}
        {failure && (
          <Problem
            title={
              failure.stopping
                ? words.couldntStopAdding(found.name)
                : words.couldntAdd(found.name)
            }
          >
            {stoppedWords ?? failure.reason}
          </Problem>
        )}
        <DialogFooter>
          {!device && (
            <Button
              type="button"
              variant="outline"
              disabled={doing === "stopping"}
              onClick={() => void close()}
            >
              {doing === "stopping" ? words.stopping : shell.cancel}
            </Button>
          )}
          {primary && (
            <Button
              type="submit"
              disabled={primary.disabled}
              // Busy, it keeps focus, so Try again has it if adding fails.
              aria-busy={"busy" in primary && primary.busy ? true : undefined}
              aria-disabled={
                "busy" in primary && primary.busy ? true : undefined
              }
            >
              {primary.label}
            </Button>
          )}
        </DialogFooter>
      </form>
    </DialogContent>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void close();
      }}
    >
      {dialog}
    </Dialog>
  );
}

// How far adding has come: short segments centred at the top, filled up to
// the step on show, in the ink, since nothing on them can be pressed. They
// change in place, never moving. A screen reader hears the step with the
// dialog's description instead.
function StepSegments(props: { total: number; reached: number; id: string }) {
  const { words } = useWords(addDevicesWords);
  return (
    <>
      <div
        aria-hidden="true"
        data-slot="step-segments"
        className="-mt-2.5 mb-2 flex justify-center gap-1.5"
      >
        {Array.from({ length: props.total }, (_, index) => (
          <span
            key={index}
            data-reached={index < props.reached ? "" : undefined}
            className={cn(
              "h-1 w-10 rounded-full",
              index < props.reached ? "bg-foreground" : "bg-foreground/50",
            )}
          />
        ))}
      </div>
      <span id={props.id} className="sr-only">
        {words.step(props.reached, props.total)}
      </span>
    </>
  );
}

// The device just added, named and placed: its name saved when someone
// leaves the field, what it's shown as and its room as they're chosen, with
// New room… at the end of the room's menu, and Blink where it can.
function Placing(props: {
  device: DeviceInfo;
  work: AddFoundWork;
  nameInput: RefObject<HTMLInputElement | null>;
  nameSave: RefObject<Promise<boolean> | null>;
  namingRoom: boolean;
  setNamingRoom: (naming: boolean) => void;
}) {
  const { device, work, namingRoom, setNamingRoom } = props;
  const { language, words } = useWords(addDevicesWords);
  const ids = useId();
  const [madeRooms, setMadeRooms] = useState<Room[]>([]);
  const [problem, setProblem] = useState<string>();
  const roomTrigger = useRef<HTMLButtonElement>(null);
  const namedRoom = useRef(false);
  useLayoutEffect(() => {
    if (!namingRoom && namedRoom.current) roomTrigger.current?.focus();
    namedRoom.current = namingRoom;
  }, [namingRoom]);
  const rooms = [
    ...work.rooms,
    ...madeRooms.filter(
      (made) => !work.rooms.some((room) => room.id === made.id),
    ),
  ];
  const save = async (changes: Parameters<AddFoundWork["onSave"]>[1]) => {
    setProblem(undefined);
    const saved = await work.onSave(device, changes);
    if (!saved) setProblem(words.notSaved(device.name));
    return saved;
  };
  const showAs = showAsOf(language, device);
  const groups = showsAsInDialog(device)
    ? showAsGroups(language, device)
    : null;
  const showAsWords = devicePageWords[language].showAs;

  return (
    <div className="flex flex-col gap-4">
      <NameField
        id={`${ids}-name`}
        device={device}
        input={props.nameInput}
        onSave={(name) => {
          props.nameSave.current = save({ name });
        }}
      />
      {showAs && groups ? (
        // A plug's or a switch's choices, too many to sit side by side, in
        // their groups; this dialog's name field names an Other.
        <div className="flex flex-col gap-1.5">
          <label className="text-[13px] font-medium" htmlFor={`${ids}-show-as`}>
            {words.showAs}
          </label>
          <NativeSelect
            id={`${ids}-show-as`}
            className="w-full"
            value={showAs.current}
            onChange={(event) =>
              void save({ shownAs: showAs.choice(event.target.value) })
            }
          >
            <NativeSelectOption value={groups.own.id}>
              {groups.own.title}
            </NativeSelectOption>
            {groups.groups.map(({ group, options }) => (
              <NativeSelectOptGroup key={group} label={showAsWords[group]}>
                {options.map((option) => (
                  <NativeSelectOption key={option.id} value={option.id}>
                    {deviceTypeTraits(option.id).named
                      ? showAsWords.other
                      : option.title}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            ))}
          </NativeSelect>
        </div>
      ) : showAs ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium" id={`${ids}-show-as`}>
            {words.showAs}
          </span>
          <SegmentedControl
            fill
            label={words.showAsOf(device.name)}
            options={showAs.options.map((option) => ({
              value: option.id,
              label: option.title,
            }))}
            value={showAs.current}
            wraps
            onValueChange={(value) =>
              void save({ shownAs: showAs.choice(value) })
            }
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium">{words.room}</span>
        {namingRoom ? (
          <NewRoom
            onClose={() => setNamingRoom(false)}
            onAdd={async (name) => {
              const room = await work.onAddRoom(name);
              setMadeRooms((before) => [...before, room]);
              return room;
            }}
            onMove={(roomId) => save({ roomId })}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <RoomPicker
              triggerRef={roomTrigger}
              device={device}
              rooms={rooms}
              onChange={(roomId) => void save({ roomId })}
              onNewRoom={() => setNamingRoom(true)}
            />
            {device.identify && <BlinkButton device={device} />}
          </div>
        )}
      </div>
      {problem && <Problem title={problem}>{words.tryInAMoment}</Problem>}
    </div>
  );
}

function NameField(props: {
  id: string;
  device: DeviceInfo;
  input: RefObject<HTMLInputElement | null>;
  onSave: (name: string | null) => void;
}) {
  const { device } = props;
  const shell = useWords(shellWords).words;
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={props.id} className="text-[13px] font-medium">
        {shell.name}
      </label>
      <Input
        id={props.id}
        ref={props.input}
        value={draft ?? device.name}
        maxLength={120}
        autoFocus
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft === null) return;
          setDraft(null);
          const name = draft.trim();
          if (name !== device.name) props.onSave(name || null);
        }}
        onKeyDown={(event) => {
          // Enter saves the name, rather than closing the dialog.
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

// A room made right here: its name, then Add room puts the device in it.
// Cancel or Escape goes back to the room's menu.
function NewRoom(props: {
  onClose: () => void;
  onAdd: (name: string) => Promise<Room>;
  onMove: (roomId: string) => Promise<boolean>;
}) {
  const id = useId();
  const { language, words } = useWords(addDevicesWords);
  const shell = useWords(shellWords).words;
  const field = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<{ room: string; reason: string }>();
  const open = useRef(false);
  const made = useRef(new Map<string, string>());
  useLayoutEffect(() => {
    open.current = true;
    field.current?.focus();
    return () => {
      open.current = false;
    };
  }, []);
  const close = () => {
    open.current = false;
    props.onClose();
  };
  const add = async () => {
    const wanted = name.trim();
    if (!wanted || working) return;
    setWorking(true);
    setProblem(undefined);
    try {
      const roomId = made.current.get(wanted) ?? (await props.onAdd(wanted)).id;
      if (!open.current) return;
      made.current.set(wanted, roomId);
      const moved = await props.onMove(roomId);
      if (open.current && moved) close();
    } catch (error) {
      if (open.current)
        setProblem({ room: wanted, reason: problemReason(language, error) });
    } finally {
      if (open.current) setWorking(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        {words.newRoom}
      </label>
      <Input
        id={id}
        ref={field}
        value={name}
        placeholder={words.newRoom}
        maxLength={60}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void add();
          }
        }}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={close}>
          {shell.cancel}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={working || !name.trim()}
          onClick={() => void add()}
        >
          {working ? words.adding : words.addRoom}
        </Button>
      </div>
      {problem && (
        <Problem title={words.couldntAdd(problem.room)}>
          {problem.reason}
        </Problem>
      )}
    </div>
  );
}
