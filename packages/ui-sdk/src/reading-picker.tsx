import { cn } from "cn";
import { Check, ChevronDown, TriangleAlert } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { Button } from "./components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "./components/ui/popover";
import { useWords } from "./language";
import { readingPickerWords } from "./reading-picker-words";

// A field that chooses one reading among the home's, such as the sensor on
// a heating pipe or the home's outside temperature: each choice with its
// room, its value and how old that is, so a quiet sensor is seen before
// it's chosen. Where there is room it opens as a list under the field, as
// wide as the field; on a wall display or a phone it opens as a sheet from
// the bottom, sized to what the on-screen keyboard leaves. Choosing a
// reading closes it; Esc, Cancel or a press outside leave things as they
// were, and the field has the focus again.
//
// Its list is shadcn's Command (cmdk), which moves through the rows with
// the arrows, Home and End. A search shows only past a handful of choices,
// and is focused at once only with a mouse or trackpad: on a touch screen
// the keyboard would come up over the list. The rows keep the caller's
// order as values change, and only a reading's age ticks, once a minute,
// while one is on screen.

/** A reading to choose, such as a sensor's temperature. */
export type ReadingOption = {
  id: string;
  name: string;
  /** Where or what it is: its room, or "Forecast for where the home is". */
  detail?: string;
  /** Its value as the home writes it (formatTemperature); none while it hasn't come. */
  value?: string;
  /** When the value came, as an ISO time, shown as its age. */
  at?: string;
  /** Whether the value is out of date: its age shows with a warning icon, and screen readers hear "out of date". */
  stale?: boolean;
  /** What else uses it, such as "Used for return"; it can still be chosen. */
  usedFor?: string;
  /** Why it can't be chosen now: the row stays, dimmed, with the reason. */
  unavailable?: string;
};

/** Readings under one heading, in the order the caller gives. */
export type ReadingGroup = {
  heading?: string;
  options: readonly ReadingOption[];
};

export type ReadingPickerProps = {
  id?: string;
  /** What is chosen, such as "Flow sensor": the sheet's title and the field's name. */
  label: string;
  /** The chosen option's id, or null for none. */
  value: string | null;
  onChange: (id: string | null) => void;
  groups: readonly ReadingGroup[];
  /** A last choice of nothing, such as "None" with "No flow sensor". */
  none?: { label: string; detail: string };
  disabled?: boolean;
  invalid?: boolean;
  "aria-describedby"?: string;
  /** The most choices listed without a search; 8 unless given. */
  searchThreshold?: number;
  /** What a search that finds nothing says, in the caller's own terms. */
  noResults?: (query: string) => string;
  /** What the list says when there's nothing to choose. */
  empty?: string;
  /** A way to add something to choose, shown under `empty`. */
  emptyAction?: ReactNode;
};

const wideQuery = "(width >= 40rem) and (height >= 32rem)";
const finePointerQuery = "(pointer: fine)";
const minuteMs = 60_000;
// The sheet keeps this much of the page above it, and on a screen as tall
// as a phone at most 85 % of it.
const sheetGapPx = 12;
const tallPx = 512;

function useMedia(query: string) {
  return useSyncExternalStore(
    (changed) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", changed);
      return () => list.removeEventListener("change", changed);
    },
    () =>
      typeof window.matchMedia !== "function" ||
      window.matchMedia(query).matches,
    () => true,
  );
}

// Redraws once a minute while an age is on screen, so "3 min ago" keeps
// up; nothing runs otherwise.
function useMinuteTick(enabled: boolean) {
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(tick, minuteMs);
    return () => clearInterval(timer);
  }, [enabled]);
}

// What the on-screen keyboard leaves of the screen, while the sheet is open.
function useVisibleViewport(enabled: boolean) {
  const [box, setBox] = useState<{ top: number; height: number }>();
  useEffect(() => {
    if (!enabled) return;
    const viewport = window.visualViewport;
    const read = () =>
      setBox(
        viewport
          ? { top: viewport.offsetTop, height: viewport.height }
          : { top: 0, height: window.innerHeight },
      );
    read();
    viewport?.addEventListener("resize", read);
    viewport?.addEventListener("scroll", read);
    window.addEventListener("resize", read);
    return () => {
      viewport?.removeEventListener("resize", read);
      viewport?.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
      setBox(undefined);
    };
  }, [enabled]);
  return box;
}

