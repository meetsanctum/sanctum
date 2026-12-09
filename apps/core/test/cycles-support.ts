import { lampsCore, radio, settled } from "./devices-support.js";
import { get, post } from "./support.js";

// A washer: the core's test plug that measures, shown as a washing machine.
export async function washerHome() {
  const home = await lampsCore();
  await radio.add("meter-1", "power", "Washer plug");
  await settled();
  const devices = (
    await get(home.core, "/api/devices", { token: home.maya.token })
  ).json() as { id: string; driverName: string }[];
  const { id } = devices.find((each) => each.driverName === "Washer plug")!;
  await post(
    home.core,
    "/api/devices/update",
    { id, shownAs: "washing-machine" },
    { token: home.maya.token },
  );
  return { ...home, id };
}

export async function draws(watts: number, on = true) {
  await radio.press("meter-1", { on, power: watts, energy: 12.5 });
  await settled();
}
