import {
  Button,
  contactIcon,
  icons,
  useWords,
  type Tile,
} from "@meetsanctum/ui-sdk";
import { cn } from "cn";

import { Footsteps } from "./footsteps";
import { motionWords } from "./motion-words";
import { placeWords } from "./place-words";
import type { RoomLine } from "./room-line";
import { tileWords } from "./tile-words";

// A room's line (room-line.ts) drawn three ways. Under a room's name on
// Home, as words in a line. On a room's page, at the top bar's end, so the
// page gives it no row: there the temperature comes last, where it never
// moves, and what comes before it is symbols alone, one button that opens
// the same line as a list (room-status-detail.tsx), the words a wider line
// would say. Where the room has a thermostat its temperature is the
// thermostat's own button, in Ember with a flame while it heats and Sky
// with a snowflake while it cools.

type Line = { line: RoomLine };

/** The temperature, its icon at 65% unless a thermostat heats or cools. */
function Figure(props: Line & { labelled: boolean }) {
  const { temperature, thermostat } = props.line;
  const { words } = useWords(tileWords);
  if (!temperature) return null;
  const action = thermostat?.action ?? null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 tabular-nums",
        action === "heating" && "text-(--ember-on-carbon)",
        action === "cooling" && "text-(--sky-on-carbon)",
      )}
    >
      {action === "heating" ? (
        <icons.Flame aria-hidden="true" />
      ) : action === "cooling" ? (
        <icons.Snowflake aria-hidden="true" />
      ) : (
        <icons.Thermometer aria-hidden="true" className="text-white/65" />
      )}
      {props.labelled && (
        <span className="sr-only">{words.measures.temperature} </span>
      )}
      {temperature.text}
    </span>
  );
}

/** The rest of the line in words, each piece its icon and what it says. */
function Pieces(props: Line & { as: "span" | "li" }) {
  const { motion, contact, humidity } = props.line;
  const { words } = useWords(tileWords);
  const said = useWords(motionWords).words;
  const Contact = contactIcon(contact?.shownAs, true);
  const Piece = props.as;
  const piece = "inline-flex items-center gap-1.5 tabular-nums";
  return (
    <>
      {motion && (
        <Piece className={piece}>
          <Footsteps walking={motion.now} className="text-white/65" />
          <span className="sr-only">{said.lineLabel} </span>
          {motion.text}
        </Piece>
      )}
      {contact && (
        <Piece className={piece}>
          <Contact aria-hidden="true" className="text-white/65" />
          {contact.label && <span className="sr-only">{contact.label} </span>}
          {contact.text}
        </Piece>
      )}
      {humidity && (
        <Piece className={piece}>
          <icons.Droplet aria-hidden="true" className="text-white/65" />
          <span className="sr-only">{words.measures.humidity} </span>
          {humidity.text}
        </Piece>
      )}
    </>
  );
}

/**
 * The line in words under a room's name on Home: its temperature first,
 * where the room has a thermostat pressed like a room's or a floor's
 * title, a ghost button that looks like the rest until the pointer is on
 * it, then its motion, with footprints that step while there is motion,
 * what is open and its humidity.
 */
export function PlaceReadings(
  props: Line & {
    onOpenThermostat?: (tile: Tile) => void;
    className: string;
  },
) {
  const { thermostat } = props.line;
  const { language } = useWords(tileWords);
  const { onOpenThermostat } = props;
  return (
    <p
      data-slot="readings"
      lang={language}
      className={`m-0 flex flex-wrap items-center gap-x-4 gap-y-1 ${props.className}`}
    >
      {thermostat && onOpenThermostat ? (
        <Button
          variant="ghost"
          size="heading"
          type="button"
          aria-label={thermostat.label}
          onClick={() => onOpenThermostat(thermostat.tile)}
        >
          <Figure line={props.line} labelled={false} />
        </Button>
      ) : (
        <Figure line={props.line} labelled />
      )}
      <Pieces line={props.line} as="span" />
    </p>
  );
}

/** The line as a list, one piece a row, in the overlay its symbols open. */
export function RoomLineList(props: Line) {
  const { language } = useWords(tileWords);
  return (
    <ul
      lang={language}
      className="m-0 flex w-full max-w-70 list-none flex-col gap-1 p-0 text-[17px] leading-6 [&_svg]:size-5 [&>li]:min-h-11 [&>li]:gap-3"
    >
      {props.line.temperature && (
        // The figure's own gap widened to the rows', so every text starts
        // at one edge.
        <li className="flex items-center [&>span]:gap-3">
          <Figure line={props.line} labelled />
        </li>
      )}
      <Pieces line={props.line} as="li" />
    </ul>
  );
}

/** What the line says, for the name of the button that shows it. */
function useSpoken(line: RoomLine, withTemperature: boolean) {
  const { words } = useWords(tileWords);
  const said = useWords(motionWords).words;
  const { temperature, motion, contact, humidity } = line;
  return [
    withTemperature &&
      temperature &&
      `${words.measures.temperature} ${temperature.spoken}`,
    motion && `${said.lineLabel} ${motion.text}`,
    contact &&
      (contact.label ? `${contact.label} ${contact.text}` : contact.text),
    humidity && `${words.measures.humidity} ${humidity.text}`,
  ].filter((part): part is string => !!part);
}

/**
 * The line at the end of a room page's top bar. Its temperature is last;
 * before it, while there is something to say, the footprints (White and
 * stepping while there is motion, at 65% for the ten minutes after), the
 * open contact's icon with how many are open past one, and the droplet with
 * the humidity. Those symbols are one button, with the temperature in it
 * too where no thermostat answers, that opens the line as a list. A
 * temperature alone, with no thermostat, is no button: the list would say
 * nothing more.
 */
export function RoomBarStatus(
  props: Line & {
    roomName: string;
    onOpenThermostat?: (tile: Tile) => void;
    onOpenList: () => void;
  },
) {
  const { line, onOpenThermostat } = props;
  const { motion, contact, humidity, thermostat } = line;
  const { language, words } = useWords(placeWords);
  const ownButton = thermostat && onOpenThermostat ? thermostat : null;
  const spoken = useSpoken(line, !ownButton);
  const Contact = contactIcon(contact?.shownAs, true);
  const hasSymbols = !!(motion || contact || humidity);
  const figure = <Figure line={line} labelled={false} />;
  return (
    <div
      data-slot="room-status"
      lang={language}
      // Its words, not its button's square, end at the page's edge.
      className="-me-2 flex min-w-0 items-center gap-2 text-[15px] leading-[22px]"
    >
      {hasSymbols ? (
        <Button
          variant="ghost"
          size="bar-wide"
          aria-label={words.roomStatus(props.roomName, spoken.join(", "))}
          onClick={props.onOpenList}
        >
          {motion && (
            <Footsteps
              walking={motion.now}
              className={cn(!motion.now && "text-white/65")}
            />
          )}
          {contact && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Contact aria-hidden="true" />
              {contact.count > 1 && contact.count}
            </span>
          )}
          {humidity && (
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <icons.Droplet aria-hidden="true" className="text-white/65" />
              {humidity.text}
            </span>
          )}
          {!ownButton && figure}
        </Button>
      ) : (
        !ownButton &&
        line.temperature && (
          <span className="px-2 [&_svg]:size-4.5">
            <Figure line={line} labelled />
          </span>
        )
      )}
      {ownButton && line.temperature && (
        <Button
          variant="ghost"
          size="bar-wide"
          aria-label={ownButton.label}
          onClick={() => onOpenThermostat?.(ownButton.tile)}
        >
          {figure}
        </Button>
      )}
    </div>
  );
}
