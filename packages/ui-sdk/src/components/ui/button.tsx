import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot } from "radix-ui";

// Every button in Sanctum, the shell's and apps' pages' alike, is this one:
// shadcn's, with Sanctum's looks as its variants and its shapes as its
// sizes, so a page says what a button is rather than how it looks. What a
// button is pointing at, current, pressed or checked turns the ink wherever
// that applies.

// Only a press moves a button: it sinks a pixel, or a card shrinks a
// little, and that movement is all it animates. Its colours change at once,
// which costs a weak display nothing, and under Reduce motion a press
// doesn't move it at all.

// What turns a button the ink: the place on show; a switch that is on, or
// a button whose own words say it is on (data-on), such as On Home; and a
// choice that is chosen, where nothing else shows it. Written out whole, so
// Tailwind finds them.
const current =
  "aria-[current=page]:bg-foreground aria-[current=page]:text-background aria-[current=page]:hover:bg-foreground/90 aria-[current=page]:hover:text-background";
const pressed =
  "aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:bg-foreground/90 aria-pressed:hover:text-background data-on:bg-foreground data-on:text-background data-on:hover:bg-foreground/90 data-on:hover:text-background";
const checked =
  "aria-checked:bg-foreground aria-checked:text-background aria-checked:hover:bg-foreground/90 aria-checked:hover:text-background";

const cardSize =
  "h-auto w-full justify-start rounded-md p-3.5 text-start font-normal whitespace-normal";

const lineSize =
  "relative -ms-1.5 h-auto min-h-9 justify-start gap-2 rounded-sm py-1 ps-1.5 pe-2 text-start text-[length:inherit] leading-[inherit] font-[inherit] whitespace-normal before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']";

