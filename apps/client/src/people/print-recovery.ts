import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { date } from "@meetsanctum/app-sdk/words";

import { authWords } from "../auth/words";
import { peopleWords } from "./people-words";

// Printing a recovery code: one page with the person, their username, the
// code, when it was made and how to use it, printed from a frame of its own
// so nothing else on the screen comes with it. It says that anyone holding
// the page can choose a new password for them, and nothing on it is a
// password. It is in the clock's language, which is the screen's.

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );

export function recoverySheet(input: {
  clock: HomeClock;
  person: string;
  username: string;
  code: string;
  madeAt: string;
}) {
  const { language } = input.clock;
  const words = peopleWords[language];
  // With its year: the page is kept for years, beside newer ones.
  const made = date(language, new Date(input.madeAt), {
    timeZone: input.clock.timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const rows = [
    [words.printed.person, input.person],
    [authWords[language].username, input.username],
    [words.printed.made, made],
  ]
    .filter(([, value]) => value)
    .map(
      ([term, value]) => `<dt>${escape(term!)}</dt><dd>${escape(value!)}</dd>`,
    )
    .join("");
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><title>${escape(words.recoveryCode)}</title>
<style>
@page { margin: 20mm; }
body { margin: 0; font: 15px/21px Inter, system-ui, sans-serif; color: #222326; }
main { display: flex; flex-direction: column; gap: 24px; }
h1 { margin: 0; font-size: 28px; line-height: 34px; font-weight: 600; }
dl { margin: 0; display: grid; grid-template-columns: 120px 1fr; gap: 8px 16px; }
dt { color: #5c5e62; }
dd { margin: 0; }
.code { font-size: 40px; line-height: 48px; letter-spacing: 0.12em; font-weight: 500; font-variant-numeric: tabular-nums; }
h2 { margin: 0; font-size: 17px; line-height: 22px; font-weight: 600; }
ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; }
p { margin: 0; color: #45474b; }
</style></head>
<body><main>
<h1>${escape(words.printed.title)}</h1>
<dl>${rows}</dl>
<div class="code">${escape(input.code).split("-").join("-<wbr>")}</div>
<h2>${escape(words.printed.ifYouForget)}</h2>
<ol>
<li>${escape(words.steps.openYours)}</li>
<li>${escape(words.steps.forgot)}</li>
<li>${escape(words.steps.newPassword)}</li>
</ol>
<p>${escape(words.printed.worksOnce)}</p>
<p>${escape(words.printed.keep)}</p>
</main></body></html>`;
}

export function printRecoveryCode(input: Parameters<typeof recoverySheet>[0]) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText =
    "position:fixed;inset-inline-start:-10000px;width:0;height:0;border:0";
  document.body.append(frame);
  const page = frame.contentWindow;
  if (!page) {
    frame.remove();
    return;
  }
  page.document.open();
  page.document.write(recoverySheet(input));
  page.document.close();
  // The frame goes once the print dialog has closed.
  page.addEventListener("afterprint", () => frame.remove(), { once: true });
  page.focus();
  page.print();
}
