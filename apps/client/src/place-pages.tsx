import {
  deviceCategoryTitle,
  type AppInfo,
  type DeviceType,
  type Floor,
  type Language,
} from "@meetsanctum/app-sdk";
import {
  Button,
  contactIcon,
  DeviceSections,
  icons,
  PageBar,
  type ContactShownAs,
  type LucideIcon,
  type PageParams,
  type Tile,
  type TileSection,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useEffect, type ReactNode } from "react";

import { categoryLooks, sidebarCategories } from "./category-looks";
import {
  contactsOf,
  contactsSummary,
  contactTypes,
  placeContacts,
} from "./contact";
import {
  noRoomSection,
  onePerDeviceIn,
  sectionsByRoom,
  sectionsOfRoom,
  switchesSummary,
  tilesIn,
} from "./device-tile-sections";
import { byFloor, FloorSection } from "./floor-groups";
import { categoryStatus } from "./home-status";
import { useKeyedHandlers } from "./keyed-handlers";
import { LightsCard } from "./lights-card";
import {
  roomLineThermostat,
  thermostatsText,
  type RoomLineThermostat,
} from "./thermostat";
import { thermostatWords } from "./thermostat-words";
import { mediaSummary } from "./media";
import { placeMotionText } from "./motion";
import { placeWords } from "./place-words";
import { MotionOverview } from "./motion-overview";
import {
  climateMeasures,
  readingsOf,
  sensorReadings,
  unitOf,
  type Reading,
} from "./readings";
import {
  floorLightsKey,
  floorLightsTile,
  LightsTileOf,
  useRoomLights,
} from "./room-lights";
import {
  isRowEmpty,
  RoomRow,
  roomRowOf,
  type SectionEntities,
} from "./room-sections";
import { SidebarHeading, SidebarItem } from "./sidebar-item";
import { SidebarRooms } from "./sidebar-rooms";
import { sidebarWords } from "./sidebar-words";
import { SummaryCards, type Summary } from "./summary-cards";
import { tileWords } from "./tile-words";
import { useTileHandlers, type Devices } from "./use-devices";

// Room and category pages: the shell's, drawn from Places and Devices,
// complete and fixed. A room's page opens with its name, what its sensors
// read, whether its contact sensors are open and its motion, then its
// row: Natural Light and its moods (room-sections.tsx), then its devices in
// a section for each category, its Lights tile first among its lights
// (room-lights.tsx), and last the devices Sanctum cannot use. A category's page shows its tiles in a section
// for each room, devices with no room last. Some open with summary cards
// (summary-cards.tsx), Environment's with the range of each reading across
// the home, Security's with how many contact sensors are open and then each
// room's motion over the last 24 hours (motion-overview.tsx), Switches'
// and Media's with how many of each type are on or playing; Lights'
// opens with its card, how many are on with a switch that turns them off
// (lights-card.tsx).
// On Lights' page each room also has its button for all its lights, as on
// Home. The devices in no room have a page too, last among the rooms while
// there are any. The sidebar lists them, and Home shows each room's line and
// row with what is on Home (home-dashboard.tsx). They look the
// same on every device, shared ones too: lights, switches and sensors are
// household things.

/** Where the shell's own pages are in its routes; never an app's id, which always has a dot. */
export const placePages = "places";

/** The page of the devices in no room, among the shell's own. */
export const noRoomPage = "no-room";

const readingIcons: Record<Reading["measure"], LucideIcon> = {
  temperature: icons.Thermometer,
  humidity: icons.Droplet,
  illuminance: icons.Sun,
};

// A room's or a category's page has its name in the top bar, as a
// dashboard and an app's page do, and on a phone opening the page
// (PageBar). A room's opens with its thermostat, then what its sensors
// read, offline ones left out, its contact sensors and its motion; a
// category's has only its name.
function PlaceHeader(props: {
  title: string;
  thermostat?: RoomLineThermostat | null;
  onOpenThermostat?: (tile: Tile) => void;
  /** Its motion in words, last in the line of readings. */
  motion?: string | null;
  /** Its contact sensors in words, before its motion. */
  contact?: PlaceContact | null;
  readings?: Reading[];
}) {
  const hasLine =
    !!props.thermostat ||
    !!props.motion ||
    !!props.contact ||
    !!props.readings?.length;
  if (!hasLine) return <PageBar title={props.title} />;
  return (
    <header className="flex shrink-0 flex-col gap-2.5">
      <PageBar title={props.title} />
      <div className="flex flex-col gap-0.5 empty:hidden">
        <PlaceReadings
          thermostat={props.thermostat}
          onOpenThermostat={props.onOpenThermostat}
          motion={props.motion}
          contact={props.contact}
          readings={props.readings}
          className="text-[15px] leading-[22px] [&_svg]:size-4"
        />
      </div>
    </header>
  );
}

