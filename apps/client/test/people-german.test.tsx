// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import type { ClientInfo, PersonInfo } from "@meetsanctum/auth-protocol";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { ChangePassword } from "../src/people/change-password";
import { de } from "../src/people/people-words.de";
import { en } from "../src/people/people-words.en";
import { recoverySheet } from "../src/people/print-recovery";
import {
  agentsGoText,
  madeText,
  peopleSummary,
  signInLine,
  signsOutText,
} from "../src/people/sentences";

// Settings → People in German: every entry worded, what its helpers say,
// the printed recovery code, and changing your password.

const clock = homeClock({
  timeZone: "Europe/Zurich",
  hourCycle: "24h",
  language: "de",
});
const now = new Date("2026-11-27T18:00:00Z");

it("words every entry in German", () => {
  // A row's label and a device's line join typed names and a platform.
  expect(untranslatedEntries(en, de, ["7: 8", "7 · 8", "Person"])).toEqual([]);
});

it("says how people sign in and what goes with them in German", () => {
  const invite = {
    id: "i",
    personId: "sam",
    kind: "invite" as const,
    createdAt: "2026-11-27T17:00:00Z",
    endsAt: "2026-11-30T08:00:00Z",
    ended: null,
  };
  expect(signInLine("de", clock, { state: "invited", invite }, now)).toBe(
    "Einladung gilt bis 30. Nov. um 09:00",
  );
  expect(madeText("de", clock, "2026-11-26T12:00:00Z", now)).toBe(
    "Gestern erstellt",
  );
  expect(peopleSummary("de", ["Alex", "Maya", "Sam", "Ida"])).toBe(
    "Alex und 3 weitere",
  );
  const device = { name: "iPhone", current: false } as ClientInfo;
  expect(signsOutText("de", [device, { ...device, name: "MacBook Air" }])).toBe(
    "iPhone und MacBook Air werden jetzt abgemeldet.",
  );
  const maya = { id: "maya", name: "Maya Keller" } as PersonInfo;
  const agent = {
    id: "a",
    name: "Claude",
    platform: "macos" as const,
    addedBy: { kind: "person" as const, id: "maya", name: null },
    createdAt: "2026-11-20T10:00:00Z",
    lastSeenAt: null,
  };
  expect(agentsGoText("de", [agent], maya)).toBe(
    "Claude, der KI-Agent von Maya, wird entfernt.",
  );
});

it("prints the recovery code in German", () => {
  const sheet = recoverySheet({
    clock,
    person: "Alex",
    username: "alex",
    code: "K7QX-M4PD",
    madeAt: "2026-11-27T10:00:00Z",
  });
  const page = new DOMParser().parseFromString(sheet, "text/html");
  expect(page.documentElement.lang).toBe("de");
  expect(page.title).toBe("Wiederherstellungscode");
  expect(page.body.textContent).toContain("27. November 2026");
  expect(page.body.textContent).toContain(
    "Wähle „Nur ich“ („Just me“), dann „Passwort vergessen?“ („Forgot your password?“).",
  );
});

it("changes your password in German", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <LanguageProvider language="de">
        <ChangePassword
          open
          onOpenChange={() => {}}
          username="alex"
          trigger={{ current: null }}
          onChanged={() => {}}
        />
      </LanguageProvider>,
    ),
  );
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.lang).toBe("de");
  expect(dialog.querySelector("h2")?.textContent).toBe("Dein Passwort ändern");
  expect(dialog.textContent).toContain("Passwort vergessen?");
  expect(dialog.textContent).toContain("„Verknüpfte Geräte“");
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
