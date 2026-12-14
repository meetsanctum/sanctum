import {
  Button,
  icons,
  Input,
  SectionTile,
  tileIconOf,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useEffect, useId, useRef, useState } from "react";

import {
  smartCatalog,
  smartDefinitions,
  type CatalogMood,
} from "../moods/smart.js";
import { moodColours } from "../moods/colours.js";
import { moodsWords } from "../words";
import { controlWidth, PreviewSwitch, type MoodEditing } from "./mood-editing";

// Every preset mood, by collection. Tapping one only selects it, and with
// Preview mood on the lights show it. Use mood hands it to the editor's
// draft and closes; Cancel or Escape leaves the draft as it was. Search only
// changes which tiles show. It takes the editor's page while open: the top
// bar becomes its own (Cancel, Mood gallery, Use mood; see EditorHeader),
// and its tiles fill the page's width.
export function MoodGallery({
  selected,
  editing,
  onChoose,
  onCancel,
}: {
  selected?: CatalogMood;
  editing: MoodEditing;
  onChoose: (definition: CatalogMood) => void;
  onCancel: () => void;
}) {
  const { language, words } = useWords(moodsWords);
  const [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const ids = useId();
  const term = search.trim().toLocaleLowerCase(language);
  const collections = smartCatalog
    .map((collection) => ({
      id: collection.id,
      moods: term
        ? collection.moods.filter((mood) =>
            `${words.smart.moods[mood.id]} ${words.smart.groups[collection.id]}`
              .toLocaleLowerCase(language)
              .includes(term),
          )
        : collection.moods,
    }))
    .filter((collection) => collection.moods.length);
  const placeholder = words.searchMoods(smartDefinitions.length);
  const clear = () => {
    setSearch("");
    input.current?.focus();
  };
  // Start on the chosen mood, or on the gallery itself: focusing the
  // search would bring up a touch screen's keyboard.
  useEffect(() => {
    const chosen = list.current?.querySelector<HTMLElement>(
      '[aria-pressed="true"]',
    );
    chosen?.scrollIntoView?.({ block: "center" });
    (chosen ?? list.current)?.focus({ preventScroll: !!chosen });
  }, []);
  // Escape clears the search first, then leaves as Cancel does.
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  const searching = useRef(search);
  searching.current = search;
  const busy = useRef(editing.busy);
  busy.current = editing.busy;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (searching.current) {
        setSearch("");
        input.current?.focus();
      } else if (!busy.current) cancel.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <section
      aria-label={words.moodGallery}
      lang={language}
      className="flex min-w-0 flex-col gap-6"
    >
      <div className="flex flex-wrap items-start gap-(--cell-gap)">
        <div className={`relative flex items-center ${controlWidth}`}>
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
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <PreviewSwitch editing={editing} className={controlWidth} />
      </div>
      <div
        ref={list}
        tabIndex={-1}
        aria-label={words.moodGallery}
        role="group"
        className="flex min-w-0 flex-col gap-6 outline-none"
      >
        {collections.length ? (
          collections.map((collection) => (
            <section
              key={collection.id}
              aria-labelledby={`${ids}-${collection.id}`}
            >
              <h3
                id={`${ids}-${collection.id}`}
                className="m-0 pb-2.5 text-[13px] leading-[18px] font-medium text-muted-foreground"
              >
                {words.smart.groups[collection.id]}
              </h3>
              <div className="tile-grid auto-rows-(--cell)">
                {collection.moods.map((definition) => (
                  <SectionTile
                    key={definition.id}
                    icon={tileIconOf[definition.icon]}
                    name={words.smart.moods[definition.id]}
                    {...moodColours(
                      definition.colours.map((colour) => ({
                        on: true,
                        brightness: definition.brightness,
                        ...colour,
                      })),
                    )}
                    active={selected?.id === definition.id}
                    disabled={editing.busy}
                    onClick={() => onChoose(definition)}
                  />
                ))}
              </div>
            </section>
          ))
        ) : (
          <div className="flex flex-col items-center gap-2 py-6">
            <span role="status" className="text-sm text-muted-foreground">
              {words.noMoods(search.trim())}
            </span>
            <Button variant="ghost" onClick={clear}>
              {words.clearSearch}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
