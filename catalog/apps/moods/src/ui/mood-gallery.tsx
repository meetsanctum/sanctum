import type { Room } from "@meetsanctum/app-sdk";
import {
  artworkOf,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  icons,
  Input,
  RoomIllustration,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useId, useRef, useState } from "react";

import {
  smartCatalog,
  smartDefinitions,
  type CatalogMood,
} from "../moods/smart.js";
import { moodsWords } from "../words";
import { PreviewSwitch, type MoodEditing } from "./mood-editing";

// Every preset mood, by collection. Tapping one only selects it, and with
// Preview mood on the lights show it. Use mood hands it to the editor's
// draft and closes; Cancel leaves the draft as it was. Search only changes
// which tiles show. A dialog on wide screens, a sheet from the bottom on
// narrow ones.
export function MoodGallery({
  room,
  selected,
  canUse,
  editing,
  onChoose,
  onCancel,
  onUse,
  returnFocus,
}: {
  room: Room;
  selected?: CatalogMood;
  /** Whether Use mood would change the draft. */
  canUse: boolean;
  editing: MoodEditing;
  onChoose: (definition: CatalogMood) => void;
  onCancel: () => void;
  onUse: () => void;
  returnFocus: () => void;
}) {
  const { language, words } = useWords(moodsWords);
  const [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const ids = useId();
  const term = search.trim().toLocaleLowerCase(language);
  const artwork = artworkOf(room);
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
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !editing.busy) onCancel();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        lang={language}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
        // Start on the chosen mood, or on the gallery itself: focusing the
        // search would bring up a touch screen's keyboard.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const chosen = list.current?.querySelector<HTMLElement>(
            '[aria-pressed="true"]',
          );
          chosen?.scrollIntoView?.({ block: "center" });
          (chosen ?? (event.currentTarget as HTMLElement)).focus({
            preventScroll: true,
          });
        }}
        onEscapeKeyDown={(event) => {
          if (search) {
            event.preventDefault();
            clear();
          }
        }}
        onInteractOutside={(event) => event.preventDefault()}
        className="flex h-[min(46rem,calc(100dvh-2rem))] w-[40rem] flex-col gap-0 overflow-hidden p-0 max-sm:top-auto max-sm:bottom-0 max-sm:h-[calc(100dvh-0.75rem)] max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none"
      >
        <div className="grid shrink-0 grid-cols-[minmax(4rem,1fr)_minmax(0,auto)_minmax(4rem,1fr)] items-center gap-2 px-3 py-3">
          <Button
            type="button"
            variant="outline"
            size="bar-wide"
            className="justify-self-start"
            disabled={editing.busy}
            onClick={onCancel}
          >
            {words.cancel}
          </Button>
          <DialogTitle className="m-0 truncate text-xl leading-normal font-normal">
            {words.moodGallery}
          </DialogTitle>
          <Button
            type="button"
            size="bar-wide"
            className="justify-self-end"
            disabled={!canUse || editing.busy}
            onClick={onUse}
          >
            {words.useMood}
          </Button>
        </div>
        <div className="flex shrink-0 flex-col gap-2 px-3 pb-1 sm:px-4">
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
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <PreviewSwitch editing={editing} />
        </div>
        <div
          ref={list}
          className="@container min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-4"
        >
          {collections.length ? (
            collections.map((collection) => (
              <section
                key={collection.id}
                aria-labelledby={`${ids}-${collection.id}`}
              >
                <h3
                  id={`${ids}-${collection.id}`}
                  className="m-0 pt-4 pb-2 text-[13px] leading-[18px] font-medium text-muted-foreground"
                >
                  {words.smart.groups[collection.id]}
                </h3>
                <div className="grid grid-cols-2 gap-2 @min-[34rem]:grid-cols-4">
                  {collection.moods.map((definition) => {
                    const chosen = selected?.id === definition.id;
                    return (
                      <div
                        className="aspect-[1.85] min-h-20 min-w-0"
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
                          <span className="relative flex size-full min-w-0 items-end bg-linear-to-t from-black/60 to-transparent p-2.5">
                            <span className="min-w-0 text-sm leading-tight font-semibold wrap-anywhere">
                              {words.smart.moods[definition.id]}
                            </span>
                          </span>
                          {chosen && (
                            <span className="absolute end-2 top-2 grid size-5 place-items-center rounded-full border border-white bg-primary text-primary-foreground">
                              <icons.Check
                                aria-hidden="true"
                                className="size-3.5"
                              />
                            </span>
                          )}
                        </Button>
                      </div>
                    );
                  })}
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
      </DialogContent>
    </Dialog>
  );
}
