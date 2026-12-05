import { useWords } from "@meetsanctum/ui-sdk";
import { Cloud, House } from "lucide-react";

import type { LocalOrCloud } from "./sentences";
import { modelsWords } from "./words";

// Local or Cloud as a line says it: a house or a cloud before the word, in
// the line's own colour. It's said in words beside an icon, never by colour,
// and neither is the one to pick.

const icons = { local: House, cloud: Cloud } as const;

/**
 * Local or Cloud, then what the line says after it, such as what reaches
 * the source. The icon sits in the line, so it stays beside the
 * first word however the words wrap or centre.
 */
export function LocalOrCloudLine(props: {
  is: LocalOrCloud;
  // What follows the word, joined as the language joins it.
  detail?: string;
}) {
  const { words } = useWords(modelsWords);
  const Icon = icons[props.is];
  const mark = words.localOrCloud[props.is];
  return (
    <>
      <Icon
        aria-hidden="true"
        className="mr-1.5 inline size-3.5 shrink-0 align-[-3px]"
      />
      {props.detail === undefined ? mark : words.markLine(mark, props.detail)}
    </>
  );
}
