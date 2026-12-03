import { useWords } from "@meetsanctum/ui-sdk";

import { weatherWords } from "../words";
import { percent } from "./format";

// Small parts Weather's page uses in more than one section.

/**
 * A section's heading as ui-sdk's PageSection writes one, for a section
 * that is not one card: the weather now, which stands on the page itself,
 * and today's measures, each a card of its own.
 */
export function Heading(props: { id: string; children: string }) {
  return (
    <div className="flex min-h-7 items-baseline">
      <h2 id={props.id} className="m-0 text-[15px] leading-[22px] font-medium">
        {props.children}
      </h2>
    </div>
  );
}

/** The chance of rain or snow as a percentage in Weather's colour; nothing below a fifth, in a slot that keeps its place. */
export function Chance(props: { percent: number | null; className: string }) {
  const { language, words } = useWords(weatherWords);
  const isShown = props.percent !== null && props.percent >= 20;
  return (
    <span className={`font-medium text-cyan ${props.className}`}>
      {isShown && (
        <>
          {percent(language, props.percent!)}
          <span className="sr-only"> {words.chanceOfRainOrSnow}</span>
        </>
      )}
    </span>
  );
}
