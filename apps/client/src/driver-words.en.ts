import { plural } from "@meetsanctum/app-sdk/words";
import { deviceWords, type DeviceType } from "@meetsanctum/app-sdk";

export const en = {
  rooms: (n: number) =>
    plural("en", n, { one: "in # room", other: "in # rooms" }),
  connected: (n: number, total: number) =>
    n === total ? `All ${n} connected` : `${n} of ${total} online`,
  oneConnected: "Connected",
  setup: "Add your first device",
  join: "Put your device in pairing mode after you choose Add devices. You have four minutes to connect it.",
  find: "Connect your device to the same network as this home, then choose Add devices.",
  attention: "Needs Attention",
  firmware: "Firmware",
  versions: (n: number) =>
    plural("en", n, { one: "# version", other: "# versions" }),
  batteries: (n: number) =>
    plural("en", n, {
      one: "# battery-powered device",
      other: "# battery-powered devices",
    }),
  lowest: (n: number) => `Lowest reported charge · ${n}%`,
  battery: "Batteries",
  updates: "Firmware Updates",
  updateNotice: "Firmware updates",
  found: (n: number) =>
    plural("en", n, {
      one: "# new device found",
      other: "# new devices found",
    }),
  review: "Review devices",
  network: "Zigbee network",
  type: (type: DeviceType) => {
    const title = deviceWords("en", type).title.replace(/ [a-z]/g, (part) =>
      part.toUpperCase(),
    );
    return title + (type === "switch" ? "es" : "s");
  },
};
