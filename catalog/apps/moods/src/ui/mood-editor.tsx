import type { Room, LightCommand } from "@meetsanctum/app-sdk";
import {
  icons,
  artworkOf,
  Card,
  RoomIllustration,
  Switch,
  Slider,
  number,
  NativeSelect,
  NativeSelectOption,
  Button,
  Input,
  type PageProps,
  tileIconOf,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { moodIcons, type MoodIcon } from "../moods/icons.js";
import { keyOf, lightKey, type PreviewLight } from "../moods/light-states.js";
import { lightsOf, smartDefinition, type CatalogMood } from "../moods/smart.js";
import { moodsWords } from "../words";
import {
  applyLightCommand,
  changes,
  draftTile,
  applyPreset,
  moodBrightness,
  scaleBrightness,
  fillDraft,
  moodLightsOf,
  roomLights,
  type Draft,
  type Mood,
} from "./mood-draft";
import {
  MoodPreview,
  previewAppearance,
  EditorFooter,
  EditorHeader,
  EditorDialog,
  useMoodEditing,
} from "./mood-editing";
import { DraftLights } from "./draft-light";
import { MoodPicker } from "./mood-picker";

import { useMoodsApp } from "./state";

// A new mood starts with the room's current lights. Presets replace the
// draft's light settings. Only an explicit preview drives the real lights.

function MoodName(props: {
  name: string;
  icon: MoodIcon;
  onName: (name: string) => void;
  onIcon: (icon: MoodIcon) => void;
}) {
  const { words } = useWords(moodsWords);
  const [choosing, setChoosing] = useState(false);
  const Icon = tileIconOf[props.icon];
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-lg bg-foreground/8 p-2 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50">
      <Button
        type="button"
        variant="tile"
        size="icon-lg"
        aria-label={words.icon}
        aria-description={words.icons[props.icon]}
        aria-haspopup="dialog"
        aria-expanded={choosing}
        onClick={() => setChoosing(true)}
      >
        <Icon aria-hidden="true" className="size-5" />
      </Button>
      <Input
        id="mood-name"
        aria-label={words.moodName}
        required
        value={props.name}
        maxLength={120}
        placeholder={words.namePlaceholder}
        onChange={(event) => props.onName(event.target.value)}
        className="h-10 min-w-0 flex-1 border-0 bg-transparent text-[15px] font-medium shadow-none focus-visible:ring-0 md:text-[15px] dark:bg-transparent"
      />
      {choosing && (
        <IconPicker
          value={props.icon}
          onChange={(icon) => {
            props.onIcon(icon);
            setChoosing(false);
          }}
          onCancel={() => setChoosing(false)}
        />
      )}
    </div>
  );
}

// Arrows move the pending choice. Selecting an icon or pressing Done
// accepts it, and Escape leaves the original icon in place.
function IconPicker(props: {
  value: MoodIcon;
  onChange: (icon: MoodIcon) => void;
  onCancel: () => void;
}) {
  const { words } = useWords(moodsWords);
  const [pending, setPending] = useState(props.value);
  const buttons = useRef(new Map<MoodIcon, HTMLButtonElement>());
  const onKeyDown = (event: KeyboardEvent) => {
    const by =
      { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -6, ArrowDown: 6 }[event.key] ??
      0;
    if (by === 0) return;
    event.preventDefault();
    const at = moodIcons.indexOf(pending);
    const next =
      moodIcons[(at + by + moodIcons.length) % moodIcons.length] ?? pending;
    setPending(next);
    buttons.current.get(next)?.focus();
  };
  return (
    <EditorDialog
      title={words.icon}
      onDone={() => props.onChange(pending)}
      onCancel={props.onCancel}
    >
      <div
        role="radiogroup"
        aria-label={words.icon}
        onKeyDown={onKeyDown}
        className="grid grid-cols-6 justify-items-center gap-x-1 gap-y-2 px-3 pb-5"
      >
        {moodIcons.map((icon) => {
          const Icon = tileIconOf[icon];
          const chosen = icon === pending;
          return (
            <Button
              variant="tile"
              size="icon-lg"
              key={icon}
              ref={(element) => {
                if (element) buttons.current.set(icon, element);
                else buttons.current.delete(icon);
              }}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={words.icons[icon]}
              tabIndex={chosen ? 0 : -1}
              onClick={() => props.onChange(icon)}
            >
              <Icon aria-hidden="true" className="size-[18px]" />
            </Button>
          );
        })}
      </div>
    </EditorDialog>
  );
}

