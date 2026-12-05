import type { DeviceInfo, Places } from "@meetsanctum/app-sdk";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import { useMemo } from "react";

import { useHomeDevices } from "../home-devices";
import { assistantWords } from "./words";

// A new conversation's examples: three filled cards in three columns, text
// only, each a fixed kind of request in the shell's words that names the
// home's own rooms and devices: a room's lights off, a cosy room, and
// whether a door or window is shut. One shows only where the home has what
// it needs, so a home with fewer shows fewer. A press sends its words.

export type ExampleKind = "lightsOff" | "cosy" | "shut";

/** What each example names, where the home has it, in the home's order. */
export function examplesOf(
  devices: readonly DeviceInfo[],
  places: Places | undefined,
): { kind: ExampleKind; name: string }[] {
  const has = (device: DeviceInfo, kind: string) =>
    device.capabilities.some((capability) => capability.kind === kind);
  const lit = new Set(
    devices.flatMap((device) =>
      device.roomId && has(device, "light") ? [device.roomId] : [],
    ),
  );
  const rooms = (places?.rooms ?? []).filter((room) => lit.has(room.id));
  // A door or window first, else any contact sensor.
  const contacts = devices.filter((device) => has(device, "contact"));
  const contact =
    contacts.find(
      (device) => device.type === "door" || device.type === "window",
    ) ?? contacts[0];
  const [first, second] = rooms;
  return [
    ...(first ? [{ kind: "lightsOff" as const, name: first.name }] : []),
    // Another room where there is one, so the two say different things.
    ...(first ? [{ kind: "cosy" as const, name: (second ?? first).name }] : []),
    ...(contact ? [{ kind: "shut" as const, name: contact.name }] : []),
  ];
}

export function Examples(props: { onSend: (words: string) => void }) {
  const { language, words } = useWords(assistantWords);
  const { devices, places } = useHomeDevices();
  // Only a change to what they name draws them again.
  const named = JSON.stringify(examplesOf(devices, places));
  const examples = useMemo(
    () => JSON.parse(named) as ReturnType<typeof examplesOf>,
    [named],
  );
  if (examples.length === 0) return null;
  return (
    <ul
      lang={language}
      aria-label={words.examples.label}
      className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-3"
    >
      {examples.map((example) => {
        const said = words.examples[example.kind](example.name);
        return (
          <li key={example.kind} className="flex">
            <Button
              variant="tile"
              size="prompt"
              onClick={() => props.onSend(said)}
            >
              {said}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
