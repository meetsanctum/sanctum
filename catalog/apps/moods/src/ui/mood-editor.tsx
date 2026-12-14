import type { Room, LightCommand, TileColour } from "@meetsanctum/app-sdk";
import {
  icons,
  Card,
  Switch,
  Slider,
  number,
  NativeSelect,
  NativeSelectOption,
  Button,
  Input,
  glowOf,
  type PageProps,
  tileIconOf,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type CSSProperties,
} from "react";

import { moodColours } from "../moods/colours.js";
import { moodIcons, type MoodIcon } from "../moods/icons.js";
import { keyOf, lightKey } from "../moods/light-states.js";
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
  sameLights,
  type Draft,
  type Mood,
} from "./mood-draft";
import {
  controlWidth,
  PreviewSwitch,
  EditorFooter,
  EditorHeader,
  EditorDialog,
  useMoodEditing,
} from "./mood-editing";
import { DraftLights } from "./draft-light";
import { MoodGallery } from "./mood-gallery";

import { useMoodsApp } from "./state";

// A new mood starts with the room's current lights. Presets replace the
// draft's light settings. Only an explicit preview drives the real lights.
// The page's whole width, as every Moods page: the mood's tile, where its
// icon and name are changed, glowing as the mood lights the room; the Mood
// gallery and Preview mood; brightness; the lights as Home's tiles; then
// Delete. Controls are two tiles wide (controlWidth), never wider.