/** A place's contact sensors as its line says them (contact.ts). */
export type PlaceContact = {
  text: string;
  open: boolean;
  isUnknown: boolean;
  /** The door or window its glyph is, where its sensors are all one. */
  shownAs?: ContactShownAs;
  /** What it counts, said before it for a screen reader; none where its words name it. */
  label: string | null;
};

/**
 * What a place's sensors read, whether its contact sensors are open and its
 * motion, in a line: under a room page's name, and under a room's name on
 * Home. It opens with what the room's first thermostat by name is doing
 * ("Heating to 21°"), in Ember while it heats, which opens the
 * thermostat's detail as a room's name opens its page; the temperature
 * after it is the sensors', not the thermostat's own. Environment's
 * temperature, humidity and light level come next, then Security's contact
 * sensors and last its motion. Nothing without any.
 */
export function PlaceReadings(props: {
  thermostat?: RoomLineThermostat | null;
  onOpenThermostat?: (tile: Tile) => void;
  motion?: string | null;
  contact?: PlaceContact | null;
  readings?: Reading[];
  className: string;
}) {
  const { contact } = props;
  const { language, words } = useWords(tileWords);
  const { thermostat, onOpenThermostat } = props;
  const Contact = contactIcon(contact?.shownAs, contact?.open === true);
  if (!thermostat && !props.motion && !contact && !props.readings?.length) {
    return null;
  }
  return (
    <p
      data-slot="readings"
      lang={language}
      className={`m-0 flex flex-wrap gap-x-4 gap-y-1 ${props.className}`}
    >
      {thermostat && onOpenThermostat && (
        <Button
          variant="ghost"
          size="heading"
          type="button"
          aria-label={thermostat.label}
          onClick={() => onOpenThermostat(thermostat.tile)}
        >
          <span
            data-heating={thermostat.heating ? "" : undefined}
            className="inline-flex items-center gap-1.5 tabular-nums data-heating:text-(--ember-on-carbon)"
          >
            <icons.Flame
              aria-hidden="true"
              data-heating={thermostat.heating ? "" : undefined}
              className="text-white/65 data-heating:text-(--ember-on-carbon)"
            />
            {thermostat.text}
          </span>
        </Button>
      )}
      {props.readings?.map((each) => {
        const Icon = readingIcons[each.measure];
        return (
          <span
            key={each.measure}
            className="inline-flex items-center gap-1.5 tabular-nums"
          >
            <Icon aria-hidden="true" className="text-white/65" />
            <span className="sr-only">{words.measures[each.measure]} </span>
            {each.text}
          </span>
        );
      })}
      {contact && (
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <Contact
            aria-hidden="true"
            className="text-white/65"
            strokeDasharray={contact.isUnknown ? "3 3" : undefined}
          />
          {contact.label && <span className="sr-only">{contact.label} </span>}
          {contact.text}
        </span>
      )}
      {props.motion && (
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <icons.Footprints aria-hidden="true" className="text-white/65" />
          {props.motion}
        </span>
      )}
    </p>
  );
}

// The tiles, switched and dimmed through the shell's device state, each
// opening its device's detail. A refusal or a failure shows on the tile.
function Sections(props: {
  sections: TileSection[];
  devices: Devices;
  onOpen: (tile: Tile) => void;
  /** What a section has at the start of its grid. */
  firstTile?: (section: TileSection) => ReactNode;
  /** Its headings' level, 3 under a floor's. */
  level?: 2 | 3;
}) {
  const { onToggle, onDim } = useTileHandlers(props.devices);
  return (
    <DeviceSections
      sections={props.sections}
      onToggle={onToggle}
      onDim={onDim}
      onOpen={props.onOpen}
      firstTile={props.firstTile}
      level={props.level}
    />
  );
}

