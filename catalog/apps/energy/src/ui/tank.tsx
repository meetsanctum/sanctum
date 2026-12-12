import { useId } from "react";
import { number, useWords } from "@meetsanctum/ui-sdk";
import { energyWords } from "../words";

export function Tank({
  amount,
  capacity,
  reserve,
}: {
  amount: number;
  capacity: number;
  reserve: number;
}) {
  const { words: w, language } = useWords(energyWords);
  const id = useId();
  const f = amount / capacity,
    level = 134 - 116 * f,
    mark = 134 - (116 * reserve) / capacity;
  const wave = Math.min(3.6, (level - 18) * 0.6, (134 - level) * 0.6);
  const surface =
    "M4 " +
    level +
    " C36 " +
    (level - wave * 2) +
    " 64 " +
    (level + wave * 2) +
    " 96 " +
    level;
  const inset =
    mark < 55
      ? (Math.sqrt(37) - Math.sqrt(mark - 18)) ** 2
      : mark > 107
        ? (Math.sqrt(27) - Math.sqrt(134 - mark)) ** 2
        : 0;
  const percent =
    f > 0 && f < 0.005
      ? "<1"
      : f < 1 && f >= 0.995
        ? ">99"
        : number(language, Math.round(f * 100));
  return (
    <svg
      className="h-36 w-20 shrink-0 sm:w-24"
      viewBox="0 0 100 148"
      role="img"
      aria-label={
        w.tank +
        " " +
        percent +
        "%, " +
        w.reserve +
        " " +
        number(language, reserve)
      }
    >
      <defs>
        <clipPath id={id + "-cavity"}>
          <path d="M6 55 Q6 18 43 18 H57 Q94 18 94 55 V107 Q94 134 67 134 H33 Q6 134 6 107Z" />
        </clipPath>
        <linearGradient id={id + "-wall"} x2="0" y2="1">
          <stop stopColor="var(--ink)" stopOpacity=".18" />
          <stop offset="1" stopColor="var(--ink)" stopOpacity=".09" />
        </linearGradient>
        <linearGradient id={id + "-oil"} x2="0" y2="1">
          <stop stopColor="var(--sun)" />
          <stop offset="1" stopColor="var(--ember)" />
        </linearGradient>
      </defs>
      <g fill="currentColor" opacity=".4">
        <rect x="23" y="10" width="18" height="16" rx="3" />
        <rect x="19" y="126" width="15" height="14" rx="4" />
        <rect x="66" y="126" width="15" height="14" rx="4" />
        <rect x="63" y="13" width="13" height="11" rx="3" />
      </g>
      <rect
        x="19"
        y="6"
        width="26"
        height="8"
        rx="3.5"
        fill="currentColor"
        opacity=".65"
      />
      <g clipPath={"url(#" + id + "-cavity)"}>
        <rect x="6" y="18" width="88" height="116" fill="var(--card)" />
        <rect
          x="6"
          y="18"
          width="88"
          height="116"
          fill={"url(#" + id + "-wall)"}
        />
        {f > 0 && (
          <path d={surface + " V134 H4Z"} fill={"url(#" + id + "-oil)"} />
        )}
        {wave > 0 && (
          <path
            d={surface}
            fill="none"
            stroke="white"
            strokeOpacity=".45"
            strokeWidth="2.25"
          />
        )}
        {reserve > 0 && (
          <path
            d={"M" + (82 - inset) + " " + mark + "h12"}
            stroke={amount > reserve ? "var(--carbon)" : "currentColor"}
            strokeWidth="3.25"
            strokeLinecap="round"
          />
        )}
        <text
          x="50"
          y={f > 0.57 ? 98 : 56}
          fontSize="21"
          fontWeight="500"
          textAnchor="middle"
          fill={f > 0.57 ? "var(--carbon)" : "currentColor"}
        >
          {percent}%
        </text>
      </g>
    </svg>
  );
}
