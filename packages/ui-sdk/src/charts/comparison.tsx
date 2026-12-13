import { memo, useMemo, type ReactNode } from "react";
import { SpokenPin, useCursor } from "./cursor";
import { plotClass, useWidth } from "./frame";
import type { ChartFormat } from "./line";
import { LineGridLabels, LineGridMarks } from "./line-grid";
import { evenScaleOf, yOn } from "./scale";

type Shape = "circle" | "square" | "diamond";

export type ComparisonLine = {
  name: string;
  shape: Shape;
  colour: string;
  /** One entry for each time. Null breaks the line. */
  values: readonly (number | null)[];
};

export type ComparisonPanel = {
  series: readonly ComparisonLine[];
  format: ChartFormat;
  height: number;
};

export type ComparisonChartProps = {
  label: string;
  /** Ordered, equally spaced intervals, such as five minutes or a local day. */
  times: readonly number[];
  panels: readonly ComparisonPanel[];
  tick: (time: number) => string;
  about: (time: number) => string;
  unknown: string;
  width?: number;
};

function Mark({
  shape,
  colour,
  x,
  y,
}: Pick<ComparisonLine, "shape" | "colour"> & { x: number; y: number }) {
  if (shape === "circle") return <circle cx={x} cy={y} r={4} fill={colour} />;
  return (
    <rect
      x={x - 4}
      y={y - 4}
      width={8}
      height={8}
      fill={colour}
      transform={shape === "diamond" ? `rotate(45 ${x} ${y})` : undefined}
    />
  );
}

const xAt = (step: number, count: number, width: number) =>
  Math.round(5 + ((width - 10) * step) / Math.max(1, count - 1));

// Only the rule, the markers and the readout change as the cursor moves.
const Lines = memo(function Lines({
  panel,
  plot,
  scale,
  count,
}: {
  panel: ComparisonPanel;
  plot: number;
  scale: ReturnType<typeof evenScaleOf>;
  count: number;
}) {
  const { series, height, format } = panel;
  return (
    <>
      <LineGridMarks scale={scale} height={height} page plot={plot} />
      {series.map((line) => {
        let path = "";
        const marks: ReactNode[] = [];
        let last = line.values.length - 1;
        while (last >= 0 && line.values[last] == null) last--;
        line.values.forEach((value, i) => {
          if (value == null) return;
          const x = xAt(i, count, plot),
            y = yOn(scale, height, format.shown(value));
          const start = line.values[i - 1] == null;
          path += (start ? "M" : "L") + x + " " + y;
          if (i === last || (start && line.values[i + 1] == null))
            marks.push(
              <Mark
                key={i}
                shape={line.shape}
                colour={line.colour}
                x={x}
                y={y}
              />,
            );
        });
        return (
          <g key={line.name}>
            <path
              d={path}
              stroke={line.colour}
              strokeWidth={2}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {marks}
          </g>
        );
      })}
    </>
  );
});

function Panel({
  panel,
  plot,
  count,
  step,
  unknown,
}: {
  panel: ComparisonPanel;
  plot: number;
  count: number;
  step: number | null;
  unknown: string;
}) {
  const { series, format, height } = panel;
  const scale = useMemo(() => {
    const shown = series.flatMap((line) =>
      line.values.flatMap((v) => (v == null ? [] : [format.shown(v)])),
    );
    return shown.length
      ? evenScaleOf(Math.min(...shown), Math.max(...shown))
      : null;
  }, [series, format]);
  const x = step === null ? 0 : xAt(step, count, plot);
  return (
    <div aria-hidden="true">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
        {series.map((line) => (
          <span key={line.name} className="flex items-center gap-1.5">
            <svg width={12} height={12}>
              <Mark shape={line.shape} colour={line.colour} x={6} y={6} />
            </svg>
            {line.name}
            <span className="min-w-[4.5em] tabular-nums text-foreground">
              {step === null
                ? null
                : line.values[step] == null
                  ? unknown
                  : format.text(line.values[step])}
            </span>
          </span>
        ))}
      </div>
      {scale && (
        <div className="relative">
          <svg width={plot} height={height} className="block overflow-visible">
            {plot > 10 && (
              <Lines panel={panel} scale={scale} plot={plot} count={count} />
            )}
            {step !== null && (
              <>
                <rect
                  x={x - 0.5}
                  width={1}
                  height={height}
                  className="fill-foreground/40"
                />
                {series.map((line) => {
                  const v = line.values[step];
                  return v == null ? null : (
                    <Mark
                      key={line.name}
                      shape={line.shape}
                      colour={line.colour}
                      x={x}
                      y={yOn(scale, height, format.shown(v))}
                    />
                  );
                })}
              </>
            )}
          </svg>
          <LineGridLabels page scale={scale} height={height} format={format} />
        </div>
      )}
    </div>
  );
}