export function RoomPage(props: {
  roomId: string;
  devices: Devices;
  apps: readonly AppInfo[];
  entities: SectionEntities;
  /** Opens a device's detail from its tile. */
  openDevice: (tile: Tile) => void;
  /** Opens the thermostat's own tab from the room's heating line. */
  openThermostat: (tile: Tile) => void;
  back: () => void;
}) {
  const { roomId, devices, entities, back } = props;
  const clock = useHomeClock();
  const { language } = useWords(placeWords);
  const roomLights = useRoomLights(devices);
  const room = devices.places?.rooms.find((each) => each.id === roomId);
  // A room removed meanwhile leaves its page.
  const gone = devices.places !== undefined && !room;
  useEffect(() => {
    if (gone) back();
  }, [gone, back]);
  if (!room) return null;
  const own = devices.tiles.filter((tile) => tile.roomId === room.id);
  const lights = own.filter((tile) => tile.kind === "light");
  const row = roomRowOf(props.apps, entities, room.id, lights);
  return (
    // Its words' language, laid out as if it weren't there.
    <div lang={language} className="contents">
      <PlaceHeader
        title={room.name}
        thermostat={roomLineThermostat(language, own)}
        onOpenThermostat={props.openThermostat}
        motion={placeMotionText(clock, own, Date.now())}
        contact={placeContacts(language, own)}
        readings={readingsOf(language, sensorReadings(own), unitOf(devices))}
      />
      {!isRowEmpty(row) && (
        <RoomRow row={row} roomName={room.name} press={entities.press} />
      )}
      <Sections
        sections={sectionsOfRoom(
          language,
          own,
          devices.devices,
          lights.length > 0,
        )}
        devices={devices}
        onOpen={props.openDevice}
        firstTile={(section) =>
          section.id === "lights" ? (
            <LightsTileOf
              lights={lights}
              room={room}
              devices={devices}
              roomLights={roomLights}
              onOpen={props.openDevice}
            />
          ) : null
        }
      />
    </div>
  );
}

const inNoRoom = (devices: Devices) =>
  devices.tiles.filter((tile) => tile.roomId === null);

// The devices in no room have a page like a room's: their tiles in a
// section for each category. It leaves out what needs a place: a line of
// motion and readings and a button for all its lights, since its devices
// are not together, and apps' sections, which belong to a room. Once every
// device has a room, the page leaves, as a removed room's does.
export function NoRoomPage(props: {
  devices: Devices;
  openDevice: (tile: Tile) => void;
  back: () => void;
}) {
  const { devices, back } = props;
  const { language, words } = useWords(tileWords);
  const own = inNoRoom(devices);
  const gone = devices.loaded && own.length === 0;
  useEffect(() => {
    if (gone) back();
  }, [gone, back]);
  if (own.length === 0) return null;
  return (
    // Its words' language, laid out as if it weren't there.
    <div lang={language} className="contents">
      <PlaceHeader title={words.noRoom} />
      <Sections
        sections={sectionsOfRoom(language, own, devices.devices)}
        devices={devices}
        onOpen={props.openDevice}
      />
    </div>
  );
}

// What Environment's page opens with: a card for each reading the home
// ranges across its sensors, with how many of them are not known.
function environmentCards(
  language: Language,
  tiles: readonly Tile[],
  unit: ReturnType<typeof unitOf>,
): Summary[] {
  const words = placeWords[language];
  const heating = thermostatsText(language, tiles);
  const thermostats: Summary[] = heating
    ? [
        {
          id: "thermostats",
          icon: icons.Flame,
          title: thermostatWords[language].thermostats,
          status: heating,
          note: null,
        },
      ]
    : [];
  const readings = climateMeasures.flatMap((measure) => {
    const own = tiles.filter((tile) => tile.measures?.includes(measure));
    if (own.length === 0) return [];
    const [reading] = readingsOf(language, sensorReadings(own), unit, [
      measure,
    ]);
    const known = own.filter(
      (tile) => !tile.disabled && tile.readings?.[measure] !== undefined,
    ).length;
    return [
      {
        id: measure,
        icon: readingIcons[measure],
        title: tileWords[language].measures[measure],
        status: reading?.text ?? words.noReadings,
        spoken: reading?.spoken,
        note:
          reading && known < own.length
            ? words.notKnown(own.length - known)
            : null,
      },
    ];
  });
  // A thermostat's own temperature isn't the room's, so the readings are
  // the sensors' alone, and the thermostats have a card of their own.
  return [...readings, ...thermostats];
}