const choiceGlass =
  "bg-linear-to-b text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.1),inset_0_0_0_1px_rgb(255_255_255/0.12),0_16px_40px_rgb(0_0_0/0.24)] reduce-effects:shadow-[inset_0_1px_0_rgb(255_255_255/0.1),inset_0_0_0_1px_rgb(255_255_255/0.12)] motion-safe:active:not-aria-[haspopup]:translate-y-0 disabled:opacity-100";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-transform outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:active:not-aria-[haspopup]:translate-y-px motion-reduce:transition-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // Electric blue with White text: a page's one primary action.
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        // The mode's background in a hairline: the other actions, and Done.
        // On, as Add to Home is once a device is on Home, it turns the ink.
        outline: cn(
          "border-border bg-background text-foreground shadow-xs reduce-effects:shadow-none hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
          "aria-pressed:border-transparent data-on:border-transparent dark:aria-pressed:border-transparent dark:data-on:border-transparent",
          pressed,
        ),
        // No fill at rest, the ink at 8% under the pointer, as the sidebar's
        // places have it, and 12% while held down or while the menu it opens
        // is open: the top bar's buttons, rows' ⋮ menus, the sidebar.
        ghost: cn(
          "text-foreground hover:bg-foreground/8 hover:text-foreground active:bg-foreground/12 [&[aria-haspopup][aria-expanded=true]]:bg-foreground/12",
          current,
        ),
        // An icon chooser on a tile, with the tile's chip fill and hairline.
        "tile-chip": cn(
          "bg-(--tile-chip) text-foreground ring-1 ring-foreground/20 hover:bg-foreground/8 hover:text-foreground active:bg-foreground/12 [&[aria-haspopup][aria-expanded=true]]:bg-foreground/12",
          current,
        ),
        // The ink at 8% at rest, 12% under the pointer: the sidebar's pinned
        // apps, a mood's icons, choices on a device's glass.
        tile: cn(
          "bg-foreground/8 text-foreground hover:bg-foreground/12 hover:text-foreground active:bg-foreground/16",
          current,
          pressed,
          checked,
        ),
        // The ink at 8% at rest, 12% under the pointer and while chosen: a
        // choice among others on a device's glass, which shows its own check.
        // The one a remote's press just picked (data-heard) is rung in the
        // ink.
        option:
          "bg-foreground/8 text-foreground hover:bg-foreground/12 hover:text-foreground active:bg-foreground/16 aria-checked:bg-foreground/12 data-heard:bg-foreground/16 data-heard:ring-[1.5px] data-heard:ring-foreground",
        // White at 14% over a dashboard's background, a tile's glass: White
        // with Carbon ink while on, as a switch or by its own words (data-on).
        glass:
          "bg-white/14 text-white hover:bg-white/20 hover:text-white active:bg-white/24 aria-pressed:bg-white aria-pressed:text-(--carbon) aria-pressed:hover:bg-white/90 aria-pressed:hover:text-(--carbon) data-on:bg-white data-on:text-(--carbon) data-on:hover:bg-white/90 data-on:hover:text-(--carbon)",
        // White alone on a device's glass, with no fill at rest and White at
        // 10% under the pointer, 16% while held: a player's controls, whose
        // icons say what they are without a circle around them.
        bare: "text-white hover:bg-white/10 hover:text-white active:bg-white/16",
        // A tile's menu takes the ink around it.
        "bare-current":
          "text-current hover:bg-current/10 hover:text-current active:bg-current/15",
        // White in a hairline on a device's glass, with no fill at rest:
        // steps beside a larger control, such as a thermostat's − and +
        // under its dial.
        ring: "border-[1.5px] border-white/45 text-white hover:bg-white/10 hover:text-white active:bg-white/16",
        // The same steps outlined in Ember or Sky, for the heating or the
        // cooling target they move.
        "ring-ember":
          "border-[1.5px] border-(--ember-on-carbon) text-(--ember-on-carbon) hover:bg-white/10 hover:text-(--ember-on-carbon) active:bg-white/16",
        "ring-sky":
          "border-[1.5px] border-(--sky-on-carbon) text-(--sky-on-carbon) hover:bg-white/10 hover:text-(--sky-on-carbon) active:bg-white/16",
        // A target in Ember or Sky on a device's glass, its words alone, as
        // a thermostat's two in auto: while the other is chosen it fades
        // (data-faded).
        "target-ember":
          "text-(--ember-on-carbon) hover:bg-white/10 hover:text-(--ember-on-carbon) active:bg-white/16 data-faded:opacity-55",
        "target-sky":
          "text-(--sky-on-carbon) hover:bg-white/10 hover:text-(--sky-on-carbon) active:bg-white/16 data-faded:opacity-55",
        // A dashed outline where something can go but nothing is yet, such
        // as the sidebar's pins with nothing pinned.
        placeholder:
          "border-[1.5px] border-dashed border-foreground/28 text-foreground/65 hover:bg-foreground/5 hover:text-foreground",
        // A row in a card: the ink at 5% under the pointer, 8% while pressed.
        // A chosen row shows its own check.
        row: cn(
          "text-foreground hover:bg-foreground/5 hover:text-foreground active:bg-foreground/8",
          current,
        ),
        // A grip to drag something into its place, such as a floor in
        // Settings: quieter than the ink until it's under the pointer, and
        // it takes the pointer's moves rather than the page's scroll.
        grip: "cursor-grab touch-none text-muted-foreground hover:bg-foreground/8 hover:text-foreground active:cursor-grabbing active:bg-foreground/12",
        // The outline's hairline with red words, and no red tint: a tint of
        // the words' own colour pulls the ground towards them, below 4.5 : 1
        // on a card. By day it keeps the outline's White fill; in Evening it
        // has none, as the outline's faint fill would also take it below
        // 4.5 : 1 on a card. Under the pointer the hairline turns red and the
        // fill stays, so the words keep their contrast.
        destructive:
          "border-border bg-background text-destructive shadow-xs transition-transform reduce-effects:shadow-none hover:border-destructive hover:text-destructive aria-expanded:border-destructive dark:border-input dark:bg-transparent dark:hover:border-destructive motion-reduce:transition-none",
        // The outline's hairline with no fill and its words in the lesser
        // ink, at full strength since they say why: in place of an action
        // that can't be taken, such as Not supported where a device can't be
        // added. It's marked aria-disabled, so it can still be reached and
        // read, and nothing changes under the pointer.
        unavailable:
          "cursor-default border-border text-muted-foreground focus-visible:border-muted-foreground focus-visible:ring-muted-foreground/50 dark:border-input",
        // Text in the action colour, Light blue on Carbon.
        link: "text-(--action) underline-offset-4 hover:underline",
        // A card pressed whole, on glass: White at 12% fading to 6% with a
        // hairline, a little lighter under the pointer, such as a way to add
        // devices. What it leads to is said on it in the primary look.
        choice: `${choiceGlass} from-white/12 to-white/6 hover:from-white/15 hover:to-white/8 motion-safe:active:scale-[0.98]`,
        // A choice whose way isn't there now, as one never set up: no
        // lighter under the pointer, and nothing moves when it's pressed.
        "choice-unavailable": `${choiceGlass} bg-white/5 from-white/5 to-white/5`,
        // A status tile that opens what it sums up, such as a category on
        // Home: the tiles' frosted glass, with no hairline, the same under
        // the pointer, and nothing moves when it's pressed, as the tiles it
        // sits among that only tell.
        status:
          "border-0 bg-(--tile) text-(--tile-ink) frosted motion-safe:active:not-aria-[haspopup]:translate-y-0",
        // A row in the notification bar's list, on its dark glass: White
        // words, White at 8% under the pointer, 12% while pressed.
        "notification-row":
          "font-normal text-white hover:bg-white/8 hover:text-white active:bg-white/12 aria-disabled:hover:bg-transparent",
        // A room's lights' big switch in its row, where a device has it: a
        // tile's frosted glass, the same under the pointer, White with
        // Carbon words while any light is on (data-on), as an active tile
        // is.
        "lights-switch":
          "border-0 bg-(--tile) text-(--tile-ink) frosted hover:text-(--tile-ink) data-on:bg-(--tile-on) data-on:text-(--tile-on-ink) data-on:hover:text-(--tile-on-ink)",
        // The notification bar's tab, floating over the page: frosted over
        // a place (data-glass), solid over an app's page.
        notification:
          "notification-tab-surface shrink border-0 bg-(--tab) bg-clip-border font-normal whitespace-normal text-white select-auto focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-(--ring) motion-safe:active:not-aria-[haspopup]:translate-y-0 disabled:opacity-100 data-glass:frosted",
      },
      size: {
        // Words, with or without an icon, such as Done.
        default:
          "h-9 gap-1.5 px-4 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        // A page's way back, its chevron and where it goes: as tall as
        // Default, pressable in the 44 px around it, as a finger on a wall
        // display needs.
        back: "relative h-9 gap-1.5 ps-2 pe-4 before:absolute before:-inset-1 before:content-['']",
        sm: "h-8 gap-1 rounded-[min(var(--radius-md),10px)] px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5",
        // A wide action of its own, such as a card's button or a sheet's.
        lg: "h-11 gap-2 px-4 text-[15px]",
        // A small switch in a line of them, such as a room's lights button
        // or a mood's Preview.
        chip: "h-9 gap-1.5 px-3 text-[13px] has-data-[icon=inline-start]:ps-2.5",
        // A setup choice with its icon above its name.
        "choice-tile":
          "h-auto min-h-20 flex-col items-start justify-between gap-3 rounded-lg p-3 text-[15px]",
        // A row's ⋮ menu and a dialog's close: 32 px with 10 px corners,
        // pressable in the 44 px around it.
        "icon-sm":
          "relative size-8 rounded-[min(var(--radius-md),10px)] after:absolute after:-inset-1.5 after:content-[''] in-data-[slot=button-group]:rounded-md",
        "icon-lg": "size-10",
        // A 40 px round for an icon alone, such as a tile's icon chooser.
        "icon-round": "size-10 rounded-full",
        // The top bar's: 36 px with the sidebar's pins' 9 px corners and an
        // 18 px icon, pressable in the 44 px around it.
        bar: "relative size-9 rounded-sm before:absolute before:-inset-1 before:content-[''] [&_svg:not([class*='size-'])]:size-4.5",
        // The top bar's for what says more than an icon, such as a room's
        // temperature and the symbols before it: as tall as Bar, its words
        // in their line's 15 / 22 type, its symbols 18 px and 14 px apart.
        "bar-wide":
          "relative h-9 gap-3.5 rounded-sm px-2 text-[15px] leading-[22px] font-normal tabular-nums before:absolute before:-inset-1 before:content-[''] [&_svg:not([class*='size-'])]:size-4.5",
        // A place in the sidebar: its icon, its name and its status, 40 px
        // tall, roomy enough for a finger on a wall display. Names are
        // regular and the place on show medium, so it stands out by weight
        // as well as its fill.
        item: "h-10 justify-start gap-2.5 rounded-md ps-2 pe-3 text-left text-sm font-normal aria-[current=page]:font-medium",
        // A heading that folds what's under it, such as a floor in the
        // sidebar: a heading's 13 px type in a 28 px row, its chevron
        // right after its words.
        fold: "h-7 w-full justify-start gap-1 rounded-md ps-2 pe-3 text-left text-[13px] leading-[18px] [&_svg:not([class*='size-'])]:size-3",
        // A tile in a grid, as tall as its grid says (--tile-height).
        tile: "h-(--tile-height,3rem) w-full rounded-sm p-0",
        // An app in Apps: its icon with its name under it.
        app: "h-auto w-26 flex-col gap-2 rounded-lg p-2 text-[13px] leading-[18px] font-normal",
        // A row in a card, in the card's type, which keeps its own words'
        // layout.
        row: "h-auto min-h-10 w-full justify-start gap-3 rounded-sm px-2.5 py-2 text-start text-[length:inherit] leading-[inherit] font-[inherit] whitespace-normal",
        // A line of a list that opens what's under it, such as what the
        // Assistant did: in the list's type, at least 36 px tall and
        // pressable in the 44 px around it, its words wrapping at large text
        // sizes rather than cut off.
        line: lineSize,
        // A line with a device icon beside its words.
        "line-wide": cn(lineSize, "gap-2.5"),
        // An answer in a card that asks, such as the Assistant's question
        // back: at least 44 px, in the chat's body type.
        answer:
          "h-auto min-h-11 w-full justify-start gap-3 rounded-sm px-3 py-2.5 text-start text-[15px] leading-[22px] font-medium whitespace-normal",
        // A card of words to send, such as a new conversation's examples:
        // at least 88 px, its words from its top.
        prompt:
          "h-auto min-h-22 w-full items-start justify-start rounded-lg px-4 py-3.5 text-start text-sm leading-5 font-medium whitespace-normal",
        // A choice on a device's glass: at least 48 px, in Body type.
        option:
          "h-auto min-h-12 w-full justify-start gap-2.5 rounded-md py-1.5 ps-4 pe-3.5 text-start text-[17px] leading-[22px] font-normal whitespace-normal",
        // Words in Label type, such as a section's link.
        label:
          "-mx-1 -my-0.5 h-auto gap-1 rounded-xs px-1 py-0.5 text-[13px] leading-[18px]",
        // Words within a line, in its type.
        inline:
          "-mx-1 -my-0.5 h-auto min-h-6 gap-0.5 rounded-xs px-1 py-0.5 text-[length:inherit] leading-[inherit]",
        // A heading that opens something, such as a floor's lights: words
        // within a line in its type and its weight, wrapping as it does.
        heading:
          "-mx-1 -my-0.5 h-auto min-h-6 gap-0.5 rounded-xs px-1 py-0.5 text-start text-[length:inherit] leading-[inherit] font-[inherit] whitespace-normal",
        // A person's avatar, round as avatars are.
        avatar: "size-10 rounded-full",
        // A round control on a device's glass: 48 px. Pages built with an
        // earlier kit still use it.
        round: "size-12 rounded-full [&_svg:not([class*='size-'])]:size-5.5",
        // A value to choose in a dial's middle, 44 px tall to touch.
        target:
          "h-11 gap-1 rounded-md px-2.5 text-[15px] leading-5 tabular-nums [&_svg:not([class*='size-'])]:size-[15px]",
        // The one big round control on a device's page, such as a TV's
        // power: 72 px.
        "round-lg":
          "size-18 rounded-full [&_svg:not([class*='size-'])]:size-7.5",
        // A player's previous and next: 48 px with a 28 px icon, and 64 px
        // with a 34 px one where its page is at least 480 px wide. Bare, the
        // icon is what shows, so it is large for its button.
        "playback-skip":
          "size-12 rounded-full @min-[480px]:size-16 [&_svg:not([class*='size-'])]:size-7 @min-[480px]:[&_svg:not([class*='size-'])]:size-8.5",
        // A player's play or pause, the one big control on its page: 72 px
        // with a 42 px icon, and 96 px with a 54 px one where its page is at
        // least 480 px wide.
        "playback-toggle":
          "size-18 rounded-full @min-[480px]:size-24 [&_svg:not([class*='size-'])]:size-10.5 @min-[480px]:[&_svg:not([class*='size-'])]:size-13.5",
        // Half of two steps stacked as one shape the size of a level's
        // slider, such as a + over its −: 96 px wide, each half 144 px tall,
        // rounded at its own end only. Pages built with an earlier kit still
        // use it.
        step: "h-36 w-24 rounded-none border-0 first:rounded-t-2xl last:rounded-b-2xl [&_svg:not([class*='size-'])]:size-7",
        // A small step beside its words, such as a volume's − and +: 36 px
        // round, pressable in the 44 px around it.
        "playback-step":
          "relative size-9 rounded-full before:absolute before:-inset-1 before:content-[''] [&_svg:not([class*='size-'])]:size-5.5",
        // A choice that opens a list, in a form's field, such as a model to
        // choose: as wide and tall as an input, its words at the start and
        // its chevron at the end.
        field: "h-9 w-full justify-between gap-2 px-2.5 text-start font-normal",
        // A reading to choose in a form's field, such as a room's sensor: at
        // least 52 px, for its name over its room at the start and its
        // value over its age at the end, wrapping rather than cut off.
        reading:
          "h-auto min-h-13 w-full justify-between gap-3 px-3 py-1.5 text-start font-normal whitespace-normal",
        // A small card among others, its icon with its words, which lay
        // themselves out, such as a place in Settings to start from.
        card: cardSize,
        "scene-menu": "size-11 rounded-md",
        "sheet-row": `${cardSize} min-h-18 gap-4 p-4`,
        // A card of its own, its words centred over what it leads to.
        choice:
          "h-auto min-h-77 w-full flex-col justify-start gap-0 rounded-lg px-5.5 pt-8 pb-5.5 text-center font-normal whitespace-normal",
        // A status tile: a cell high, as wide as its words need and at least
        // two cells, its icon beside its words at the start.
        status:
          "h-(--cell) w-max min-w-[calc(var(--cell)*2+var(--cell-gap))] justify-start gap-2.5 rounded-lg px-3.5 py-3 text-left",
        // A row of the notification bar's list: the item in full, with a ›
        // at its end, 48 px high, 56 px where a finger presses it, its
        // corners within the list's 6 px padding.
        "notification-row":
          "h-12 w-full justify-start gap-2.5 rounded-[calc(var(--radius-md)-6px)] px-2 text-start text-sm leading-5 pointer-coarse:h-14",
        // The notification bar's tab, 52 px high, its content inset by as
        // much as the list's rows (6 px of list and 8 of row), so the tab
        // and the rows line up.
        notification: "h-[52px] justify-start rounded-md px-3.5",
        // A room's lights' big switch: as big as the grid's places it
        // takes, with a tile's corners, its 32 px symbol over its words,
        // which wrap rather than cut off.
        "lights-switch":
          "h-full w-full flex-col gap-4 rounded-lg p-4 text-lg font-semibold whitespace-normal [&_svg:not([class*='size-'])]:size-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

// Reusing classes for a variant, size and placement skips building the
// variant class string and calling cn, which also caches merged strings.
// The cache starts afresh if it fills with distinct combinations.
const made = new Map<string, string>();
function classesOf(
  variant: VariantProps<typeof buttonVariants>["variant"],
  size: VariantProps<typeof buttonVariants>["size"],
  className: string | undefined,
) {
  const key = `${variant}\n${size}\n${className ?? ""}`;
  let classes = made.get(key);
  if (classes === undefined) {
    if (made.size >= 1000) made.clear();
    classes = cn(buttonVariants({ variant, size, className }));
    made.set(key, classes);
  }
  return classes;
}

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={classesOf(variant, size, className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
