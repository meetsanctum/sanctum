import type { Entry, Setup } from "./model.js";

// Calendar days in the home's zone, independent of the length of a DST day.
const day = 86400000;
const between = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / day;
export const after = (date: string, days: number) =>
  new Date(Date.parse(date) + days * day).toISOString().slice(0, 10);

export function litres(
  level: Extract<Entry, { kind: "reading" }>["level"],
  capacity: number,
) {
  return level.unit === "litres" ? level.value : (capacity * level.value) / 100;
}

type Sample = { date: string; level: number; delivered: number; error: number };
type Usage = { start: string; end: string; used: number; cost: number | null };

// Replay the ledger in recording order, including multiple events on one day.
// Amounts paid are integer cents. Carry the unrounded rate between refills.
export function oil(settings: Setup, entries: Entry[], today: string) {
  let amount: number | null = null,
    rate: number | null = null,
    delivered = 0,
    paid = 0;
  let samples: Sample[] = [];
  const usage: Usage[] = [];
  let uncertainCost = false;
  for (const event of entries) {
    if (event.kind === "delivery") {
      if (amount === null || amount + event.litres > settings.capacity)
        throw new Error("capacity");
      if (event.date.slice(0, 4) === today.slice(0, 4))
        paid += event.invoiceCents;
      rate =
        samples.at(-1)?.date === event.date && (amount === 0 || rate !== null)
          ? ((rate ?? 0) * amount + event.invoiceCents / 100) /
            (amount + event.litres)
          : null;
      amount += event.litres;
      delivered += event.litres;
      // Without a reading at the refill, usage either side can't be priced separately.
      uncertainCost ||= samples.at(-1)?.date !== event.date;
      continue;
    }
    const level = litres(event.level, settings.capacity);
    if (level > settings.capacity) throw new Error("capacity");
    const prev = samples.at(-1);
    if (!prev || event.correction || amount === null || level > amount) {
      samples = [];
      if (level > (amount ?? 0) && amount !== null && !event.correction)
        rate = null;
    } else {
      const used = amount - level;
      if (used > 0 || prev.date !== event.date)
        usage.push({
          start: prev.date,
          end: event.date,
          used,
          cost: rate === null || uncertainCost ? null : used * rate,
        });
    }
    if (event.unitCost !== null) rate = event.unitCost;
    amount = level;
    uncertainCost = false;
    samples.push({
      date: event.date,
      level,
      delivered,
      error: event.resolution,
    });
    while (samples.length > 1 && between(samples[0]!.date, event.date) > 30)
      samples.shift();
  }
  const last = samples.at(-1);
  const first =
    last &&
    samples
      .slice()
      .reverse()
      .find((s) => between(s.date, last.date) >= 7);
  const used =
    first && last
      ? first.level + (last.delivered - first.delivered) - last.level
      : 0;
  const period = first && last ? between(first.date, last.date) : 0;
  const daily =
    first && last && used > first.error + last.error ? used / period : null;
  const reserveReached = amount !== null && amount <= settings.reserve;
  // A purchase changes the stock without resetting the observation clock.
  const at = last?.date;
  const days =
    daily && amount !== null
      ? Math.floor(Math.max(0, amount - settings.reserve) / daily)
      : null;
  const order =
    at && days !== null && days < 365000
      ? after(at, days - settings.lead)
      : null;
  const stale = !!last && between(last.date, today) >= 30;
  const due = reserveReached || (!!order && order <= today);
  return {
    amount,
    rate,
    paid: paid / 100,
    usage,
    stale,
    due,
    reserveReached,
    daily: stale ? null : daily,
    period,
    order: stale ? null : order,
    reserveDate: order && !stale ? after(order, settings.lead) : null,
    needsReading: stale || due,
    lastReading: last?.date ?? null,
  };
}

export function consumption(usage: Usage[], days: number, today: string) {
  const from = after(today, -days);
  const known = usage.filter((u) => u.start >= from && u.end <= today);
  if (!known.length) return null;
  const cost = known.every((u) => u.cost !== null)
    ? known.reduce((sum, u) => sum + u.cost!, 0)
    : null;
  return {
    used: known.reduce((sum, u) => sum + u.used, 0),
    cost,
    start: known[0]!.start,
    end: known.at(-1)!.end,
  };
}
