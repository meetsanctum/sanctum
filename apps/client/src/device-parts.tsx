import {
  deviceTypes,
  deviceWords,
  showAsChoices,
  type DeviceInfo,
  type DeviceType,
  type Language,
  type Room,
} from "@meetsanctum/app-sdk";
import {
  Button,
  ContactClosed,
  useWords,
  WindowClosed,
} from "@meetsanctum/ui-sdk";
import {
  ChevronDown,
  CircleDot,
  DoorClosed,
  Footprints,
  Lightbulb,
  Power,
  Radio,
  Speaker,
  Thermometer,
  Tv,
  TvMinimalPlay,
  type LucideIcon,
} from "lucide-react";
import type { Ref } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { coreDevice } from "./core-devices";
import { CoreError } from "./core-fetch";
import { devicePageWords } from "./device-page-words";

// What Settings → Devices and adding devices share: a device's icon, the
// room it is in, and saving what the household decides about it.

const typeIcons: Record<DeviceType, LucideIcon> = {
  light: Lightbulb,
  plug: Power,
  switch: Power,
  button: CircleDot,
  motion: Footprints,
  contact: ContactClosed,
  door: DoorClosed,
  window: WindowClosed,
  "smart-speaker": Speaker,
  "media-player": TvMinimalPlay,
  tv: Tv,
  speaker: Speaker,
  sensor: Thermometer,
  unknown: Radio,
};

/**
 * A light, a switch, a remote, a motion sensor, a contact sensor or the
 * door or window it is shown as, a media player or the TV or speaker it is
 * shown as, a smart speaker, a sensor, or something else, in the round
 * a row starts with: its type's icon, and the general
 * one for a type this client has none for, as a core may serve.
 */
// By what it is: a device's type, or what its driver says a device it found
// is.
export function DeviceIcon(props: {
  device?: DeviceInfo;
  type?: string | null;
  // Only the icon, for a round of its own, as on Add devices' cards.
  bare?: boolean;
}) {
  // A found device has only its driver's word, which cannot choose a type
  // reserved for the household.
  const type =
    props.device?.type ??
    deviceTypes.find((each) => each.id === props.type && !each.chosenOnly)?.id;
  const Icon: LucideIcon =
    type && Object.hasOwn(typeIcons, type)
      ? typeIcons[type as DeviceType]
      : Radio;
  if (props.bare) return <Icon aria-hidden="true" />;
  return (
    <span
      aria-hidden="true"
      // The ink at 12%, so it shows on Settings' card in both modes.
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/12"
    >
      <Icon className="size-4" />
    </span>
  );
}

export function roomName(rooms: readonly Room[], roomId: string | null) {
  return rooms.find((room) => room.id === roomId)?.name ?? null;
}

/**
 * Saves a device's name, its room or what it is shown as; a name left empty
 * names it after its room, and no type shows it as what it is.
 */
export function updateDevice(
  id: string,
  changes: {
    name?: string | null;
    roomId?: string | null;
    shownAs?: DeviceType | null;
  },
) {
  return coreDevice("/api/devices/update", {
    method: "POST",
    json: { id, ...changes },
  });
}

/** Why something done to a device didn't go through, in the language given. */
export function deviceProblem(language: Language, error: unknown) {
  const words = devicePageWords[language].problems;
  if (error instanceof CoreError) {
    switch (error.code) {
      case "not_found":
        return words.deviceGone;
    }
    return words.coreProblemNow;
  }
  return words.cantReach;
}

/**
 * A problem's second line, in the language given: why an action failed,
 * where that is known, and what to do about it.
 */
export function problemReason(language: Language, error: unknown) {
  const words = devicePageWords[language].problems;
  if (error instanceof CoreError) {
    switch (error.code) {
      case "not_found":
        return words.gone;
    }
    return words.coreProblem;
  }
  return words.noAnswer;
}

/**
 * What the household may show a device as, by its types' titles in the
 * language given with its own first, and which is in effect; nothing for a
 * device that can only be shown as what it is.
 */
export function showAsOf(
  language: Language,
  device: Pick<DeviceInfo, "type" | "shownAs">,
) {
  const [own, ...others] = showAsChoices(device.type, device.shownAs);
  if (!own) return null;
  const title = (id: DeviceType) => deviceWords(language, id).title;
  return {
    current: device.type,
    options: [own, ...others].map((id) => ({ id, title: title(id) })),
    // The choice to save for an option: none for the device's own type.
    choice: (id: string) =>
      id === own ? null : (others.find((each) => each === id) ?? null),
  };
}

// The type a device was to be shown as, by its title in the language
// given: its own for none.
export function shownAsTitle(
  language: Language,
  device: Pick<DeviceInfo, "type" | "shownAs">,
  shownAs: DeviceType | null,
) {
  const options = showAsOf(language, device)?.options ?? [];
  return (
    options.find((option) => option.id === shownAs)?.title ??
    options[0]?.title ??
    device.type
  );
}

const noRoom = "none";

/** Which room a device is in, as a menu of the home's rooms. */
export function RoomPicker(props: {
  device: DeviceInfo;
  rooms: readonly Room[];
  onChange: (roomId: string | null) => void;
  triggerRef?: Ref<HTMLButtonElement>;
  disabled?: boolean;
  // What it says while the device is in no room.
  unset?: string;
  // Ends the menu with New room…, as where a device is first placed.
  onNewRoom?: () => void;
}) {
  const current = roomName(props.rooms, props.device.roomId);
  const { language, words } = useWords(devicePageWords);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={props.triggerRef}
          variant="outline"
          size="sm"
          disabled={props.disabled}
          lang={language}
          aria-label={words.roomOf(props.device.name)}
          className="max-w-40 shrink-0"
        >
          <span className="truncate">
            {current ?? props.unset ?? words.noRoom}
          </span>
          <ChevronDown data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent lang={language} align="end" className="w-48">
        <DropdownMenuRadioGroup
          value={props.device.roomId ?? noRoom}
          onValueChange={(value) =>
            props.onChange(value === noRoom ? null : value)
          }
        >
          {props.rooms.map((room) => (
            <DropdownMenuRadioItem key={room.id} value={room.id}>
              {room.name}
            </DropdownMenuRadioItem>
          ))}
          <DropdownMenuRadioItem value={noRoom}>
            {words.noRoom}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        {props.onNewRoom && (
          <DropdownMenuItem onSelect={props.onNewRoom}>
            {words.newRoom}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
