import type { Sensor } from "../model";

export function staleReading(
  sensor: Sensor,
  interval: number | null | undefined,
  now: number,
) {
  return (
    !sensor.available ||
    (!!interval &&
      (!sensor.at || now - Date.parse(sensor.at) >= interval * 180000))
  );
}