function MoodName(props: {
  name: string;
  icon: MoodIcon;
  look: { colours?: readonly TileColour[]; dim?: boolean };
  onName: (name: string) => void;
  onIcon: (icon: MoodIcon) => void;
}) {
  const { words } = useWords(moodsWords);
  const [choosing, setChoosing] = useState(false);
  const Icon = tileIconOf[props.icon];
  const { colours, dim } = props.look;
  const glow = useMemo(() => glowOf(colours, dim), [colours, dim]);
  return (
    <div className={`flex flex-col gap-1.5 ${controlWidth}`}>
      <div
        data-glow={glow ? "" : undefined}
        style={glow ? ({ "--glow": glow } as CSSProperties) : undefined}
        className="flex h-16 min-w-0 items-center gap-3 rounded-lg bg-(--tile) px-3 text-(--tile-ink) has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50 data-glow:[background:var(--glow),var(--tile-glow,rgb(34_35_38/36%))]"
      >
        <Button
          type="button"
          variant="ghost"
          aria-label={words.icon}
          aria-description={words.icons[props.icon]}
          aria-haspopup="dialog"
          aria-expanded={choosing}
          onClick={() => setChoosing(true)}
          className="size-10 shrink-0 rounded-full bg-(--tile-chip) ring-1 ring-foreground/20"
        >
          <Icon aria-hidden="true" className="size-[18px]" />
        </Button>
        <Input
          id="mood-name"
          aria-label={words.moodName}
          aria-describedby="mood-name-hint"
          required
          value={props.name}
          maxLength={120}
          placeholder={words.namePlaceholder}
          onChange={(event) => props.onName(event.target.value)}
          className="h-10 min-w-0 flex-1 border-0 bg-background/45 text-[15px] font-semibold shadow-none ring-1 ring-foreground/15 focus-visible:ring-0 md:text-[15px] dark:bg-background/45"
        />
      </div>
      <p
        id="mood-name-hint"
        className="m-0 text-[13px] leading-[18px] text-muted-foreground"
      >
        {words.nameHint}
      </p>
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
  const source = useMemo(() => {
    if (!original) return;
    const states = lightsOf(original, lights);
    const known = new Set(states.map((l) => lightKey(l.device, l.capability)));
    return {
      ...original,
      lights: [
        ...states,
        ...(original.smart?.off ?? [])
          .filter((l) => !known.has(lightKey(l.device, l.capability)))
          .map((l) => ({ ...l, state: { on: false as const } })),
      ],
    };
  }, [original, lights]);
  const initialPreset = original?.smart?.definition ?? original?.preset ?? null;
  const initialInclude = original?.includeNewLights ?? (!mood || !!mood.smart);
  const [preset, setPreset] = useState(initialPreset);
  const [include, setInclude] = useState(initialInclude);
  const [includeChanged, setIncludeChanged] = useState(false);
  const [browsing, setBrowsing] = useState<{ selection?: CatalogMood }>();
  const galleryButton = useRef<HTMLButtonElement>(null);
  // Back from the gallery, focus returns to its button.
  const returning = useRef(false);
  useEffect(() => {
    if (browsing || !returning.current) return;
    returning.current = false;
    galleryButton.current?.focus();
  }, [browsing]);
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
  const definition = preset ? smartDefinition(preset) : undefined;
  // A light or the brightness changed since the preset was chosen: the mood
  // is only based on it now, and choosing it again puts it back.
  const based = useMemo(
    () =>
      !!definition &&
      !sameLights(
        moodLightsOf(applyPreset(draft, lights, definition), lights, source),
        moodLightsOf(draft, lights, source),
      ),
    [definition, draft, lights, source],
  );
  const selected = browsing?.selection;
  const staged = useMemo(
    () =>
      selected && (selected.id !== preset || based)
        ? applyPreset(draft, lights, selected)
        : draft,
    [selected, preset, based, draft, lights],
  );
  const shown =
    sliding === undefined
      ? draft
      : scaleBrightness(draft, lights, sliding, balance);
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
  const presetName = definition && words.smart.moods[definition.id];
  const closeGallery = () => {
    returning.current = true;
    setBrowsing(undefined);
  };
  const useGallery = () => {
    if (selected && staged !== draft) {
      setBalance(undefined);
      setDraft(staged);
      setPreset(selected.id);
      if (!trimmed) {
        setName(words.smart.moods[selected.id]);
        if (!pickedIcon) setIcon(selected.icon);
      }
    }
    closeGallery();
  };
  return (
    <>
      <EditorHeader
        title={mood ? mood.name : words.newMood}
        editing={editing}
        canSave={canSave}
        gallery={
          browsing && {
            canUse: staged !== draft,
            onCancel: closeGallery,
            onUse: useGallery,
          }
        }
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
      {browsing ? (
        <MoodGallery
          selected={selected}
          editing={editing}
          onChoose={(selection) => setBrowsing({ selection })}
          onCancel={closeGallery}
        />
      ) : (
        <div className="flex w-full min-w-0 flex-col gap-8">
          <section className="flex min-w-0 flex-col gap-2.5">
            {!source && props.chooseRoom && (
              <Card
                className={`flex-row items-center gap-3 py-1 ps-2.5 pe-1 ${controlWidth}`}
              >
                <label
                  htmlFor="mood-room"
                  className="min-w-0 flex-1 text-[15px] leading-5 font-medium"
                >
                  {words.room}
                </label>
                <NativeSelect
                  id="mood-room"
                  value={room.id}
                  disabled={editing.previewing || editing.busy}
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
              </Card>
            )}
            <MoodName
              name={name}
              icon={icon}
              look={moodColours(appearance.map((light) => light.state))}
              onName={setName}
              onIcon={(value) => {
                setIcon(value);
                setPickedIcon(true);
              }}
            />
          </section>
          <section className="flex min-w-0 flex-col gap-2.5">
            <Card className={`@container ${controlWidth}`}>
              <Button
                variant="row"
                size="row"
                className="min-w-0"
                disabled={editing.busy}
                aria-haspopup="dialog"
                aria-label={words.moodGallery}
                ref={galleryButton}
                aria-describedby={presetName ? "preset-name" : undefined}
                onClick={() => {
                  setBrowsing({ selection: based ? undefined : definition });
                  editing.setConfirming(false);
                }}
              >
                <icons.LayoutGrid
                  aria-hidden="true"
                  className="size-5 shrink-0 text-muted-foreground"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-[15px] leading-5 font-medium wrap-anywhere">
                  {words.moodGallery}
                  {presetName && (
                    <span
                      id="preset-name"
                      className="text-[13px] leading-[18px] font-normal text-muted-foreground"
                    >
                      {based ? words.basedOn(presetName) : presetName}
                    </span>
                  )}
                </span>
                <icons.ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </Button>
            </Card>
            <PreviewSwitch editing={editing} className={controlWidth} />
          </section>
          <section className={`flex flex-col gap-1 ${controlWidth}`}>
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
                    setDraft(scaleBrightness(draft, lights, value, balance));
                  }
                }}
              />
              <icons.Sun
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
            </div>
          </section>
          <section className="flex min-w-0 flex-col gap-2.5">
            <h2 className="m-0 text-[15px] font-medium">{words.lights}</h2>
            <DraftLights
              openDevice={props.openDevice}
              tiles={tiles}
              draft={shown}
              update={update}
            />
            <Card className={controlWidth}>
              <label className="flex min-h-11 items-center justify-between gap-3 px-2.5 py-2">
                <span className="min-w-0 text-[15px] leading-5 font-medium wrap-anywhere">
                  {words.includeLaterLights}
                </span>
                <Switch
                  aria-label={words.includeLaterLights}
                  checked={include}
                  onCheckedChange={(value) => {
                    setInclude(value);
                    setIncludeChanged(true);
                  }}
                  disabled={editing.busy}
                />
              </label>
            </Card>
          </section>
          <EditorFooter editing={editing} mood={mood} />
        </div>
      )}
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