// The part of a text that matches what's typed, in bold.
function marked(text: string, typed: string): ReactNode {
  if (!typed) return text;
  const at = text.toLowerCase().indexOf(typed);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <strong className="font-semibold">
        {text.slice(at, at + typed.length)}
      </strong>
      {text.slice(at + typed.length)}
    </>
  );
}

type Words = (typeof readingPickerWords)["en"];

// What a reading's two lines on the right say: its value, or a dash while
// it hasn't come, over its age. An out-of-date age comes with a warning
// icon, which says enough; only one without an age says it in words.
function readingOf(option: ReadingOption, words: Words, now: number) {
  const age =
    option.at === undefined
      ? undefined
      : words.age(Math.max(0, now - Date.parse(option.at)));
  return {
    value: option.value ?? "–",
    age:
      option.value === undefined
        ? words.checking
        : option.stale
          ? (age ?? words.outOfDate)
          : age,
    spokenAge: option.value === undefined ? words.checking : age,
  };
}

function Age(props: { stale?: boolean; children: ReactNode }) {
  return props.stale ? (
    <span className="flex items-center justify-end gap-1 text-yellow @max-[19rem]:justify-start">
      <TriangleAlert aria-hidden="true" className="size-3.5" />
      {props.children}
    </span>
  ) : (
    <span className="block text-muted-foreground">{props.children}</span>
  );
}

const rowLook =
  "grid min-h-14 data-[disabled=true]:opacity-100 grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 rounded-lg px-3 py-2 text-[0.9375rem] leading-5 data-[selected=true]:bg-foreground/8 group-has-[:focus-visible]/reading:data-[selected=true]:ring-2 group-has-[:focus-visible]/reading:data-[selected=true]:ring-ring/50 @max-[19rem]:grid-cols-[20px_minmax(0,1fr)] [&_svg:not([class*='size-'])]:size-5";

function OptionRow(props: {
  option: ReadingOption;
  chosen: boolean;
  typed: string;
  words: Words;
  now: number;
  onPick: (id: string) => void;
}) {
  const { option, words } = props;
  const reading = readingOf(option, words, props.now);
  const spoken = [
    option.name,
    option.unavailable ?? option.detail,
    !option.unavailable && reading.value !== "–" && reading.value,
    !option.unavailable && reading.spokenAge,
    !option.unavailable && option.stale && words.outOfDateSpoken,
    option.usedFor,
    props.chosen && words.chosen,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <CommandItem
      value={`o:${option.id}`}
      aria-label={spoken}
      // cmdk marks it aria-disabled and passes over it with the arrows; only
      // its name is dimmed, so the reason stays as readable as a room.
      disabled={!!option.unavailable}
      onSelect={() => props.onPick(option.id)}
      className={rowLook}
    >
      <Check
        aria-hidden="true"
        className={props.chosen ? "text-(--action)" : "invisible"}
      />
      <span className="min-w-0">
        <span
          className={cn(
            "line-clamp-2 break-words",
            option.unavailable && "opacity-50",
          )}
        >
          {marked(option.name, props.typed)}
        </span>
        {(option.unavailable ?? option.detail ?? option.usedFor) && (
          <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">
            {option.unavailable ??
              (option.detail && marked(option.detail, props.typed))}
            {option.usedFor && !option.unavailable && (
              <span className="ms-1.5 inline-block rounded-xs bg-foreground/10 px-1.5 text-[0.6875rem] leading-4 font-semibold text-foreground/85">
                {option.usedFor}
              </span>
            )}
          </span>
        )}
      </span>
      {!option.unavailable && (
        <span className="text-end tabular-nums @max-[19rem]:col-start-2 @max-[19rem]:text-start">
          <span className="block">{reading.value}</span>
          <span className="mt-0.5 block text-xs leading-4">
            <Age stale={option.stale && option.value !== undefined}>
              {reading.age}
            </Age>
          </span>
        </span>
      )}
    </CommandItem>
  );
}