// What Security's page opens with: a card for each type of contact sensor
// the home has, its doors, its windows and those shown as neither.
function securityCards(language: Language, tiles: readonly Tile[]): Summary[] {
  return contactTypes(language).flatMap(({ type, title }) => {
    const contacts = contactsOf(tiles, type);
    if (!contacts) return [];
    const { open, status, note } = contactsSummary(language, contacts);
    return [
      {
        id: type,
        icon: contactIcon(type === "contact" ? null : type, open),
        title,
        status,
        note,
      },
    ];
  });
}

// What Media's page opens with: a card for each type the home's players are
// shown as, how many of them are playing.
const mediaIcons: Partial<Record<DeviceType, icons.LucideIcon>> = {
  tv: icons.Tv,
  speaker: icons.Speaker,
  "smart-speaker": icons.Speaker,
};

function mediaCards(
  language: Language,
  tiles: readonly Tile[],
  devices: Devices,
): Summary[] {
  return mediaSummary(language, tiles, devices.devices).map((each) => ({
    id: each.type,
    icon: mediaIcons[each.type] ?? icons.TvMinimalPlay,
    title: each.title,
    status: each.status,
    note: null,
  }));
}

// What Switches' page opens with: a card for its plugs and one for its
// other switches, how many of them are on.
function switchCards(
  language: Language,
  tiles: readonly Tile[],
  devices: Devices,
): Summary[] {
  return switchesSummary(language, tiles, devices.devices).map((each) => ({
    id: each.type,
    icon: each.type === "plug" ? icons.Plug : icons.ToggleRight,
    title: each.title,
    status: each.status,
    note: null,
  }));
}

export function CategoryPage(props: {
  id: string;
  devices: Devices;
  openDevice: (tile: Tile) => void;
  /** Opens a room's page over this one, from Security's overview of motion. */
  openRoom: (roomId: string) => void;
  back: () => void;
}) {
  const { devices, back } = props;
  const { language, words } = useWords(placeWords);
  const category = sidebarCategories.find((each) => each.id === props.id);
  useEffect(() => {
    if (!category) back();
  }, [category, back]);
  if (!category) return null;
  const own = tilesIn(category, devices.tiles);
  const title = deviceCategoryTitle(language, category.id);
  return (
    // Its words' language, laid out as if it weren't there.
    <div lang={language} className="contents">
      <PlaceHeader title={title} />
      {category.id === "lights" && own.length > 0 && (
        <div className="flex shrink-0">
          <LightsCard tiles={own} devices={devices} />
        </div>
      )}
      {category.id === "environment" && (
        <SummaryCards
          label={words.summary(title)}
          colour={categoryLooks.environment.colour}
          cards={environmentCards(language, own, unitOf(devices))}
        />
      )}
      {category.id === "security" && (
        <>
          <SummaryCards
            label={words.summary(title)}
            colour={categoryLooks.security.colour}
            cards={securityCards(language, own)}
          />
          <MotionOverview devices={devices} openRoom={props.openRoom} />
        </>
      )}
      {category.id === "switches" && (
        <SummaryCards
          label={words.summary(title)}
          colour={categoryLooks.switches.colour}
          cards={switchCards(language, own, devices)}
        />
      )}
      {category.id === "media" && (
        <SummaryCards
          label={words.summary(title)}
          colour={categoryLooks.media.colour}
          cards={mediaCards(language, own, devices)}
        />
      )}
      <CategorySections
        sections={sectionsByRoom(
          language,
          onePerDeviceIn(own, devices.devices),
          devices.places,
        )}
        devices={devices}
        onOpen={props.openDevice}
        isLights={category.id === "lights"}
      />
    </div>
  );
}