/** Independently scaled plots that share a time axis and a single cursor. */
export function ComparisonChart({
  label,
  times,
  panels,
  tick,
  about,
  unknown,
  width: given,
}: ComparisonChartProps) {
  const { box, width } = useWidth(given);
  const plot = Math.max(
    0,
    width - Math.max(0, ...panels.map((p) => p.format.gutter)),
  );
  const count = times.length;
  const cursor = useCursor<number>({
    width: plot,
    steps: count,
    keyAt: (i) => times[i]!,
    stepOf: (at) => {
      const i = times.indexOf(at);
      return i < 0 ? null : i;
    },
    keyAtX: (x, w) =>
      times[
        Math.max(
          0,
          Math.min(
            count - 1,
            Math.round(((x - 5) * (count - 1)) / Math.max(1, w - 10)),
          ),
        )
      ]!,
  });
  const spoken = useMemo(
    () =>
      times.map((at, i) =>
        [
          about(at),
          ...panels.flatMap(({ series, format }) =>
            series.map((line) => {
              const v = line.values[i];
              return line.name + " " + (v == null ? unknown : format.text(v));
            }),
          ),
        ].join(", "),
      ),
    [times, panels, about, unknown],
  );
  const list = useMemo(
    () => spoken.map((s, i) => <li key={times[i]}>{s}</li>),
    [spoken, times],
  );
  const divisions = plot > 400 ? 4 : 2;
  const ticks = Array.from(
    new Set(
      Array.from({ length: divisions + 1 }, (_, i) =>
        Math.round((i * (count - 1)) / divisions),
      ),
    ),
  );
  return (
    <div ref={box}>
      {count > 0 && (
        <div
          tabIndex={0}
          role="group"
          aria-label={label}
          className={plotClass}
          {...cursor.plot}
        >
          <div className="flex flex-col gap-4">
            {panels.map((panel, i) => (
              <Panel
                key={i}
                panel={panel}
                count={count}
                plot={plot}
                step={cursor.step}
                unknown={unknown}
              />
            ))}
          </div>
          <div
            aria-hidden="true"
            className="relative mt-2 h-5 text-[13px] text-muted-foreground tabular-nums"
            style={{ width: plot }}
          >
            {cursor.shown !== null ? (
              <div className="text-center text-foreground">
                {about(cursor.shown)}
              </div>
            ) : (
              ticks.map((i) => (
                <span
                  key={i}
                  className={
                    i === 0
                      ? "absolute left-0"
                      : i === count - 1
                        ? "absolute right-0"
                        : "absolute -translate-x-1/2"
                  }
                  style={
                    i === 0 || i === count - 1
                      ? undefined
                      : { left: xAt(i, count, plot) }
                  }
                >
                  {tick(times[i]!)}
                </span>
              ))
            )}
          </div>
        </div>
      )}
      <SpokenPin
        pin={cursor.pin}
        text={cursor.pinStep == null ? "" : spoken[cursor.pinStep]}
      />
      <ol className="sr-only" aria-label={label}>
        {list}
      </ol>
    </div>
  );
}