type Identity = { name: string; icon: MoodIcon; pickedIcon?: boolean };
type LightingSnapshot = {
  draft: Draft;
  preset: string | null;
  balance?: Draft;
};

function MoodEditor(props: {
  openDevice: PageProps["openDevice"];
  room: Room;
  copy?: Mood;
  rooms: Room[];
  chooseRoom: boolean;
  identity?: Identity;
  onRoom: (id: string, identity: Identity) => void;
  mood?: Mood;
  leave: () => void;
}) {
  const { room, mood, leave } = props;
  const { devices, moods } = useMoodsApp();
  const said = useWords(moodsWords);
  const { language, words } = said;
  const lights = useMemo(
    () => roomLights(language, devices, room.id),
    [language, devices, room.id],
  );
  const original = mood ?? props.copy;
  const source = useMemo(
    () => original && { ...original, lights: lightsOf(original, lights) },
    [original, lights],
  );
  const initialPreset = original?.smart?.definition ?? original?.preset ?? null;
  const initialInclude = original?.includeNewLights ?? (!mood || !!mood.smart);
  const [preset, setPreset] = useState(initialPreset);
  const [include, setInclude] = useState(initialInclude);
  const [includeChanged, setIncludeChanged] = useState(false);
  const [browsing, setBrowsing] = useState<{
    selection?: CatalogMood;
    before: readonly PreviewLight[] | null;
  }>();
  const browse = useRef<HTMLButtonElement>(null);
  const undoPreset = useRef<HTMLButtonElement>(null);
  const copyLighting = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<number | undefined>(undefined);
  // The preset stays undoable across edits, including a copy of the room lights.
  const [beforePreset, setBeforePreset] = useState<
    LightingSnapshot & { name?: string; icon?: MoodIcon }
  >();
  const [beforeCopy, setBeforeCopy] = useState<LightingSnapshot>();
  // Keep the original ratios across successive drags, even after dimming to 1%.
  const [balance, setBalance] = useState<Draft>();
  const [sliding, setSliding] = useState<number>();
  const dragging = useRef(false);
  const [pickedIcon, setPickedIcon] = useState(
    !!original || !!props.identity?.pickedIcon,
  );
  const [name, setName] = useState(
    mood?.name ??
      props.identity?.name ??
      (props.copy ? words.copyOf(props.copy.name).slice(0, 120) : ""),
  );
  const [icon, setIcon] = useState<MoodIcon>(
    source?.icon ?? props.identity?.icon ?? "sparkles",
  );
  const [started, setDraft] = useState<Draft>(() => new Map());
  const draft = useMemo(
    () => fillDraft(started, lights, source),
    [started, lights, source],
  );
  // Capture each light once, including lights arriving after the page loads.
  // Live reports must not rewrite an untouched draft.
  if (draft !== started) {
    setDraft(draft);
    setBalance(undefined);
  }
  const selected = browsing?.selection;
  const staged = useMemo(
    () =>
      selected && selected.id !== preset
        ? applyPreset(draft, lights, selected)
        : draft,
    [selected, preset, draft, lights],
  );
  const shown =
    sliding === undefined
      ? draft
      : scaleBrightness(balance ?? draft, lights, sliding);
  const current = () => fillDraft(new Map(), lights);
  const moodLights = useMemo(() => {
    const states = moodLightsOf(staged, lights, source);
    // A light added since opting out stays outside the mood until included.
    if (!source || source.includeNewLights !== false || include) return states;
    const known = new Set(
      source.lights.map((l) => lightKey(l.device, l.capability)),
    );
    return states.filter(
      (l) => l.state.on || known.has(lightKey(l.device, l.capability)),
    );
  }, [staged, lights, source, include]);
  const editing = useMoodEditing({
    roomId: room.id,
    lights,
    moodLights,
    mood,
    leave,
  });
  const update = (key: string, command: LightCommand) => {
    setBeforeCopy(undefined);
    setBalance(undefined);
    setDraft((current) => {
      const lamp = current.get(key);
      return lamp
        ? new Map(current).set(key, applyLightCommand(lamp, command))
        : current;
    });
  };
  const trimmed = name.trim();
  const canSave =
    trimmed.length > 0 &&
    moodLights.length > 0 &&
    (preset !== initialPreset ||
      initialInclude !== include ||
      (includeChanged && mood?.includeNewLights === undefined) ||
      changes(mood ? source : undefined, { name, icon, lights: moodLights }));
  const definition = preset ? smartDefinition(preset) : undefined;
  useLayoutEffect(() => {
    if (!browsing && !editing.busy && returnTo.current !== undefined) {
      document.scrollingElement?.scrollTo?.(0, returnTo.current);
      returnTo.current = undefined;
      const target = beforePreset ? undoPreset : browse;
      target.current?.focus({ preventScroll: true });
    }
  }, [browsing, editing.busy, beforePreset]);

  if (browsing) {
    return (
      <MoodPicker
        room={room}
        name={trimmed}
        selected={selected}
        editing={editing}
        lights={
          editing.previewing ? moodLights : moodLightsOf(current(), lights)
        }
        onChoose={(selection) => setBrowsing({ ...browsing, selection })}
        onCancel={() => {
          void editing.changePreview(!!browsing.before, browsing.before);
          setBrowsing(undefined);
        }}
        onDone={() => {
          if (selected && selected.id !== preset) {
            setBeforeCopy(undefined);
            setBeforePreset({
              draft,
              preset,
              balance,
              name: !trimmed ? name : undefined,
              icon: !trimmed && !pickedIcon ? icon : undefined,
            });
            setBalance(undefined);
            setDraft(staged);
            setPreset(selected.id);
            if (!trimmed) {
              setName(words.smart.moods[selected.id]);
              if (!pickedIcon) setIcon(selected.icon);
            }
          }
          setBrowsing(undefined);
        }}
      />
    );
  }
  const tiles = editing.withFailures(
    lights.map((light) => draftTile(said, light, shown.get(keyOf(light)))),
  );
  const level = moodBrightness(draft, lights);
  const percentage = level
    ? number(language, (sliding ?? level) / 100, {
        style: "percent",
      })
    : tiles.some((tile) => tile.on)
      ? words.noDimmers
      : words.allLightsOff;
  const appearance =
    sliding === undefined ? moodLights : moodLightsOf(shown, lights, source);
  const undoButton = (
    action: "preset" | "copy",
    snapshot: LightingSnapshot,
  ) => (
    <Button
      ref={action === "preset" ? undoPreset : undefined}
      variant="outline"
      size="back"
      aria-label={words.undo}
      title={words.undo}
      aria-description={
        action === "preset" ? words.browsePresets : words.copyLighting
      }
      disabled={editing.busy}
      onClick={() => {
        setDraft(snapshot.draft);
        setBalance(snapshot.balance);
        setPreset(snapshot.preset);
        setBeforeCopy(undefined);
        if (action === "preset") {
          if (beforePreset?.name !== undefined) setName(beforePreset.name);
          if (beforePreset?.icon !== undefined) setIcon(beforePreset.icon);
          returnTo.current = document.scrollingElement?.scrollTop ?? 0;
          setBeforePreset(undefined);
        } else {
          copyLighting.current?.focus({ preventScroll: true });
        }
      }}
    >
      <icons.Undo2 aria-hidden="true" />
      <span className="hidden @min-[23rem]:inline">{words.undo}</span>
    </Button>
  );
  return (
    <>
      <EditorHeader
        title={mood ? mood.name : words.newMood}
        editing={editing}
        canSave={canSave}
        onSave={() =>
          void editing.save(() =>
            moods.save(
              {
                roomId: room.id,
                name: trimmed,
                icon,
                lights: moodLights,
                preset,
                includeNewLights:
                  mood &&
                  !mood.smart &&
                  mood.includeNewLights === undefined &&
                  !preset &&
                  !includeChanged
                    ? undefined
                    : include,
              },
              mood?.id,
            ),
          )
        }
      />
      <div className="mx-auto grid w-full max-w-4xl grid-cols-1 items-start gap-6 md:grid-cols-2 md:gap-x-8">
        <div className="flex min-w-0 flex-col gap-2 md:gap-3">
          <MoodName
            name={name}
            icon={icon}
            onName={(value) => {
              setName(value);
              setBeforeCopy(undefined);
              if (beforePreset?.name !== undefined)
                setBeforePreset({ ...beforePreset, name: undefined });
            }}
            onIcon={(value) => {
              setIcon(value);
              setPickedIcon(true);
              setBeforeCopy(undefined);
              if (beforePreset?.icon !== undefined)
                setBeforePreset({ ...beforePreset, icon: undefined });
            }}
          />
          {!source && props.chooseRoom && (
            <NativeSelect
              aria-label={words.chooseRoom}
              value={room.id}
              disabled={editing.previewing || editing.busy}
              className="w-full"
              onChange={(e) =>
                props.onRoom(e.target.value, { name, icon, pickedIcon })
              }
            >
              {props.rooms.map((r) => (
                <NativeSelectOption key={r.id} value={r.id}>
                  {r.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
          <MoodPreview
            editing={editing}
            room={room}
            lights={appearance}
            name={trimmed || words.newMood}
            showRoom={!!source || !props.chooseRoom}
          />
          <Card className="@container flex-row items-center gap-1">
            <Button
              ref={browse}
              variant="row"
              size="row"
              className="min-w-0 flex-1"
              disabled={editing.busy || !!beforePreset}
              aria-label={words.browsePresets}
              aria-describedby={definition ? "preset-name" : undefined}
              onClick={() => {
                returnTo.current = document.scrollingElement?.scrollTop ?? 0;
                setBrowsing({
                  selection: definition,
                  before: editing.beforePreview(),
                });
                editing.setConfirming(false);
              }}
            >
              <span className="relative hidden h-10 w-16 shrink-0 @min-[14rem]:block overflow-hidden rounded-sm bg-(--carbon)">
                <RoomIllustration
                  artwork={artworkOf(room)}
                  {...(definition ?? previewAppearance(appearance))}
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-[15px] leading-5 font-medium wrap-anywhere">
                {words.browsePresets}
                {definition && (
                  <span
                    id="preset-name"
                    className="text-[13px] leading-[18px] font-normal text-muted-foreground"
                  >
                    {words.smart.moods[definition.id]}
                  </span>
                )}
              </span>
              {!beforePreset && (
                <icons.ChevronRight
                  aria-hidden="true"
                  className="size-4 text-muted-foreground"
                />
              )}
            </Button>
            {beforePreset && undoButton("preset", beforePreset)}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <section className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <h2 id="mood-brightness" className="m-0 text-[15px] font-medium">
                {words.moodBrightness}
              </h2>
              <span className="text-right text-sm text-muted-foreground tabular-nums">
                {percentage}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <icons.SunDim
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <Slider
                aria-labelledby="mood-brightness"
                aria-valuetext={percentage}
                aria-description={words.brightnessHelp}
                onPointerDownCapture={() => {
                  dragging.current = true;
                }}
                onPointerUp={() => {
                  dragging.current = false;
                  setSliding(undefined);
                }}
                onPointerCancel={() => {
                  dragging.current = false;
                  setSliding(undefined);
                }}
                className="min-h-11 min-w-0 flex-1"
                min={level ? 1 : 0}
                max={100}
                step={1}
                value={[sliding ?? level]}
                disabled={!level || editing.busy}
                onValueChange={([value]) => {
                  if (dragging.current) setSliding(value);
                }}
                onValueCommit={([value]) => {
                  setSliding(undefined);
                  if (value !== undefined && value !== level) {
                    setBalance(balance ?? draft);
                    setDraft(scaleBrightness(balance ?? draft, lights, value));
                    setBeforeCopy(undefined);
                  }
                }}
              />
              <icons.Sun
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
            </div>
          </section>
          <section className="@container flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <h2 className="m-0 text-[15px] font-medium">{words.lights}</h2>
              <div className="ms-auto flex min-w-0 max-w-full items-center gap-2">
                <Button
                  ref={copyLighting}
                  variant="ghost"
                  size="line"
                  className="min-w-0 shrink"
                  disabled={
                    editing.busy || editing.previewing || !editing.canPreview
                  }
                  onClick={() => {
                    setBeforeCopy({ draft, preset, balance });
                    setBalance(undefined);
                    setDraft(new Map([...draft, ...current()]));
                    setPreset(null);
                  }}
                >
                  <span className="min-w-0 wrap-anywhere">
                    {words.copyLighting}
                  </span>
                </Button>
                {beforeCopy && undoButton("copy", beforeCopy)}
              </div>
            </div>
            <DraftLights
              openDevice={props.openDevice}
              tiles={tiles}
              draft={shown}
              update={update}
            />
          </section>
          <Card>
            <label className="flex min-h-11 items-center justify-between gap-3 px-2.5 py-2">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[15px] leading-5 font-medium wrap-anywhere">
                  {words.includeNewLights}
                </span>
                <span
                  id="include-lights-detail"
                  className="text-[13px] leading-[18px] text-muted-foreground wrap-anywhere"
                >
                  {include
                    ? words.automaticLights(room.name)
                    : words.fixedLights}
                </span>
              </span>
              <Switch
                aria-label={words.includeNewLights}
                aria-describedby="include-lights-detail"
                checked={include}
                onCheckedChange={(value) => {
                  setInclude(value);
                  setIncludeChanged(true);
                }}
                disabled={editing.busy}
              />
            </label>
          </Card>
        </div>
      </div>
      <EditorFooter editing={editing} mood={mood} />
    </>
  );
}

/**
 * The mood editor for a room: for a new, duplicated or saved mood. It leaves once, whether a button closed it or
 * what it edits went.
 */
export function MoodPage(props: PageProps) {
  const { places, moods, devices } = useMoodsApp();
  const { language } = useWords(moodsWords);
  const [picked, setPicked] = useState<string>();
  const [identity, setIdentity] = useState<Identity>();
  const { back } = props;
  const { id, copy } = props.params;
  const rooms = (places?.rooms ?? []).filter(
    (room) => roomLights(language, devices, room.id).length,
  );
  const roomId = picked ?? props.params.room ?? rooms[0]?.id;
  // Lock the initial selection once the devices arrive. A room added or
  // sorted ahead of it must not discard the current draft.
  if (!picked && roomId) setPicked(roomId);
  const original = copy
    ? moods.moods?.find((m) => m.id === copy && m.roomId === roomId)
    : undefined;
  const room = places?.rooms.find((each) => each.id === roomId);
  const mood = id ? moods.moods?.find((each) => each.id === id) : undefined;
  const left = useRef(false);
  const leave = useCallback(() => {
    if (left.current) return;
    left.current = true;
    back();
  }, [back]);
  const gone =
    (places !== undefined && !room) ||
    (copy !== undefined && moods.moods !== undefined && !original) ||
    (id !== undefined && moods.moods !== undefined && !mood);
  useEffect(() => {
    if (gone) leave();
  }, [gone, leave]);
  if (gone || !room || (id !== undefined && !mood) || (copy && !original))
    return null;

  return (
    <MoodEditor
      key={id ?? copy ?? room.id}
      openDevice={props.openDevice}
      room={room}
      rooms={rooms}
      chooseRoom={props.params.room === undefined && rooms.length > 1}
      identity={identity}
      onRoom={(id, identity) => {
        setIdentity(identity);
        setPicked(id);
      }}
      mood={mood}
      copy={original}
      leave={leave}
    />
  );
}
