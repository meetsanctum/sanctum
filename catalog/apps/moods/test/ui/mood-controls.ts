import { act } from "react";

export const button = (text: string) =>
  [...document.querySelectorAll("button")].find(
    (each) =>
      each.textContent === text || each.getAttribute("aria-label") === text,
  );

export async function press(text: string) {
  const found = button(text);
  if (!found) throw new Error(`No button ${text}`);
  await act(async () => {
    found.click();
  });
}

export async function choosePreset(name: string) {
  await press("Browse presets");
  await press(name);
  await press("Done");
}

export async function undoAction(name: string) {
  const undo = document.querySelector<HTMLButtonElement>(
    `button[aria-label="Undo"][aria-description="${name}"]`,
  );
  if (!undo) throw new Error(`No undo for ${name}`);
  await act(async () => undo.click());
}

// A tile, by the name it starts with.
export async function pressTile(name: string) {
  const found = [...document.querySelectorAll("button")].find((each) =>
    each.textContent?.startsWith(name),
  );
  if (!found) throw new Error(`No tile ${name}`);
  await act(async () => {
    found.click();
  });
}

export async function typeName(text: string) {
  const input = document.querySelector<HTMLInputElement>("#mood-name")!;
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!;
  await act(async () => {
    setValue.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

export async function brighten() {
  const thumb = document.querySelector<HTMLElement>('[role="slider"]')!;
  await act(async () => {
    thumb.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
  });
}
