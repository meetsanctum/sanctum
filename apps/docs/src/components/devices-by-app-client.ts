import { tally, type Mark, type Tally } from "./devices-by-app";

export function initializeDevicesByApp() {
  // The filter and the switch hide rows, and the cards count again from
  // the rows left.
  for (const root of document.querySelectorAll<HTMLElement>(
    ".devices-by-app",
  )) {
    const filter = root.querySelector<HTMLInputElement>(".filter")!;
    const radios = [...root.querySelectorAll<HTMLInputElement>(".show input")];
    const rows = [
      ...root.querySelectorAll<HTMLTableRowElement>("tbody tr[data-kind]"),
    ];
    const empty = root.querySelector<HTMLTableRowElement>("tbody tr.empty")!;
    const count = root.querySelector<HTMLElement>(".count")!;
    const cards = [...root.querySelectorAll<HTMLElement>(".card")];
    let countTimer: ReturnType<typeof setTimeout> | undefined;

    const update = (delayCount = false) => {
      clearTimeout(countTimer);
      const words = filter.value
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      const show = radios.find((radio) => radio.checked)?.value ?? "all";
      const shown = rows.filter((row) => {
        const visible =
          (show === "all" || show === row.dataset.kind) &&
          words.every((word) => row.dataset.search!.includes(word));
        row.hidden = !visible;
        return visible;
      });
      shown.forEach((row, index) =>
        row.classList.toggle(
          "first",
          index === 0 || shown[index - 1]!.dataset.type !== row.dataset.type,
        ),
      );
      empty.hidden = shown.length > 0;
      const updateCount = () => {
        count.textContent = `${shown.length} of ${rows.length} rows`;
      };
      if (delayCount) countTimer = setTimeout(updateCount, 400);
      else updateCount();

      cards.forEach((card) => {
        const column = 3 + Number(card.dataset.app);
        for (const stat of card.querySelectorAll<HTMLElement>(".stat")) {
          const ofKind = shown.filter(
            (row) => row.dataset.kind === stat.dataset.kind,
          );
          stat.hidden = ofKind.length === 0;
          const counts = tally(
            ofKind.map(
              (row) => row.cells[column]?.dataset.mark as Mark | undefined,
            ),
          );
          stat.querySelector("[data-supported]")!.textContent = String(
            counts.yes + counts.partly,
          );
          stat.querySelector("[data-of]")!.textContent = String(ofKind.length);
          for (const part of stat.querySelectorAll<HTMLElement>(
            ".bar [data-mark]",
          )) {
            const mark = part.dataset.mark as keyof Tally;
            part.style.width = `${ofKind.length ? (counts[mark] / ofKind.length) * 100 : 0}%`;
          }
          for (const item of stat.querySelectorAll<HTMLElement>(
            ".tally [data-mark]",
          )) {
            const mark = item.dataset.mark as keyof Tally;
            item.querySelector("[data-count]")!.textContent = String(
              counts[mark],
            );
            item.classList.toggle("zero", counts[mark] === 0);
          }
        }
      });
    };

    filter.addEventListener("input", () => update(true));
    for (const radio of radios)
      radio.addEventListener("change", () => update());
    // Browsers can restore both the search text and the selected row kind.
    update();
  }
}
