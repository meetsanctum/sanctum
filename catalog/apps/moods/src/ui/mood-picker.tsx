import type { Room } from "@meetsanctum/app-sdk";
import {
  artworkOf,
  Button,
  icons,
  Input,
  NativeSelect,
  NativeSelectOption,
  PageBar,
  RoomIllustration,
  SegmentedControl,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { MoodLight } from "../moods/light-states.js";
import {
  smartCatalog,
  smartDefinitions,
  type CatalogMood,
  type SmartGroupId,
} from "../moods/smart.js";
import { moodsWords } from "../words";
import {
  PreviewSwitch,
  previewAppearance,
  type MoodEditing,
} from "./mood-editing";

// A selection stays in the gallery until Done. Search and collections only
// change which tiles are visible, never the current preview.
export function MoodPicker({
  room,
  selected,
  editing,
  lights,
  name,
  onChoose,
  onCancel,
  onDone,
}: {
  room: Room;
  selected?: CatalogMood;
  name: string;
  lights: readonly MoodLight[];
  editing: MoodEditing;
  onChoose: (definition: CatalogMood) => void;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { language, words } = useWords(moodsWords);
  const [group, setGroup] = useState<SmartGroupId>(
    () =>
      smartCatalog.find((collection) =>
        collection.moods.some((mood) => mood.id === selected?.id),
      )?.id ?? smartCatalog[0].id,
  );
  const [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const term = search.trim().toLocaleLowerCase(language);
  const artwork = artworkOf(room);
  const options = smartCatalog.map(({ id }) => ({
    value: id,
    label: words.smart.groups[id],
  }));
  const matches = smartCatalog.flatMap<CatalogMood>((collection) =>
    term
      ? collection.moods.filter((mood) =>
          `${words.smart.moods[mood.id]} ${words.smart.groups[collection.id]}`
            .toLocaleLowerCase(language)
            .includes(term),
        )
      : collection.id === group
        ? collection.moods
        : [],
  );
  const chooseGroup = (id: SmartGroupId) => {
    setGroup(id);
    setSearch("");
  };
  const clear = () => {
    setSearch("");
    input.current?.focus();
  };
  useLayoutEffect(() => {
    document.scrollingElement?.scrollTo?.(0, 0);
    const toggle =
      page.current?.querySelector<HTMLButtonElement>('[role="switch"]');
    (toggle?.disabled ? input.current : toggle)?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (search) clear();
      else if (!editing.busy) onCancel();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [search, editing.busy, onCancel]);
  const label = selected
    ? words.smart.moods[selected.id]
    : name || words.thisMood;
  const placeholder = words.searchPresets(smartDefinitions.length);
  return (
    <>
      <PageBar
        title={words.presets}
        titleLang={language}
        actions={[
          {
            id: "cancel",
            label: words.cancel,
            disabled: editing.busy,
            onPress: onCancel,
          },
          {
            id: "done",
            label: words.done,
            primary: true,
            disabled: editing.busy,
            onPress: onDone,
          },
        ]}
      />
      <div
        ref={page}
        className="@container mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-3 md:gap-4"
      >
        <PreviewSwitch
          editing={editing}
          detail={
            editing.previewError
              ? label
              : (editing.previewing ? words.showingPreset : words.tryPreset)(
                  label,
                  room.name,
                )
          }
          thumbnail={
            <span className="relative hidden h-11 w-16 shrink-0 @min-[16rem]:block overflow-hidden rounded-sm bg-(--carbon) sm:h-14 sm:w-28">
              <RoomIllustration
                artwork={artwork}
                {...previewAppearance(lights)}
              />
            </span>
          }
        />
        <div className="relative flex items-center">
          <icons.Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 size-4 text-muted-foreground"
          />
          <Input
            ref={input}
            type="search"
            aria-label={placeholder}
            placeholder={placeholder}
            className="h-11 min-w-0 ps-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <SegmentedControl
          label={words.collection}
          fill
          options={options}
          value={term ? undefined : group}
          onValueChange={chooseGroup}
          className="max-sm:hidden"
        />
        <NativeSelect
          className="w-full sm:hidden"
          aria-label={words.collection}
          value={term ? "" : group}
          onChange={(event) => {
            const option = options.find(
              (each) => each.value === event.target.value,
            );
            if (option) chooseGroup(option.value);
          }}
        >
          {term && (
            <NativeSelectOption value="" disabled>
              {words.allCollections}
            </NativeSelectOption>
          )}
          {options.map(({ label, value }) => (
            <NativeSelectOption key={value} value={value}>
              {label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {matches.length ? (
          <div className="grid grid-cols-1 gap-2 @min-[16rem]:grid-cols-2 @min-[35rem]:grid-cols-4 sm:gap-3">
            {matches.map((definition) => {
              const chosen = selected?.id === definition.id;
              return (
                <div
                  className="min-h-24 min-w-0 @min-[35rem]:aspect-[1.85]"
                  key={definition.id}
                >
                  <Button
                    type="button"
                    size="scene"
                    variant="illustration"
                    aria-pressed={chosen}
                    disabled={editing.busy}
                    onClick={() => onChoose(definition)}
                  >
                    <RoomIllustration
                      artwork={artwork}
                      colours={definition.colours}
                      brightness={definition.brightness}
                    />
                    <span className="relative flex size-full min-w-0 items-end bg-linear-to-t from-black/60 to-transparent p-2.5 sm:p-3">
                      <span className="min-w-0 text-sm leading-tight font-semibold wrap-anywhere sm:text-[15px]">
                        {words.smart.moods[definition.id]}
                      </span>
                    </span>
                    {chosen && (
                      <span className="absolute end-2 top-2 grid size-5 place-items-center rounded-full border border-white bg-primary text-primary-foreground">
                        <icons.Check aria-hidden="true" className="size-3.5" />
                      </span>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 py-6">
            <span role="status" className="text-sm text-muted-foreground">
              {words.noPresets}
            </span>
            <Button variant="ghost" onClick={clear}>
              {words.clearSearch}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