export function ReadingPicker(props: ReadingPickerProps) {
  const { language, words } = useWords(readingPickerWords);
  const wide = useMedia(wideQuery);
  const finePointer = useMedia(finePointerQuery);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState("");
  const commandRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const all = props.groups.flatMap((group) => group.options);
  const current =
    props.value === null
      ? undefined
      : all.find((option) => option.id === props.value);
  useMinuteTick(!props.disabled && (open || current?.at !== undefined));
  const viewport = useVisibleViewport(open && !wide);
  const now = Date.now();

  const showSearch = all.length > (props.searchThreshold ?? 8);
  const typed = showSearch ? query.trim().toLowerCase() : "";
  const matches = (text?: string) =>
    text !== undefined && text.toLowerCase().includes(typed);
  const shown = props.groups
    .map((group, index) => ({
      ...group,
      index,
      options: typed
        ? group.options.filter(
            (option) => matches(option.name) || matches(option.detail),
          )
        : group.options,
    }))
    .filter((group) => group.options.length > 0);
  const chosenItem =
    props.value === null
      ? props.none && "n:none"
      : current && `o:${current.id}`;

  const setShown = (next: boolean) => {
    setOpen(next);
    if (next) setHighlight(chosenItem || "");
    else setQuery("");
  };
  const pick = (id: string | null) => {
    props.onChange(id);
    setShown(false);
  };
  // With a mouse or trackpad the search takes the focus, so typing filters
  // at once; on a touch screen the list does, with the chosen row lit, so
  // no keyboard comes up by itself.
  const focusFirst = (event: Event) => {
    event.preventDefault();
    if (showSearch && finePointer) searchRef.current?.focus();
    else commandRef.current?.focus();
    commandRef.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  };
  // Typing while the list has the focus goes to the search.
  const typeToSearch = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      showSearch &&
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      document.activeElement !== searchRef.current
    ) {
      searchRef.current?.focus();
    }
  };

  const reading = current && readingOf(current, words, now);
  const fieldParts = current
    ? [
        current.name,
        ...(current.unavailable
          ? [current.unavailable]
          : [
              reading?.value !== "–" && reading?.value,
              reading?.spokenAge,
              current.stale && words.outOfDateSpoken,
            ]),
      ].filter((part): part is string => !!part)
    : props.value === null && props.none
      ? [props.none.label]
      : [words.choose];

  const trigger = (
    <Button
      id={props.id}
      type="button"
      variant="outline"
      size="reading"
      lang={language}
      disabled={props.disabled}
      aria-invalid={props.invalid || undefined}
      aria-label={words.field(props.label, fieldParts)}
      aria-describedby={props["aria-describedby"]}
    >
      <span className="min-w-0 flex-1">
        {current ? (
          <>
            <span className="line-clamp-2 text-[0.9375rem] leading-5 break-words">
              {current.name}
            </span>
            {(current.unavailable ?? current.detail) && (
              <span className="block text-xs leading-4 text-muted-foreground">
                {current.unavailable ?? current.detail}
              </span>
            )}
          </>
        ) : props.value === null && props.none ? (
          <>
            <span className="block text-[0.9375rem] leading-5">
              {props.none.label}
            </span>
            <span className="block text-xs leading-4 text-muted-foreground">
              {props.none.detail}
            </span>
          </>
        ) : (
          <span className="text-[0.9375rem] leading-5 text-muted-foreground">
            {words.choose}
          </span>
        )}
      </span>
      {current && reading && !current.unavailable && (
        <span className="shrink-0 text-end tabular-nums">
          <span className="block text-[0.9375rem] leading-5">
            {reading.value}
          </span>
          <span className="block text-xs leading-4">
            <Age stale={current.stale && current.value !== undefined}>
              {reading.age}
            </Age>
          </span>
        </span>
      )}
      <ChevronDown aria-hidden="true" className="opacity-60" />
    </Button>
  );

  const list = (sheet: boolean) => (
    <Command
      ref={commandRef}
      tabIndex={-1}
      shouldFilter={false}
      loop
      label={props.label}
      value={highlight}
      onValueChange={setHighlight}
      onKeyDown={typeToSearch}
      className="group/reading min-h-0 flex-1 bg-transparent outline-none"
    >
      {showSearch && (
        <div className="mx-3 mb-1.5 shrink-0 rounded-md bg-foreground/6 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring/50">
          <CommandInput
            ref={searchRef}
            value={query}
            onValueChange={setQuery}
            placeholder={words.search}
            aria-label={words.search}
            className="h-11"
          />
        </div>
      )}
      <CommandList
        className={cn(
          "@container max-h-none min-h-0 flex-1 px-1.5 pb-2",
          // Clear of a phone's home indicator, under the sheet's last row.
          sheet && "pb-[max(0.5rem,env(safe-area-inset-bottom))]",
        )}
      >
        {all.length === 0 && (
          <div
            className="flex flex-col items-start gap-3 px-3 pt-1 pb-2"
            onKeyDown={(event) => event.stopPropagation()}
          >
            <p className="m-0 text-sm leading-5 text-muted-foreground">
              {props.empty ?? words.empty}
            </p>
            {props.emptyAction}
          </div>
        )}
        {all.length > 0 && shown.length === 0 && (
          <p
            role="status"
            className="m-0 px-3 pt-2.5 pb-2 text-sm leading-5 text-muted-foreground"
          >
            {(props.noResults ?? words.noResults)(query.trim())}
          </p>
        )}
        {shown.map((group) => (
          <CommandGroup
            key={group.index}
            heading={group.heading}
            className="**:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-2.5 **:[[cmdk-group-heading]]:font-semibold"
          >
            {group.options.map((option) => (
              <OptionRow
                key={option.id}
                option={option}
                chosen={option.id === props.value}
                typed={typed}
                words={words}
                now={now}
                onPick={pick}
              />
            ))}
          </CommandGroup>
        ))}
        {props.none && !typed && (
          <CommandGroup className="mt-1">
            <CommandItem
              value="n:none"
              aria-label={[
                props.none.label,
                props.none.detail,
                props.value === null && words.chosen,
              ]
                .filter(Boolean)
                .join(", ")}
              onSelect={() => pick(null)}
              className={rowLook}
            >
              <Check
                aria-hidden="true"
                className={
                  props.value === null ? "text-(--action)" : "invisible"
                }
              />
              <span className="min-w-0">
                <span className="block">{props.none.label}</span>
                <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">
                  {props.none.detail}
                </span>
              </span>
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );

  if (wide) {
    return (
      <Popover open={open} onOpenChange={setShown} modal>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          align="start"
          // 12 px clear of the window's edges, which its height keeps to.
          collisionPadding={12}
          lang={language}
          aria-label={props.label}
          onOpenAutoFocus={focusFirst}
          className="max-h-[min(var(--radix-popover-content-available-height),420px)] w-(--radix-popover-trigger-width) min-w-80 gap-0 overflow-hidden p-0 pt-2"
        >
          {list(false)}
        </PopoverContent>
      </Popover>
    );
  }

  const fullHeight =
    typeof window === "undefined" ? 0 : (window.innerHeight ?? 0);
  const seen = viewport ?? { top: 0, height: fullHeight };
  const sheetHeight = Math.max(
    0,
    Math.min(
      seen.height - sheetGapPx,
      fullHeight >= tallPx ? fullHeight * 0.85 : Infinity,
    ),
  );
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setShown}>
      <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          lang={language}
          aria-describedby={undefined}
          onOpenAutoFocus={focusFirst}
          style={{
            top: seen.top + seen.height - sheetHeight,
            height: sheetHeight,
          }}
          className="fixed inset-x-0 z-50 flex flex-col overflow-hidden rounded-t-xl bg-card text-foreground shadow-[0_0_0_1px_var(--hairline)] outline-none data-open:animate-in data-open:fade-in-0 motion-safe:data-open:slide-in-from-bottom-6 data-closed:animate-out data-closed:fade-out-0 motion-safe:data-closed:slide-out-to-bottom-6"
        >
          <div className="flex shrink-0 items-center justify-between gap-3 ps-4 pe-1 pt-1">
            <DialogPrimitive.Title className="m-0 min-w-0 text-[1.0625rem] leading-[1.375rem] font-semibold">
              {props.label}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="link" size="lg">
                {words.cancel}
              </Button>
            </DialogPrimitive.Close>
          </div>
          <div className="relative flex min-h-0 flex-1 flex-col">
            {list(true)}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-b from-transparent to-card"
            />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
