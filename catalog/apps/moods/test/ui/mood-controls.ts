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

// A button in the open dialog, such as the Mood gallery's Cancel, which
// the page's own Cancel would otherwise shadow.
export const inDialog = (text: string) =>
  [
    ...document.querySelectorAll(
      '[role="dialog"] button, [role="alertdialog"] button',
    ),
  ].find(
    (each) =>
      each.textContent === text || each.getAttribute("aria-label") === text,
  ) as HTMLButtonElement | undefined;

export async function pressInDialog(text: string) {
  const found = inDialog(text);
  if (!found) throw new Error(`No button ${text} in the dialog`);
  await act(async () => {
    found.click();
  });
}

// The Mood gallery row's detail: the preset's name, or "Based on" it.
export const presetName = () =>
  document.getElementById("preset-name")?.textContent;

export async function choosePreset(name: string) {
  await press("Mood gallery");
  await pressInDialog(name);
  await pressInDialog("Use mood");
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
