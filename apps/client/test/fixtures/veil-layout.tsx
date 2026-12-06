import "@fontsource/inter/300.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "../../src/styles.css";

import { Button } from "@meetsanctum/ui-sdk";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { en as words } from "../../src/connection-words.en";
import { Veil } from "../../src/veil";

flushSync(() =>
  createRoot(document.getElementById("root")!).render(
    <Veil
      title={words.notAnswering}
      action={<Button variant="outline">{words.chooseAnother}</Button>}
    >
      {words
        .stillLooking("The home in the mountains where the whole family meets")
        .join("")}
    </Veil>,
  ),
);
await document.fonts.ready;
// The title fits again when Inter loads; let that effect settle before measuring.
await new Promise((resolve) => setTimeout(resolve, 100));

const status = document.querySelector<HTMLElement>("[role=status]")!;
const title = status.querySelector("p")!.getBoundingClientRect();
const button = status.querySelector("button")!;
const before = button.getBoundingClientRect();
status.scrollTop = status.scrollHeight;
const after = button.getBoundingClientRect();
const hit = document.elementFromPoint(
  after.x + after.width / 2,
  after.y + after.height / 2,
);

const result = document.createElement("pre");
result.id = "layout-result";
result.textContent = JSON.stringify({
  height: innerHeight,
  titleTop: title.top,
  titleMiddle: title.top + title.height / 2,
  buttonBottomBefore: before.bottom,
  buttonTopAfter: after.top,
  buttonBottomAfter: after.bottom,
  scrollTop: status.scrollTop,
  overflow: status.scrollHeight - status.clientHeight,
  actionReachable: hit !== null && button.contains(hit),
});
document.body.append(result);