// A category's rooms, under their floors once the home has floors
// (floor-groups.tsx), so a room is where it is on Home. On Lights' page each
// room's Lights tile comes first among its lights (room-lights.tsx), and
// each floor's heading opens the detail of all its lights (floor-groups.tsx).
function CategorySections(props: {
  sections: TileSection[];
  devices: Devices;
  onOpen: (tile: Tile) => void;
  isLights: boolean;
}) {
  const { devices, isLights } = props;
  const { language } = useWords(placeWords);
  const roomLights = useRoomLights(devices);
  // A floor's lights as one, which its heading opens.
  const floorLights = (floor: Floor, sections: TileSection[]) => {
    const tile = floorLightsTile(
      language,
      sections.flatMap((section) => section.tiles),
      floor.id,
      devices.failures.get(floorLightsKey(floor.id)),
    );
    return tile ? { tile, onOpen: props.onOpen } : undefined;
  };
  const firstTile = isLights
    ? (section: TileSection) =>
        // The lights in no room are not together, so have no Lights tile.
        section.id === noRoomSection ? null : (
          <LightsTileOf
            lights={section.tiles}
            room={{ id: section.id, name: section.title }}
            devices={devices}
            roomLights={roomLights}
            onOpen={props.onOpen}
          />
        )
    : undefined;
  const groups = byFloor(devices.places, props.sections, (section) =>
    section.id === noRoomSection ? null : section.id,
  );
  if (!groups) {
    return (
      <Sections
        sections={props.sections}
        devices={devices}
        onOpen={props.onOpen}
        firstTile={firstTile}
      />
    );
  }
  return (
    <div className="flex shrink-0 flex-col gap-14">
      {groups.map(({ floor, items }) => (
        <FloorSection
          key={floor?.id ?? "other-rooms"}
          floor={floor}
          id={`category-floor-${floor?.id ?? "other-rooms"}`}
          lights={isLights && floor ? floorLights(floor, items) : undefined}
        >
          <Sections
            sections={items}
            devices={devices}
            onOpen={props.onOpen}
            firstTile={firstTile}
            level={3}
          />
        </FloorSection>
      ))}
    </div>
  );
}

// The places in the sidebar, after the dashboards: first the categories the
// home has devices for, with their status when there is something to report.
// Then the rooms (sidebar-rooms.tsx), each group under its heading. While
// any device is in no room, No room comes last among the rooms, the only
// one in a home that has none yet.
export function SidebarPlaces(props: {
  devices: Devices;
  /** The place on show, if any. */
  current: { page: string; params: PageParams } | null;
  open: (
    page: "room" | "category" | typeof noRoomPage,
    params: PageParams,
  ) => void;
}) {
  const { devices, current, open } = props;
  const { language, words } = useWords(sidebarWords);
  const shown = sidebarCategories
    .map((category) => ({
      ...category,
      tiles: tilesIn(category, devices.tiles),
    }))
    .filter((category) => category.tiles.length > 0);
  const hasNoRoom = inNoRoom(devices).length > 0;
  // Keep callbacks stable for the items still in the sidebar.
  const openCategory = useKeyedHandlers(
    (id: string) => open("category", { id }),
    shown.map(({ id }) => id),
  );
  const openNoRoom = useKeyedHandlers(
    () => open(noRoomPage, {}),
    [noRoomPage],
  )(noRoomPage);
  return (
    <>
      {shown.length > 0 && <SidebarHeading>{words.categories}</SidebarHeading>}
      {shown.map((category) => (
        <SidebarItem
          key={category.id}
          icon={categoryLooks[category.id].icon}
          colour={categoryLooks[category.id].colour}
          name={deviceCategoryTitle(language, category.id)}
          meta={categoryStatus(
            language,
            category.id,
            category.tiles,
            devices,
            "sidebar",
          )}
          current={
            current?.page === "category" && current.params.id === category.id
          }
          onSelect={openCategory(category.id)}
        />
      ))}
      <SidebarRooms
        places={devices.places}
        currentRoom={
          current?.page === "room" ? (current.params.id ?? null) : null
        }
        hasNoRoom={hasNoRoom}
        isNoRoomCurrent={current?.page === noRoomPage}
        openRoom={(id) => open("room", { id })}
        openNoRoom={openNoRoom}
      />
    </>
  );
}
