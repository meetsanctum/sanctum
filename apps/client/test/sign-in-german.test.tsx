// @vitest-environment jsdom
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { ClaimHost } from "../src/auth/ClaimHost";
import { SignInError } from "../src/auth/device";
import {
  credentialProblem,
  newPasswordProblem,
  problemText,
} from "../src/auth/problems";
import { WhoUses } from "../src/auth/WhoUses";
import { de } from "../src/auth/words.de";
import { en } from "../src/auth/words.en";
import { linkedDevicesWords } from "../src/linked-devices-words";
import type { FoundHost } from "../src/shell";

// The screens before the dashboard in German: every entry worded, why
// signing in didn't work, and two screens marked as German.

const office: FoundHost = {
  id: "6b0f6f4e-2a52-4f8e-9a51-1d1d1f6e6e73",
  homeId: "0d5c1f0a-7a43-4b6e-8f0e-2f6a0c9b1e55",
  name: "Office",
  claimed: false,
  url: "https://192.168.7.222:4100",
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("words every entry in German", () => {
  // A shared device's code under its name, as "Code K7QX-M4PD".
  expect(untranslatedEntries(en, de, ["Code 7", "7 · Code 8"])).toEqual([]);
});

it("says why signing in or a new password didn't work in German", () => {
  expect(problemText("de", new SignInError("wrong_username_or_password"))).toBe(
    "Benutzername und Passwort passen nicht zusammen. Prüfe beide und versuch es noch einmal.",
  );
  expect(credentialProblem("de", "a", "long enough")).toEqual({
    field: "username",
    text: "Verwende 3 bis 30 Buchstaben, Ziffern, Punkte oder Unterstriche.",
  });
  expect(newPasswordProblem("de", "short")?.text).toBe(
    "Verwende mindestens 8 Zeichen.",
  );
});

it("names Everyone at home as Who uses this device? does", () => {
  expect(linkedDevicesWords.de.signOutShared).toContain("„Alle zu Hause“");
  expect(linkedDevicesWords.en.signOutShared).toContain(
    "then Everyone at home, and",
  );
});

async function render(screen: ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("sanctumShell", {
    platform: "macos",
    credentials: { isSecure: async () => true },
  });
  const container = document.createElement("div");
  document.body.append(container);
  await act(async () => {
    createRoot(container).render(
      <LanguageProvider language="de">{screen}</LanguageProvider>,
    );
  });
  return container;
}

it("asks who uses this device in German", async () => {
  const container = await render(
    <WhoUses
      host={office}
      onBack={() => {}}
      onPersonal={() => {}}
      onShared={() => {}}
    />,
  );
  expect(container.querySelector(".sheet-screen")?.getAttribute("lang")).toBe(
    "de",
  );
  expect(container.querySelector("h1")?.textContent).toBe(
    "Wer verwendet dieses Gerät?",
  );
  expect(container.textContent).toContain("Alle zu Hause");
});

it("sets up a home in German", async () => {
  const container = await render(
    <ClaimHost host={office} onBack={() => {}} onClaimed={() => {}} />,
  );
  expect(container.textContent).toContain("Schritt 1 von 2");
  expect(container.querySelector("h1")?.textContent).toBe(
    "Richte dein Zuhause ein",
  );
  expect(
    container.querySelector('button[aria-label="Passwort anzeigen"]'),
  ).not.toBeNull();
});
